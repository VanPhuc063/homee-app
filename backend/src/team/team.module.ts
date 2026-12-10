import { Module } from '@nestjs/common';
import { GoogleDriveModule } from '../google-drive/google-drive.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { TeamController } from './team.controller';
import { TeamService } from './team.service';
import { WorkforcePolicyService } from './workforce-policy.service';

@Module({
  imports: [GoogleDriveModule, NotificationsModule],
  controllers: [TeamController],
  providers: [TeamService, WorkforcePolicyService],
  exports: [WorkforcePolicyService],
})
export class TeamModule {}
