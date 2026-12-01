// Crawler entry point (addendum section 5).
//   load due sources -> fetch -> discover detail pages -> clean text -> skip unchanged
//   -> extract with Gemini -> validate -> send to ingest-opportunities -> log the run.
// One source failing never stops the run.
import { appendFileSync } from "node:fs";
import { api, type LogEvent, type Source } from "./api.js";
import { config } from "./config.js";
import { cleanHtml, cleanUrl, looksLikeBotCheck, looksLikeLoginWall, sha256 } from "./clean.js";
import { closeBrowser, type Fetched, fetchPage, robotsWouldBlock } from "./fetcher.js";
import { type Extracted, extractFromPdf, extractFromText, extractSetas, usage } from "./extract.js";
import { onDomains, validate } from "./validate.js";
import { isBursarySource } from "./bursary.js";
import { discoverLeads, resolveLeads } from "./leads.js";

let aggregators: string[] = [];

const started = Date.now();
const timeLeft = () => config.runTimeoutMs - (Date.now() - started) > 60_000;

const totals = { sources_attempted: 0, pages_fetched: 0, extractions: 0, inserted: 0, updated: 0, flagged: 0 };
const errors: { source: string; error: string }[] = [];

function record(line: Record<string, unknown>) {
  const entry = { at: new Date().toISOString(), ...line };
  console.log(JSON.stringify(entry));
  try {
    appendFileSync("run-log.jsonl", JSON.stringify(entry) + "\n");
  } catch {
    // The log file is a convenience for the Actions artifact only.
  }
}

class SourceStop extends Error {
  constructor(public status: "blocked_login" | "broken", message: string) {
    super(message);
  }
}

// ---------------------------------------------------------------------------

