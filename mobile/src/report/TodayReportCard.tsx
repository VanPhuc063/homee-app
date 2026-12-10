import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { api } from '@/api/client';
import { Feather } from '@/components/Feather';
import { colors } from '@/theme';
import type { ProjectRole, ReportChannelInfo, ZaloDay } from '@/types';
import { useReportMonth } from './ReportCalendar';

const fmt = (d: string) => `${d.slice(8)}/${d.slice(5, 7)}`;

/**
 * R1 trên tab Báo cáo › Hằng ngày: thầu thấy "Hôm nay chưa báo cáo" + Báo cáo ngay / Hôm nay nghỉ;
 * công trình gắn Zalo thì thấy số mục ảnh Zalo chờ xếp; chủ nhà duyệt đơn xin nghỉ.
 */
export function TodayReportCard({ projectId, role }: { projectId: string; role: ProjectRole | undefined }) {
  const router = useRouter();
  const qc = useQueryClient();
  const [offOpen, setOffOpen] = useState(false);
  const [reason, setReason] = useState('');
  const today = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
  const { data: month, refetch } = useReportMonth(projectId, today.slice(0, 7));
  const isContractor = role === 'MAIN_CONTRACTOR';
  const isOwner = role === 'OWNER';
  const { data: channel } = useQuery({
    queryKey: ['report-channel', projectId],
    queryFn: () => api<ReportChannelInfo>(`/projects/${projectId}/report-channel`),
    enabled: isContractor || isOwner,
  });
  const linked = !!channel?.linked;
  const { data: zaloDay } = useQuery({
    queryKey: ['zalo-day', projectId, today],
    queryFn: () => api<ZaloDay>(`/projects/${projectId}/zalo-day?date=${today}`),
    enabled: linked && (isContractor || isOwner),
  });

  const off = useMutation({
    mutationFn: () => api(`/projects/${projectId}/report-days/${today}/off`, { method: 'POST', body: { reason } }),
    onSuccess: () => {
      setOffOpen(false);
      setReason('');
      refetch();
    },
  });
  const decide = useMutation({
    mutationFn: ({ date, approve }: { date: string; approve: boolean }) =>
      api(`/projects/${projectId}/report-days/${date}/off/decide`, { method: 'POST', body: { approve } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['report-calendar', projectId] }),
  });

  const day = month?.days.find((d) => d.date === today);
  const notReported = day && (day.status === 'TODAY' || day.status === 'MISSED');
  const offRequests = (month?.days ?? []).filter((d) => d.offStatus === 'REQUESTED');
  const pendingZalo = zaloDay?.counts.pending ?? 0;

  if (!isContractor && !isOwner) return null;
  if (!(isContractor && notReported) && !(linked && pendingZalo) && !(isOwner && offRequests.length) && !(isOwner && day?.status === 'MISSED')) {
    return null;
  }

  return (
    <View style={{ gap: 8, marginBottom: 8 }}>
      {isContractor && notReported && (
        <View style={[styles.card, day!.status === 'MISSED' ? styles.cardDanger : styles.cardWarn]}>
          <View style={styles.row}>
            <Feather name="alert-circle" size={18} color={day!.status === 'MISSED' ? colors.danger : colors.warning} />
            <Text style={styles.title}>
              {day!.offStatus === 'REQUESTED'
                ? 'Đã xin nghỉ hôm nay — chờ chủ nhà duyệt'
                : day!.status === 'MISSED'
                  ? 'Hôm nay không có báo cáo ✕'
                  : 'Hôm nay chưa báo cáo'}
            </Text>
          </View>
          {day!.offStatus !== 'REQUESTED' && (
            <Text style={styles.body}>Cần ít nhất 1 ảnh báo cáo bước (app hoặc Zalo). 21:00 vẫn trống sẽ đánh ✕ và báo chủ nhà.</Text>
          )}
          {offOpen ? (
            <View style={{ marginTop: 8 }}>
              <TextInput style={styles.input} placeholder="Lý do nghỉ (mưa, chờ vật tư…)" value={reason} onChangeText={setReason} />
              <View style={styles.row}>
                <TouchableOpacity style={[styles.btn, styles.btnPrimary]} disabled={!reason.trim() || off.isPending} onPress={() => off.mutate()}>
                  <Text style={styles.btnPrimaryText}>Gửi chủ nhà</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.btn} onPress={() => setOffOpen(false)}>
                  <Text style={styles.btnText}>Huỷ</Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : (
            day!.offStatus !== 'REQUESTED' && (
              <View style={styles.row}>
                <TouchableOpacity style={[styles.btn, styles.btnPrimary]} onPress={() => router.push(linked ? `/zalo-day/${projectId}` : `/project/${projectId}/progress`)}>
                  <Text style={styles.btnPrimaryText}>Báo cáo ngay</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.btn} onPress={() => setOffOpen(true)}>
                  <Text style={styles.btnText}>Hôm nay nghỉ</Text>
                </TouchableOpacity>
              </View>
            )
          )}
          {!!off.error && <Text style={styles.error}>{(off.error as Error).message}</Text>}
        </View>
      )}

      {isOwner && day?.status === 'MISSED' && day.offStatus !== 'REQUESTED' && (
        <View style={[styles.card, styles.cardDanger]}>
          <Text style={styles.title}>Hôm nay thầu không báo cáo ✕</Text>
        </View>
      )}

      {linked && pendingZalo > 0 && (
        <TouchableOpacity style={styles.card} onPress={() => router.push(`/zalo-day/${projectId}`)}>
          <View style={styles.row}>
            <Feather name="message-circle" size={18} color={colors.primary} />
            <Text style={[styles.title, { flex: 1 }]}>Cập nhật từ Zalo · {pendingZalo} mục chờ xếp</Text>
            <Feather name="chevron-right" size={18} color={colors.textMuted} />
          </View>
          {!!zaloDay?.counts.unsorted && <Text style={styles.body}>{zaloDay.counts.unsorted} lô ảnh chưa rõ bước.</Text>}
        </TouchableOpacity>
      )}

      {isOwner &&
        offRequests.map((d) => (
          <View key={d.date} style={[styles.card, styles.cardWarn]}>
            <Text style={styles.title}>Thầu xin nghỉ ngày {fmt(d.date)}</Text>
            <Text style={styles.body}>Lý do: {d.offReason}</Text>
            <View style={styles.row}>
              <TouchableOpacity style={[styles.btn, styles.btnPrimary]} onPress={() => decide.mutate({ date: d.date, approve: true })} disabled={decide.isPending}>
                <Text style={styles.btnPrimaryText}>Đồng ý (không tính ✕)</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.btn} onPress={() => decide.mutate({ date: d.date, approve: false })} disabled={decide.isPending}>
                <Text style={styles.btnText}>Không đồng ý</Text>
              </TouchableOpacity>
            </View>
          </View>
        ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.card, borderRadius: 12, borderWidth: 1, borderColor: colors.border, padding: 12 },
  cardWarn: { borderColor: '#FCD34D', backgroundColor: '#FFFBEB' },
  cardDanger: { borderColor: '#FCA5A5', backgroundColor: '#FEF2F2' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 6, flexWrap: 'wrap' },
  title: { fontSize: 14, fontWeight: '700', color: colors.text },
  body: { fontSize: 12, color: colors.textMuted, marginTop: 4, lineHeight: 17 },
  input: { borderWidth: 1, borderColor: colors.border, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8, fontSize: 14, backgroundColor: '#fff' },
  btn: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card },
  btnText: { fontSize: 13, fontWeight: '600', color: colors.text },
  btnPrimary: { backgroundColor: colors.primary, borderColor: colors.primary },
  btnPrimaryText: { fontSize: 13, fontWeight: '700', color: '#fff' },
  error: { color: colors.danger, fontSize: 12, marginTop: 6 },
});
