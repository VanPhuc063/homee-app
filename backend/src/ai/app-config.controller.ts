import { Controller, Get } from '@nestjs/common';
import { aiEnabled } from './ai-premium';

/** Cấu hình chung cho app (không cần đăng nhập) — mobile đọc để ẩn/hiện cụm tính năng AI. */
@Controller('app-config')
export class AppConfigController {
  @Get()
  get() {
    return { aiEnabled: aiEnabled() };
  }
}
