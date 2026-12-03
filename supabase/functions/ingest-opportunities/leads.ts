// Leads and verification (bursaries task, section 9), server side.
// Leads are never shown to users. Only data extracted from an official page becomes an opportunity;
// a lead's claims are kept as third-party evidence and compared field by field (official wins).
import { adminClient, HttpError } from "../_shared/http.ts";
import { baseDomain, bestMatch, type Candidate, compareClaims, findOrg, norm, type Org, trustScore } from "../_shared/leadmatch.ts";

// deno-lint-ignore no-explicit-any
type Item = Record<string, any>;
type Opp = Item & Candidate;
type Upsert = (source: Item, runId: number | null, items: Item[]) => Promise<{ inserted: number; updated: number; rejected: number }>;

const clean = (s: unknown, max = 500) => (typeof s === "string" && s.trim() ? s.trim().slice(0, max) : null);
const hostOf = (u: string | null | undefined) => {
  try {
    return u ? new URL(u).hostname.toLowerCase().replace(/^www\./, "") : "";
  } catch {
    return "";
  }
};
const onList = (h: string, list: string[]) => !!h && list.some((d) => h === d || h.endsWith(`.${d}`));
const TRUSTED = [".gov.za", ".ac.za", ".gov.uk", ".ac.uk", ".europa.eu", ".gov", ".edu"];
const RETRY_HOURS = 84; // three attempts, three and a half days apart: about seven days in all

const FUNDING_COLUMNS =
  "id, title, organisation, intake_year, opens_date, closing_date, closing_date_text, typical_window_text, host_country, apply_url, official_url, mentions_fee";

async function orgs(): Promise<Org[]> {
  const { data, error } = await adminClient().from("organisations").select("id, name, aliases, official_domains, apply_domains, careers_urls");
  if (error) throw error;
  return (data ?? []) as Org[];
}

async function aggregators(): Promise<string[]> {
  const { data } = await adminClient().from("app_settings").select("value").eq("key", "aggregator_domains").maybeSingle();
  return Array.isArray(data?.value) ? data.value : [];
}

export async function aggregatorList() {
  return aggregators();
}

/** Published funding records. verifiedOnly leaves out the ones published from admin lists before an official page was read. */
async function fundingRows(verifiedOnly = false): Promise<Opp[]> {
  let q = adminClient().from("opportunities").select(FUNDING_COLUMNS)
    .in("type", ["bursary", "scholarship"]).is("duplicate_of", null).eq("withdrawn", false)
    .neq("review_status", "rejected");
  if (verifiedOnly) q = q.or("verification_status.is.null,verification_status.neq.unverified");
  const { data, error } = await q.limit(10000);
  if (error) throw error;
  return (data ?? []) as Opp[];
}

async function tier4Source(slug: string) {
  const { data } = await adminClient().from("sources").select("id, slug, discovery_only").eq("slug", slug).maybeSingle();
  if (!data) throw new HttpError(404, `Unknown source ${slug}`);
  if (!data.discovery_only) throw new HttpError(400, `${slug} is not a discovery-only source.`);
  return data;
}

// ---------------------------------------------------------------------------
// Evidence, trust and accuracy
// ---------------------------------------------------------------------------

/** Stores a lead's claims as third-party evidence on an opportunity and refreshes its trust score. */
async function thirdPartyEvidence(opp: Item, lead: Item) {
  const db = adminClient();
  const c = compareClaims(lead, opp);
  // One evidence row per lead page and opportunity: a re-check replaces it.
  await db.from("opportunity_evidence").delete().eq("opportunity_id", opp.id).eq("kind", "third_party").eq("url", lead.lead_url);
  const { error } = await db.from("opportunity_evidence").insert({
    opportunity_id: opp.id,
    kind: "third_party",
    url: lead.lead_url,
    observed_fields: { ...c.observed, explained: c.explained },
    matches_official: c.matches,
    conflicts: c.conflicts,
  });
  if (error) throw error;
  await refreshTrust(opp.id);
  return c;
}

