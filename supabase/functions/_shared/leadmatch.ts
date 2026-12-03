// Plain-code matching and comparison for leads (bursaries task, section 9). No I/O: unit-tested in leadmatch_test.ts.

// deno-lint-ignore no-explicit-any
type Row = Record<string, any>;

export interface Org {
  id: number;
  name: string;
  aliases: string[];
  official_domains: string[];
  apply_domains: string[];
  careers_urls: string[];
}

export const norm = (s: unknown) =>
  String(s ?? "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, " ").trim();

const ORG_STOP = new Set(["the", "of", "and", "for", "in", "sa", "south", "africa", "african", "limited", "ltd", "pty", "group", "trust", "foundation", "company", "inc", "plc", "soc"]);
// Words that many different organisations share, so they never identify one on their own.
const GENERIC_ORG = new Set([
  "academy", "university", "institute", "institution", "council", "department", "association", "society", "government",
  "provincial", "province", "municipality", "municipal", "local", "district", "metropolitan", "metro", "city", "national",
  "international", "education", "educational", "development", "research", "bank", "services", "service", "holdings",
  "mining", "school", "college", "centre", "center", "agency", "authority", "commission", "board", "fund", "bursary",
  "bursaries", "scholarship", "scholarships", "programme", "program", "network", "initiative", "consortium", "global",
  "world", "chamber", "business", "corporation", "resources", "energy", "health", "public", "office", "ministry", "uk",
  "usa", "us", "nfp", "npc", "npo", "org", "uct", "group",
]);
const TITLE_STOP = new Set([
  "the", "of", "and", "for", "in", "to", "a", "an", "at", "on", "with", "&", "programme", "program", "programmes", "bursary", "bursaries",
  "scholarship", "scholarships", "scheme", "schemes", "fund", "funding", "award", "awards", "fellowship", "fellowships", "grant", "grants",
  "application", "applications", "apply", "open", "now", "call", "intake", "cycle", "students", "student", "study", "studies", "south",
  "african", "africa", "sa", "online", "official", "opportunity", "opportunities", "new", "closing", "date", "dates", "academic", "year",
]);
const SPELLING: Record<string, string> = { master: "masters", doctoral: "phd", doctorate: "phd", undergrad: "undergraduate", postgrad: "postgraduate", honour: "honours" };

const tokens = (s: unknown, stop: Set<string>) =>
  norm(s).split(" ").map((t) => SPELLING[t] ?? t).filter((t) => t && !stop.has(t) && !/^(19|20)\d\d$/.test(t) && t.length > 1);

const acronym = (s: string) => tokens(s, new Set(["the", "of", "and", "for", "in"])).map((t) => t[0]).join("");

/** The registry organisation a free-text name refers to (by name, alias, acronym or a contained name). */
export function findOrg(name: string | null | undefined, orgs: Org[]): Org | null {
  const n = norm(name);
  if (!n) return null;
  const names = (o: Org) => [o.name, ...(o.aliases ?? [])].map(norm).filter(Boolean);
  return orgs.find((o) => names(o).includes(n)) ??
    orgs.find((o) => names(o).some((x) => x.length >= 4 && (` ${n} `.includes(` ${x} `) || ` ${x} `.includes(` ${n} `)))) ??
    orgs.find((o) => n.length >= 3 && !n.includes(" ") && acronym(o.name) === n) ??
    null;
}

/** Two organisation names refer to the same organisation. */
export function sameOrg(a: string | null | undefined, b: string | null | undefined, orgs: Org[]): boolean {
  if (!norm(a) || !norm(b)) return false;
  if (norm(a) === norm(b)) return true;
  const oa = findOrg(a, orgs), ob = findOrg(b, orgs);
  if (oa && ob) return oa.id === ob.id;
  const ta = tokens(a, ORG_STOP), tb = tokens(b, ORG_STOP);
  if (ta.length === 0 || tb.length === 0) return false;
  const [short, long] = ta.length <= tb.length ? [ta, tb] : [tb, ta];
  // One name inside the other ("Sasol" in "Sasol Limited") only when the shorter one has a distinctive
  // word and the longer one adds nothing distinctive: "African Academy" is not "Citrus Academy", and
  // "Rhodes Trust" is not "Mandela Rhodes Foundation".
  if (short.every((t) => long.includes(t)) && short.some((t) => !GENERIC_ORG.has(t)) &&
    long.filter((t) => !short.includes(t)).every((t) => GENERIC_ORG.has(t))) return true;
  // "SAWS" beside "South African Weather Service"
  const one = (x: string[]) => x.length === 1 ? x[0] : null;
  const ac = one(norm(a).split(" ")) ?? one(norm(b).split(" "));
  return !!ac && (acronym(String(a)) === ac || acronym(String(b)) === ac);
}

/** Similarity of two programme titles, ignoring the organisation's own words, years and generic words. */
export function titleSimilarity(a: string, b: string, orgA?: string | null, orgB?: string | null): number {
  const orgWords = new Set([...tokens(orgA, ORG_STOP), ...tokens(orgB, ORG_STOP)]);
  const ta = new Set(tokens(a, TITLE_STOP).filter((t) => !orgWords.has(t)));
  const tb = new Set(tokens(b, TITLE_STOP).filter((t) => !orgWords.has(t)));
  if (ta.size === 0 && tb.size === 0) return 1; // "Sasol Bursary" beside "Sasol Bursary Programme 2027"
  // One title is only generic words ("Scholarship for Students"): it cannot confirm a named programme.
  if (ta.size === 0 || tb.size === 0) return 0.4;
  const both = [...ta].filter((t) => tb.has(t)).length;
  return both / (ta.size + tb.size - both);
}

// Words that name different schemes of one funder: "Shared" and "Master's" are never the same programme.
const SCHEME_WORDS = new Set(["shared", "split", "site", "distance", "masters", "phd", "undergraduate", "postgraduate", "honours",
  "postdoc", "postdoctoral", "fellowship", "mainstream", "foundation", "returning", "matric", "tvet", "diploma", "research", "learning"]);

function schemeClash(a: string, b: string): boolean {
  const sa = new Set(tokens(a, TITLE_STOP).filter((t) => SCHEME_WORDS.has(t)));
  const sb = new Set(tokens(b, TITLE_STOP).filter((t) => SCHEME_WORDS.has(t)));
  if (sa.size === 0 || sb.size === 0) return false;
  return ![...sa].some((t) => sb.has(t));
}

export interface Candidate {
  title: string;
  organisation: string | null;
  intake_year?: number | null;
  closing_date?: string | null;
}

/**
 * The opportunity a lead (or an official extraction) describes, or null.
 * Same organisation, similar title, no clash of scheme words and, when both state one, the same intake year.
 * Ties are broken by an agreeing closing date; a tie that remains is ambiguous and returns null.
 */
export function bestMatch<T extends Candidate>(want: Candidate, rows: T[], orgs: Org[], opts: { ignoreYear?: boolean } = {}): T | null {
  const scored = rows
    .filter((r) => sameOrg(want.organisation, r.organisation, orgs))
    .filter((r) => !schemeClash(want.title, r.title))
    .filter((r) => opts.ignoreYear || !want.intake_year || !r.intake_year || want.intake_year === r.intake_year)
    .map((r) => ({ r, s: titleSimilarity(want.title, r.title, want.organisation, r.organisation) + (want.closing_date && want.closing_date === r.closing_date ? 0.05 : 0) }))
    .filter((x) => x.s >= 0.5)
    .sort((x, y) => y.s - x.s);
  if (scored.length === 0) return null;
  if (scored.length > 1 && Math.abs(scored[0].s - scored[1].s) < 0.01) return null;
  return scored[0].r;
}

// ---------------------------------------------------------------------------
// Compare a lead's claims with the official record (official always wins)
// ---------------------------------------------------------------------------

const COUNTRY: Record<string, string> = { uk: "united kingdom", "great britain": "united kingdom", england: "united kingdom", usa: "united states", us: "united states", "united states of america": "united states", rsa: "south africa", za: "south africa" };
const country = (s: unknown) => COUNTRY[norm(s)] ?? norm(s);
const host = (u: string | null | undefined) => {
  try {
    return u ? new URL(u).hostname.toLowerCase().replace(/^www\./, "") : "";
  } catch {
    return "";
  }
};
/** example.co.za, example.ac.uk, example.org */
export const baseDomain = (h: string) => {
  const parts = h.split(".");
  const n = /\.(co|ac|gov|org|net|edu)\.[a-z]{2}$/.test(h) ? 3 : 2;
  return parts.slice(-n).join(".");
};

/** ISO dates mentioned in free text, e.g. "30 November 2026 for returning bursars". */
export function datesIn(text: string | null | undefined): string[] {
  const months = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
  const out: string[] = [];
  for (const m of String(text ?? "").matchAll(/\b(\d{1,2})(?:st|nd|rd|th)?\s+(january|february|march|april|may|june|july|august|september|october|november|december)\s*,?\s+(20\d\d)\b/gi)) {
    out.push(`${m[3]}-${String(months.indexOf(m[2].toLowerCase()) + 1).padStart(2, "0")}-${m[1].padStart(2, "0")}`);
  }
  for (const m of String(text ?? "").matchAll(/\b20\d\d-\d\d-\d\d\b/g)) out.push(m[0]);
  return out;
}

export interface Comparison {
  observed: Row;
  conflicts: Record<string, [unknown, unknown]>;
  /** Conflicts the official record itself explains (e.g. the returning-bursar date in closing_date_text). */
  explained: string[];
  matches: boolean;
}

export function compareClaims(lead: Row, official: Row): Comparison {
  const c = lead.claimed ?? {};
  const observed: Row = {
    closing_date: c.closing_date_iso ?? null,
    closing_date_text: c.closing_date ?? null,
    intake_year: c.intake_year ?? null,
    host_country: c.host_country ?? null,
    degree_level: c.degree_level ?? null,
    apply_domains: [...new Set((lead.official_url_candidates ?? []).map(host).filter(Boolean))],
    scam_signals: lead.scam_signals ?? [],
  };
  const conflicts: Record<string, [unknown, unknown]> = {};
  const explained: string[] = [];
  if (observed.closing_date && official.closing_date && observed.closing_date !== official.closing_date) {
    conflicts.closing_date = [observed.closing_date, official.closing_date];
    const known = [...datesIn(official.closing_date_text), ...datesIn(official.typical_window_text), official.opens_date].filter(Boolean);
    if (known.includes(observed.closing_date)) explained.push("closing_date");
  }
  if (observed.intake_year && official.intake_year && Number(observed.intake_year) !== Number(official.intake_year)) {
    conflicts.intake_year = [observed.intake_year, official.intake_year];
  }
  if (observed.host_country && official.host_country && country(observed.host_country) !== country(official.host_country)) {
    conflicts.host_country = [observed.host_country, official.host_country];
  }
  const officialHosts = [host(official.apply_url), host(official.official_url)].filter(Boolean).map(baseDomain);
  if (observed.apply_domains.length && officialHosts.length &&
    !observed.apply_domains.some((h: string) => officialHosts.includes(baseDomain(h)))) {
    conflicts.apply_domain = [observed.apply_domains.join(", "), [...new Set(officialHosts)].join(", ")];
  }
  if ((observed.scam_signals as string[]).some((s) => /fee|pay/i.test(s)) && !official.mentions_fee) {
    conflicts.fee_statement = ["lead mentions a fee", "official page does not"];
  }
  return { observed, conflicts, explained, matches: Object.keys(conflicts).length === explained.length };
}

/**
 * Trust score (section 9): 0.7 for an extracted official page, +0.1 on a known official domain,
 * +0.1 when a registry agrees on the closing date, +0.1 when two independent third parties agree,
 * -0.3 for an unexplained conflict, -0.5 for a scam signal. Clamped to 0..1.
 */
export function trustScore(p: { onOfficialDomain: boolean; registryAgrees: boolean; agreeingThirdParties: number; unexplainedConflicts: number; scam: boolean }): number {
  let t = 0.7;
  if (p.onOfficialDomain) t += 0.1;
  if (p.registryAgrees) t += 0.1;
  if (p.agreeingThirdParties >= 2) t += 0.1;
  if (p.unexplainedConflicts > 0) t -= 0.3;
  if (p.scam) t -= 0.5;
  return Math.round(Math.min(1, Math.max(0, t)) * 100) / 100;
}
