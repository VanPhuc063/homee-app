import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { useGlobalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, RefreshControl, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { launchCamera } from '@/imagePicker';
import { api } from '@/api/client';
import { ErrorView, LoadingView, usePullToRefresh } from '@/components/StateViews';
import { runOrQueue } from '@/offline/uploadQueue';
import { useDriveErrorAlert } from '@/googleDrive';
import { DayStrip, isoDay } from '@/components/DayStrip';
import { Feather } from '@/components/Feather';
import { mediaThumbUrl } from '@/media';
import { ROLE_LABEL, tradeLabel } from '@/labor';
import { currentFix } from '@/location';
import { colors } from '@/theme';
import type { LaborDay, Workforce } from '@/types';

const MARK: Partial<Record<LaborDay['status'], string>> = { OK: '#16A34A', SHORT: '#DC2626', MISSING: '#DC2626', OFF: '#CBD5E1' };
const shiftIso = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
type Shot = { uri: string; contentType: string; lat?: number | null; lng?: number | null; accuracy?: number | null; takenAt?: string };

const initials = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .slice(-2)
    .map((w) => w[0]?.toUpperCase())
    .join('');

const hhmm = (iso: string) => new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });

/**
 * Tab Thành viên — báo cáo nhân công hàng ngày (mockup 20) + tick điểm danh, chụp ảnh, gửi chủ đầu
 * tư (mockup 21). Đội trưởng tick thợ đội mình (TeamAttendance), ai cũng xem được theo ngày. Mời /
 * phân quyền thành viên nằm ở "+ Thêm thành viên mới" (members/[projectId], form mockup 07).
 */
