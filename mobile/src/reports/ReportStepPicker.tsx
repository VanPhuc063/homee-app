import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { api } from '@/api/client';
import { Feather } from '@/components/Feather';
import { isoDay } from '@/components/DayStrip';
import { colors } from '@/theme';
import type { DailyLogData } from '@/types';

/**
 * Nút "Báo cáo bước hôm nay": chọn bước đang làm (hoặc bước mở khác) → vào màn bước để up ảnh/ghi %.
 * Chỉ thầu mới "chọn" bước vào nhật ký ngày; chủ nhà/giám sát vào thẳng màn bước.
 */
export function ReportStepPicker({ projectId, isContractor }: { projectId: string; isContractor: boolean }) {
  const router = useRouter();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const today = isoDay(new Date());
  const { data: log } = useQuery({
    queryKey: ['daily-log', projectId, today],
    queryFn: () => api<DailyLogData>(`/projects/${projectId}/daily-log?date=${today}`),
    enabled: !!projectId && open,
  });
  const pick = useMutation({
    mutationFn: async (stepId: string) => {
      if (isContractor) await api(`/steps/${stepId}/daily-log/pick`, { method: 'POST' });
      return stepId;
    },
    onSuccess: (stepId) => {
      setOpen(false);
      qc.invalidateQueries({ queryKey: ['daily-log', projectId] });
      router.push(`/step/${stepId}`);
    },
    onError: (e) => Alert.alert('Lỗi', (e as Error).message),
  });
  const choices = [
    ...(log?.steps.filter((s) => s.status !== 'APPROVED').map((s) => ({ ...s, active: true })) ?? []),
    ...(log?.pickableSteps.map((s) => ({ ...s, active: false })) ?? []),
  ];

  return (
    <View>
      <TouchableOpacity style={styles.btn} onPress={() => setOpen((v) => !v)}>
        <Feather name={open ? 'x' : 'camera'} size={16} color="#fff" />
        <Text style={styles.btnText}>{open ? 'Đóng' : 'Gửi ảnh báo cáo hôm nay'}</Text>
      </TouchableOpacity>
      {open && (
        <View style={styles.box}>
          {!log ? (
            <ActivityIndicator style={{ margin: 12 }} />
          ) : !choices.length ? (
            <Text style={styles.empty}>Không có bước nào đang mở.</Text>
          ) : (
            choices.map((s) => (
              <TouchableOpacity
                key={s.stepId}
                style={styles.row}
                disabled={pick.isPending}
                onPress={() => (s.active ? (setOpen(false), router.push(`/step/${s.stepId}`)) : pick.mutate(s.stepId))}
              >
                <View style={{ flex: 1 }}>
                  <Text style={styles.code}>
                    {s.phaseCode} · {s.phaseName}
                    {s.active ? ' · đang làm' : ''}
                  </Text>
                  <Text style={styles.name}>{s.name}</Text>
                </View>
                {pick.isPending && pick.variables === s.stepId ? (
                  <ActivityIndicator size="small" color={colors.primary} />
                ) : (
                  <Feather name="chevron-right" size={18} color={colors.primary} />
                )}
              </TouchableOpacity>
            ))
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  btn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 11,
    borderRadius: 10,
    backgroundColor: colors.primary,
  },
  btnText: { color: '#fff', fontWeight: '800', fontSize: 14 },
  box: { borderWidth: 1, borderColor: colors.border, borderRadius: 10, marginTop: 8, backgroundColor: '#fff' },
  row: { flexDirection: 'row', alignItems: 'center', padding: 12, borderBottomWidth: 1, borderBottomColor: colors.border },
  code: { fontSize: 11, color: colors.textMuted, fontWeight: '700' },
  name: { fontSize: 14, color: colors.text, fontWeight: '600', marginTop: 2 },
  empty: { textAlign: 'center', color: colors.textMuted, margin: 12 },
});
