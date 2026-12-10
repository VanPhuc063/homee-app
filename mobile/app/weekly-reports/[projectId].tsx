import { useMutation, useQuery } from '@tanstack/react-query';
import { useLocalSearchParams } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { ActivityIndicator, Alert, Linking, RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { api, dailyLogExportUrl, reportPdfUrl } from '@/api/client';
import { Feather } from '@/components/Feather';
import { ErrorView, LoadingView, usePullToRefresh } from '@/components/StateViews';
import { colors } from '@/theme';
import type { WeeklyReportItem, WeeklyReportList } from '@/types';

const dm = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;

const STATUS: Record<WeeklyReportItem['status'], { label: string; color: string; bg: string }> = {
  SENT: { label: 'Đã gửi · lưu Drive', color: '#15803D', bg: '#DCFCE7' },
  NO_DRIVE: { label: 'Đã xuất · chưa lưu Drive', color: '#B45309', bg: '#FEF3C7' },
  UPCOMING: { label: 'Sắp gửi 21:30 T7', color: '#2563EB', bg: '#DBEAFE' },
  NOT_EXPORTED: { label: 'Chưa xuất', color: colors.textMuted, bg: '#F3F4F6' },
};

/**
 * T7 — Báo cáo PDF hằng tuần: danh sách theo tuần (đã gửi / sắp gửi), Xem, Tải, "Xuất ngay bản
 * tuần này". App tự xuất 21:30 thứ Bảy và lưu vào Google Drive của chủ nhà.
 */
export default function WeeklyReportsScreen() {
  const { projectId } = useLocalSearchParams<{ projectId: string }>();
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['weekly-reports', projectId],
    queryFn: () => api<WeeklyReportList>(`/projects/${projectId}/weekly-reports`),
    enabled: !!projectId,
  });
  const { refreshing, onRefresh } = usePullToRefresh(refetch);
  const exportNow = useMutation({
    mutationFn: () => api<WeeklyReportItem>(`/projects/${projectId}/weekly-reports/export`, { method: 'POST', body: {} }),
    onSuccess: (r) => {
      refetch();
      Alert.alert(
        'Đã xuất báo cáo tuần',
        r.status === 'SENT' ? 'File đã lưu vào Google Drive của chủ nhà.' : `Chưa lưu được vào Drive: ${r.error ?? 'lỗi không rõ'}. Vẫn xem được trong app.`,
      );
    },
    onError: (e) => Alert.alert('Không xuất được', (e as Error).message),
  });

  if (isLoading) return <LoadingView />;
  if (isError || !data) return <ErrorView error={error} onRetry={refetch} />;

  const view = (w: WeeklyReportItem) => WebBrowser.openBrowserAsync(reportPdfUrl('weekly', projectId!, { week: w.weekStart }));

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={{ padding: 16, paddingBottom: 48 }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
    >
      <View style={styles.info}>
        <Feather name="clock" size={16} color="#2563EB" />
        <Text style={styles.infoText}>
          App tự xuất báo cáo tuần lúc {data.autoAt} và lưu vào Google Drive của chủ nhà (thư mục "Báo cáo tuần"). Khổ A4
          ngang, không có đơn giá.
        </Text>
      </View>

      {data.canExport && (
        <TouchableOpacity style={styles.primary} disabled={exportNow.isPending} onPress={() => exportNow.mutate()}>
          {exportNow.isPending ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <>
              <Feather name="file-text" size={16} color="#fff" />
              <Text style={styles.primaryText}>Xuất ngay bản tuần này</Text>
            </>
          )}
        </TouchableOpacity>
      )}

      {data.weeks.map((w) => {
        const st = STATUS[w.status];
        return (
          <View key={w.weekStart} style={styles.card}>
            <View style={{ flex: 1 }}>
              <Text style={styles.week}>
                Tuần {dm(w.weekStart)} – {dm(w.weekEnd)}/{w.weekEnd.slice(0, 4)}
              </Text>
              <View style={[styles.badge, { backgroundColor: st.bg }]}>
                <Text style={[styles.badgeText, { color: st.color }]}>
                  {st.label}
                  {w.status === 'SENT' && w.auto ? ' · tự động' : ''}
                </Text>
              </View>
            </View>
            <TouchableOpacity style={styles.action} onPress={() => view(w)}>
              <Feather name="eye" size={15} color={colors.primary} />
              <Text style={styles.actionText}>Xem</Text>
            </TouchableOpacity>
            {!!w.fileId && (
              <TouchableOpacity style={styles.action} onPress={() => Linking.openURL(`https://drive.google.com/file/d/${w.fileId}/view`)}>
                <Feather name="download" size={15} color={colors.primary} />
                <Text style={styles.actionText}>Tải</Text>
              </TouchableOpacity>
            )}
          </View>
        );
      })}

      <TouchableOpacity style={styles.secondary} onPress={() => WebBrowser.openBrowserAsync(dailyLogExportUrl(projectId!))}>
        <Feather name="book-open" size={15} color={colors.text} />
        <Text style={styles.secondaryText}>Nhật ký thi công đầy đủ (PDF, từ ngày khởi công)</Text>
      </TouchableOpacity>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  info: { flexDirection: 'row', gap: 8, backgroundColor: '#EFF6FF', borderRadius: 10, padding: 12, borderWidth: 1, borderColor: '#BFDBFE' },
  infoText: { flex: 1, fontSize: 12.5, color: colors.text, lineHeight: 18 },
  primary: {
    flexDirection: 'row',
    gap: 8,
    backgroundColor: colors.primary,
    borderRadius: 10,
    paddingVertical: 13,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 12,
    marginBottom: 6,
  },
  primaryText: { color: '#fff', fontWeight: '800', fontSize: 14 },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.card,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 12,
    marginTop: 8,
  },
  week: { fontSize: 14, fontWeight: '700', color: colors.text },
  badge: { alignSelf: 'flex-start', borderRadius: 6, paddingHorizontal: 8, paddingVertical: 2, marginTop: 5 },
  badgeText: { fontSize: 11, fontWeight: '700' },
  action: { alignItems: 'center', paddingHorizontal: 8, paddingVertical: 4 },
  actionText: { fontSize: 11, color: colors.primary, fontWeight: '700', marginTop: 2 },
  secondary: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 20, paddingVertical: 8 },
  secondaryText: { fontSize: 13, color: colors.text, fontWeight: '600' },
});
