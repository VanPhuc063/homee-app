import { create } from 'zustand';
import type { ContractType, ProjectRole } from '@/types';

/**
 * Bản nháp wizard tạo dự án — giữ ngoài component để rời màn hình (Back, mở Drive, chuyển tab) rồi
 * quay lại vẫn còn dữ liệu đã điền (giám đốc 2026-12: "lúc back lại mất phải điền lại"). Xoá sau khi
 * tạo dự án thành công.
 */
export interface ExtraStep {
  phaseCode: string;
  name: string;
  minPhotos: number;
  requiresVideo: boolean;
  mandatory: boolean;
}
export interface CustomPhase {
  name: string;
  plannedDurationDays: number;
  steps: { name: string; minPhotos: number; requiresVideo: boolean; mandatory: boolean }[];
}
export interface Invitee {
  contact: string;
  name: string;
  role: ProjectRole;
}

export interface ProjectDraft {
  name: string;
  address: string;
  floors: string;
  buildingType: string;
  contract: ContractType;
  startDate: string | null;
  endDate: string | null;
  excluded: string[];
  /** `${phaseCode}#${order}` của bước mẫu bị xoá. */
  excludedSteps: string[];
  extraSteps: ExtraStep[];
  customPhases: CustomPhase[];
  invitees: Invitee[];
  /** Mẫu bỏ chọn sẵn đã áp cho tổ hợp hợp đồng|loại nhà nào — tránh ghi đè chỉnh tay khi quay lại. */
  appliedTemplate: string;
}

const EMPTY: ProjectDraft = {
  name: '',
  address: '',
  floors: '',
  buildingType: 'Nhà phố',
  contract: 'THO_VA_NHAN_CONG_HOAN_THIEN',
  startDate: null,
  endDate: null,
  excluded: [],
  excludedSteps: [],
  extraSteps: [],
  customPhases: [],
  invitees: [],
  appliedTemplate: '',
};

interface DraftState extends ProjectDraft {
  set: (patch: Partial<ProjectDraft> | ((d: ProjectDraft) => Partial<ProjectDraft>)) => void;
  reset: () => void;
}

export const useProjectDraft = create<DraftState>((set) => ({
  ...EMPTY,
  set: (patch) => set((s) => (typeof patch === 'function' ? patch(s) : patch)),
  reset: () => set(EMPTY),
}));
