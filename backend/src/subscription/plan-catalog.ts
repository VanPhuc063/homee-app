import { SubscriptionPlan } from '@prisma/client';

export interface PlanDef {
  /// Product ID đăng ký trên App Store Connect/Google Play Console — PLACEHOLDER, phải đổi lại
  /// đúng ID thật sau khi tạo sản phẩm (xem IAP_SETUP.md).
  productId: string;
  label: string;
  priceVnd: number;
  /// SUBSCRIPTION = auto-renewing thật (chỉ 2 gói theo tháng). ONE_TIME = mua đứt 1 lần, backend
  /// tự cộng hạn dùng — dùng cho các gói 6/9/12 tháng vì Apple KHÔNG hỗ trợ chu kỳ 9 tháng cho
  /// subscription (chỉ 1 tuần/1-2-3-6 tháng/1 năm), nên mọi gói "mua trọn gói N tháng" đều xử lý
  /// nhất quán theo kiểu mua đứt thay vì tách riêng cái nào subscription được cái nào không.
  kind: 'SUBSCRIPTION' | 'ONE_TIME';
  /// null = vĩnh viễn (AI Premium mua 1 lần).
  durationDays: number | null;
  /// ALL = dùng chung cho người đăng ký là chủ nhà hoặc chủ thầu (bảng giá 10/12/2026).
  audience: 'OWNER' | 'CONTRACTOR' | 'ALL' | 'ADDON';
  /// Ngừng bán: không hiện ở màn mua, không tạo đơn mới. Người đang có gói vẫn dùng đến hết hạn.
  retired?: boolean;
  /// Nhãn nổi bật tuỳ chọn hiện trên thẻ gói (mobile) — thuần marketing, không ảnh hưởng logic.
  badge?: 'POPULAR' | 'BEST';
}

export const PLAN_CATALOG: Record<SubscriptionPlan, PlanDef> = {
  // Bảng giá 10/12/2026 (tài liệu "Nhật Ký Thi Công — Mockup & yêu cầu"): người đăng ký trả phí,
  // tháng đầu 79.000đ, từ tháng thứ 2 500.000đ/tháng, trả từng tháng, không ràng buộc.
  STANDARD_FIRST_MONTH: {
    productId: 'com.homee.standard.firstmonth',
    label: 'Tháng đầu — dùng thử',
    priceVnd: 79_000,
    kind: 'ONE_TIME',
    durationDays: 30,
    audience: 'ALL',
  },
  STANDARD_MONTHLY: {
    productId: 'com.homee.standard.monthly',
    label: 'Theo tháng',
    priceVnd: 500_000,
    kind: 'ONE_TIME',
    durationDays: 30,
    audience: 'ALL',
  },
  OWNER_MONTHLY: {
    productId: 'com.homee.owner.monthly',
    label: 'Chủ nhà — Theo tháng',
    priceVnd: 500_000,
    kind: 'SUBSCRIPTION',
    durationDays: 30,
    audience: 'OWNER',
    retired: true,
  },
  OWNER_6MONTH: {
    productId: 'com.homee.owner.6month',
    label: 'Chủ nhà — 6 tháng',
    priceVnd: 2_800_000,
    kind: 'ONE_TIME',
    durationDays: 182,
    audience: 'OWNER',
    badge: 'POPULAR',
    retired: true,
  },
  OWNER_9MONTH: {
    productId: 'com.homee.owner.9month',
    label: 'Chủ nhà — 9 tháng',
    priceVnd: 4_000_000,
    kind: 'ONE_TIME',
    durationDays: 274,
    audience: 'OWNER',
    retired: true,
  },
  OWNER_12MONTH: {
    productId: 'com.homee.owner.12month',
    label: 'Chủ nhà — 12 tháng',
    // Hạ từ 5.5M (review 10.6): gói dài hơn phải rẻ hơn/tháng — 12 tháng ~417K < 9 tháng ~444K.
    priceVnd: 5_000_000,
    kind: 'ONE_TIME',
    durationDays: 365,
    audience: 'OWNER',
    retired: true,
  },
  CONTRACTOR_MONTHLY: {
    productId: 'com.homee.contractor.monthly',
    label: 'Nhà thầu — Theo tháng (1 dự án)',
    priceVnd: 500_000,
    kind: 'SUBSCRIPTION',
    durationDays: 30,
    audience: 'CONTRACTOR',
    retired: true,
  },
  CONTRACTOR_10PROJECTS: {
    productId: 'com.homee.contractor.10projects',
    label: 'Nhà thầu — Gói 10 dự án',
    priceVnd: 3_000_000,
    kind: 'ONE_TIME',
    // Review 10.6: gói 10 dự án cần thời hạn — tạo được tối đa 10 dự án trong 12 tháng.
    durationDays: 365,
    audience: 'CONTRACTOR',
    badge: 'BEST',
    retired: true,
  },
  CONTRACTOR_YEARLY: {
    productId: 'com.homee.contractor.yearly',
    label: 'Nhà thầu — Gói năm (không giới hạn dự án)',
    priceVnd: 10_000_000,
    kind: 'ONE_TIME',
    durationDays: 365,
    audience: 'CONTRACTOR',
    retired: true,
  },
  AI_PREMIUM: {
    productId: 'com.homee.ai.premium',
    label: 'AI Premium (mua 1 lần, dùng vĩnh viễn)',
    priceVnd: 700_000,
    kind: 'ONE_TIME',
    durationDays: null,
    audience: 'ADDON',
    retired: true,
  },
};

export function planByProductId(productId: string): { plan: SubscriptionPlan; def: PlanDef } | null {
  const entry = (Object.entries(PLAN_CATALOG) as [SubscriptionPlan, PlanDef][]).find(
    ([, d]) => d.productId === productId,
  );
  return entry ? { plan: entry[0], def: entry[1] } : null;
}

/// Gói do admin tạo tay (không qua App Store/Google Play) phân biệt bằng tiền tố transactionId —
/// không cần thêm cột/migration. "Tặng" = khuyến mãi/bù lỗi; "Dùng thử" = cho khách trải nghiệm
/// trước khi cài app mua thật (xem AdminService.activateTrial).
export const ADMIN_GRANT_TX_PREFIX = 'admin-grant-';
export const ADMIN_TRIAL_TX_PREFIX = 'admin-trial-';
export const DEFAULT_TRIAL_DAYS = 14;
/// Gói dùng thử khách tự đổi bằng mã khuyến mãi (PromoCode TRIAL).
export const PROMO_TRIAL_TX_PREFIX = 'promo-trial-';

export function isTrialSubscription(transactionId: string): boolean {
  return transactionId.startsWith(ADMIN_TRIAL_TX_PREFIX) || transactionId.startsWith(PROMO_TRIAL_TX_PREFIX);
}

/** Hai gói có tính là "trùng loại" không (chỉ được có 1 gói còn hạn mỗi loại). */
export function audiencesClash(a: PlanDef['audience'], b: PlanDef['audience']): boolean {
  if (a === 'ADDON' || b === 'ADDON') return a === b;
  return a === b || a === 'ALL' || b === 'ALL';
}

/** Gói còn bán không (AI Premium còn phụ thuộc công tắc AI). */
export function planPurchasable(plan: SubscriptionPlan): boolean {
  return !PLAN_CATALOG[plan]?.retired;
}
