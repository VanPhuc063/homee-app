import { useRouter, type Router } from 'expo-router';
import { TouchableOpacity } from 'react-native';
import { Feather } from '@/components/Feather';
import { colors } from '@/theme';

/**
 * Quay lại màn trước; nếu không có lịch sử (mở thẳng link, tải lại trang trên web, bấm thông báo)
 * thì về `fallback` thay vì đứng im — trước đây các màn này mất luôn nút quay về.
 */
export function goBack(router: Router, fallback = '/') {
  if (router.canGoBack()) router.back();
  else router.replace(fallback as never);
}

/** Màn quay về mặc định khi không có lịch sử, theo route + params. */
export function fallbackFor(name: string, params?: Record<string, unknown>) {
  const projectId = typeof params?.projectId === 'string' ? params.projectId : null;
  if (projectId) return `/project/${projectId}`;
  if (name.startsWith('subscription/') && name !== 'subscription/index') return '/subscription';
  if (name === 'affiliate/withdraw') return '/affiliate';
  if (name === 'tip/[id]') return '/tips';
  return '/';
}

export function BackButton({ fallback = '/', color = colors.primary }: { fallback?: string; color?: string }) {
  const router = useRouter();
  return (
    <TouchableOpacity
      onPress={() => goBack(router, fallback)}
      hitSlop={12}
      style={{ paddingHorizontal: 12, paddingVertical: 4 }}
      accessibilityLabel="Quay lại"
    >
      <Feather name="chevron-left" size={26} color={color} />
    </TouchableOpacity>
  );
}
