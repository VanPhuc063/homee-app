import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { api } from '@/api/client';
import { ErrorView, LoadingView } from '@/components/StateViews';
import { useAuth } from '@/store/auth';
import { colors, roleLabel } from '@/theme';
import type { Phase, PlanChangeRequest, Project } from '@/types';

/** Nhãn + màu chip loại thay đổi (mockup "Duyệt thay đổi"). */
const TYPE_META: Record<string, { label: string; fg: string; bg: string }> = {
  ADD_PHASE: { label: 'THÊM HẠNG MỤC CHÍNH', fg: '#1D4ED8', bg: '#DBEAFE' },
  ADD_STEP: { label: 'THÊM BƯỚC NHỎ', fg: '#15803D', bg: '#DCFCE7' },
  REMOVE_STEP: { label: 'BỎ BƯỚC NHỎ', fg: '#B91C1C', bg: '#FEE2E2' },
  REMOVE_PHASE: { label: 'BỎ HẠNG MỤC', fg: '#B91C1C', bg: '#FEE2E2' },
  ADJUST_DURATION: { label: 'ĐỔI THỜI GIAN', fg: '#B45309', bg: '#FEF3C7' },
  REORDER_PHASES: { label: 'ĐỔI THỨ TỰ', fg: '#6D28D9', bg: '#EDE9FE' },
  IMPORT_SCHEDULE: { label: 'TIẾN ĐỘ MỚI', fg: '#6D28D9', bg: '#EDE9FE' },
};

/** Z1b — chia danh sách theo loại: thêm hạng mục chính / thêm bước nhỏ / bỏ bước / khác. */
const SECTIONS: { title: string; types: string[] }[] = [
  { title: 'Thêm hạng mục chính', types: ['ADD_PHASE'] },
  { title: 'Thêm bước nhỏ', types: ['ADD_STEP'] },
  { title: 'Bỏ bước / hạng mục', types: ['REMOVE_STEP', 'REMOVE_PHASE'] },
  { title: 'Thay đổi khác', types: ['ADJUST_DURATION', 'REORDER_PHASES', 'IMPORT_SCHEDULE'] },
];
const sectionOf = (type: string) => SECTIONS.findIndex((x) => x.types.includes(type));

