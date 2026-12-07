import { Body, Controller, Get, Param, Post, Put, Query, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { EvidenceReview } from '@prisma/client';
import { IsEnum, IsNumber, IsOptional, IsString, Max, MaxLength, Min, ValidateIf } from 'class-validator';
import { AuthGuard, AuthUser, CurrentUser } from '../auth/auth.guard';
import { PhotoReportService } from './photo-report.service';

class ReviewDto {
  @ValidateIf((_, v) => v !== null) @IsEnum(EvidenceReview) review: EvidenceReview | null;
}

class LocationDto {
  @ValidateIf((_, v) => v !== null) @IsString() @MaxLength(40) locationTag: string | null;
}

class PhotoCommentDto {
  @IsString() @MaxLength(2000) body: string;
  @IsOptional() @IsNumber() @Min(0) @Max(1) pinX?: number;
  @IsOptional() @IsNumber() @Min(0) @Max(1) pinY?: number;
  @IsOptional() @IsString() parentId?: string;
}

@UseGuards(AuthGuard)
@Controller()
export class PhotoReportController {
  constructor(private photos: PhotoReportService) {}

  @Get('projects/:id/photo-days')
  dayCounts(@Param('id') id: string, @Query('from') from: string, @Query('to') to: string, @CurrentUser() user: AuthUser) {
    return this.photos.dayCounts(id, user.sub, from, to);
  }

  @Get('projects/:id/photo-day')
  day(@Param('id') id: string, @Query('date') date: string, @CurrentUser() user: AuthUser) {
    return this.photos.day(id, user.sub, date);
  }

  @Get('evidence/:id')
  detail(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.photos.detail(id, user.sub);
  }

  @Put('evidence/:id/review')
  review(@Param('id') id: string, @Body() dto: ReviewDto, @CurrentUser() user: AuthUser) {
    return this.photos.review(id, user.sub, dto.review ?? null);
  }

  @Put('evidence/:id/location')
  location(@Param('id') id: string, @Body() dto: LocationDto, @CurrentUser() user: AuthUser) {
    return this.photos.setLocation(id, user.sub, dto.locationTag ?? null);
  }

  @Post('evidence/:id/comments')
  comment(@Param('id') id: string, @Body() dto: PhotoCommentDto, @CurrentUser() user: AuthUser) {
    return this.photos.addComment(id, user.sub, dto);
  }

  @Post('comments/:id/fix-photo')
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: 30 * 1024 * 1024 } }))
  fixPhoto(@Param('id') id: string, @UploadedFile() file: Express.Multer.File, @CurrentUser() user: AuthUser) {
    return this.photos.uploadFixPhoto(id, user.sub, file);
  }
}
