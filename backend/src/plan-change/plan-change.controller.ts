import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { PlanChangeType } from '@prisma/client';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsIn, IsObject, IsOptional, IsString, ValidateNested } from 'class-validator';
import { AuthGuard, AuthUser, CurrentUser } from '../auth/auth.guard';
import { PlanChangeService } from './plan-change.service';

class CreatePlanChangeRequestDto {
  @IsIn(Object.values(PlanChangeType)) type: PlanChangeType;
  @IsObject() payload: Record<string, any>;
  @IsOptional() @IsString() note?: string;
}

class BatchPlanChangeDto {
  @IsArray() @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => CreatePlanChangeRequestDto)
  items: CreatePlanChangeRequestDto[];
  @IsOptional() @IsString() note?: string;
}

class DecidePlanChangeDto {
  @IsIn(['APPROVED', 'REJECTED']) decision: 'APPROVED' | 'REJECTED';
  @IsOptional() @IsString() note?: string;
}

@UseGuards(AuthGuard)
@Controller()
export class PlanChangeController {
  constructor(private planChange: PlanChangeService) {}

  @Post('projects/:id/plan-changes')
  request(
    @Param('id') id: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: CreatePlanChangeRequestDto,
  ) {
    return this.planChange.request(id, user.sub, dto);
  }

  /** Z1 — gửi gộp nhiều thay đổi 1 lần ("Gửi chủ nhà duyệt"). */
  @Post('projects/:id/plan-changes/batch')
  requestBatch(@Param('id') id: string, @CurrentUser() user: AuthUser, @Body() dto: BatchPlanChangeDto) {
    return this.planChange.requestBatch(id, user.sub, dto);
  }

  /** Z1 — người gửi rút lại đề xuất chưa duyệt. */
  @Post('plan-changes/:id/withdraw')
  withdraw(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.planChange.withdraw(id, user.sub);
  }

  @Get('projects/:id/plan-changes')
  list(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.planChange.list(id, user.sub);
  }

  @Post('plan-changes/:id/decide')
  decide(
    @Param('id') id: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: DecidePlanChangeDto,
  ) {
    return this.planChange.decide(id, user.sub, dto);
  }
}
