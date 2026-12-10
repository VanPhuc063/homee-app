import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { declareWorker } from '@/api/client';
import { Feather } from '@/components/Feather';
import { launchCamera, launchImageLibrary } from '@/imagePicker';
import { ADDON_TRADES, MAIN_TRADES, ROLE_LABEL } from '@/labor';
import { colors } from '@/theme';

const ROLES = ['LEADER', 'MAIN', 'HELPER'] as const;

/**
 * Nhóm A · 2 — thầu khai báo thợ 1 lần; từ hôm sau chỉ tick điểm danh ở tab Thành viên. Số CCCD mã
 * hoá khi lưu, mọi tài khoản chỉ thấy 4 số cuối. Ảnh CCCD lưu Drive chủ nhà, không chia sẻ link.
 */
export default function WorkerNewScreen() {
  const { projectId } = useLocalSearchParams<{ projectId: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const [idNumber, setIdNumber] = useState('');
  const [role, setRole] = useState<string>('MAIN');
  const [trades, setTrades] = useState<string[]>([]);
  const [custom, setCustom] = useState('');
  const [photo, setPhoto] = useState<{ uri: string; contentType: string } | null>(null);
  const [consent, setConsent] = useState(false);
  const [err, setErr] = useState('');
  const [added, setAdded] = useState<string[]>([]);

  const toggle = (t: string) => setTrades((p) => (p.includes(t) ? p.filter((x) => x !== t) : [...p, t]));
  const customTrades = trades.filter((t) => ![...MAIN_TRADES, ...ADDON_TRADES].some((x) => x.key === t));

  const reset = () => {
    setName('');
    setIdNumber('');
    setPhoto(null);
    setConsent(false);
    setErr('');
  };

  const save = useMutation({
    mutationFn: () => declareWorker(projectId!, { name: name.trim(), idNumber, workerRole: role, trades, consent }, photo ?? undefined),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['workforce', projectId] });
      setAdded((p) => [...p, name.trim()]);
    },
    onError: (e) => setErr((e as Error).message),
  });

  const validate = () => {
    if (!name.trim()) return 'Nhập họ tên thợ';
    if (!/^0\d{11}$/.test(idNumber)) return 'Số CCCD phải đủ 12 chữ số, bắt đầu bằng 0';
    if (!trades.length) return 'Chọn ít nhất 1 hạng mục';
    if (!consent) return 'Cần xác nhận thợ đồng ý cung cấp CCCD';
    return '';
  };

  const submit = (more: boolean) => {
    const v = validate();
    setErr(v);
    if (v) return;
    save.mutate(undefined, {
      onSuccess: () => {
        if (more) reset();
        else router.back();
      },
    });
  };

  const pick = async (camera: boolean) => {
    const res = await (camera ? launchCamera : launchImageLibrary)({ mediaType: 'photo', quality: 0.7 });
    const a = res.assets?.[0];
    if (res.didCancel || !a?.uri) return;
    setPhoto({ uri: a.uri, contentType: a.type ?? 'image/jpeg' });
  };

  const choosePhoto = () =>
    Alert.alert('Ảnh CCCD mặt trước', undefined, [
      { text: 'Chụp ảnh', onPress: () => pick(true) },
      { text: 'Chọn từ máy', onPress: () => pick(false) },
      { text: 'Huỷ', style: 'cancel' },
    ]);

  return (
    <ScrollView style={styles.container} contentContainerStyle={{ padding: 16, paddingBottom: 48 }} keyboardShouldPersistTaps="handled">
      {added.length > 0 && (
        <View style={styles.addedBar}>
          <Feather name="check-circle" size={15} color={colors.primary} />
          <Text style={styles.addedText}>Đã lưu: {added.join(', ')}</Text>
        </View>
      )}

      <Field label="Họ tên" required>
        <TextInput style={styles.input} value={name} onChangeText={setName} placeholder="Nguyễn Văn A" autoCapitalize="words" />
      </Field>

      <Field label="Số CCCD (12 số)" required>
        <TextInput
          style={styles.input}
          value={idNumber}
          onChangeText={(v) => setIdNumber(v.replace(/\D/g, '').slice(0, 12))}
          placeholder="0xxxxxxxxxxx"
          keyboardType="number-pad"
          maxLength={12}
        />
        <Text style={styles.hint}>
          {idNumber.length}/12 số · Mã hoá khi lưu, người khác chỉ thấy •••{idNumber.length >= 4 ? idNumber.slice(-4) : '____'}
        </Text>
      </Field>

      <Field label="Vai trò" required>
        <View style={styles.chips}>
          {ROLES.map((r) => (
            <TouchableOpacity key={r} style={[styles.chip, role === r && styles.chipOn]} onPress={() => setRole(r)}>
              <Text style={[styles.chipText, role === r && styles.chipTextOn]}>{ROLE_LABEL[r]}</Text>
            </TouchableOpacity>
          ))}
        </View>
      </Field>

      <Field label="Hạng mục làm" required>
        <View style={styles.chips}>
          {MAIN_TRADES.map((t) => (
            <TouchableOpacity key={t.key} style={[styles.chip, trades.includes(t.key) && styles.chipOn]} onPress={() => toggle(t.key)}>
              <Text style={[styles.chipText, trades.includes(t.key) && styles.chipTextOn]}>{t.label}</Text>
            </TouchableOpacity>
          ))}
        </View>
        <Text style={styles.sub}>Hạng mục thêm</Text>
        <View style={styles.chips}>
          {[...ADDON_TRADES, ...customTrades.map((c) => ({ key: c, label: c }))].map((t) => (
            <TouchableOpacity key={t.key} style={[styles.chip, trades.includes(t.key) && styles.chipOn]} onPress={() => toggle(t.key)}>
              <Text style={[styles.chipText, trades.includes(t.key) && styles.chipTextOn]}>{t.label}</Text>
            </TouchableOpacity>
          ))}
        </View>
        <View style={styles.customRow}>
          <TextInput style={[styles.input, { flex: 1 }]} value={custom} onChangeText={setCustom} placeholder="Hạng mục khác..." />
          <TouchableOpacity
            style={styles.addBtn}
            onPress={() => {
              const c = custom.trim();
              if (c && !trades.includes(c)) setTrades((p) => [...p, c]);
              setCustom('');
            }}
          >
            <Text style={styles.addBtnText}>Thêm</Text>
          </TouchableOpacity>
        </View>
      </Field>

      <Field label="Ảnh CCCD mặt trước (không bắt buộc)">
        {photo ? (
          <View style={styles.photoRow}>
            <Image source={{ uri: photo.uri }} style={styles.photo} contentFit="cover" />
            <TouchableOpacity onPress={() => setPhoto(null)}>
              <Text style={styles.remove}>Bỏ ảnh</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <TouchableOpacity style={styles.photoBtn} onPress={choosePhoto}>
            <Feather name="camera" size={18} color={colors.primary} />
            <Text style={styles.photoBtnText}>Chụp / chọn ảnh CCCD</Text>
          </TouchableOpacity>
        )}
      </Field>

      <TouchableOpacity style={styles.consentRow} onPress={() => setConsent((v) => !v)}>
        <View style={[styles.box, consent && styles.boxOn]}>{consent && <Feather name="check" size={13} color="#fff" />}</View>
        <Text style={styles.consentText}>
          Thợ đã đồng ý cung cấp số và ảnh CCCD để quản lý nhân công tại công trình này (Nghị định 13/2023 về bảo vệ dữ liệu cá nhân).
        </Text>
      </TouchableOpacity>

      {!!err && <Text style={styles.err}>{err}</Text>}

      <View style={styles.btnRow}>
        <TouchableOpacity style={styles.secondary} disabled={save.isPending} onPress={() => submit(true)}>
          <Text style={styles.secondaryText}>Lưu & thêm người</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.primary} disabled={save.isPending} onPress={() => submit(false)}>
          {save.isPending ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryText}>Lưu vào danh sách</Text>}
        </TouchableOpacity>
      </View>
    </ScrollView>
  );
}

