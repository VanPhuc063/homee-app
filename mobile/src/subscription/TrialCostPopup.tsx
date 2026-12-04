import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { api } from '@/api/client';
import { Feather } from '@/components/Feather';
import * as SecureStore from '@/storage';
import { colors } from '@/theme';
import type { Project } from '@/types';

/** Popup hiện sau khi dùng được bao nhiêu ngày (giám đốc 2026-12: "sau khi xài 3 ngày"). */
const SHOW_AFTER_DAYS = 3;
/** Khớp thời gian dùng thử của backend (61 ngày tính từ trialStartedAt/createdAt). */
const TRIAL_DAYS = 61;

/**
 * Popup chi phí dùng thử — chỉ người trả tiền của dự án, chỉ khi chưa có gói trả phí, hiện 1 lần
 * mỗi dự án sau khi đã dùng được 3 ngày (không làm phiền ngay lúc vừa tạo dự án).
 */
export function TrialCostPopup({ projectId }: { projectId: string }) {
  const router = useRouter();
  const [visible, setVisible] = useState(false);
  const { data: projects } = useQuery({ queryKey: ['projects'], queryFn: () => api<Project[]>('/projects') });
  const { data: status } = useQuery({
    queryKey: ['subscription-status'],
    queryFn: () => api<{ plan: { isTrial?: boolean } | null }>('/me/subscription'),
  });
  const project = projects?.find((p) => p.id === projectId);
  const from = project?.trialStartedAt ?? project?.createdAt;
  const usedDays = from ? Math.floor((Date.now() - new Date(from).getTime()) / 864e5) : 0;
  const daysLeft = Math.max(0, TRIAL_DAYS - usedDays);
  const paid = !!status?.plan && !status.plan.isTrial;
  const eligible =
    !!project?.isBillingOwner && !!status && !paid && !project.readOnly && usedDays >= SHOW_AFTER_DAYS && daysLeft > 0;

  useEffect(() => {
    if (!eligible) return;
    const key = `trialCost.${projectId}`;
    let cancelled = false;
    SecureStore.getItemAsync(key)
      .catch(() => null)
      .then((seen) => {
        if (cancelled || seen) return;
        setVisible(true);
        SecureStore.setItemAsync(key, '1').catch(() => {});
      });
    return () => {
      cancelled = true;
    };
  }, [eligible, projectId]);

  const close = () => setVisible(false);
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={close}>
      <View style={styles.backdrop}>
        <View style={styles.popup}>
          <View style={styles.icon}>
            <Feather name="credit-card" size={24} color={colors.primary} />
          </View>
          <Text style={styles.title}>Bạn đã dùng {usedDays} ngày</Text>
          <Text style={styles.body}>
            Dự án “{project?.name}” còn {daysLeft} ngày dùng thử miễn phí. Xem chi phí các gói để tiếp tục báo cáo
            hằng ngày khi hết hạn dùng thử.
          </Text>
          <View style={styles.note}>
            <Text style={styles.noteText}>• Dữ liệu cũ luôn được giữ, vẫn xem và xuất PDF</Text>
            <Text style={styles.noteText}>• Thanh toán xong mở lại ngay</Text>
          </View>
          <TouchableOpacity
            style={styles.btn}
            onPress={() => {
              close();
              router.push('/subscription');
            }}
          >
            <Text style={styles.btnText}>Xem gói & chi phí</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={close} hitSlop={12}>
            <Text style={styles.later}>Để sau</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', alignItems: 'center', justifyContent: 'center', padding: 28 },
  popup: { backgroundColor: '#fff', borderRadius: 18, padding: 22, alignItems: 'center', width: '100%', maxWidth: 380 },
  icon: {
    width: 52,
    height: 52,
    borderRadius: 16,
    backgroundColor: colors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { fontSize: 18, fontWeight: '800', color: colors.text, marginTop: 12, textAlign: 'center' },
  body: { fontSize: 13, color: colors.text, textAlign: 'center', marginTop: 8, lineHeight: 19 },
  note: { alignSelf: 'stretch', backgroundColor: '#F9FAFB', borderRadius: 10, padding: 10, marginTop: 12, gap: 2 },
  noteText: { fontSize: 12, color: colors.textMuted },
  btn: {
    backgroundColor: colors.primary,
    borderRadius: 12,
    paddingVertical: 13,
    alignSelf: 'stretch',
    alignItems: 'center',
    marginTop: 16,
  },
  btnText: { color: '#fff', fontWeight: '800', fontSize: 15 },
  later: { fontSize: 13, color: colors.textMuted, marginTop: 12, textAlign: 'center' },
});
