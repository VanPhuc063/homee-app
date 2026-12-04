import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Image, Platform, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { api } from '@/api/client';
import { Feather } from '@/components/Feather';
import { ErrorView, LoadingView } from '@/components/StateViews';
import { PAY_PLATFORM, type PaymentOrder } from '@/subscription/bankTransfer';
import { PromoCodeInput } from '@/subscription/PromoCodeInput';
import { colors, HIT_SLOP } from '@/theme';

const vnd = (n: number) => n.toLocaleString('vi-VN') + 'đ';
const canCopy = Platform.OS === 'web' && typeof navigator !== 'undefined' && !!navigator.clipboard;

/**
 * Thanh toán gói bằng chuyển khoản (mockup "Thanh toán"): tạo đơn có nội dung riêng → hiện QR
 * VietQR đã điền sẵn số tiền + nội dung → khách bấm "Tôi đã chuyển khoản" → chờ admin xác nhận
 * (hoặc SePay/Casso tự đối soát) → gói tự kích hoạt, màn này tự cập nhật.
 */
export default function Checkout() {
  const { plan } = useLocalSearchParams<{ plan: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const [orderId, setOrderId] = useState<string | null>(null);

  const createOrder = (promoCode?: string) =>
    api<PaymentOrder>('/me/bank-transfer/orders', { method: 'POST', body: { plan, platform: PAY_PLATFORM, promoCode } });
  const create = useMutation({
    mutationFn: () => createOrder(),
    onSuccess: (o) => setOrderId(o.id),
  });
  // Áp/bỏ mã giảm giá = tạo (hoặc lấy lại) đơn với số tiền mới → QR mới. Lỗi mã hiện ngay dưới ô nhập.
  const applyPromo = useMutation({
    mutationFn: (code: string | null) => createOrder(code ?? undefined),
    onSuccess: (o) => {
      qc.setQueryData(['payment-order', o.id], o);
      setOrderId(o.id);
    },
  });
  useEffect(() => {
    if (plan && !orderId && create.isIdle) create.mutate();
  }, [plan, orderId, create]);

  const { data: order } = useQuery({
    queryKey: ['payment-order', orderId],
    queryFn: () => api<PaymentOrder>(`/me/bank-transfer/orders/${orderId}`),
    enabled: !!orderId,
    initialData: create.data,
    // Đã báo chuyển khoản thì hỏi lại 10s/lần để tự chuyển sang "đã kích hoạt" khi admin xác nhận.
    refetchInterval: (q) => (q.state.data?.status === 'CLAIMED' ? 10_000 : false),
    refetchIntervalInBackground: true, // khách hay chuyển sang app ngân hàng rồi quay lại
    refetchOnWindowFocus: true,
  });

  const claim = useMutation({
    mutationFn: () => api<PaymentOrder>(`/me/bank-transfer/orders/${orderId}/claim`, { method: 'POST' }),
    onSuccess: (o) => qc.setQueryData(['payment-order', orderId], o),
  });

  useEffect(() => {
    if (order?.status === 'PAID') {
      qc.invalidateQueries({ queryKey: ['subscription-status'] });
      qc.invalidateQueries({ queryKey: ['projects'] });
    }
  }, [order?.status, qc]);

  if (create.isError) return <ErrorView fullScreen error={create.error} onRetry={() => create.mutate()} />;
  if (!order) return <LoadingView fullScreen label="Đang tạo mã thanh toán…" />;

  if (order.status === 'PAID') {
    return (
      <View style={[styles.container, styles.center]}>
        <View style={styles.doneIcon}>
          <Feather name="check" size={34} color="#fff" />
        </View>
        <Text style={styles.doneTitle}>Đã kích hoạt gói!</Text>
        <Text style={styles.doneSub}>
          {order.planLabel} · đã nhận {vnd(order.amountVnd)} ({order.code})
        </Text>
        <TouchableOpacity style={[styles.primaryBtn, { alignSelf: 'stretch' }]} onPress={() => router.replace('/')}>
          <Text style={styles.primaryText}>Về trang chính</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const claimed = order.status === 'CLAIMED';
  const cancelled = order.status === 'CANCELLED';
  return (
    <View style={styles.container}>
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 24 }}>
        {claimed ? (
          <View style={[styles.banner, styles.bannerWait]}>
            <ActivityIndicator color="#B45309" size="small" />
            <Text style={[styles.bannerText, { color: '#92400E' }]}>
              <Text style={{ fontWeight: '800' }}>Đã ghi nhận.</Text> Đang chờ xác nhận khoản chuyển — gói tự kích hoạt,
              bạn sẽ nhận thông báo. Có thể rời màn này.
            </Text>
          </View>
        ) : cancelled ? (
          <View style={[styles.banner, { backgroundColor: '#FEF2F2', borderColor: '#FECACA' }]}>
            <Text style={[styles.bannerText, { color: colors.danger }]}>Đơn này đã huỷ. Quay lại chọn gói để tạo mã mới.</Text>
          </View>
        ) : (
          <View style={styles.banner}>
            <Text style={styles.bannerText}>
              <Text style={{ fontWeight: '800' }}>{order.planLabel}.</Text> Mở app ngân hàng → Quét QR. Giữ nguyên số tiền và
              nội dung để được kích hoạt nhanh.
            </Text>
          </View>
        )}

        <View style={styles.card}>
          <Text style={styles.amountLabel}>Số tiền</Text>
          <Text style={styles.amount}>{vnd(order.amountVnd)}</Text>
          {order.discountVnd > 0 && (
            <Text style={styles.discount}>
              <Text style={styles.strike}>{vnd(order.listPriceVnd)}</Text>
              {`  ·  Mã ${order.promo?.code ?? ''} −${vnd(order.discountVnd)}`}
            </Text>
          )}
          <View style={styles.qrBox}>
            <Image source={{ uri: order.qrDataUrl }} style={styles.qr} resizeMode="contain" />
          </View>
          <Text style={styles.qrHint}>
            {Platform.OS === 'web' ? 'Quét bằng app ngân hàng bất kỳ (VietQR)' : 'Chụp màn hình để lưu mã QR'}
          </Text>
          <View style={styles.rows}>
            <Row label="Ngân hàng" value={order.bankName ?? ''} />
            <Row label="Số tài khoản" value={order.accountNumber} copy />
            {!!order.accountName && <Row label="Chủ tài khoản" value={order.accountName} />}
            <Row label="Nội dung" value={order.code} copy strong />
          </View>
        </View>
        {order.status === 'PENDING' && (
          <View style={styles.promoBox}>
            {order.promo ? (
              <View style={styles.promoApplied}>
                <Feather name="tag" size={15} color={colors.primary} />
                <Text style={styles.promoAppliedText}>
                  Đã áp mã <Text style={{ fontWeight: '800' }}>{order.promo.code}</Text>
                  {order.promo.percentOff ? ` (giảm ${order.promo.percentOff}%)` : ''}
                </Text>
                <TouchableOpacity hitSlop={HIT_SLOP} disabled={applyPromo.isPending} onPress={() => applyPromo.mutate(null)}>
                  <Text style={styles.link}>Bỏ mã</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <PromoCodeInput
                onSubmit={(c) => applyPromo.mutate(c)}
                pending={applyPromo.isPending}
                error={applyPromo.error?.message}
              />
            )}
          </View>
        )}
        {!!order.note && <Text style={styles.note}>{order.note}</Text>}
        <Text style={styles.note}>Ghi đúng nội dung chuyển khoản để hệ thống xác nhận đúng đơn của bạn.</Text>
      </ScrollView>

      {!claimed && !cancelled && (
        <View style={styles.footer}>
          <TouchableOpacity
            style={[styles.primaryBtn, claim.isPending && { opacity: 0.6 }]}
            disabled={claim.isPending}
            onPress={() => claim.mutate()}
          >
            {claim.isPending ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryText}>Tôi đã chuyển khoản</Text>}
          </TouchableOpacity>
          {Platform.OS === 'web' && (
            <TouchableOpacity onPress={() => downloadQr(order)} hitSlop={HIT_SLOP}>
              <Text style={styles.link}>Lưu ảnh QR</Text>
            </TouchableOpacity>
          )}
        </View>
      )}
    </View>
  );
}

