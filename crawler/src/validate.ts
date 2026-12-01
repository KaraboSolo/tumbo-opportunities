// Plain-code validation before anything is saved (addendum section 9).
// reject -> logged as validation_rejected, never published.
// flags  -> saved with review_status "pending" for a person to check.
import type { Source } from "./api.js";
import type { Extracted } from "./extract.js";
import { cleanUrl } from "./clean.js";
import { resolveRedirect } from "./fetcher.js";
import { isBursarySource } from "./bursary.js";

const TYPES = ["job", "learnership", "internship", "apprenticeship", "bursary", "scholarship"];
const NEEDS_CLOSING = ["job", "learnership", "internship", "apprenticeship"];
const FREE_MAIL = /@(gmail|googlemail|yahoo|ymail|hotmail|outlook|live|msn|icloud|aol)\./i;
const SHORTENERS = /^(tinyurl\.com|bit\.ly|t\.co|ow\.ly|goo\.gl|rebrand\.ly|is\.gd|cutt\.ly|shorturl\.at)$/i;
const GUARANTEED = /\bguarantee(d)?\b[^.]{0,40}\b(award|bursary|scholarship|funding|placement|selection)\b|\b(award|bursary|scholarship|funding)\b[^.]{0,40}\bguarantee(d)?\b/i;
const SCAM_TEXT = /(pay|deposit|transfer)\s+(a|the|an)?\s*(registration|admin|administration|processing|placement|uniform|medical|application)?\s*fee|send money|whatsapp only|apply (via|on) whatsapp only|e-?wallet/i;

export type Verdict =
  | { ok: false; reason: string; item: Extracted }
  | { ok: true; item: Extracted; flags: string[] };

const hostOf = (url: string) => new URL(url).hostname.toLowerCase().replace(/^www\./, "");

export function onDomains(url: string, domains: string[]): boolean {
  if (domains.includes("*")) return true;
  const host = hostOf(url);
  return domains.some((d) => host === d.toLowerCase() || host.endsWith(`.${d.toLowerCase()}`));
}

// Edit distance, for look-alike domains such as "eskom-careers.co" or "transnnet.net".
function distance(a: string, b: string): number {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
  }
  return dp[a.length][b.length];
}

const label = (host: string) => host.split(".").slice(0, -1).join(".").replace(/^www\./, "");

function looksAlike(host: string, domains: string[]): boolean {
  const known = domains.filter((d) => d !== "*").map((d) => d.toLowerCase());
  // A domain that is itself on the list is never an imitation (sasolbursaries.com beside sasol.com).
  if (known.some((d) => host === d || host.endsWith(`.${d}`))) return false;
  return known.some((d) => {
    const a = label(host), b = label(d.toLowerCase());
    return a !== b && (distance(a, b) <= 2 || a.replace(/-/g, "") === b.replace(/-/g, "") || a.includes(b) && !host.endsWith(d));
  });
}

/** "Guaranteed award" wording that is not negated. */
function hasGuarantee(text: string): boolean {
  const m = text.match(GUARANTEED);
  if (!m) return false;
  const before = text.slice(Math.max(0, (m.index ?? 0) - 40), m.index).toLowerCase();
  return !/\b(not|never|no|cannot|can't|does not|doesn't)\b/.test(before);
}

/** Payment or WhatsApp-only wording that is not negated ("never pay a fee" is fine). */
function hasScamSignal(text: string): boolean {
  const re = new RegExp(SCAM_TEXT.source, "gi");
  for (const m of text.matchAll(re)) {
    const before = text.slice(Math.max(0, (m.index ?? 0) - 40), m.index).toLowerCase();
    if (!/\b(not|never|no|don't|do not|won't|will not|without)\b/.test(before)) return true;
  }
  return false;
}

function monthsFromToday(date: string): number {
  return (Date.parse(date) - Date.now()) / (30.44 * 86_400_000);
}

export async function validate(source: Source, pageUrl: string, raw: Extracted, pageText: string): Promise<Verdict> {
  const item: Extracted = { ...raw };
  if (!item.title?.trim() || !TYPES.includes(item.type)) return { ok: false, reason: "missing_title_or_type", item };
  const bursaryOnly = isBursarySource(source.opp_types);
  if (bursaryOnly && item.type !== "bursary" && item.type !== "scholarship") return { ok: false, reason: "out_of_scope_type", item };

  const page = cleanUrl(pageUrl);
  if (!page || !onDomains(page, source.allowed_domains)) return { ok: false, reason: "page_off_domain", item };
  item.page_url = page;

  const flags: string[] = [];
  const applyDomains = source.apply_domains.length ? source.apply_domains : source.allowed_domains;

  if (item.apply_url) {
    let url = cleanUrl(item.apply_url, page);
    if (url && SHORTENERS.test(hostOf(url))) url = cleanUrl(await resolveRedirect(url));
    if (!url) {
      item.apply_url = null;
    } else {
      item.apply_url = url;
      const host = hostOf(url);
      if (looksAlike(host, [...source.allowed_domains, ...applyDomains])) {
        // Registries that list many funders (apply_domains "*") review everything anyway, and real funders
        // can sit one letter away from the registry (kaad.de beside daad.de). Elsewhere it is a scam signal.
        if (!applyDomains.includes("*")) return { ok: false, reason: "lookalike_domain", item };
        flags.push(`apply domain ${host} looks like a known domain: check it`);
      }
      if (!onDomains(url, applyDomains)) return { ok: false, reason: "apply_link_off_domain", item };
      if (applyDomains.includes("*")) flags.push("apply link on another organisation's site");
    }
  }

  if (item.mentions_fee === true) return { ok: false, reason: "mentions_fee", item };
  // Only the opportunity's own text: whole pages often carry "we never charge a fee" warnings.
  const text = [item.title, item.description, item.how_to_apply, item.requirements_text].join(" ");
  if (hasScamSignal(text)) return { ok: false, reason: "scam_signals", item };
  if (bursaryOnly && hasGuarantee(text)) return { ok: false, reason: "scam_signals", item };
  if (item.apply_email && FREE_MAIL.test(item.apply_email) && source.is_official) {
    return { ok: false, reason: "free_mail_contact", item };
  }

  if (typeof item.confidence !== "number" || item.confidence < 0.8) flags.push(`low confidence (${item.confidence})`);
  if (item.closing_date) {
    const m = monthsFromToday(item.closing_date);
    if (Number.isNaN(m)) item.closing_date = null;
    else if (m > 18) flags.push("closing date more than 18 months away");
    else if (m < -24) flags.push("closing date more than 24 months ago");
  }
  if (!item.closing_date && NEEDS_CLOSING.includes(item.type)) flags.push("no closing date");
  if (item.is_international === true && !item.host_country) flags.push("international but no host country");

  return { ok: true, item, flags };
}
