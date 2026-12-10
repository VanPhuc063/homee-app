import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { api } from '@/api/client';
import { Feather } from '@/components/Feather';
import { ErrorView, LoadingView, usePullToRefresh } from '@/components/StateViews';
import { copyText } from '@/report/copyText';
import { useAuth } from '@/store/auth';
import { colors } from '@/theme';
import type { Project, ReportChannelInfo } from '@/types';

const DRIVE_TEXT: Record<string, { label: string; color: string }> = {
  ok: { label: 'Bot đang lưu ảnh vào Drive chủ nhà', color: colors.success },
  auth_lost: { label: 'Bot mất quyền Drive — chủ nhà cần kết nối lại', color: colors.danger },
  quota_full: { label: 'Drive chủ nhà đã đầy — ảnh Zalo chưa lưu được', color: colors.danger },
  file_deleted: { label: 'Thư mục ảnh Zalo bị xoá — bot đang tạo lại', color: colors.warning },
};

const roleLabel: Record<string, string> = {
  OWNER: 'Chủ nhà',
  MAIN_CONTRACTOR: 'Thầu chính',
  SUB_CONTRACTOR: 'Thầu phụ',
  SUPERVISOR: 'Giám sát',
};

/** Z2 — chọn báo cáo trong app hay qua nhóm Zalo; gắn nhóm bằng mã công trình. */
export default function ReportChannelScreen() {
  const { projectId } = useLocalSearchParams<{ projectId: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const user = useAuth((s) => s.user);
  const [copied, setCopied] = useState(false);
  const [mapping, setMapping] = useState<string | null>(null);

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['report-channel', projectId],
    queryFn: () => api<ReportChannelInfo>(`/projects/${projectId}/report-channel`),
    enabled: !!projectId,
  });
  const { data: projects } = useQuery({ queryKey: ['projects'], queryFn: () => api<Project[]>('/projects') });
  const project = projects?.find((p) => p.id === projectId);
  const myRole = project?.members.find((m) => m.userId === user?.id)?.role;
  const canEdit = myRole === 'MAIN_CONTRACTOR' || myRole === 'OWNER';
  const { refreshing, onRefresh } = usePullToRefresh(refetch);

  const update = (d: ReportChannelInfo) => qc.setQueryData(['report-channel', projectId], d);
  const setChannel = useMutation({
    mutationFn: (channel: 'APP' | 'ZALO') =>
      api<ReportChannelInfo>(`/projects/${projectId}/report-channel`, { method: 'PUT', body: { channel } }),
    onSuccess: update,
  });
  const confirm = useMutation({
    mutationFn: (accept: boolean) =>
      api<ReportChannelInfo>(`/projects/${projectId}/report-channel/confirm`, { method: 'POST', body: { accept } }),
    onSuccess: update,
  });
  const unlink = useMutation({
    mutationFn: () => api<ReportChannelInfo>(`/projects/${projectId}/report-channel/unlink`, { method: 'POST' }),
    onSuccess: update,
  });
  const resync = useMutation({
    mutationFn: () => api<{ ok: boolean; error?: string }>(`/projects/${projectId}/report-channel/drive-sync`, { method: 'POST' }),
    onSettled: () => refetch(),
  });
  const mapSender = useMutation({
    mutationFn: ({ uid, userId }: { uid: string; userId: string | null }) =>
      api(`/projects/${projectId}/zalo-senders/${encodeURIComponent(uid)}`, { method: 'PUT', body: { userId } }),
    onSuccess: () => {
      setMapping(null);
      refetch();
    },
  });

  if (isLoading) return <LoadingView fullScreen />;
  if (isError || !data) return <ErrorView error={error} onRetry={refetch} />;

  const zalo = data.channel === 'ZALO';
  const drive = data.drive.botStatus ? DRIVE_TEXT[data.drive.botStatus] : null;
  const err = setChannel.error ?? confirm.error ?? unlink.error ?? mapSender.error;

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={{ padding: 16, paddingBottom: 40 }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
    >
      <Text style={styles.lead}>Thầu báo cáo hằng ngày bằng cách nào?</Text>
      {(['APP', 'ZALO'] as const).map((c) => {
        const on = data.channel === c;
        return (
          <TouchableOpacity
            key={c}
            style={[styles.option, on && styles.optionOn]}
            disabled={!canEdit || setChannel.isPending}
            onPress={() => setChannel.mutate(c)}
          >
            <Feather name={c === 'APP' ? 'smartphone' : 'message-circle'} size={20} color={on ? colors.primary : colors.textMuted} />
            <View style={{ flex: 1 }}>
              <Text style={styles.optionTitle}>{c === 'APP' ? 'Báo cáo trong app' : 'Báo cáo qua nhóm Zalo'}</Text>
              <Text style={styles.muted}>
                {c === 'APP'
                  ? 'Thầu chụp ảnh từng bước ngay trong app.'
                  : 'Thợ gửi ảnh vào nhóm Zalo và gõ số việc. Thợ không cần cài app.'}
              </Text>
            </View>
            <View style={[styles.radio, on && styles.radioOn]}>{on && <View style={styles.radioDot} />}</View>
          </TouchableOpacity>
        );
      })}

      {zalo && (
        <>
          {data.pending && (
            <View style={[styles.card, styles.cardWarn]}>
              <Text style={styles.cardTitle}>Nhóm Zalo xin gắn công trình</Text>
              <Text style={styles.body}>
                Nhóm <Text style={styles.bold}>{data.pending.groupName}</Text> vừa gửi mã
                {data.pending.linkedBy ? ` (người gửi: ${data.pending.linkedBy})` : ''}. Đúng nhóm của công trình này thì bấm Xác nhận.
              </Text>
              {canEdit && (
                <View style={styles.row}>
                  <TouchableOpacity style={[styles.btn, styles.btnPrimary]} onPress={() => confirm.mutate(true)} disabled={confirm.isPending}>
                    <Text style={styles.btnPrimaryText}>Xác nhận</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={styles.btn} onPress={() => confirm.mutate(false)} disabled={confirm.isPending}>
                    <Text style={styles.btnText}>Không phải</Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>
          )}

          {data.linked ? (
            <View style={styles.card}>
              <View style={styles.row}>
                <Feather name="check-circle" size={18} color={colors.success} />
                <Text style={[styles.cardTitle, { marginBottom: 0, flex: 1 }]}>Bot đã vào nhóm</Text>
              </View>
              <Text style={styles.body}>
                Nhóm <Text style={styles.bold}>{data.linked.groupName}</Text>. Ảnh thợ gửi vào nhóm sẽ về app, mở "Cập nhật từ Zalo" để xếp vào bước.
              </Text>
              <View style={styles.row}>
                <TouchableOpacity style={[styles.btn, styles.btnPrimary]} onPress={() => router.push(`/zalo-day/${projectId}`)}>
                  <Text style={styles.btnPrimaryText}>Cập nhật từ Zalo</Text>
                </TouchableOpacity>
                {canEdit && (
                  <TouchableOpacity style={styles.btn} onPress={() => unlink.mutate()} disabled={unlink.isPending}>
                    <Text style={styles.btnText}>Bỏ gắn nhóm</Text>
                  </TouchableOpacity>
                )}
              </View>
            </View>
          ) : (
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Kết nối nhóm Zalo công trình</Text>
              <Text style={styles.stepLine}>1. Thêm tài khoản bot Nhật Ký An Cư vào nhóm Zalo của công trình.</Text>
              <Text style={styles.stepLine}>2. Gửi mã dưới đây vào nhóm:</Text>
              <TouchableOpacity
                style={styles.codeBox}
                onPress={async () => {
                  if (!data.code) return;
                  const r = await copyText(data.code);
                  setCopied(r !== 'failed');
                }}
              >
                <Text style={styles.code}>{data.code ?? '—'}</Text>
                <Text style={styles.codeHint}>{copied ? 'Đã copy' : 'Chạm để copy'}</Text>
              </TouchableOpacity>
              <Text style={styles.stepLine}>3. Bot nhận mã, app hiện nhóm để bạn bấm Xác nhận.</Text>
              <Text style={styles.note}>Bot chỉ nghe, không gửi tin vào nhóm. Tin tổng kết và danh sách việc thầu copy từ app rồi dán vào nhóm.</Text>
              {!data.botConfigured && <Text style={[styles.note, { color: colors.warning }]}>Máy chủ chưa cấu hình địa chỉ bot, liên hệ quản trị.</Text>}
            </View>
          )}

          {data.linked && (
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Google Drive của chủ nhà</Text>
              {drive ? (
                <Text style={[styles.body, { color: drive.color, fontWeight: '600' }]}>{drive.label}</Text>
              ) : (
                <Text style={styles.body}>Chưa có báo cáo trạng thái từ bot.</Text>
              )}
              {!!data.drive.botDetail && <Text style={styles.muted}>{data.drive.botDetail}</Text>}
              {!data.drive.hasAccount && <Text style={[styles.body, { color: colors.warning }]}>Chủ nhà chưa kết nối Google Drive cho công trình.</Text>}
              {data.drive.syncError ? (
                <Text style={[styles.muted, { color: colors.danger }]}>Chưa gửi được quyền Drive cho bot: {data.drive.syncError}</Text>
              ) : data.drive.syncedAt ? (
                <Text style={styles.muted}>Đã gửi quyền Drive cho bot lúc {new Date(data.drive.syncedAt).toLocaleString('vi-VN')}</Text>
              ) : null}
              {canEdit && (
                <TouchableOpacity style={[styles.btn, { alignSelf: 'flex-start', marginTop: 8 }]} onPress={() => resync.mutate()} disabled={resync.isPending}>
                  <Text style={styles.btnText}>{resync.isPending ? 'Đang gửi…' : 'Gửi lại quyền Drive cho bot'}</Text>
                </TouchableOpacity>
              )}
            </View>
          )}

          {data.linked && data.senders.length > 0 && (
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Người gửi trong nhóm</Text>
              <Text style={styles.muted}>Gắn tên Zalo với thành viên. Ảnh chủ nhà gửi không tính là báo cáo của thầu.</Text>
              {data.senders.map((s) => {
                const member = project?.members.find((m) => m.userId === s.userId);
                return (
                  <View key={s.uid}>
                    <TouchableOpacity style={styles.senderRow} disabled={!canEdit} onPress={() => setMapping(mapping === s.uid ? null : s.uid)}>
                      <Text style={styles.body}>{s.name}</Text>
                      <Text style={[styles.muted, { marginTop: 0 }]}>
                        {member ? `${member.user.name} · ${roleLabel[member.role] ?? member.role}` : 'Thợ / chưa gắn'}
                      </Text>
                    </TouchableOpacity>
                    {mapping === s.uid && (
                      <View style={styles.chips}>
                        <TouchableOpacity style={styles.chip} onPress={() => mapSender.mutate({ uid: s.uid, userId: null })}>
                          <Text style={styles.chipText}>Thợ (không gắn)</Text>
                        </TouchableOpacity>
                        {project?.members.map((m) => (
                          <TouchableOpacity key={m.userId} style={[styles.chip, m.userId === s.userId && styles.chipOn]} onPress={() => mapSender.mutate({ uid: s.uid, userId: m.userId })}>
                            <Text style={styles.chipText}>
                              {m.user.name} · {roleLabel[m.role] ?? m.role}
                            </Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                    )}
                  </View>
                );
              })}
            </View>
          )}
        </>
      )}
      {!!err && <Text style={styles.error}>{(err as Error).message}</Text>}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  lead: { fontSize: 15, fontWeight: '700', color: colors.text, marginBottom: 10 },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.card,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 14,
    marginBottom: 10,
  },
  optionOn: { borderColor: colors.primary, backgroundColor: colors.primaryLight },
  optionTitle: { fontSize: 14, fontWeight: '700', color: colors.text },
  radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  radioOn: { borderColor: colors.primary },
  radioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.primary },
  card: { backgroundColor: colors.card, borderRadius: 12, borderWidth: 1, borderColor: colors.border, padding: 14, marginTop: 6, marginBottom: 6 },
  cardWarn: { borderColor: '#FCD34D', backgroundColor: '#FFFBEB' },
  cardTitle: { fontSize: 14, fontWeight: '700', color: colors.text, marginBottom: 6 },
  body: { fontSize: 13, color: colors.text, lineHeight: 19, marginTop: 4 },
  bold: { fontWeight: '700' },
  muted: { fontSize: 12, color: colors.textMuted, marginTop: 2, lineHeight: 17 },
  note: { fontSize: 11, color: colors.textMuted, marginTop: 10, lineHeight: 16 },
  stepLine: { fontSize: 13, color: colors.text, lineHeight: 20, marginTop: 4 },
  codeBox: { alignItems: 'center', backgroundColor: colors.primaryLight, borderRadius: 10, paddingVertical: 12, marginVertical: 8, borderWidth: 1, borderColor: colors.primary, borderStyle: 'dashed' },
  code: { fontSize: 24, fontWeight: '800', color: colors.primary, letterSpacing: 2 },
  codeHint: { fontSize: 11, color: colors.textMuted, marginTop: 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10 },
  btn: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: 10, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card },
  btnText: { fontSize: 13, fontWeight: '600', color: colors.text },
  btnPrimary: { backgroundColor: colors.primary, borderColor: colors.primary },
  btnPrimaryText: { fontSize: 13, fontWeight: '700', color: '#fff' },
  senderRow: { paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: colors.border },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingVertical: 8 },
  chip: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, borderWidth: 1, borderColor: colors.border },
  chipOn: { borderColor: colors.primary, backgroundColor: colors.primaryLight },
  chipText: { fontSize: 12, color: colors.text },
  error: { color: colors.danger, fontSize: 13, marginTop: 10 },
});