export default function MembersTab() {
  const { id: projectId } = useGlobalSearchParams<{ id: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const driveError = useDriveErrorAlert(projectId);
  const [date, setDate] = useState(isoDay(new Date()));
  const [ticks, setTicks] = useState<Record<string, { present: boolean; reason: string }>>({});
  const [photos, setPhotos] = useState<Shot[]>([]);
  const [locating, setLocating] = useState(false);

  const { data: wf, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['workforce', projectId, date],
    queryFn: () => api<Workforce>(`/projects/${projectId}/workforce?date=${date}`),
    enabled: !!projectId,
  });
  const { data: days } = useQuery({
    queryKey: ['workforce-days', projectId, date],
    queryFn: () => api<LaborDay[]>(`/projects/${projectId}/workforce/days?from=${shiftIso(date, -3)}&to=${shiftIso(date, 3)}`),
    enabled: !!projectId,
  });
  const marks = Object.fromEntries((days ?? []).map((d) => [d.date, MARK[d.status]]));
  const { refreshing, onRefresh } = usePullToRefresh(refetch);

  const isToday = date === isoDay(new Date());
  // Đội mình điểm danh được: đội trưởng = đội của mình; thầu chính = mọi đội.
  const myWorkers = (wf?.teams ?? []).filter((t) => t.isMine).flatMap((t) => t.workers);
  const canTick = isToday && myWorkers.length > 0;
  const canSend = isToday && (wf?.myRole === 'MAIN_CONTRACTOR' || wf?.myRole === 'SUB_CONTRACTOR');
  const canManage = wf?.myRole === 'OWNER' || wf?.myRole === 'MAIN_CONTRACTOR';
  const canDeclare = wf?.myRole === 'MAIN_CONTRACTOR' || (wf?.teams ?? []).some((t) => t.isMine && !t.isMain);
  const labor = wf?.labor;

  useEffect(() => {
    if (!myWorkers.length) return;
    setTicks((prev) => {
      const next = { ...prev };
      for (const w of myWorkers) {
        if (!next[w.id]) next[w.id] = { present: w.present ?? true, reason: w.absenceReason ?? '' };
      }
      return next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wf]);

  const isPresent = (w: { id: string; present: boolean | null }) => (canTick ? ticks[w.id]?.present ?? true : w.present === true);
  const allWorkers = wf?.teams.flatMap((t) => t.workers) ?? [];
  const present = canTick ? allWorkers.filter(isPresent).length : (wf?.present ?? 0);
  const total = wf?.total ?? 0;
  const absent = canTick ? total - present : (wf?.absent ?? 0);
  const report = wf?.report;

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['workforce', projectId] });
    qc.invalidateQueries({ queryKey: ['workforce-days', projectId] });
  };

  const send = useMutation({
    mutationFn: () =>
      runOrQueue({
        kind: 'workforce',
        projectId: projectId!,
        attendance: myWorkers.length
          ? {
              entries: myWorkers.map((w) => ({
                teamWorkerId: w.id,
                present: ticks[w.id]?.present ?? true,
                absenceReason: ticks[w.id]?.present === false ? ticks[w.id].reason.trim() || undefined : undefined,
              })),
            }
          : undefined,
        files: photos,
      }),
    onSuccess: (status) => {
      setPhotos([]);
      invalidate();
      if (status === 'queued') Alert.alert('Đã lưu tạm', 'Không có mạng — sẽ tự gửi khi có sóng trở lại.');
      else Alert.alert('Đã chấm công', 'Đã gửi chấm công hôm nay cho chủ nhà.');
    },
    onError: (e) => driveError(e, 'Chưa gửi được'),
  });

  const takePhoto = async () => {
    // Chỉ mở camera (không chọn từ thư viện) — ảnh phải chụp tại công trình, kèm giờ + GPS.
    const res = await launchCamera({ mediaType: 'photo', quality: 0.6 });
    const a = res.assets?.[0];
    if (res.didCancel || !a?.uri) return;
    const takenAt = new Date().toISOString();
    setLocating(true);
    const fix = await currentFix();
    setLocating(false);
    setPhotos((prev) => [...prev, { uri: a.uri!, contentType: a.type ?? 'image/jpeg', takenAt, ...(fix ?? {}) }]);
    if (!fix) Alert.alert('Chưa lấy được GPS', 'Ảnh vẫn gửi được nhưng không có vị trí. Bật định vị cho ứng dụng để chủ nhà thấy ảnh chụp tại công trình.');
  };

  const submit = () => {
    if (photos.length === 0) {
      Alert.alert('Cần ảnh tại công trình', 'Chụp ảnh toàn cảnh nhân công đang làm việc. Bắt buộc ít nhất 1 ảnh.');
      return;
    }
    send.mutate();
  };

  return (
    <ScrollView refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets style={styles.container} contentContainerStyle={{ paddingBottom: 40 }}>
      <View style={styles.stripWrap}>
        <DayStrip selectedDate={date} onSelect={setDate} marks={marks} />
      </View>

      <View style={{ padding: 16 }}>
        <View style={styles.metricRow}>
          <Metric value={present} label="Có mặt" color={colors.primary} />
          <Metric value={absent} label="Vắng" color={colors.danger} />
          <Metric value={total} label="Khai báo" color={colors.primary} />
          <Metric value={report?.photos.length ?? 0} label="Ảnh" color="#2563EB" icon="📷 " />
        </View>

        {labor && labor.hasPolicy && labor.status === 'OFF' && (
          <View style={[styles.laborBox, styles.laborOff]}>
            <Text style={styles.laborOffText}>Ngày nghỉ — không tính thiếu thợ</Text>
          </View>
        )}
        {labor && labor.hasPolicy && labor.status !== 'OFF' && labor.min > 0 && (total > 0 || report) && (
          <View style={[styles.laborBox, present >= labor.min ? styles.laborOk : styles.laborShort]}>
            <Feather name={present >= labor.min ? 'check-circle' : 'alert-triangle'} size={16} color={present >= labor.min ? colors.primary : colors.danger} />
            <Text style={[styles.laborText, { color: present >= labor.min ? colors.primary : colors.danger }]}>
              {present >= labor.min ? `Đủ thợ — ${present}/${labor.min} tối thiểu` : `Thiếu ${labor.min - present} thợ — ${present}/${labor.min} tối thiểu`}
            </Text>
            <Feather name="lock" size={13} color={colors.textMuted} />
          </View>
        )}
        {labor && !labor.hasPolicy && (
          <Text style={styles.hint}>Chủ nhà chưa đặt số thợ tối thiểu.</Text>
        )}
        <View style={styles.linkRow}>
          <TouchableOpacity style={styles.linkBtn} onPress={() => router.push(`/workforce-policy/${projectId}`)}>
            <Feather name="lock" size={13} color={colors.text} />
            <Text style={styles.linkText}>Số thợ tối thiểu</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.linkBtn} onPress={() => router.push(`/workforce-summary/${projectId}?date=${date}`)}>
            <Feather name="bar-chart-2" size={13} color={colors.text} />
            <Text style={styles.linkText}>Tổng hợp nhân công</Text>
          </TouchableOpacity>
        </View>

        {report && (
          <View style={styles.sentBar}>
            <Feather name="check-circle" size={16} color={colors.primary} />
            <Text style={styles.sentText}>Đã xác nhận chấm công</Text>
            <Text style={styles.sentTime}>{hhmm(report.sentAt)}</Text>
          </View>
        )}

        {isLoading && <LoadingView />}
        {isError && <ErrorView error={error} onRetry={refetch} />}
        {wf && wf.teams.length === 0 && (
          <Text style={styles.empty}>Chưa có thợ nào. {canDeclare ? 'Bấm "Khai báo thợ" để thêm.' : 'Mời đội trưởng qua "+ Thêm thành viên mới".'}</Text>
        )}
        {canDeclare && (
          <TouchableOpacity style={styles.declareBtn} onPress={() => router.push(`/worker-new/${projectId}`)}>
            <Feather name="user-plus" size={15} color={colors.primary} />
            <Text style={styles.declareText}>Khai báo thợ</Text>
          </TouchableOpacity>
        )}

        {canTick && <Text style={styles.section}>Tick chọn nhân công có mặt</Text>}
        {wf?.teams.map((t) => {
          const teamPresent = t.workers.filter(isPresent).length;
          return (
            <View key={t.memberId}>
              <Text style={styles.section}>
                Đội {t.teamTypeLabel.toLowerCase()} — {teamPresent}/{t.workers.length} có mặt
              </Text>
              <View style={styles.workerRow}>
                <View style={[styles.tick, styles.tickHidden]} />
                <Text style={styles.avatar}>{initials(t.leader.name)}</Text>
                <View style={{ flex: 1 }}>
                  <Text style={styles.workerName}>{t.leader.name}</Text>
                  <Text style={styles.workerRole}>{t.isMain ? 'Chủ thầu' : `Đội trưởng — ${t.teamTypeLabel}`}</Text>
                </View>
              </View>
              {t.workers.map((w) => {
                const on = isPresent(w);
                const editable = canTick && t.isMine;
                const reason = editable ? ticks[w.id]?.reason : w.absenceReason;
                return (
                  <View key={w.id} style={styles.workerRow}>
                    <TouchableOpacity
                      disabled={!editable}
                      onPress={() =>
                        setTicks((p) => ({ ...p, [w.id]: { present: !on, reason: p[w.id]?.reason ?? '' } }))
                      }
                      style={[styles.tick, on ? styles.tickOn : styles.tickOff, !editable && on && styles.tickHidden]}
                    >
                      {on ? (
                        editable && <Feather name="check" size={14} color="#fff" />
                      ) : (
                        !editable && <Feather name="x" size={14} color={colors.danger} />
                      )}
                    </TouchableOpacity>
                    <Text style={styles.avatar}>{initials(w.name)}</Text>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.workerName, !on && { color: colors.danger }]}>{w.name}</Text>
                      <Text style={[styles.workerRole, !on && { color: colors.danger }]}>
                        {!on
                          ? `Vắng${reason ? ` — ${reason}` : ''}`
                          : [
                              ROLE_LABEL[w.workerRole ?? ''] ?? 'Thợ',
                              w.trades?.length ? w.trades.map(tradeLabel).join(', ') : t.teamTypeLabel,
                              w.idLast4 ? `CCCD •••${w.idLast4}` : null,
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                      </Text>
                      {editable && !on && (
                        <TextInput
                          style={styles.reasonInput}
                          placeholder="Lý do vắng..."
                          value={ticks[w.id]?.reason ?? ''}
                          onChangeText={(v) => setTicks((p) => ({ ...p, [w.id]: { present: false, reason: v } }))}
                        />
                      )}
                    </View>
                  </View>
                );
              })}
            </View>
          );
        })}

        <Text style={styles.section}>📷 {canSend ? 'Chụp ảnh tại công trình' : 'Ảnh nhân công tại công trình'}{canSend && <Text style={{ color: colors.danger }}> *</Text>}</Text>
        <View style={styles.photoRow}>
          {report?.photos.map((p) => (
            <View key={p.id} style={styles.photoCell}>
              <Image source={{ uri: mediaThumbUrl(p.objectKey) }} style={styles.photo} contentFit="cover" />
              <Text style={styles.photoTime}>
                {hhmm(p.takenAt ?? p.createdAt)} {p.hasGps ? '· GPS' : '· không GPS'}
              </Text>
            </View>
          ))}
          {photos.map((p, i) => (
            <View key={`new-${i}`} style={styles.photoCell}>
              <Image source={{ uri: p.uri }} style={styles.photo} contentFit="cover" />
              <Text style={styles.photoTime}>
                {p.takenAt ? hhmm(p.takenAt) : ''} {p.lat != null ? '· GPS' : '· không GPS'}
              </Text>
            </View>
          ))}
          {canSend && (
            <TouchableOpacity style={[styles.photo, styles.addPhoto]} onPress={takePhoto} disabled={locating}>
              {locating ? <ActivityIndicator color={colors.primary} /> : <Feather name="camera" size={22} color={colors.primary} />}
            </TouchableOpacity>
          )}
        </View>
        {canSend && (
          <Text style={styles.hint}>
            Chụp trong app ảnh toàn cảnh nhân công tại công trình (ghi giờ + GPS). Bắt buộc ít nhất 1 ảnh. Hạn chấm công {labor?.deadline ?? '09:00'}.
          </Text>
        )}

        <View style={styles.totalRow}>
          <Text style={styles.totalLabel}>{canSend ? 'Có mặt' : 'Tổng có mặt hôm nay'}</Text>
          <Text style={styles.totalValue}>
            {present} / {total} người{canSend && total ? ` (${Math.round((present / total) * 100)}%)` : ''}
          </Text>
        </View>

        {canSend && (
          <>
            <TouchableOpacity style={[styles.sendBtn, send.isPending && { opacity: 0.6 }]} disabled={send.isPending} onPress={submit}>
              {send.isPending ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <Text style={styles.sendText}>{report ? 'Xác nhận lại chấm công' : 'Xác nhận chấm công'}</Text>
              )}
            </TouchableOpacity>
            <View style={styles.telegramNote}>
              <Feather name="send" size={13} color="#2563EB" />
              <Text style={styles.telegramText}>Tự động báo chủ nhà khi xác nhận; thiếu thợ so với mức tối thiểu thì báo ngay</Text>
            </View>
          </>
        )}

        {canManage && (
          <TouchableOpacity onPress={() => router.push(`/members/${projectId}`)}>
            <Text style={styles.addMember}>+ Thêm thành viên mới</Text>
          </TouchableOpacity>
        )}
      </View>
    </ScrollView>
  );
}

