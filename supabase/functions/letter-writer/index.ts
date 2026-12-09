// Letter writer: motivation letters (bursaries, programmes) and cover letters (jobs).
//   get   {opportunity_id | match_id}                 -> the opportunity, the saved letter, feature switches (no AI)
//   write {opportunity_id | match_id, notes?, instruction?} -> writes (or rewrites) the letter (AI), then checks it
//   check {letter_id}                                  -> fact-checks the current words against the profile (AI)
// The user edits the words directly in the letters table; this function only writes and checks.
import { adminClient, HttpError, json, rateLimit, requireUser, serve } from "../_shared/http.ts";
import { generateJson } from "../_shared/gemini.ts";
import { clip, fillTokens, scrub, loadCandidate, type Opp, oppForModel, packFacts, resolveOpportunity, settingOn } from "../_shared/candidate.ts";
import { checkSchema, checkSystem, isCheck, isLetter, letterSchema, letterSystem } from "./prompts.ts";

const DAY = 24 * 3600_000;
const MODEL = () => Deno.env.get("GEMINI_MODEL_WRITE") ?? Deno.env.get("GEMINI_MODEL_RERANK") ?? "gemini-3.8-flash";
const kindFor = (type: string) => (type === "job" ? "cover" : "motivation") as "cover" | "motivation";
const LETTER_RE = /(motivation(al)?\s+letter|letter\s+of\s+motivation|cover(ing)?\s+letter|motivation\s+essay|personal\s+statement)/i;

const publicOpp = (o: Opp) => ({
  id: o.id, type: o.type, title: o.title, organisation: o.organisation, closing_date: o.closing_date,
  apply_url: o.apply_url ?? o.source_url, apply_email: o.apply_email,
  asks_for_letter: LETTER_RE.test([o.description, o.requirements_text, o.how_to_apply, JSON.stringify(o.eligibility ?? "")].join(" ")),
});

// Model text tidy-up: dashes and doubled spaces are the commonest giveaways.
const tidy = (s: string) => s.replace(/\s*[—–]\s*/g, ", ").replace(/ {2,}/g, " ").replace(/\s+,/g, ",").trim();

async function hash(s: string) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(d).slice(0, 8)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function features() {
  const [writer, checker] = await Promise.all([settingOn("letter_writer_enabled"), settingOn("fact_check_enabled")]);
  return { writer, checker };
}

/** Checks the letter's words against what we know, and stores the notes on the letter. */
async function runCheck(userId: string, letter: Record<string, unknown>) {
  const o = await resolveOpportunity(userId, { opportunity_id: letter.opportunity_id });
  const [{ candidate, contact }, answers] = await Promise.all([loadCandidate(userId), packFacts(userId, o.id)]);
  const words = [letter.subject, letter.body].join("\n\n");
  const forModel = scrub(words, contact);
  const out = await generateJson({
    functionName: "letter-writer",
    model: MODEL(),
    system: checkSystem,
    parts: [{
      text: `<opportunity>\n${JSON.stringify(oppForModel(o))}\n</opportunity>\n<candidate>\n${JSON.stringify(candidate)}\n</candidate>\n` +
        `<notes>\n${letter.notes ? scrub(String(letter.notes), contact) : "None."}\n</notes>\n<answers>\n${answers || "None."}\n</answers>\n<letter>\n${forModel}\n</letter>`,
    }],
    schema: checkSchema,
    validate: isCheck,
    temperature: 0.1,
    maxOutputTokens: 3000,
    userId,
  });
  // Keep only quotes that really are in the letter, so the editor can point at them.
  const issues = out.issues
    .map((i) => ({ ...i, quote: fillTokens(i.quote, contact) }))
    .filter((i) => i.quote.trim().length > 3 && words.includes(i.quote.trim()))
    .slice(0, 8)
    .map((i) => ({ quote: i.quote.trim(), problem: clip(i.problem, 300), fix: clip(i.fix, 300) }));
  const fact_check = { checked_at: new Date().toISOString(), body_hash: await hash(words), issues };
  const { data, error } = await adminClient().from("letters").update({ fact_check }).eq("id", letter.id).select("*").single();
  if (error) throw error;
  return data;
}

