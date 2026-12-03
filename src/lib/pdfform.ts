// Reads and fills application forms in the browser. Nothing here leaves the user's device except the
// field labels (sent to apply-helper so it can suggest values). The filled PDF is never uploaded.
//   Fillable forms (AcroForm): the real fields are filled and stay editable.
//   Printed forms: values are written next to each label or on its line of underscores.
import { PDFCheckBox, PDFDocument, PDFDropdown, PDFOptionList, PDFRadioGroup, PDFSignature, PDFTextField, StandardFonts, rgb } from "pdf-lib";
import * as pdfjs from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

export type FieldKind = "text" | "checkbox" | "choice" | "line";

export interface FormField {
  id: string;
  label: string;
  kind: FieldKind;
  options?: string[];
  // Printed forms only: where the value is written.
  place?: { page: number; x: number; y: number; size: number; maxWidth: number };
}

export interface FormModel {
  fillable: boolean;
  fields: FormField[];
  pages: number;
}

export class FormError extends Error {}

interface TextBit {
  str: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

async function pageTexts(doc: pdfjs.PDFDocumentProxy, pageNo: number): Promise<TextBit[]> {
  const page = await doc.getPage(pageNo);
  const content = await page.getTextContent();
  const bits: TextBit[] = [];
  for (const item of content.items) {
    if (!("str" in item) || !item.str.trim()) continue;
    const [, , , d, e, f] = item.transform as number[];
    bits.push({ str: item.str, x: e, y: f, w: item.width, h: Math.abs(d) || item.height || 10 });
  }
  return bits;
}

/** The text a person would read as a field's label: to its left on the same line, else just above. */
function nearbyLabel(bits: TextBit[], rect: number[]): string {
  const [x1, y1, , y2] = rect;
  const mid = (y1 + y2) / 2;
  const left = bits
    .filter((b) => Math.abs(b.y + b.h / 2 - mid) < Math.max(6, (y2 - y1) / 2 + 2) && b.x + b.w <= x1 + 4 && x1 - (b.x + b.w) < 220)
    .sort((a, b) => (x1 - (a.x + a.w)) - (x1 - (b.x + b.w)));
  if (left[0]) {
    // Include the rest of that line's label (several text runs).
    const line = bits.filter((b) => Math.abs(b.y - left[0].y) < 2 && b.x <= left[0].x + left[0].w && x1 - b.x < 300).sort((a, b) => a.x - b.x);
    return line.map((b) => b.str).join(" ").replace(/\s+/g, " ").trim();
  }
  const above = bits.filter((b) => b.y > y2 && b.y - y2 < 28 && b.x < rect[2] && b.x + b.w > x1 - 40).sort((a, b) => a.y - b.y);
  return above[0]?.str.trim() ?? "";
}

export async function readForm(bytes: ArrayBuffer): Promise<FormModel> {
  let lib: PDFDocument;
  try {
    lib = await PDFDocument.load(bytes, { ignoreEncryption: false });
  } catch (err) {
    if (/encrypt/i.test(String(err))) throw new FormError("This form is locked against editing. Use your answers sheet and fill it in by hand.");
    throw new FormError("That file doesn't look like a PDF we can read.");
  }
  const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes.slice(0)) }).promise;
  const form = lib.getForm();
  const libFields = form.getFields().filter((f) => !(f instanceof PDFSignature) && !f.isReadOnly());

  if (libFields.length > 0) {
    // Labels come from each field's tooltip, else the printed text beside its first widget.
    const labels = new Map<string, string>();
    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p);
      const [annots, bits] = await Promise.all([page.getAnnotations(), pageTexts(doc, p)]);
      for (const a of annots) {
        if (a.subtype !== "Widget" || !a.fieldName || labels.has(a.fieldName)) continue;
        labels.set(a.fieldName, (a.alternativeText as string | undefined)?.trim() || nearbyLabel(bits, a.rect as number[]));
      }
    }
    const fields: FormField[] = libFields.map((f) => {
      const name = f.getName();
      const label = labels.get(name) || name;
      if (f instanceof PDFCheckBox) return { id: name, label, kind: "checkbox" };
      if (f instanceof PDFDropdown || f instanceof PDFOptionList || f instanceof PDFRadioGroup) {
        return { id: name, label, kind: "choice", options: f.getOptions() };
      }
      return { id: name, label, kind: "text" };
    });
    return { fillable: true, fields, pages: doc.numPages };
  }

  // A printed form: find the blanks (a label ending in ":" or a run of underscores or dots).
  const fields: FormField[] = [];
  for (let p = 1; p <= doc.numPages && fields.length < 250; p++) {
    const page = await doc.getPage(p);
    const width = page.getViewport({ scale: 1 }).width;
    const bits = (await pageTexts(doc, p)).sort((a, b) => b.y - a.y || a.x - b.x);
    const lines: TextBit[][] = [];
    for (const b of bits) {
      const line = lines.find((l) => Math.abs(l[0].y - b.y) < 2);
      if (line) line.push(b);
      else lines.push([b]);
    }
    for (const line of lines) {
      line.sort((a, b) => a.x - b.x);
      const text = line.map((b) => b.str).join(" ").replace(/\s+/g, " ").trim();
      if (text.length > 160) continue;
      const blankBit = line.find((b) => /_{3,}|\.{5,}/.test(b.str));
      if (!blankBit && !/:\s*$|:\s{2,}/.test(text)) continue;
      const size = Math.min(10, Math.max(7, line[0].h));
      let x: number, maxWidth: number;
      if (blankBit) {
        const at = blankBit.str.search(/_{3,}|\.{5,}/);
        const run = blankBit.str.slice(at).match(/^(_+|\.+)/)?.[0].length ?? 1;
        const per = blankBit.w / Math.max(blankBit.str.length, 1);
        x = blankBit.x + per * at + 2;
        maxWidth = Math.max(per * run - 4, 40);
      } else {
        const last = line[line.length - 1];
        x = last.x + last.w + 6;
        maxWidth = width - x - 24;
      }
      if (maxWidth < 30) continue;
      const label = text.replace(/_{3,}|\.{5,}/g, "____").trim();
      fields.push({ id: `p${p}-l${fields.length}`, label, kind: "line", place: { page: p - 1, x, y: line[0].y, size, maxWidth } });
    }
  }
  if (fields.length === 0) throw new FormError("We couldn't find any blanks on this form. It may be a scanned image: use your answers sheet and fill it in by hand.");
  return { fillable: false, fields, pages: doc.numPages };
}

