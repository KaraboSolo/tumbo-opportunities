// The crawler's only way into Supabase (addendum section 10). Every call carries
// the CRAWLER_SECRET header; the crawler never holds the service role key.
//
// Body: { op, ...args }
//   sources        { source?, force? }                  sources due for a crawl (or one by slug)
//   run_start      { trigger }                          -> { run_id }
//   run_finish     { run_id, counts, errors }
//   log            { run_id, events: [{ source_slug, url, event, detail }] }
//   source_update  { slug, status?, last_error?, success?, hints_note? }
//   page_state     { urls: [] }                         -> cached page hash + extraction per URL
//   cache_put      { url, page_hash, result, model }
//   items          { source_slug, run_id, items: [] }   upsert opportunities -> counts
//   suggestions    { items: [{ name, abbreviation, website }] }
//   dpsa_circular  { pdf_url, label }                   hand a new circular to ingest-gov-circular
//   usage          { rows: [{ model, input_tokens, output_tokens }] }  crawler Gemini usage
//   lead_known     { source_slug, urls }                -> lead URLs already stored (Tier 4)
//   leads_add      { source_slug, leads: [] }           store triaged leads, match existing -> status counts
//   leads_due      { limit }                            leads waiting for an official page
//   lead_resolve   { run_id, lead_id, page_url, items } official extraction for a lead -> status
//   lead_attempt   { lead_id, note }                    no official page found this time
//   search_budget  {}                                   Google searches still allowed today (free allowance)
import { aggregatorList, leadAttempt, leadKnown, leadResolve, leadsAdd, leadsDue } from "./leads.ts";
import { adminClient, env, HttpError, isAiPaused, json, serve, timingSafeEqual, triggerFunction } from "../_shared/http.ts";

const TYPES = ["job", "learnership", "internship", "apprenticeship", "bursary", "scholarship"];
const FUNDING_TYPES = ["bursary", "scholarship"];
const COVERAGE = ["tuition", "living_allowance", "flights", "visa", "health_insurance", "accommodation", "books", "laptop", "research_costs"];
const DEGREE_LEVELS = ["undergraduate", "postgraduate_diploma", "honours", "masters", "phd", "postdoc", "research_visit", "tvet", "other"];
const bool = (v: unknown) => (typeof v === "boolean" ? v : null);

/** Bursary and scholarship fields (verified-funding task). Null for other types. */
async function fundingFields(raw: Item, source: Item, pageUrl: string | null, officialDomains: string[]) {
  if (!FUNDING_TYPES.includes(raw.type)) return {};
  const host = (u: string | null) => {
    try {
      return u ? new URL(u).hostname.replace(/^www\./, "").toLowerCase() : null;
    } catch {
      return null;
    }
  };
  const onOfficial = (h: string | null) => !!h && officialDomains.some((d) => h === d || h.endsWith(`.${d}`));
  // Trust: 0.7 for an extracted official page, +0.1 when it sits on a known official domain.
  const trust = 0.7 + (onOfficial(host(pageUrl)) || onOfficial(host(raw.apply_url ?? null)) ? 0.1 : 0);
  return {
    coverage: Array.isArray(raw.coverage) ? raw.coverage.filter((c: string) => COVERAGE.includes(c)) : [],
    other_costs_text: clean(raw.other_costs_text, 1000),
    is_international: bool(raw.is_international),
    host_country: clean(raw.host_country, 80),
    host_institution: clean(raw.host_institution, 200),
    degree_level: DEGREE_LEVELS.includes(raw.degree_level) ? raw.degree_level : null,
    field_of_study_text: clean(raw.field_of_study_text, 500),
    requires_admission_offer: bool(raw.requires_admission_offer),
    language_requirements: clean(raw.language_requirements, 500),
    typical_window_text: clean(raw.typical_window_text, 300),
    is_recurring: bool(raw.is_recurring),
    official_url: pageUrl,
    verification_status: source.tier === 2 ? "registry_verified" : "official_verified",
    trust_score: Math.round(trust * 100) / 100,
    last_verified_at: new Date().toISOString(),
  };
}
const SOURCE_STATUSES = ["active", "paused", "blocked_login", "broken"];

function requireCrawler(req: Request) {
  const secret = Deno.env.get("CRAWLER_SECRET");
  const given = req.headers.get("x-crawler-secret");
  if (!secret || !given || !timingSafeEqual(secret, given)) throw new HttpError(401, "Unauthorized");
}

async function sha256(text: string): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(hash)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

const norm = (s: unknown) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const clean = (s: unknown, max = 4000) => (typeof s === "string" && s.trim() ? s.trim().slice(0, max) : null);
const validDate = (s: unknown) => (typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null);
const num = (v: unknown) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));