export async function refreshTrust(oppId: number) {
  const db = adminClient();
  const { data: opp } = await db.from("opportunities")
    .select("id, type, official_url, apply_url, content_hash, closing_date, review_status, review_note, verification_status, mentions_fee, source_id")
    .eq("id", oppId).maybeSingle();
  if (!opp || !["bursary", "scholarship"].includes(opp.type) || opp.verification_status === "unverified") return;
  const all = await orgs();
  const official = all.flatMap((o) => o.official_domains ?? []).map((d) => d.toLowerCase());
  const { data: evidence } = await db.from("opportunity_evidence").select("kind, matches_official, conflicts, observed_fields")
    .eq("opportunity_id", oppId);
  const third = (evidence ?? []).filter((e) => e.kind === "third_party");
  const unexplained = third.filter((e) => Object.keys(e.conflicts ?? {}).some((k) => !(e.observed_fields?.explained ?? []).includes(k))).length;
  // A Tier 2 registry listing of the same programme with the same closing date.
  const { data: twins } = opp.content_hash
    ? await db.from("opportunities").select("id, closing_date, sources!inner(tier)").eq("content_hash", opp.content_hash).neq("id", oppId)
    : { data: [] };
  const registryAgrees = (twins ?? []).some((t: Item) => t.sources?.tier === 2 && t.closing_date && t.closing_date === opp.closing_date) ||
    (evidence ?? []).some((e) => e.kind === "registry_listing" && e.matches_official);
  const trust = trustScore({
    onOfficialDomain: onList(hostOf(opp.official_url), official) || onList(hostOf(opp.apply_url), official),
    registryAgrees,
    agreeingThirdParties: third.filter((e) => e.matches_official).length,
    unexplainedConflicts: unexplained,
    scam: !!opp.mentions_fee,
  });
  const patch: Item = { trust_score: trust };
  // Below 0.6 a person checks it before users see it again.
  if (trust < 0.6 && ["approved", "auto_approved"].includes(opp.review_status)) {
    patch.review_status = "pending";
    patch.review_note = `Trust ${trust}: a third-party site disagrees with the official page. See Conflicts.`;
  }
  await db.from("opportunities").update(patch).eq("id", oppId);
}

/** sources.lead_accuracy: compared leads whose claims agree with the official record. */
async function refreshAccuracy(sourceId: number) {
  const db = adminClient();
  const { data: leads } = await db.from("leads").select("lead_url").eq("source_id", sourceId).not("opportunity_id", "is", null);
  const urls = (leads ?? []).map((l) => l.lead_url);
  if (urls.length === 0) return;
  let agree = 0, total = 0;
  for (let i = 0; i < urls.length; i += 200) {
    const { data } = await db.from("opportunity_evidence").select("matches_official").eq("kind", "third_party").in("url", urls.slice(i, i + 200));
    for (const e of data ?? []) {
      total++;
      if (e.matches_official) agree++;
    }
  }
  if (total > 0) await db.from("sources").update({ lead_accuracy: Math.round((agree / total) * 100) / 100 }).eq("id", sourceId);
}

// ---------------------------------------------------------------------------
// Ops
// ---------------------------------------------------------------------------

export async function leadKnown(slug: string, urls: string[]) {
  const source = await tier4Source(slug);
  const known: string[] = [];
  for (let i = 0; i < urls.length; i += 200) {
    const { data } = await adminClient().from("leads").select("lead_url").eq("source_id", source.id).in("lead_url", urls.slice(i, i + 200));
    known.push(...(data ?? []).map((l) => l.lead_url));
  }
  return { known };
}

