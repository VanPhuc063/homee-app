import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Put, Query, UseGuards } from '@nestjs/common';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { AuthGuard, AuthUser, CurrentUser } from '../auth/auth.guard';
import { ReportCalendarService } from './report-calendar.service';
import { ZaloLinkService } from './zalo-link.service';
import { ZaloReportService } from './zalo-report.service';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

class ChannelDto {
  @IsIn(['APP', 'ZALO']) channel: 'APP' | 'ZALO';
}
class ConfirmDto {
  @IsBoolean() accept: boolean;
}
class SenderDto {
  @IsOptional() @IsString() userId?: string | null;
}
class PlanDto {
  @Matches(DATE) date: string;
  @IsArray() @ArrayMaxSize(20) @IsString({ each: true }) stepIds: string[];
}
class ItemDto {
  @IsOptional() @IsIn(['STEP', 'NEW_SUBSTEP', 'IGNORED']) kind?: string;
  @IsOptional() @IsString() stepId?: string | null;
  @IsOptional() @IsBoolean() markDone?: boolean;
  @IsOptional() @IsString() @MaxLength(120) newStepName?: string | null;
}
class ApplyDto {
  @Matches(DATE) date: string;
}
class OffDto {
  @IsString() @MaxLength(300) reason: string;
}
class DecideDto {
  @IsBoolean() approve: boolean;
}

/** Z2 cách báo cáo + mã công trình, Z4 cập nhật từ Zalo, R1–R3 lịch báo cáo. */
@UseGuards(AuthGuard)
@Controller()
export class ReportController {
  constructor(
    private link: ZaloLinkService,
    private zaloReport: ZaloReportService,
    private calendar: ReportCalendarService,
  ) {}

  @Get('projects/:id/report-channel')
  channel(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.link.getChannel(id, u.sub);
  }

  @Put('projects/:id/report-channel')
  setChannel(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @Body() dto: ChannelDto) {
    return this.link.setChannel(id, u.sub, dto.channel);
  }

  @Post('projects/:id/report-channel/confirm')
  confirm(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @Body() dto: ConfirmDto) {
    return this.link.confirmPending(id, u.sub, dto.accept);
  }

  @Post('projects/:id/report-channel/unlink')
  unlink(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.link.unlinkGroup(id, u.sub);
  }

  @Post('projects/:id/report-channel/drive-sync')
  driveSync(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.link.resyncDriveToken(id, u.sub);
  }

  @Put('projects/:id/zalo-senders/:uid')
  mapSender(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('uid') uid: string,
    @CurrentUser() u: AuthUser,
    @Body() dto: SenderDto,
  ) {
    return this.link.mapSender(id, u.sub, uid, dto.userId || null);
  }

  @Get('projects/:id/zalo-day')
  day(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @Query('date') date?: string) {
    return this.zaloReport.getDay(id, u.sub, date);
  }

  @Put('projects/:id/zalo-day/plan')
  savePlan(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @Body() dto: PlanDto) {
    return this.zaloReport.savePlan(id, u.sub, dto.date, dto.stepIds);
  }

  @Post('projects/:id/zalo-day/apply')
  apply(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @Body() dto: ApplyDto) {
    return this.zaloReport.apply(id, u.sub, dto.date);
  }

  @Patch('zalo-items/:itemId')
  editItem(@Param('itemId') itemId: string, @CurrentUser() u: AuthUser, @Body() dto: ItemDto) {
    return this.zaloReport.editItem(itemId, u.sub, dto);
  }

  @Get('projects/:id/report-calendar')
  month(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @Query('month') month?: string) {
    return this.calendar.month(id, u.sub, month);
  }

  @Post('projects/:id/report-days/:date/off')
  off(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('date') date: string,
    @CurrentUser() u: AuthUser,
    @Body() dto: OffDto,
  ) {
    return this.calendar.requestOff(id, u.sub, date, dto.reason);
  }

  @Post('projects/:id/report-days/:date/off/decide')
  decide(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('date') date: string,
    @CurrentUser() u: AuthUser,
    @Body() dto: DecideDto,
  ) {
    return this.calendar.decideOff(id, u.sub, date, dto.approve);
  }
}
