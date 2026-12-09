// PDF and Word files for the free tools, made in the browser. Load this module with import() so pdf-lib
// and docx only download when someone actually exports.
import { PDFDocument, type PDFFont, type PDFPage, rgb, StandardFonts } from "pdf-lib";
import {
  AlignmentType, BorderStyle, Document, LevelFormat, Packer, Paragraph, TabStopType, TextRun,
} from "docx";

export interface Contact { name: string; email: string; phone: string; location: string; link: string }
export interface CvEntry { title: string; place: string; years: string; bullets: string[] }
export interface CvDoc {
  contact: Contact;
  headline: string;
  summary: string;
  education: CvEntry[];
  experience: CvEntry[];
  skills: string[];
  languages: string[];
  achievements: string[];
  references: string;
}
export interface LetterDoc {
  sender: string; date: string; recipient: string; greeting: string; subject: string; body: string; closing: string; name: string;
}

const SAFE: Record<string, string> = { "‘": "'", "’": "'", "“": '"', "”": '"', "–": "-", "—": "-", "…": "...", "•": "-" };
const clean = (s: string) => s.replace(/[‘’“”–—…•]/g, (c) => SAFE[c]).replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF]/g, "");
const contactLine = (c: Contact) => [c.phone, c.email, c.location, c.link].map((s) => s.trim()).filter(Boolean);

export function saveFile(bytes: Uint8Array | Blob, filename: string, type: string) {
  const blob = bytes instanceof Blob ? bytes : new Blob([bytes as BlobPart], { type });
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement("a"), { href: url, download: filename });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
const fileBase = (name: string, what: string) => `${(name.trim() || "My").replace(/[^\w\s-]/g, "").replace(/\s+/g, "_")}_${what}`;

// ------------------------------------------------------------------ PDF
class Writer {
  page!: PDFPage;
  y = 0;
  constructor(public doc: PDFDocument, public regular: PDFFont, public bold: PDFFont, public M = 56) { this.newPage(); }
  W = 595.28; H = 841.89;
  newPage() { this.page = this.doc.addPage([this.W, this.H]); this.y = this.H - this.M; }
  need(h: number) { if (this.y - h < this.M) this.newPage(); }
  wrap(text: string, font: PDFFont, size: number, width: number) {
    const out: string[] = [];
    for (const raw of clean(text).split("\n")) {
      let line = "";
      for (const w of raw.split(/\s+/).filter(Boolean)) {
        const t = line ? `${line} ${w}` : w;
        if (font.widthOfTextAtSize(t, size) <= width) line = t;
        else { if (line) out.push(line); line = w; }
      }
      out.push(line);
    }
    return out;
  }
  text(s: string, o: { size?: number; font?: PDFFont; color?: ReturnType<typeof rgb>; indent?: number; lead?: number; align?: "left" | "right" | "center"; after?: number } = {}) {
    const size = o.size ?? 10.5, font = o.font ?? this.regular, lead = o.lead ?? size * 1.42, indent = o.indent ?? 0;
    const width = this.W - 2 * this.M - indent;
    for (const line of this.wrap(s, font, size, width)) {
      this.need(lead);
      const w = font.widthOfTextAtSize(line, size);
      const x = o.align === "right" ? this.W - this.M - w : o.align === "center" ? (this.W - w) / 2 : this.M + indent;
      this.page.drawText(line, { x, y: this.y - size, size, font, color: o.color ?? INK });
      this.y -= lead;
    }
    this.y -= o.after ?? 0;
  }
}
const INK = rgb(0.11, 0.1, 0.29), SOFT = rgb(0.29, 0.29, 0.45), ACCENT = rgb(0.29, 0.08, 0.46);

