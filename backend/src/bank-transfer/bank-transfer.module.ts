import { Module } from '@nestjs/common';
import { AdminGuard } from '../admin/admin.controller';
import { AffiliateModule } from '../affiliate/affiliate.module';
import { AuthModule } from '../auth/auth.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { PromoModule } from '../promo/promo.module';
import { AdminBankTransferController, BankTransferController } from './bank-transfer.controller';
import { BankTransferService } from './bank-transfer.service';

@Module({
  imports: [AuthModule, AffiliateModule, NotificationsModule, PromoModule],
  controllers: [BankTransferController, AdminBankTransferController],
  providers: [BankTransferService, AdminGuard],
  exports: [BankTransferService],
})
export class BankTransferModule {}
