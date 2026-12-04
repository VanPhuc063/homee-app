import { Body, Controller, Delete, Get, Param, Patch, Post, Put, UseGuards } from '@nestjs/common';
import { PromoType, SubscriptionPlan } from '@prisma/client';
import { IsArray, IsBoolean, IsEnum, IsInt, IsOptional, IsString, MaxLength, ValidateIf } from 'class-validator';
import { AdminGuard } from '../admin/admin.controller';
import { AuthGuard, AuthUser, CurrentUser } from '../auth/auth.guard';
import { PricingService } from './pricing.service';
import { PromoService } from './promo.service';

class CheckDto {
  @IsString() @MaxLength(30) code: string;
  @IsOptional() @IsEnum(SubscriptionPlan) plan?: SubscriptionPlan;
}

class RedeemDto {
  @IsString() @MaxLength(30) code: string;
}

class PromoDto {
  @IsOptional() @IsString() @MaxLength(30) code?: string;
  @IsOptional() @IsEnum(PromoType) type?: PromoType;
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsInt() percentOff?: number | null;
  @IsOptional() @IsArray() @IsEnum(SubscriptionPlan, { each: true }) plans?: SubscriptionPlan[];
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsEnum(SubscriptionPlan) trialPlan?: SubscriptionPlan | null;
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsInt() trialDays?: number | null;
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsInt() maxUses?: number | null;
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsString() startsAt?: string | null;
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsString() expiresAt?: string | null;
  @IsOptional() @IsBoolean() active?: boolean;
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsString() @MaxLength(200) note?: string | null;
}

class PriceDto {
  /** null = về giá mặc định. */
  @ValidateIf((_, v) => v !== null) @IsInt() priceVnd: number | null;
}

/** Khách: kiểm tra mã, đổi mã dùng thử. */
@UseGuards(AuthGuard)
@Controller('me/promo')
export class PromoController {
  constructor(private promo: PromoService) {}

  @Post('check')
  check(@CurrentUser() user: AuthUser, @Body() dto: CheckDto) {
    return this.promo.check(user.sub, dto.code, dto.plan);
  }

  @Post('redeem')
  redeem(@CurrentUser() user: AuthUser, @Body() dto: RedeemDto) {
    return this.promo.redeemTrial(user.sub, dto.code);
  }
}

@UseGuards(AuthGuard, AdminGuard)
@Controller('admin/promos')
export class AdminPromoController {
  constructor(private promo: PromoService) {}

  @Get()
  list() {
    return this.promo.list();
  }

  @Post()
  create(@Body() dto: PromoDto) {
    return this.promo.create(dto);
  }

  @Patch(':id')
  update(@Param('id') id: string, @Body() dto: PromoDto) {
    return this.promo.update(id, dto);
  }

  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.promo.remove(id);
  }
}

@UseGuards(AuthGuard, AdminGuard)
@Controller('admin/plans')
export class AdminPlansController {
  constructor(private pricing: PricingService) {}

  @Get()
  list() {
    return this.pricing.catalog();
  }

  @Put(':plan')
  setPrice(@Param('plan') plan: SubscriptionPlan, @Body() dto: PriceDto) {
    return this.pricing.setPrice(plan, dto.priceVnd);
  }
}