export async function cvPdf(cv: CvDoc): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(`CV - ${clean(cv.contact.name || "Curriculum vitae")}`);
  doc.setAuthor(clean(cv.contact.name));
  doc.setCreator(""); doc.setProducer("");
  const w = new Writer(doc, await doc.embedFont(StandardFonts.Helvetica), await doc.embedFont(StandardFonts.HelveticaBold));

  w.text(cv.contact.name || "Your name", { size: 24, font: w.bold, lead: 28 });
  if (cv.headline.trim()) w.text(cv.headline, { size: 12, color: ACCENT, after: 2 });
  const cl = contactLine(cv.contact);
  if (cl.length) w.text(cl.join("   |   "), { size: 9.5, color: SOFT });
  w.y -= 6;
  w.page.drawRectangle({ x: w.M, y: w.y, width: w.W - 2 * w.M, height: 2, color: INK });
  w.y -= 14;

  const heading = (t: string) => {
    w.need(40);
    w.y -= 6;
    w.text(t, { size: 12, font: w.bold, color: ACCENT, lead: 15 });
    w.page.drawLine({ start: { x: w.M, y: w.y + 2 }, end: { x: w.W - w.M, y: w.y + 2 }, thickness: 0.6, color: rgb(0.85, 0.84, 0.92) });
    w.y -= 6;
  };
  const bullets = (items: string[], indent = 0) => {
    for (const b of items.filter((s) => s.trim())) {
      const lines = w.wrap(b, w.regular, 10.5, w.W - 2 * w.M - indent - 12);
      lines.forEach((line, i) => {
        w.need(15);
        if (i === 0) w.page.drawCircle({ x: w.M + indent + 3, y: w.y - 6.5, size: 1.6, color: INK });
        w.page.drawText(line, { x: w.M + indent + 12, y: w.y - 10.5, size: 10.5, font: w.regular, color: INK });
        w.y -= 14.9;
      });
    }
  };
  const entries = (list: CvEntry[]) => {
    for (const e of list.filter((x) => x.title.trim() || x.place.trim())) {
      w.need(48);
      const years = clean(e.years.trim());
      const yw = years ? w.regular.widthOfTextAtSize(years, 10) : 0;
      const titleLines = w.wrap(e.title, w.bold, 11, w.W - 2 * w.M - yw - 16);
      titleLines.forEach((line, i) => {
        w.page.drawText(line, { x: w.M, y: w.y - 11, size: 11, font: w.bold, color: INK });
        if (i === 0 && years) w.page.drawText(years, { x: w.W - w.M - yw, y: w.y - 11, size: 10, font: w.regular, color: SOFT });
        w.y -= 15;
      });
      if (e.place.trim()) w.text(e.place, { size: 10.5, color: SOFT, after: 1 });
      bullets(e.bullets);
      w.y -= 7;
    }
  };

  if (cv.summary.trim()) { heading("Profile"); w.text(cv.summary, { after: 4 }); }
  if (cv.experience.some((e) => e.title.trim())) { heading("Experience"); entries(cv.experience); }
  if (cv.education.some((e) => e.title.trim())) { heading("Education"); entries(cv.education); }
  if (cv.skills.length) { heading("Skills"); w.text(cv.skills.join("   |   "), { after: 4 }); }
  if (cv.languages.length) { heading("Languages"); w.text(cv.languages.join("   |   "), { after: 4 }); }
  if (cv.achievements.length) { heading("Achievements and activities"); bullets(cv.achievements); w.y -= 4; }
  if (cv.references.trim()) { heading("References"); w.text(cv.references); }
  return doc.save();
}

export async function letterPdf(l: LetterDoc): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(`${clean(l.subject || "Letter")}`);
  doc.setAuthor(clean(l.name));
  doc.setCreator(""); doc.setProducer("");
  const w = new Writer(doc, await doc.embedFont(StandardFonts.Helvetica), await doc.embedFont(StandardFonts.HelveticaBold), 64);
  l.sender.split("\n").map((s) => s.trim()).filter(Boolean).forEach((s, i) => w.text(s, { align: "right", font: i === 0 ? w.bold : w.regular }));
  w.y -= 8;
  w.text(l.date, { align: "right", after: 14 });
  for (const r of l.recipient.split("\n").map((s) => s.trim()).filter(Boolean)) w.text(r);
  w.y -= 14;
  if (l.greeting.trim()) w.text(l.greeting, { after: 8 });
  if (l.subject.trim()) w.text(l.subject, { font: w.bold, after: 8 });
  for (const p of l.body.split(/\n\s*\n/).map((s) => s.trim()).filter(Boolean)) w.text(p.replace(/\s*\n\s*/g, " "), { after: 8 });
  w.y -= 6;
  w.need(60);
  if (l.closing.trim()) w.text(l.closing);
  w.y -= 26;
  if (l.name.trim()) w.text(l.name, { font: w.bold });
  return doc.save();
}

// ------------------------------------------------------------------ Word
const FONT = "Calibri";
const run = (text: string, o: { bold?: boolean; size?: number; color?: string; italics?: boolean } = {}) =>
  new TextRun({ text, font: FONT, bold: o.bold, italics: o.italics, size: (o.size ?? 11) * 2, color: o.color ?? "1C1A4A" });

