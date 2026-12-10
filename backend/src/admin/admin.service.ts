import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { AdPlacement, Prisma, SubscriptionPlan, WithdrawalStatus } from '@prisma/client';
import { TRIAL_DAYS, trialStart } from '../billing/read-only.middleware';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  ADMIN_GRANT_TX_PREFIX,
  ADMIN_TRIAL_TX_PREFIX,
  DEFAULT_TRIAL_DAYS,
  PLAN_CATALOG,
  audiencesClash,
  isTrialSubscription,
} from '../subscription/plan-catalog';

/** Admin: rút tiền Affiliate, gói của user, bài viết Thông tin, sản phẩm Shop vật dụng. */
@Injectable()
export class AdminService {
  constructor(
    private prisma: PrismaService,
    private notifications: NotificationsService,
  ) {}

  // ---------- Rút tiền ----------
  listWithdrawals(status?: WithdrawalStatus) {
    return this.prisma.withdrawal.findMany({
      where: status ? { status } : {},
      include: { user: { select: { id: true, name: true, phone: true, email: true } } },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
  }

  /** PENDING → PROCESSING → COMPLETED; PENDING/PROCESSING → REJECTED (trả lại số dư). */
  async setWithdrawalStatus(id: string, status: WithdrawalStatus) {
    const w = await this.prisma.withdrawal.findUnique({ where: { id } });
    if (!w) throw new NotFoundException();
    const allowed: Record<WithdrawalStatus, WithdrawalStatus[]> = {
      PENDING: ['PROCESSING', 'COMPLETED', 'REJECTED'],
      PROCESSING: ['COMPLETED', 'REJECTED'],
      COMPLETED: [],
      REJECTED: [],
    };
    if (!allowed[w.status].includes(status)) {
      throw new BadRequestException(`Không đổi được từ ${w.status} sang ${status}`);
    }
    const updated = await this.prisma.withdrawal.update({ where: { id }, data: { status } });
    const amount = Number(w.amount).toLocaleString('vi-VN');
    const msg: Partial<Record<WithdrawalStatus, [string, string]>> = {
      PROCESSING: ['Đang xử lý rút tiền', `Yêu cầu rút ${amount}đ đang được xử lý.`],
      COMPLETED: ['Đã chuyển tiền', `${amount}đ đã được chuyển vào tài khoản ${w.bankName} của bạn.`],
      REJECTED: ['Yêu cầu rút tiền bị từ chối', `Yêu cầu rút ${amount}đ bị từ chối, số tiền đã được hoàn lại số dư.`],
    };
    if (msg[status]) {
      await this.notifications.notifyUser(w.userId, { title: msg[status]![0], body: msg[status]![1], type: 'WITHDRAWAL_UPDATED' });
    }
    return updated;
  }

  // ---------- Gói của user ----------
  /** Trường lấy cho thẻ người dùng ở admin: gói + các dự án tham gia (để tính dùng thử 61 ngày). */
  private readonly userSelect = {
    id: true,
    name: true,
    phone: true,
    email: true,
    createdAt: true,
    signupRole: true,
    passwordHash: true,
    subscriptions: { orderBy: { createdAt: 'desc' as const } },
    memberships: {
      orderBy: { createdAt: 'desc' as const },
      select: {
        role: true,
        project: { select: { id: true, name: true, status: true, createdAt: true, billingOwnerId: true } },
      },
    },
  } satisfies Prisma.UserSelect;

  /**
   * Bổ sung thông tin admin cần để chọn đúng gói: vai trò (lúc đăng ký + suy ra từ dự án thật),
   * từng dự án còn bao nhiêu ngày dùng thử miễn phí / đã bị khoá chỉ đọc chưa, cách đăng nhập.
   * Cùng quy tắc với ReadOnlyMiddleware.projectWritable (TRIAL_DAYS, trialStart, gói Chủ nhà/Nhà thầu).
   */
  private describeUser(u: Prisma.UserGetPayload<{ select: AdminService['userSelect'] }>) {
    const now = Date.now();
    const activeSubs = u.subscriptions.filter((s) => s.status === 'ACTIVE' && (!s.expiresAt || s.expiresAt.getTime() > now));
    const hasProjectPlan = activeSubs.some((s) => PLAN_CATALOG[s.plan].audience !== 'ADDON');
    const projects = u.memberships.map(({ role, project }) => {
      const trialEndsAt = new Date(trialStart(project.createdAt).getTime() + TRIAL_DAYS * 864e5);
      const isBillingOwner = project.billingOwnerId === u.id;
      const inTrial = trialEndsAt.getTime() > now;
      return {
        id: project.id,
        name: project.name,
        status: project.status,
        role,
        isBillingOwner,
        trialEndsAt,
        trialDaysLeft: inTrial ? Math.ceil((trialEndsAt.getTime() - now) / 864e5) : 0,
        // Chỉ biết chắc khi user là người trả tiền của dự án; dự án của người khác thì tuỳ gói của họ.
        readOnly: isBillingOwner ? !inTrial && !hasProjectPlan : null,
      };
    });
    const ownsAsContractor = u.memberships.some((m) => m.role === 'MAIN_CONTRACTOR');
    const ownsAsOwner = u.memberships.some((m) => m.role === 'OWNER');
    const { passwordHash, memberships, ...rest } = u;
    return {
      ...rest,
      loginMethod: passwordHash ? 'PASSWORD' : 'OTP',
      // Vai trò hiệu lực: theo dự án thật nếu đã có (ưu tiên thầu chính > chủ nhà > vai trò khác như
      // giám sát/thầu phụ), không thì theo lựa chọn lúc đăng ký.
      role: ownsAsContractor ? 'MAIN_CONTRACTOR' : ownsAsOwner ? 'OWNER' : (u.memberships[0]?.role ?? u.signupRole),
      projects,
    };
  }

  async findUsers(q: string) {
    const s = q.trim();
    if (!s) return [];
    const users = await this.prisma.user.findMany({
      where: {
        OR: [
          // Tìm đúng theo id — dùng khi mở thẻ người dùng từ link #/subs?user=<id>.
          ...(/^[0-9a-f-]{36}$/i.test(s) ? [{ id: s }] : []),
          { phone: { contains: s } },
          { email: { contains: s, mode: 'insensitive' } },
          { name: { contains: s, mode: 'insensitive' } },
        ],
      },
      select: this.userSelect,
      take: 20,
    });
    return users.map((u) => this.describeUser(u));
  }

  /** Khách đăng ký gần đây — admin không cần biết trước SĐT/email để tìm. */
  async recentUsers(limit = 20) {
    const users = await this.prisma.user.findMany({
      orderBy: { createdAt: 'desc' },
      select: this.userSelect,
      take: Math.min(Math.max(limit, 1), 100),
    });
    return users.map((u) => this.describeUser(u));
  }


  /** Tặng/gia hạn gói tay (khuyến mãi, bù lỗi thanh toán...). Không tính hoa hồng affiliate. */
  async grantSubscription(userId: string, plan: SubscriptionPlan, days?: number) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundException('Không tìm thấy user');
    const def = PLAN_CATALOG[plan];
    if (!def) throw new BadRequestException('Gói không hợp lệ');
    const durationDays = days ?? def.durationDays;
    return this.prisma.subscription.create({
      data: {
        userId,
        plan,
        // Gói tặng tay không đi qua store — ghi APPLE cho đủ cột bắt buộc, phân biệt bằng transactionId.
        store: 'APPLE',
        productId: def.productId,
        transactionId: `${ADMIN_GRANT_TX_PREFIX}${Date.now()}-${userId.slice(0, 8)}`,
        expiresAt: durationDays ? new Date(Date.now() + durationDays * 864e5) : null,
      },
    });
  }

  /**
   * Kích hoạt gói trải nghiệm — khách dùng thử đủ tính năng trước khi cài app mua thật qua store.
   * Luôn có hạn (mặc định DEFAULT_TRIAL_DAYS), không tính hoa hồng affiliate, báo cho khách qua
   * thông báo trong app + push.
   *
   * Chặn khi khách đang có gói cùng loại còn hạn (trả phí hoặc đang dùng thử) — kích hoạt chồng
   * không có tác dụng gì mà làm lịch sử gói khó đọc; muốn gia hạn thì dùng "Tặng gói".
   */
  async activateTrial(userId: string, plan: SubscriptionPlan, days = DEFAULT_TRIAL_DAYS) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundException('Không tìm thấy user');
    const def = PLAN_CATALOG[plan];
    if (!def) throw new BadRequestException('Gói không hợp lệ');

    const now = new Date();
    const active = await this.prisma.subscription.findMany({
      where: { userId, status: 'ACTIVE', OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
    });
    const clash = active.find((s) => audiencesClash(PLAN_CATALOG[s.plan].audience, def.audience));
    if (clash) {
      throw new BadRequestException(
        `User đang có gói "${PLAN_CATALOG[clash.plan].label}"${
          isTrialSubscription(clash.transactionId) ? ' (dùng thử)' : ''
        } còn hạn — dùng "Tặng gói" nếu muốn gia hạn.`,
      );
    }

    const expiresAt = new Date(now.getTime() + days * 864e5);
    const sub = await this.prisma.subscription.create({
      data: {
        userId,
        plan,
        store: 'APPLE',
        productId: def.productId,
        transactionId: `${ADMIN_TRIAL_TX_PREFIX}${Date.now()}-${userId.slice(0, 8)}`,
        expiresAt,
      },
    });
    await this.notifications.notifyUser(userId, {
      title: 'Đã kích hoạt gói trải nghiệm',
      body: `Bạn được dùng thử "${def.label}" trong ${days} ngày, đến hết ${expiresAt.toLocaleDateString('vi-VN')}.`,
      type: 'SUBSCRIPTION_TRIAL',
    });
    return sub;
  }

  /** Huỷ gói (VD user được store hoàn tiền) — hết hiệu lực ngay. */
  async cancelSubscription(id: string) {
    const sub = await this.prisma.subscription.findUnique({ where: { id } });
    if (!sub) throw new NotFoundException();
    return this.prisma.subscription.update({ where: { id }, data: { status: 'CANCELLED', expiresAt: new Date() } });
  }

  // ---------- Bài viết Thông tin ----------
  listTips() {
    return this.prisma.tip.findMany({ orderBy: { createdAt: 'desc' } });
  }

  saveTip(id: string | null, dto: TipInput) {
    const data = {
      title: dto.title.trim(),
      body: dto.body.trim(),
      category: dto.category || null,
      emoji: dto.emoji || null,
      readMinutes: dto.readMinutes ?? null,
      phaseCode: dto.phaseCode || null,
      linkUrl: dto.linkUrl || null,
    };
    return id ? this.prisma.tip.update({ where: { id }, data }) : this.prisma.tip.create({ data });
  }

  deleteTip(id: string) {
    return this.prisma.tip.delete({ where: { id } });
  }

  // ---------- Sản phẩm Shop vật dụng ----------
  listProducts() {
    return this.prisma.product.findMany({
      include: { offers: { include: { supplier: true } } },
      orderBy: { createdAt: 'desc' },
    });
  }

  /** Mỗi sản phẩm 1 link Shopee (mockup 25) — tạo/cập nhật offer của nhà cung cấp Shopee. */
  async saveProduct(id: string | null, dto: ProductInput) {
    const data = {
      name: dto.name.trim(),
      category: dto.category.trim(),
      description: dto.description || null,
      emoji: dto.emoji || null,
      originalPrice: dto.originalPrice ?? null,
    };
    const product = id
      ? await this.prisma.product.update({ where: { id }, data })
      : await this.prisma.product.create({ data });
    const shopee =
      (await this.prisma.supplier.findFirst({ where: { name: 'Shopee' } })) ??
      (await this.prisma.supplier.create({ data: { name: 'Shopee', isMarketplace: true } }));
    await this.prisma.productOffer.upsert({
      where: { productId_supplierId: { productId: product.id, supplierId: shopee.id } },
      create: { productId: product.id, supplierId: shopee.id, price: dto.price, affiliateUrl: dto.affiliateUrl || null },
      update: { price: dto.price, affiliateUrl: dto.affiliateUrl || null },
    });
    return product;
  }

  /** Sản phẩm đã có đề xuất vật tư tham chiếu thì DB chặn xoá — báo rõ. */
  async deleteProduct(id: string) {
    try {
      return await this.prisma.product.delete({ where: { id } });
    } catch {
      throw new BadRequestException('Sản phẩm đang được dùng trong đề xuất vật tư, không xoá được');
    }
  }

  listAds() {
    return this.prisma.ad.findMany({ orderBy: { startsAt: 'desc' } });
  }

  async saveAd(id: string | null, dto: AdInput) {
    const startsAt = new Date(dto.startsAt);
    const endsAt = new Date(dto.endsAt);
    if (endsAt <= startsAt) throw new BadRequestException('Ngày kết thúc phải sau ngày bắt đầu');
    const data = {
      title: dto.title.trim(),
      imageUrl: dto.imageUrl,
      linkUrl: dto.linkUrl || null,
      placement: dto.placement,
      startsAt,
      endsAt,
      active: dto.active ?? true,
    };
    return id ? this.prisma.ad.update({ where: { id }, data }) : this.prisma.ad.create({ data });
  }

  deleteAd(id: string) {
    return this.prisma.ad.delete({ where: { id } });
  }
}

export interface AdInput {
  title: string;
  imageUrl: string;
  linkUrl?: string;
  placement: AdPlacement;
  startsAt: string;
  endsAt: string;
  active?: boolean;
}

export interface TipInput {
  title: string;
  body: string;
  category?: string;
  emoji?: string;
  readMinutes?: number;
  phaseCode?: string;
  linkUrl?: string;
}

export interface ProductInput {
  name: string;
  category: string;
  description?: string;
  emoji?: string;
  price: number;
  originalPrice?: number;
  affiliateUrl?: string;
}
