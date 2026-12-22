// Branded PDF generation with jsPDF + jspdf-autotable. Runs in the browser; the file is saved by the user's browser.
import { jsPDF } from "jspdf";
import { autoTable, type UserOptions } from "jspdf-autotable";

const INK: [number, number, number] = [19, 27, 38];
const MUTED: [number, number, number] = [92, 100, 111];
const BRAND: [number, number, number] = [0, 72, 150];
const LINE: [number, number, number] = [221, 226, 232];

export interface PdfSection {
  heading?: string;
  paragraphs?: string[];
  kpis?: { label: string; value: string }[];
  table?: { head: string[]; body: (string | number)[][]; columnStyles?: UserOptions["columnStyles"] };
}

function drawLogo(doc: jsPDF, x: number, y: number, s: number) {
  const k = s / 32;
  doc.setFillColor(0, 72, 150);
  doc.roundedRect(x, y, s, s, 8 * k, 8 * k, "F");
  doc.setDrawColor(255, 255, 255);
  doc.setLineWidth(2.2 * k);
  doc.setLineCap("round");
  doc.lines([[4 * k, 0, 4.5 * k, -5 * k, 8.5 * k, -6.2 * k], [4 * k, -1.2 * k, 4.8 * k, -6.3 * k, 8.6 * k, -7 * k]], x + 7.5 * k, y + 24.5 * k, [1, 1], "S", false);
  doc.setFillColor(255, 255, 255);
  doc.circle(x + 7.5 * k, y + 24.5 * k, 2.4 * k, "F");
  doc.setFillColor(69, 202, 177);
  doc.circle(x + 16 * k, y + 18.3 * k, 1.9 * k, "F");
  doc.setFillColor(255, 255, 255);
  doc.circle(x + 24 * k, y + 10.5 * k, 5 * k, "F");
  doc.setDrawColor(0, 72, 150);
  doc.setLineWidth(1.8 * k);
  doc.lines([[1.6 * k, 1.6 * k], [3 * k, -3.2 * k]], x + 21.7 * k, y + 10.6 * k, [1, 1], "S", false);
}

export function buildPdf(opts: { title: string; subtitle: string; org: string; period: string; generatedBy: string; draft: boolean; sections: PdfSection[]; landscape?: boolean }) {
  const doc = new jsPDF({ unit: "pt", format: "a4", orientation: opts.landscape ? "landscape" : "portrait" });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const M = 44;
  doc.setProperties({ title: `${opts.title} · ${opts.org}`, subject: opts.subtitle, creator: "AuditTrail", author: opts.generatedBy });

  // cover header
  drawLogo(doc, M, M - 6, 26);
  doc.setFont("helvetica", "bold"); doc.setFontSize(13); doc.setTextColor(...INK);
  doc.text("Audit", M + 34, M + 12);
  doc.setTextColor(...BRAND); doc.text("Trail", M + 34 + doc.getTextWidth("Audit"), M + 12);
  if (opts.draft) {
    doc.setFillColor(255, 241, 222); doc.setDrawColor(164, 95, 0);
    doc.roundedRect(W - M - 64, M - 4, 64, 20, 10, 10, "FD");
    doc.setFontSize(10); doc.setTextColor(142, 74, 0); doc.text("DRAFT", W - M - 32, M + 10, { align: "center" });
  }
  let y = M + 56;
  doc.setFont("helvetica", "bold"); doc.setFontSize(20); doc.setTextColor(...INK);
  doc.text(opts.title, M, y); y += 20;
  doc.setFont("helvetica", "normal"); doc.setFontSize(10.5); doc.setTextColor(...MUTED);
  doc.text(`${opts.org} · ${opts.period} · ${opts.subtitle}`, M, y); y += 14;
  doc.text(`Generated ${new Date().toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })} by ${opts.generatedBy}`, M, y); y += 12;
  doc.setDrawColor(...LINE); doc.setLineWidth(1); doc.line(M, y, W - M, y); y += 22;

  const ensure = (h: number) => { if (y + h > H - M - 20) { doc.addPage(); y = M + 20; } };
  for (const s of opts.sections) {
    if (s.heading) { ensure(40); doc.setFont("helvetica", "bold"); doc.setFontSize(13); doc.setTextColor(...INK); doc.text(s.heading, M, y); y += 16; }
    if (s.kpis?.length) {
      ensure(64);
      const n = Math.min(s.kpis.length, 4), gap = 10, w = (W - 2 * M - gap * (n - 1)) / n;
      s.kpis.forEach((k, i) => {
        const row = Math.floor(i / n), col = i % n;
        const x = M + col * (w + gap), yy = y + row * 62;
        doc.setDrawColor(...LINE); doc.setFillColor(244, 247, 251); doc.roundedRect(x, yy, w, 52, 6, 6, "FD");
        doc.setFont("helvetica", "normal"); doc.setFontSize(8.5); doc.setTextColor(...MUTED); doc.text(k.label.toUpperCase(), x + 10, yy + 16);
        doc.setFont("helvetica", "bold"); doc.setFontSize(16); doc.setTextColor(...INK); doc.text(k.value, x + 10, yy + 38);
      });
      y += Math.ceil(s.kpis.length / n) * 62 + 6;
    }
    for (const p of s.paragraphs ?? []) {
      doc.setFont("helvetica", "normal"); doc.setFontSize(10); doc.setTextColor(...INK);
      const lines = doc.splitTextToSize(p, W - 2 * M);
      ensure(lines.length * 13 + 6); doc.text(lines, M, y); y += lines.length * 13 + 6;
    }
    if (s.table) {
      autoTable(doc, {
        startY: y, head: [s.table.head], body: s.table.body.map((r) => r.map((c) => String(c))), margin: { left: M, right: M, top: M + 20, bottom: M + 10 },
        styles: { font: "helvetica", fontSize: 8.5, cellPadding: 4, textColor: INK, lineColor: LINE, lineWidth: 0.5, overflow: "linebreak" },
        headStyles: { fillColor: [237, 246, 255], textColor: [0, 72, 150], fontStyle: "bold" },
        alternateRowStyles: { fillColor: [250, 251, 253] },
        columnStyles: s.table.columnStyles,
      });
      y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 20;
    }
  }

  // footer on every page
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setDrawColor(...LINE); doc.line(M, H - M + 6, W - M, H - M + 6);
    doc.setFont("helvetica", "normal"); doc.setFontSize(8.5); doc.setTextColor(...MUTED);
    doc.text(`${opts.org} · ${opts.title}${opts.draft ? " · Draft" : ""}`, M, H - M + 20);
    doc.text(`Page ${i} of ${pages}`, W - M, H - M + 20, { align: "right" });
    if (i > 1 && opts.draft) { doc.setTextColor(142, 74, 0); doc.text("DRAFT", W / 2, H - M + 20, { align: "center" }); }
  }
  return doc;
}

export function savePdf(doc: jsPDF, fileName: string) { doc.save(fileName); }