export async function cvDocx(cv: CvDoc): Promise<Blob> {
  const kids: Paragraph[] = [];
  const heading = (t: string) => kids.push(new Paragraph({
    spacing: { before: 240, after: 80 },
    border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: "D9D6EA", space: 2 } },
    children: [run(t, { bold: true, size: 13, color: "4A1575" })],
  }));
  const bullet = (t: string) => kids.push(new Paragraph({ numbering: { reference: "dots", level: 0 }, spacing: { after: 40 }, children: [run(t)] }));
  const entries = (list: CvEntry[]) => {
    for (const e of list.filter((x) => x.title.trim() || x.place.trim())) {
      kids.push(new Paragraph({
        spacing: { before: 120 },
        tabStops: [{ type: TabStopType.RIGHT, position: 9600 }],
        children: [run(e.title, { bold: true }), ...(e.years.trim() ? [run(`\t${e.years}`, { color: "4B4A72", size: 10 })] : [])],
      }));
      if (e.place.trim()) kids.push(new Paragraph({ spacing: { after: 60 }, children: [run(e.place, { color: "4B4A72" })] }));
      e.bullets.filter((b) => b.trim()).forEach(bullet);
    }
  };

  kids.push(new Paragraph({ children: [run(cv.contact.name || "Your name", { bold: true, size: 26 })] }));
  if (cv.headline.trim()) kids.push(new Paragraph({ spacing: { after: 40 }, children: [run(cv.headline, { size: 12, color: "4A1575" })] }));
  const cl = contactLine(cv.contact);
  if (cl.length) kids.push(new Paragraph({
    border: { bottom: { style: BorderStyle.SINGLE, size: 18, color: "1C1A4A", space: 6 } },
    spacing: { after: 120 },
    children: [run(cl.join("   |   "), { size: 10, color: "4B4A72" })],
  }));

  if (cv.summary.trim()) { heading("Profile"); kids.push(new Paragraph({ children: [run(cv.summary)] })); }
  if (cv.experience.some((e) => e.title.trim())) { heading("Experience"); entries(cv.experience); }
  if (cv.education.some((e) => e.title.trim())) { heading("Education"); entries(cv.education); }
  if (cv.skills.length) { heading("Skills"); kids.push(new Paragraph({ children: [run(cv.skills.join("   |   "))] })); }
  if (cv.languages.length) { heading("Languages"); kids.push(new Paragraph({ children: [run(cv.languages.join("   |   "))] })); }
  if (cv.achievements.length) { heading("Achievements and activities"); cv.achievements.forEach(bullet); }
  if (cv.references.trim()) { heading("References"); kids.push(new Paragraph({ children: [run(cv.references)] })); }

  const doc = new Document({
    creator: cv.contact.name || "Tumbo",
    title: `CV - ${cv.contact.name}`,
    numbering: { config: [{ reference: "dots", levels: [{ level: 0, format: LevelFormat.BULLET, text: "•", alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 360, hanging: 240 } } } }] }] },
    sections: [{ properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1000, bottom: 1000, left: 1100, right: 1100 } } }, children: kids }],
  });
  return Packer.toBlob(doc);
}

export async function letterDocx(l: LetterDoc): Promise<Blob> {
  const p = (t: string, o: { bold?: boolean; right?: boolean; after?: number } = {}) => new Paragraph({
    alignment: o.right ? AlignmentType.RIGHT : AlignmentType.LEFT,
    spacing: { after: o.after ?? 0, line: 300 },
    children: [run(t, { bold: o.bold })],
  });
  const kids: Paragraph[] = [];
  l.sender.split("\n").map((s) => s.trim()).filter(Boolean).forEach((s, i) => kids.push(p(s, { right: true, bold: i === 0 })));
  kids.push(p(l.date, { right: true, after: 280 }));
  l.recipient.split("\n").map((s) => s.trim()).filter(Boolean).forEach((s) => kids.push(p(s)));
  kids.push(p("", { after: 120 }));
  if (l.greeting.trim()) kids.push(p(l.greeting, { after: 160 }));
  if (l.subject.trim()) kids.push(p(l.subject, { bold: true, after: 160 }));
  l.body.split(/\n\s*\n/).map((s) => s.trim()).filter(Boolean).forEach((s) => kids.push(p(s.replace(/\s*\n\s*/g, " "), { after: 160 })));
  if (l.closing.trim()) kids.push(p(l.closing, { after: 480 }));
  if (l.name.trim()) kids.push(p(l.name, { bold: true }));
  const doc = new Document({
    creator: l.name || "Tumbo",
    title: l.subject,
    sections: [{ properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1300, bottom: 1300, left: 1300, right: 1300 } } }, children: kids }],
  });
  return Packer.toBlob(doc);
}

/** Drop the empty lines and items left over from editing. */
function tidy(cv: CvDoc): CvDoc {
  const t = (a: string[]) => a.map((x) => x.trim()).filter(Boolean);
  const e = (l: CvEntry[]) => l.map((x) => ({ ...x, bullets: t(x.bullets) })).filter((x) => x.title.trim() || x.place.trim());
  return { ...cv, skills: t(cv.skills), languages: t(cv.languages), achievements: t(cv.achievements), education: e(cv.education), experience: e(cv.experience) };
}

export async function exportCv(raw: CvDoc, format: "pdf" | "docx") {
  const cv = tidy(raw);
  const base = fileBase(cv.contact.name, "CV");
  if (format === "pdf") saveFile(await cvPdf(cv), `${base}.pdf`, "application/pdf");
  else saveFile(await cvDocx(cv), `${base}.docx`, "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
}

export async function exportLetter(l: LetterDoc, format: "pdf" | "docx") {
  const base = fileBase(l.name, "Letter");
  if (format === "pdf") saveFile(await letterPdf(l), `${base}.pdf`, "application/pdf");
  else saveFile(await letterDocx(l), `${base}.docx`, "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
}
