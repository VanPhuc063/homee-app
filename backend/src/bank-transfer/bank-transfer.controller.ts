import { Body, Controller, Get, Param, Post, Put, Query, UseGuards } from '@nestjs/common';
import { PaymentOrderStatus, SubscriptionPlan } from '@prisma/client';
import { IsArray, IsBoolean, IsEnum, IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { AdminGuard } from '../admin/admin.controller';
import { AuthGuard, AuthUser, CurrentUser } from '../auth/auth.guard';
import { BankTransferService } from './bank-transfer.service';

class CreateOrderDto {
  @IsEnum(SubscriptionPlan) plan: SubscriptionPlan;
  @IsOptional() @IsIn(['web', 'android', 'ios']) platform?: string;
  @IsOptional() @IsString() @MaxLength(30) promoCode?: string;
}

class SettingsDto {
  @IsOptional() @IsBoolean() enabled?: boolean;
  @IsOptional() @IsString() bankBin?: string;
  @IsOptional() @IsString() @MaxLength(25) accountNumber?: string;
  @IsOptional() @IsString() @MaxLength(60) accountName?: string;
  @IsOptional() @IsString() @MaxLength(10) contentPrefix?: string;
  @IsOptional() @IsString() @MaxLength(300) note?: string;
  @IsOptional() @IsArray() @IsString({ each: true }) platforms?: string[];
}

/** Khách: tạo đơn chuyển khoản, xem QR, báo đã chuyển. */
@UseGuards(AuthGuard)
@Controller('me/bank-transfer')
export class BankTransferController {
  constructor(private svc: BankTransferService) {}

  @Get('config')
  config(@Query('platform') platform?: string) {
    return this.svc.publicConfig(platform);
  }

  @Post('orders')
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateOrderDto) {
    return this.svc.createOrder(user.sub, dto.plan, dto.platform, dto.promoCode);
  }

  @Get('orders/:id')
  get(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.svc.getMyOrder(user.sub, id);
  }

  @Post('orders/:id/claim')
  claim(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.svc.claim(user.sub, id);
  }
}

/** Admin: cấu hình tài khoản nhận tiền, duyệt đơn → lên gói. */
@UseGuards(AuthGuard, AdminGuard)
@Controller('admin/bank-transfer')
export class AdminBankTransferController {
  constructor(private svc: BankTransferService) {}

  @Get('banks')
  banks() {
    return this.svc.banks();
  }

  @Get('settings')
  settings() {
    return this.svc.getSettings();
  }

  @Put('settings')
  update(@Body() dto: SettingsDto) {
    return this.svc.updateSettings(dto);
  }

  @Get('orders')
  orders(@Query('status') status?: string) {
    const st = (Object.values(PaymentOrderStatus) as string[]).includes(status ?? '') ? (status as PaymentOrderStatus) : undefined;
    return this.svc.adminList(st);
  }

  @Get('orders/pending-count')
  pending() {
    return this.svc.pendingCount().then((count) => ({ count }));
  }

  @Post('orders/:id/confirm')
  confirm(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.svc.confirm(id, 'MANUAL', `admin:${user.sub}`);
  }

  @Post('orders/:id/cancel')
  cancel(@Param('id') id: string) {
    return this.svc.cancel(id);
  }
}