async function crawlSource(runId: number, source: Source) {
  const events: LogEvent[] = [];
  const log = (url: string | null, event: string, detail?: unknown) => {
    events.push({ source_slug: source.slug, url, event, detail });
    record({ source: source.slug, url, event, detail });
  };
  const pageBudget = Math.min(source.max_pages_per_run || 30, config.maxPagesPerRun);
  const mode = isBursarySource(source.opp_types) ? "bursary" : "general";
  let pages = 0;

  async function get(url: string): Promise<Fetched | null> {
    if (pages >= pageBudget || !timeLeft()) return null;
    if (await robotsWouldBlock(url)) {
      log(url, "robots_would_block", { enforced: config.respectRobots });
      if (config.respectRobots) return null;
    }
    pages++;
    totals.pages_fetched++;
    const page = await fetchPage(url, source.fetch_method);
    log(page.url, "fetched", { status: page.status, via: page.via, type: page.contentType.split(";")[0] });
    if (page.status >= 400) throw new Error(`HTTP ${page.status} for ${url}`);
    if (page.html) {
      const c = cleanHtml(page.html, page.url);
      if (looksLikeBotCheck(page.html, c.text)) {
        throw new SourceStop("broken", `Bot-verification page at ${page.url}. Not bypassed; needs permission or manual checks.`);
      }
      if (looksLikeLoginWall(page.html, c.text)) {
        log(page.url, "login_wall");
        throw new SourceStop("blocked_login", `Listings need a login at ${page.url}. Not logged in.`);
      }
    }
    return page;
  }

  // Extract (or reuse the cached extraction when the page text has not changed).
  async function extract(page: Fetched): Promise<{ items: Extracted[]; text: string; hash: string; links: { href: string; text: string }[] }> {
    const c = page.html ? cleanHtml(page.html, page.url) : { text: "", links: [], title: "" };
    const hash = page.bytes ? sha256(page.bytes) : sha256(c.text);
    const { pages: cached } = await api.pageState([page.url]);
    const hit = cached.find((p) => p.url === page.url);
    if (hit && hit.page_hash === hash) {
      log(page.url, "unchanged");
      return { items: (hit.result.opportunities ?? []) as Extracted[], text: c.text, hash, links: c.links };
    }
    totals.extractions++;
    try {
      const result = page.bytes
        ? await extractFromPdf(source.name, page.url, page.bytes, mode)
        : await extractFromText(source.name, page.url, c.text, c.links, mode);
      await api.cachePut(page.url, hash, result, config.model);
      return { items: result.opportunities, text: c.text, hash, links: c.links };
    } catch (err) {
      log(page.url, "extraction_failed", { error: (err as Error).message.slice(0, 500) });
      return { items: [], text: c.text, hash, links: c.links };
    }
  }

  const toSend: Extracted[] = [];
  async function accept(pageUrl: string, hash: string, text: string, items: Extracted[]) {
    for (const raw of items) {
      const v = await validate(source, pageUrl, raw, text);
      if (!v.ok) {
        log(pageUrl, "validation_rejected", {
          reason: v.reason,
          title: v.item.title,
          type: v.item.type,
          organisation: v.item.organisation,
          apply_url: v.item.apply_url,
          mentions_fee: v.item.mentions_fee === true,
        });
        continue;
      }
      toSend.push({ ...v.item, page_hash: hash, flags: v.flags });
    }
  }

  try {
    // ---- Tier 4 discovery-only sources produce leads, never opportunities (handled by the lead pipeline).
    if (source.discovery_only) {
      await discoverLeads(runId, source, aggregators, log, pageBudget);
      return finishSource(source, events, true);
    }

    // ---- DPSA: find the newest circular PDF and hand it to the Government reader.
    if (source.kind === "pdf_circular") {
      if ((source.hints.skip_months ?? []).includes(new Date().getMonth() + 1)) {
        log(null, "skipped", { reason: "No circular is published in December." });
        return finishSource(source, events, true);
      }
      const page = await get(source.start_urls[0]);
      if (!page?.html) throw new Error("Could not load the circulars page.");
      const pattern = new RegExp(source.hints.pdf_link_pattern ?? "\\.pdf$", "i");
      const pdfs = cleanHtml(page.html, page.url).links
        .filter((l) => pattern.test(l.href))
        .map((l) => {
          const m = decodeURIComponent(l.href).match(/circular\s*(\d+)\s*of\s*(\d{4})/i);
          return { ...l, number: m ? Number(m[1]) : 0, year: m ? Number(m[2]) : 0 };
        })
        .sort((a, b) => b.year - a.year || b.number - a.number);
      const newest = pdfs[0];
      if (!newest) throw new Error("No circular PDF links found; check hints.pdf_link_pattern.");
      const r = await api.dpsaCircular(newest.href, newest.text);
      log(newest.href, r.status === "known" ? "unchanged" : "circular_started", { label: newest.text });
      return finishSource(source, events, true);
    }

    // ---- DHET directory: SETA suggestions for the admin page (prompt C).
    if (source.kind === "directory") {
      const page = await get(source.start_urls[0]);
      if (!page?.html) throw new Error("Could not load the directory page.");
      const c = cleanHtml(page.html, page.url);
      totals.extractions++;
      const r = await extractSetas(page.url, c.text, c.links, source.slug === "dhet-setalinks" ? "seta" : "general");
      const { added } = await api.suggestions(r.setas.filter((x) => x.website));
      log(page.url, "suggestions", { found: r.setas.length, added });
      return finishSource(source, events, true);
    }

    // ---- Opportunity sources.
    const patterns = (source.hints.link_patterns ?? []).map((p) => new RegExp(p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
    const detailQueue: string[] = [];
    const seen = new Set<string>();
    // Listing items that pointed to a detail page, kept in case that page has nothing.
    const fallbacks = new Map<string, { pageUrl: string; hash: string; text: string; items: Extracted[] }>();

    for (const start of source.start_urls) {
      const page = await get(start);
      if (!page) break;
      if (patterns.length > 0 && source.hints.mode !== "listing_page") {
        // Follow detail links named by the hints; the listing itself is not extracted.
        const links = page.html ? cleanHtml(page.html, page.url).links : [];
        for (const l of links) {
          if (patterns.some((p) => p.test(l.href)) && onDomains(l.href, source.allowed_domains) && !seen.has(l.href)) {
            seen.add(l.href);
            detailQueue.push(l.href);
          }
        }
        if (links.length > 0 && detailQueue.length === 0) log(page.url, "no_detail_links", { hint: source.hints.link_patterns });
        continue;
      }
      // No hints (or listing mode): extract from the page, then follow detail_url links it reports.
      const ex = await extract(page);
      const withDetail = source.hints.mode === "listing_page" ? [] : ex.items.filter((i) => {
        const u = i.detail_url ? cleanUrl(i.detail_url, page.url) : null;
        return u && u !== page.url && onDomains(u, source.allowed_domains);
      });
      await accept(page.url, ex.hash, ex.text, ex.items.filter((i) => !withDetail.includes(i)));
      for (const i of withDetail) {
        const u = cleanUrl(i.detail_url, page.url)!;
        if (!seen.has(u)) {
          seen.add(u);
          detailQueue.push(u);
          fallbacks.set(u, { pageUrl: page.url, hash: ex.hash, text: ex.text, items: [] });
        }
        fallbacks.get(u)?.items.push(i);
      }
    }

    for (const url of detailQueue) {
      const fallback = fallbacks.get(url);
      const page = await get(url).catch((err) => {
        if (err instanceof SourceStop) throw err;
        log(url, "fetch_failed", { error: (err as Error).message.slice(0, 300) });
        return null;
      });
      if (!page) {
        // Keep what the listing said when the detail page cannot be read.
        if (fallback) await accept(fallback.pageUrl, fallback.hash, fallback.text, fallback.items);
        if (pages >= pageBudget) log(null, "page_cap_reached", { cap: pageBudget, remaining: detailQueue.length - pages });
        if (pages >= pageBudget || !timeLeft()) break;
        continue;
      }
      const ex = await extract(page);
      // A "detail" link can be a general page (e.g. "How to apply") with no programme on it:
      // then the listing page's own extraction is the record.
      if (ex.items.length === 0 && fallback) {
        log(page.url, "detail_empty_used_listing", { listing: fallback.pageUrl, items: fallback.items.length });
        await accept(fallback.pageUrl, fallback.hash, fallback.text, fallback.items);
      } else {
        await accept(page.url, ex.hash, ex.text, ex.items);
      }
    }

    if (toSend.length > 0) {
      for (let i = 0; i < toSend.length; i += 100) {
        const counts = await api.items(source.slug, runId, toSend.slice(i, i + 100));
        totals.inserted += counts.inserted;
        totals.updated += counts.updated;
        totals.flagged += counts.flagged;
        log(null, "ingested", counts);
      }
    }
    return finishSource(source, events, true);
  } catch (err) {
    if (err instanceof SourceStop) {
      log(null, err.status === "blocked_login" ? "login_wall" : "bot_check", { message: err.message });
      await api.log(runId, events);
      await api.sourceUpdate(source.slug, { status: err.status, last_error: err.message });
      return;
    }
    const message = (err as Error).message.slice(0, 500);
    errors.push({ source: source.slug, error: message });
    log(null, "source_failed", { error: message });
    await api.log(runId, events);
    await api.sourceUpdate(source.slug, { last_error: message });
  }

  async function finishSource(s: Source, evts: LogEvent[], success: boolean) {
    await api.log(runId, evts);
    await api.sourceUpdate(s.slug, { success });
  }
}

// ---------------------------------------------------------------------------

async function main() {
  const { run_id } = await api.runStart(config.trigger);
  record({ event: "run_started", run_id, source: config.source ?? "all due", force: config.force, robots: config.respectRobots });
  try {
    const { sources, paused, aggregators: agg } = await api.sources(config.source, config.force);
    aggregators = agg ?? [];
    if (paused) {
      errors.push({ source: "run", error: "AI is paused in the admin portal; nothing crawled." });
      record({ event: "paused", message: "AI is paused in the admin portal. Nothing crawled." });
      return;
    }
    record({ event: "sources_due", sources: sources.map((s) => s.slug) });

    // Two sources at a time; each source fetches one page at a time with polite delays.
    const queue = [...sources];
    await Promise.all(Array.from({ length: config.maxConcurrent }, async () => {
      while (queue.length > 0 && timeLeft()) {
        const s = queue.shift()!;
        totals.sources_attempted++;
        await crawlSource(run_id, s);
      }
    }));

    // Leads waiting for an official page (every scheduled run, or a run of one Tier 4 source).
    const single = config.source ? sources.find((s) => s.slug === config.source) : null;
    if (config.resolveLeads && timeLeft() && (!config.source || single?.discovery_only)) {
      const events: LogEvent[] = [];
      const log = (url: string | null, event: string, detail?: unknown) => {
        events.push({ source_slug: "lead-resolved", url, event, detail });
        record({ source: "lead-resolved", url, event, detail });
      };
      const counts = await resolveLeads(run_id, aggregators, log, config.leadResolveMax).catch((err) => {
        errors.push({ source: "lead-resolved", error: (err as Error).message.slice(0, 500) });
        return {};
      });
      log(null, "leads_resolved", counts);
      await api.log(run_id, events);
    }
  } catch (err) {
    errors.push({ source: "run", error: (err as Error).message });
  } finally {
    await api.usage(usage.splice(0)).catch(() => undefined);
    await closeBrowser();
    await api.runFinish(run_id, totals, errors);
    record({ event: "run_finished", run_id, ...totals, errors: errors.length });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
