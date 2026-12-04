import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { StorageModule } from '../storage/storage.module';
import { AdminController, AdminGuard } from './admin.controller';
import { AdminPageController } from './admin-page.controller';
import { AdminTemplatesController } from './admin-templates.controller';
import { AdminService } from './admin.service';

@Module({
  imports: [AuthModule, NotificationsModule, StorageModule],
  controllers: [AdminController, AdminTemplatesController, AdminPageController],
  providers: [AdminService, AdminGuard],
})
export class AdminModule {}
