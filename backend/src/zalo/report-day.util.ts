/** Ngày theo giờ Việt Nam (UTC+7, không đổi giờ) — dùng chung cho báo cáo ngày, Zalo, lịch R2. */

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;

/** "YYYY-MM-DD" của thời điểm `at` theo giờ Việt Nam. */
export function vnDate(at: Date = new Date()): string {
  return new Date(at.getTime() + VN_OFFSET_MS).toISOString().slice(0, 10);
}

/** [đầu ngày, đầu ngày hôm sau) theo giờ Việt Nam, dạng Date UTC. */
export function vnDayRange(date: string): { start: Date; end: Date } {
  const start = new Date(`${date}T00:00:00+07:00`);
  return { start, end: new Date(start.getTime() + 24 * 60 * 60 * 1000) };
}

export function isValidDate(date: string | undefined): date is string {
  return !!date && /^\d{4}-\d{2}-\d{2}$/.test(date) && !Number.isNaN(new Date(`${date}T00:00:00Z`).getTime());
}

/** 0 = Chủ nhật … 6 = thứ Bảy. */
export function weekday(date: string): number {
  return new Date(`${date}T00:00:00Z`).getUTCDay();
}

/** Ngày phải báo cáo: thứ 2–thứ 6 (tài liệu 10/12/2026 — T7, CN không tính). */
export function isReportDay(date: string): boolean {
  const d = weekday(date);
  return d >= 1 && d <= 5;
}

export function addDays(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Giờ:phút hiện tại theo giờ Việt Nam, dạng số phút trong ngày. */
export function vnMinutesNow(at: Date = new Date()): number {
  const d = new Date(at.getTime() + VN_OFFSET_MS);
  return d.getUTCHours() * 60 + d.getUTCMinutes();
}

export function fmtDayMonth(date: string): string {
  return `${date.slice(8, 10)}/${date.slice(5, 7)}`;
}
