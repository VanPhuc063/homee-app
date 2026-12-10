import { Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { AuthGuard, AuthUser, CurrentUser } from '../auth/auth.guard';
import { ProjectDriveService } from './project-drive.service';

@UseGuards(AuthGuard)
@Controller('projects/:id/drive')
export class ProjectDriveController {
  constructor(private drive: ProjectDriveService) {}

  @Get()
  overview(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.drive.overview(id, user.sub);
  }

  @Post('check')
  check(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.drive.check(id, user.sub);
  }
}
