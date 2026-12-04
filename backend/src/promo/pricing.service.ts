import { BadRequestException, Injectable } from '@nestjs/common';
import { SubscriptionPlan } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { PLAN_CATALOG, PlanDef } from '../subscription/plan-catalog';

export type PricedPlan = PlanDef & { basePriceVnd: number };

/**
 * Giá bán gói: mặc định lấy plan-catalog.ts, admin chỉnh được trên trang quản trị (bảng PlanPrice).
 * Giá này dùng cho bảng giá trong app + thanh toán chuyển khoản. Giá thu qua App Store/Google Play
 * do store quyết định (chỉnh trên App Store Connect/Play Console), backend không đổi được.
 */
@Injectable()
export class PricingService {
  constructor(private prisma: PrismaService) {}

  async catalog(): Promise<Record<SubscriptionPlan, PricedPlan>> {
    const overrides = await this.prisma.planPrice.findMany();
    const map = new Map(overrides.map((o) => [o.plan, o.priceVnd]));
    return Object.fromEntries(
      (Object.entries(PLAN_CATALOG) as [SubscriptionPlan, PlanDef][]).map(([plan, def]) => [
        plan,
        { ...def, priceVnd: map.get(plan) ?? def.priceVnd, basePriceVnd: def.priceVnd },
      ]),
    ) as Record<SubscriptionPlan, PricedPlan>;
  }

  async price(plan: SubscriptionPlan) {
    const def = PLAN_CATALOG[plan];
    if (!def) throw new BadRequestException('Gói không hợp lệ');
    const o = await this.prisma.planPrice.findUnique({ where: { plan } });
    return o?.priceVnd ?? def.priceVnd;
  }

  /** null = về giá mặc định. */
  async setPrice(plan: SubscriptionPlan, priceVnd: number | null) {
    if (!PLAN_CATALOG[plan]) throw new BadRequestException('Gói không hợp lệ');
    if (priceVnd === null) {
      await this.prisma.planPrice.deleteMany({ where: { plan } });
    } else {
      if (!Number.isInteger(priceVnd) || priceVnd < 1000 || priceVnd > 1_000_000_000) {
        throw new BadRequestException('Giá phải từ 1.000đ trở lên');
      }
      await this.prisma.planPrice.upsert({ where: { plan }, create: { plan, priceVnd }, update: { priceVnd } });
    }
    return (await this.catalog())[plan];
  }
}
