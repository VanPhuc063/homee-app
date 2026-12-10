import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, PromoCode, PromoType, SubscriptionPlan } from '@prisma/client';
import { sanitizeTransferContent } from '../bank-transfer/vietqr';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { audiencesClash, isTrialSubscription, PLAN_CATALOG, PROMO_TRIAL_TX_PREFIX } from '../subscription/plan-catalog';
import { PricingService } from './pricing.service';

export interface PromoInput {
  code?: string;
  type?: PromoType;
  percentOff?: number | null;
  plans?: SubscriptionPlan[];
  trialPlan?: SubscriptionPlan | null;
  trialDays?: number | null;
  maxUses?: number | null;
  startsAt?: string | null;
  expiresAt?: string | null;
  active?: boolean;
  note?: string | null;
}

/**
 * Mã khuyến mãi do admin tạo:
 *   - PERCENT: giảm x% giá trị đơn khi thanh toán chuyển khoản (giới hạn theo gói nếu muốn).
 *   - TRIAL: khách nhập mã → nhận ngay gói dùng thử N ngày.
 * Mỗi khách dùng 1 mã tối đa 1 lần; mã có thể giới hạn tổng lượt, ngày bắt đầu/kết thúc.
 * Lượt dùng chỉ được tính khi thành công (đơn đã lên gói / đã nhận dùng thử).
 */
@Injectable()
export class PromoService {
  constructor(
    private prisma: PrismaService,
    private pricing: PricingService,
    private notifications: NotificationsService,
  ) {}

  static normalize(code: string) {
    return sanitizeTransferContent(code ?? '').replace(/ /g, '');
  }

  /** Tìm mã còn dùng được cho khách này — báo lỗi dễ hiểu nếu không. */
  async findUsable(userId: string, rawCode: string) {
    const code = PromoService.normalize(rawCode);
    if (!code) throw new BadRequestException('Nhập mã khuyến mãi');
    const promo = await this.prisma.promoCode.findUnique({ where: { code } });
    if (!promo || !promo.active) throw new BadRequestException('Mã không tồn tại hoặc đã ngừng áp dụng');
    const now = new Date();
    if (promo.startsAt && promo.startsAt > now) {
      throw new BadRequestException(`Mã áp dụng từ ${promo.startsAt.toLocaleDateString('vi-VN')}`);
    }
    if (promo.expiresAt && promo.expiresAt < now) throw new BadRequestException('Mã đã hết hạn');
    if (promo.maxUses !== null && promo.usedCount >= promo.maxUses) throw new BadRequestException('Mã đã hết lượt sử dụng');
    const used = await this.prisma.promoRedemption.findUnique({ where: { promoId_userId: { promoId: promo.id, userId } } });
    if (used) throw new BadRequestException('Bạn đã dùng mã này rồi');
    return promo;
  }

  describe(p: PromoCode) {
    return {
      code: p.code,
      type: p.type,
      percentOff: p.percentOff,
      plans: p.plans,
      trialPlan: p.trialPlan,
      trialDays: p.trialDays,
      expiresAt: p.expiresAt,
      label:
        p.type === 'PERCENT'
          ? `Giảm ${p.percentOff}%${p.plans.length ? ` cho ${p.plans.map((x) => PLAN_CATALOG[x].label).join(', ')}` : ''}`
          : `Dùng thử "${PLAN_CATALOG[p.trialPlan!].label}" ${p.trialDays} ngày`,
    };
  }

  async check(userId: string, code: string, plan?: SubscriptionPlan) {
    const promo = await this.findUsable(userId, code);
    if (plan && promo.type === 'PERCENT') return { ...this.describe(promo), ...(await this.quote(userId, code, plan)).summary };
    return this.describe(promo);
  }

  /** Tính giá đơn chuyển khoản khi áp mã giảm %. */
  async quote(userId: string, code: string, plan: SubscriptionPlan) {
    const promo = await this.findUsable(userId, code);
    if (promo.type !== 'PERCENT') {
      throw new BadRequestException('Đây là mã dùng thử — nhập ở mục "Mã khuyến mãi" trong trang Gói & Thanh toán');
    }
    if (promo.plans.length && !promo.plans.includes(plan)) {
      throw new BadRequestException(`Mã chỉ áp dụng cho: ${promo.plans.map((x) => PLAN_CATALOG[x].label).join(', ')}`);
    }
    const listPriceVnd = await this.pricing.price(plan);
    const discountVnd = Math.min(listPriceVnd, Math.round((listPriceVnd * promo.percentOff!) / 100));
    return {
      promo,
      summary: { listPriceVnd, discountVnd, amountVnd: listPriceVnd - discountVnd },
    };
  }

