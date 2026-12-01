// Settings from the environment (GitHub secrets and variables) and the command line.
//   node dist/crawl.js [--source <slug>] [--force] [--trigger manual] [--no-resolve]

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  if (i === -1) return undefined;
  const next = process.argv[i + 1];
  return next && !next.startsWith("--") ? next : "true";
}

function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing environment variable ${name}`);
  return v;
}

export const config = {
  functionsUrl: required("SUPABASE_FUNCTIONS_URL").replace(/\/$/, ""),
  crawlerSecret: required("CRAWLER_SECRET"),
  geminiKey: required("GEMINI_API_KEY"),
  model: process.env.GEMINI_MODEL_PARSE || "gemini-3.5-flash-lite",
  // Proof of concept: robots.txt is checked and logged, but only enforced when true (addendum section 2).
  respectRobots: (process.env.RESPECT_ROBOTS ?? "false").toLowerCase() === "true",
  maxPagesPerRun: Number(process.env.MAX_PAGES_PER_RUN || 60),
  delaySeconds: Number(process.env.CRAWL_DELAY_SECONDS || 4),
  userAgent: process.env.CRAWLER_USER_AGENT || "OpportunityMatcherBot/0.1 (contact: info@tumbo.org.za)",
  // Leads (Tier 4). Google Search grounding is billed per query: 0 turns it off.
  leadSearchMax: Number(process.env.LEAD_SEARCH_MAX_PER_RUN || 0),
  leadResolveMax: Number(process.env.LEAD_RESOLVE_MAX_PER_RUN || 25),
  runTimeoutMs: 60 * 60_000,
  pageTimeoutMs: 30_000,
  maxConcurrent: 2,
  source: arg("source") || process.env.CRAWL_SOURCE || undefined,
  force: arg("force") === "true" || process.env.CRAWL_FORCE === "true",
  // Lead pages to read first (comma separated), e.g. for checking known cases.
  leadUrls: (arg("lead-urls") || process.env.LEAD_URLS || "").split(",").map((s) => s.trim()).filter(Boolean),
  resolveLeads: arg("no-resolve") !== "true",
  trigger: arg("trigger") || process.env.CRAWL_TRIGGER || "schedule",
};
