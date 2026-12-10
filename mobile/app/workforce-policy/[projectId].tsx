import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { api } from '@/api/client';
import { Feather } from '@/components/Feather';
import { ErrorView, LoadingView } from '@/components/StateViews';
import { WEEKDAYS } from '@/labor';
import { colors } from '@/theme';
import type { WorkforcePolicy } from '@/types';

const DEADLINES = ['07:00', '07:30', '08:00', '08:30', '09:00', '10:00'];

interface Form {
  minWorkers: string;
  phaseMins: Record<string, string>;
  workDays: number[];
  deadline: string;
  notifyShort: boolean;
  notifyLate: boolean;
  dailySummary: boolean;
}

const fromPolicy = (p: WorkforcePolicy): Form => ({
  minWorkers: p.minWorkers ? String(p.minWorkers) : '',
  phaseMins: Object.fromEntries(p.stages.map((s) => [s.key, p.phaseMins[s.key] ? String(p.phaseMins[s.key]) : ''])),
  workDays: p.workDays,
  deadline: p.deadline,
  notifyShort: p.notifyShort,
  notifyLate: p.notifyLate,
  dailySummary: p.dailySummary,
});

/**
 * Nhóm A · 1 — chủ nhà đặt số thợ tối thiểu (chung + theo giai đoạn), ngày làm việc, hạn chấm công
 * và các thông báo. Lưu là khoá; sửa lại phải nhập PIN của chủ nhà. Thầu chỉ xem.
 */
