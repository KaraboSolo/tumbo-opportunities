// Application helper for bursaries and scholarships. Called from the browser by a signed-in user.
//   get   {match_id | opportunity_id}             -> the opportunity and the user's saved pack (no AI)
//   start {match_id | opportunity_id, refresh?}   -> reads the funder's pages, builds the plan (AI)
//   draft {pack_id, facts, pasted_questions}      -> motivation letter and answers (AI)
//   pdf   {pack_id, url}                          -> the bytes of an application form the plan found
//   fill  {pack_id, fields}                       -> values for a PDF form's fields (AI)
// The candidate's name, email and phone never go to the model: it writes tokens that are filled in here.
// Filled PDFs are built in the browser and never stored.
import { adminClient, corsHeaders, HttpError, json, rateLimit, requireUser, serve } from "../_shared/http.ts";
import { generateJson } from "../_shared/gemini.ts";
import {
  draftSchema, draftSystem, fillSchema, fillSystem, isDrafts, isFillValues, isPlan, type Plan, planSchema, planSystem,
} from "./prompts.ts";
import { fetchLimited, readFunderPages } from "./pages.ts";

const DAY = 24 * 3600_000;
const FUNDING = ["bursary", "scholarship"];
const MODEL = () => Deno.env.get("GEMINI_MODEL_WRITE") ?? Deno.env.get("GEMINI_MODEL_RERANK") ?? "gemini-3.8-flash";

const OPP_COLUMNS =
  "id, type, title, organisation, description, requirements_text, eligibility, how_to_apply, apply_url, apply_email, " +
  "official_url, source_url, closing_date, closing_date_text, opens_date, intake_year, coverage, funding_text, " +
  "field_of_study_text, degree_level, host_country, host_institution, work_back_obligation, review_status, duplicate_of, withdrawn";

type Opp = Record<string, unknown> & { id: number; type: string; title: string; organisation: string | null };

const clip = (s: unknown, max: number) => (typeof s === "string" ? s.slice(0, max) : null);

async function resolveOpportunity(userId: string, body: Record<string, unknown>): Promise<Opp> {
  const db = adminClient();
  let id = Number(body.opportunity_id);
  if (body.match_id) {
    const { data } = await db.from("matches").select("job_id").eq("id", Number(body.match_id)).eq("user_id", userId).maybeSingle();
    if (!data) throw new HttpError(404, "We could not find that match.");
    id = data.job_id;
  }
  if (!Number.isFinite(id)) throw new HttpError(400, "Choose an opportunity first.");
  for (let hop = 0; hop < 3; hop++) {
    const { data } = await db.from("opportunities").select(OPP_COLUMNS).eq("id", id).maybeSingle();
    const o = data as Opp | null;
    if (!o || !["approved", "auto_approved"].includes(String(o.review_status))) throw new HttpError(404, "This opportunity is no longer available.");
    if (o.duplicate_of) {
      id = Number(o.duplicate_of);
      continue;
    }
    if (!FUNDING.includes(o.type)) throw new HttpError(400, "The application helper works for bursaries and scholarships for now.");
    return o;
  }
  throw new HttpError(404, "This opportunity is no longer available.");
}

interface Contact {
  full_name: string;
  email: string;
  phone: string;
}

