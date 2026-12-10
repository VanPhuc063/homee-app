import { useQuery } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { api, reportPdfUrl } from '@/api/client';
import { Feather } from '@/components/Feather';
import { ErrorView, LoadingView, usePullToRefresh } from '@/components/StateViews';
import { ROLE_LABEL } from '@/labor';
import { colors } from '@/theme';
import type { LaborDay, LaborSummary } from '@/types';

const WD = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
const dayLabel = (d: string) => `${WD[new Date(`${d}T00:00:00Z`).getUTCDay()]} ${d.slice(8)}/${d.slice(5, 7)}`;
const hhmm = (iso: string | null) =>
  iso ? new Date(iso).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' }) : '—';
const shift = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

const STATUS: Record<LaborDay['status'], { text: (d: LaborDay) => string; color: string }> = {
  OK: { text: () => 'Đủ', color: colors.primary },
  SHORT: { text: (d) => `Thiếu ${d.short}`, color: colors.danger },
  MISSING: { text: () => 'Không chấm', color: colors.danger },
  OFF: { text: () => 'Nghỉ', color: colors.textMuted },
  PENDING: { text: () => 'Chưa chấm', color: '#D97706' },
  FUTURE: { text: () => '', color: colors.textMuted },
  NO_POLICY: { text: () => '—', color: colors.textMuted },
};