function Field({ label, required, children }: { label: string; required?: boolean; children: React.ReactNode }) {
  return (
    <View style={{ marginTop: 16 }}>
      <Text style={styles.label}>
        {label}
        {required && <Text style={{ color: colors.danger }}> *</Text>}
      </Text>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  addedBar: { flexDirection: 'row', gap: 8, alignItems: 'center', backgroundColor: colors.primaryLight, borderRadius: 10, padding: 10 },
  addedText: { flex: 1, fontSize: 13, color: colors.primary, fontWeight: '700' },
  label: { fontSize: 14, fontWeight: '800', color: colors.text, marginBottom: 8 },
  sub: { fontSize: 12, color: colors.textMuted, marginTop: 10, marginBottom: 6, fontWeight: '600' },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    backgroundColor: '#fff',
    color: colors.text,
  },
  hint: { fontSize: 11, color: colors.textMuted, marginTop: 4 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 18, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card },
  chipOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { fontSize: 13, fontWeight: '600', color: colors.text },
  chipTextOn: { color: '#fff' },
  customRow: { flexDirection: 'row', gap: 8, marginTop: 8, alignItems: 'center' },
  addBtn: { borderWidth: 1, borderColor: colors.primary, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 10 },
  addBtnText: { color: colors.primary, fontWeight: '700' },
  photoRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  photo: { width: 140, height: 90, borderRadius: 10, backgroundColor: '#F3F4F6' },
  remove: { color: colors.danger, fontWeight: '600' },
  photoBtn: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: '#22C55E',
    borderRadius: 10,
    paddingVertical: 14,
    backgroundColor: '#fff',
  },
  photoBtnText: { color: colors.primary, fontWeight: '700' },
  consentRow: { flexDirection: 'row', gap: 10, marginTop: 20, alignItems: 'flex-start' },
  box: { width: 22, height: 22, borderRadius: 5, borderWidth: 1.5, borderColor: '#9CA3AF', alignItems: 'center', justifyContent: 'center', marginTop: 1 },
  boxOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  consentText: { flex: 1, fontSize: 12, color: colors.text, lineHeight: 17 },
  err: { color: colors.danger, fontSize: 13, marginTop: 12, fontWeight: '600' },
  btnRow: { flexDirection: 'row', gap: 10, marginTop: 20 },
  primary: { flex: 1, backgroundColor: colors.primary, borderRadius: 12, padding: 14, alignItems: 'center', justifyContent: 'center', minHeight: 50 },
  primaryText: { color: '#fff', fontWeight: '800', fontSize: 14 },
  secondary: {
    flex: 1,
    borderWidth: 1.5,
    borderColor: colors.primary,
    borderRadius: 12,
    padding: 14,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 50,
  },
  secondaryText: { color: colors.primary, fontWeight: '800', fontSize: 14 },
});
