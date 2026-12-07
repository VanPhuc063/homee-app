import { Module } from '@nestjs/common';
import { ZaloAdminController, ZaloController, ZaloWebhookController } from './zalo.controller';
import { ZaloService } from './zalo.service';

/** Nhận tin nhóm Zalo công trình từ bot zalo-nhom-drive (webhook) + API đọc / nối dự án. */
@Module({
  controllers: [ZaloWebhookController, ZaloController, ZaloAdminController],
  providers: [ZaloService],
  exports: [ZaloService],
})
export class ZaloModule {}
