/** Chuẩn hoá SĐT VN về dạng 0xxxxxxxxx (bỏ khoảng trắng/dấu chấm/gạch/ngoặc, +84/84 → 0). */
export function normalizePhone(raw: string): string {
  const p = raw.replace(/[\s.\-()]/g, '');
  if (p.startsWith('+84')) return '0' + p.slice(3);
  if (/^84\d{9,10}$/.test(p)) return '0' + p.slice(2);
  return p;
}

/** Các dạng SĐT có thể đã lưu trong DB (dữ liệu cũ từ OTP/mời thành viên có thể là +84... hoặc có dấu cách). */
export function phoneVariants(raw: string): string[] {
  const p = normalizePhone(raw);
  const out = new Set([p, raw.trim()]);
  if (p.startsWith('0')) out.add('+84' + p.slice(1));
  return [...out];
}