async function loadCandidate(userId: string) {
  const { data: p } = await adminClient().from("profiles")
    .select("full_name, contact_email, whatsapp_number, parsed_profile, preferences").eq("id", userId).maybeSingle();
  if (!p) throw new HttpError(400, "Finish setting up your profile first.");
  const pp = (p.parsed_profile ?? {}) as Record<string, unknown>;
  const prefs = (p.preferences ?? {}) as Record<string, unknown>;
  // What the model sees: no name, email or phone number.
  const candidate = {
    headline: pp.headline ?? null,
    location: pp.location ?? null,
    education: pp.education ?? [],
    certifications: pp.certifications ?? [],
    skills: pp.skills ?? [],
    languages: pp.languages ?? [],
    job_titles_held: pp.job_titles_held ?? [],
    total_years_experience: pp.total_years_experience ?? null,
    summary: clip(pp.profile_text, 1500),
    student: pp.student ?? null,
    age: prefs.age ?? (pp.student as Record<string, unknown> | undefined)?.age ?? null,
    citizenship: prefs.citizenship ?? null,
    provinces: prefs.provinces ?? [],
    interests: prefs.target_roles ?? [],
  };
  const phone = typeof p.whatsapp_number === "string" ? p.whatsapp_number.replace(/^\+27/, "0") : "";
  const contact: Contact = {
    full_name: String(p.full_name ?? pp.full_name ?? "").trim(),
    email: String(p.contact_email ?? ""),
    phone,
  };
  return { candidate, contact };
}

function fillTokens(text: string, c: Contact, blank: boolean): string {
  const parts = c.full_name.split(/\s+/).filter(Boolean);
  const map: Record<string, string> = {
    full_name: c.full_name || (blank ? "" : "[your full name]"),
    first_name: parts[0] ?? (blank ? "" : "[your first name]"),
    surname: parts.length > 1 ? parts[parts.length - 1] : (blank ? "" : "[your surname]"),
    email: c.email || (blank ? "" : "[your email]"),
    phone: c.phone || (blank ? "" : "[your phone number]"),
  };
  return text.replace(/\{\{\s*(full_name|first_name|surname|email|phone)\s*\}\}/g, (_, k) => map[k]);
}

// ---------------------------------------------------------------------------

async function aggregatorDomains(): Promise<string[]> {
  const { data } = await adminClient().from("app_settings").select("value").eq("key", "aggregator_domains").maybeSingle();
  return Array.isArray(data?.value) ? data.value : [];
}

// ---------------------------------------------------------------------------

function oppForModel(o: Opp) {
  return {
    title: o.title, organisation: o.organisation, type: o.type, description: clip(o.description, 3000),
    requirements: clip(o.requirements_text, 2000), eligibility: o.eligibility, how_to_apply: clip(o.how_to_apply, 1500),
    apply_url: o.apply_url, apply_email: o.apply_email ? "(an application email address is given)" : null,
    opens: o.opens_date, closes: o.closing_date, closing_text: o.closing_date_text, intake_year: o.intake_year,
    covers: o.coverage, funding: clip(o.funding_text, 500), field_of_study: o.field_of_study_text, degree_level: o.degree_level,
    host_country: o.host_country, host_institution: o.host_institution, work_back: o.work_back_obligation,
  };
}

const publicOpp = (o: Opp) => ({
  id: o.id, type: o.type, title: o.title, organisation: o.organisation, closing_date: o.closing_date,
  closing_date_text: o.closing_date_text, apply_url: o.apply_url ?? o.source_url, apply_email: o.apply_email, how_to_apply: o.how_to_apply,
});

async function dailyLimit(): Promise<number> {
  const { data } = await adminClient().from("app_settings").select("value").eq("key", "apply_helper_daily_limit").maybeSingle();
  const n = Number(data?.value);
  return Number.isFinite(n) && n > 0 ? n : 5;
}

async function ownPack(userId: string, packId: unknown) {
  const { data } = await adminClient().from("application_packs").select("*").eq("id", Number(packId)).eq("user_id", userId).maybeSingle();
  if (!data) throw new HttpError(404, "We could not find that application. It may have been deleted.");
  return data;
}

