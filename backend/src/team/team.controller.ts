import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Put,
  Query,
  UploadedFile,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor, FilesInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { IsArray, IsBoolean, IsIn, IsInt, IsObject, IsOptional, IsString, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { AuthGuard, AuthUser, CurrentUser } from '../auth/auth.guard';
import { PhotoMeta, TeamService } from './team.service';
import { WorkforcePolicyService } from './workforce-policy.service';

const uploadOptions = { storage: memoryStorage(), limits: { fileSize: 100 * 1024 * 1024 } };

class AddWorkerDto {
  @IsString() name: string;
}

/** multipart: trades gửi dạng JSON string hoặc nhiều field trùng tên. */
class DeclareWorkerDto {
  @IsString() name: string;
  @IsString() idNumber: string;
  @IsIn(['LEADER', 'MAIN', 'HELPER']) workerRole: string;
  @IsOptional() trades?: string | string[];
  @IsOptional() consent?: string | boolean;
}

class PolicyDto {
  @Type(() => Number) @IsInt() minWorkers: number;
  @IsOptional() @IsObject() phaseMins?: Record<string, number | null>;
  @IsArray() @Type(() => Number) @IsInt({ each: true }) workDays: number[];
  @IsString() deadline: string;
  @IsBoolean() notifyShort: boolean;
  @IsBoolean() notifyLate: boolean;
  @IsBoolean() dailySummary: boolean;
  @IsOptional() @IsString() pin?: string;
  @IsOptional() @IsString() newPin?: string;
}

class PinDto {
  @IsString() pin: string;
}

class AttendanceEntryDto {
  @IsString() teamWorkerId: string;
  @IsBoolean() present: boolean;
  @IsOptional() @IsString() absenceReason?: string;
}

class SubmitAttendanceDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => AttendanceEntryDto)
  entries: AttendanceEntryDto[];
}

class SubmitReportDto {
  @IsString() workDone: string;
  @IsOptional() @IsString() planTomorrow?: string;
  @IsOptional() @IsString() issues?: string;
}

@UseGuards(AuthGuard)
@Controller()
export class TeamController {
  constructor(
    private team: TeamService,
    private policy: WorkforcePolicyService,
  ) {}

  @Post('projects/:id/workers')
  @UseInterceptors(FileInterceptor('idPhoto', uploadOptions))
  declareWorker(
    @Param('id') id: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: DeclareWorkerDto,
    @UploadedFile() idPhoto?: Express.Multer.File,
  ) {
    let trades: string[] = [];
    if (Array.isArray(dto.trades)) trades = dto.trades;
    else if (typeof dto.trades === 'string') {
      try {
        const v = JSON.parse(dto.trades);
        trades = Array.isArray(v) ? v : [String(v)];
      } catch {
        trades = [dto.trades];
      }
    }
    const consent = dto.consent === true || dto.consent === 'true' || dto.consent === '1';
    return this.team.declareWorker(id, user.sub, { ...dto, trades, consent }, idPhoto);
  }

  @Get('projects/:id/workforce-policy')
  getPolicy(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.policy.get(id, user.sub);
  }

  @Put('projects/:id/workforce-policy')
  savePolicy(@Param('id') id: string, @CurrentUser() user: AuthUser, @Body() dto: PolicyDto) {
    return this.policy.save(id, user.sub, dto);
  }

  @Post('projects/:id/workforce-policy/verify-pin')
  verifyPin(@Param('id') id: string, @CurrentUser() user: AuthUser, @Body() dto: PinDto) {
    return this.policy.verifyPin(id, user.sub, dto.pin);
  }

  @Get('projects/:id/workforce/days')
  laborDays(@Param('id') id: string, @CurrentUser() user: AuthUser, @Query('from') from?: string, @Query('to') to?: string) {
    return this.policy.daysFor(id, user.sub, from, to);
  }

  @Get('projects/:id/workforce/summary')
  laborSummary(@Param('id') id: string, @CurrentUser() user: AuthUser, @Query('date') date?: string) {
    return this.policy.summary(id, user.sub, date);
  }

  @Get('projects/:id/teams')
  overview(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.team.overview(id, user.sub);
  }

  @Get('projects/:id/teams/me')
  myTeam(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.team.myTeam(id, user.sub);
  }

  @Post('projects/:id/teams/workers')
  addWorker(
    @Param('id') id: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: AddWorkerDto,
  ) {
    return this.team.addWorker(id, user.sub, dto.name);
  }

  @Delete('team-workers/:workerId')
  removeWorker(@Param('workerId') workerId: string, @CurrentUser() user: AuthUser) {
    return this.team.removeWorker(workerId, user.sub);
  }

  @Post('projects/:id/teams/attendance')
  submitAttendance(
    @Param('id') id: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: SubmitAttendanceDto,
  ) {
    return this.team.submitAttendance(id, user.sub, dto.entries);
  }

  @Post('projects/:id/teams/reports')
  @UseInterceptors(FilesInterceptor('files', 8, uploadOptions))
  submitReport(
    @Param('id') id: string,
    @CurrentUser() user: AuthUser,
    @UploadedFiles() files: Express.Multer.File[],
    @Body() dto: SubmitReportDto,
  ) {
    return this.team.submitReport(id, user.sub, dto, files);
  }

  @Get('projects/:id/workforce')
  workforce(@Param('id') id: string, @CurrentUser() user: AuthUser, @Query('date') date?: string) {
    return this.team.workforce(id, user.sub, date);
  }

  @Post('projects/:id/workforce/report')
  @UseInterceptors(FilesInterceptor('files', 8, uploadOptions))
  sendWorkforceReport(
    @Param('id') id: string,
    @CurrentUser() user: AuthUser,
    @UploadedFiles() files: Express.Multer.File[],
    @Body('meta') metaRaw?: string,
  ) {
    let meta: PhotoMeta[] = [];
    try {
      const v = metaRaw ? JSON.parse(metaRaw) : [];
      if (Array.isArray(v)) meta = v;
    } catch {
      /* ảnh vẫn nhận, chỉ thiếu GPS */
    }
    return this.team.sendWorkforceReport(id, user.sub, files, meta);
  }
}