function downloadQr(order: PaymentOrder) {
  const a = document.createElement('a');
  a.href = order.qrDataUrl;
  a.download = `QR-${order.code}.png`;
  a.click();
}

function Row({ label, value, copy, strong }: { label: string; value: string; copy?: boolean; strong?: boolean }) {
  const [copied, setCopied] = useState(false);
  return (
    <View style={styles.row}>
      <Text style={styles.rowLabel}>{label}</Text>
      <Text selectable style={[styles.rowValue, strong && styles.rowStrong]}>
        {value}
      </Text>
      {copy && canCopy && (
        <TouchableOpacity
          hitSlop={HIT_SLOP}
          onPress={() =>
            navigator.clipboard.writeText(value).then(() => {
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            })
          }
        >
          <Feather name={copied ? 'check' : 'copy'} size={15} color={colors.primary} />
        </TouchableOpacity>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  center: { alignItems: 'center', justifyContent: 'center', padding: 24 },
  banner: {
    flexDirection: 'row',
    gap: 10,
    alignItems: 'center',
    backgroundColor: colors.primaryLight,
    borderWidth: 1,
    borderColor: '#BBF7D0',
    borderRadius: 12,
    padding: 12,
    marginBottom: 12,
  },
  bannerWait: { backgroundColor: '#FFFBEB', borderColor: '#FDE68A' },
  bannerText: { flex: 1, fontSize: 13, color: colors.text, lineHeight: 19 },
  card: {
    backgroundColor: '#fff',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 18,
    alignItems: 'center',
  },
  amountLabel: { fontSize: 13, color: colors.textMuted },
  amount: { fontSize: 32, fontWeight: '800', color: colors.primary, marginTop: 2 },
  qrBox: { marginTop: 14, padding: 10, borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: '#fff' },
  qr: { width: 220, height: 220 },
  qrHint: { fontSize: 11, color: colors.textMuted, marginTop: 8 },
  rows: { alignSelf: 'stretch', marginTop: 14, borderTopWidth: 1, borderTopColor: '#F3F4F6', paddingTop: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8 },
  rowLabel: { fontSize: 13, color: colors.textMuted, width: 104 },
  rowValue: { flex: 1, textAlign: 'right', fontSize: 14, fontWeight: '600', color: colors.text },
  rowStrong: { fontWeight: '800', letterSpacing: 0.5, fontFamily: Platform.select({ ios: 'Menlo', default: 'monospace' }) },
  discount: { fontSize: 13, color: colors.primary, fontWeight: '700', marginTop: 2 },
  strike: { textDecorationLine: 'line-through', color: colors.textMuted, fontWeight: '500' },
  promoBox: { marginTop: 12 },
  promoApplied: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.primaryLight,
    borderRadius: 10,
    padding: 12,
  },
  promoAppliedText: { flex: 1, fontSize: 13, color: colors.text },
  note: { fontSize: 12, color: colors.textMuted, textAlign: 'center', marginTop: 12, lineHeight: 17 },
  footer: { padding: 16, paddingBottom: 28, borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: '#fff', gap: 12 },
  primaryBtn: {
    backgroundColor: colors.primary,
    borderRadius: 12,
    minHeight: 50,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  primaryText: { color: '#fff', fontWeight: '800', fontSize: 16 },
  link: { textAlign: 'center', color: colors.primary, fontWeight: '700', textDecorationLine: 'underline' },
  doneIcon: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  doneTitle: { fontSize: 22, fontWeight: '800', color: colors.text, marginTop: 16 },
  doneSub: { fontSize: 14, color: colors.textMuted, marginTop: 6, textAlign: 'center', marginBottom: 20 },
});