/** Nhóm A · 4 — tổng hợp nhân công của 1 ngày + bảng tuần. Không hiện đơn giá. */
export default function WorkforceSummaryScreen() {
  const { projectId, date: dateParam } = useLocalSearchParams<{ projectId: string; date?: string }>();
  const router = useRouter();
  const [date, setDate] = useState(dateParam || new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10));
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['workforce-summary', projectId, date],
    queryFn: () => api<LaborSummary>(`/projects/${projectId}/workforce/summary?date=${date}`),
    enabled: !!projectId,
  });
  const { refreshing, onRefresh } = usePullToRefresh(refetch);

  if (isLoading) return <LoadingView />;
  if (isError || !data) return <ErrorView error={error} onRetry={refetch} />;
  const t = data.today;
  const st = STATUS[t.status];

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={{ padding: 16, paddingBottom: 48 }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
    >
      <View style={styles.dateRow}>
        <TouchableOpacity onPress={() => setDate(shift(date, -1))} hitSlop={10}>
          <Feather name="chevron-left" size={20} color={colors.text} />
        </TouchableOpacity>
        <Text style={styles.dateText}>{dayLabel(date)}</Text>
        <TouchableOpacity onPress={() => setDate(shift(date, 1))} hitSlop={10}>
          <Feather name="chevron-right" size={20} color={colors.text} />
        </TouchableOpacity>
      </View>

      {!data.hasPolicy && (
        <TouchableOpacity style={styles.warn} onPress={() => router.push(`/workforce-policy/${projectId}`)}>
          <Text style={styles.warnText}>Chưa đặt số thợ tối thiểu — bấm để đặt và khoá.</Text>
        </TouchableOpacity>
      )}

      <View style={[styles.card, t.status === 'SHORT' || t.status === 'MISSING' ? styles.cardShort : t.status === 'OK' ? styles.cardOk : null]}>
        <View style={styles.bigRow}>
          <Big value={t.present ?? '—'} label="Có mặt" color={st.color} />
          <Big value={t.min || '—'} label="Tối thiểu (khoá)" color={colors.text} />
          <Big value={t.declared} label="Đã khai báo" color={colors.text} />
        </View>
        {!!st.text(t) && <Text style={[styles.status, { color: st.color }]}>{st.text(t)}</Text>}
        <Line label="Giờ thầu chấm công" value={t.sentAt ? hhmm(t.sentAt) : `Chưa chấm (hạn ${data.deadline})`} />
        <Line label="Ảnh tại công trình" value={`${t.photos} ảnh`} />
        {t.shortNotifiedAt && <Line label="Đã báo thiếu thợ lúc" value={hhmm(t.shortNotifiedAt)} />}
        {t.lateNotifiedAt && <Line label="Đã báo quá hạn lúc" value={hhmm(t.lateNotifiedAt)} />}
      </View>

      <Text style={styles.section}>Vắng ({data.absent.length})</Text>
      {data.absent.length === 0 && <Text style={styles.muted}>Không có ai vắng.</Text>}
      {data.absent.map((a, i) => (
        <View key={i} style={styles.row}>
          <Text style={styles.name}>
            {a.name} <Text style={styles.role}>· {ROLE_LABEL[a.workerRole] ?? 'Thợ'}</Text>
          </Text>
          <Text style={styles.reason}>{a.reason || 'Không ghi lý do'}</Text>
        </View>
      ))}

      <Text style={styles.section}>Tuần này</Text>
      <View style={styles.table}>
        <View style={[styles.tr, styles.th]}>
          <Text style={[styles.td, styles.thText, { flex: 1.2 }]}>Ngày</Text>
          <Text style={[styles.td, styles.thText]}>Có mặt / min</Text>
          <Text style={[styles.td, styles.thText]}>Trạng thái</Text>
        </View>
        {data.week.map((d) => {
          const s = STATUS[d.status];
          return (
            <TouchableOpacity key={d.date} style={[styles.tr, d.date === date && styles.trSel]} onPress={() => setDate(d.date)}>
              <Text style={[styles.td, { flex: 1.2, fontWeight: '700' }]}>{dayLabel(d.date)}</Text>
              <Text style={styles.td}>{d.status === 'OFF' || d.status === 'FUTURE' ? '' : `${d.present ?? '—'} / ${d.min}`}</Text>
              <Text style={[styles.td, { color: s.color, fontWeight: '700' }]}>{s.text(d)}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
      <View style={styles.totals}>
        <Big value={data.totals.workDays} label="Ngày làm" color={colors.text} />
        <Big value={data.totals.shortDays} label="Ngày thiếu" color={data.totals.shortDays ? colors.danger : colors.text} />
        <Big value={data.totals.missingManDays} label="Công thiếu" color={data.totals.missingManDays ? colors.danger : colors.text} />
      </View>

      <View style={{ flexDirection: 'row', gap: 8 }}>
        <TouchableOpacity style={styles.btn} onPress={() => WebBrowser.openBrowserAsync(reportPdfUrl('workforce', projectId!, { date }))}>
          <Feather name="download" size={15} color={colors.text} />
          <Text style={styles.btnText}>Xuất PDF</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.btn} onPress={() => router.push(`/project/${projectId}?chat=1`)}>
          <Feather name="message-circle" size={15} color={colors.text} />
          <Text style={styles.btnText}>Nhắn thầu</Text>
        </TouchableOpacity>
      </View>
    </ScrollView>
  );
}

function Big({ value, label, color }: { value: number | string; label: string; color: string }) {
  return (
    <View style={styles.big}>
      <Text style={[styles.bigValue, { color }]}>{value}</Text>
      <Text style={styles.bigLabel}>{label}</Text>
    </View>
  );
}

function Line({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.line}>
      <Text style={styles.lineLabel}>{label}</Text>
      <Text style={styles.lineValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  dateRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 18, marginBottom: 12 },
  dateText: { fontSize: 16, fontWeight: '800', color: colors.text, minWidth: 90, textAlign: 'center' },
  warn: { backgroundColor: '#FFFBEB', borderColor: '#FCD34D', borderWidth: 1, borderRadius: 10, padding: 12, marginBottom: 12 },
  warnText: { color: '#92400E', fontWeight: '700', fontSize: 13 },
  card: { backgroundColor: colors.card, borderRadius: 12, borderWidth: 1.5, borderColor: colors.border, padding: 14 },
  cardOk: { borderColor: '#86EFAC' },
  cardShort: { borderColor: '#FCA5A5', backgroundColor: '#FEF2F2' },
  bigRow: { flexDirection: 'row' },
  big: { flex: 1, alignItems: 'center' },
  bigValue: { fontSize: 24, fontWeight: '800' },
  bigLabel: { fontSize: 11, color: colors.textMuted, marginTop: 2, textAlign: 'center' },
  status: { textAlign: 'center', fontSize: 15, fontWeight: '800', marginTop: 10 },
  line: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 8 },
  lineLabel: { fontSize: 13, color: colors.textMuted },
  lineValue: { fontSize: 13, color: colors.text, fontWeight: '600' },
  section: { fontSize: 14, fontWeight: '800', color: colors.text, marginTop: 20, marginBottom: 8 },
  muted: { fontSize: 13, color: colors.textMuted },
  row: { backgroundColor: colors.card, borderRadius: 10, borderWidth: 1, borderColor: colors.border, padding: 12, marginBottom: 6 },
  name: { fontSize: 14, fontWeight: '700', color: colors.text },
  role: { fontWeight: '400', color: colors.textMuted, fontSize: 12 },
  reason: { fontSize: 12, color: colors.danger, marginTop: 2 },
  table: { backgroundColor: colors.card, borderRadius: 12, borderWidth: 1, borderColor: colors.border, overflow: 'hidden' },
  tr: { flexDirection: 'row', paddingHorizontal: 12, paddingVertical: 10, borderTopWidth: 1, borderTopColor: '#F3F4F6' },
  trSel: { backgroundColor: colors.primaryLight },
  th: { backgroundColor: '#F9FAFB', borderTopWidth: 0 },
  thText: { fontSize: 11, fontWeight: '800', color: colors.textMuted },
  td: { flex: 1, fontSize: 13, color: colors.text },
  totals: { flexDirection: 'row', marginTop: 12, backgroundColor: colors.card, borderRadius: 12, borderWidth: 1, borderColor: colors.border, paddingVertical: 12 },
  btn: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
    alignSelf: 'flex-start',
    marginTop: 18,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
  },
  btnText: { fontSize: 13, fontWeight: '700', color: colors.text },
});
