import { Body, Controller, Get, Param, Post, Query, Res, UnauthorizedException, UseGuards } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { IsOptional, IsString } from 'class-validator';
import type { Response } from 'express';
import { AuthGuard, AuthUser, CurrentUser } from '../auth/auth.guard';
import { ProgressReportService } from './progress-report.service';

class ExportWeekDto {
  @IsOptional()
  @IsString()
  week?: string;
}

@UseGuards(AuthGuard)
@Controller()
export class ProgressReportController {
  constructor(private reports: ProgressReportService) {}

  /** G1 — Gantt kế hoạch vs thực tế trong [from, to] (mặc định tuần này). */
  @Get('projects/:id/gantt')
  gantt(@Param('id') id: string, @CurrentUser() user: AuthUser, @Query('from') from?: string, @Query('to') to?: string) {
    return this.reports.gantt(id, user.sub, from, to);
  }

  /** T7 — danh sách báo cáo tuần. */
  @Get('projects/:id/weekly-reports')
  weeks(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.reports.listWeeks(id, user.sub);
  }

  /** T7 — "Xuất ngay bản tuần này": tạo PDF, lưu Drive chủ nhà. */
  @Post('projects/:id/weekly-reports/export')
  export(@Param('id') id: string, @CurrentUser() user: AuthUser, @Body() dto: ExportWeekDto) {
    return this.reports.exportWeek(id, user.sub, dto.week);
  }
}

/**
 * Route CÔNG KHAI (không qua AuthGuard) để app mở PDF thẳng bằng trình duyệt — xác thực bằng
 * access token qua query `token`, giống DailyLogExportController.
 */
@Controller('report-pdf')
export class ReportPdfController {
  constructor(
    private reports: ProgressReportService,
    private jwt: JwtService,
  ) {}

  private async user(token?: string) {
    if (!token) throw new UnauthorizedException();
    try {
      return await this.jwt.verifyAsync<AuthUser>(token, { secret: process.env.JWT_SECRET });
    } catch {
      throw new UnauthorizedException();
    }
  }

  private send(res: Response, pdf: Buffer, name: string) {
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${name}"`);
    res.send(pdf);
  }

  @Get('weekly/:projectId')
  async weekly(@Param('projectId') id: string, @Query('token') token: string, @Query('week') week: string, @Res() res: Response) {
    const u = await this.user(token);
    this.send(res, await this.reports.weeklyPdf(id, u.sub, week), `bao-cao-tuan-${week ?? ''}.pdf`);
  }

  @Get('monthly/:projectId')
  async monthly(@Param('projectId') id: string, @Query('token') token: string, @Query('month') month: string, @Res() res: Response) {
    const u = await this.user(token);
    this.send(res, await this.reports.monthlyPdf(id, u.sub, month), `tong-ket-thang-${month ?? ''}.pdf`);
  }

  @Get('workforce/:projectId')
  async workforce(@Param('projectId') id: string, @Query('token') token: string, @Query('date') date: string, @Res() res: Response) {
    const u = await this.user(token);
    this.send(res, await this.reports.workforcePdf(id, u.sub, date), `nhan-cong-${date ?? ''}.pdf`);
  }
}
