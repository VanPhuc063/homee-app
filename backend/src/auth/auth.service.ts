import { BadRequestException, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { createHash, randomUUID, timingSafeEqual } from 'crypto';
import { AffiliateService } from '../affiliate/affiliate.service';
import { PrismaService } from '../prisma/prisma.service';
import { normalizePhone, phoneVariants } from '../common/phone';
import { AccountMergeService } from './account-merge.service';
import { sendOtp } from './otp-sender';

const OTP_TTL_MS = 5 * 60 * 1000;
const PASSWORD_SALT_ROUNDS = 10;
const REFRESH_TTL_MS = 30 * 24 * 60 * 60 * 1000;
/** Giữ tối đa N phiên gần nhất / user — thiết bị cũ quá số này bị đăng xuất, tránh bảng phình. */
const MAX_SESSIONS_PER_USER = 10;

/** SHA-256 hex của TOÀN BỘ token. Không dùng bcrypt: bcrypt chỉ đọc 72 byte đầu, mà 72 byte đầu
 *  của refresh JWT (header + `{"sub":"<userId>"`) giống hệt nhau giữa mọi token của cùng user. */
const sha256 = (token: string) => createHash('sha256').update(token).digest('hex');
const sameHash = (a: string, b: string) =>
  a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

type RefreshPayload = { sub: string; sid?: string; iat?: number; exp?: number };

@Injectable()
export class AuthService {
  constructor(
    private prisma: PrismaService,
    private jwt: JwtService,
    private affiliate: AffiliateService,
    private merger: AccountMergeService,
  ) {}

  async requestOtp(rawPhone: string, name?: string, referralCode?: string) {
    // Dùng đúng SĐT đã lưu nếu có (dữ liệu cũ có thể là +84...), không thì dạng chuẩn 0xxxxxxxxx —
    // tránh tạo user trùng khi cùng 1 số được gõ theo 2 kiểu.
    const found = await this.prisma.user.findFirst({ where: { phone: { in: phoneVariants(rawPhone) } }, select: { phone: true } });
    const phone = found?.phone ?? normalizePhone(rawPhone);
    const devMode = process.env.OTP_DEV_MODE === 'true';
    const code = devMode ? '000000' : Math.floor(100000 + Math.random() * 900000).toString();

    // User mới cần referralCode ngay lúc tạo (cột NOT NULL + unique) — sinh trước upsert vì
    // Prisma không tự generate được giá trị động trong create data của upsert.
    const referralCodeForNewUser = await this.affiliate.generateReferralCode();
    const user = await this.prisma.user.upsert({
      where: { phone },
      update: { otpCode: code, otpExpiresAt: new Date(Date.now() + OTP_TTL_MS) },
      create: {
        phone,
        name: name ?? phone,
        otpCode: code,
        otpExpiresAt: new Date(Date.now() + OTP_TTL_MS),
        referralCode: referralCodeForNewUser,
      },
    });
    // maybeAttachReferral tự bỏ qua nếu user đã có referredById từ trước — gọi lại nhiều lần an
    // toàn, không cần phân biệt đây là user mới tạo hay user cũ gọi lại OTP.
    await this.affiliate.maybeAttachReferral(user.id, referralCode);

    if (devMode) {
      // eslint-disable-next-line no-console
      console.log(`[DEV] OTP for ${phone}: ${code}`);
      return { sent: true, channel: null };
    }
    const channel = await sendOtp(phone, code);
    if (!channel) throw new BadRequestException('Không gửi được mã OTP, thử lại sau hoặc đăng nhập bằng email');
    return { sent: true, channel };
  }

  async verifyOtp(phone: string, code: string) {
    const user = await this.prisma.user.findFirst({ where: { phone: { in: phoneVariants(phone) } } });
    if (
      !user ||
      !user.otpCode ||
      user.otpCode !== code ||
      !user.otpExpiresAt ||
      user.otpExpiresAt < new Date()
    ) {
      throw new UnauthorizedException('OTP không đúng hoặc đã hết hạn');
    }
    await this.prisma.user.update({ where: { id: user.id }, data: { otpCode: null, otpExpiresAt: null } });
    const tokens = await this.startSession(user.id, user.phone);
    return { user: { id: user.id, phone: user.phone, name: user.name }, ...tokens };
  }

  /**
   * Đăng ký bằng Email + Mật khẩu (luồng chính theo mockup) — cùng tồn tại song song với SĐT+OTP
   * (`requestOtp`/`verifyOtp` ở trên, giữ nguyên không đổi) làm lối vào thay thế. Không gửi email
   * xác nhận — codebase hiện chưa có hạ tầng gửi mail (cùng tình trạng với SMS OTP, xem TODO ở
   * `requestOtp`), nên đăng ký xong đăng nhập được ngay, giống hành vi OTP devMode.
   */
  async register(dto: { name: string; email: string; phone: string; password: string; referralCode?: string; role?: 'OWNER' | 'MAIN_CONTRACTOR' }) {
    const email = dto.email.trim().toLowerCase();
    const phone = normalizePhone(dto.phone);
    let [byEmail, byPhone] = await Promise.all([
      this.prisma.user.findUnique({ where: { email } }),
      this.prisma.user.findFirst({ where: { phone: { in: phoneVariants(phone) } } }),
    ]);
    if (byEmail?.passwordHash) throw new BadRequestException('Email này đã được đăng ký, hãy đăng nhập');
    if (byPhone?.passwordHash) throw new BadRequestException('Số điện thoại này đã được đăng ký, hãy đăng nhập');
    if (byEmail && byPhone && byEmail.id !== byPhone.id) {
      // Email và SĐT nằm ở 2 tài khoản khác nhau — thường do được mời vào dự án bằng email ở 1 nơi,
      // bằng SĐT ở nơi khác. Tự gộp CHỈ khi cả 2 đều là tài khoản tạo sẵn chưa từng đăng nhập (không
      // mật khẩu, chưa có phiên): gộp không trao thêm quyền gì ngoài việc "nhận" tài khoản mời vốn đã
      // cho phép. Tài khoản đã đăng nhập (OTP) thì phải để admin xác minh rồi gộp tay.
      const neverLoggedIn = (u: { passwordHash: string | null; refreshTokenHash: string | null }) =>
        !u.passwordHash && !u.refreshTokenHash;
      if (!neverLoggedIn(byEmail) || !neverLoggedIn(byPhone)) {
        throw new BadRequestException(
          'Email và số điện thoại đang thuộc 2 tài khoản khác nhau — liên hệ quản trị viên để gộp tài khoản',
        );
      }
      await this.merger.merge(byPhone.id, byEmail.id);
      byPhone = await this.prisma.user.findUnique({ where: { id: byPhone.id } });
      byEmail = byPhone;
    }
    if (byPhone?.email && byPhone.email !== email) {
      throw new BadRequestException('Số điện thoại này đã gắn với email khác');
    }
    // Chống chiếm tài khoản: chỉ "nhận lại" tài khoản CHƯA TỪNG đăng nhập (được mời vào dự án
    // nhưng chưa vào app → refreshTokenHash null). Tài khoản đã dùng OTP thì chủ thật là người giữ
    // SĐT — biết số điện thoại thôi không đủ để đặt mật khẩu cho họ.
    if (byPhone && !byPhone.passwordHash && byPhone.refreshTokenHash) {
      throw new BadRequestException('Số điện thoại này đã có tài khoản — hãy đăng nhập bằng mã OTP');
    }

    const passwordHash = await bcrypt.hash(dto.password, PASSWORD_SALT_ROUNDS);
    // Tài khoản có sẵn nhưng chưa có mật khẩu = được mời vào dự án bằng email/SĐT, hoặc từng đăng
    // nhập bằng OTP — "nhận" lại tài khoản đó để giữ nguyên dự án/vai trò, không tạo user trùng.
    const existing = byEmail ?? byPhone;
    const user = existing
      ? await this.prisma.user.update({
          where: { id: existing.id },
          data: { name: dto.name.trim(), email, phone: existing.phone ?? phone, passwordHash, signupRole: dto.role ?? existing.signupRole },
        })
      : await this.prisma.user.create({
          data: {
            name: dto.name.trim(),
            email,
            phone,
            passwordHash,
            signupRole: dto.role ?? null,
            referralCode: await this.affiliate.generateReferralCode(),
          },
        });
    await this.affiliate.maybeAttachReferral(user.id, dto.referralCode);

    const tokens = await this.startSession(user.id, user.phone);
    return { user: { id: user.id, name: user.name, email: user.email, phone: user.phone }, ...tokens };
  }

  /** Đăng nhập bằng email HOẶC số điện thoại + mật khẩu (có "@" → email, ngược lại → SĐT). */
  async login(identifier: string, password: string) {
    const id = identifier.trim();
    const user = id.includes('@')
      ? await this.prisma.user.findUnique({ where: { email: id.toLowerCase() } })
      : await this.prisma.user.findFirst({ where: { phone: { in: phoneVariants(id) } } });
    if (!user?.passwordHash || !(await bcrypt.compare(password, user.passwordHash))) {
      throw new UnauthorizedException(
        user && !user.passwordHash
          ? 'Tài khoản này chưa đặt mật khẩu — đăng nhập bằng mã OTP, hoặc đăng ký để đặt mật khẩu'
          : 'Email/SĐT hoặc mật khẩu không đúng',
      );
    }
    const tokens = await this.startSession(user.id, user.phone);
    return { user: { id: user.id, name: user.name, email: user.email, phone: user.phone }, ...tokens };
  }

  /**
   * Đổi refresh token lấy cặp token mới (xoay vòng). Token đã dùng rồi → 401, kể cả khi chữ ký JWT
   * còn hạn. Mỗi phiên (`sid`) xoay độc lập nên điện thoại và trang admin cùng 1 tài khoản không
   * đăng xuất lẫn nhau.
   */
  async refresh(refreshToken: string) {
    const payload = await this.verifyRefreshToken(refreshToken);
    if (!payload.sid) return this.upgradeLegacySession(payload, refreshToken);

    const session = await this.prisma.authSession.findUnique({ where: { id: payload.sid } });
    if (!session || session.userId !== payload.sub || session.expiresAt < new Date()) {
      throw new UnauthorizedException();
    }
    const oldHash = sha256(refreshToken);
    if (!sameHash(oldHash, session.tokenHash)) throw new UnauthorizedException();

    const user = await this.prisma.user.findUnique({ where: { id: payload.sub }, select: { id: true, phone: true } });
    if (!user) throw new UnauthorizedException();
    const tokens = await this.issueTokens(user.id, user.phone, session.id);
    const newHash = sha256(tokens.refreshToken);
    // Điều kiện tokenHash = oldHash: 2 request refresh cùng lúc với cùng 1 token thì chỉ 1 cái thắng.
    const { count } = await this.prisma.authSession.updateMany({
      where: { id: session.id, tokenHash: oldHash },
      data: { tokenHash: newHash, expiresAt: new Date(Date.now() + REFRESH_TTL_MS), lastUsedAt: new Date() },
    });
    if (!count) throw new UnauthorizedException();
    await this.prisma.user.update({ where: { id: user.id }, data: { refreshTokenHash: newHash } });
    return tokens;
  }

  /**
   * Refresh token phát trước khi có AuthSession (không có `sid`, hash bcrypt vô dụng ở
   * User.refreshTokenHash). Cho đổi MỖI token cũ đúng 1 lần sang 1 phiên mới để người đang đăng
   * nhập không bị đá ra hàng loạt — `legacyTokenHash` unique chặn dùng lại. Token cũ tự hết hạn sau
   * tối đa 30 ngày nên nhánh này tự hết tác dụng.
   */
  private async upgradeLegacySession(payload: RefreshPayload, refreshToken: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      select: { id: true, phone: true, refreshTokenHash: true },
    });
    // refreshTokenHash null = admin đã chủ động đăng xuất (gộp tài khoản) → không cho đổi.
    if (!user?.refreshTokenHash) throw new UnauthorizedException();
    const legacyTokenHash = sha256(refreshToken);
    const sessionId = randomUUID();
    const tokens = await this.issueTokens(user.id, user.phone, sessionId);
    const tokenHash = sha256(tokens.refreshToken);
    try {
      await this.prisma.authSession.create({
        data: { id: sessionId, userId: user.id, tokenHash, legacyTokenHash, expiresAt: new Date(Date.now() + REFRESH_TTL_MS) },
      });
    } catch (e) {
      if ((e as { code?: string }).code === 'P2002') throw new UnauthorizedException();
      throw e;
    }
    await this.prisma.user.update({ where: { id: user.id }, data: { refreshTokenHash: tokenHash } });
    await this.pruneSessions(user.id);
    return tokens;
  }

  /** Đăng nhập thành công (mật khẩu / OTP / đăng ký) → tạo 1 phiên mới, không đụng phiên khác. */
  private async startSession(userId: string, phone: string | null) {
    const sessionId = randomUUID();
    const tokens = await this.issueTokens(userId, phone, sessionId);
    const tokenHash = sha256(tokens.refreshToken);
    await this.prisma.authSession.create({
      data: { id: sessionId, userId, tokenHash, expiresAt: new Date(Date.now() + REFRESH_TTL_MS) },
    });
    // Vẫn ghi User.refreshTokenHash: AccountMergeService/register dùng nó làm tín hiệu "đã từng đăng nhập".
    await this.prisma.user.update({ where: { id: userId }, data: { refreshTokenHash: tokenHash } });
    await this.pruneSessions(userId);
    return tokens;
  }

  /** Xoá phiên hết hạn và phiên cũ vượt MAX_SESSIONS_PER_USER. */
  private async pruneSessions(userId: string) {
    await this.prisma.authSession.deleteMany({ where: { userId, expiresAt: { lt: new Date() } } });
    const stale = await this.prisma.authSession.findMany({
      where: { userId },
      orderBy: { lastUsedAt: 'desc' },
      skip: MAX_SESSIONS_PER_USER,
      select: { id: true },
    });
    if (stale.length) await this.prisma.authSession.deleteMany({ where: { id: { in: stale.map((x) => x.id) } } });
  }

  private async issueTokens(sub: string, phone: string | null, sid: string) {
    const accessToken = await this.jwt.signAsync({ sub, phone: phone ?? undefined });
    const refreshToken = await this.jwt.signAsync(
      // jti ngẫu nhiên: 2 token phát trong cùng 1 giây (cùng iat) vẫn khác nhau.
      { sub, sid, typ: 'refresh', jti: randomUUID() },
      { secret: process.env.JWT_REFRESH_SECRET, expiresIn: '30d' },
    );
    return { accessToken, refreshToken };
  }

  private async verifyRefreshToken(token: string): Promise<RefreshPayload> {
    try {
      const payload = await this.jwt.verifyAsync<RefreshPayload & { typ?: string }>(token, {
        secret: process.env.JWT_REFRESH_SECRET,
      });
      if (payload.typ !== 'refresh' || !payload.sub) throw new Error('not a refresh token');
      return payload;
    } catch {
      throw new UnauthorizedException();
    }
  }
}
