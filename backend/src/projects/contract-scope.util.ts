import { ContractType, PhaseScope, Prisma, PrismaClient } from '@prisma/client';

/** Tên template quy trình chuẩn ĐANG DÙNG — khớp `name` trong prisma/seed-data/standard-process.json
 * (xem seed.ts, upsert theo tên này). DB production có nhiều bản ProcessTemplate cũ còn sót lại
 * (VD "Quy trình thi công hoàn thiện chuẩn (XA)", vẫn được 1 số dự án cũ tham chiếu qua templateId
 * nên KHÔNG được xoá) — mọi nơi lấy "template mặc định" phải lọc theo tên này, không được dùng
 * `findFirst()` trần (thứ tự trả về không đảm bảo là bản đang dùng).
 */
export const STANDARD_TEMPLATE_NAME = 'Quy trình thi công + giám sát tích hợp';

/** Loại hợp đồng không cần hạng mục kết cấu thô (kết cấu công trình đã có sẵn) — dùng bởi
 * ProjectsService.create/getPlanOptions và ImportScheduleService.getStandardReference để cùng lọc
 * 1 danh sách hạng mục nhất quán theo contractType của dự án. */
const CONTRACT_TYPES_WITHOUT_STRUCTURE: ContractType[] = ['HOAN_THIEN', 'CAI_TAO', 'CHUNG_CU'];

/** Ngược lại với trên — chỉ nhà cải tạo mới có hiện trạng để tháo dỡ (B-03). Nhà xây mới/chung cư
 * (kết cấu tự lo từ đầu, không có gì sẵn để đập) không cần hạng mục này. */
const CONTRACT_TYPES_WITH_DEMOLITION: ContractType[] = ['CAI_TAO'];

export function templatePhaseAppliesToContract(
  phaseScope: PhaseScope,
  contractType: ContractType,
): boolean {
  if (phaseScope === 'KET_CAU_THO' && CONTRACT_TYPES_WITHOUT_STRUCTURE.includes(contractType)) {
    return false;
  }
  if (phaseScope === 'THAO_DO' && !CONTRACT_TYPES_WITH_DEMOLITION.includes(contractType)) {
    return false;
  }
  return true;
}

/** Nhãn hiển thị các hình thức hợp đồng, theo thứ tự giám đốc chốt (2026-12). */
export const CONTRACT_TYPE_ORDER: { value: ContractType; label: string }[] = [
  { value: 'TRON_GOI_A_Z', label: 'Trọn gói' },
  { value: 'THO_VA_NHAN_CONG_HOAN_THIEN', label: 'Phần thô + nhân công hoàn thiện thô' },
  { value: 'HOAN_THIEN', label: 'Hoàn thiện' },
  { value: 'NHAN_CONG', label: 'Khoán nhân công' },
  { value: 'CAI_TAO', label: 'Nhà cải tạo' },
  { value: 'CHUNG_CU', label: 'Căn hộ chung cư' },
];

/**
 * Bộ bước mẫu dùng cho 1 hình thức hợp đồng: nếu admin đã tạo bộ bước riêng (ProcessTemplate có
 * contractType) thì dùng nguyên bộ đó — admin đã chọn lọc nên KHÔNG lọc theo scope nữa. Chưa có thì
 * dùng quy trình chuẩn và lọc hạng mục theo `templatePhaseAppliesToContract`.
 */
export async function resolveContractTemplate<T extends Prisma.ProcessTemplateInclude>(
  prisma: PrismaClient,
  contractType: ContractType,
  include: T,
) {
  const own = await prisma.processTemplate.findUnique({ where: { contractType }, include });
  if (own) return { template: own, filterByScope: false };
  const standard = await prisma.processTemplate.findFirst({ where: { name: STANDARD_TEMPLATE_NAME }, include });
  return { template: standard, filterByScope: true };
}
