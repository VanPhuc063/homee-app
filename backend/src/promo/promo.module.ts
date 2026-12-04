import { Module } from '@nestjs/common';
import { AdminGuard } from '../admin/admin.controller';
import { AuthModule } from '../auth/auth.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { PricingService } from './pricing.service';
import { AdminPlansController, AdminPromoController, PromoController } from './promo.controller';
import { PromoService } from './promo.service';

@Module({
  imports: [AuthModule, NotificationsModule],
  controllers: [PromoController, AdminPromoController, AdminPlansController],
  providers: [PricingService, PromoService, AdminGuard],
  exports: [PricingService, PromoService],
})
export class PromoModule {}
