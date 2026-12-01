// Turns HTML into main-content text plus links, and spots login walls and bot checks.
import * as cheerio from "cheerio";
import { createHash } from "node:crypto";

export interface CleanPage {
  title: string;
  text: string;
  links: { href: string; text: string }[];
}

const TRACKING = /^(utm_[a-z]+|fbclid|gclid|mc_cid|mc_eid|_hs[a-z]+|hsctatracking)$/i;

/** Absolute URL without tracking parameters or fragments. */
export function cleanUrl(href: string, base?: string): string | null {
  try {
    const u = new URL(href, base);
    if (!/^https?:$/.test(u.protocol)) return null;
    for (const k of [...u.searchParams.keys()]) if (TRACKING.test(k)) u.searchParams.delete(k);
    u.hash = "";
    return u.toString();
  } catch {
    return null;
  }
}

export function cleanHtml(html: string, baseUrl: string): CleanPage {
  const $ = cheerio.load(html);
  const title = $("title").first().text().trim();

  const links: { href: string; text: string }[] = [];
  $("a[href]").each((_, el) => {
    const href = cleanUrl($(el).attr("href") ?? "", baseUrl);
    if (href) links.push({ href, text: $(el).text().replace(/\s+/g, " ").trim().slice(0, 200) });
  });

  $("script, style, noscript, iframe, svg, nav, header, footer, aside, form[role=search], [role=navigation], .cookie, #cookie").remove();
  const main = $("main").first().length ? $("main").first() : $("article").first().length ? $("article").first() : $("body");
  // Keep line structure: block elements become new lines.
  main.find("br").replaceWith("\n");
  main.find("p, div, li, h1, h2, h3, h4, h5, h6, tr, section").each((_, el) => {
    $(el).append("\n");
  });
  const text = main.text().replace(/[ \t ]+/g, " ").replace(/\n\s*\n+/g, "\n").trim();
  return { title, text, links };
}

export const sha256 = (data: string | Uint8Array) => createHash("sha256").update(data).digest("hex");

/** A page that wants a login before showing listings. */
export function looksLikeLoginWall(html: string, text: string): boolean {
  const hasPassword = /<input[^>]+type=["']?password/i.test(html);
  const loginWords = /(log ?in|sign ?in|register) (to|in order to) (view|see|apply|access)|please (log ?in|sign ?in)/i.test(text);
  // Only short pages count: long public pages often say "register to apply" about a programme.
  return text.length < 3000 && (hasPassword || loginWords);
}

/** A bot-verification or CAPTCHA page. The crawler never tries to get past these. */
export function looksLikeBotCheck(html: string, text: string): boolean {
  return /request is being verified|checking your browser|verify you are human|cf-challenge|captcha|are you a robot/i
    .test(text + " " + html.slice(0, 5000)) && text.length < 1500;
}
