import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { api } from '@/api/client';
import { Feather } from '@/components/Feather';
import { PromoCodeInput } from '@/subscription/PromoCodeInput';
import { useSubscriptionPurchase } from '@/subscription/useSubscriptionPurchase';
import { colors } from '@/theme';

function fmtDate(iso: string) {
  return new Date(iso).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

// Gói & Thanh toán: 2 bảng giá theo đối tượng (mockup 26/27) + AI Premium (mockup 28).
export default function SubscriptionHub() {
  const router = useRouter();
  const { status, plans, plansLoading } = useSubscriptionPurchase();
  const qc = useQueryClient();
  // Mã dùng thử: nhập là nhận gói ngay. Mã giảm % thì backend báo "nhập ở bước thanh toán".
  const redeem = useMutation({
    mutationFn: (code: string) =>
      api<{ label: string; trialDays: number; expiresAt: string }>('/me/promo/redeem', { method: 'POST', body: { code } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['subscription-status'] });
      qc.invalidateQueries({ queryKey: ['projects'] });
    },
  });

  return (
    <ScrollView style={styles.container} contentContainerStyle={{ padding: 16, paddingBottom: 40 }}>
      {status && (
        <View style={styles.statusCard}>
          <Feather name={status.plan ? 'check-circle' : 'info'} size={18} color="#fff" />
          <View style={{ flex: 1 }}>
            {status.plan ? (
              <>
                <Text style={styles.statusTitle}>{status.plan.label}</Text>
                <Text style={styles.statusSub}>
                  {status.plan.isTrial
                    ? `Dùng thử${status.plan.expiresAt ? ` đến hết ${fmtDate(status.plan.expiresAt)}` : ''} · mua gói trên app để dùng tiếp`
                    : `${status.plan.isAutoRenewing ? 'Tự động gia hạn' : 'Hết hạn'}${
                        status.plan.expiresAt ? ` · ${fmtDate(status.plan.expiresAt)}` : ''
                      }`}
                </Text>
              </>
            ) : (
              <Text style={styles.statusTitle}>Đang dùng gói miễn phí</Text>
            )}
          </View>
        </View>
      )}

      <View style={styles.promoCard}>
        <Text style={styles.promoTitle}>Có mã khuyến mãi?</Text>
        <PromoCodeInput
          onSubmit={(c) => redeem.mutate(c)}
          pending={redeem.isPending}
          error={redeem.error?.message}
          success={
            redeem.data
              ? `Đã kích hoạt dùng thử "${redeem.data.label}" ${redeem.data.trialDays} ngày, đến hết ${fmtDate(redeem.data.expiresAt)}.`
              : null
          }
        />
        <Text style={styles.promoHint}>Mã giảm giá % nhập ở bước thanh toán sau khi chọn gói.</Text>
      </View>

      {plansLoading && <ActivityIndicator color={colors.primary} style={{ marginTop: 20 }} />}

      <TouchableOpacity style={styles.entry} onPress={() => router.push('/subscription/owner')}>
        <View style={styles.entryIcon}>
          <Feather name="home" size={18} color={colors.primary} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.entryTitle}>Bảng giá Chủ nhà</Text>
          <Text style={styles.entryHint}>Theo tháng, 6, 9, 12 tháng</Text>
        </View>
        <Feather name="chevron-right" size={18} color={colors.textMuted} />
      </TouchableOpacity>

      <TouchableOpacity style={styles.entry} onPress={() => router.push('/subscription/contractor')}>
        <View style={styles.entryIcon}>
          <Feather name="tool" size={18} color={colors.primary} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.entryTitle}>Bảng giá Nhà thầu</Text>
          <Text style={styles.entryHint}>Theo tháng, 10 dự án, gói năm</Text>
        </View>
        <Feather name="chevron-right" size={18} color={colors.textMuted} />
      </TouchableOpacity>

      <TouchableOpacity style={styles.entry} onPress={() => router.push('/subscription/ai')}>
        <View style={[styles.entryIcon, { backgroundColor: '#F5F3FF' }]}>
          <Feather name="zap" size={18} color={colors.ai} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.entryTitle}>AI Premium</Text>
          <Text style={styles.entryHint}>{status?.aiPremium ? 'Đã mở khoá' : `${plans ? plans.AI_PREMIUM.priceVnd.toLocaleString('vi-VN') + 'đ — ' : ''}Trả 1 lần, dùng vĩnh viễn`}</Text>
        </View>
        <Feather name="chevron-right" size={18} color={colors.textMuted} />
      </TouchableOpacity>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  statusCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.primary,
    borderRadius: 14,
    padding: 16,
    marginBottom: 16,
  },
  statusTitle: { color: '#fff', fontWeight: '800', fontSize: 15 },
  statusSub: { color: 'rgba(255,255,255,0.85)', fontSize: 12, marginTop: 2 },
  promoCard: {
    backgroundColor: colors.card,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 14,
    marginBottom: 16,
  },
  promoTitle: { fontSize: 14, fontWeight: '700', color: colors.text, marginBottom: 10 },
  promoHint: { fontSize: 11, color: colors.textMuted, marginTop: 8 },
  entry: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.card,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 14,
    marginBottom: 10,
  },
  entryIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: colors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  entryTitle: { fontSize: 14, fontWeight: '700', color: colors.text },
  entryHint: { fontSize: 12, color: colors.textMuted, marginTop: 2 },
});
