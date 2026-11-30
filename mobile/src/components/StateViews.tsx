import { useCallback, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@/components/Feather';
import { colors } from '@/theme';

/** Chỗ chờ tải dữ liệu — dùng thống nhất thay cho mỗi màn 1 kiểu ("Đang tải…" chữ trơn, spinner lẻ). */
export function LoadingView({ label = 'Đang tải…', fullScreen }: { label?: string; fullScreen?: boolean }) {
  return (
    <View style={[styles.box, fullScreen && styles.full]} accessibilityRole="progressbar" accessibilityLabel={label}>
      <ActivityIndicator color={colors.primary} size="large" />
      <Text style={styles.label}>{label}</Text>
    </View>
  );
}

const isNetworkError = (msg: string) => /network request failed|failed to fetch|networkerror|timeout|load failed/i.test(msg);

/**
 * Báo lỗi tải dữ liệu + nút Thử lại. Trước đây lỗi mạng hiện như "chưa có dữ liệu" (danh sách
 * trống) — ở công trường hay mất sóng, người dùng tưởng dữ liệu bị mất.
 */
export function ErrorView({
  error,
  onRetry,
  fullScreen,
}: {
  error: unknown;
  onRetry?: () => unknown;
  fullScreen?: boolean;
}) {
  const [retrying, setRetrying] = useState(false);
  const raw = error instanceof Error ? error.message : String(error ?? '');
  const offline = isNetworkError(raw);
  const retry = async () => {
    if (!onRetry || retrying) return;
    setRetrying(true);
    try {
      await onRetry();
    } finally {
      setRetrying(false);
    }
  };
  return (
    <View style={[styles.box, fullScreen && styles.full]} accessibilityRole="alert">
      <View style={styles.iconWrap}>
        <Feather name={offline ? 'wifi-off' : 'alert-triangle'} size={22} color={colors.danger} />
      </View>
      <Text style={styles.title}>{offline ? 'Không có kết nối mạng' : 'Không tải được dữ liệu'}</Text>
      <Text style={styles.message}>
        {offline ? 'Kiểm tra sóng điện thoại hoặc Wi-Fi rồi thử lại.' : raw || 'Đã có lỗi xảy ra, vui lòng thử lại.'}
      </Text>
      {onRetry && (
        <TouchableOpacity style={[styles.retry, retrying && { opacity: 0.6 }]} onPress={retry} disabled={retrying} accessibilityRole="button">
          {retrying ? <ActivityIndicator color="#fff" /> : <Text style={styles.retryText}>Thử lại</Text>}
        </TouchableOpacity>
      )}
    </View>
  );
}

/**
 * Kéo xuống để tải lại. Dùng state riêng thay vì `isRefetching` của React Query — cái đó bật cả khi
 * app tự làm mới nền (quay lại màn, focus), làm vòng xoay hiện lên dù người dùng không kéo.
 */
export function usePullToRefresh(...refetchers: (() => Promise<unknown>)[]) {
  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await Promise.all(refetchers.map((r) => r()));
    } finally {
      setRefreshing(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, refetchers);
  return { refreshing, onRefresh };
}

const styles = StyleSheet.create({
  box: { alignItems: 'center', justifyContent: 'center', paddingVertical: 40, paddingHorizontal: 24, gap: 10 },
  full: { flex: 1, backgroundColor: colors.bg },
  label: { color: colors.textMuted, fontSize: 13 },
  iconWrap: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: '#FEF2F2',
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { fontSize: 15, fontWeight: '700', color: colors.text, textAlign: 'center' },
  message: { fontSize: 13, color: colors.textMuted, textAlign: 'center', lineHeight: 19, maxWidth: 300 },
  retry: {
    marginTop: 6,
    minHeight: 44,
    minWidth: 140,
    paddingHorizontal: 20,
    borderRadius: 12,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  retryText: { color: '#fff', fontWeight: '700', fontSize: 14 },
});
