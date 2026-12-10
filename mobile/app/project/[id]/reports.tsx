import { useQuery } from '@tanstack/react-query';
import { useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import { Image } from 'expo-image';
import { useLayoutEffect, useMemo, useState } from 'react';
import { Linking, RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { api } from '@/api/client';
import { ErrorView, LoadingView } from '@/components/StateViews';
import { Feather } from '@/components/Feather';
import { mediaOpenUrl, mediaThumbUrl } from '@/media';
import { OwnerUploadButton } from '@/reports/OwnerUpload';
import { ReportStepPicker } from '@/reports/ReportStepPicker';
import {
  REVIEW_META,
  sourceBadge,
  hhmm,
  localIso,
  parseIso,
  shortDayLabel,
  stepTitle,
  weekdayShort,
  type DayExtra,
  type DayPhoto,
  type PhotoDay,
  type PhotoDayCount,
} from '@/reports/photoTypes';
import { useAuth } from '@/store/auth';
import { CHIP_HIT_SLOP, colors, roleLabel } from '@/theme';
import { ReportCalendar, useReportMonth } from '@/report/ReportCalendar';
import { TodayReportCard } from '@/report/TodayReportCard';
import type { Project, ProjectRole } from '@/types';
import ProjectTimeline from './progress';
import { GanttView } from '@/report/GanttView';

type Mode = 'daily' | 'calendar' | 'progress';
const MODES: { key: Mode; label: string }[] = [
  { key: 'daily', label: 'Hằng ngày' },
  { key: 'calendar', label: 'Lịch' },
  { key: 'progress', label: 'Tiến độ' },
];

/**
 * Tab Báo cáo: "Hằng ngày" (nhật ký ảnh theo ngày, gom theo bước/giờ), "Lịch" (lịch thi công) và
 * "Tiến độ" (danh sách bước) — gộp 3 cách xem công trình vào 1 tab theo đề xuất của giám đốc.
 */
export default function ReportsTab() {
  // Local (không phải Global): khi mở /photo/[id] chồng lên, tab này vẫn mounted — Global sẽ trả id của ảnh.
  const { id } = useLocalSearchParams<{ id: string }>();
  const navigation = useNavigation();
  const user = useAuth((s) => s.user);
  const [mode, setMode] = useState<Mode>('daily');
  const [progressList, setProgressList] = useState(false);
  const { data: projects } = useQuery({ queryKey: ['projects'], queryFn: () => api<Project[]>('/projects') });
  const project = projects?.find((p) => p.id === id);
  const myRole = project?.members.find((m) => m.userId === user?.id)?.role;

  useLayoutEffect(() => {
    navigation.setOptions({
      headerTitle: () => (
        <View>
          <Text style={styles.hTitle}>Báo cáo</Text>
          {!!project && (
            <Text style={styles.hSub} numberOfLines={1}>
              {project.name}
            </Text>
          )}
        </View>
      ),
      headerRight: () =>
        myRole ? (
          <View style={styles.roleChip}>
            <Text style={styles.roleChipText}>{roleLabel[myRole] ?? myRole}</Text>
          </View>
        ) : null,
    });
  }, [navigation, project, myRole]);

  return (
    <View style={styles.container}>
      <View style={styles.segmentWrap}>
        <View style={styles.segment}>
          {MODES.map((m) => (
            <TouchableOpacity
              key={m.key}
              style={[styles.segBtn, mode === m.key && styles.segBtnOn]}
              onPress={() => setMode(m.key)}
              hitSlop={CHIP_HIT_SLOP}
            >
              <Text style={[styles.segText, mode === m.key && styles.segTextOn]}>{m.label}</Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>
      {project?.readOnly && (
        <View style={styles.lockBar}>
          <Text style={styles.lockText}>
            🔒 Gói đã hết hạn — khoá tạo báo cáo ngày mới. Vẫn xem ảnh, lịch, tiến độ và xuất PDF.
            {project.isBillingOwner ? ' Gia hạn ở Thêm → Gói & thanh toán.' : ''}
          </Text>
        </View>
      )}
      <View style={{ flex: 1 }}>
        {mode === 'daily' && !!id && (
          <DailyPhotos projectId={id} role={myRole} canManageDrive={project?.canManageDrive} isContractor={myRole === 'MAIN_CONTRACTOR' || myRole === 'SUB_CONTRACTOR'} />
        )}
        {mode === 'calendar' && !!id && <ReportCalendarTab projectId={id} />}
        {mode === 'progress' && !!id && !progressList && <GanttView projectId={id} onList={() => setProgressList(true)} />}
        {mode === 'progress' && progressList && (
          <>
            <TouchableOpacity style={styles.ganttBack} onPress={() => setProgressList(false)}>
              <Text style={styles.ganttBackText}>‹ Biểu đồ Gantt (Tuần / Tháng)</Text>
            </TouchableOpacity>
            <ProjectTimeline />
          </>
        )}
      </View>
    </View>
  );
}

// ---------------------------------------------------------------------------------------------

/** 7 ngày kết thúc ở `endIso` — mặc định là hôm nay, để luôn thấy được cả tuần vừa qua. */
function weekEnding(endIso: string) {
  const e = parseIso(endIso);
  return Array.from({ length: 7 }, (_, i) => new Date(e.getFullYear(), e.getMonth(), e.getDate() - 6 + i));
}

interface Group {
  key: string;
  title: string;
  subtitle?: string;
  uploaders: string[];
  items: DayPhoto[];
}

function groupByStep(items: DayPhoto[]): Group[] {
  const map = new Map<string, Group>();
  // Ảnh chủ nhà gửi gom riêng "Ảnh của chủ nhà" — không lẫn vào báo cáo của thầu.
  const owner: Group = { key: 'owner', title: 'Ảnh của chủ nhà', uploaders: [], items: [] };
  for (const it of items) {
    if (it.uploaderRole === 'OWNER') {
      owner.items.push(it);
      if (!owner.uploaders.includes(it.uploader.name)) owner.uploaders.push(it.uploader.name);
      continue;
    }
    const key = `${it.step.phaseCode}|${it.step.floorLabel ?? ''}`;
    const g = map.get(key) ?? { key, title: stepTitle(it.step), uploaders: [], items: [] };
    g.items.push(it);
    if (!g.uploaders.includes(it.uploader.name)) g.uploaders.push(it.uploader.name);
    map.set(key, g);
  }
  // Bước có ảnh mới nhất lên trước
  const groups = [...map.values()].sort((a, b) => b.items[b.items.length - 1].createdAt.localeCompare(a.items[a.items.length - 1].createdAt));
  return owner.items.length ? [...groups, owner] : groups;
}

function groupByHour(items: DayPhoto[]): Group[] {
  const map = new Map<number, Group>();
  for (const it of items) {
    const h = new Date(it.createdAt).getHours();
    const g = map.get(h) ?? {
      key: String(h),
      title: `${String(h).padStart(2, '0')}:00 – ${String(h + 1).padStart(2, '0')}:00`,
      uploaders: [],
      items: [],
    };
    g.items.push(it);
    if (!g.uploaders.includes(it.uploader.name)) g.uploaders.push(it.uploader.name);
    map.set(h, g);
  }
  return [...map.entries()].sort((a, b) => b[0] - a[0]).map(([, g]) => g);
}

/**
 * R2 — Báo cáo › Lịch: lịch báo cáo tháng (✓/✕). Lịch thi công (theo tiến độ) mở ở màn riêng.
 */
function ReportCalendarTab({ projectId }: { projectId: string }) {
  const router = useRouter();
  const [month, setMonth] = useState(() => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 7));
  const { data, refetch, isRefetching } = useReportMonth(projectId, month);
  return (
    <ScrollView
      contentContainerStyle={{ padding: 16, paddingBottom: 120 }}
      refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={refetch} />}
    >
      <ReportCalendar data={data} month={month} onMonth={setMonth} />
      <View style={styles.calLinks}>
        <TouchableOpacity style={styles.calLink} onPress={() => router.push(`/report-month/${projectId}?month=${month}`)}>
          <Feather name="bar-chart-2" size={16} color={colors.primary} />
          <Text style={styles.calLinkText}>Tổng kết tháng</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.calLink} onPress={() => router.push(`/calendar/${projectId}`)}>
          <Feather name="calendar" size={16} color={colors.primary} />
          <Text style={styles.calLinkText}>Lịch thi công</Text>
        </TouchableOpacity>
      </View>
    </ScrollView>
  );
}

function DailyPhotos({
  projectId,
  isContractor,
  role,
  canManageDrive,
}: {
  projectId: string;
  isContractor: boolean;
  role?: ProjectRole;
  canManageDrive?: boolean;
}) {
  const router = useRouter();
  const todayIso = localIso(new Date());
  const [date, setDate] = useState(todayIso);
  const [weekEnd, setWeekEnd] = useState(todayIso);
  const [groupBy, setGroupBy] = useState<'step' | 'hour'>('step');
  const [gridW, setGridW] = useState(0);

  const week = useMemo(() => weekEnding(weekEnd), [weekEnd]);
  const from = localIso(week[0]);
  const to = localIso(week[6]);

  const countsQ = useQuery({
    queryKey: ['photo-days', projectId, from, to],
    queryFn: () => api<PhotoDayCount[]>(`/projects/${projectId}/photo-days?from=${from}&to=${to}`),
  });
  const dayQ = useQuery({
    queryKey: ['photo-day', projectId, date],
    queryFn: () => api<PhotoDay>(`/projects/${projectId}/photo-day?date=${date}`),
  });
  const countOf = (iso: string) => countsQ.data?.find((c) => c.date === iso);
  const shiftWeek = (days: number) => {
    const e = parseIso(weekEnd);
    let next = localIso(new Date(e.getFullYear(), e.getMonth(), e.getDate() + days));
    if (next > todayIso) next = todayIso;
    setWeekEnd(next);
    setDate(next);
  };

  const groups = dayQ.data ? (groupBy === 'step' ? groupByStep(dayQ.data.items) : groupByHour(dayQ.data.items)) : [];
  const tile = gridW ? Math.floor((gridW - 8) / 3) : 0;

  return (
    <ScrollView
      contentContainerStyle={{ paddingBottom: 120 }}
      refreshControl={
        <RefreshControl
          refreshing={dayQ.isRefetching}
          onRefresh={() => {
            dayQ.refetch();
            countsQ.refetch();
          }}
        />
      }
    >
      <View style={{ paddingHorizontal: 16, paddingTop: 12 }}>
        <TodayReportCard projectId={projectId} role={role} />
      </View>
      {/* Dải tuần CN → T7, dưới mỗi ngày là số ảnh */}
      <View style={styles.weekRow}>
        <TouchableOpacity onPress={() => shiftWeek(-7)} hitSlop={CHIP_HIT_SLOP} style={styles.weekArrow}>
          <Feather name="chevron-left" size={18} color={colors.textMuted} />
        </TouchableOpacity>
        {week.map((d) => {
          const iso = localIso(d);
          const c = countOf(iso);
          const on = iso === date;
          const future = iso > todayIso;
          return (
            <TouchableOpacity key={iso} style={styles.dayCol} onPress={() => setDate(iso)} disabled={future}>
              <Text style={[styles.wd, on && { color: colors.primary }]}>{weekdayShort(d)}</Text>
              <View style={[styles.dayCircle, on && styles.dayCircleOn, !on && iso === todayIso && styles.dayCircleToday]}>
                <Text style={[styles.dayNum, on && { color: '#fff' }, future && { color: colors.locked }]}>
                  {String(d.getDate()).padStart(2, '0')}
                </Text>
              </View>
              <Text style={[styles.dayCount, !!c?.photos && { color: colors.text }]}>
                {future ? ' ' : c?.photos ? `${c.photos} ảnh` : c?.clips ? `${c.clips} clip` : '—'}
              </Text>
            </TouchableOpacity>
          );
        })}
        <TouchableOpacity
          onPress={() => shiftWeek(7)}
          hitSlop={CHIP_HIT_SLOP}
          style={styles.weekArrow}
          disabled={localIso(week[6]) >= todayIso}
        >
          <Feather name="chevron-right" size={18} color={localIso(week[6]) >= todayIso ? colors.border : colors.textMuted} />
        </TouchableOpacity>
      </View>

      <View style={styles.body}>
        {isContractor && (
          <View style={{ marginBottom: 12 }}>
            <ReportStepPicker projectId={projectId} isContractor={isContractor} />
          </View>
        )}

        {role === 'OWNER' && (
          <OwnerUploadButton
            projectId={projectId}
            canManageDrive={!!canManageDrive}
            onUploaded={() => {
              setDate(todayIso);
              setWeekEnd(todayIso);
              dayQ.refetch();
              countsQ.refetch();
            }}
          />
        )}

        <View style={styles.dayLine}>
          <Text style={styles.dayLineText}>
            {shortDayLabel(parseIso(date))}
            {dayQ.data ? ` · ${dayQ.data.photos} ảnh${dayQ.data.clips ? ` · ${dayQ.data.clips} clip` : ''}` : ''}
          </Text>
          <View style={styles.toggle}>
            {(['step', 'hour'] as const).map((g) => (
              <TouchableOpacity
                key={g}
                style={[styles.toggleBtn, groupBy === g && styles.toggleBtnOn]}
                onPress={() => setGroupBy(g)}
                hitSlop={CHIP_HIT_SLOP}
              >
                <Text style={[styles.toggleText, groupBy === g && styles.toggleTextOn]}>{g === 'step' ? 'Theo bước' : 'Theo giờ'}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        {dayQ.isLoading ? (
          <LoadingView />
        ) : dayQ.isError ? (
          <ErrorView error={dayQ.error} onRetry={dayQ.refetch} />
        ) : !groups.length && !dayQ.data?.extras?.length ? (
          <View style={styles.emptyBox}>
            <Feather name="image" size={28} color={colors.locked} />
            <Text style={styles.empty}>Ngày này chưa có ảnh báo cáo.</Text>
          </View>
        ) : (
          [...groups.map((g) => (
            <View key={g.key} style={styles.card}>
              <View style={styles.cardHead}>
                <Text style={styles.cardTitle} numberOfLines={2}>
                  {g.title}
                </Text>
                <Text style={styles.cardPeople} numberOfLines={1}>
                  {g.uploaders.join(' · ')}
                </Text>
                <View style={styles.countBadge}>
                  <Text style={styles.countText}>{g.items.length}</Text>
                </View>
              </View>
              <View style={styles.grid} onLayout={(e) => setGridW(e.nativeEvent.layout.width)}>
                {g.items.map((it) => (
                  <PhotoTile key={it.id} item={it} size={tile} onPress={() => router.push(`/photo/${it.id}`)} />
                ))}
              </View>
            </View>
          )),
          !!dayQ.data?.extras?.length && (
            <View key="extras" style={styles.card}>
              <View style={styles.cardHead}>
                <Text style={styles.cardTitle} numberOfLines={2}>
                  Vật tư & nhân công
                </Text>
                <Text style={styles.cardPeople} numberOfLines={1}>
                  {[...new Set(dayQ.data.extras.map((x) => x.uploader.name))].join(' · ')}
                </Text>
                <View style={styles.countBadge}>
                  <Text style={styles.countText}>{dayQ.data.extras.length}</Text>
                </View>
              </View>
              <View style={styles.grid} onLayout={(e) => setGridW(e.nativeEvent.layout.width)}>
                {dayQ.data.extras.map((x) => (
                  <ExtraTile key={x.id} item={x} size={tile} />
                ))}
              </View>
            </View>
          )]
        )}

        <TouchableOpacity style={styles.logLink} onPress={() => router.push(`/project/${projectId}/daily-log?date=${date}`)}>
          <Feather name="file-text" size={15} color={colors.primary} />
          <Text style={styles.logLinkText}>Nhật ký ngày (% tiến độ, đánh giá kỹ thuật)</Text>
          <Feather name="chevron-right" size={15} color={colors.primary} />
        </TouchableOpacity>
      </View>
    </ScrollView>
  );
}

const EXTRA_META: Record<DayExtra['kind'], { label: string; bg: string }> = {
  INVOICE: { label: 'Hoá đơn', bg: '#0F766E' },
  MATERIAL_CLIP: { label: 'Clip', bg: '#92400E' },
  LABOR: { label: 'Chấm công', bg: '#475569' },
};

/** Ô ảnh vật tư / chấm công — mở file gốc trên Drive (không có bình luận, đánh giá như ảnh bước). */
function ExtraTile({ item, size }: { item: DayExtra; size: number }) {
  const meta = EXTRA_META[item.kind];
  return (
    <TouchableOpacity
      activeOpacity={0.85}
      onPress={() => Linking.openURL(mediaOpenUrl(item.objectKey))}
      style={[styles.tile, size ? { width: size, height: size } : { width: '32%', aspectRatio: 1 }]}
    >
      <Image source={{ uri: mediaThumbUrl(item.objectKey) }} style={StyleSheet.absoluteFill} contentFit="cover" transition={150} />
      <View style={styles.tileShade} />
      <View style={[styles.srcBadge, { backgroundColor: meta.bg }]}>
        <Text style={styles.badgeText}>{meta.label}</Text>
      </View>
      {item.kind === 'MATERIAL_CLIP' && (
        <View style={styles.play}>
          <Feather name="play" size={16} color="#fff" />
        </View>
      )}
      <Text style={styles.tileTime} numberOfLines={1}>
        {hhmm(item.takenAt ?? item.createdAt)} · {item.label}
      </Text>
    </TouchableOpacity>
  );
}

function PhotoTile({ item, size, onPress }: { item: DayPhoto; size: number; onPress: () => void }) {
  const src = sourceBadge(item);
  const rev = item.review ? REVIEW_META[item.review] : null;
  return (
    <TouchableOpacity activeOpacity={0.85} onPress={onPress} style={[styles.tile, size ? { width: size, height: size } : { width: '32%', aspectRatio: 1 }]}>
      <Image source={{ uri: mediaThumbUrl(item.thumbKey ?? item.objectKey) }} style={StyleSheet.absoluteFill} contentFit="cover" transition={150} />
      <View style={styles.tileShade} />
      <View style={[styles.srcBadge, { backgroundColor: src.bg }]}>
        <Text style={styles.badgeText}>{src.label}</Text>
      </View>
      {rev && (
        <View style={[styles.revBadge, { backgroundColor: rev.bg }]}>
          <Text style={styles.badgeText}>{rev.label}</Text>
        </View>
      )}
      {item.type === 'VIDEO' && (
        <View style={styles.play}>
          <Feather name="play" size={16} color="#fff" />
        </View>
      )}
      <Text style={styles.tileTime}>{hhmm(item.takenAt ?? item.createdAt)}</Text>
      {item.commentCount > 0 && (
        <View style={styles.cmt}>
          <Feather name="message-circle" size={10} color={colors.text} />
          <Text style={styles.cmtText}>{item.commentCount}</Text>
        </View>
      )}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  hTitle: { fontSize: 17, fontWeight: '800', color: colors.text },
  hSub: { fontSize: 12, color: colors.textMuted, marginTop: 1, maxWidth: 220 },
  roleChip: { marginRight: 14, backgroundColor: colors.primaryLight, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  roleChipText: { fontSize: 12, fontWeight: '700', color: colors.primary },

  lockBar: { backgroundColor: '#FEF2F2', borderBottomWidth: 1, borderColor: '#FECACA', paddingHorizontal: 16, paddingVertical: 8 },
  lockText: { fontSize: 12, color: colors.danger, fontWeight: '600' },
  ganttBack: { paddingHorizontal: 16, paddingVertical: 8, backgroundColor: colors.card },
  ganttBackText: { color: colors.primary, fontWeight: '700', fontSize: 13 },
  segmentWrap: { backgroundColor: colors.card, paddingHorizontal: 16, paddingBottom: 10 },
  segment: { flexDirection: 'row', backgroundColor: '#EEF0F3', borderRadius: 10, padding: 3 },
  segBtn: { flex: 1, paddingVertical: 8, borderRadius: 8, alignItems: 'center' },
  segBtnOn: { backgroundColor: '#fff', shadowColor: '#000', shadowOpacity: 0.08, shadowRadius: 4, shadowOffset: { width: 0, height: 1 }, elevation: 1 },
  segText: { fontSize: 14, fontWeight: '600', color: colors.textMuted },
  segTextOn: { color: colors.text, fontWeight: '800' },

  weekRow: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.card, paddingHorizontal: 4, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: colors.border },
  weekArrow: { paddingHorizontal: 2, paddingVertical: 10 },
  dayCol: { flex: 1, alignItems: 'center' },
  wd: { fontSize: 11, color: colors.textMuted, fontWeight: '600' },
  dayCircle: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', marginVertical: 4 },
  dayCircleOn: { backgroundColor: colors.primary },
  dayCircleToday: { borderWidth: 1.5, borderColor: colors.primary },
  dayNum: { fontSize: 14, fontWeight: '800', color: colors.text },
  dayCount: { fontSize: 10, color: colors.textMuted, fontWeight: '600' },

  body: { padding: 16 },
  dayLine: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12, gap: 8 },
  dayLineText: { flex: 1, fontSize: 14, fontWeight: '800', color: colors.text },
  toggle: { flexDirection: 'row', backgroundColor: '#EEF0F3', borderRadius: 8, padding: 2 },
  toggleBtn: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 6 },
  toggleBtnOn: { backgroundColor: '#fff' },
  toggleText: { fontSize: 12, fontWeight: '600', color: colors.textMuted },
  toggleTextOn: { color: colors.text, fontWeight: '800' },

  card: { backgroundColor: colors.card, borderRadius: 12, borderWidth: 1, borderColor: colors.border, padding: 12, marginBottom: 12 },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10 },
  cardTitle: { flexShrink: 1, fontSize: 14, fontWeight: '800', color: colors.text },
  cardPeople: { flex: 1, textAlign: 'right', fontSize: 11, color: colors.textMuted },
  countBadge: { minWidth: 22, height: 22, borderRadius: 11, backgroundColor: colors.primaryLight, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  countText: { fontSize: 11, fontWeight: '800', color: colors.primary },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },

  tile: { borderRadius: 8, overflow: 'hidden', backgroundColor: '#D1D5DB' },
  tileShade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 26, backgroundColor: 'rgba(0,0,0,0.28)' },
  srcBadge: { position: 'absolute', top: 4, left: 4, borderRadius: 4, paddingHorizontal: 4, paddingVertical: 1 },
  revBadge: { position: 'absolute', top: 4, right: 4, borderRadius: 4, paddingHorizontal: 4, paddingVertical: 1 },
  badgeText: { color: '#fff', fontSize: 9, fontWeight: '800' },
  play: { position: 'absolute', top: '50%', left: '50%', marginLeft: -15, marginTop: -15, width: 30, height: 30, borderRadius: 15, backgroundColor: 'rgba(0,0,0,0.5)', alignItems: 'center', justifyContent: 'center' },
  tileTime: { position: 'absolute', left: 5, bottom: 4, color: '#fff', fontSize: 10, fontWeight: '700' },
  cmt: { position: 'absolute', right: 4, bottom: 3, flexDirection: 'row', alignItems: 'center', gap: 2, backgroundColor: '#fff', borderRadius: 8, paddingHorizontal: 4, paddingVertical: 1 },
  cmtText: { fontSize: 9, fontWeight: '800', color: colors.text },

  emptyBox: { alignItems: 'center', paddingVertical: 32, gap: 8 },
  empty: { textAlign: 'center', color: colors.textMuted },
  logLink: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12, borderRadius: 10, backgroundColor: colors.primaryLight, marginTop: 4 },
  logLinkText: { flex: 1, color: colors.primary, fontWeight: '700', fontSize: 13 },
  calLinks: { flexDirection: 'row', gap: 8, marginTop: 12 },
  calLink: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
  },
  calLinkText: { fontSize: 13, fontWeight: '700', color: colors.text },
});
