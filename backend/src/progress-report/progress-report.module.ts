import { Module } from '@nestjs/common';
import { GoogleDriveModule } from '../google-drive/google-drive.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { SchedulingModule } from '../scheduling/scheduling.module';
import { TeamModule } from '../team/team.module';
import { ZaloModule } from '../zalo/zalo.module';
import { ProgressReportController, ReportPdfController } from './progress-report.controller';
import { ProgressReportService } from './progress-report.service';

/** Nhóm D — Gantt (G1), báo cáo tuần PDF (G2/T7), PDF tổng kết tháng và tổng hợp nhân công. */
@Module({
  imports: [SchedulingModule, TeamModule, ZaloModule, GoogleDriveModule, NotificationsModule],
  controllers: [ProgressReportController, ReportPdfController],
  providers: [ProgressReportService],
})
export class ProgressReportModule {}
