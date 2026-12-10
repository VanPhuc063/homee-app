import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PaymentOrderStatus, PaymentProvider, SubscriptionPlan } from '@prisma/client';
import { randomInt } from 'crypto';
import * as QRCode from 'qrcode';
import { AffiliateService } from '../affiliate/affiliate.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { PricingService } from '../promo/pricing.service';
import { PromoService } from '../promo/promo.service';
import { PLAN_CATALOG, audiencesClash } from '../subscription/plan-catalog';
import { assertCanBuy } from '../subscription/purchase-rules';
import { buildVietQrPayload, sanitizeTransferContent, VN_BANKS } from './vietqr';

const SETTING_ID = 'default';
export const BANK_TX_PREFIX = 'bank-';
const PLATFORMS = ['web', 'android', 'ios'] as const;

/**
 * Thanh toán gói bằng chuyển khoản ngân hàng (thay/bổ sung cho IAP):
 *   khách chọn gói → tạo đơn có mã riêng → app hiện QR VietQR (đã điền số tiền + nội dung = mã đơn)
 *   → khách chuyển và bấm "Tôi đã chuyển khoản" → admin đối chiếu sao kê rồi "Xác nhận" → lên gói.
 *
 * Mở rộng đối soát tự động: webhook SePay/Casso chỉ cần gọi `matchIncomingTransfer(nội dung, số
 * tiền, provider, mã giao dịch)` — tìm mã đơn trong nội dung, đủ tiền thì tự `confirm` như admin.
 */
@Injectable()
export class BankTransferService {
  constructor(
    private prisma: PrismaService,
    private affiliate: AffiliateService,
    private notifications: NotificationsService,
    private pricing: PricingService,
    private promos: PromoService,
  ) {}

  banks() {
    return VN_BANKS;
  }

  async getSettings() {
    return (
      (await this.prisma.paymentSetting.findUnique({ where: { id: SETTING_ID } })) ??
      (await this.prisma.paymentSetting.create({ data: { id: SETTING_ID } }))
    );
  }

  async updateSettings(dto: {
    enabled?: boolean;
    bankBin?: string;
    accountNumber?: string;
    accountName?: string;
    contentPrefix?: string;
    note?: string;
    platforms?: string[];
  }) {
    const bank = dto.bankBin !== undefined ? VN_BANKS.find((b) => b.bin === dto.bankBin) : undefined;
    if (dto.bankBin && !bank) throw new BadRequestException('Ngân hàng không hợp lệ');
    const prefix = dto.contentPrefix !== undefined ? sanitizeTransferContent(dto.contentPrefix).replace(/ /g, '') : undefined;
    if (prefix !== undefined && (prefix.length < 2 || prefix.length > 10)) {
      throw new BadRequestException('Tiền tố nội dung 2–10 ký tự chữ/số, không dấu');
    }
    const accountNumber = dto.accountNumber?.replace(/\s/g, '');
    if (accountNumber !== undefined && accountNumber && !/^[0-9A-Za-z]{4,25}$/.test(accountNumber)) {
      throw new BadRequestException('Số tài khoản không hợp lệ');
    }
    const current = await this.getSettings();
    const next = {
      enabled: dto.enabled,
      bankBin: dto.bankBin,
      bankName: bank?.name,
      accountNumber,
      accountName: dto.accountName !== undefined ? sanitizeTransferContent(dto.accountName) || null : undefined,
      contentPrefix: prefix,
      note: dto.note !== undefined ? dto.note.trim() || null : undefined,
      platforms: dto.platforms?.filter((p) => (PLATFORMS as readonly string[]).includes(p)),
    };
    const merged = { ...current, ...Object.fromEntries(Object.entries(next).filter(([, v]) => v !== undefined)) };
    if (merged.enabled && (!merged.bankBin || !merged.accountNumber || !merged.accountName)) {
      throw new BadRequestException('Cần chọn ngân hàng, nhập số tài khoản và tên chủ tài khoản trước khi bật');
    }
    return this.prisma.paymentSetting.update({ where: { id: SETTING_ID }, data: next });
  }

  /** Cấu hình cho app: có bật chuyển khoản trên nền tảng này không (không lộ gì khi đang tắt). */
  async publicConfig(platform?: string) {
    const s = await this.getSettings();
    const enabled = s.enabled && !!s.bankBin && !!s.accountNumber && (!platform || s.platforms.includes(platform));
    return enabled ? { enabled: true, bankName: s.bankName, note: s.note } : { enabled: false };
  }

