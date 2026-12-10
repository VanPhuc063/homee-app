import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { api } from '@/api/client';
import { Feather } from '@/components/Feather';
import { ErrorView, LoadingView } from '@/components/StateViews';
import { colors } from '@/theme';
import type { GanttData, GanttStep } from '@/types';

const DAY = 86_400_000;
const WD = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
const LABEL_W = 132;
const GREEN = '#15803D';
const RED = '#DC2626';

const toDate = (d: string) => new Date(`${d}T00:00:00Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);
const add = (d: string, n: number) => iso(new Date(toDate(d).getTime() + n * DAY));
const diff = (a: string, b: string) => Math.round((toDate(b).getTime() - toDate(a).getTime()) / DAY);
const vnToday = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
const mondayOf = (d: string) => add(d, -((toDate(d).getUTCDay() + 6) % 7));
const dm = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;

type Scale = 'week' | 'month';

function rangeOf(scale: Scale, anchor: string) {
  if (scale === 'week') {
    const from = mondayOf(anchor);
    return { from, to: add(from, 6) };
  }
  const from = `${anchor.slice(0, 7)}-01`;
  const next = add(from, 32).slice(0, 7) + '-01';
  return { from, to: add(next, -1) };
}

/**
 * G1 — Báo cáo › Tiến độ: Gantt kế hoạch (thanh nhạt) vs thực tế (thanh đậm, trễ → đỏ). Vạch đỏ =
 * hôm nay, chấm xanh = ngày có ảnh báo cáo, ngày nghỉ tô hồng. Xem theo Tuần / Tháng.
 */
export function GanttView({ projectId, onList }: { projectId: string; onList: () => void }) {
  const router = useRouter();
  const [scale, setScale] = useState<Scale>('week');
  const [anchor, setAnchor] = useState(vnToday);
  const { from, to } = rangeOf(scale, anchor);
  const { data, isLoading, isError, error, refetch, isRefetching } = useQuery({
    queryKey: ['gantt', projectId, from, to],
    queryFn: () => api<GanttData>(`/projects/${projectId}/gantt?from=${from}&to=${to}`),
  });

  const shift = (dir: -1 | 1) =>
    setAnchor(scale === 'week' ? add(anchor, dir * 7) : add(`${anchor.slice(0, 7)}-15`, dir * 30));
  const days = Array.from({ length: diff(from, to) + 1 }, (_, i) => add(from, i));
  const colW = scale === 'week' ? 34 : 14;
  const title =
    scale === 'week' ? `${dm(from)} – ${dm(to)}` : `Tháng ${Number(from.slice(5, 7))}/${from.slice(0, 4)}`;

  return (
    <ScrollView
      contentContainerStyle={{ paddingBottom: 120 }}
      refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={refetch} />}
    >
      <View style={styles.bar}>
        <View style={styles.seg}>
          {(['week', 'month'] as Scale[]).map((s) => (
            <TouchableOpacity key={s} style={[styles.segBtn, scale === s && styles.segOn]} onPress={() => setScale(s)}>
              <Text style={[styles.segText, scale === s && styles.segTextOn]}>{s === 'week' ? 'Tuần' : 'Tháng'}</Text>
            </TouchableOpacity>
          ))}
        </View>
        <View style={styles.nav}>
          <TouchableOpacity hitSlop={10} onPress={() => shift(-1)}>
            <Feather name="chevron-left" size={20} color={colors.text} />
          </TouchableOpacity>
          <TouchableOpacity onPress={() => setAnchor(vnToday())}>
            <Text style={styles.navTitle}>{title}</Text>
          </TouchableOpacity>
          <TouchableOpacity hitSlop={10} onPress={() => shift(1)}>
            <Feather name="chevron-right" size={20} color={colors.text} />
          </TouchableOpacity>
        </View>
      </View>

      {isLoading ? (
        <LoadingView />
      ) : isError || !data ? (
        <ErrorView error={error} onRetry={refetch} />
      ) : (
        <>
          <View style={styles.summary}>
            <Sum n={data.summary.doing} label="Đang làm" color="#2563EB" />
            <Sum n={data.summary.late} label="Trễ" color={data.summary.late ? RED : colors.text} />
            <Sum n={data.summary.done} label={scale === 'week' ? 'Xong tuần này' : 'Xong trong tháng'} color={GREEN} />
            <Sum n={data.summary.photos} label="Ảnh báo cáo" color={colors.text} />
          </View>

          {data.steps.length === 0 ? (
            <Text style={styles.empty}>Không có bước nào theo kế hoạch hoặc đang làm trong khoảng này.</Text>
          ) : (
            <View style={styles.chart}>
              <View style={{ width: LABEL_W }}>
                <View style={styles.headCell} />
                {data.steps.map((s) => (
                  <TouchableOpacity key={s.id} style={styles.labelCell} onPress={() => router.push(`/step/${s.id}`)}>
                    <Text style={[styles.code, s.late && s.status !== 'DONE' && { color: RED }]}>
                      {s.code}
                      {s.late && s.status !== 'DONE' ? ` · trễ ${s.lateDays}n` : s.status === 'DONE' ? ' · xong' : ''}
                    </Text>
                    <Text style={styles.stepName} numberOfLines={1}>
                      {s.name}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                <View>
                  <View style={{ flexDirection: 'row' }}>
                    {days.map((d) => (
                      <View key={d} style={[styles.headCell, { width: colW }, data.offDays.includes(d) && styles.off]}>
                        {(scale === 'week' || toDate(d).getUTCDay() === 1 || d === from) && (
                          <>
                            <Text style={[styles.wd, d === data.today && { color: RED }]}>{WD[toDate(d).getUTCDay()]}</Text>
                            <Text style={[styles.dd, d === data.today && { color: RED }]}>{d.slice(8)}</Text>
                          </>
                        )}
                      </View>
                    ))}
                  </View>
                  {data.steps.map((s) => (
                    <Row key={s.id} step={s} days={days} colW={colW} from={from} to={to} today={data.today} off={data.offDays} />
                  ))}
                  {data.today >= from && data.today <= to && (
                    <View pointerEvents="none" style={[styles.todayLine, { left: diff(from, data.today) * colW + colW / 2 }]} />
                  )}
                </View>
              </ScrollView>
            </View>
          )}

          <View style={styles.legend}>
            <Legend color="#D1D5DB" label="Kế hoạch" />
            <Legend color={GREEN} label="Thực tế" />
            <Legend color={RED} label="Trễ" />
            <Legend color="#2563EB" label="Có ảnh" dot />
            <Legend color="#FBCFE8" label="Ngày nghỉ" />
          </View>
          <TouchableOpacity style={styles.listLink} onPress={onList}>
            <Feather name="list" size={14} color={colors.primary} />
            <Text style={styles.listLinkText}>Xem danh sách bước theo hạng mục</Text>
          </TouchableOpacity>
        </>
      )}
    </ScrollView>
  );
}

function Row({
  step: s,
  days,
  colW,
  from,
  to,
  today,
  off,
}: {
  step: GanttStep;
  days: string[];
  colW: number;
  from: string;
  to: string;
  today: string;
  off: string[];
}) {
  const clip = (a: string, b: string) => [a < from ? from : a, b > to ? to : b] as const;
  const bar = (a: string, b: string) => {
    const [x, y] = clip(a, b);
    return { left: diff(from, x) * colW + 2, width: Math.max(colW - 4, (diff(x, y) + 1) * colW - 4) };
  };
  const showPlan = s.planStart <= to && s.planEnd >= from;
  const actEnd = s.actualEnd ?? (today < to ? today : to);
  const showActual = !!s.actualStart && s.actualStart <= to && actEnd >= from && s.actualStart <= actEnd;
  return (
    <View style={[styles.row, { width: days.length * colW }]}>
      {days.map((d, i) =>
        off.includes(d) ? <View key={d} style={[styles.offCol, { left: i * colW, width: colW }]} /> : null,
      )}
      {showPlan && <View style={[styles.plan, bar(s.planStart, s.planEnd)]} />}
      {showActual && <View style={[styles.actual, bar(s.actualStart!, actEnd), { backgroundColor: s.late ? RED : GREEN }]} />}
      {s.photoDays.map((d) => (
        <View key={d} style={[styles.dot, { left: diff(from, d) * colW + colW / 2 - 3 }]} />
      ))}
    </View>
  );
}

function Sum({ n, label, color }: { n: number; label: string; color: string }) {
  return (
    <View style={styles.sum}>
      <Text style={[styles.sumN, { color }]}>{n}</Text>
      <Text style={styles.sumLabel}>{label}</Text>
    </View>
  );
}

function Legend({ color, label, dot }: { color: string; label: string; dot?: boolean }) {
  return (
    <View style={styles.legendItem}>
      <View style={[dot ? styles.legendDot : styles.legendBar, { backgroundColor: color }]} />
      <Text style={styles.legendText}>{label}</Text>
    </View>
  );
}

const ROW_H = 40;
const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 10 },
  seg: { flexDirection: 'row', backgroundColor: '#EEF0F3', borderRadius: 8, padding: 2 },
  segBtn: { paddingHorizontal: 14, paddingVertical: 6, borderRadius: 6 },
  segOn: { backgroundColor: '#fff' },
  segText: { fontSize: 13, color: colors.textMuted, fontWeight: '600' },
  segTextOn: { color: colors.text },
  nav: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  navTitle: { fontSize: 14, fontWeight: '700', color: colors.text },
  summary: { flexDirection: 'row', gap: 8, paddingHorizontal: 16, marginBottom: 10 },
  sum: { flex: 1, backgroundColor: colors.card, borderRadius: 10, borderWidth: 1, borderColor: colors.border, paddingVertical: 8, alignItems: 'center' },
  sumN: { fontSize: 18, fontWeight: '800' },
  sumLabel: { fontSize: 10.5, color: colors.textMuted, marginTop: 1, textAlign: 'center' },
  empty: { fontSize: 13, color: colors.textMuted, textAlign: 'center', marginTop: 24, paddingHorizontal: 24 },
  chart: { flexDirection: 'row', backgroundColor: colors.card, borderTopWidth: 1, borderBottomWidth: 1, borderColor: colors.border },
  headCell: { height: 34, alignItems: 'center', justifyContent: 'center', borderBottomWidth: 1, borderColor: colors.border },
  wd: { fontSize: 10, fontWeight: '700', color: colors.text },
  dd: { fontSize: 10, color: colors.textMuted },
  off: { backgroundColor: '#FDF2F8' },
  labelCell: { height: ROW_H, justifyContent: 'center', paddingHorizontal: 10, borderBottomWidth: 1, borderColor: '#F1F2F4' },
  code: { fontSize: 10.5, fontWeight: '700', color: colors.textMuted },
  stepName: { fontSize: 12, color: colors.text, marginTop: 1 },
  row: { height: ROW_H, borderBottomWidth: 1, borderColor: '#F1F2F4' },
  offCol: { position: 'absolute', top: 0, bottom: 0, backgroundColor: '#FDF2F8' },
  plan: { position: 'absolute', top: 11, height: 7, borderRadius: 4, backgroundColor: '#D1D5DB' },
  actual: { position: 'absolute', top: 21, height: 8, borderRadius: 4 },
  dot: { position: 'absolute', top: 3, width: 6, height: 6, borderRadius: 3, backgroundColor: '#2563EB' },
  todayLine: { position: 'absolute', top: 24, bottom: 0, width: 2, backgroundColor: RED },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, paddingHorizontal: 16, marginTop: 12 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  legendBar: { width: 14, height: 6, borderRadius: 3 },
  legendDot: { width: 7, height: 7, borderRadius: 4 },
  legendText: { fontSize: 11, color: colors.textMuted },
  listLink: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 16, marginTop: 16 },
  listLinkText: { color: colors.primary, fontWeight: '700', fontSize: 13 },
});
