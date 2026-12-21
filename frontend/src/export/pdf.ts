/**
 * Минимальный PDF из JPEG-картинок: одна картинка — одна страница во всю ширину.
 * Своя сборка вместо jsPDF: нам нужны только страницы-изображения, а лишний пакет — это лишние 300 КБ.
 */
export interface PdfPage {
  jpeg: Uint8Array; // байты JPEG
  width: number; // размер картинки в пикселях
  height: number;
}

const enc = new TextEncoder();

/** Строка PDF в UTF-16BE (hex) — так заголовок документа читается и по-русски. */
function pdfText(s: string) {
  let hex = "FEFF";
  for (const ch of s) {
    const code = ch.codePointAt(0)!;
    const units = code > 0xffff ? [0xd800 + ((code - 0x10000) >> 10), 0xdc00 + ((code - 0x10000) & 0x3ff)] : [code];
    units.forEach((u) => (hex += u.toString(16).padStart(4, "0").toUpperCase()));
  }
  return `<${hex}>`;
}

/** Собирает PDF: страница шириной pageWidthPt (по умолчанию — ширина A4 в альбомной ориентации), высота — по пропорциям картинки. */
export function buildPdf(pages: PdfPage[], title: string, pageWidthPt = 841.89): Blob {
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [];
  let size = 0;
  const push = (b: Uint8Array | string) => {
    const bytes = typeof b === "string" ? enc.encode(b) : b;
    chunks.push(bytes);
    size += bytes.length;
  };
  const obj = (n: number, body: string) => {
    offsets[n] = size;
    push(`${n} 0 obj\n${body}\nendobj\n`);
  };

  // 1 — каталог, 2 — дерево страниц, 3 — сведения о документе, дальше по три объекта на страницу
  const first = 4;
  const pageIds = pages.map((_, i) => first + i * 3);
  push("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");
  obj(1, "<< /Type /Catalog /Pages 2 0 R >>");
  obj(2, `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pages.length} >>`);
  obj(3, `<< /Title ${pdfText(title)} /Producer (BI Property GPP) >>`);
  pages.forEach((p, i) => {
    const id = pageIds[i];
    const w = pageWidthPt;
    const h = Math.round((pageWidthPt * p.height) / p.width * 100) / 100;
    obj(id, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Im0 ${id + 2} 0 R >> >> /Contents ${id + 1} 0 R >>`);
    const content = `q ${w} 0 0 ${h} 0 0 cm /Im0 Do Q`;
    obj(id + 1, `<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
    offsets[id + 2] = size;
    push(`${id + 2} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${p.width} /Height ${p.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>\nstream\n`);
    push(p.jpeg);
    push("\nendstream\nendobj\n");
  });

  const count = first + pages.length * 3;
  const xref = size;
  let table = `xref\n0 ${count}\n0000000000 65535 f \n`;
  for (let n = 1; n < count; n++) table += `${String(offsets[n]).padStart(10, "0")} 00000 n \n`;
  push(table);
  push(`trailer\n<< /Size ${count} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(chunks as BlobPart[], { type: "application/pdf" });
}
