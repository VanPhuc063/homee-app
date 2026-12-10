export type EvidenceReview = 'PASSED' | 'NEEDS_FIX' | 'FAILED';
export type EvidenceSource = 'APP' | 'ZALO';

export interface PhotoStepRef {
  id: string;
  name: string;
  floorLabel: string | null;
  phaseCode: string;
  phaseName: string;
}

export interface DayPhoto {
  id: string;
  type: 'PHOTO' | 'VIDEO';
  objectKey: string;
  thumbKey: string | null;
  createdAt: string;
  takenAt: string | null;
  source: EvidenceSource;
  locationTag: string | null;
  review: EvidenceReview | null;
  commentCount: number;
  isFixPhoto: boolean;
  uploader: { id: string; name: string };
  /** Vai trò người gửi trong dự án — OWNER thì nhãn "Chủ nhà" (tím), không tính báo cáo cho thầu. */
  uploaderRole?: 'OWNER' | 'MAIN_CONTRACTOR' | 'SUB_CONTRACTOR' | 'SUPERVISOR' | null;
  step: PhotoStepRef;
}

/** R4 — ảnh vật tư (hoá đơn, clip kiểm tra) và ảnh chấm công trong ngày, nhóm "Vật tư & nhân công". */
export interface DayExtra {
  id: string;
  kind: 'INVOICE' | 'MATERIAL_CLIP' | 'LABOR';
  objectKey: string;
  createdAt: string;
  takenAt: string | null;
  label: string;
  durationSec: number | null;
  uploader: { id: string; name: string };
}

export interface PhotoDay {
  date: string;
  photos: number;
  clips: number;
  items: DayPhoto[];
  extras?: DayExtra[];
}

export interface PhotoDayCount {
  date: string;
  photos: number;
  clips: number;
}

export interface PersonRef {
  id: string;
  name: string;
  role: string | null;
}

export interface PhotoComment {
  id: string;
  body: string;
  createdAt: string;
  pinX: number | null;
  pinY: number | null;
  pinNo: number | null;
  resolvedAt: string | null;
  defect: { id: string; status: 'OPEN' | 'FIXED' | 'CLOSED' } | null;
  fixEvidence: { id: string; objectKey: string; createdAt: string; uploader: { id: string; name: string } } | null;
  author: PersonRef;
  replies: { id: string; body: string; createdAt: string; author: PersonRef }[];
}

export interface PhotoDetail {
  id: string;
  type: 'PHOTO' | 'VIDEO';
  objectKey: string;
  createdAt: string;
  takenAt: string | null;
  source: EvidenceSource;
  locationTag: string | null;
  review: EvidenceReview | null;
  reviewedAt: string | null;
  reviewedBy: { id: string; name: string } | null;
  uploader: PersonRef;
  step: PhotoStepRef;
  projectId: string;
  position: { index: number; total: number; prevId: string | null; nextId: string | null };
  people: PersonRef[];
  myRole: string;
  canReview: boolean;
  members: PersonRef[];
  comments: PhotoComment[];
}

export const REVIEW_META: Record<EvidenceReview, { label: string; color: string; bg: string }> = {
  PASSED: { label: 'Đạt', color: '#fff', bg: '#16A34A' },
  NEEDS_FIX: { label: 'Cần sửa', color: '#fff', bg: '#F59E0B' },
  FAILED: { label: 'Chưa đạt', color: '#fff', bg: '#DC2626' },
};

export const SOURCE_META: Record<EvidenceSource, { label: string; bg: string }> = {
  APP: { label: 'App', bg: '#16A34A' },
  ZALO: { label: 'Zalo', bg: '#0068FF' },
};

/** Nhãn nguồn trên ô ảnh (R4): Chủ nhà tím · Zalo xanh dương · Clip nâu · App xanh lá. */
export function sourceBadge(item: { source: EvidenceSource; type: 'PHOTO' | 'VIDEO'; uploaderRole?: string | null }) {
  if (item.uploaderRole === 'OWNER') return { label: 'Chủ nhà', bg: '#7C3AED' };
  if (item.source === 'ZALO') return SOURCE_META.ZALO;
  if (item.type === 'VIDEO') return { label: 'Clip', bg: '#92400E' };
  return SOURCE_META.APP;
}

/** Màu ghim theo số thứ tự; ghim đã có ảnh sau khi sửa thì xanh lá. */
const PIN_COLORS = ['#DC2626', '#F59E0B', '#7C3AED', '#2563EB', '#DB2777'];
export function pinColor(pinNo: number, resolved: boolean) {
  return resolved ? '#16A34A' : PIN_COLORS[(pinNo - 1) % PIN_COLORS.length];
}

const WD = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
/** 'YYYY-MM-DD' theo giờ máy (người dùng ở VN). */
export function localIso(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export function parseIso(iso: string) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
}
export function weekdayShort(d: Date) {
  return WD[d.getDay()];
}
/** "T4, 02/12" */
export function shortDayLabel(d: Date) {
  return `${WD[d.getDay()]}, ${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
}
export function hhmm(iso: string) {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
/** "Tầng 3" → "T3", "Tầng trệt" → "Trệt" — cho tiêu đề gọn như mockup "B-16 Tô trát · T3". */
export function shortFloor(label: string | null) {
  if (!label) return null;
  const m = label.match(/^Tầng\s+(\d+)$/i);
  if (m) return `T${m[1]}`;
  return label.replace(/^Tầng\s+/i, '').replace(/^\w/, (c) => c.toUpperCase());
}
export function stepTitle(s: PhotoStepRef) {
  const f = shortFloor(s.floorLabel);
  return `${s.phaseCode} ${s.phaseName}${f ? ` · ${f}` : ''}`;
}
/** Chữ viết tắt cho avatar: "Anh Minh (Chủ nhà)" → "AM". */
export function initials(name: string) {
  const words = name.replace(/\(.*?\)/g, '').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return '?';
  const pick = words.length >= 2 ? [words[words.length - 2], words[words.length - 1]] : [words[0]];
  return pick.map((w) => w[0]).join('').toUpperCase();
}