async function sourceBySlug(slug: string) {
  const { data, error } = await adminClient().from("sources").select("*").eq("slug", slug).maybeSingle();
  if (error) throw error;
  if (!data) throw new HttpError(404, `Unknown source ${slug}`);
  return data;
}

// ---------------------------------------------------------------------------
// items
// ---------------------------------------------------------------------------

// deno-lint-ignore no-explicit-any
type Item = Record<string, any>;

interface Counts {
  inserted: number;
  updated: number;
  unchanged: number;
  flagged: number;
  rejected: number;
}

const KEY_FIELDS = ["title", "organisation", "type"] as const;

function keyFieldsChanged(existing: Item, next: Item): string[] {
  const changed: string[] = KEY_FIELDS.filter((k) => norm(existing[k]) !== norm(next[k]));
  // A later closing date is a normal extension; an earlier one, or a big jump, needs a look.
  if (existing.closing_date && next.closing_date && existing.closing_date !== next.closing_date) {
    const days = (Date.parse(next.closing_date) - Date.parse(existing.closing_date)) / 86_400_000;
    if (days < 0 || days > 60) changed.push("closing_date");
  }
  return changed;
}

async function upsertItems(source: Item, runId: number | null, items: Item[]): Promise<Counts> {
  const db = adminClient();
  const counts: Counts = { inserted: 0, updated: 0, unchanged: 0, flagged: 0, rejected: 0 };
  const logs: Item[] = [];
  // Tier 4 sites are discovery only: they create leads, never opportunities.
  if (source.discovery_only) throw new HttpError(400, `${source.slug} is discovery-only; send leads, not items.`);
  const { data: orgs } = await db.from("organisations").select("official_domains");
  const officialDomains = (orgs ?? []).flatMap((o) => o.official_domains ?? []).map((d: string) => d.toLowerCase());
  // Bursaries and scholarships read from an official or registry page go straight to users when
  // nothing is flagged and trust is at least 0.6 (app_settings.auto_approve_funding, on by default).
  const { data: autoSetting } = await db.from("app_settings").select("value").eq("key", "auto_approve_funding").maybeSingle();
  const autoFunding = autoSetting?.value !== false && source.tier <= 2;
  const autoOk = (row: Item) =>
    !!source.auto_approve || (autoFunding && FUNDING_TYPES.includes(row.type) && Number(row.trust_score ?? 0) >= 0.6);

  for (const raw of items) {
    // One bad item never fails the batch: it is logged with the real error and skipped.
    try {
    if (!raw?.title || !TYPES.includes(raw.type)) {
      counts.rejected++;
      logs.push({ url: raw?.page_url ?? null, event: "validation_rejected", detail: { reason: "missing title or type", title: raw?.title } });
      continue;
    }
    const sourceKey = String(raw.source_key || raw.reference_number || `${norm(raw.title)} ${raw.intake_year ?? ""}`)
      .trim().toLowerCase().slice(0, 200);
    const row: Item = {
      type: raw.type,
      source_id: source.id,
      source_name: source.name,
      source_key: sourceKey,
      title: clean(raw.title, 300),
      // Single-funder bursary sources use the registry name, so one funder never appears under
      // several spellings (it feeds the duplicate check). Multi-funder lists keep the extracted name.
      organisation: FUNDING_TYPES.includes(raw.type) && source.organisation
        ? source.organisation
        : clean(raw.organisation, 200) ?? source.organisation,
      description: clean(raw.description, 2000),
      requirements_text: clean(raw.requirements_text, 3000),
      location_display: clean(raw.location_display, 200),
      province: clean(raw.province, 40),
      city: clean(raw.city, 80),
      work_mode: ["onsite", "hybrid", "remote"].includes(raw.work_mode) ? raw.work_mode : "unknown",
      salary_min: raw.type === "job" ? num(raw.salary_min) : null,
      salary_max: raw.type === "job" ? num(raw.salary_max) ?? num(raw.salary_min) : null,
      stipend_text: clean(raw.stipend_text, 500),
      funding_text: clean(raw.funding_text, 1000),
      work_back_obligation: clean(raw.work_back_obligation, 500),
      contract_type: clean(raw.contract_type, 40),
      reference_number: clean(raw.reference_number, 100),
      opens_date: validDate(raw.opens_date),
      closing_date: validDate(raw.closing_date),
      closing_date_text: clean(raw.closing_date_text, 200),
      intake_year: num(raw.intake_year),
      eligibility: raw.eligibility && typeof raw.eligibility === "object" ? raw.eligibility : {},
      how_to_apply: clean(raw.how_to_apply, 400),
      // No separate apply link: "View and apply" opens the official page instead.
      apply_url: clean(raw.apply_url, 1000) ?? clean(raw.page_url, 1000),
      apply_email: clean(raw.apply_email, 200),
      source_url: clean(raw.page_url, 1000),
      mentions_fee: raw.mentions_fee === true,
      extraction_confidence: num(raw.confidence),
      extraction_notes: clean(raw.notes, 1000),
      page_hash: clean(raw.page_hash, 100),
      ...(await fundingFields(raw, source, clean(raw.page_url, 1000), officialDomains)),
      last_seen_at: new Date().toISOString(),
      last_checked_at: new Date().toISOString(),
    };
    // Funding is matched across sources by organisation + title + intake year; other types also use province.
    row.content_hash = await sha256(
      (FUNDING_TYPES.includes(row.type)
        ? [row.organisation, row.title, row.intake_year ?? ""]
        : [row.organisation, row.title, row.intake_year ?? "", row.province ?? ""]).map(norm).join("|"),
    );
    const flags: string[] = Array.isArray(raw.flags) ? raw.flags : [];

    const { data: existing } = await db
      .from("opportunities")
      .select("id, type, title, organisation, closing_date, review_status, page_hash, content_hash, description, requirements_text, trust_score")
      .eq("source_id", source.id)
      .eq("source_key", sourceKey)
      .maybeSingle();

    if (existing) {
      // A trust score lowered by a conflict stays lowered until the lead pipeline rechecks it.
      if (existing.trust_score != null && row.trust_score != null && Number(existing.trust_score) < Number(row.trust_score) &&
        Number(existing.trust_score) < 0.6) row.trust_score = existing.trust_score;
      const changed = keyFieldsChanged(existing, row);
      if (existing.type !== row.type) changed.push("type_changed");
      const contentChanged = existing.description !== row.description || existing.requirements_text !== row.requirements_text ||
        changed.length > 0;
      let review = existing.review_status;
      // Never downgrade an approved or rejected row on a re-crawl, unless key fields changed.
      if (changed.length > 0) review = "pending";
      else if (existing.review_status === "pending" || existing.review_status === "auto_approved") {
        review = flags.length > 0 || !autoOk(row) ? "pending" : "auto_approved";
      }
      if (!contentChanged && existing.closing_date === row.closing_date && review === existing.review_status) {
        await db.from("opportunities").update({ last_seen_at: row.last_seen_at, last_checked_at: row.last_checked_at, page_hash: row.page_hash })
          .eq("id", existing.id);
        counts.unchanged++;
        continue;
      }
      const { error } = await db.from("opportunities").update({
        ...row,
        review_status: review,
        review_note: changed.length ? `Changed on re-crawl: ${changed.join(", ")}` : null,
        ...(contentChanged ? { embedding: null } : {}),
      }).eq("id", existing.id);
      if (error) throw error;
      counts.updated++;
      if (review === "pending") counts.flagged++;
      continue;
    }

    // New row: reopened programme? Same organisation and title from this source, earlier intake or closed.
    const { data: earlier } = await db
      .from("opportunities")
      .select("id, title, organisation, intake_year, closing_date")
      .eq("source_id", source.id)
      .eq("type", row.type)
      .ilike("title", row.title)
      .order("first_seen_at", { ascending: false })
      .limit(5);
    const previous = (earlier ?? []).find((e) =>
      norm(e.organisation) === norm(row.organisation) &&
      ((e.intake_year && row.intake_year && row.intake_year > e.intake_year) ||
        (e.closing_date && row.closing_date && row.closing_date > e.closing_date))
    );

    // Cross-source duplicate: keep the more official source's row.
    const { data: twins } = await db
      .from("opportunities")
      .select("id, source_id, sources(is_official)")
      .eq("content_hash", row.content_hash)
      .neq("source_id", source.id)
      .in("review_status", ["approved", "auto_approved"])
      .is("duplicate_of", null)
      .limit(1);
    const twin = twins?.[0] as { id: number; sources: { is_official: boolean } | null } | undefined;
    const twinOfficial = twin?.sources?.is_official ?? false;
    const thisWins = twin && source.is_official && !twinOfficial;

    const review = flags.length > 0 || !autoOk(row) ? "pending" : "auto_approved";
    const { data: inserted, error } = await db.from("opportunities").insert({
      ...row,
      review_status: review,
      review_note: flags.length ? flags.join("; ") : null,
      reopened_from: previous?.id ?? null,
      duplicate_of: twin && !thisWins ? twin.id : null,
    }).select("id").single();
    if (error) throw error;
    if (twin && thisWins) await db.from("opportunities").update({ duplicate_of: inserted.id }).eq("id", twin.id);
    counts.inserted++;
    if (review === "pending") counts.flagged++;
    } catch (err) {
      counts.rejected++;
      logs.push({
        url: raw?.page_url ?? null,
        event: "ingest_failed",
        detail: { title: raw?.title, error: (err as { message?: string })?.message ?? String(err) },
      });
    }
  }

  if (logs.length > 0) {
    await db.from("crawl_log").insert(logs.map((l) => ({ ...l, run_id: runId, source_id: source.id })));
  }
  return counts;
}

