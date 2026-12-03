// Imports a list of bursaries and scholarships that the admin supplies as Tier 4 leads.
//   node dist/import-leads.js imports/2026-12-03-admin-lists.txt
// One line per item: name | funder | closing (as given) | link | host country (blank = South Africa).
// Lines starting with # are comments. Only these structured fields are sent; nothing is published
// until the lead pipeline reads the funder's own page. Duplicates are found by the server in code
// (same funder, similar title) against published records and every stored lead. No AI is used here.
import { readFileSync } from "node:fs";
import { api, type Lead } from "./api.js";

const SOURCE = "manual-list";

function isoDate(text: string): string | null {
  const m = text.match(/\b(20\d\d)-(\d\d)-(\d\d)\b/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

function url(text: string): string | null {
  try {
    const u = new URL(text.trim());
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
  } catch {
    return null;
  }
}

const slug = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80);

export function parse(text: string): Lead[] {
  const leads: Lead[] = [];
  const usedUrls = new Set<string>();
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const [name = "", funder = "", closing = "", link = "", country = ""] = line.split("|").map((p) => p.trim());
    if (!name) continue;
    const official = url(link);
    // Lead URLs are unique per source: items that share a page (or have none) get their own anchor.
    let leadUrl = official ?? `https://manual-list.invalid/${slug(name)}`;
    if (usedUrls.has(leadUrl)) leadUrl = `${leadUrl.replace(/#.*$/, "")}#${slug(name)}`;
    usedUrls.add(leadUrl);
    const year = name.match(/\b(20\d\d)\b/)?.[1];
    const closingIso = isoDate(closing);
    const claimed: Record<string, unknown> = {};
    if (closingIso) claimed.closing_date_iso = closingIso;
    if (closing && !closingIso) claimed.closing_date = closing;
    if (year) claimed.intake_year = Number(year);
    if (country) claimed.host_country = country;
    leads.push({
      lead_url: leadUrl,
      title: name,
      organisation_guess: funder || null,
      type_guess: /scholar|fellowship|award|studentship|grant|stipendium|burslar/i.test(name) && !/bursary/i.test(name) ? "scholarship" : "bursary",
      claimed,
      official_url_candidates: official ? [official] : [],
      scam_signals: [],
      search_queries: [`${funder ? `"${funder}" ` : ""}${name.replace(/\b20\d\d(\/20\d\d)?\b/g, "").trim()} application`],
      confidence: 0.8,
    });
  }
  return leads;
}

async function main() {
  const file = process.argv[2];
  if (!file) throw new Error("Usage: node dist/import-leads.js <file>");
  const leads = parse(readFileSync(file, "utf8"));
  console.log(`${leads.length} items read from ${file}`);
  const totals: Record<string, number> = {};
  // The server takes up to 200 per call (CPU-bound matching, so 20 at a time) and checks each against everything stored before it.
  for (let i = 0; i < leads.length; i += 20) {
    const { statuses } = await api.leadsAdd(SOURCE, 0, leads.slice(i, i + 20));
    for (const [k, v] of Object.entries(statuses)) totals[k] = (totals[k] ?? 0) + v;
  }
  const stored = Object.values(totals).reduce((a, b) => a + b, 0);
  console.log(JSON.stringify({ stored, skipped_already_imported: leads.length - stored, ...totals }));
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
