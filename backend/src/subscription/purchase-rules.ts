import { BadRequestException } from '@nestjs/common';
import { SubscriptionPlan } from '@prisma/client';
import { aiEnabled } from '../ai/ai-premium';
import { PrismaService } from '../prisma/prisma.service';
import { PLAN_CATALOG, isTrialSubscription, planPurchasable } from './plan-catalog';

/** Tháng đầu 79.000đ chỉ dành cho người chưa từng trả tiền gói nào (dùng thử do admin/mã KM không tính). */
export async function firstMonthEligible(prisma: PrismaService, userId: string): Promise<boolean> {
  const subs = await prisma.subscription.findMany({
    where: { userId, plan: { not: 'AI_PREMIUM' } },
    select: { transactionId: true },
  });
  return !subs.some((s) => !isTrialSubscription(s.transactionId));
}

/** Chặn mua gói đã ngừng bán, AI Premium khi AI tắt, và tháng đầu khi đã từng trả tiền. */
export async function assertCanBuy(prisma: PrismaService, userId: string, plan: SubscriptionPlan) {
  if (!PLAN_CATALOG[plan]) throw new BadRequestException('Gói không hợp lệ');
  if (!planPurchasable(plan) || (plan === 'AI_PREMIUM' && !aiEnabled())) {
    throw new BadRequestException('Gói này đã ngừng bán');
  }
  if (plan === 'STANDARD_FIRST_MONTH' && !(await firstMonthEligible(prisma, userId))) {
    throw new BadRequestException('Giá tháng đầu 79.000đ chỉ áp dụng cho lần đăng ký đầu tiên — chọn gói theo tháng');
  }
}
