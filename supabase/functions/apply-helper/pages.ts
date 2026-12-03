// Reads a funder's own pages for the application helper: official links only, never aggregators.
const UA = "Mozilla/5.0 (compatible; TumboApplyHelper/1.0; +https://tumbo.co.za)";

export interface FunderLinks {
  title: string;
  official_url?: unknown;
  apply_url?: unknown;
  source_url?: unknown;
}

function hostOf(u: string): string | null {
  try {
    const url = new URL(u);
    return url.protocol === "https:" || url.protocol === "http:" ? url.hostname.toLowerCase().replace(/^www\./, "") : null;
  } catch {
    return null;
  }
}

const onList = (host: string, list: string[]) => list.some((d) => host === d || host.endsWith(`.${d}`));

export async function fetchLimited(url: string, maxBytes: number): Promise<{ type: string; bytes: Uint8Array } | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 25_000);
  try {
    const res = await fetch(url, { headers: { "User-Agent": UA, Accept: "text/html,application/pdf;q=0.9,*/*;q=0.5" }, redirect: "follow", signal: ctrl.signal });
    if (!res.ok || !res.body) return null;
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > maxBytes) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(size);
    let at = 0;
    for (const c of chunks) {
      bytes.set(c, at);
      at += c.length;
    }
    return { type: res.headers.get("content-type") ?? "", bytes };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "’", lsquo: "‘", ndash: "–", mdash: "—" };
const decode = (s: string) =>
  s.replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (m, e: string) =>
    e[0] === "#" ? String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ENTITIES[e.toLowerCase()] ?? m);

function readHtml(html: string, base: string) {
  const links: { url: string; text: string }[] = [];
  for (const m of html.matchAll(/<a\b[^>]*href\s*=\s*["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    try {
      const url = new URL(decode(m[1]), base).toString();
      const text = decode(m[2].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim().slice(0, 120);
      links.push({ url, text });
    } catch { /* not a URL */ }
  }
  const text = decode(
    html.replace(/<(script|style|noscript|svg|nav|footer)\b[\s\S]*?<\/\1>/gi, " ")
      .replace(/<br\s*\/?>|<\/(p|div|li|h\d|tr)>/gi, "\n")
      .replace(/<[^>]+>/g, " "),
  ).replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n").trim();
  return { text, links };
}

const RELEVANT = /bursar|scholar|apply|application|funding|eligib|requirement|criteria/i;

export async function readFunderPages(o: FunderLinks, blocked: string[]) {
  const ok = (u: unknown): u is string => {
    if (typeof u !== "string") return false;
    const h = hostOf(u);
    return !!h && !onList(h, blocked) && !/(^|\.)google\.[a-z.]+$/.test(h);
  };
  const start = [o.official_url, o.apply_url, o.source_url].filter(ok);
  const queue = [...new Set(start)];
  const seen = new Set<string>();
  const pages: { url: string; text: string }[] = [];
  const pdfs = new Map<string, string>();
  const isPdf = (u: string) => /\.pdf($|\?)/i.test(u);
  for (const u of queue) if (isPdf(u)) pdfs.set(u, "Linked application document");

  const read = async (url: string) => {
    seen.add(url);
    const got = await fetchLimited(url, 2_000_000);
    if (!got || !/html/i.test(got.type)) return null;
    const { text, links } = readHtml(new TextDecoder().decode(got.bytes), url);
    pages.push({ url, text: text.slice(0, 9000) });
    for (const l of links) {
      if (ok(l.url) && isPdf(l.url) && pdfs.size < 15 && !pdfs.has(l.url)) {
        pdfs.set(l.url, l.text || decodeURIComponent(l.url.split("/").pop() ?? "PDF"));
      }
    }
    return links;
  };

  // The first official link that loads, then up to two of its most relevant same-site links, in parallel.
  for (const url of queue.filter((u) => !isPdf(u))) {
    const links = await read(url);
    if (!links) continue;
    const host = hostOf(url);
    const titleWords = o.title.toLowerCase().split(/\W+/).filter((w) => w.length > 3);
    const next = [...new Map(links.map((l) => [l.url, l])).values()]
      .filter((l) => hostOf(l.url) === host && !seen.has(l.url) && !isPdf(l.url))
      .map((l) => {
        const hay = `${l.text} ${l.url}`.toLowerCase();
        return { url: l.url, score: (RELEVANT.test(hay) ? 2 : 0) + titleWords.filter((w) => hay.includes(w)).length };
      })
      .filter((l) => l.score >= 2)
      .sort((a, b) => b.score - a.score)
      .slice(0, 2);
    await Promise.all(next.map((l) => read(l.url)));
    break;
  }
  return { pages, pdfs: [...pdfs].map(([url, label]) => ({ url, label })) };
}
