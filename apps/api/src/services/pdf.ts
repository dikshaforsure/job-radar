import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import type { ResumeDoc } from "@jobradar/style";

/**
 * One-column, text-only resume PDF. ATS parsers read it reliably: standard fonts, real text,
 * no tables, columns or images, section headings in plain words.
 */

// The standard PDF fonts only cover WinAnsi. Map common characters and drop anything else.
const MAP: Record<string, string> = { "₹": "Rs. ", "‘": "'", "’": "'", "“": '"', "”": '"', "–": "-", "—": "-", "…": "...", " ": " ", "→": "->" };
export function winAnsi(s: string): string {
  return [...s.normalize("NFC")]
    .map((ch) => MAP[ch] ?? ch)
    .join("")
    .replace(/[^\x20-\x7E -ÿ•\n]/g, "");
}

const PAGE = { w: 595.28, h: 841.89, margin: 48 };

class Writer {
  page: PDFPage;
  y: number;
  constructor(
    private doc: PDFDocument,
    private font: PDFFont,
    private bold: PDFFont,
  ) {
    this.page = doc.addPage([PAGE.w, PAGE.h]);
    this.y = PAGE.h - PAGE.margin;
  }
  private ensure(h: number) {
    if (this.y - h < PAGE.margin) {
      this.page = this.doc.addPage([PAGE.w, PAGE.h]);
      this.y = PAGE.h - PAGE.margin;
    }
  }
  wrap(text: string, size: number, font: PDFFont, width: number): string[] {
    const words = winAnsi(text).split(/\s+/).filter(Boolean);
    const lines: string[] = [];
    let cur = "";
    for (const w of words) {
      const next = cur ? `${cur} ${w}` : w;
      if (font.widthOfTextAtSize(next, size) <= width || !cur) cur = next;
      else {
        lines.push(cur);
        cur = w;
      }
    }
    if (cur) lines.push(cur);
    return lines;
  }
  text(text: string, opts: { size?: number; bold?: boolean; indent?: number; gap?: number; color?: [number, number, number] } = {}) {
    const size = opts.size ?? 10;
    const font = opts.bold ? this.bold : this.font;
    const indent = opts.indent ?? 0;
    for (const line of this.wrap(text, size, font, PAGE.w - PAGE.margin * 2 - indent)) {
      this.ensure(size * 1.35);
      this.page.drawText(line, { x: PAGE.margin + indent, y: this.y - size, size, font, color: rgb(...(opts.color ?? [0.1, 0.1, 0.12])) });
      this.y -= size * 1.35;
    }
    this.y -= opts.gap ?? 0;
  }
  heading(t: string) {
    this.y -= 6;
    this.ensure(30);
    this.text(t.toUpperCase(), { size: 10.5, bold: true, gap: 1 });
    this.page.drawLine({ start: { x: PAGE.margin, y: this.y + 2 }, end: { x: PAGE.w - PAGE.margin, y: this.y + 2 }, thickness: 0.6, color: rgb(0.6, 0.6, 0.65) });
    this.y -= 4;
  }
}

export async function renderResumePdf(d: ResumeDoc): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(winAnsi(`${d.name || "Resume"}${d.target ? ` - ${d.target.title}` : ""}`));
  doc.setAuthor(winAnsi(d.name));
  doc.setProducer("Job Radar");
  doc.setCreator("Job Radar");
  const w = new Writer(doc, await doc.embedFont(StandardFonts.Helvetica), await doc.embedFont(StandardFonts.HelveticaBold));

  if (d.name) w.text(d.name, { size: 18, bold: true, gap: 2 });
  if (d.contact.length) w.text(d.contact.join("  |  "), { size: 9.5, gap: 4, color: [0.25, 0.25, 0.3] });
  if (d.summary) {
    w.heading("Summary");
    w.text(d.summary, { gap: 2 });
  }
  if (d.education.length) {
    w.heading("Education");
    for (const e of d.education) {
      w.text([e.degree, e.institution].filter(Boolean).join(", "), { bold: true });
      if (e.detail) w.text(e.detail.replace(/·/g, "|"), { gap: 2 });
    }
  }
  if (d.skills.length) {
    w.heading("Skills");
    w.text(d.skills.join(", "), { gap: 2 });
  }
  if (d.projects.length) {
    w.heading("Projects");
    for (const p of d.projects) {
      w.text(`${p.name}${p.url ? `  (${p.url})` : ""}`, { bold: true });
      if (p.skills.length) w.text(`Tech: ${p.skills.join(", ")}`, { size: 9.5, color: [0.25, 0.25, 0.3] });
      for (const b of p.bullets) w.text(`• ${b}`, { indent: 8 });
      w.y -= 4;
    }
  }
  return doc.save();
}
