import { useMutation, useQuery } from '@tanstack/react-query';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Linking, RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { api } from '@/api/client';
import { Feather } from '@/components/Feather';
import { ErrorView, LoadingView, usePullToRefresh } from '@/components/StateViews';
import { connectDriveFlow } from '@/googleDrive';
import { colors } from '@/theme';
import type { DriveFileKind, ProjectDrive } from '@/types';

const KIND: Record<DriveFileKind, { label: string; icon: 'image' | 'video' | 'message-circle' | 'home' | 'file-text' | 'users' }> = {
  STEP_PHOTO: { label: 'Ảnh báo cáo bước', icon: 'image' },
  STEP_VIDEO: { label: 'Video báo cáo bước', icon: 'video' },
  ZALO: { label: 'Ảnh Zalo', icon: 'message-circle' },
  OWNER: { label: 'Ảnh chủ nhà', icon: 'home' },
  INVOICE: { label: 'Hoá đơn vật tư', icon: 'file-text' },
  CLIP: { label: 'Clip kiểm tra vật tư', icon: 'video' },
  LABOR: { label: 'Ảnh chấm công', icon: 'users' },
};

const BOT_STATUS: Record<string, string> = {
  ok: 'Bot Zalo đang lưu ảnh vào Drive bình thường',
  auth_lost: 'Bot Zalo mất quyền Drive — gửi lại quyền ở "Cách báo cáo hằng ngày"',
  quota_full: 'Drive đầy — bot Zalo không lưu được ảnh mới',
  file_deleted: 'Có file bot đã lưu bị xoá trên Drive',
};

const gb = (b: number) => `${(b / 1024 ** 3).toFixed(b < 10 * 1024 ** 3 ? 1 : 0)} GB`;
const when = (iso: string) =>
  new Date(iso).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' });

/**
 * V5 — Google Drive của chủ nhà: mọi ảnh, video, clip, hoá đơn của công trình lưu ở đây. Hiện tài
 * khoản, dung lượng, tình trạng quyền, cây thư mục, file tải lên gần đây và kiểm tra file đã bị xoá.
 */
export default function ProjectDriveScreen() {
  const { projectId } = useLocalSearchParams<{ projectId: string }>();
  const [missing, setMissing] = useState<Set<string> | null>(null);
  const { data: d, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['project-drive', projectId],
    queryFn: () => api<ProjectDrive>(`/projects/${projectId}/drive`),
    enabled: !!projectId,
  });
  const { refreshing, onRefresh } = usePullToRefresh(refetch);
  const check = useMutation({
    mutationFn: () => api<{ checked: number; missing: string[] }>(`/projects/${projectId}/drive/check`, { method: 'POST' }),
    onSuccess: (r) => setMissing(new Set(r.missing)),
  });
  const reconnect = useMutation({
    mutationFn: () => connectDriveFlow(d?.email ?? undefined),
    onSuccess: () => refetch(),
  });

  if (isLoading) return <LoadingView />;
  if (isError || !d) return <ErrorView error={error} onRetry={refetch} />;

  const pct = d.quota?.limit ? Math.min(100, Math.round((d.quota.usage / d.quota.limit) * 100)) : null;
  const bad = d.status === 'AUTH_LOST' || d.status === 'FULL';

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={{ padding: 16, paddingBottom: 48 }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
    >
      <View style={[styles.card, bad && styles.cardBad]}>
        <View style={styles.accountRow}>
          <View style={styles.driveIcon}>
            <Feather name="hard-drive" size={20} color="#1A73E8" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.email}>{d.email ?? 'Chưa kết nối Google Drive'}</Text>
            <Text style={[styles.status, { color: bad ? colors.danger : d.connected ? colors.primary : colors.textMuted }]}>
              {d.status === 'OK'
                ? 'Đang lưu bình thường'
                : d.status === 'FULL'
                  ? 'Drive đã đầy — ảnh, clip mới không lưu được'
                  : d.status === 'AUTH_LOST'
                    ? 'Mất quyền truy cập Drive'
                    : 'Chủ nhà chưa chọn Drive cho công trình'}
            </Text>
          </View>
        </View>
        {d.status === 'AUTH_LOST' && !!d.quotaError && <Text style={styles.errText}>{d.quotaError}</Text>}
        {pct !== null && (
          <>
            <View style={styles.bar}>
              <View style={[styles.barFill, { width: `${pct}%`, backgroundColor: pct >= 90 ? colors.danger : '#1A73E8' }]} />
            </View>
            <Text style={styles.quota}>
              Đã dùng {gb(d.quota!.usage)} / {gb(d.quota!.limit!)} ({pct}%)
            </Text>
          </>
        )}
        {d.quota && !d.quota.limit && <Text style={styles.quota}>Đã dùng {gb(d.quota.usage)} (không giới hạn)</Text>}
        {d.canManage && d.connected && bad && (
          <TouchableOpacity style={styles.primary} disabled={reconnect.isPending} onPress={() => reconnect.mutate()}>
            {reconnect.isPending ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryText}>Kết nối lại Drive</Text>}
          </TouchableOpacity>
        )}
        {!d.canManage && bad && <Text style={styles.muted}>Báo chủ nhà kết nối lại Drive hoặc dọn bớt dung lượng.</Text>}
      </View>

      {d.bot && (
        <View style={styles.botRow}>
          <Feather name="message-circle" size={15} color="#0068FF" />
          <Text style={styles.botText}>{BOT_STATUS[d.bot.status ?? ''] ?? 'Bot Zalo chưa báo trạng thái Drive'}</Text>
        </View>
      )}

      <Text style={styles.section}>Thư mục trên Drive</Text>
      <View style={styles.card}>
        <Text style={styles.tree}>📁 {d.rootFolder}</Text>
        <Text style={[styles.tree, { paddingLeft: 16 }]}>📁 {d.projectName}</Text>
        {d.folders.map((f) => (
          <Text key={f} style={[styles.tree, styles.treeLeaf]}>
            📁 {f}
          </Text>
        ))}
      </View>

      <Text style={styles.section}>Đã lưu</Text>
      <View style={styles.counts}>
        <Count n={d.counts.stepFiles} label="Ảnh/video bước" />
        <Count n={d.counts.zaloFiles} label="Ảnh Zalo" />
        <Count n={d.counts.invoices} label="Hoá đơn" />
        <Count n={d.counts.clips} label="Clip vật tư" />
        <Count n={d.counts.laborFiles} label="Ảnh chấm công" />
      </View>

      <View style={styles.recentHead}>
        <Text style={[styles.section, { marginTop: 0, marginBottom: 0 }]}>Tải lên gần đây</Text>
        {d.connected && (
          <TouchableOpacity disabled={check.isPending} onPress={() => check.mutate()}>
            {check.isPending ? <ActivityIndicator color={colors.primary} /> : <Text style={styles.link}>Kiểm tra file trên Drive</Text>}
          </TouchableOpacity>
        )}
      </View>
      {missing && (
        <Text style={[styles.muted, missing.size > 0 && { color: colors.danger }]}>
          {missing.size ? `${missing.size} file đã bị xoá trên Drive.` : 'Các file gần đây vẫn còn trên Drive.'}
        </Text>
      )}
      {check.isError && <Text style={styles.errText}>{(check.error as Error).message}</Text>}
      {d.recent.length === 0 && <Text style={styles.muted}>Chưa có file nào.</Text>}
      {d.recent.map((r, i) => {
        const gone = missing?.has(r.fileId);
        const k = KIND[r.kind];
        return (
          <TouchableOpacity
            key={`${r.fileId}-${i}`}
            style={styles.fileRow}
            disabled={gone || r.fileId.startsWith('http')}
            onPress={() => Linking.openURL(`https://drive.google.com/file/d/${r.fileId}/view`)}
          >
            <Feather name={k.icon} size={16} color={gone ? colors.danger : colors.textMuted} />
            <View style={{ flex: 1 }}>
              <Text style={styles.fileLabel} numberOfLines={1}>
                {k.label} · {r.label}
              </Text>
              <Text style={[styles.fileMeta, gone && { color: colors.danger }]}>
                {gone ? 'File đã bị xoá trên Drive' : `${r.by} · ${when(r.at)}`}
              </Text>
            </View>
          </TouchableOpacity>
        );
      })}

      <Text style={styles.note}>
        Chủ nhà, thầu, đội trưởng đều gửi được ảnh/clip lên Drive này. Chỉ chủ nhà xoá file và ngắt kết nối được (Cài đặt →
        Google Drive). App chỉ xin quyền drive.file: chỉ đọc/ghi file do app và bot tạo, không xem được file khác của chủ nhà.
      </Text>
    </ScrollView>
  );
}