export default function WorkforcePolicyScreen() {
  const { projectId } = useLocalSearchParams<{ projectId: string }>();
  const qc = useQueryClient();
  const { data: p, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['workforce-policy', projectId],
    queryFn: () => api<WorkforcePolicy>(`/projects/${projectId}/workforce-policy`),
    enabled: !!projectId,
  });
  const [form, setForm] = useState<Form | null>(null);
  const [editing, setEditing] = useState(false);
  const [pin, setPin] = useState('');
  const [askPin, setAskPin] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [newPin, setNewPin] = useState('');
  const [newPin2, setNewPin2] = useState('');
  const [err, setErr] = useState('');

  useEffect(() => {
    if (!p) return;
    setForm(fromPolicy(p));
    if (p.canEdit && !p.exists) setEditing(true);
  }, [p]);

  const unlock = useMutation({
    mutationFn: (code: string) => api(`/projects/${projectId}/workforce-policy/verify-pin`, { method: 'POST', body: { pin: code } }),
    onSuccess: (_d, code) => {
      setPin(code);
      setAskPin(false);
      setPinInput('');
      setEditing(true);
      setErr('');
    },
    onError: (e) => setErr((e as Error).message),
  });

  const save = useMutation({
    mutationFn: () => {
      const f = form!;
      return api<WorkforcePolicy>(`/projects/${projectId}/workforce-policy`, {
        method: 'PUT',
        body: {
          minWorkers: Number(f.minWorkers),
          phaseMins: Object.fromEntries(Object.entries(f.phaseMins).map(([k, v]) => [k, v ? Number(v) : null])),
          workDays: f.workDays,
          deadline: f.deadline,
          notifyShort: f.notifyShort,
          notifyLate: f.notifyLate,
          dailySummary: f.dailySummary,
          ...(pin ? { pin } : {}),
          ...(newPin ? { newPin } : {}),
        },
      });
    },
    onSuccess: (data) => {
      qc.setQueryData(['workforce-policy', projectId], data);
      qc.invalidateQueries({ queryKey: ['workforce', projectId] });
      qc.invalidateQueries({ queryKey: ['workforce-days', projectId] });
      setEditing(false);
      setPin('');
      setNewPin('');
      setNewPin2('');
      setErr('');
      Alert.alert('Đã khoá', 'Thầu sẽ thấy mức tối thiểu và không sửa được.');
    },
    onError: (e) => setErr((e as Error).message),
  });

  if (isLoading) return <LoadingView />;
  if (isError || !p || !form) return <ErrorView error={error} onRetry={refetch} />;

  const ro = !editing;
  const set = (patch: Partial<Form>) => setForm({ ...form, ...patch });
  const needNewPin = !p.hasPin;

  const submit = () => {
    setErr('');
    if (!Number(form.minWorkers)) return setErr('Nhập số thợ tối thiểu mỗi ngày');
    if (needNewPin || newPin) {
      if (!/^\d{4,6}$/.test(newPin)) return setErr('Mã PIN gồm 4–6 chữ số');
      if (newPin !== newPin2) return setErr('Hai lần nhập PIN không khớp');
    }
    save.mutate();
  };

  return (
    <ScrollView style={styles.container} contentContainerStyle={{ padding: 16, paddingBottom: 48 }} keyboardShouldPersistTaps="handled">
      {p.locked && !editing && (
        <View style={styles.lockBar}>
          <Feather name="lock" size={16} color={colors.primary} />
          <Text style={styles.lockText}>
            {p.canEdit ? 'Đã khoá. Thầu chỉ xem, không sửa được.' : 'Chủ nhà đã khoá — thầu chỉ xem.'}
          </Text>
        </View>
      )}
      {!p.exists && !p.canEdit && <Text style={styles.muted}>Chủ nhà chưa đặt số thợ tối thiểu cho công trình này.</Text>}

      <Text style={styles.section}>Số thợ tối thiểu mỗi ngày</Text>
      <View style={styles.bigRow}>
        <TextInput
          style={[styles.bigInput, ro && styles.readonly]}
          editable={!ro}
          keyboardType="number-pad"
          value={form.minWorkers}
          onChangeText={(v) => set({ minWorkers: v.replace(/\D/g, '').slice(0, 3) })}
          placeholder="7"
        />
        <Text style={styles.unit}>thợ / ngày</Text>
      </View>

      <Text style={styles.section}>Mức riêng theo giai đoạn (không bắt buộc)</Text>
      {p.stages.map((s) => {
        const current = p.currentStage?.key === s.key;
        return (
          <View key={s.key} style={styles.stageRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.stageLabel}>{s.label}</Text>
              {current && <Text style={styles.current}>Đang ở giai đoạn này</Text>}
            </View>
            <TextInput
              style={[styles.smallInput, ro && styles.readonly]}
              editable={!ro}
              keyboardType="number-pad"
              value={form.phaseMins[s.key] ?? ''}
              placeholder={form.minWorkers || '–'}
              onChangeText={(v) => set({ phaseMins: { ...form.phaseMins, [s.key]: v.replace(/\D/g, '').slice(0, 3) } })}
            />
          </View>
        );
      })}
      {p.exists && (
        <Text style={styles.hint}>
          Hôm nay áp dụng: {p.currentMin} thợ{p.currentStage ? ` (${p.currentStage.label})` : ''}. App tự đổi mức khi tiến độ chuyển giai đoạn.
        </Text>
      )}

      <Text style={styles.section}>Ngày làm việc</Text>
      <View style={styles.chips}>
        {WEEKDAYS.map(({ d, label }) => {
          const on = form.workDays.includes(d);
          return (
            <TouchableOpacity
              key={d}
              disabled={ro}
              style={[styles.chip, on && styles.chipOn]}
              onPress={() => set({ workDays: on ? form.workDays.filter((x) => x !== d) : [...form.workDays, d] })}
            >
              <Text style={[styles.chipText, on && styles.chipTextOn]}>{label}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
      <Text style={styles.hint}>Ngày nghỉ và ngày chủ nhà duyệt cho nghỉ không tính thiếu thợ.</Text>

      <Text style={styles.section}>Hạn thầu chấm công</Text>
      <View style={styles.chips}>
        {DEADLINES.map((t) => (
          <TouchableOpacity key={t} disabled={ro} style={[styles.chip, form.deadline === t && styles.chipOn]} onPress={() => set({ deadline: t })}>
            <Text style={[styles.chipText, form.deadline === t && styles.chipTextOn]}>{t}</Text>
          </TouchableOpacity>
        ))}
      </View>

      <Text style={styles.section}>Thông báo cho chủ nhà</Text>
      <Toggle label="Báo ngay khi thiếu thợ" value={form.notifyShort} disabled={ro} onChange={(v) => set({ notifyShort: v })} />
      <Toggle label={`Báo khi quá ${form.deadline} chưa chấm công`} value={form.notifyLate} disabled={ro} onChange={(v) => set({ notifyLate: v })} />
      <Toggle label="Gửi tổng hợp nhân công lúc 18:00" value={form.dailySummary} disabled={ro} onChange={(v) => set({ dailySummary: v })} />
      <Text style={styles.hint}>Thông báo gửi trong app. Bot Zalo chỉ nhận ảnh, không gửi tin vào nhóm được.</Text>

      {editing && (
        <>
          <Text style={styles.section}>{needNewPin ? 'Đặt mã PIN để khoá' : 'Đổi mã PIN (không bắt buộc)'}</Text>
          <View style={styles.pinRow}>
            <TextInput
              style={styles.pinInput}
              secureTextEntry
              keyboardType="number-pad"
              maxLength={6}
              placeholder="PIN 4–6 số"
              value={newPin}
              onChangeText={(v) => setNewPin(v.replace(/\D/g, ''))}
            />
            <TextInput
              style={styles.pinInput}
              secureTextEntry
              keyboardType="number-pad"
              maxLength={6}
              placeholder="Nhập lại PIN"
              value={newPin2}
              onChangeText={(v) => setNewPin2(v.replace(/\D/g, ''))}
            />
          </View>
        </>
      )}

      {!!err && <Text style={styles.err}>{err}</Text>}

      {p.canEdit && editing && (
        <TouchableOpacity style={styles.primary} disabled={save.isPending} onPress={submit}>
          {save.isPending ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryText}>Lưu & khoá</Text>}
        </TouchableOpacity>
      )}
      {p.canEdit && !editing && !askPin && (
        <TouchableOpacity style={styles.secondary} onPress={() => (p.hasPin ? setAskPin(true) : setEditing(true))}>
          <Feather name="unlock" size={15} color={colors.text} />
          <Text style={styles.secondaryText}>Mở khoá để sửa</Text>
        </TouchableOpacity>
      )}
      {askPin && (
        <View style={styles.pinBox}>
          <Text style={styles.stageLabel}>Nhập mã PIN của chủ nhà</Text>
          <View style={styles.pinRow}>
            <TextInput
              style={styles.pinInput}
              secureTextEntry
              autoFocus
              keyboardType="number-pad"
              maxLength={6}
              value={pinInput}
              onChangeText={(v) => setPinInput(v.replace(/\D/g, ''))}
              onSubmitEditing={() => unlock.mutate(pinInput)}
            />
            <TouchableOpacity style={[styles.primary, styles.pinBtn]} disabled={unlock.isPending} onPress={() => unlock.mutate(pinInput)}>
              {unlock.isPending ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryText}>Mở khoá</Text>}
            </TouchableOpacity>
          </View>
          <TouchableOpacity onPress={() => { setAskPin(false); setErr(''); }}>
            <Text style={styles.cancel}>Huỷ</Text>
          </TouchableOpacity>
        </View>
      )}
    </ScrollView>
  );
}

function Toggle({ label, value, onChange, disabled }: { label: string; value: boolean; onChange: (v: boolean) => void; disabled: boolean }) {
  return (
    <View style={styles.toggleRow}>
      <Text style={styles.toggleLabel}>{label}</Text>
      <Switch value={value} onValueChange={onChange} disabled={disabled} trackColor={{ true: colors.primary }} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  lockBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.primaryLight,
    borderRadius: 10,
    padding: 12,
    borderWidth: 1,
    borderColor: '#BBF7D0',
  },
  lockText: { flex: 1, fontSize: 13, fontWeight: '700', color: colors.primary },
  muted: { fontSize: 13, color: colors.textMuted, marginTop: 8 },
  section: { fontSize: 14, fontWeight: '800', color: colors.text, marginTop: 20, marginBottom: 8 },
  bigRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  bigInput: {
    width: 96,
    fontSize: 28,
    fontWeight: '800',
    textAlign: 'center',
    borderWidth: 1.5,
    borderColor: colors.primary,
    borderRadius: 12,
    paddingVertical: 8,
    backgroundColor: colors.card,
    color: colors.text,
  },
  unit: { fontSize: 14, color: colors.textMuted },
  readonly: { borderColor: colors.border, backgroundColor: '#F3F4F6' },
  stageRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.card,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 10,
    marginBottom: 6,
  },
  stageLabel: { fontSize: 14, fontWeight: '600', color: colors.text },
  current: { fontSize: 11, color: colors.primary, fontWeight: '700', marginTop: 2 },
  smallInput: {
    width: 64,
    fontSize: 16,
    fontWeight: '700',
    textAlign: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    paddingVertical: 6,
    color: colors.text,
    backgroundColor: '#fff',
  },
  hint: { fontSize: 12, color: colors.textMuted, marginTop: 6 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 18, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card },
  chipOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { fontSize: 13, fontWeight: '700', color: colors.text },
  chipTextOn: { color: '#fff' },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.card,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginBottom: 6,
  },
  toggleLabel: { fontSize: 14, color: colors.text, flex: 1 },
  pinRow: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  pinInput: {
    flex: 1,
    fontSize: 18,
    letterSpacing: 4,
    textAlign: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    paddingVertical: 10,
    backgroundColor: '#fff',
    color: colors.text,
  },
  pinBox: { marginTop: 18, gap: 8 },
  pinBtn: { marginTop: 0, flex: 1 },
  err: { color: colors.danger, fontSize: 13, marginTop: 12, fontWeight: '600' },
  primary: { backgroundColor: colors.primary, borderRadius: 12, padding: 14, alignItems: 'center', marginTop: 18, minHeight: 50, justifyContent: 'center' },
  primaryText: { color: '#fff', fontWeight: '800', fontSize: 15 },
  secondary: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    padding: 13,
    marginTop: 18,
    backgroundColor: colors.card,
  },
  secondaryText: { fontWeight: '700', color: colors.text },
  cancel: { textAlign: 'center', color: colors.textMuted, paddingVertical: 6 },
});