/** Stage 1 (store and triage outcome) and stage 2 (match existing). */
export async function leadsAdd(slug: string, incoming: Item[]) {
  const db = adminClient();
  const source = await tier4Source(slug);
  const all = await orgs();
  const rows = await fundingRows();
  const statuses: Record<string, number> = {};
  const { data: sameSource } = await db.from("leads").select("id, title, organisation_guess, claimed").eq("source_id", source.id).limit(10000);
  const keyOf = (l: Item) => [norm(l.organisation_guess), norm(l.title), l.claimed?.intake_year ?? ""].join("|");
  const seen = new Map((sameSource ?? []).map((l) => [keyOf(l), l.id]));
  // Near-duplicates (other wording, other lead sites) are found in code: same funder, similar title.
  const { data: otherLeads } = await db.from("leads").select("id, title, organisation_guess, claimed, source_id")
    .not("status", "in", "(rejected,duplicate,suspected_scam)").limit(20000);
  const leadRows: (Candidate & { id: number })[] = (otherLeads ?? []).map((l) => ({
    id: l.id, title: l.title ?? "", organisation: l.organisation_guess, intake_year: l.claimed?.intake_year ?? null,
  }));

  for (const raw of incoming.slice(0, 200)) {
    const lead: Item = {
      source_id: source.id,
      lead_url: clean(raw.lead_url, 1000),
      title: clean(raw.title, 300),
      organisation_guess: clean(raw.organisation_guess, 200),
      type_guess: ["bursary", "scholarship", "other", "unknown"].includes(raw.type_guess) ? raw.type_guess : "unknown",
      claimed: raw.claimed && typeof raw.claimed === "object" ? raw.claimed : {},
      official_url_candidates: Array.isArray(raw.official_url_candidates) ? raw.official_url_candidates.slice(0, 5).map(String) : [],
      scam_signals: Array.isArray(raw.scam_signals) ? raw.scam_signals.slice(0, 5).map(String) : [],
      search_queries: Array.isArray(raw.search_queries) ? raw.search_queries.slice(0, 3).map(String) : [],
      confidence: Number.isFinite(Number(raw.confidence)) ? Number(raw.confidence) : null,
      last_checked_at: new Date().toISOString(),
    };
    if (!lead.lead_url || !lead.title) continue;
    let match: Item | null = null;
    let dupOf: { id: number } | null = null;
    if (lead.type_guess === "other") {
      lead.status = "rejected";
      lead.note = "Not study funding.";
    } else if (lead.scam_signals.length > 0) {
      lead.status = "suspected_scam";
      lead.note = lead.scam_signals.join("; ");
    } else if (lead.type_guess === "unknown" && (lead.confidence ?? 0) < 0.5) {
      lead.status = "rejected";
      lead.note = "Not a specific bursary or scholarship.";
    } else if (seen.has(keyOf(lead))) {
      lead.status = "duplicate";
      lead.note = `Same as lead ${seen.get(keyOf(lead))}.`;
    } else if ((match = bestMatch({ title: lead.title, organisation: lead.organisation_guess, intake_year: lead.claimed.intake_year }, rows, all))) {
      lead.status = "matched_existing";
      lead.opportunity_id = match.id;
    } else if ((dupOf = bestMatch({ title: lead.title, organisation: lead.organisation_guess, intake_year: lead.claimed.intake_year }, leadRows, all))) {
      lead.status = "duplicate";
      lead.note = `Same as lead ${dupOf.id}.`;
    } else {
      match = bestMatch(
        { title: lead.title, organisation: lead.organisation_guess, intake_year: lead.claimed.intake_year, closing_date: lead.claimed.closing_date_iso },
        rows,
        all,
      );
      lead.status = match ? "matched_existing" : "new";
      lead.opportunity_id = match?.id ?? null;
    }
    const { data: saved, error } = await db.from("leads").upsert(lead, { onConflict: "source_id,lead_url", ignoreDuplicates: true })
      .select("id").maybeSingle();
    if (error) throw error;
    if (!saved) continue;
    seen.set(keyOf(lead), saved.id);
    leadRows.push({ id: saved.id, title: lead.title, organisation: lead.organisation_guess, intake_year: lead.claimed.intake_year ?? null });
    if (match) await thirdPartyEvidence(match, lead);
    statuses[lead.status] = (statuses[lead.status] ?? 0) + 1;
  }
  await refreshAccuracy(source.id);
  return { statuses };
}

/** Leads waiting for an official page, with the organisation each one names (if known). */
export async function leadsDue(limit: number) {
  const db = adminClient();
  const before = new Date(Date.now() - RETRY_HOURS * 3600_000).toISOString();
  const { data, error } = await db.from("leads").select("*")
    .in("status", ["new", "resolving"]).lt("attempts", 3)
    .or(`attempts.eq.0,last_checked_at.lt.${before}`)
    .order("first_seen_at").limit(Math.min(limit, 100));
  if (error) throw error;
  const all = await orgs();
  const leads = (data ?? []).map((l) => ({ ...l, organisation_id: findOrg(l.organisation_guess, all)?.id ?? null }));
  const used = new Set(leads.map((l) => l.organisation_id));
  return { leads, organisations: all.filter((o) => used.has(o.id)) };
}

export async function leadAttempt(leadId: number, note: string | null) {
  const db = adminClient();
  const { data: lead } = await db.from("leads").select("attempts").eq("id", leadId).maybeSingle();
  if (!lead) throw new HttpError(404, "Lead not found.");
  const attempts = lead.attempts + 1;
  const status = attempts >= 3 ? "no_official_found" : "resolving";
  await db.from("leads").update({ attempts, status, last_checked_at: new Date().toISOString(), note: clean(note, 1000) }).eq("id", leadId);
  return { status };
}

