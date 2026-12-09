import { PDFDocument, type PDFFont, rgb, StandardFonts } from "pdf-lib";
import { type Letter, today } from "./letter";

// The standard PDF fonts only know Windows-1252: swap the characters people paste that it lacks.
const SAFE: Record<string, string> = { "‘": "'", "’": "'", "“": '"', "”": '"', "–": "-", "—": "-", "…": "...", " ": " ", "•": "-" };
const clean = (s: string) =>
  s.replace(/[‘’“”–—… •]/g, (c) => SAFE[c]).replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF]/g, "");


/**
 * Lays the letter out like one typed in a word processor: A4, 22 mm margins, Helvetica 10.5 pt,
 * the writer's details top right, the date, the recipient, a bold subject line, then the body.
 */
export async function letterPdf(l: Letter, date = today()): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const name = l.sender.split("\n")[0] || "Letter";
  doc.setTitle(`${l.kind === "cover" ? "Cover letter" : "Motivation letter"} - ${clean(name)}`);
  doc.setAuthor(clean(name));
  doc.setCreator("");
  doc.setProducer("");
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  const W = 595.28, H = 841.89, M = 64, size = 10.5, lead = 14.6, para = 8;
  const ink = rgb(0.1, 0.1, 0.12);
  let page = doc.addPage([W, H]);
  let y = H - M;

  const newPageIfNeeded = (need: number) => {
    if (y - need < M) {
      page = doc.addPage([W, H]);
      y = H - M;
    }
  };

  const wrap = (text: string, font: PDFFont, width: number): string[] => {
    const lines: string[] = [];
    for (const raw of text.split("\n")) {
      const words = raw.split(/\s+/).filter(Boolean);
      let line = "";
      for (const w of words) {
        const test = line ? `${line} ${w}` : w;
        if (font.widthOfTextAtSize(test, size) <= width) line = test;
        else {
          if (line) lines.push(line);
          line = w;
        }
      }
      lines.push(line);
    }
    return lines;
  };

  const write = (text: string, opts: { font?: PDFFont; align?: "left" | "right"; after?: number } = {}) => {
    const font = opts.font ?? regular;
    for (const line of wrap(clean(text), font, W - 2 * M)) {
      newPageIfNeeded(lead);
      const x = opts.align === "right" ? W - M - font.widthOfTextAtSize(line, size) : M;
      page.drawText(line, { x, y: y - size, size, font, color: ink });
      y -= lead;
    }
    y -= opts.after ?? 0;
  };

  // Sender block, right aligned, then the date.
  const senderLines = l.sender.split("\n").map((s) => s.trim()).filter(Boolean);
  senderLines.forEach((s, i) => write(s, { align: "right", font: i === 0 ? bold : regular }));
  y -= lead * 0.6;
  write(date, { align: "right", after: lead });

  // Recipient block.
  for (const r of l.recipient.split("\n").map((s) => s.trim()).filter(Boolean)) write(r);
  y -= lead;

  if (l.greeting.trim()) write(l.greeting.trim(), { after: para });
  if (l.subject.trim()) write(l.subject.trim(), { font: bold, after: para });

  for (const p of l.body.split(/\n\s*\n/).map((s) => s.trim()).filter(Boolean)) {
    write(p.replace(/\s*\n\s*/g, " "), { after: para });
  }

  y -= lead * 0.4;
  const closing = l.closing.split("\n").map((s) => s.trim());
  // Keep the sign-off and name together.
  newPageIfNeeded(lead * closing.length);
  for (const c of closing) {
    if (c) write(c);
    else y -= lead;
  }
  return doc.save();
}

export function download(bytes: Uint8Array, filename: string) {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/pdf" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: filename });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
