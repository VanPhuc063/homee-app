/** Nhãn dùng chung cho Nhóm A (khai báo thợ, chấm công, tổng hợp). */
export const ROLE_LABEL: Record<string, string> = { LEADER: 'Đội trưởng', MAIN: 'Thợ chính', HELPER: 'Thợ phụ' };

export const MAIN_TRADES = [
  { key: 'PHAN_THO', label: 'Phần thô' },
  { key: 'HOAN_THIEN', label: 'Hoàn thiện' },
];
export const ADDON_TRADES = [
  { key: 'DIEN_NUOC', label: 'Điện nước' },
  { key: 'CHONG_THAM', label: 'Chống thấm' },
  { key: 'OP_LAT', label: 'Ốp lát' },
  { key: 'THACH_CAO', label: 'Trần thạch cao' },
  { key: 'NHOM_KINH', label: 'Cửa nhôm kính' },
  { key: 'SAT', label: 'Sắt – cơ khí' },
];
const TRADE_LABEL = Object.fromEntries([...MAIN_TRADES, ...ADDON_TRADES].map((t) => [t.key, t.label]));
export const tradeLabel = (t: string) => TRADE_LABEL[t] ?? t;

export const WEEKDAYS = [
  { d: 1, label: 'T2' },
  { d: 2, label: 'T3' },
  { d: 3, label: 'T4' },
  { d: 4, label: 'T5' },
  { d: 5, label: 'T6' },
  { d: 6, label: 'T7' },
  { d: 0, label: 'CN' },
];