// Standard PDF fonts only cover Western European characters.
const safe = (s: string) =>
  s.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, "-").replace(/…/g, "...")
    .replace(/[^\x20-\x7E\xA0-\xFF\n]/g, "");

export async function fillForm(bytes: ArrayBuffer, model: FormModel, values: Record<string, string>): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  if (model.fillable) {
    const form = doc.getForm();
    if (form.hasXFA()) form.deleteXFA();
    for (const f of model.fields) {
      const v = values[f.id]?.trim();
      if (!v) continue;
      const field = form.getFieldMaybe(f.id);
      if (!field) continue;
      try {
        if (field instanceof PDFTextField) {
          const max = field.getMaxLength();
          field.setText(safe(max ? v.slice(0, max) : v));
        } else if (field instanceof PDFCheckBox) {
          if (v === "yes") field.check();
        } else if (field instanceof PDFDropdown || field instanceof PDFOptionList) {
          field.select(v);
        } else if (field instanceof PDFRadioGroup) {
          field.select(v);
        }
      } catch {
        // A value the field refuses (wrong option, too long) is left for the user.
      }
    }
    form.updateFieldAppearances(font);
    return doc.save();
  }
  const pages = doc.getPages();
  for (const f of model.fields) {
    const v = safe(values[f.id]?.trim() ?? "");
    if (!v || !f.place) continue;
    const { page, x, y, maxWidth } = f.place;
    let size = f.place.size;
    while (size > 6 && font.widthOfTextAtSize(v, size) > maxWidth) size -= 0.5;
    const lines = wrap(v, font, size, maxWidth).slice(0, 3);
    lines.forEach((line, i) => pages[page].drawText(line, { x, y: y - i * size * 1.2, size, font, color: rgb(0.05, 0.1, 0.45) }));
  }
  return doc.save();
}

function wrap(text: string, font: { widthOfTextAtSize: (t: string, s: number) => number }, size: number, width: number): string[] {
  const out: string[] = [];
  for (const para of text.split("\n")) {
    let line = "";
    for (const word of para.split(/\s+/)) {
      const next = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(next, size) > width && line) {
        out.push(line);
        line = word;
      } else line = next;
    }
    out.push(line);
  }
  return out;
}

/** The drafts as a printable document, for forms that say "attach a motivation letter". */
export async function draftsPdf(title: string, sections: { heading: string; text: string }[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const [W, H, M] = [595, 842, 56];
  let page = doc.addPage([W, H]);
  let y = H - M;
  const write = (text: string, f = font, size = 11, gap = 4) => {
    for (const line of wrap(safe(text), f, size, W - 2 * M)) {
      if (y < M + size) {
        page = doc.addPage([W, H]);
        y = H - M;
      }
      page.drawText(line, { x: M, y, size, font: f });
      y -= size * 1.35;
    }
    y -= gap;
  };
  write(title, bold, 14, 10);
  for (const s of sections) {
    write(s.heading, bold, 11, 2);
    for (const para of s.text.split(/\n{2,}/)) write(para, font, 11, 6);
    y -= 8;
  }
  return doc.save();
}

export function downloadBytes(bytes: Uint8Array, filename: string) {
  const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