serve(async (req) => {
  const userId = await requireUser(req);
  const body = await req.json().catch(() => ({})) as Record<string, unknown>;
  const db = adminClient();

  switch (body.op) {
    case "get": {
      const o = await resolveOpportunity(userId, body);
      const { data: pack } = await db.from("application_packs").select("*").eq("user_id", userId).eq("opportunity_id", o.id).maybeSingle();
      return json({ opportunity: publicOpp(o), pack });
    }

    case "start": {
      const o = await resolveOpportunity(userId, body);
      const { data: existing } = await db.from("application_packs").select("*").eq("user_id", userId).eq("opportunity_id", o.id).maybeSingle();
      if (existing?.plan && !body.refresh) return json({ opportunity: publicOpp(o), pack: existing });
      const limit = await dailyLimit();
      await rateLimit(userId, "apply_pack", limit, DAY, `You can start ${limit} applications a day. Your saved ones are still here; try a new one tomorrow.`);

      const [{ candidate }, read] = await Promise.all([loadCandidate(userId), aggregatorDomains().then((b) => readFunderPages(o, b))]);
      const pageText = read.pages.map((p) => `<page url="${p.url}">\n${p.text}\n</page>`).join("\n");
      const pdfText = read.pdfs.map((p, i) => `<pdf n="${i}">${p.label} | ${p.url}</pdf>`).join("\n");
      const plan = await generateJson<Plan>({
        functionName: "apply-helper",
        model: MODEL(),
        system: planSystem,
        parts: [{
          text: `<opportunity>\n${JSON.stringify(oppForModel(o))}\n</opportunity>\n<candidate>\n${JSON.stringify(candidate)}\n</candidate>\n` +
            `${pageText || "<page>No official page could be read.</page>"}\n${pdfText}`,
        }],
        schema: planSchema,
        validate: isPlan,
        temperature: 0.2,
        maxOutputTokens: 4000,
        userId,
      });
      const forms = plan.form_links.map((n) => read.pdfs[n]).filter(Boolean).slice(0, 5);
      const stored = {
        summary: plan.summary,
        eligibility: plan.eligibility.slice(0, 15),
        documents: plan.documents.slice(0, 15),
        questions: plan.questions.slice(0, 6),
        steps: plan.steps.slice(0, 10),
        forms,
        found_on_page: plan.found_on_page && read.pages.length > 0,
        pages_read: read.pages.map((p) => p.url),
      };
      const { data: pack, error } = await db.from("application_packs")
        .upsert({ user_id: userId, opportunity_id: o.id, plan: stored, updated_at: new Date().toISOString() }, { onConflict: "user_id,opportunity_id" })
        .select("*").single();
      if (error) throw error;
      return json({ opportunity: publicOpp(o), pack });
    }

    case "draft": {
      const pack = await ownPack(userId, body.pack_id);
      await rateLimit(userId, "apply_draft", 15, DAY, "You've drafted a lot today. Edit the drafts you have, or try again tomorrow.");
      const facts: Record<string, string> = {};
      for (const [k, v] of Object.entries((body.facts ?? {}) as Record<string, unknown>).slice(0, 12)) {
        if (typeof v === "string" && v.trim()) facts[k.slice(0, 40)] = v.trim().slice(0, 600);
      }
      const pasted = clip(body.pasted_questions, 4000)?.trim() || null;
      const o = await resolveOpportunity(userId, { opportunity_id: pack.opportunity_id });
      const { candidate, contact } = await loadCandidate(userId);
      const questions = (pack.plan?.questions ?? []) as { id: string; question: string }[];
      const factText = questions.filter((q) => facts[q.id]).map((q) => `${q.question}\n${facts[q.id]}`).join("\n\n");
      const out = await generateJson({
        functionName: "apply-helper",
        model: MODEL(),
        system: draftSystem,
        parts: [{
          text: `<opportunity>\n${JSON.stringify(oppForModel(o))}\n</opportunity>\n<plan>\n${JSON.stringify({ summary: pack.plan?.summary, steps: pack.plan?.steps })}\n</plan>\n` +
            `<candidate>\n${JSON.stringify(candidate)}\n</candidate>\n<facts>\n${factText || "None given."}\n</facts>\n<questions>\n${pasted ?? "None."}\n</questions>`,
        }],
        schema: draftSchema,
        validate: isDrafts,
        temperature: 0.5,
        maxOutputTokens: 6000,
        userId,
      });
      const drafts = out.drafts.slice(0, 12).map((d) => ({ heading: d.heading.slice(0, 300), text: fillTokens(d.text, contact, false), word_limit: d.word_limit ?? null }));
      const { data: saved, error } = await db.from("application_packs")
        .update({ facts, pasted_questions: pasted, drafts, checks: out.checks.slice(0, 20), updated_at: new Date().toISOString() })
        .eq("id", pack.id).select("*").single();
      if (error) throw error;
      return json({ pack: saved });
    }

    case "pdf": {
      const pack = await ownPack(userId, body.pack_id);
      const forms = (pack.plan?.forms ?? []) as { url: string }[];
      if (!forms.some((f) => f.url === body.url)) throw new HttpError(400, "That form isn't one we found for this programme.");
      const got = await fetchLimited(String(body.url), 10_000_000);
      const magic = got ? new TextDecoder().decode(got.bytes.slice(0, 5)) : "";
      if (!got || magic !== "%PDF-") throw new HttpError(502, "We couldn't download that form. Download it from the funder's site and upload it here instead.");
      return new Response(got.bytes, {
        headers: { ...corsHeaders, "Content-Type": "application/octet-stream", "Cache-Control": "no-store" },
      });
    }

    case "fill": {
      const pack = await ownPack(userId, body.pack_id);
      await rateLimit(userId, "apply_fill", 10, DAY, "You've filled several forms today. Try again tomorrow.");
      const raw = Array.isArray(body.fields) ? body.fields.slice(0, 400) : [];
      const fields = raw.map((f: Record<string, unknown>) => ({
        id: String(f.id ?? "").slice(0, 60),
        label: String(f.label ?? "").slice(0, 200),
        kind: ["text", "checkbox", "choice", "line"].includes(String(f.kind)) ? String(f.kind) : "text",
        ...(Array.isArray(f.options) ? { options: f.options.slice(0, 30).map((x) => String(x).slice(0, 80)) } : {}),
      })).filter((f) => f.id);
      if (fields.length === 0) throw new HttpError(400, "We couldn't find anything to fill on that form.");
      const o = await resolveOpportunity(userId, { opportunity_id: pack.opportunity_id });
      const { candidate, contact } = await loadCandidate(userId);
      const drafts = (pack.drafts ?? []) as { heading: string; text: string }[];
      const out = await generateJson({
        functionName: "apply-helper",
        model: MODEL(),
        system: fillSystem,
        parts: [{
          text: `<opportunity>\n${JSON.stringify({ title: o.title, organisation: o.organisation })}\n</opportunity>\n<candidate>\n${JSON.stringify(candidate)}\n</candidate>\n` +
            `<facts>\n${JSON.stringify(pack.facts ?? {})}\n</facts>\n<drafts>\n${JSON.stringify(drafts.map((d) => ({ heading: d.heading, text: d.text })))}\n</drafts>\n` +
            `<fields>\n${fields.map((f) => JSON.stringify(f)).join("\n")}\n</fields>`,
        }],
        schema: fillSchema,
        validate: isFillValues,
        temperature: 0.1,
        maxOutputTokens: 8000,
        userId,
      });
      const byId = new Map(fields.map((f) => [f.id, f]));
      const values = out.values.flatMap((v) => {
        const f = byId.get(v.id);
        if (!f) return [];
        const value = fillTokens(v.value, contact, true).trim();
        if (!value) return [];
        if (f.kind === "choice" && f.options && !f.options.includes(value)) return [];
        if (f.kind === "checkbox" && value !== "yes") return [];
        return [{ id: v.id, value: value.slice(0, 4000) }];
      });
      return json({ values });
    }

    default:
      throw new HttpError(400, "Unknown request.");
  }
});
