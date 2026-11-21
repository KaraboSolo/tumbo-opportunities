// The matching funnel: SQL candidates -> Gemini rerank -> keep the best -> save.
import { adminClient } from "./http.ts";
import { generateJson, models } from "./gemini.ts";
import { formatSalary } from "./email.ts";
import { isRerankResponse, rerankSchema, rerankSystem, rerankUserText } from "./prompts.ts";

const MIN_SCORE = Number(Deno.env.get("MATCH_MIN_SCORE") ?? 65);
const MAX_RESULTS = Number(Deno.env.get("MATCH_MAX_RESULTS") ?? 10);
const MAX_CLOSED = 3; // expired items kept per run, so they never crowd out open ones
const CANDIDATE_LIMIT = 40;

interface Candidate {
  id: number;
  type: string;
  title: string;
  organisation: string | null;
  location_display: string | null;
  salary_min: number | null;
  salary_max: number | null;
  salary_is_predicted: boolean;
  stipend_text: string | null;
  funding_text: string | null;
  contract_type: string | null;
  contract_time: string | null;
  description: string | null;
  requirements_text: string | null;
  eligibility: Record<string, unknown>;
  closing_date: string | null;
  status: string;
  posted_at: string | null;
}

/** Drops empty values so the model sees a compact eligibility object. */
function compactEligibility(e: Record<string, unknown>) {
  return Object.fromEntries(
    Object.entries(e ?? {}).filter(([, v]) => v !== null && v !== "" && !(Array.isArray(v) && v.length === 0)),
  );
}

/**
 * Runs the funnel for one user and returns how many matches were saved.
 * source "onboarding" matches are shown on screen and never emailed.
 */
export async function matchUser(userId: string, opts: { onlyNew: boolean; source: "onboarding" | "daily" }) {
  const db = adminClient();
  const startedAt = new Date().toISOString();

  const { data: profile, error } = await db
    .from("profiles")
    .select("parsed_profile, preferences, embedding")
    .eq("id", userId)
    .single();
  if (error) throw error;
  if (!profile.embedding) throw new Error("Profile has no embedding yet");

  const { data: candidates, error: candError } = await db.rpc("candidate_opportunities", {
    p_user_id: userId,
    p_limit: CANDIDATE_LIMIT,
    p_only_new: opts.onlyNew,
  });
  if (candError) throw candError;

  let saved = 0;
  const items = (candidates ?? []) as Candidate[];
  if (items.length > 0) {
    // Short numeric ids for the model, mapped back to real ids below.
    const compact = items.map((o, i) => ({
      id: i + 1,
      type: o.type,
      status: o.status,
      closing_date: o.closing_date,
      title: o.title,
      organisation: o.organisation ?? "Not stated",
      location: o.location_display ?? "",
      ...(o.type === "job"
        ? { salary: formatSalary(o.salary_min, o.salary_max, o.salary_is_predicted) ?? "not stated" }
        : o.type === "bursary" || o.type === "scholarship"
        ? { funding: o.funding_text ?? "not stated" }
        : { stipend: o.stipend_text ?? "not stated" }),
      contract: [o.contract_type, o.contract_time].filter(Boolean).join(", ").replace(/_/g, " ") || "not stated",
      posted: o.posted_at?.slice(0, 10) ?? "",
      eligibility: compactEligibility(o.eligibility),
      requirements: (o.requirements_text ?? "").slice(0, 500),
      description: (o.description ?? "").slice(0, 1000),
    }));

    // Never send contact details or the name to the model. Profile may be student-only.
    const parsed = profile.parsed_profile ?? {};
    const { full_name: _name, ...candidate } = parsed;

    const response = await generateJson({
      functionName: "match-user",
      model: models.rerank(),
      system: rerankSystem,
      parts: [{ text: rerankUserText(candidate, profile.preferences, compact) }],
      schema: rerankSchema,
      validate: isRerankResponse,
      temperature: 0.1,
      userId,
    });

    const seen = new Set<number>();
    const kept = response.results
      .filter((r) => r.job_id >= 1 && r.job_id <= items.length && !seen.has(r.job_id) && seen.add(r.job_id))
      .filter((r) => r.score >= MIN_SCORE && r.reason.trim() !== "")
      .map((r) => ({ r, item: items[r.job_id - 1] }))
      .map(({ r, item }) => ({ r, item, closed: r.closed || item.status === "expired" }));

    // Open items first by score; expired ones ranked below and capped.
    const open = kept.filter((k) => !k.closed).sort((a, b) => b.r.score - a.r.score).slice(0, MAX_RESULTS);
    const closed = kept.filter((k) => k.closed).sort((a, b) => b.r.score - a.r.score).slice(0, MAX_CLOSED);

    const rows = [...open, ...closed].map(({ r, item, closed }) => ({
      user_id: userId,
      job_id: item.id,
      score: r.score,
      reason: r.reason.trim().slice(0, 220),
      gaps: r.gaps.slice(0, 3),
      closed,
      source: opts.source,
      // Closed items are never emailed: mark them as handled.
      ...(closed ? { notified_at: new Date().toISOString() } : {}),
    }));

    if (rows.length > 0) {
      const { error: insError, count } = await db
        .from("matches")
        .upsert(rows, { onConflict: "user_id,job_id", ignoreDuplicates: true, count: "exact" });
      if (insError) throw insError;
      saved = count ?? rows.length;
    }
  }

  const { error: updError } = await db
    .from("profiles")
    .update({ onboarding_status: "matched", last_matched_at: startedAt })
    .eq("id", userId);
  if (updError) throw updError;

  return saved;
}
