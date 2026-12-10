import { useLocalSearchParams, useRouter } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { reportPdfUrl } from '@/api/client';
import { usePullToRefresh } from '@/components/StateViews';
import { ReportCalendar, useReportMonth } from '@/report/ReportCalendar';
import { colors } from '@/theme';

const WD = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
const label = (d: string) => `${WD[new Date(`${d}T00:00:00Z`).getUTCDay()]}, ${d.slice(8)}/${d.slice(5, 7)}`;

/** R3 — tổng kết tháng: ngày phải báo cáo (T2–T6), có / không báo cáo, tỷ lệ, danh sách ngày ✕. */
export default function ReportMonthScreen() {
  const { projectId, month: monthParam } = useLocalSearchParams<{ projectId: string; month?: string }>();
  const router = useRouter();
  const [month, setMonth] = useState(monthParam || new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 7));
  const { data, refetch } = useReportMonth(projectId, month);
  const { refreshing, onRefresh } = usePullToRefresh(refetch);
  const missed = (data?.days ?? []).filter((d) => d.status === 'MISSED');
  const offs = (data?.days ?? []).filter((d) => d.status === 'OFF');

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={{ padding: 16, paddingBottom: 40 }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
    >
      {!!data && <Text style={styles.project}>{data.projectName}</Text>}
      <ReportCalendar data={data} month={month} onMonth={setMonth} />

      <Text style={styles.section}>Ngày không báo cáo ({missed.length})</Text>
      {missed.length === 0 && <Text style={styles.muted}>Không có ngày nào bị ✕.</Text>}
      {missed.map((d) => (
        <View key={d.date} style={styles.row}>
          <Text style={styles.date}>{label(d.date)}</Text>
          <Text style={styles.reason}>
            {d.offStatus === 'REQUESTED'
              ? `Xin nghỉ, chờ duyệt: ${d.offReason}`
              : d.offStatus === 'REJECTED'
                ? `Xin nghỉ bị từ chối: ${d.offReason}`
                : 'Không có ảnh báo cáo, không ghi lý do'}
          </Text>
        </View>
      ))}
      {offs.length > 0 && <Text style={styles.section}>Ngày nghỉ được duyệt ({offs.length})</Text>}
      {offs.map((d) => (
        <View key={d.date} style={styles.row}>
          <Text style={styles.date}>{label(d.date)}</Text>
          <Text style={styles.reason}>{d.offReason}</Text>
        </View>
      ))}

      <View style={{ flexDirection: 'row', gap: 8 }}>
        <TouchableOpacity style={styles.btn} onPress={() => WebBrowser.openBrowserAsync(reportPdfUrl('monthly', projectId!, { month }))}>
          <Text style={styles.btnText}>Xuất PDF</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.btn} onPress={() => router.push(`/project/${projectId}?chat=1`)}>
          <Text style={styles.btnText}>Nhắn thầu</Text>
        </TouchableOpacity>
      </View>
      <Text style={styles.note}>App tự gửi thông báo tổng kết lúc 08:00 ngày 1 tháng sau. Báo cáo không tính thứ 7, chủ nhật.</Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  project: { fontSize: 13, color: colors.textMuted, marginBottom: 8 },
  section: { fontSize: 14, fontWeight: '800', color: colors.text, marginTop: 18, marginBottom: 6 },
  muted: { fontSize: 13, color: colors.textMuted },
  row: { backgroundColor: colors.card, borderRadius: 10, borderWidth: 1, borderColor: colors.border, padding: 12, marginBottom: 6 },
  date: { fontSize: 13, fontWeight: '700', color: colors.text },
  reason: { fontSize: 12, color: colors.textMuted, marginTop: 2 },
  btn: {
    alignSelf: 'flex-start',
    marginTop: 16,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
  },
  btnText: { fontSize: 13, fontWeight: '600', color: colors.text },
  note: { fontSize: 11, color: colors.textMuted, marginTop: 12 },
});
