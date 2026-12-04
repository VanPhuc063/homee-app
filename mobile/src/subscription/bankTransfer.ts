import { useQuery } from '@tanstack/react-query';
import { Platform } from 'react-native';
import { api } from '@/api/client';
import type { SubscriptionPlanId } from '@/types';

export interface BankTransferConfig {
  enabled: boolean;
  bankName?: string | null;
  note?: string | null;
}

export interface PaymentOrder {
  id: string;
  code: string;
  plan: SubscriptionPlanId;
  planLabel: string;
  amountVnd: number;
  /** Giá trước giảm + số tiền giảm khi áp mã khuyến mãi. */
  listPriceVnd: number;
  discountVnd: number;
  promo: { code: string; percentOff: number | null } | null;
  status: 'PENDING' | 'CLAIMED' | 'PAID' | 'CANCELLED';
  bankName: string | null;
  accountNumber: string;
  accountName: string | null;
  note: string | null;
  qrDataUrl: string;
  createdAt: string;
  paidAt: string | null;
}

export const PAY_PLATFORM = Platform.OS === 'ios' ? 'ios' : Platform.OS === 'android' ? 'android' : 'web';

/** Admin bật "Thanh toán chuyển khoản" cho nền tảng này chưa — bật thì mua gói bằng QR thay IAP. */
export function useBankTransferConfig() {
  return useQuery({
    queryKey: ['bank-transfer-config', PAY_PLATFORM],
    queryFn: () => api<BankTransferConfig>(`/me/bank-transfer/config?platform=${PAY_PLATFORM}`),
  });
}
