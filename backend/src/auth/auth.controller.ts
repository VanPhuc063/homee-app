import { BadRequestException, Body, Controller, Post } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { IsEmail, IsIn, IsOptional, IsString, Length, Matches, MinLength } from 'class-validator';
import { AuthService } from './auth.service';

const PHONE_RE = /^(0|\+?84)\d{9,10}$/;

class RegisterDto {
  @IsString() @Length(1, 60) name: string;
  @IsEmail({}, { message: 'Email không hợp lệ' }) email: string;
  @Transform(({ value }) => (typeof value === 'string' ? value.replace(/[\s.\-()]/g, '') : value))
  @Matches(PHONE_RE, { message: 'Số điện thoại không hợp lệ' })
  phone: string;
  @IsString() @MinLength(6, { message: 'Mật khẩu tối thiểu 6 ký tự' }) password: string;
  @IsOptional() @IsString() referralCode?: string;
  /// "Bạn là" ở form đăng ký — Chủ nhà hoặc Nhà thầu (thầu chính). Tuỳ chọn cho app bản cũ.
  @IsOptional() @IsIn(['OWNER', 'MAIN_CONTRACTOR'], { message: 'Vai trò không hợp lệ' }) role?: 'OWNER' | 'MAIN_CONTRACTOR';
}

class LoginDto {
  /** Email hoặc số điện thoại. */
  @IsOptional() @IsString() identifier?: string;
  /** Tương thích bản app cũ chỉ gửi `email`. */
  @IsOptional() @IsString() email?: string;
  @IsString() password: string;
}

class RequestOtpDto {
  @Matches(/^(0|\+84)\d{9,10}$/, { message: 'Số điện thoại không hợp lệ' })
  phone: string;

  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  referralCode?: string;
}

class VerifyOtpDto {
  @IsString()
  phone: string;

  @Length(6, 6)
  code: string;
}

class RefreshDto {
  @IsString()
  refreshToken: string;
}

@Controller('auth')
export class AuthController {
  constructor(private auth: AuthService) {}

  // Luồng chính: Email + SĐT + Mật khẩu (đăng nhập bằng email HOẶC SĐT). SĐT+OTP bên dưới là lối vào phụ.
  @Post('register')
  register(@Body() dto: RegisterDto) {
    return this.auth.register(dto);
  }

  @Post('login')
  login(@Body() dto: LoginDto) {
    const identifier = (dto.identifier ?? dto.email ?? '').trim();
    if (!identifier) throw new BadRequestException('Nhập email hoặc số điện thoại');
    return this.auth.login(identifier, dto.password);
  }

  @Post('otp/request')
  requestOtp(@Body() dto: RequestOtpDto) {
    return this.auth.requestOtp(dto.phone, dto.name, dto.referralCode);
  }

  @Post('otp/verify')
  verifyOtp(@Body() dto: VerifyOtpDto) {
    return this.auth.verifyOtp(dto.phone, dto.code);
  }

  @Post('refresh')
  async refresh(@Body() dto: RefreshDto) {
    const payload = await this.auth.verifyRefreshToken(dto.refreshToken);
    return this.auth.refresh(payload.sub, dto.refreshToken);
  }
}