function Metric({ value, label, color, icon }: { value: number; label: string; color: string; icon?: string }) {
  return (
    <View style={styles.metric}>
      <Text style={[styles.metricValue, { color }]}>
        {icon}
        {value}
      </Text>
      <Text style={styles.metricLabel}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#fff' },
  stripWrap: { paddingHorizontal: 8, paddingTop: 10 },
  metricRow: { flexDirection: 'row', gap: 8 },
  metric: { flex: 1, borderWidth: 1, borderColor: '#E5E5E5', borderRadius: 10, paddingVertical: 12, alignItems: 'center' },
  metricValue: { fontSize: 20, fontWeight: '800' },
  metricLabel: { fontSize: 11, color: colors.textMuted, marginTop: 2 },
  sentBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderColor: '#BBF7D0',
    backgroundColor: colors.primaryLight,
    borderRadius: 10,
    padding: 12,
    marginTop: 12,
  },
  sentText: { flex: 1, fontSize: 14, fontWeight: '700', color: colors.primary },
  sentTime: { fontSize: 12, color: colors.textMuted },
  empty: { color: colors.textMuted, textAlign: 'center', marginTop: 20 },
  section: { fontSize: 12, fontWeight: '800', color: colors.text, marginTop: 18, marginBottom: 6, textTransform: 'uppercase' },
  workerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6',
  },
  tick: { width: 26, height: 26, borderRadius: 6, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5 },
  tickOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  tickOff: { borderColor: '#D1D5DB', backgroundColor: '#fff' },
  tickHidden: { opacity: 0 },
  avatar: { width: 28, fontSize: 11, fontWeight: '700', color: colors.textMuted, textAlign: 'center' },
  workerName: { fontSize: 14, fontWeight: '600', color: colors.text },
  workerRole: { fontSize: 11, color: colors.textMuted, marginTop: 1 },
  reasonInput: {
    borderWidth: 1,
    borderColor: '#E5E5E5',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    fontSize: 12,
    marginTop: 6,
    color: colors.text,
  },
  photoRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  photoCell: { alignItems: 'center' },
  photo: { width: 96, height: 72, borderRadius: 10, backgroundColor: '#F3F4F6' },
  photoTime: { fontSize: 11, color: colors.textMuted, marginTop: 4 },
  addPhoto: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: '#22C55E',
    backgroundColor: '#fff',
  },
  hint: { fontSize: 11, color: colors.textMuted, marginTop: 8 },
  totalRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 18, paddingHorizontal: 4 },
  totalLabel: { fontSize: 13, color: colors.textMuted },
  totalValue: { fontSize: 13, color: colors.textMuted },
  sendBtn: { backgroundColor: colors.primary, borderRadius: 10, padding: 14, alignItems: 'center', marginTop: 14, minHeight: 50, justifyContent: 'center' },
  sendText: { color: '#fff', fontWeight: '700', fontSize: 14 },
  telegramNote: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderColor: '#BFDBFE',
    backgroundColor: '#EFF6FF',
    borderRadius: 10,
    padding: 10,
    marginTop: 10,
  },
  telegramText: { fontSize: 12, color: '#2563EB', flex: 1 },
  laborBox: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1.5, borderRadius: 10, padding: 12, marginTop: 12 },
  laborOk: { borderColor: '#86EFAC', backgroundColor: colors.primaryLight },
  laborShort: { borderColor: '#FCA5A5', backgroundColor: '#FEF2F2' },
  laborOff: { borderColor: '#E5E7EB', backgroundColor: '#F9FAFB' },
  laborText: { flex: 1, fontSize: 14, fontWeight: '800' },
  laborOffText: { fontSize: 13, color: colors.textMuted, fontWeight: '600' },
  linkRow: { flexDirection: 'row', gap: 8, marginTop: 10 },
  linkBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderWidth: 1,
    borderColor: '#E5E5E5',
    borderRadius: 10,
    paddingVertical: 9,
  },
  linkText: { fontSize: 12, fontWeight: '700', color: colors.text },
  declareBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderWidth: 1.5,
    borderColor: colors.primary,
    borderStyle: 'dashed',
    borderRadius: 10,
    paddingVertical: 10,
    marginTop: 14,
  },
  declareText: { color: colors.primary, fontWeight: '700', fontSize: 14 },
  addMember: { textAlign: 'center', color: colors.textMuted, fontWeight: '700', marginTop: 18, paddingVertical: 8 },
});