function Count({ n, label }: { n: number; label: string }) {
  return (
    <View style={styles.count}>
      <Text style={styles.countN}>{n}</Text>
      <Text style={styles.countLabel}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  card: { backgroundColor: colors.card, borderRadius: 12, borderWidth: 1, borderColor: colors.border, padding: 14 },
  cardBad: { borderColor: '#FCA5A5', backgroundColor: '#FEF2F2' },
  accountRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  driveIcon: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#E8F0FE', alignItems: 'center', justifyContent: 'center' },
  email: { fontSize: 15, fontWeight: '800', color: colors.text },
  status: { fontSize: 13, fontWeight: '600', marginTop: 2 },
  errText: { fontSize: 12, color: colors.danger, marginTop: 10 },
  bar: { height: 8, borderRadius: 4, backgroundColor: '#E5E7EB', marginTop: 14, overflow: 'hidden' },
  barFill: { height: 8, borderRadius: 4 },
  quota: { fontSize: 12, color: colors.textMuted, marginTop: 6 },
  primary: { backgroundColor: colors.primary, borderRadius: 10, paddingVertical: 12, alignItems: 'center', marginTop: 12 },
  primaryText: { color: '#fff', fontWeight: '800' },
  muted: { fontSize: 12, color: colors.textMuted, marginTop: 8 },
  botRow: { flexDirection: 'row', gap: 8, alignItems: 'center', marginTop: 10, paddingHorizontal: 4 },
  botText: { flex: 1, fontSize: 12, color: colors.text },
  section: { fontSize: 14, fontWeight: '800', color: colors.text, marginTop: 20, marginBottom: 8 },
  tree: { fontSize: 13, color: colors.text, paddingVertical: 3 },
  treeLeaf: { paddingLeft: 32, color: colors.textMuted },
  counts: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  count: {
    width: '31%',
    flexGrow: 1,
    backgroundColor: colors.card,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: 10,
    alignItems: 'center',
  },
  countN: { fontSize: 18, fontWeight: '800', color: colors.text },
  countLabel: { fontSize: 11, color: colors.textMuted, marginTop: 2, textAlign: 'center' },
  recentHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 20, marginBottom: 8 },
  link: { color: colors.primary, fontWeight: '700', fontSize: 13 },
  fileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.card,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 10,
    marginBottom: 6,
  },
  fileLabel: { fontSize: 13, fontWeight: '600', color: colors.text },
  fileMeta: { fontSize: 11, color: colors.textMuted, marginTop: 2 },
  note: { fontSize: 11, color: colors.textMuted, marginTop: 16, lineHeight: 16 },
});
