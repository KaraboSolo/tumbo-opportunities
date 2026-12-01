// Client for the ingest-opportunities Edge Function: the crawler's only way into Supabase.
import { config } from "./config.js";

export interface Source {
  id: number;
  slug: string;
  name: string;
  organisation: string | null;
  kind: "api" | "pdf_circular" | "html_listing" | "html_portal" | "directory";
  start_urls: string[];
  opp_types: string[];
  fetch_method: "http" | "playwright";
  max_pages_per_run: number;
  allowed_domains: string[];
  apply_domains: string[];
  is_official: boolean;
  auto_approve: boolean;
  status: string;
  tier: number | null;
  discovery_only: boolean;
  hints: {
    link_patterns?: string[];
    mode?: "listing_page";
    pdf_link_pattern?: string;
    feeds?: string[];
    sitemaps?: string[];
    lead_url_pattern?: string;
    skip_months?: number[];
    notes?: string;
  };
}

export interface Lead {
  lead_url: string;
  title: string;
  organisation_guess: string | null;
  type_guess: string;
  // deno-lint-ignore no-explicit-any
  claimed: Record<string, any>;
  official_url_candidates: string[];
  scam_signals: string[];
  search_queries: string[];
  confidence: number;
}

export interface LeadOrg {
  id: number;
  name: string;
  official_domains: string[];
  apply_domains: string[];
  careers_urls: string[];
}

export interface LogEvent {
  source_slug: string;
  url?: string | null;
  event: string;
  detail?: unknown;
}

async function call<T>(op: string, body: Record<string, unknown> = {}): Promise<T> {
  let lastError = "";
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(`${config.functionsUrl}/ingest-opportunities`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-crawler-secret": config.crawlerSecret },
        body: JSON.stringify({ op, ...body }),
        signal: AbortSignal.timeout(120_000),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) return data as T;
      lastError = `${op}: HTTP ${res.status} ${data?.error ?? ""}`;
      if (res.status < 500) break;
    } catch (err) {
      lastError = `${op}: ${(err as Error).message}`;
    }
    await new Promise((r) => setTimeout(r, 2000 * (attempt + 1)));
  }
  throw new Error(lastError);
}

export const api = {
  sources: (source?: string, force?: boolean) => call<{ sources: Source[]; paused?: boolean; aggregators?: string[] }>("sources", { source, force }),
  runStart: (trigger: string) => call<{ run_id: number }>("run_start", { trigger }),
  runFinish: (run_id: number, counts: Record<string, number>, errors: unknown[]) =>
    call("run_finish", { run_id, counts, errors }),
  log: (run_id: number, events: LogEvent[]) => (events.length ? call("log", { run_id, events }) : Promise.resolve()),
  sourceUpdate: (slug: string, patch: { status?: string; last_error?: string; success?: boolean }) =>
    call("source_update", { slug, ...patch }),
  pageState: (urls: string[]) =>
    call<{ pages: { url: string; page_hash: string; result: { opportunities?: unknown[]; setas?: unknown[] } }[] }>(
      "page_state",
      { urls },
    ),
  cachePut: (url: string, page_hash: string, result: unknown, model: string) =>
    call("cache_put", { url, page_hash, result, model }),
  items: (source_slug: string, run_id: number, items: unknown[]) =>
    call<{ inserted: number; updated: number; unchanged: number; flagged: number; rejected: number }>(
      "items",
      { source_slug, run_id, items },
    ),
  suggestions: (items: unknown[]) => call<{ added: number }>("suggestions", { items }),
  dpsaCircular: (pdf_url: string, label: string) =>
    call<{ status: string }>("dpsa_circular", { pdf_url, label }),
  leadKnown: (source_slug: string, urls: string[]) => call<{ known: string[] }>("lead_known", { source_slug, urls }),
  leadsAdd: (source_slug: string, run_id: number, leads: Lead[]) =>
    call<{ statuses: Record<string, number> }>("leads_add", { source_slug, run_id, leads }),
  leadsDue: (limit: number) =>
    call<{ leads: (Lead & { id: number; organisation_id: number | null })[]; organisations: LeadOrg[] }>("leads_due", { limit }),
  leadResolve: (run_id: number, lead_id: number, page_url: string, items: unknown[]) =>
    call<{ status: string; opportunity_id?: number | null }>("lead_resolve", { run_id, lead_id, page_url, items }),
  leadAttempt: (lead_id: number, note: string) =>
    call<{ status: string; opportunity_id?: number | null }>("lead_attempt", { lead_id, note }),
  searchBudget: () =>
    call<{ month_used: number; today_used: number; monthly_limit: number; allowed_today: number }>("search_budget", {}),
  usage: (rows: { model: string; input_tokens: number; output_tokens: number }[]) =>
    (rows.length ? call("usage", { rows }) : Promise.resolve()),
};
