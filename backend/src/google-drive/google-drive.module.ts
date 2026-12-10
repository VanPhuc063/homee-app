import { Module } from '@nestjs/common';
import { DriveStorageService } from './drive-storage.service';
import { GoogleDriveCallbackController, GoogleDriveController } from './google-drive.controller';
import { GoogleDriveService } from './google-drive.service';
import { ProjectDriveController } from './project-drive.controller';
import { ProjectDriveService } from './project-drive.service';

@Module({
  controllers: [GoogleDriveController, GoogleDriveCallbackController, ProjectDriveController],
  providers: [GoogleDriveService, DriveStorageService, ProjectDriveService],
  exports: [GoogleDriveService, DriveStorageService],
})
export class GoogleDriveModule {}