  async createOrder(userId: string, plan: SubscriptionPlan, platform?: string, promoCode?: string) {
    await assertCanBuy(this.prisma, userId, plan);
    const s = await this.getSettings();
    if (!(await this.publicConfig(platform)).enabled) {
      throw new BadRequestException('Thanh toán chuyển khoản đang tạm tắt');
    }
    // Giá theo bảng giá admin chỉnh; có mã giảm % thì trừ luôn vào số tiền trên QR.
    let listPriceVnd = await this.pricing.price(plan);
    let discountVnd = 0;
    let promoCodeId: string | null = null;
    if (promoCode?.trim()) {
      const q = await this.promos.quote(userId, promoCode, plan);
      ({ listPriceVnd, discountVnd } = q.summary);
      promoCodeId = q.promo.id;
    }
    const amountVnd = listPriceVnd - discountVnd;

    // Đơn chờ cùng gói/giá/mã còn trong 24h thì dùng lại — khách mở lại màn thanh toán không sinh mã mới.
    const reuse = await this.prisma.paymentOrder.findFirst({
      where: {
        userId,
        plan,
        status: { in: ['PENDING', 'CLAIMED'] },
        accountNumber: s.accountNumber!,
        amountVnd,
        promoCodeId,
        createdAt: { gt: new Date(Date.now() - 864e5) },
      },
      orderBy: { createdAt: 'desc' },
    });
    if (reuse) return this.present(reuse);

    for (let i = 0; i < 5; i++) {
      const code = `${s.contentPrefix}${randomInt(100000, 1000000)}`;
      try {
        const order = await this.prisma.paymentOrder.create({
          data: {
            code,
            userId,
            plan,
            amountVnd,
            listPriceVnd,
            discountVnd,
            promoCodeId,
            bankBin: s.bankBin!,
            bankName: s.bankName,
            accountNumber: s.accountNumber!,
            accountName: s.accountName,
          },
        });
        // Mã giảm 100% — không cần chuyển khoản, lên gói ngay.
        if (amountVnd === 0) {
          await this.confirm(order.id, 'MANUAL', 'promo-free');
          return this.getMyOrder(userId, order.id);
        }
        return this.present(order);
      } catch (e) {
        if ((e as { code?: string }).code !== 'P2002') throw e; // trùng mã — thử mã khác
      }
    }
    throw new BadRequestException('Không tạo được mã đơn, thử lại');
  }

  async getMyOrder(userId: string, id: string) {
    const order = await this.prisma.paymentOrder.findUnique({ where: { id } });
    if (!order || order.userId !== userId) throw new NotFoundException();
    return this.present(order);
  }

  async claim(userId: string, id: string) {
    const order = await this.prisma.paymentOrder.findUnique({ where: { id } });
    if (!order || order.userId !== userId) throw new NotFoundException();
    if (order.status === 'PENDING') {
      await this.prisma.paymentOrder.update({ where: { id }, data: { status: 'CLAIMED', claimedAt: new Date() } });
    }
    return this.getMyOrder(userId, id);
  }

  async adminList(status?: PaymentOrderStatus) {
    return this.prisma.paymentOrder.findMany({
      where: status ? { status } : { status: { not: 'PENDING' } },
      orderBy: [{ claimedAt: 'desc' }, { createdAt: 'desc' }],
      take: 200,
      include: {
        user: { select: { id: true, name: true, email: true, phone: true } },
        promoCode: { select: { code: true, percentOff: true } },
      },
    });
  }

  async pendingCount() {
    return this.prisma.paymentOrder.count({ where: { status: 'CLAIMED' } });
  }

