import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import {
  Image,
  Modal,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { api } from '@/api/client';
import { DayStrip } from '@/components/DayStrip';
import { Feather } from '@/components/Feather';
import { ErrorView, LoadingView, usePullToRefresh } from '@/components/StateViews';
import { mediaThumbUrl } from '@/media';
import { copyText } from '@/report/copyText';
import { colors } from '@/theme';
import type { ZaloDay, ZaloReportItem } from '@/types';

function vnToday() {
  return new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
}
const time = (iso: string) => new Date(iso).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });

type Picker = { mode: 'item'; item: ZaloReportItem } | { mode: 'plan' } | null;

/**
 * Z4 — cập nhật từ nhóm Zalo trong ngày: ảnh khớp số việc tự xếp vào bước (có nút Đổi), việc ngoài
 * danh sách chờ chủ nhà duyệt, ảnh chưa rõ bước để thầu chọn. Xử lý hết mới bấm "Xong · cập nhật app".
 * Kèm danh sách việc hôm nay (Z5) để thầu sửa và copy gửi nhóm.
 */
export default function ZaloDayScreen() {
  const { projectId, date: dateParam } = useLocalSearchParams<{ projectId: string; date?: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const [date, setDate] = useState(dateParam || vnToday());
  const [picker, setPicker] = useState<Picker>(null);
  const [search, setSearch] = useState('');
  const [flash, setFlash] = useState<string | null>(null);

  const key = ['zalo-day', projectId, date];
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: key,
    queryFn: () => api<ZaloDay>(`/projects/${projectId}/zalo-day?date=${date}`),
    enabled: !!projectId,
  });
  const { refreshing, onRefresh } = usePullToRefresh(refetch);

  const edit = useMutation({
    mutationFn: ({ id, body }: { id: string; body: Record<string, unknown> }) =>
      api(`/zalo-items/${encodeURIComponent(id)}`, { method: 'PATCH', body }),
    onSuccess: () => refetch(),
  });
  const savePlan = useMutation({
    mutationFn: (stepIds: string[]) =>
      api<ZaloDay>(`/projects/${projectId}/zalo-day/plan`, { method: 'PUT', body: { date, stepIds } }),
    onSuccess: (d) => qc.setQueryData(key, d),
  });
  const apply = useMutation({
    mutationFn: () =>
      api<{ evidences: number; waiting: number; errors: string[] }>(`/projects/${projectId}/zalo-day/apply`, {
        method: 'POST',
        body: { date },
      }),
    onSuccess: (r) => {
      setFlash(
        `Đã cập nhật ${r.evidences} ảnh vào app.${r.waiting ? ` ${r.waiting} lô ảnh bot chưa tải xong lên Drive, cập nhật lại sau.` : ''}${
          r.errors.length ? ` Lưu ý: ${r.errors.join(' · ')}` : ''
        }`,
      );
      refetch();
      qc.invalidateQueries({ queryKey: ['phases', projectId] });
      qc.invalidateQueries({ queryKey: ['report-calendar', projectId] });
    },
  });

  const groups = useMemo(() => {
    const items = data?.items ?? [];
    return {
      unsorted: items.filter((i) => i.kind === 'UNSORTED' && !i.appliedAt),
      sorted: items.filter((i) => i.kind === 'STEP' && !i.appliedAt),
      substeps: items.filter((i) => i.kind === 'NEW_SUBSTEP' && !i.appliedAt),
      other: items.filter((i) => (i.kind === 'IGNORED' || i.kind === 'DAY_OFF') && !i.appliedAt),
      applied: items.filter((i) => i.appliedAt),
    };
  }, [data]);

  const steps = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data?.steps ?? []).filter((s) => !q || `${s.phaseCode} ${s.name}`.toLowerCase().includes(q));
  }, [data, search]);

  if (isLoading) return <LoadingView fullScreen />;
  if (isError || !data) return <ErrorView error={error} onRetry={refetch} />;

  const copy = async (text: string, label: string) => {
    const r = await copyText(text);
    setFlash(r === 'copied' ? `Đã copy ${label} — dán vào nhóm Zalo.` : r === 'shared' ? null : 'Không copy được.');
  };
  const planIds = data.plan.items.map((i) => i.stepId);
  const err = edit.error ?? savePlan.error ?? apply.error;

  const onPick = (stepId: string) => {
    if (picker?.mode === 'item') edit.mutate({ id: picker.item.id, body: { kind: picker.item.kind === 'NEW_SUBSTEP' ? 'NEW_SUBSTEP' : 'STEP', stepId } });
    if (picker?.mode === 'plan' && !planIds.includes(stepId)) savePlan.mutate([...planIds, stepId]);
    setPicker(null);
    setSearch('');
  };

  const renderItem = (i: ZaloReportItem) => (
    <View key={i.id} style={[styles.item, i.kind === 'UNSORTED' && styles.itemWarn]}>
      <View style={styles.itemHead}>
        <Text style={styles.sender}>
          {i.senderName} · {time(i.firstAt)}
        </Text>
        {!!i.command && <Text style={styles.cmd}>“{i.command}”</Text>}
      </View>
      {i.media.length > 0 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 8 }}>
          {i.media.map((m, idx) =>
            m.driveFileId ? (
              <Image key={idx} source={{ uri: mediaThumbUrl(m.driveFileId) }} style={styles.thumb} />
            ) : (
              <View key={idx} style={[styles.thumb, styles.thumbEmpty]}>
                <Feather name={m.kind === 'video' ? 'video' : 'image'} size={18} color={colors.textMuted} />
                <Text style={styles.thumbText}>{m.status === 'failed' ? 'Lỗi tải' : 'Đang tải'}</Text>
              </View>
            ),
          )}
        </ScrollView>
      )}
      {i.kind === 'STEP' && (
        <Text style={styles.target}>
          → {i.taskNo ? `Việc ${i.taskNo}: ` : ''}
          {i.stepName}
          {i.markDone ? ' · XONG' : ''}
        </Text>
      )}
      {i.kind === 'NEW_SUBSTEP' && (
        <Text style={styles.target}>
          → Bước nhỏ mới “{i.newStepName}” dưới “{i.stepName}” — chờ chủ nhà duyệt, ảnh tạm giữ ở bước cha
        </Text>
      )}
      {i.kind === 'DAY_OFF' && <Text style={styles.target}>Báo nghỉ: {i.note}</Text>}
      {i.kind !== 'DAY_OFF' && !!i.note && <Text style={styles.itemNote}>{i.note}</Text>}
      {i.appliedAt ? (
        <Text style={[styles.itemNote, { color: i.result?.error ? colors.warning : colors.success }]}>
          {i.result?.error ?? 'Đã cập nhật vào app'}
        </Text>
      ) : (
        i.kind !== 'DAY_OFF' && (
          <View style={styles.actions}>
            <TouchableOpacity style={styles.smallBtn} onPress={() => setPicker({ mode: 'item', item: i })}>
              <Text style={styles.smallBtnText}>{i.kind === 'UNSORTED' ? 'Chọn bước' : 'Đổi bước'}</Text>
            </TouchableOpacity>
            {i.kind === 'STEP' && (
              <TouchableOpacity style={styles.smallBtn} onPress={() => edit.mutate({ id: i.id, body: { kind: 'STEP', markDone: !i.markDone } })}>
                <Text style={styles.smallBtnText}>{i.markDone ? 'Bỏ "xong"' : 'Đánh dấu xong'}</Text>
              </TouchableOpacity>
            )}
            {i.kind !== 'IGNORED' ? (
              <TouchableOpacity style={styles.smallBtn} onPress={() => edit.mutate({ id: i.id, body: { kind: 'IGNORED' } })}>
                <Text style={styles.smallBtnText}>Không phải báo cáo</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        )
      )}
    </View>
  );

  return (
    <View style={styles.container}>
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 24 }} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}>
        <DayStrip selectedDate={date} onSelect={setDate} />
        {!data.linked && (
          <TouchableOpacity style={[styles.card, styles.itemWarn]} onPress={() => router.push(`/report-channel/${projectId}`)}>
            <Text style={styles.body}>Công trình chưa gắn nhóm Zalo. Chạm để kết nối.</Text>
          </TouchableOpacity>
        )}

        <View style={styles.card}>
          <View style={styles.rowBetween}>
            <Text style={styles.cardTitle}>Danh sách việc {date === vnToday() ? 'hôm nay' : date.slice(8) + '/' + date.slice(5, 7)}</Text>
            {data.plan.auto && <Text style={styles.badge}>App tự soạn</Text>}
          </View>
          {data.plan.items.length === 0 && <Text style={styles.muted}>Chưa có việc nào. Thêm việc để thợ gõ số.</Text>}
          {data.plan.items.map((p) => (
            <View key={p.stepId} style={styles.planRow}>
              <Text style={styles.planNo}>{p.no}</Text>
              <Text style={styles.planName} numberOfLines={2}>
                {p.name}
              </Text>
              <TouchableOpacity hitSlop={10} onPress={() => savePlan.mutate(planIds.filter((id) => id !== p.stepId))}>
                <Feather name="x" size={16} color={colors.textMuted} />
              </TouchableOpacity>
            </View>
          ))}
          <View style={styles.actions}>
            <TouchableOpacity style={styles.smallBtn} onPress={() => setPicker({ mode: 'plan' })}>
              <Text style={styles.smallBtnText}>+ Thêm việc</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.smallBtn, styles.smallBtnPrimary]} onPress={() => copy(data.plan.text, 'danh sách việc')}>
              <Text style={[styles.smallBtnText, { color: '#fff' }]}>Copy, gửi nhóm</Text>
            </TouchableOpacity>
          </View>
          <Text style={styles.note}>Bot không gửi tin vào nhóm — bạn dán danh sách này vào nhóm Zalo mỗi sáng.</Text>
        </View>

        {groups.unsorted.length > 0 && <Text style={[styles.section, { color: colors.warning }]}>Ảnh chưa rõ bước ({groups.unsorted.length})</Text>}
        {groups.unsorted.map(renderItem)}
        {groups.sorted.length > 0 && <Text style={styles.section}>Đã xếp vào bước ({groups.sorted.length})</Text>}
        {groups.sorted.map(renderItem)}
        {groups.substeps.length > 0 && <Text style={styles.section}>Bước nhỏ mới ({groups.substeps.length})</Text>}
        {groups.substeps.map(renderItem)}
        {groups.other.length > 0 && <Text style={styles.section}>Khác</Text>}
        {groups.other.map(renderItem)}
        {data.items.length === 0 && data.linked && <Text style={[styles.muted, { textAlign: 'center', marginTop: 20 }]}>Chưa có ảnh hay lệnh nào từ nhóm Zalo trong ngày.</Text>}
        {groups.applied.length > 0 && <Text style={styles.section}>Đã cập nhật ({groups.applied.length})</Text>}
        {groups.applied.map(renderItem)}

        {data.items.length > 0 && (
          <TouchableOpacity style={[styles.smallBtn, { alignSelf: 'flex-start', marginTop: 12 }]} onPress={() => copy(data.summaryText, 'tin tổng kết')}>
            <Text style={styles.smallBtnText}>Copy tin tổng kết gửi nhóm</Text>
          </TouchableOpacity>
        )}
        {!!flash && <Text style={styles.flash}>{flash}</Text>}
        {!!err && <Text style={styles.error}>{(err as Error).message}</Text>}
      </ScrollView>

      {data.counts.pending > 0 && (
        <View style={styles.footer}>
          <TouchableOpacity
            style={[styles.cta, (data.counts.unsorted > 0 || apply.isPending) && { opacity: 0.5 }]}
            disabled={data.counts.unsorted > 0 || apply.isPending}
            onPress={() => apply.mutate()}
          >
            <Text style={styles.ctaText}>
              {apply.isPending
                ? 'Đang cập nhật…'
                : data.counts.unsorted > 0
                  ? `Còn ${data.counts.unsorted} lô ảnh chưa rõ bước`
                  : 'Xong · cập nhật app'}
            </Text>
          </TouchableOpacity>
        </View>
      )}

      <Modal visible={!!picker} animationType="slide" transparent onRequestClose={() => setPicker(null)}>
        <View style={styles.modalBg}>
          <View style={styles.modal}>
            <View style={styles.rowBetween}>
              <Text style={styles.cardTitle}>{picker?.mode === 'plan' ? 'Thêm việc vào danh sách' : 'Chọn bước cho ảnh'}</Text>
              <TouchableOpacity hitSlop={10} onPress={() => setPicker(null)}>
                <Feather name="x" size={20} color={colors.text} />
              </TouchableOpacity>
            </View>
            {picker?.mode === 'item' && data.plan.items.length > 0 && (
              <View style={styles.chips}>
                {data.plan.items.map((p) => (
                  <TouchableOpacity key={p.stepId} style={styles.chip} onPress={() => onPick(p.stepId)}>
                    <Text style={styles.chipText} numberOfLines={1}>
                      {p.no}. {p.name}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            )}
            <TextInput style={styles.search} placeholder="Tìm bước…" value={search} onChangeText={setSearch} />
            <ScrollView style={{ maxHeight: 360 }}>
              {steps.map((s) => (
                <TouchableOpacity key={s.id} style={styles.stepRow} onPress={() => onPick(s.id)}>
                  <Text style={styles.stepCode}>{s.phaseCode}</Text>
                  <Text style={styles.stepName}>{s.name}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  card: { backgroundColor: colors.card, borderRadius: 12, borderWidth: 1, borderColor: colors.border, padding: 14, marginTop: 12 },
  cardTitle: { fontSize: 14, fontWeight: '700', color: colors.text },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 },
  badge: { fontSize: 11, color: colors.textMuted, backgroundColor: colors.bg, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999 },
  body: { fontSize: 13, color: colors.text },
  muted: { fontSize: 12, color: colors.textMuted },
  note: { fontSize: 11, color: colors.textMuted, marginTop: 8 },
  planRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: colors.border },
  planNo: { width: 24, height: 24, borderRadius: 12, backgroundColor: colors.primaryLight, color: colors.primary, textAlign: 'center', lineHeight: 24, fontWeight: '800', fontSize: 13 },
  planName: { flex: 1, fontSize: 13, color: colors.text },
  section: { fontSize: 13, fontWeight: '800', color: colors.text, marginTop: 18, marginBottom: 6 },
  item: { backgroundColor: colors.card, borderRadius: 12, borderWidth: 1, borderColor: colors.border, padding: 12, marginBottom: 8 },
  itemWarn: { borderColor: '#FCD34D', backgroundColor: '#FFFBEB' },
  itemHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  sender: { fontSize: 12, fontWeight: '700', color: colors.text },
  cmd: { fontSize: 12, color: colors.primary, fontWeight: '700' },
  thumb: { width: 72, height: 72, borderRadius: 8, marginRight: 6, backgroundColor: colors.bg },
  thumbEmpty: { alignItems: 'center', justifyContent: 'center' },
  thumbText: { fontSize: 10, color: colors.textMuted, marginTop: 2 },
  target: { fontSize: 13, color: colors.text, marginTop: 8, fontWeight: '600' },
  itemNote: { fontSize: 12, color: colors.textMuted, marginTop: 6 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10 },
  smallBtn: { paddingHorizontal: 10, paddingVertical: 7, borderRadius: 8, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card },
  smallBtnPrimary: { backgroundColor: colors.primary, borderColor: colors.primary },
  smallBtnText: { fontSize: 12, fontWeight: '600', color: colors.text },
  flash: { fontSize: 13, color: colors.success, marginTop: 12 },
  error: { fontSize: 13, color: colors.danger, marginTop: 12 },
  footer: { padding: 16, borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.card },
  cta: { backgroundColor: colors.primary, borderRadius: 12, paddingVertical: 14, alignItems: 'center' },
  ctaText: { color: '#fff', fontWeight: '800', fontSize: 15 },
  modalBg: { flex: 1, backgroundColor: 'rgba(0,0,0,0.35)', justifyContent: 'flex-end' },
  modal: { backgroundColor: colors.card, borderTopLeftRadius: 16, borderTopRightRadius: 16, padding: 16, paddingBottom: 28, maxWidth: 520, width: '100%', alignSelf: 'center' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginVertical: 8 },
  chip: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, borderWidth: 1, borderColor: colors.primary, backgroundColor: colors.primaryLight, maxWidth: '100%' },
  chipText: { fontSize: 12, color: colors.text },
  search: { borderWidth: 1, borderColor: colors.border, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8, fontSize: 14, marginVertical: 8 },
  stepRow: { flexDirection: 'row', gap: 8, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.border },
  stepCode: { fontSize: 12, fontWeight: '700', color: colors.textMuted, width: 44 },
  stepName: { flex: 1, fontSize: 13, color: colors.text },
});
