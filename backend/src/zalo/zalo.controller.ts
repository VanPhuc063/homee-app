import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { RawBodyRequest } from '@nestjs/common';
import type { Request } from 'express';
import { IsString, Matches } from 'class-validator';
import { AdminGuard } from '../admin/admin.controller';
import { AuthGuard, AuthUser, CurrentUser } from '../auth/auth.guard';
import { ZaloLinkService } from './zalo-link.service';
import { WebhookEvent, ZaloService } from './zalo.service';

class LinkDto {
  @IsString() @Matches(/^[0-9a-f-]{36}$/i) projectId: string;
  @IsString() @Matches(/^[A-Za-z0-9_-]{1,64}$/) zaloProjectId: string;
}

/**
 * Endpoint công khai — bot zalo-nhom-drive gọi, không có JWT. Xác thực bằng chữ ký HMAC
 * (ZALO_WEBHOOK_SECRET, phải trùng WEBHOOK_SECRET bên bot). Đặt bên bot:
 *   WEBHOOK_URL=https://<backend>/zalo-webhook
 */
@Controller('zalo-webhook')
export class ZaloWebhookController {
  constructor(
    private zalo: ZaloService,
    private link: ZaloLinkService,
  ) {}

  @Post()
  @HttpCode(200)
  receive(
    @Req() req: RawBodyRequest<Request>,
    @Headers('x-webhook-timestamp') ts: string | undefined,
    @Headers('x-webhook-signature') sig: string | undefined,
  ) {
    const ev = this.zalo.verifyAndParse(req.rawBody, ts, sig);
    switch (ev?.event) {
      case 'message.created':
      case 'message.updated':
        return this.zalo.handleMessage(ev as WebhookEvent);
      case 'group.linked':
        return this.link.onGroupLinked(ev.data ?? {});
      case 'drive.status':
        return this.link.onDriveStatus(ev.data ?? {});
      default:
        // Sự kiện lạ (bot bản mới hơn) — nhận cho bot khỏi gửi lại, không làm gì.
        return { ok: true, ignored: true };
    }
  }
}

/** Thành viên dự án xem tin nhóm Zalo của dự án. */
@UseGuards(AuthGuard)
@Controller('projects/:projectId/zalo-messages')
export class ZaloController {
  constructor(private zalo: ZaloService) {}

  /** Mới → cũ. `before` (ISO) = tải tiếp trang cũ hơn; `kind=media` = chỉ tin có ảnh/video/tệp. */
  @Get()
  list(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @CurrentUser() user: AuthUser,
    @Query('before') before?: string,
    @Query('kind') kind?: string,
  ) {
    return this.zalo.listForProject(projectId, user.sub, { before, mediaOnly: kind === 'media' });
  }
}

/** Admin nối mã công trình bên bot (ct_…) với dự án Homee. */
@UseGuards(AuthGuard, AdminGuard)
@Controller('admin/zalo')
export class ZaloAdminController {
  constructor(private zalo: ZaloService) {}

  /** Các công trình bot đã gửi tin sang, kèm dự án Homee đang nối (nếu có). */
  @Get('sources')
  sources() {
    return this.zalo.listSources();
  }

  @Post('link')
  link(@Body() dto: LinkDto) {
    return this.zalo.link(dto.projectId, dto.zaloProjectId);
  }

  @Delete('link/:projectId')
  unlink(@Param('projectId', ParseUUIDPipe) projectId: string) {
    return this.zalo.unlink(projectId);
  }
}
