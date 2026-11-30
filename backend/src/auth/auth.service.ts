import { BadRequestException, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { AffiliateService } from '../affiliate/affiliate.service';
import { PrismaService } from '../prisma/prisma.service';
import { normalizePhone, phoneVariants } from '../common/phone';
import { AccountMergeService } from './account-merge.service';
import { sendOtp } from './otp-sender';

const OTP_TTL_MS = 5 * 60 * 1000;
const PASSWORD_SALT_ROUNDS = 10;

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
    const tokens = await this.issueTokens(user.id, user.phone);
    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        otpCode: null,
        otpExpiresAt: null,
        refreshTokenHash: await bcrypt.hash(tokens.refreshToken, 10),
      },
    });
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

    const tokens = await this.issueTokens(user.id, user.phone);
    await this.prisma.user.update({
      where: { id: user.id },
      data: { refreshTokenHash: await bcrypt.hash(tokens.refreshToken, PASSWORD_SALT_ROUNDS) },
    });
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
    const tokens = await this.issueTokens(user.id, user.phone);
    await this.prisma.user.update({
      where: { id: user.id },
      data: { refreshTokenHash: await bcrypt.hash(tokens.refreshToken, PASSWORD_SALT_ROUNDS) },
    });
    return { user: { id: user.id, name: user.name, email: user.email, phone: user.phone }, ...tokens };
  }

  async refresh(userId: string, refreshToken: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user?.refreshTokenHash || !(await bcrypt.compare(refreshToken, user.refreshTokenHash))) {
      throw new UnauthorizedException();
    }
    const tokens = await this.issueTokens(user.id, user.phone);
    await this.prisma.user.update({
      where: { id: user.id },
      data: { refreshTokenHash: await bcrypt.hash(tokens.refreshToken, 10) },
    });
    return tokens;
  }

  private async issueTokens(sub: string, phone: string | null) {
    const accessToken = await this.jwt.signAsync({ sub, phone: phone ?? undefined });
    const refreshToken = await this.jwt.signAsync(
      { sub, typ: 'refresh' },
      { secret: process.env.JWT_REFRESH_SECRET, expiresIn: '30d' },
    );
    return { accessToken, refreshToken };
  }

  async verifyRefreshToken(token: string): Promise<{ sub: string }> {
    try {
      return await this.jwt.verifyAsync(token, { secret: process.env.JWT_REFRESH_SECRET });
    } catch {
      throw new UnauthorizedException();
    }
  }
}
