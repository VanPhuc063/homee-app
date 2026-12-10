import { existsSync } from 'fs';
import PDFDocument from 'pdfkit';

// Helvetica mặc định của pdfkit không có dấu tiếng Việt. Docker cài fonts-dejavu-core; chạy local
// trên macOS / Windows thì dùng Arial.
const REGULAR = [
  '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
  '/System/Library/Fonts/Supplemental/Arial.ttf',
  'C:/Windows/Fonts/arial.ttf',
].find((f) => existsSync(f));
const BOLD = [
  '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
  '/System/Library/Fonts/Supplemental/Arial Bold.ttf',
  'C:/Windows/Fonts/arialbd.ttf',
].find((f) => existsSync(f));

export type Pdf = PDFKit.PDFDocument;

/** Tạo PDF A4 (ngang hoặc dọc) đã đăng ký font tiếng Việt "R" (thường) và "B" (đậm). */
export function newPdf(layout: 'landscape' | 'portrait') {
  const doc = new PDFDocument({ size: 'A4', layout, margin: 30, bufferPages: true });
  if (REGULAR) doc.registerFont('R', REGULAR);
  if (BOLD ?? REGULAR) doc.registerFont('B', (BOLD ?? REGULAR)!);
  doc.font(REGULAR ? 'R' : 'Helvetica');
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));
  return { doc, done };
}

export const R = (doc: Pdf) => doc.font(REGULAR ? 'R' : 'Helvetica');
export const B = (doc: Pdf) => doc.font(BOLD || REGULAR ? 'B' : 'Helvetica-Bold');

/** dd/mm từ YYYY-MM-DD. */
export const dm = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
/** dd/mm/yyyy từ YYYY-MM-DD. */
export const dmy = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;

/** Đánh số trang + chân trang trên mọi trang (cần bufferPages). */
export function footer(doc: Pdf, text: string) {
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    doc.page.margins.bottom = 0; // viết dưới lề dưới mà không tự sang trang mới
    const y = doc.page.height - 22;
    R(doc).fontSize(7).fillColor('#9CA3AF');
    doc.text(text, 30, y, { width: doc.page.width - 140, lineBreak: false });
    doc.text(`Trang ${i + 1}/${range.count}`, doc.page.width - 110, y, { width: 80, align: 'right', lineBreak: false });
  }
}
