// Mehlo, the guide on the home page. Open to visitors, so every call is limited per hashed IP address.
//   chat  {messages: [{who: "me" | "bot", text}]} -> {text, items, follow, cta} (AI)
//   voice {}                                     -> a one-use Gemini Live token with Mehlo's brief locked in
import { GoogleGenAI, Modality } from "npm:@google/genai@^3.8.0";
import { adminClient, AI_PAUSED_MESSAGE, env, HttpError, isAiPaused, json, serve } from "../_shared/http.ts";
import { generateJson } from "../_shared/gemini.ts";
import { settingOn } from "../_shared/candidate.ts";
import { RULES, TUMBO } from "./knowledge.ts";

const HOUR = 3600_000, DAY = 24 * HOUR;
const CHAT_MODEL = () => Deno.env.get("GEMINI_MODEL_CHAT") ?? "gemini-3.5-flash-lite";
const LIVE_MODEL = () => Deno.env.get("GEMINI_MODEL_LIVE") ?? "gemini-3.8-live";
const VOICE = () => Deno.env.get("GEMINI_MEHLO_VOICE") ?? "Puck";

interface FeedItem {
  id: number; type: string; title: string; organisation: string | null; location_display: string | null;
  closing_date: string; days_left: number; funding_text: string | null; stipend_text: string | null;
  degree_level?: string | null; field_of_study_text?: string | null; who_for?: string | null;
}

async function visitorKey(req: Request): Promise<string> {
  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || req.headers.get("cf-connecting-ip") || "unknown";
  const salt = Deno.env.get("CRAWLER_SECRET") ?? "tumbo";
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${salt}:${ip}`));
  return Array.from(new Uint8Array(d).slice(0, 16)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Per-visitor and site-wide limits, so a busy day can't run up the Gemini bill. */
async function limit(key: string, action: string, perVisitor: number, windowMs: number, perDay: number, message: string) {
  const db = adminClient();
  const [{ count: mine }, { count: all }] = await Promise.all([
    db.from("visitor_rate_events").select("id", { count: "exact", head: true })
      .eq("key", key).eq("action", action).gte("created_at", new Date(Date.now() - windowMs).toISOString()),
    db.from("visitor_rate_events").select("id", { count: "exact", head: true })
      .eq("action", action).gte("created_at", new Date(Date.now() - DAY).toISOString()),
  ]);
  if ((all ?? 0) >= perDay) throw new HttpError(429, "Mehlo is very busy today. Try again tomorrow, or browse what's open below.");
  if ((mine ?? 0) >= perVisitor) throw new HttpError(429, message);
  await db.from("visitor_rate_events").insert({ key, action });
}

async function feed() {
  const { data } = await adminClient().from("home_feed_cache").select("data").eq("id", 1).maybeSingle();
  const f = (data?.data ?? {}) as { by_type?: Record<string, number>; closing_week?: number; closing_today?: number; funders?: number; closing_soon?: FeedItem[] };
  const items = (f.closing_soon ?? []).slice(0, 40);
  const short = (i: FeedItem) => ({
    id: i.id, type: i.type, title: i.title, organisation: i.organisation, where: i.location_display,
    closes_in_days: i.days_left, value: (i.funding_text ?? i.stipend_text ?? "").slice(0, 80) || undefined,
  });
  const totals = { open_by_type: f.by_type ?? {}, closing_this_week: f.closing_week ?? 0, closing_today: f.closing_today ?? 0, funders: f.funders ?? 0 };
  return { items, totals, listings: { totals, soonest_closing: items.map(short) } };
}

const CTAS = ["join", "explore", "tools", "cv", "letter", "interview", "email", "blog", "events", "about", "app"];

const today = () => new Date().toLocaleDateString("en-ZA", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Johannesburg" });

const chatSchema = {
  type: "object",
  properties: {
    search: { type: "string", nullable: true },
    search_types: { type: "array", items: { type: "string", enum: ["bursary", "scholarship", "learnership", "internship", "apprenticeship", "graduate_programme", "job"] } },
    text: { type: "string" },
    item_ids: { type: "array", items: { type: "integer" } },
    follow: { type: "array", items: { type: "string" } },
    cta: { type: "string", enum: ["none", "join", "explore", "tools", "cv", "letter", "interview", "email", "blog", "events", "about", "app"] },
  },
  required: ["text", "item_ids", "follow", "cta"],
};
interface ChatOut { search?: string | null; search_types?: string[]; text: string; item_ids: number[]; follow: string[]; cta: string }
const isChat = (v: unknown): v is ChatOut => {
  const c = v as ChatOut;
  return !!c && typeof c.text === "string" && Array.isArray(c.item_ids) && Array.isArray(c.follow);
};

const chatSystem = (canSearch: boolean) => `${TUMBO}

${RULES}

TODAY: ${today()}.

WHAT TO RETURN (JSON)
- text: your reply, plain text, no markdown, no lists with symbols. Two to four short sentences.
- item_ids: ids of up to 4 opportunities from <listings>${canSearch ? "" : " or <search_results>"} worth showing as cards under your reply, best first. Empty when none fit. Don't repeat their details at length in text; the cards show them.
- follow: two or three short follow-up questions the person might tap next, in their voice (under 6 words each).
- cta: the one button that best helps next. "join" for personal matches, My Slip, Help me apply, the saved letter writer,
  spoken interview practice or alerts; "explore" to browse everything open; "cv", "letter", "interview" or "email" for
  that free tool when someone wants a CV, a letter, interview prep or an email right now without signing up; "tools"
  for the free tools in general; "blog", "events" or "about" when they ask about those pages; "app" when they ask
  about installing the app or notifications. Otherwise "none".
${canSearch
    ? `- search: when the person asks for a kind of opportunity that <listings> may not cover (a field, a company, a place, a type), set search to two to five keywords (for example "engineering bursary", "Eskom", "learnership Durban") and search_types when the type is clear. You'll then get <search_results> and answer again. Otherwise null.`
    : "- search: null. Use <search_results> if they help; if nothing fits, say so honestly and suggest Explore."}`;

async function chat(req: Request, body: Record<string, unknown>) {
  if (!(await settingOn("mehlo_chat_enabled"))) throw new HttpError(403, "off");
  if (await isAiPaused()) throw new HttpError(503, AI_PAUSED_MESSAGE);
  const key = await visitorKey(req);
  await limit(key, "mehlo_chat", 40, HOUR, 5000, "You've asked a lot this hour. Take a break and come back soon, or join free for your own matches.");

  const raw = Array.isArray(body.messages) ? body.messages.slice(-12) : [];
  const history = raw
    .map((m: Record<string, unknown>) => ({ role: m.who === "me" ? "user" : "model", text: String(m.text ?? "").slice(0, 800).trim() }))
    .filter((m) => m.text);
  if (!history.length || history[history.length - 1].role !== "user") throw new HttpError(400, "Ask Mehlo something first.");

  const { items, listings } = await feed();
  const byId = new Map<number, FeedItem>(items.map((i) => [i.id, i]));
  const contents = history.map((m) => ({ role: m.role, parts: [{ text: m.text }] }));
  const context = `<listings>\n${JSON.stringify(listings)}\n</listings>`;

  const call = (system: string, extra: string) => generateJson<ChatOut>({
    functionName: "mehlo",
    model: CHAT_MODEL(),
    system: `${system}\n\n${context}${extra}`,
    parts: [],
    contents,
    schema: chatSchema,
    validate: isChat,
    temperature: 0.5,
    maxOutputTokens: 1200,
  });

  let out = await call(chatSystem(true), "");
  if (out.search && out.search.trim()) {
    const { data, error: searchError } = await adminClient().rpc("mehlo_search", {
      p_query: out.search.trim().slice(0, 80),
      p_types: out.search_types?.length ? out.search_types : null,
      p_limit: 8,
    });
    if (searchError) console.error(`mehlo_search: ${searchError.message}`);
    const found = (data ?? []) as FeedItem[];
    for (const r of found) byId.set(r.id, r);
    const results = found.map((r) => ({
      id: r.id, type: r.type, title: r.title, organisation: r.organisation, where: r.location_display,
      closes_in_days: r.days_left ?? "not stated", value: (r.funding_text ?? r.stipend_text ?? "").slice(0, 80) || undefined,
      level: r.degree_level ?? undefined, field: r.field_of_study_text ?? undefined, who_for: r.who_for || undefined,
    }));
    out = await call(chatSystem(false), `\n<search_results query="${out.search.replace(/"/g, "")}">\n${JSON.stringify(results)}\n</search_results>`);
  }

  const cards = [...new Set(out.item_ids)].map((id) => byId.get(id)).filter((x): x is FeedItem => !!x).slice(0, 4).map((i) => ({
    id: i.id, type: i.type, title: i.title, organisation: i.organisation, days_left: i.days_left ?? null,
  }));
  return json({
    text: out.text.replace(/\s*[—–]\s*/g, ", ").replace(/\*\*/g, "").trim(),
    items: cards,
    follow: out.follow.filter((f) => typeof f === "string" && f.trim()).slice(0, 3).map((f) => f.slice(0, 60)),
    cta: CTAS.includes(out.cta) ? out.cta : "none",
  });
}

