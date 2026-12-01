// Embeds opportunities that have no embedding yet, in batches (any type, any source).
// Body: { then?: "match" }  - when all are embedded, trigger match-all-users.
import { adminClient, isAiPaused, json, requireCron, serve, TIME_BUDGET_MS, triggerFunction } from "../_shared/http.ts";
import { embedTexts, toVector } from "../_shared/gemini.ts";
import { opportunityEmbeddingText, type OpportunityRow } from "../_shared/prompts.ts";

const BATCH = 50;

serve(async (req) => {
  requireCron(req);
  if (await isAiPaused()) return json({ paused: true, skipped: "embed-opportunities" });
  const started = Date.now();
  const body = await req.json().catch(() => ({}));
  const db = adminClient();
  let embedded = 0;
  let remaining = true;

  while (Date.now() - started < TIME_BUDGET_MS - 20_000) {
    const { data: rows, error } = await db
      .from("opportunities")
      .select("id, type, title, organisation, city, province, contract_time, contract_type, category_label, description, requirements_text, stipend_text, funding_text, eligibility, enrichment, degree_level, field_of_study_text, host_country, coverage")
      .is("embedding", null)
      .neq("review_status", "rejected")
      .order("id")
      .limit(BATCH);
    if (error) throw error;
    if (!rows || rows.length === 0) {
      remaining = false;
      break;
    }

    const vectors = await embedTexts(
      rows.map((r) => opportunityEmbeddingText(r as OpportunityRow)),
      "RETRIEVAL_DOCUMENT",
      "embed-opportunities",
    );
    const results = await Promise.all(
      rows.map((r, i) => db.from("opportunities").update({ embedding: toVector(vectors[i]) }).eq("id", r.id)),
    );
    const failed = results.find((r) => r.error);
    if (failed?.error) throw failed.error;
    embedded += rows.length;
  }

  if (remaining) {
    triggerFunction("embed-opportunities", body);
  } else if (body.then === "match") {
    triggerFunction("match-all-users", {});
  }

  return json({ embedded, remaining });
});