// ---------------------------------------------------------------------------
// DPSA: hand a new circular PDF to the Government reader
// ---------------------------------------------------------------------------

async function dpsaCircular(pdfUrl: string, label: string | null) {
  const db = adminClient();
  const url = new URL(pdfUrl);
  if (!/(^|\.)dpsa\.gov\.za$|(^|\.)gov\.za$/.test(url.hostname)) throw new HttpError(400, "Not a DPSA URL.");

  // "Circular  55 of 2026.pdf" -> number 55, year 2026
  const m = decodeURIComponent(url.pathname).match(/circular\s*(\d+)\s*of\s*(\d{4})/i);
  if (m) {
    const { data: known } = await db.from("gov_circulars").select("id")
      .eq("circular_number", Number(m[1])).eq("year", Number(m[2])).maybeSingle();
    if (known) return { status: "known", circular_id: known.id };
  }
  const { data: byUrl } = await db.from("gov_circulars").select("id").eq("source_url", pdfUrl).maybeSingle();
  if (byUrl) return { status: "known", circular_id: byUrl.id };

  const res = await fetch(pdfUrl, { headers: { "User-Agent": env("CRAWLER_USER_AGENT", "OpportunityMatcherBot/0.1") } });
  if (!res.ok) throw new HttpError(502, `Could not download the circular (${res.status}).`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.length > 50 * 1024 * 1024) throw new HttpError(400, "Circular is larger than 50 MB.");
  const path = m ? `${m[2]}/dpsa-${m[1]}.pdf` : `${new Date().getFullYear()}/dpsa-${Date.now()}.pdf`;
  const { error } = await db.storage.from("circulars").upload(path, bytes, { contentType: "application/pdf", upsert: true });
  if (error) throw error;
  triggerFunction("ingest-gov-circular", { storage_path: path, source_url: pdfUrl });
  return { status: "started", storage_path: path, label };
}