/** Stages 3.4 to 5 and 7: an official page was extracted for a lead. */
export async function leadResolve(runId: number | null, leadId: number, pageUrl: string, items: Item[], upsert: Upsert) {
  const db = adminClient();
  const { data: lead } = await db.from("leads").select("*").eq("id", leadId).maybeSingle();
  if (!lead) throw new HttpError(404, "Lead not found.");
  const all = await orgs();
  const host = hostOf(pageUrl);
  if (!host || onList(host, await aggregators())) throw new HttpError(400, "An aggregator page is never official.");
  const org = findOrg(lead.organisation_guess, all);
  const orgDomains = org ? [...org.official_domains, ...org.apply_domains].map((d) => d.toLowerCase()) : [];
  // A known funder's page must be on its domains (or a government or university domain).
  if (org && !onList(host, orgDomains) && !TRUSTED.some((s) => `.${host}`.endsWith(s))) return { status: "no_match" };

  // The extracted programme that the lead describes: same funder, same scheme. The lead's year can be
  // the application year rather than the intake year, so a second pass ignores it.
  const want = { title: lead.title, organisation: org?.name ?? lead.organisation_guess, intake_year: lead.claimed?.intake_year, closing_date: lead.claimed?.closing_date_iso };
  const extracted = items as Opp[];
  const item = bestMatch(want, extracted, all) ?? bestMatch(want, extracted, all, { ignoreYear: true });
  if (!item) return { status: "no_match" };
  if (org) item.organisation = org.name;

  // The official record may already exist (crawled from the funder or a registry).
  const existing = bestMatch({ title: item.title, organisation: item.organisation, intake_year: item.intake_year, closing_date: item.closing_date }, await fundingRows(true), all);
  let oppId: number;
  let status: string;
  if (existing) {
    oppId = existing.id;
    status = "matched_existing";
  } else {
    const { data: holder } = await db.from("sources").select("*").eq("slug", "lead-resolved").single();
    item.source_key = [norm(item.organisation), norm(item.title), item.intake_year ?? ""].join(" ").trim().slice(0, 200);
    const counts = await upsert(holder, runId, [{ ...item, page_url: pageUrl }]);
    if (counts.rejected > 0) return { status: "no_match" };
    const { data: row } = await db.from("opportunities").select("id").eq("source_id", holder.id).eq("source_key", item.source_key).single();
    oppId = row!.id;
    status = "resolved";
    await db.from("opportunity_evidence").delete().eq("opportunity_id", oppId).eq("kind", "official_page").eq("url", pageUrl);
    await db.from("opportunity_evidence").insert({
      opportunity_id: oppId,
      kind: "official_page",
      url: pageUrl,
      observed_fields: { closing_date: item.closing_date ?? null, intake_year: item.intake_year ?? null, host_country: item.host_country ?? null },
      matches_official: true,
    });
  }
  // A record published from an admin list for this lead is replaced by the verified one.
  if (lead.opportunity_id && lead.opportunity_id !== oppId) {
    await db.from("opportunities").update({ duplicate_of: oppId }).eq("id", lead.opportunity_id).eq("verification_status", "unverified");
  }
  const { data: opp } = await db.from("opportunities").select(FUNDING_COLUMNS).eq("id", oppId).single();
  await db.from("leads").update({
    status,
    opportunity_id: oppId,
    attempts: lead.attempts + 1,
    last_checked_at: new Date().toISOString(),
    note: `Official page: ${pageUrl}`,
  }).eq("id", leadId);
  const comparison = await thirdPartyEvidence(opp as Opp, lead);

  // Stage 7: an official domain we do not know yet becomes a suggestion for the admin page.
  const knownDomains = all.flatMap((o) => [...o.official_domains, ...o.apply_domains]).map((d) => d.toLowerCase());
  if (!onList(host, knownDomains)) {
    const domain = baseDomain(host);
    await db.from("source_suggestions").upsert({
      name: clean(item.organisation, 200) ?? domain,
      organisation_name: clean(item.organisation, 200),
      domain,
      website: domain,
      sample_url: pageUrl,
      from_lead_id: leadId,
    }, { onConflict: "website", ignoreDuplicates: true });
  }
  await refreshAccuracy(lead.source_id);
  return { status, opportunity_id: oppId, conflicts: comparison.conflicts };
}
