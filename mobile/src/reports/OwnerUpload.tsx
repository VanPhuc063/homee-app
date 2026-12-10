import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Modal, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { api, uploadEvidence } from '@/api/client';
import { Feather } from '@/components/Feather';
import { showDriveUploadError } from '@/googleDrive';
import { launchCamera, launchImageLibrary } from '@/imagePicker';
import { colors } from '@/theme';
import type { Phase } from '@/types';

const ACTIVE = ['OPEN', 'SUBMITTED', 'SUPERVISOR_APPROVED', 'REJECTED'];

/**
 * R4 — "Chủ nhà gửi ảnh / clip": chủ nhà chọn bước rồi chụp/quay hoặc chọn từ máy. Ảnh hiện nhãn
 * "Chủ nhà" (tím), gom vào "Ảnh của chủ nhà" và KHÔNG tính là báo cáo của thầu (R2).
 */
export function OwnerUploadButton({
  projectId,
  canManageDrive,
  onUploaded,
}: {
  projectId: string;
  canManageDrive: boolean;
  onUploaded: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [stepId, setStepId] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(0);
  const { data: phases } = useQuery({
    queryKey: ['phases', projectId],
    queryFn: () => api<Phase[]>(`/projects/${projectId}/phases`),
    enabled: open,
  });

  // Bước đang thi công lên trước, rồi tới các bước còn lại (tìm theo tên / mã hạng mục).
  const steps = useMemo(() => {
    const all = (phases ?? []).flatMap((p) => p.steps.map((s) => ({ ...s, code: p.code, phaseName: p.name })));
    const key = q.trim().toLowerCase();
    const hit = key ? all.filter((s) => `${s.code} ${s.phaseName} ${s.name}`.toLowerCase().includes(key)) : all;
    return [...hit.filter((s) => ACTIVE.includes(s.status)), ...(key ? hit.filter((s) => !ACTIVE.includes(s.status)) : [])].slice(0, 40);
  }, [phases, q]);

  const send = async (camera: boolean) => {
    if (!stepId) return;
    const opts = { mediaType: 'mixed' as const, selectionLimit: camera ? 1 : 10, durationLimit: 60, videoQuality: 'medium' as const };
    const res = camera ? await launchCamera(opts) : await launchImageLibrary(opts);
    if (res.didCancel || !res.assets?.length) return;
    setBusy(res.assets.length);
    let ok = 0;
    try {
      for (const a of res.assets) {
        if (!a.uri) continue;
        await uploadEvidence(stepId, a.uri, a.type ?? 'image/jpeg');
        ok++;
        setBusy((n) => n - 1);
      }
    } catch (e) {
      showDriveUploadError((e as Error).message, canManageDrive, undefined, 'Chưa gửi được');
    } finally {
      setBusy(0);
    }
    if (ok) {
      setOpen(false);
      setStepId(null);
      onUploaded();
      Alert.alert('Đã gửi', `${ok} ảnh/clip đã lưu vào Drive và hiện trong "Ảnh của chủ nhà".`);
    }
  };

  return (
    <>
      <TouchableOpacity style={styles.btn} onPress={() => setOpen(true)}>
        <Feather name="camera" size={15} color="#7C3AED" />
        <Text style={styles.btnText}>Chủ nhà gửi ảnh / clip</Text>
      </TouchableOpacity>
      <Modal visible={open} transparent animationType="slide" onRequestClose={() => setOpen(false)}>
        <View style={styles.backdrop}>
          <View style={styles.sheet}>
            <View style={styles.head}>
              <Text style={styles.title}>Gửi ảnh / clip cho bước nào?</Text>
              <TouchableOpacity hitSlop={10} onPress={() => setOpen(false)}>
                <Feather name="x" size={20} color={colors.text} />
              </TouchableOpacity>
            </View>
            <Text style={styles.hint}>Ảnh của chủ nhà không tính là báo cáo của thầu.</Text>
            <TextInput style={styles.search} placeholder="Tìm bước (VD: chống thấm, B-07)" value={q} onChangeText={setQ} />
            <ScrollView style={{ maxHeight: 320 }}>
              {!phases && <ActivityIndicator style={{ marginTop: 16 }} />}
              {phases && !steps.length && <Text style={styles.hint}>Không có bước đang thi công. Gõ tên để tìm bước khác.</Text>}
              {steps.map((s) => (
                <TouchableOpacity key={s.id} style={[styles.step, stepId === s.id && styles.stepOn]} onPress={() => setStepId(s.id)}>
                  <Text style={styles.stepCode}>
                    {s.code} · {s.phaseName}
                  </Text>
                  <Text style={styles.stepName} numberOfLines={2}>
                    {s.name}
                  </Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
            {busy > 0 ? (
              <View style={styles.row}>
                <ActivityIndicator color="#7C3AED" />
                <Text style={styles.hint}>Đang tải lên… còn {busy}</Text>
              </View>
            ) : (
              <View style={styles.row}>
                <TouchableOpacity style={[styles.action, !stepId && { opacity: 0.4 }]} disabled={!stepId} onPress={() => send(true)}>
                  <Feather name="camera" size={16} color="#fff" />
                  <Text style={styles.actionText}>Chụp / quay</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.action, styles.actionAlt, !stepId && { opacity: 0.4 }]}
                  disabled={!stepId}
                  onPress={() => send(false)}
                >
                  <Feather name="image" size={16} color="#7C3AED" />
                  <Text style={[styles.actionText, { color: '#7C3AED' }]}>Chọn từ máy</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  btn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderWidth: 1,
    borderColor: '#DDD6FE',
    backgroundColor: '#F5F3FF',
    borderRadius: 10,
    paddingVertical: 10,
    marginBottom: 12,
  },
  btnText: { color: '#7C3AED', fontWeight: '700', fontSize: 13 },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.35)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: colors.card, borderTopLeftRadius: 16, borderTopRightRadius: 16, padding: 16, paddingBottom: 28 },
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  title: { fontSize: 16, fontWeight: '800', color: colors.text },
  hint: { fontSize: 12, color: colors.textMuted, marginTop: 4 },
  search: { borderWidth: 1, borderColor: colors.border, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 9, marginVertical: 10, fontSize: 14 },
  step: { borderWidth: 1, borderColor: colors.border, borderRadius: 10, padding: 10, marginBottom: 6 },
  stepOn: { borderColor: '#7C3AED', backgroundColor: '#F5F3FF' },
  stepCode: { fontSize: 11, fontWeight: '700', color: colors.textMuted },
  stepName: { fontSize: 13, color: colors.text, marginTop: 2 },
  row: { flexDirection: 'row', gap: 8, alignItems: 'center', marginTop: 12 },
  action: { flex: 1, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center', backgroundColor: '#7C3AED', borderRadius: 10, paddingVertical: 12 },
  actionAlt: { backgroundColor: '#fff', borderWidth: 1, borderColor: '#7C3AED' },
  actionText: { color: '#fff', fontWeight: '700' },
});
