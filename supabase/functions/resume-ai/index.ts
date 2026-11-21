// Runs when an admin turns AI back on (admin -> set_setting ai_paused=false).
// Catches up on what the pause skipped:
//   1. profiles saved while paused: embed, then match (source "daily", so they are emailed);
//   2. circulars left half-read: continue them;
//   3. the opportunity backlog: embed, then the normal match -> notify chain.
import { adminClient, isAiPaused, json, requireCron, serve, TIME_BUDGET_MS, triggerFunction } from "../_shared/http.ts";
import { embedTexts, toVector } from "../_shared/gemini.ts";
import { matchUser } from "../_shared/matching.ts";
import { type ParsedProfile, type Preferences, profileEmbeddingText, type StudentProfile } from "../_shared/prompts.ts";

serve(async (req) => {
  requireCron(req);
  if (await isAiPaused()) return json({ paused: true });
  const started = Date.now();
  const db = adminClient();

  const { data: waiting, error } = await db
    .from("profiles")
    .select("id, parsed_profile, preferences, embedding")
    .eq("awaiting_ai", true)
    .limit(200);
  if (error) throw error;

  let matched = 0, failed = 0;
  for (const p of waiting ?? []) {
    if (Date.now() - started > TIME_BUDGET_MS - 40_000) break;
    try {
      if (!p.embedding) {
        const pp = (p.parsed_profile ?? {}) as Record<string, unknown>;
        const text = profileEmbeddingText(
          pp.is_cv ? (pp as unknown as ParsedProfile) : null,
          { target_roles: [], provinces: [], cities: [], remote_ok: false, min_salary_zar: null, job_types: [], aiming_seniority: null, ...(p.preferences as Partial<Preferences>) },
          (pp.student as StudentProfile | null | undefined) ?? null,
        );
        const [vector] = await embedTexts([text], "RETRIEVAL_QUERY", "resume-ai", p.id);
        await db.from("profiles").update({ embedding: toVector(vector) }).eq("id", p.id);
      }
      await matchUser(p.id, { onlyNew: false, source: "daily" });
      await db.from("profiles").update({ awaiting_ai: false }).eq("id", p.id);
      matched++;
    } catch (err) {
      failed++;
      console.error(`resume-ai: a user failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  const more = (waiting?.length ?? 0) > matched + failed;

  // Circulars that were being read when AI was paused.
  const { data: circulars } = await db.from("gov_circulars").select("id").eq("status", "processing");
  for (const c of circulars ?? []) triggerFunction("ingest-gov-circular", { circular_id: c.id });

  if (more) {
    triggerFunction("resume-ai", {});
  } else {
    // Backlog of opportunities, then match everyone with new items, then email.
    triggerFunction("embed-opportunities", { then: "match" });
  }
  return json({ matched, failed, more, circulars: circulars?.length ?? 0 });
});
