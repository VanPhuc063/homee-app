import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { api } from '@/api/client';
import { Feather } from '@/components/Feather';
import { colors } from '@/theme';

/**
 * V1 — mỗi sáng hỏi thầu 1 lần khi mở công trình: "Hôm nay có nhập vật tư?". "Có" mở form nhập vật
 * tư; "Không" ghi nhận hôm nay không có vật tư rồi sang tab Báo cáo. Server quyết định có hỏi không
 * (chỉ thầu, công trình đang thi công, hôm nay chưa trả lời và chưa nhập món nào).
 */
export function MorningMaterialPrompt({ projectId }: { projectId: string }) {
  const router = useRouter();
  const qc = useQueryClient();
  const [later, setLater] = useState(false);
  const { data } = useQuery({
    queryKey: ['material-day', projectId],
    queryFn: () => api<{ date: string; ask: boolean }>(`/projects/${projectId}/material-day`),
    staleTime: 10 * 60 * 1000,
  });
  const answer = useMutation({
    mutationFn: (a: 'YES' | 'NONE') => api(`/projects/${projectId}/material-day`, { method: 'POST', body: { answer: a } }),
    onSuccess: (_d, a) => {
      qc.setQueryData(['material-day', projectId], { date: data?.date, ask: false });
      qc.invalidateQueries({ queryKey: ['material-log', projectId] });
      if (a === 'YES') router.navigate(`/project/${projectId}/materials?add=1`);
      else router.navigate(`/project/${projectId}/reports`);
    },
  });

  if (!data?.ask || later) return null;
  return (
    <Modal transparent animationType="fade" visible onRequestClose={() => setLater(true)}>
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <View style={styles.icon}>
            <Feather name="package" size={22} color={colors.primary} />
          </View>
          <Text style={styles.title}>Hôm nay có nhập vật tư không?</Text>
          <Text style={styles.sub}>Mỗi món cần ảnh hoá đơn và 1 clip kiểm tra quay tại công trình.</Text>
          <TouchableOpacity style={styles.primary} disabled={answer.isPending} onPress={() => answer.mutate('YES')}>
            {answer.isPending && answer.variables === 'YES' ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <Text style={styles.primaryText}>Có · Nhập vật tư</Text>
            )}
          </TouchableOpacity>
          <TouchableOpacity style={styles.secondary} disabled={answer.isPending} onPress={() => answer.mutate('NONE')}>
            <Text style={styles.secondaryText}>Không · Sang Báo cáo</Text>
          </TouchableOpacity>
          <Text style={styles.hint}>Chọn "Không" thì app ghi nhận hôm nay không có vật tư.</Text>
          <TouchableOpacity onPress={() => setLater(true)}>
            <Text style={styles.later}>Để sau</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center', padding: 24 },
  card: { width: '100%', maxWidth: 380, backgroundColor: colors.card, borderRadius: 18, padding: 20, alignItems: 'stretch' },
  icon: {
    alignSelf: 'center',
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  title: { fontSize: 18, fontWeight: '800', color: colors.text, textAlign: 'center' },
  sub: { fontSize: 13, color: colors.textMuted, textAlign: 'center', marginTop: 6, marginBottom: 16 },
  primary: { backgroundColor: colors.primary, borderRadius: 12, paddingVertical: 14, alignItems: 'center', minHeight: 50, justifyContent: 'center' },
  primaryText: { color: '#fff', fontWeight: '800', fontSize: 15 },
  secondary: { borderWidth: 1.5, borderColor: colors.border, borderRadius: 12, paddingVertical: 13, alignItems: 'center', marginTop: 10 },
  secondaryText: { color: colors.text, fontWeight: '700', fontSize: 15 },
  hint: { fontSize: 11, color: colors.textMuted, textAlign: 'center', marginTop: 10 },
  later: { textAlign: 'center', color: colors.textMuted, paddingTop: 10, fontWeight: '600' },
});
