import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { api } from '@/api/client';
import { Feather } from '@/components/Feather';
import { useBankTransferConfig } from '@/subscription/bankTransfer';
import { PromoCodeInput } from '@/subscription/PromoCodeInput';
import { useSubscriptionPurchase } from '@/subscription/useSubscriptionPurchase';
import { colors } from '@/theme';
import type { SubscriptionPlanId } from '@/types';

function fmtDate(iso: string) {
  return new Date(iso).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });
}
const vnd = (n: number) => `${n.toLocaleString('vi-VN')}đ`;

/**
 * T5 · Gói & thanh toán (tài liệu yêu cầu 10/12/2026): người đăng ký trả phí — tháng đầu dùng thử
 * 79.000đ, từ tháng thứ 2 500.000đ/tháng, trả từng tháng, không ràng buộc. Gói cũ (6/9/12 tháng,
 * gói nhà thầu, AI Premium) đã ngừng bán nhưng ai đang có vẫn dùng đến hết hạn.
 */
export default function SubscriptionHub() {
  const router = useRouter();
  const { status, plans, plansLoading, buy, verifying } = useSubscriptionPurchase();
  const { data: bank } = useBankTransferConfig();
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

  const first = plans?.STANDARD_FIRST_MONTH;
  const monthly = plans?.STANDARD_MONTHLY;
  const current = status?.plan ?? null;
  const daysLeft = current?.expiresAt ? Math.ceil((new Date(current.expiresAt).getTime() - Date.now()) / 864e5) : null;
  const startedMs = current?.startedAt ? new Date(current.startedAt).getTime() : null;
  const totalMs = startedMs && current?.expiresAt ? new Date(current.expiresAt).getTime() - startedMs : null;
  const usedPct = startedMs && totalMs ? Math.min(100, Math.max(0, ((Date.now() - startedMs) / totalMs) * 100)) : null;

  const nextPlan: SubscriptionPlanId = status?.firstMonthEligible ? 'STANDARD_FIRST_MONTH' : 'STANDARD_MONTHLY';
  const nextDef = nextPlan === 'STANDARD_FIRST_MONTH' ? first : monthly;
  // Gia hạn nối tiếp: tháng mới bắt đầu từ ngày gói hiện tại hết hạn.
  const renewFrom = current?.expiresAt && daysLeft != null && daysLeft > 0 ? new Date(current.expiresAt) : new Date();
  const ctaLabel = nextDef
    ? nextPlan === 'STANDARD_FIRST_MONTH'
      ? `Đăng ký tháng đầu · ${vnd(nextDef.priceVnd)}`
      : `Gia hạn tháng ${renewFrom.getMonth() + 1} · ${vnd(nextDef.priceVnd)}`
    : '';
  const onBuy = () => {
    if (!nextDef) return;
    if (bank?.enabled) router.push(`/subscription/checkout?plan=${nextPlan}`);
    else buy(nextDef);
  };

  return (
    <View style={styles.container}>
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 24 }}>
        {status && (
          <View style={[styles.card, current && daysLeft != null && daysLeft <= 7 && styles.cardWarn]}>
            <View style={styles.rowBetween}>
              <Text style={styles.muted}>Gói hiện tại</Text>
              {daysLeft != null && daysLeft > 0 && (
                <View style={[styles.badge, daysLeft <= 7 && styles.badgeWarn]}>
                  <Text style={[styles.badgeText, daysLeft <= 7 && { color: '#92400E' }]}>Còn {daysLeft} ngày</Text>
                </View>
              )}
            </View>
            <Text style={styles.planTitle}>
              {current
                ? `${current.label}${current.plan === 'STANDARD_FIRST_MONTH' && first ? ` · ${vnd(first.priceVnd)}` : ''}`
                : 'Chưa có gói'}
            </Text>
            {current?.startedAt && current.expiresAt && (
              <Text style={styles.muted}>
                {fmtDate(current.startedAt)} – {fmtDate(current.expiresAt)}
                {current.isTrial ? ' · dùng thử' : current.isGift ? ' · được tặng' : ' · đã thanh toán'}
              </Text>
            )}
            {!current && <Text style={styles.muted}>Dự án mới được dùng thử miễn phí, sau đó cần gói để tiếp tục cập nhật.</Text>}
            {usedPct != null && (
              <View style={styles.bar}>
                <View style={[styles.barFill, { width: `${usedPct}%` }, daysLeft != null && daysLeft <= 7 && { backgroundColor: colors.warning }]} />
              </View>
            )}
          </View>
        )}

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Bảng giá</Text>
          {plansLoading && <ActivityIndicator color={colors.primary} style={{ marginVertical: 10 }} />}
          {first && (
            <View style={styles.priceRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.priceName}>Tháng đầu · dùng thử</Text>
                <Text style={styles.muted}>Đủ tính năng · chỉ áp dụng lần đăng ký đầu tiên</Text>
              </View>
              <Text style={styles.price}>{vnd(first.priceVnd)}</Text>
            </View>
          )}
          {monthly && (
            <View style={[styles.priceRow, { borderBottomWidth: 0 }]}>
              <View style={{ flex: 1 }}>
                <Text style={styles.priceName}>Từ tháng thứ 2</Text>
                <Text style={styles.muted}>Trả từng tháng, không ràng buộc</Text>
              </View>
              <Text style={styles.price}>
                {vnd(monthly.priceVnd)}
                <Text style={styles.priceUnit}>/tháng</Text>
              </Text>
            </View>
          )}
          <Text style={styles.note}>
            Người đăng ký công trình (chủ nhà hoặc chủ thầu) trả phí. Người được mời vào công trình dùng miễn phí.
          </Text>
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Nếu chưa thanh toán khi hết hạn</Text>
          <Text style={styles.bullet}>• Không tạo báo cáo ngày mới được</Text>
          <Text style={styles.bullet}>• Dữ liệu cũ vẫn giữ, vẫn xem và xuất PDF đối chiếu</Text>
          <Text style={styles.bullet}>• Thanh toán xong mở lại ngay</Text>
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Có mã khuyến mãi?</Text>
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
          <Text style={styles.note}>Mã giảm giá % nhập ở bước thanh toán.</Text>
        </View>

        {!!status?.history?.length && (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Lịch sử thanh toán</Text>
            {status.history.map((h, i) => (
              <View key={i} style={[styles.historyRow, i === status.history!.length - 1 && { borderBottomWidth: 0 }]}>
                <Text style={styles.historyDate}>
                  {fmtDate(h.startedAt)} · {h.label}
                </Text>
                <Text style={styles.historyAmount}>
                  {h.isTrial ? 'Dùng thử' : h.isGift ? 'Tặng' : plans?.[h.plan] ? `${vnd(plans[h.plan].priceVnd)} ✓` : '✓'}
                </Text>
              </View>
            ))}
          </View>
        )}
      </ScrollView>

      {nextDef && (
        <View style={styles.footer}>
          <TouchableOpacity style={[styles.cta, verifying && { opacity: 0.6 }]} disabled={verifying} onPress={onBuy}>
            <Text style={styles.ctaText}>{verifying ? 'Đang xác nhận…' : ctaLabel}</Text>
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  card: {
    backgroundColor: colors.card,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 14,
    marginBottom: 12,
  },
  cardWarn: { borderColor: '#FCD34D', backgroundColor: '#FFFBEB' },
  cardTitle: { fontSize: 14, fontWeight: '700', color: colors.text, marginBottom: 8 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  muted: { fontSize: 12, color: colors.textMuted, marginTop: 2 },
  badge: { backgroundColor: colors.primaryLight, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 },
  badgeWarn: { backgroundColor: '#FEF3C7' },
  badgeText: { fontSize: 11, fontWeight: '700', color: colors.primary },
  planTitle: { fontSize: 20, fontWeight: '800', color: colors.text, marginTop: 6 },
  bar: { height: 6, borderRadius: 3, backgroundColor: '#E5E7EB', marginTop: 10, overflow: 'hidden' },
  barFill: { height: 6, borderRadius: 3, backgroundColor: colors.primary },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  priceName: { fontSize: 14, fontWeight: '600', color: colors.text },
  price: { fontSize: 16, fontWeight: '800', color: colors.text },
  priceUnit: { fontSize: 12, fontWeight: '500', color: colors.textMuted },
  note: { fontSize: 11, color: colors.textMuted, marginTop: 8, lineHeight: 16 },
  bullet: { fontSize: 13, color: colors.text, lineHeight: 22 },
  historyRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  historyDate: { fontSize: 13, color: colors.text, flex: 1 },
  historyAmount: { fontSize: 13, fontWeight: '600', color: colors.text },
  footer: { padding: 16, borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.card },
  cta: { backgroundColor: colors.primary, borderRadius: 12, paddingVertical: 14, alignItems: 'center' },
  ctaText: { color: '#fff', fontWeight: '800', fontSize: 15 },
});
