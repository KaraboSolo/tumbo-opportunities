// Polite fetching: identified User-Agent, 3-6 s between requests to the same host,
// at most 2 requests at once, 30 s per page, 2 retries with backoff, robots.txt
// checked (enforced only when RESPECT_ROBOTS=true), no cookies, no logins.
import { chromium, type Browser } from "playwright";
import { config } from "./config.js";

export interface Fetched {
  url: string; // final URL after redirects
  status: number;
  contentType: string;
  html?: string;
  bytes?: Uint8Array; // PDFs
  via: "http" | "playwright";
}

// ---------------------------------------------------------------------------
// Concurrency and per-host delay
// ---------------------------------------------------------------------------

let active = 0;
const queue: (() => void)[] = [];
async function slot<T>(fn: () => Promise<T>): Promise<T> {
  if (active >= config.maxConcurrent) await new Promise<void>((r) => queue.push(r));
  active++;
  try {
    return await fn();
  } finally {
    active--;
    queue.shift()?.();
  }
}

const lastHit = new Map<string, number>();
async function politeWait(host: string) {
  const base = config.delaySeconds * 1000;
  // 3-6 s by default (delay 4 s +/- 25%), never below 3 s.
  const gap = Math.max(3000, base * (0.75 + Math.random() * 0.75));
  const wait = (lastHit.get(host) ?? 0) + gap - Date.now();
  lastHit.set(host, Date.now() + Math.max(0, wait));
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
}

// ---------------------------------------------------------------------------
// robots.txt
// ---------------------------------------------------------------------------

const robotsCache = new Map<string, { disallow: string[]; allow: string[] }>();

async function robotsFor(origin: string) {
  if (robotsCache.has(origin)) return robotsCache.get(origin)!;
  const rules = { disallow: [] as string[], allow: [] as string[] };
  try {
    const res = await fetch(`${origin}/robots.txt`, {
      headers: { "User-Agent": config.userAgent },
      signal: AbortSignal.timeout(15_000),
    });
    if (res.ok) {
      const ourName = config.userAgent.split("/")[0].toLowerCase();
      let applies = false;
      for (const raw of (await res.text()).split(/\r?\n/)) {
        const line = raw.replace(/#.*/, "").trim();
        const [key, ...rest] = line.split(":");
        const value = rest.join(":").trim();
        if (/^user-agent$/i.test(key)) applies = value === "*" || value.toLowerCase() === ourName;
        else if (applies && /^disallow$/i.test(key) && value) rules.disallow.push(value);
        else if (applies && /^allow$/i.test(key) && value) rules.allow.push(value);
      }
    }
  } catch {
    // No robots.txt reachable: treat as allowed.
  }
  robotsCache.set(origin, rules);
  return rules;
}

/** True when robots.txt would block this URL for us. */
export async function robotsWouldBlock(url: string): Promise<boolean> {
  const u = new URL(url);
  const rules = await robotsFor(u.origin);
  const path = u.pathname + u.search;
  const match = (p: string) => path.startsWith(p.replace(/\*$/, ""));
  const allowLen = Math.max(0, ...rules.allow.filter(match).map((p) => p.length));
  const disallowLen = Math.max(0, ...rules.disallow.filter(match).map((p) => p.length));
  return disallowLen > allowLen;
}

// ---------------------------------------------------------------------------
// HTTP and browser
// ---------------------------------------------------------------------------

let browser: Browser | null = null;
async function getBrowser(): Promise<Browser> {
  // PLAYWRIGHT_CHANNEL (e.g. "msedge") uses an installed browser for local runs; Actions uses bundled Chromium.
  const channel = process.env.PLAYWRIGHT_CHANNEL;
  browser ??= await chromium.launch({ headless: true, ...(channel ? { channel } : {}) });
  return browser;
}
export async function closeBrowser() {
  await browser?.close();
  browser = null;
}

async function viaHttp(url: string): Promise<Fetched> {
  const res = await fetch(url, {
    headers: { "User-Agent": config.userAgent, Accept: "text/html,application/pdf;q=0.9,*/*;q=0.8" },
    redirect: "follow",
    signal: AbortSignal.timeout(config.pageTimeoutMs),
  });
  const contentType = res.headers.get("content-type") ?? "";
  if (contentType.includes("pdf") || /\.pdf($|\?)/i.test(res.url)) {
    // Trust the bytes, not the link: some ".pdf" links return an HTML page (e.g. a login or error page).
    const bytes = new Uint8Array(await res.arrayBuffer());
    const isPdf = bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46; // %PDF
    if (isPdf) return { url: res.url, status: res.status, contentType: "application/pdf", bytes, via: "http" };
    return { url: res.url, status: res.status, contentType: "text/html", html: new TextDecoder().decode(bytes), via: "http" };
  }
  return { url: res.url, status: res.status, contentType, html: await res.text(), via: "http" };
}

async function viaBrowser(url: string): Promise<Fetched> {
  const b = await getBrowser();
  // A fresh context per page: no cookies or storage carried between pages.
  const context = await b.newContext({ userAgent: config.userAgent, acceptDownloads: false });
  try {
    const page = await context.newPage();
    const res = await page.goto(url, { waitUntil: "domcontentloaded", timeout: config.pageTimeoutMs });
    // Give client-side apps a moment to render listings.
    await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => undefined);
    const contentType = res?.headers()["content-type"] ?? "text/html";
    if (contentType.includes("pdf")) {
      return { url: page.url(), status: res?.status() ?? 0, contentType, bytes: new Uint8Array(await res!.body()), via: "playwright" };
    }
    return { url: page.url(), status: res?.status() ?? 0, contentType, html: await page.content(), via: "playwright" };
  } finally {
    await context.close();
  }
}

const visibleTextLength = (html: string) =>
  html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ").trim().length;

/**
 * Fetches a page: plain HTTP first; the browser when the source asks for it, when HTTP
 * fails (some government TLS chains fail in Node), or when HTTP returns almost no text.
 */
export async function fetchPage(url: string, method: "http" | "playwright"): Promise<Fetched> {
  const host = new URL(url).host;
  let lastError: Error | null = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await slot(async () => {
        await politeWait(host);
        if (method === "playwright") return await viaBrowser(url);
        try {
          const r = await viaHttp(url);
          if (r.html !== undefined && visibleTextLength(r.html) < 200) {
            await politeWait(host);
            return await viaBrowser(url);
          }
          return r;
        } catch {
          await politeWait(host);
          return await viaBrowser(url);
        }
      });
    } catch (err) {
      lastError = err as Error;
      await new Promise((r) => setTimeout(r, 3000 * (attempt + 1)));
    }
  }
  throw lastError ?? new Error("fetch failed");
}

/** Follows a short link (tinyurl, bit.ly) to its destination without downloading the page. */
export async function resolveRedirect(url: string): Promise<string> {
  try {
    const res = await fetch(url, {
      method: "HEAD",
      redirect: "follow",
      headers: { "User-Agent": config.userAgent },
      signal: AbortSignal.timeout(15_000),
    });
    return res.url || url;
  } catch {
    return url;
  }
}