  /** Ghi nhận 1 lượt dùng mã cho đơn chuyển khoản vừa lên gói (gọi trong transaction xác nhận). */
  async recordOrderRedemption(
    tx: Prisma.TransactionClient,
    order: { id: string; userId: string; promoCodeId: string | null; discountVnd: number },
    subscriptionId: string,
  ) {
    if (!order.promoCodeId) return;
    const r = await tx.promoRedemption.createMany({
      data: [{ promoId: order.promoCodeId, userId: order.userId, paymentOrderId: order.id, subscriptionId, discountVnd: order.discountVnd }],
      skipDuplicates: true,
    });
    if (r.count) await tx.promoCode.update({ where: { id: order.promoCodeId }, data: { usedCount: { increment: 1 } } });
  }

  /** Khách nhập mã dùng thử → nhận gói ngay. */
  async redeemTrial(userId: string, rawCode: string) {
    const promo = await this.findUsable(userId, rawCode);
    if (promo.type !== 'TRIAL') {
      throw new BadRequestException(`Mã giảm ${promo.percentOff}% — chọn gói và nhập mã ở bước thanh toán`);
    }
    const plan = promo.trialPlan!;
    const def = PLAN_CATALOG[plan];
    const now = new Date();
    const active = await this.prisma.subscription.findMany({
      where: { userId, status: 'ACTIVE', OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
    });
    const clash = active.find((s) => audiencesClash(PLAN_CATALOG[s.plan].audience, def.audience));
    if (clash) {
      throw new BadRequestException(
        `Bạn đang có gói "${PLAN_CATALOG[clash.plan].label}"${isTrialSubscription(clash.transactionId) ? ' (dùng thử)' : ''} còn hạn`,
      );
    }
    const expiresAt = new Date(now.getTime() + promo.trialDays! * 864e5);
    const sub = await this.prisma.$transaction(async (tx) => {
      // Khoá lượt: điều kiện usedCount < maxUses kiểm tra lại trong transaction, tránh vượt lượt khi nhiều khách nhập cùng lúc.
      const locked = await tx.promoCode.updateMany({
        where: { id: promo.id, active: true, ...(promo.maxUses !== null ? { usedCount: { lt: promo.maxUses } } : {}) },
        data: { usedCount: { increment: 1 } },
      });
      if (!locked.count) throw new BadRequestException('Mã đã hết lượt sử dụng');
      const created = await tx.subscription.create({
        data: {
          userId,
          plan,
          store: 'PROMO',
          productId: def.productId,
          transactionId: `${PROMO_TRIAL_TX_PREFIX}${promo.code}-${userId.slice(0, 8)}-${Date.now()}`,
          expiresAt,
        },
      });
      // unique(promoId,userId) chặn 1 khách bấm 2 lần cùng lúc.
      await tx.promoRedemption.create({ data: { promoId: promo.id, userId, subscriptionId: created.id } });
      return created;
    });
    await this.notifications.notifyUser(userId, {
      title: 'Đã kích hoạt gói dùng thử',
      body: `Mã ${promo.code}: dùng thử "${def.label}" ${promo.trialDays} ngày, đến hết ${expiresAt.toLocaleDateString('vi-VN')}.`,
      type: 'SUBSCRIPTION_TRIAL',
    });
    return { plan, label: def.label, trialDays: promo.trialDays, expiresAt, subscriptionId: sub.id };
  }

  // ---------- Admin ----------

  list() {
    return this.prisma.promoCode.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        redemptions: {
          orderBy: { createdAt: 'desc' },
          take: 20,
          include: { user: { select: { id: true, name: true, email: true, phone: true } } },
        },
      },
    });
  }

  private validate(d: PromoInput, current?: PromoCode) {
    const type = d.type ?? current?.type;
    const data: Prisma.PromoCodeUncheckedUpdateInput = {};
    if (d.code !== undefined) {
      const code = PromoService.normalize(d.code);
      if (code.length < 3 || code.length > 20) throw new BadRequestException('Mã 3–20 ký tự chữ/số, không dấu');
      data.code = code;
    }
    if (d.type !== undefined) data.type = d.type;
    if (type === 'PERCENT') {
      const pct = d.percentOff ?? current?.percentOff;
      if (!pct || !Number.isInteger(pct) || pct < 1 || pct > 100) throw new BadRequestException('Mức giảm 1–100%');
      data.percentOff = pct;
      if (d.plans !== undefined) data.plans = d.plans.filter((p) => PLAN_CATALOG[p]);
      data.trialPlan = null;
      data.trialDays = null;
    } else if (type === 'TRIAL') {
      const plan = d.trialPlan ?? current?.trialPlan;
      const days = d.trialDays ?? current?.trialDays;
      if (!plan || !PLAN_CATALOG[plan]) throw new BadRequestException('Chọn gói dùng thử');
      if (!days || !Number.isInteger(days) || days < 1 || days > 365) throw new BadRequestException('Số ngày dùng thử 1–365');
      data.trialPlan = plan;
      data.trialDays = days;
      data.percentOff = null;
      data.plans = [];
    } else {
      throw new BadRequestException('Chọn loại mã');
    }
    if (d.maxUses !== undefined) {
      if (d.maxUses !== null && (!Number.isInteger(d.maxUses) || d.maxUses < 1)) throw new BadRequestException('Số lượt tối thiểu 1');
      data.maxUses = d.maxUses;
    }
    const date = (v: string | null | undefined) => (v === undefined ? undefined : v ? new Date(v) : null);
    const startsAt = date(d.startsAt);
    const expiresAt = date(d.expiresAt);
    for (const v of [startsAt, expiresAt]) if (v && isNaN(v.getTime())) throw new BadRequestException('Ngày không hợp lệ');
    if (startsAt !== undefined) data.startsAt = startsAt;
    if (expiresAt !== undefined) data.expiresAt = expiresAt;
    const s = startsAt !== undefined ? startsAt : current?.startsAt;
    const e = expiresAt !== undefined ? expiresAt : current?.expiresAt;
    if (s && e && e <= s) throw new BadRequestException('Ngày kết thúc phải sau ngày bắt đầu');
    if (d.active !== undefined) data.active = d.active;
    if (d.note !== undefined) data.note = d.note?.trim() || null;
    return data;
  }

  async create(d: PromoInput) {
    if (!d.code) throw new BadRequestException('Nhập mã');
    const data = this.validate(d) as Prisma.PromoCodeUncheckedCreateInput;
    try {
      return await this.prisma.promoCode.create({ data });
    } catch (e) {
      if ((e as { code?: string }).code === 'P2002') throw new BadRequestException('Mã này đã tồn tại');
      throw e;
    }
  }

  async update(id: string, d: PromoInput) {
    const current = await this.prisma.promoCode.findUnique({ where: { id } });
    if (!current) throw new NotFoundException();
    // Mã đã có người dùng: không đổi loại/mã để lịch sử không sai nghĩa.
    if (current.usedCount > 0 && ((d.type && d.type !== current.type) || (d.code && PromoService.normalize(d.code) !== current.code))) {
      throw new BadRequestException('Mã đã có người dùng — không đổi được mã/loại, hãy tạo mã mới');
    }
    try {
      return await this.prisma.promoCode.update({ where: { id }, data: this.validate(d, current) });
    } catch (e) {
      if ((e as { code?: string }).code === 'P2002') throw new BadRequestException('Mã này đã tồn tại');
      throw e;
    }
  }

  async remove(id: string) {
    const current = await this.prisma.promoCode.findUnique({ where: { id } });
    if (!current) throw new NotFoundException();
    if (current.usedCount > 0) {
      // Giữ lịch sử lượt dùng — chỉ ngừng áp dụng.
      return this.prisma.promoCode.update({ where: { id }, data: { active: false } });
    }
    await this.prisma.promoCode.delete({ where: { id } });
    return { deleted: true };
  }
}
