import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { FlatList, RefreshControl, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { api } from '@/api/client';
import { ErrorView, LoadingView, usePullToRefresh } from '@/components/StateViews';
import { AdPopup, useAdsAllowed } from '@/ads/Ads';
import { useAuth } from '@/store/auth';
import { colors, projectStatusMeta, roleLabel } from '@/theme';
import type { Project } from '@/types';

export default function Projects() {
  const router = useRouter();
  const { user } = useAuth();
  const adsAllowed = useAdsAllowed();

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['projects'],
    queryFn: () => api<Project[]>('/projects'),
  });
  const { refreshing, onRefresh } = usePullToRefresh(refetch);

  const myRole = (p: Project) => p.members.find((m) => m.userId === user?.id)?.role;
  const progress = (p: Project) => {
    const done = p.phases.filter((ph) => ph.status === 'DONE').length;
    return `${done}/${p.phases.length} hạng mục`;
  };

  return (
    <View style={styles.container}>
      <AdPopup enabled={adsAllowed} />
      {isLoading ? (
        <LoadingView fullScreen label="Đang tải công trình…" />
      ) : isError && !data ? (
        <ErrorView fullScreen error={error} onRetry={refetch} />
      ) : (
      <FlatList
        data={data ?? []}
        keyExtractor={(p) => p.id}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
        contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 90 }}
        ListHeaderComponent={
          <>
            <Text style={styles.hello}>Xin chào, {user?.name}</Text>
            {(data ?? []).length === 0 && (
              <View style={styles.welcome}>
                <Text style={styles.welcomeText}>
                  Đây là bước quan trọng trong việc quyết định các bước thi công trong hợp đồng xây dựng của quý
                  khách. Nên xem chi tiết hạng mục hợp đồng đã thống nhất với thầu để chọn các bước hợp lý.
                  {'\n\n'}App đã soạn sẵn những bước chuẩn và chi tiết — quý khách có thể mời thầu tham gia để
                  thêm hoặc bớt các hạng mục trong hợp đồng.
                </Text>
              </View>
            )}
          </>
        }
        renderItem={({ item }) => (
          <TouchableOpacity style={styles.card} onPress={() => router.push(`/project/${item.id}`)}>
            <View style={{ flex: 1 }}>
              <Text style={styles.cardTitle}>{item.name}</Text>
              {!!item.address && <Text style={styles.cardSub}>{item.address}</Text>}
              <Text style={styles.cardMeta}>
                {progress(item)} · Vai trò: {roleLabel[myRole(item) ?? ''] ?? 'Chưa rõ'}
              </Text>
            </View>
            <Text style={[styles.badge, item.status === 'ACTIVE' && styles.badgeActive]}>
              {projectStatusMeta[item.status]?.label ?? item.status}
            </Text>
          </TouchableOpacity>
        )}
      />
      )}

      <TouchableOpacity style={styles.fab} onPress={() => router.push('/create-project')}>
        <Text style={{ color: '#fff', fontWeight: '700' }}>+ Tạo dự án</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  loadingContainer: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  hello: { fontSize: 18, fontWeight: '700', color: colors.text, marginBottom: 8 },
  welcome: { backgroundColor: colors.primary, borderRadius: 24, paddingVertical: 28, paddingHorizontal: 20, marginTop: 8 },
  welcomeText: { color: '#fff', fontSize: 15, lineHeight: 23, textAlign: 'center' },
  card: {
    backgroundColor: colors.card,
    borderRadius: 16,
    padding: 16,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
  },
  cardTitle: { fontSize: 16, fontWeight: '700', color: colors.text },
  cardSub: { color: colors.textMuted, marginTop: 2 },
  cardMeta: { color: colors.primary, marginTop: 6, fontSize: 13, fontWeight: '600' },
  badge: {
    fontSize: 11,
    color: colors.textMuted,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
    overflow: 'hidden',
  },
  badgeActive: { color: colors.success, borderColor: colors.success },
  fab: {
    position: 'absolute',
    right: 16,
    bottom: 20,
    left: 16,
    backgroundColor: colors.primary,
    borderRadius: 14,
    padding: 16,
    alignItems: 'center',
  },
});
