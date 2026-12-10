import { Module } from '@nestjs/common';
import { GoogleDriveModule } from '../google-drive/google-drive.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { PlanChangeModule } from '../plan-change/plan-change.module';
import { ProjectsModule } from '../projects/projects.module';
import { SchedulingModule } from '../scheduling/scheduling.module';
import { WorkflowModule } from '../workflow/workflow.module';
import { ReportCalendarService } from './report-calendar.service';
import { ReportController } from './report.controller';
import { ZaloLinkService } from './zalo-link.service';
import { ZaloReportService } from './zalo-report.service';
import { ZaloAdminController, ZaloController, ZaloWebhookController } from './zalo.controller';
import { ZaloService } from './zalo.service';

/**
 * Nhóm Zalo công trình (bot zalo-nhom-drive): nhận webhook, gắn nhóm bằng mã công trình (Z2),
 * xếp ảnh Zalo vào bước (Z4/Z5), lịch báo cáo + nhắc + chốt 21:00 (R1–R3).
 */
@Module({
  imports: [ProjectsModule, NotificationsModule, GoogleDriveModule, SchedulingModule, WorkflowModule, PlanChangeModule],
  controllers: [ZaloWebhookController, ZaloController, ZaloAdminController, ReportController],
  providers: [ZaloService, ZaloLinkService, ZaloReportService, ReportCalendarService],
  exports: [ZaloService, ReportCalendarService],
})
export class ZaloModule {}