  /** Nhận tiền xong → lên gói. Dùng chung cho admin bấm tay và webhook đối soát tự động. */
  async confirm(id: string, provider: PaymentProvider, providerRef?: string) {
    const order = await this.prisma.paymentOrder.findUnique({ where: { id } });
    if (!order) throw new NotFoundException();
    if (order.status === 'PAID') return order;
    if (order.status === 'CANCELLED' && provider !== 'MANUAL') return order;
    const def = PLAN_CATALOG[order.plan];

    // Đang có gói cùng loại còn hạn thì cộng nối tiếp từ ngày hết hạn, không mất ngày đã trả
    // (gói 500K mua khi tháng đầu 79K chưa hết thì nối sau tháng đầu).
    const now = new Date();
    const current = def.durationDays
      ? (
          await this.prisma.subscription.findMany({
            where: { userId: order.userId, status: 'ACTIVE', expiresAt: { gt: now } },
            orderBy: { expiresAt: 'desc' },
          })
        ).find((s) => s.plan === order.plan || audiencesClash(PLAN_CATALOG[s.plan].audience, def.audience))
      : null;
    const start = current?.expiresAt ?? now;
    const expiresAt = def.durationDays ? new Date(start.getTime() + def.durationDays * 864e5) : null;

    const updated = await this.prisma.$transaction(async (tx) => {
      // Khoá đơn bằng điều kiện trạng thái — 2 lần xác nhận đồng thời chỉ 1 lần lên gói.
      const locked = await tx.paymentOrder.updateMany({
        where: { id, status: { not: 'PAID' } },
        data: { status: 'PAID', paidAt: now, provider, providerRef },
      });
      if (locked.count === 0) return null;
      const sub = await tx.subscription.create({
        data: {
          userId: order.userId,
          plan: order.plan,
          store: 'BANK',
          productId: def.productId,
          transactionId: `${BANK_TX_PREFIX}${order.code}`,
          expiresAt,
        },
      });
      await this.promos.recordOrderRedemption(tx, order, sub.id);
      return tx.paymentOrder.update({ where: { id }, data: { subscriptionId: sub.id } });
    });
    if (!updated) return this.prisma.paymentOrder.findUniqueOrThrow({ where: { id } });

    if (order.amountVnd > 0) await this.affiliate.recordCommission(order.userId, updated.subscriptionId!, order.amountVnd);
    await this.notifications.notifyUser(order.userId, {
      title: 'Gói đã được kích hoạt',
      body: `Đã nhận ${order.amountVnd.toLocaleString('vi-VN')}đ (${order.code}) — ${def.label}${
        expiresAt ? ` dùng đến ${expiresAt.toLocaleDateString('vi-VN')}` : ''
      }. Cảm ơn bạn!`,
      type: 'SUBSCRIPTION_ACTIVATED',
    });
    return updated;
  }

  async cancel(id: string) {
    const order = await this.prisma.paymentOrder.findUnique({ where: { id } });
    if (!order) throw new NotFoundException();
    if (order.status === 'PAID') throw new BadRequestException('Đơn đã lên gói, không huỷ được');
    return this.prisma.paymentOrder.update({ where: { id }, data: { status: 'CANCELLED' } });
  }

  /**
   * Điểm nối cho đối soát tự động (SePay/Casso webhook): tìm mã đơn trong nội dung chuyển khoản,
   * đủ tiền thì lên gói. Trả về đơn đã khớp hoặc null (không khớp/thiếu tiền → để admin xử lý tay).
   */
  async matchIncomingTransfer(content: string, amount: number, provider: PaymentProvider, ref: string) {
    const s = await this.getSettings();
    const m = sanitizeTransferContent(content).replace(/ /g, '').match(new RegExp(`${s.contentPrefix}\\d{6}`));
    if (!m) return null;
    const order = await this.prisma.paymentOrder.findUnique({ where: { code: m[0] } });
    if (!order || order.status === 'PAID' || amount < order.amountVnd) return null;
    return this.confirm(order.id, provider, ref);
  }

  /** Thêm ảnh QR + thông tin hiển thị cho app. */
  private async present(order: {
    id: string;
    code: string;
    plan: SubscriptionPlan;
    amountVnd: number;
    status: PaymentOrderStatus;
    bankBin: string;
    bankName: string | null;
    accountNumber: string;
    accountName: string | null;
    createdAt: Date;
    paidAt: Date | null;
    listPriceVnd: number | null;
    discountVnd: number;
    promoCodeId: string | null;
  }) {
    const payload = buildVietQrPayload({
      bankBin: order.bankBin,
      accountNumber: order.accountNumber,
      amount: order.amountVnd,
      content: order.code,
    });
    const qrDataUrl = await QRCode.toDataURL(payload, { margin: 1, width: 480, errorCorrectionLevel: 'M' });
    const s = await this.getSettings();
    const promo = order.promoCodeId
      ? await this.prisma.promoCode.findUnique({ where: { id: order.promoCodeId }, select: { code: true, percentOff: true } })
      : null;
    return {
      id: order.id,
      code: order.code,
      plan: order.plan,
      planLabel: PLAN_CATALOG[order.plan].label,
      amountVnd: order.amountVnd,
      listPriceVnd: order.listPriceVnd ?? order.amountVnd,
      discountVnd: order.discountVnd,
      promo,
      status: order.status,
      bankName: order.bankName,
      accountNumber: order.accountNumber,
      accountName: order.accountName,
      note: s.note,
      qrDataUrl,
      createdAt: order.createdAt,
      paidAt: order.paidAt,
    };
  }
}
