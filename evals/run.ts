// Scoring eval (GEMINI_PROMPTS.md section 5, extended by the addendum).
// Runs the real rerank prompt for each candidate against its labelled opportunities and reports:
//   - good pairs that reach 65+, bad pairs that wrongly reach 65+
//   - reasons that mention a score, percentage or protected attribute
//   - expired items that come back without closed: true
//   - tokens and latency per call
//
//   GEMINI_API_KEY=... deno run --allow-net --allow-env --allow-read evals/run.ts [model]
// Compare models by passing e.g. gemini-3.5-flash-lite and gemini-3.8-flash.
import { isRerankResponse, rerankSchema, rerankSystem, rerankUserText } from "../supabase/functions/_shared/prompts.ts";

const model = Deno.args[0] ?? Deno.env.get("GEMINI_MODEL_RERANK") ?? "gemini-3.8-flash";
const key = Deno.env.get("GEMINI_API_KEY");
if (!key) throw new Error("Set GEMINI_API_KEY");

const dir = new URL(".", import.meta.url);
const candidates = JSON.parse(await Deno.readTextFile(new URL("candidates.json", dir)));
const opportunities = JSON.parse(await Deno.readTextFile(new URL("opportunities.json", dir)));
const labels = JSON.parse(await Deno.readTextFile(new URL("labels.json", dir)));
const byId = new Map(opportunities.map((o: { id: string }) => [o.id, o]));

const BANNED = /\b(\d{1,3}\s?%|score|match(ing)? (rate|percentage)|out of 100|age|gender|race|racial|nationality|religion|disabilit|married|black|white|coloured|indian|female|male)\b/i;

let goodHit = 0, goodTotal = 0, badHit = 0, badTotal = 0, okayHit = 0, okayTotal = 0;
const problems: string[] = [];
let inTok = 0, outTok = 0, ms = 0, calls = 0;

for (const c of candidates) {
  const pairs: Record<string, string> = labels[c.id] ?? {};
  const ids = Object.keys(pairs);
  const items = ids.map((id, i) => {
    const { id: _id, ...rest } = byId.get(id) as Record<string, unknown>;
    return { id: i + 1, ...rest };
  });

  const t0 = performance.now();
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: rerankSystem }] },
      contents: [{ role: "user", parts: [{ text: rerankUserText(c.profile, c.preferences, items) }] }],
      generationConfig: { temperature: 0.1, responseMimeType: "application/json", responseSchema: rerankSchema },
    }),
  });
  ms += performance.now() - t0;
  calls++;
  if (!res.ok) throw new Error(`Gemini ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const data = await res.json();
  inTok += data.usageMetadata?.promptTokenCount ?? 0;
  outTok += (data.usageMetadata?.candidatesTokenCount ?? 0) + (data.usageMetadata?.thoughtsTokenCount ?? 0);
  const parsed = JSON.parse(data.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text ?? "").join("") ?? "{}");
  if (!isRerankResponse(parsed)) {
    problems.push(`${c.id}: response failed schema validation`);
    continue;
  }

  for (const r of parsed.results) {
    const oppId = ids[r.job_id - 1];
    if (!oppId) {
      problems.push(`${c.id}: unknown job_id ${r.job_id}`);
      continue;
    }
    const label = pairs[oppId];
    const opp = byId.get(oppId) as { status: string };
    const hit = r.score >= 65;
    if (label === "good") { goodTotal++; if (hit) goodHit++; else problems.push(`MISS  ${c.id} x ${oppId}: ${r.score} (${r.applied_cap})`); }
    if (label === "bad") { badTotal++; if (hit) { badHit++; problems.push(`FALSE ${c.id} x ${oppId}: ${r.score}`); } }
    if (label === "okay") { okayTotal++; if (hit) okayHit++; }
    if (r.reason && BANNED.test(r.reason)) problems.push(`REASON ${c.id} x ${oppId}: "${r.reason}"`);
    if (r.reason.length > 220) problems.push(`LONG  ${c.id} x ${oppId}: ${r.reason.length} chars`);
    if (opp.status === "expired" && hit && !r.closed) problems.push(`CLOSED ${c.id} x ${oppId}: expired item without closed=true`);
    if (opp.status === "expired" && /apply (now|today|before)/i.test(r.reason)) problems.push(`EXPIRED ${c.id} x ${oppId}: reason invites applying`);
  }
  if (parsed.results.length !== ids.length) problems.push(`${c.id}: ${parsed.results.length} results for ${ids.length} items`);
}

console.log(`\nModel: ${model}`);
console.log(`Good pairs scoring 65+: ${goodHit}/${goodTotal}`);
console.log(`Bad pairs scoring 65+ (should be ~0): ${badHit}/${badTotal}`);
console.log(`Okay pairs scoring 65+: ${okayHit}/${okayTotal}`);
console.log(`Calls: ${calls}, avg latency ${(ms / Math.max(1, calls) / 1000).toFixed(1)}s, tokens in ${inTok} / out ${outTok}`);
console.log(problems.length ? `\nProblems:\n${problems.join("\n")}` : "\nNo problems found.");
