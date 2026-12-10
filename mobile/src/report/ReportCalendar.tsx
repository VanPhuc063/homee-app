import { useQuery } from '@tanstack/react-query';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { api } from '@/api/client';
import { Feather } from '@/components/Feather';
import { colors } from '@/theme';
import type { ReportMonth } from '@/types';

const WEEK = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

export function shiftMonth(month: string, n: number) {
  const d = new Date(`${month}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 7);
}

export function useReportMonth(projectId: string, month: string) {
  return useQuery({
    queryKey: ['report-calendar', projectId, month],
    queryFn: () => api<ReportMonth>(`/projects/${projectId}/report-calendar?month=${month}`),
    enabled: !!projectId,
  });
}

/**
 * R2 — lịch báo cáo tháng: ✓ có báo cáo, ✕ đỏ không báo cáo, viền vàng hôm nay chưa, xám T7/CN
 * không tính. Có báo cáo = ít nhất 1 ảnh báo cáo bước (app hoặc Zalo), ảnh chủ nhà không tính.
 */
export function ReportCalendar({
  data,
  month,
  onMonth,
  onDay,
}: {
  data: ReportMonth | undefined;
  month: string;
  onMonth: (m: string) => void;
  onDay?: (date: string) => void;
}) {
  const first = new Date(`${month}-01T00:00:00Z`).getUTCDay();
  const lead = (first + 6) % 7; // thứ 2 đầu tuần
  const cells: (ReportMonth['days'][number] | null)[] = [...Array(lead).fill(null), ...(data?.days ?? [])];
  while (cells.length % 7) cells.push(null);

  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <TouchableOpacity hitSlop={10} onPress={() => onMonth(shiftMonth(month, -1))}>
          <Feather name="chevron-left" size={20} color={colors.text} />
        </TouchableOpacity>
        <Text style={styles.title}>
          Tháng {Number(month.slice(5))}/{month.slice(0, 4)}
        </Text>
        <TouchableOpacity hitSlop={10} onPress={() => onMonth(shiftMonth(month, 1))}>
          <Feather name="chevron-right" size={20} color={colors.text} />
        </TouchableOpacity>
      </View>
      <View style={styles.grid}>
        {WEEK.map((w) => (
          <Text key={w} style={styles.week}>
            {w}
          </Text>
        ))}
        {cells.map((c, i) => (
          <TouchableOpacity
            key={i}
            style={styles.cellWrap}
            disabled={!c || !onDay}
            onPress={() => c && onDay?.(c.date)}
          >
            {c && (
              <View
                style={[
                  styles.cell,
                  c.status === 'DONE' && styles.done,
                  c.status === 'MISSED' && styles.missed,
                  c.status === 'OFF' && styles.off,
                  c.status === 'TODAY' && styles.today,
                  (c.status === 'WEEKEND' || c.status === 'NONE') && styles.grey,
                ]}
              >
                <Text style={[styles.num, (c.status === 'WEEKEND' || c.status === 'NONE' || c.status === 'FUTURE') && { color: colors.textMuted }]}>
                  {Number(c.date.slice(8))}
                </Text>
                <Text style={[styles.mark, c.status === 'MISSED' && { color: colors.danger }]}>
                  {c.status === 'DONE' ? '✓' : c.status === 'MISSED' ? '✕' : c.status === 'OFF' ? 'nghỉ' : ''}
                </Text>
                {c.status === 'MISSED' && <View style={styles.bang}><Text style={styles.bangText}>!</Text></View>}
              </View>
            )}
          </TouchableOpacity>
        ))}
      </View>
      {data && (
        <View style={styles.stats}>
          <Stat label="Phải báo cáo" value={data.stats.required} />
          <Stat label="Có báo cáo" value={data.stats.done} color={colors.success} />
          <Stat label="Không báo cáo" value={data.stats.missed} color={colors.danger} />
          <Stat label="Tỷ lệ" value={data.stats.rate != null ? `${data.stats.rate}%` : '—'} />
        </View>
      )}
      <Text style={styles.legend}>✓ có ảnh báo cáo · ✕ không báo cáo · viền vàng: hôm nay chưa · xám: T7, CN không tính</Text>
    </View>
  );
}

function Stat({ label, value, color }: { label: string; value: number | string; color?: string }) {
  return (
    <View style={{ flex: 1, alignItems: 'center' }}>
      <Text style={[styles.statValue, color ? { color } : null]}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.card, borderRadius: 12, borderWidth: 1, borderColor: colors.border, padding: 12 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  title: { fontSize: 15, fontWeight: '800', color: colors.text },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  week: { width: `${100 / 7}%`, textAlign: 'center', fontSize: 11, fontWeight: '700', color: colors.textMuted, marginBottom: 4 },
  cellWrap: { width: `${100 / 7}%`, padding: 2 },
  cell: { height: 46, borderRadius: 8, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'transparent' },
  done: { backgroundColor: colors.primaryLight },
  missed: { backgroundColor: '#FEF2F2' },
  off: { backgroundColor: '#EFF6FF' },
  today: { borderColor: '#F59E0B', borderWidth: 2 },
  grey: { backgroundColor: '#F3F4F6' },
  num: { fontSize: 13, fontWeight: '700', color: colors.text },
  mark: { fontSize: 11, fontWeight: '800', color: colors.success, minHeight: 14 },
  bang: { position: 'absolute', top: 2, right: 2, width: 12, height: 12, borderRadius: 6, backgroundColor: colors.danger, alignItems: 'center', justifyContent: 'center' },
  bangText: { color: '#fff', fontSize: 9, fontWeight: '800', lineHeight: 12 },
  stats: { flexDirection: 'row', marginTop: 12, paddingTop: 10, borderTopWidth: 1, borderTopColor: colors.border },
  statValue: { fontSize: 18, fontWeight: '800', color: colors.text },
  statLabel: { fontSize: 11, color: colors.textMuted, marginTop: 2 },
  legend: { fontSize: 11, color: colors.textMuted, marginTop: 10, lineHeight: 16 },
});
