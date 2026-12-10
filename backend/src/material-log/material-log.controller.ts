import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileFieldsInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { Transform, Type } from 'class-transformer';
import { IsArray, IsIn, IsNumber, IsOptional, IsString, MaxLength, Min } from 'class-validator';
import { AuthGuard, AuthUser, CurrentUser } from '../auth/auth.guard';
import { MaterialLogService } from './material-log.service';

// Hóa đơn/chứng từ chỉ là ảnh chụp — 10MB/ảnh theo spec, khác hẳn giới hạn 100MB dùng cho
// evidence/video ở các module khác.
const uploadOptions = { storage: memoryStorage(), limits: { fileSize: 100 * 1024 * 1024 } };

function parseJsonArray({ value }: { value: unknown }) {
  if (Array.isArray(value)) return value;
  if (typeof value === 'string') {
    try {
      return JSON.parse(value);
    } catch {
      return [];
    }
  }
  return value;
}

class AddMaterialDto {
  @IsString() name: string;
  @Type(() => Number) @IsNumber() @Min(0.01) quantity: number;
  @IsString() unit: string;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) unitPrice?: number;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
  @IsOptional() @IsString() date?: string;
  @Transform(parseJsonArray) @IsArray() @IsString({ each: true }) stepIds: string[];
  /** JSON {lat,lng,accuracy,takenAt,durationSec} của clip kiểm tra. */
  @IsOptional() @IsString() clipMeta?: string;
}

class MaterialDayDto {
  @IsIn(['YES', 'NONE']) answer: 'YES' | 'NONE';
}

class UpdateMaterialDto {
  @IsOptional() @IsString() name?: string;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0.01) quantity?: number;
  @IsOptional() @IsString() unit?: string;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) unitPrice?: number;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}

class AddDayNoteDto {
  @IsString() body: string;
  @IsOptional() @IsString() date?: string;
}

@UseGuards(AuthGuard)
@Controller()
export class MaterialLogController {
  constructor(private materialLog: MaterialLogService) {}

  @Get('projects/:id/material-logs')
  getDailyLog(
    @Param('id') id: string,
    @CurrentUser() user: AuthUser,
    @Query('date') date?: string,
  ) {
    return this.materialLog.getDailyLog(id, user.sub, date);
  }

  @Post('projects/:id/material-logs')
  @UseInterceptors(
    FileFieldsInterceptor(
      [
        { name: 'files', maxCount: 5 },
        { name: 'clip', maxCount: 1 },
      ],
      uploadOptions,
    ),
  )
  addMaterial(
    @Param('id') id: string,
    @CurrentUser() user: AuthUser,
    @UploadedFiles() uploads: { files?: Express.Multer.File[]; clip?: Express.Multer.File[] },
    @Body() dto: AddMaterialDto,
  ) {
    let clipMeta: Record<string, unknown> = {};
    try {
      clipMeta = dto.clipMeta ? JSON.parse(dto.clipMeta) : {};
    } catch {
      /* thiếu GPS/giờ thì vẫn nhận clip */
    }
    return this.materialLog.addMaterial(id, user.sub, dto, uploads?.files ?? [], uploads?.clip?.[0], clipMeta);
  }

  /** V1 — popup buổi sáng: có cần hỏi thầu "hôm nay có nhập vật tư?" không. */
  @Get('projects/:id/material-day')
  materialDay(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.materialLog.getMaterialDay(id, user.sub);
  }

  @Post('projects/:id/material-day')
  answerMaterialDay(@Param('id') id: string, @CurrentUser() user: AuthUser, @Body() dto: MaterialDayDto) {
    return this.materialLog.answerMaterialDay(id, user.sub, dto.answer);
  }

  @Patch('material-logs/:materialId')
  updateMaterial(
    @Param('materialId') materialId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: UpdateMaterialDto,
  ) {
    return this.materialLog.updateMaterial(materialId, user.sub, dto);
  }

  @Delete('material-logs/:materialId')
  deleteMaterial(@Param('materialId') materialId: string, @CurrentUser() user: AuthUser) {
    return this.materialLog.deleteMaterial(materialId, user.sub);
  }

  @Post('projects/:id/material-logs/notes')
  addDayNote(
    @Param('id') id: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: AddDayNoteDto,
  ) {
    return this.materialLog.addDayNote(id, user.sub, dto);
  }
}