serve(async (req) => {
  const userId = await requireUser(req);
  const body = await req.json().catch(() => ({})) as Record<string, unknown>;
  const db = adminClient();

  switch (body.op) {
    case "get": {
      const o = await resolveOpportunity(userId, body);
      const { data: letter } = await db.from("letters").select("*").eq("user_id", userId).eq("opportunity_id", o.id).maybeSingle();
      return json({ opportunity: publicOpp(o), letter, kind: kindFor(o.type), features: await features() });
    }

    case "write": {
      const f = await features();
      if (!f.writer) throw new HttpError(403, "The letter writer is switched off for now.");
      await rateLimit(userId, "letter_write", 12, DAY, "You've written a lot of letters today. Edit the ones you have, or try again tomorrow.");
      const o = await resolveOpportunity(userId, body);
      const kind = kindFor(o.type);
      const { data: existing } = await db.from("letters").select("notes").eq("user_id", userId).eq("opportunity_id", o.id).maybeSingle();
      const notes = (clip(body.notes, 1500)?.trim() || existing?.notes || null) as string | null;
      const instruction = clip(body.instruction, 300)?.trim() || null;
      const [{ candidate, contact }, answers] = await Promise.all([loadCandidate(userId), packFacts(userId, o.id)]);

      const out = await generateJson({
        functionName: "letter-writer",
        model: MODEL(),
        system: letterSystem(kind),
        parts: [{
          text: `<opportunity>\n${JSON.stringify(oppForModel(o))}\n</opportunity>\n<candidate>\n${JSON.stringify(candidate)}\n</candidate>\n` +
            `<notes>\n${notes ? scrub(notes, contact) : "None."}\n</notes>\n<answers>\n${answers || "None."}\n</answers>` +
            (instruction ? `\n<instruction>\n${instruction}\n</instruction>` : ""),
        }],
        schema: letterSchema,
        validate: isLetter,
        temperature: 0.75,
        maxOutputTokens: 4000,
        userId,
      });

      const fill = (s: string) => tidy(fillTokens(s, contact));
      const name = contact.full_name || "[your full name]";
      const sender = [name, contact.place, contact.phone, contact.email].filter(Boolean).join("\n");
      const row = {
        user_id: userId,
        opportunity_id: o.id,
        kind,
        sender,
        recipient: out.recipient.map(fill).filter(Boolean).slice(0, 5).join("\n"),
        subject: fill(out.subject).slice(0, 300),
        greeting: fill(out.greeting).replace(/,$/, "").slice(0, 200),
        body: out.paragraphs.map(fill).filter(Boolean).slice(0, 7).join("\n\n"),
        closing: `${fill(out.closing).replace(/,$/, "")}\n\n${name}`,
        notes,
        fact_check: null,
        updated_at: new Date().toISOString(),
      };
      const { data: saved, error } = await db.from("letters").upsert(row, { onConflict: "user_id,opportunity_id" }).select("*").single();
      if (error) throw error;

      // Writing a letter means they're preparing this one: put it on the slip and move it along.
      await db.from("slip_items").upsert({ user_id: userId, opportunity_id: o.id }, { onConflict: "user_id,opportunity_id", ignoreDuplicates: true });
      await db.from("slip_items").update({ stage: "preparing", stage_updated_at: new Date().toISOString() })
        .eq("user_id", userId).eq("opportunity_id", o.id).eq("stage", "saved");

      const letter = f.checker ? await runCheck(userId, saved).catch(() => saved) : saved;
      return json({ letter });
    }

    case "check": {
      const f = await features();
      if (!f.checker) throw new HttpError(403, "The fact check is switched off for now.");
      await rateLimit(userId, "letter_check", 30, DAY, "You've checked a lot today. Try again tomorrow.");
      const { data: letter } = await db.from("letters").select("*").eq("id", Number(body.letter_id)).eq("user_id", userId).maybeSingle();
      if (!letter) throw new HttpError(404, "We couldn't find that letter.");
      return json({ letter: await runCheck(userId, letter) });
    }

    default:
      throw new HttpError(400, "Unknown request.");
  }
});