const isCustom = (code: string) => code.startsWith('CUSTOM');
const fmtTime = (iso: string) => {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getHours())}:${p(d.getMinutes())} · ${p(d.getDate())}/${p(d.getMonth() + 1)}`;
};
const photoRule = (minPhotos?: number, requiresVideo?: boolean) =>
  [`Tối thiểu ${minPhotos ?? 1} ảnh`, requiresVideo ? 'bắt buộc quay video' : null].filter(Boolean).join(' · ');

/** Tiêu đề + các dòng chi tiết của 1 đề xuất, tra tên hạng mục/bước từ kế hoạch hiện tại. */
function describe(req: PlanChangeRequest, phases: Phase[]): { title: string; lines: string[] } {
  const p = req.payload;
  const phaseOf = (id: string) => phases.find((x) => x.id === id);
  const stepOf = (id: string) => {
    for (const ph of phases) {
      const s = ph.steps.find((x) => x.id === id);
      if (s) return { ph, s };
    }
    return null;
  };
  const phaseLabel = (ph?: Phase) => (ph ? (isCustom(ph.code) ? ph.name : `${ph.code} ${ph.name}`) : '');
  const noteLine = req.note ? [`Thầu ghi: ${req.note}`] : [];

  switch (req.type) {
    case 'ADD_PHASE': {
      const steps = (p.steps ?? []) as { name: string; minPhotos?: number; requiresVideo?: boolean }[];
      const lines: string[] = [];
      if (steps.length) lines.push(`${steps.length} bước nhỏ: ${steps.map((s) => s.name).join(' · ')}`);
      const minPhotos = steps.length ? Math.min(...steps.map((s) => s.minPhotos ?? 1)) : null;
      const meta = [
        p.plannedDurationDays ? `Dự kiến ${p.plannedDurationDays} ngày` : null,
        minPhotos ? `mỗi bước tối thiểu ${minPhotos} ảnh` : null,
      ].filter(Boolean);
      if (meta.length) lines.push(meta.join(' · '));
      return { title: p.code ? `${p.code}${p.name ? ` · ${p.name}` : ''}` : p.name, lines: [...lines, ...noteLine] };
    }
    case 'ADD_STEP': {
      const ph = phaseOf(p.phaseId);
      const code = ph && !isCustom(ph.code) ? `${ph.code}.${(ph.steps.length || 0) + 1} · ` : '';
      return {
        title: `${code}${p.name}`,
        lines: [`Thuộc ${phaseLabel(ph)}`, photoRule(p.minPhotos, p.requiresVideo), ...noteLine],
      };
    }
    case 'REMOVE_STEP': {
      const hit = stepOf(p.stepId);
      const code = hit && !isCustom(hit.ph.code) ? `${hit.ph.code}.${hit.s.order} · ` : '';
      return {
        title: `${code}${hit?.s.name ?? 'Bước đã xoá'}`,
        lines: [...(hit ? [`Thuộc ${phaseLabel(hit.ph)}`] : []), ...noteLine],
      };
    }
    case 'REMOVE_PHASE': {
      const ph = phaseOf(p.phaseId);
      return { title: ph ? phaseLabel(ph).replace(/^(\S+) /, '$1 · ') : 'Hạng mục đã xoá', lines: [`${ph?.steps.length ?? 0} bước nhỏ sẽ bị bỏ`, ...noteLine] };
    }
    case 'ADJUST_DURATION': {
      const ph = phaseOf(p.phaseId);
      return {
        title: ph ? phaseLabel(ph).replace(/^(\S+) /, '$1 · ') : 'Hạng mục',
        lines: [`${ph?.plannedDurationDays ?? '?'} ngày → ${p.plannedDurationDays} ngày`, ...noteLine],
      };
    }
    case 'REORDER_PHASES':
      return { title: 'Sắp xếp lại thứ tự hạng mục', lines: noteLine };
    case 'IMPORT_SCHEDULE':
      return { title: `Tiến độ từ file "${p.sourceFileName ?? 'đã tải lên'}"`, lines: ['Thay thế toàn bộ kế hoạch hiện tại', ...noteLine] };
    default:
      return { title: 'Thay đổi kế hoạch', lines: noteLine };
  }
}

/**
 * Duyệt thay đổi (mockup): các đề xuất thêm/bớt hạng mục, bước nhỏ do bên kia gửi — mỗi thẻ
 * Duyệt / Từ chối, hoặc "Duyệt tất cả" ở dưới.
 */
export default function PlanChangesReview() {
  const { projectId } = useLocalSearchParams<{ projectId: string }>();
  const qc = useQueryClient();
  const user = useAuth((s) => s.user);
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [rejectNote, setRejectNote] = useState('');

  const { data: projects } = useQuery({ queryKey: ['projects'], queryFn: () => api<Project[]>('/projects') });
  const myRole = projects?.find((p) => p.id === projectId)?.members.find((m) => m.userId === user?.id)?.role;
  const phasesQ = useQuery({
    queryKey: ['phases', projectId],
    queryFn: () => api<Phase[]>(`/projects/${projectId}/phases`),
    enabled: !!projectId,
  });
  const changesQ = useQuery({
    queryKey: ['plan-changes', projectId],
    queryFn: () => api<PlanChangeRequest[]>(`/projects/${projectId}/plan-changes`),
    enabled: !!projectId,
  });

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['phases', projectId] });
    qc.invalidateQueries({ queryKey: ['plan-changes', projectId] });
    qc.invalidateQueries({ queryKey: ['plan-options', projectId] });
    qc.invalidateQueries({ queryKey: ['projects'] });
  };
  const decide = useMutation({
    mutationFn: (d: { id: string; decision: 'APPROVED' | 'REJECTED'; note?: string }) =>
      api(`/plan-changes/${d.id}/decide`, { method: 'POST', body: { decision: d.decision, note: d.note } }),
    onSuccess: () => {
      setRejecting(null);
      setRejectNote('');
      refresh();
    },
    onError: (e) => Alert.alert('Lỗi', (e as Error).message),
  });
  // Duyệt lần lượt từng đề xuất (thứ tự cũ → mới) để kế hoạch áp dụng đúng trình tự bên kia gửi.
  const approveAll = useMutation({
    mutationFn: async (ids: string[]) => {
      for (const id of ids) await api(`/plan-changes/${id}/decide`, { method: 'POST', body: { decision: 'APPROVED' } });
    },
    onSettled: refresh,
    onError: (e) => Alert.alert('Chưa duyệt hết', (e as Error).message),
  });

  if (phasesQ.isError) return <ErrorView fullScreen error={phasesQ.error} onRetry={phasesQ.refetch} />;
  if (!phasesQ.data || !changesQ.data) return <LoadingView fullScreen />;

  const pending = changesQ.data
    .filter((r) => r.status === 'PROPOSED')
    .sort((a, b) => sectionOf(a.type) - sectionOf(b.type) || a.createdAt.localeCompare(b.createdAt));
  const mine = pending.filter((r) => r.targetApproverRole === myRole);
  const latest = pending[pending.length - 1];
  const sender = latest ? (latest.targetApproverRole === 'OWNER' ? 'Thầu' : 'Chủ nhà') : null;
  const busy = decide.isPending || approveAll.isPending;

  return (
    <View style={styles.container}>
      <Stack.Screen
        options={{
          headerTitle: () => (
            <View>
              <Text style={styles.hTitle}>Duyệt thay đổi</Text>
              {!!latest && <Text style={styles.hSub}>{`${sender} gửi lúc ${fmtTime(latest.createdAt)}`}</Text>}
            </View>
          ),
          headerRight: () =>
            myRole ? (
              <View style={styles.roleChip}>
                <Text style={styles.roleChipText}>{roleLabel[myRole] ?? myRole}</Text>
              </View>
            ) : null,
        }}
      />
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 24 }} keyboardShouldPersistTaps="handled">
        <View style={styles.notice}>
          <Text style={styles.noticeText}>
            Quý khách có thể thêm hoặc bớt các hạng mục trong Hợp Đồng. Hãy cùng đơn vị thi công làm kỹ các bước này để
            đảm bảo chuẩn trong việc báo cáo.
          </Text>
        </View>

        {pending.length === 0 && <Text style={styles.empty}>Không có thay đổi nào đang chờ duyệt.</Text>}

        {pending.map((req, idx) => {
          const sec = sectionOf(req.type);
          const header = idx === 0 || sectionOf(pending[idx - 1].type) !== sec;
          const count = pending.filter((r) => sectionOf(r.type) === sec).length;
          const meta = TYPE_META[req.type] ?? TYPE_META.REORDER_PHASES;
          const d = describe(req, phasesQ.data);
          const canDecide = req.targetApproverRole === myRole;
          const thisBusy = decide.isPending && decide.variables?.id === req.id;
          return (
            <View key={req.id}>
            {header && (
              <Text style={styles.section}>
                {SECTIONS[sec]?.title ?? 'Thay đổi khác'} ({count})
              </Text>
            )}
            <View style={styles.card}>
              <View style={styles.cardTop}>
                <View style={[styles.typeChip, { backgroundColor: meta.bg }]}>
                  <Text style={[styles.typeChipText, { color: meta.fg }]}>{meta.label}</Text>
                </View>
                <Text style={styles.waiting}>Chờ duyệt</Text>
              </View>
              <Text style={styles.cardTitle}>{d.title}</Text>
              {d.lines.filter(Boolean).map((l, i) => (
                <Text key={i} style={styles.cardLine}>
                  {l}
                </Text>
              ))}
              {canDecide ? (
                rejecting === req.id ? (
                  <View style={{ marginTop: 12 }}>
                    <TextInput
                      style={styles.input}
                      placeholder="Lý do từ chối (tuỳ chọn)"
                      placeholderTextColor={colors.textMuted}
                      value={rejectNote}
                      onChangeText={setRejectNote}
                      autoFocus
                    />
                    <View style={styles.btnRow}>
                      <TouchableOpacity style={[styles.btn, styles.btnGhost]} onPress={() => setRejecting(null)} disabled={busy}>
                        <Text style={styles.btnGhostText}>Huỷ</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[styles.btn, styles.btnDanger, busy && styles.dim]}
                        disabled={busy}
                        onPress={() => decide.mutate({ id: req.id, decision: 'REJECTED', note: rejectNote.trim() || undefined })}
                      >
                        {thisBusy ? <ActivityIndicator color="#fff" /> : <Text style={styles.btnText}>Gửi từ chối</Text>}
                      </TouchableOpacity>
                    </View>
                  </View>
                ) : (
                  <View style={styles.btnRow}>
                    <TouchableOpacity
                      style={[styles.btn, styles.btnPrimary, busy && styles.dim]}
                      disabled={busy}
                      onPress={() => decide.mutate({ id: req.id, decision: 'APPROVED' })}
                    >
                      {thisBusy ? <ActivityIndicator color="#fff" /> : <Text style={styles.btnText}>Duyệt</Text>}
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.btn, styles.btnReject, busy && styles.dim]}
                      disabled={busy}
                      onPress={() => {
                        setRejecting(req.id);
                        setRejectNote('');
                      }}
                    >
                      <Text style={styles.btnRejectText}>Từ chối</Text>
                    </TouchableOpacity>
                  </View>
                )
              ) : (
                <Text style={styles.waitOther}>
                  Đang chờ {req.targetApproverRole === 'OWNER' ? 'chủ nhà' : 'thầu chính'} duyệt
                </Text>
              )}
            </View>
            </View>
          );
        })}
      </ScrollView>

      {mine.length > 0 && (
        <View style={styles.footer}>
          <TouchableOpacity
            style={[styles.fBtn, styles.fApprove, busy && styles.dim]}
            disabled={busy}
            onPress={() =>
              Alert.alert('Duyệt tất cả?', `Áp dụng ${mine.length} thay đổi vào kế hoạch thi công.`, [
                { text: 'Huỷ', style: 'cancel' },
                {
                  text: 'Duyệt tất cả',
                  onPress: () => approveAll.mutate([...mine].sort((a, b) => a.createdAt.localeCompare(b.createdAt)).map((r) => r.id)),
                },
              ])
            }
          >
            {approveAll.isPending ? <ActivityIndicator color={colors.primary} /> : <Text style={styles.fApproveText}>Duyệt tất cả</Text>}
          </TouchableOpacity>
          <View style={[styles.fBtn, styles.fRemain]}>
            <Text style={styles.fRemainText}>Còn {mine.length} mục chưa duyệt</Text>
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { fontSize: 13, fontWeight: '800', color: colors.textMuted, marginTop: 14, marginBottom: 6, textTransform: 'none' },
  container: { flex: 1, backgroundColor: colors.bg },
  hTitle: { fontSize: 18, fontWeight: '800', color: colors.primary },
  hSub: { fontSize: 12, color: colors.textMuted, marginTop: 1 },
  roleChip: { backgroundColor: '#EFF6FF', borderRadius: 999, paddingHorizontal: 12, paddingVertical: 5, marginRight: 12 },
  roleChipText: { color: '#1D4ED8', fontWeight: '700', fontSize: 12 },
  notice: { backgroundColor: colors.primary, borderRadius: 12, padding: 14, marginBottom: 12 },
  noticeText: { color: '#fff', fontSize: 13, lineHeight: 19, fontWeight: '500' },
  empty: { textAlign: 'center', color: colors.textMuted, marginTop: 24 },
  card: {
    backgroundColor: '#fff',
    borderWidth: 1.5,
    borderColor: '#FDE68A',
    borderRadius: 14,
    padding: 14,
    marginBottom: 12,
  },
  cardTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  typeChip: { borderRadius: 6, paddingHorizontal: 8, paddingVertical: 3 },
  typeChipText: { fontSize: 11, fontWeight: '800', letterSpacing: 0.3 },
  waiting: { color: '#B45309', fontWeight: '700', fontSize: 12 },
  cardTitle: { fontSize: 17, fontWeight: '800', color: colors.text, marginBottom: 4 },
  cardLine: { fontSize: 13, color: colors.textMuted, lineHeight: 19 },
  btnRow: { flexDirection: 'row', gap: 10, marginTop: 12 },
  btn: { flex: 1, minHeight: 44, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  btnPrimary: { backgroundColor: colors.primary },
  btnText: { color: '#fff', fontWeight: '800', fontSize: 15 },
  btnReject: { backgroundColor: '#fff', borderWidth: 1, borderColor: '#FECACA' },
  btnRejectText: { color: colors.danger, fontWeight: '800', fontSize: 15 },
  btnDanger: { backgroundColor: colors.danger },
  btnGhost: { backgroundColor: '#fff', borderWidth: 1, borderColor: colors.border },
  btnGhostText: { color: colors.text, fontWeight: '700' },
  dim: { opacity: 0.55 },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: colors.text,
    backgroundColor: '#fff',
  },
  waitOther: { marginTop: 10, color: colors.textMuted, fontSize: 12, fontStyle: 'italic' },
  footer: {
    flexDirection: 'row',
    gap: 10,
    padding: 14,
    paddingBottom: 24,
    backgroundColor: '#fff',
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  fBtn: { flex: 1, minHeight: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  fApprove: { borderWidth: 1.5, borderColor: colors.primary, backgroundColor: '#fff' },
  fApproveText: { color: colors.primary, fontWeight: '800', fontSize: 15 },
  fRemain: { backgroundColor: '#9CA3AF' },
  fRemainText: { color: '#fff', fontWeight: '800', fontSize: 14 },
});