// ---------------------------------------------------------------------------

serve(async (req) => {
  requireCrawler(req);
  const body = await req.json().catch(() => ({}));
  const db = adminClient();

  switch (body.op) {
    case "sources": {
      if (await isAiPaused()) return json({ sources: [], paused: true });
      // A forced run of one named source works even while it is disabled (testing before enabling).
      let q = db.from("sources").select("*").neq("kind", "api");
      q = body.source ? q.eq("slug", body.source) : q.eq("enabled", true);
      const { data, error } = await q.order("id");
      if (error) throw error;
      const now = Date.now();
      const due = (data ?? []).filter((s) => {
        if (body.source && body.force) return true;
        if (!s.enabled || s.status !== "active") return false;
        if (!s.last_crawled_at) return true;
        return now - Date.parse(s.last_crawled_at) >= s.crawl_frequency_hours * 3600_000;
      });
      return json({ sources: due, aggregators: await aggregatorList() });
    }

    case "run_start": {
      const { data, error } = await db.from("crawl_runs").insert({ trigger: String(body.trigger ?? "schedule").slice(0, 40) })
        .select("id").single();
      if (error) throw error;
      return json({ run_id: data.id });
    }

    case "run_finish": {
      const c = body.counts ?? {};
      const { error } = await db.from("crawl_runs").update({
        finished_at: new Date().toISOString(),
        sources_attempted: c.sources_attempted ?? 0,
        pages_fetched: c.pages_fetched ?? 0,
        extractions: c.extractions ?? 0,
        inserted: c.inserted ?? 0,
        updated: c.updated ?? 0,
        flagged: c.flagged ?? 0,
        errors: Array.isArray(body.errors) ? body.errors.slice(0, 100) : [],
      }).eq("id", body.run_id);
      if (error) throw error;
      // New or changed items need embeddings, then the normal matching chain.
      if ((c.inserted ?? 0) + (c.updated ?? 0) > 0) triggerFunction("embed-opportunities", { then: "match" });
      return json({ ok: true });
    }

    case "log": {
      const events: Item[] = Array.isArray(body.events) ? body.events.slice(0, 500) : [];
      const slugs = [...new Set(events.map((e) => e.source_slug).filter(Boolean))];
      const { data: srcs } = slugs.length ? await db.from("sources").select("id, slug").in("slug", slugs) : { data: [] };
      const ids = new Map((srcs ?? []).map((s) => [s.slug, s.id]));
      if (events.length > 0) {
        const { error } = await db.from("crawl_log").insert(events.map((e) => ({
          run_id: body.run_id ?? null,
          source_id: ids.get(e.source_slug) ?? null,
          url: clean(e.url, 1000),
          event: String(e.event).slice(0, 40),
          detail: e.detail ?? null,
        })));
        if (error) throw error;
      }
      return json({ ok: true });
    }

    case "source_update": {
      const patch: Item = { last_crawled_at: new Date().toISOString() };
      if (body.success) {
        patch.last_success_at = patch.last_crawled_at;
        patch.last_error = null;
      }
      if (body.last_error) patch.last_error = String(body.last_error).slice(0, 1000);
      if (SOURCE_STATUSES.includes(body.status)) patch.status = body.status;
      const { error } = await db.from("sources").update(patch).eq("slug", body.slug);
      if (error) throw error;
      return json({ ok: true });
    }

    case "page_state": {
      const urls: string[] = Array.isArray(body.urls) ? body.urls.slice(0, 200) : [];
      const hashes = await Promise.all(urls.map(sha256));
      const { data } = hashes.length
        ? await db.from("extraction_cache").select("url, page_hash, result").in("url_hash", hashes)
        : { data: [] };
      return json({ pages: data ?? [] });
    }

    case "cache_put": {
      const { error } = await db.from("extraction_cache").upsert({
        url_hash: await sha256(String(body.url)),
        url: String(body.url).slice(0, 1000),
        page_hash: String(body.page_hash),
        result: body.result ?? {},
        model: body.model ?? null,
        created_at: new Date().toISOString(),
      });
      if (error) throw error;
      return json({ ok: true });
    }

    case "items": {
      const source = await sourceBySlug(body.source_slug);
      const items: Item[] = Array.isArray(body.items) ? body.items.slice(0, 300) : [];
      return json(await upsertItems(source, body.run_id ?? null, items));
    }

    case "suggestions": {
      const items: Item[] = Array.isArray(body.items) ? body.items.slice(0, 100) : [];
      const rows = items
        .filter((i) => clean(i.name) && clean(i.website))
        .map((i) => ({ name: clean(i.name, 200), abbreviation: clean(i.abbreviation, 40), website: clean(i.website, 300) }));
      if (rows.length > 0) {
        const { error } = await db.from("source_suggestions").upsert(rows, { onConflict: "website", ignoreDuplicates: true });
        if (error) throw error;
      }
      return json({ added: rows.length });
    }

    case "dpsa_circular":
      return json(await dpsaCircular(String(body.pdf_url), clean(body.label, 200)));

    case "search_budget": {
      const { data, error } = await db.rpc("search_budget");
      if (error) throw error;
      return json(Array.isArray(data) ? data[0] : data);
    }

    case "usage": {
      // Gemini token counts from the crawler, for the admin AI usage page.
      const rows: Item[] = Array.isArray(body.rows) ? body.rows.slice(0, 500) : [];
      if (rows.length > 0) {
        await db.from("llm_usage").insert(rows.map((r) => ({
          function_name: "crawler",
          model: String(r.model ?? "unknown").slice(0, 80),
          input_tokens: Math.max(0, Math.round(Number(r.input_tokens) || 0)),
          output_tokens: Math.max(0, Math.round(Number(r.output_tokens) || 0)),
        })));
      }
      return json({ ok: true });
    }

    case "lead_known":
      return json(await leadKnown(String(body.source_slug), Array.isArray(body.urls) ? body.urls.slice(0, 5000).map(String) : []));

    case "leads_add":
      return json(await leadsAdd(String(body.source_slug), Array.isArray(body.leads) ? body.leads : []));

    case "leads_due":
      return json(await leadsDue(Number(body.limit) || 25));

    case "lead_resolve":
      return json(await leadResolve(body.run_id ?? null, Number(body.lead_id), String(body.page_url),
        Array.isArray(body.items) ? body.items.slice(0, 100) : [], upsertItems));

    case "lead_attempt":
      return json(await leadAttempt(Number(body.lead_id), clean(body.note, 1000)));

    default:
      throw new HttpError(400, "Unknown op.");
  }
});
