import { Module } from '@nestjs/common';
import { ActivityModule } from '../activity/activity.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { PaymentsModule } from '../payments/payments.module';
import { ProjectsModule } from '../projects/projects.module';
import { GoogleDriveModule } from '../google-drive/google-drive.module';
import { PhotoReportController } from './photo-report.controller';
import { PhotoReportService } from './photo-report.service';
import { WorkflowController } from './workflow.controller';
import { WorkflowService } from './workflow.service';

@Module({
  imports: [ProjectsModule, PaymentsModule, ActivityModule, NotificationsModule, GoogleDriveModule],
  controllers: [WorkflowController, PhotoReportController],
  providers: [WorkflowService, PhotoReportService],
  exports: [WorkflowService],
})
export class WorkflowModule {}