async function voice(req: Request) {
  if (!(await settingOn("mehlo_voice_enabled"))) throw new HttpError(403, "off");
  if (await isAiPaused()) throw new HttpError(503, AI_PAUSED_MESSAGE);
  const key = await visitorKey(req);
  await limit(key, "mehlo_voice", 6, DAY, 400, "You've talked to Mehlo a lot today. You can still type your questions.");
  const { listings } = await feed();
  const model = LIVE_MODEL();
  const brief = `${TUMBO}

${RULES}

TODAY: ${today()}.

YOU ARE SPEAKING OUT LOUD
- This is a voice conversation. Keep each turn to one to three short sentences, natural and friendly, with
  contractions. No lists, no reading out ids, links or long titles in full.
- Start with a short hello ("Hi, I'm Mehlo. What are you looking for?") and wait.
- When you mention an opportunity, give its name, who offers it and roughly when it closes.
- If they want their own matches or help applying, tell them to join free; it takes two minutes.

<listings>
${JSON.stringify(listings)}
</listings>`;

  const ai = new GoogleGenAI({ apiKey: env("GEMINI_API_KEY"), httpOptions: { apiVersion: "v1alpha" } });
  const token = await ai.authTokens.create({
    config: {
      uses: 1,
      expireTime: new Date(Date.now() + 10 * 60_000).toISOString(),
      newSessionExpireTime: new Date(Date.now() + 2 * 60_000).toISOString(),
      liveConnectConstraints: {
        model,
        config: {
          responseModalities: [Modality.AUDIO],
          systemInstruction: brief,
          speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: VOICE() } } },
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          temperature: 0.7,
        },
      },
      httpOptions: { apiVersion: "v1alpha" },
    },
  });
  await adminClient().from("llm_usage").insert({ function_name: "mehlo-live", model, input_tokens: 0, output_tokens: 0, user_id: null });
  return json({ token: token.name, model, max_seconds: 300 });
}

serve(async (req) => {
  const body = await req.json().catch(() => ({})) as Record<string, unknown>;
  if (body.op === "chat") return chat(req, body);
  if (body.op === "voice") return voice(req);
  throw new HttpError(400, "Unknown request.");
});
