import { useIsMutating } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors } from '@/theme';

/**
 * Thanh chạy mỏng trên cùng màn hình khi có thao tác đang gửi lên server (mọi useMutation: gửi
 * comment, duyệt, xoá, lưu…). Bấm nút là thấy phản hồi ngay, không có cảm giác "app bị đơ" dù nút
 * đó chưa có spinner riêng. Chỉ hiện nếu chờ quá 120ms để thao tác nhanh không nháy.
 */
export function GlobalBusyBar() {
  const busy = useIsMutating() > 0;
  const [show, setShow] = useState(false);
  const insets = useSafeAreaInsets();
  const x = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!busy) {
      setShow(false);
      return;
    }
    const t = setTimeout(() => setShow(true), 120);
    return () => clearTimeout(t);
  }, [busy]);

  useEffect(() => {
    if (!show) return;
    x.setValue(0);
    const loop = Animated.loop(
      Animated.timing(x, { toValue: 1, duration: 1100, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
    );
    loop.start();
    return () => loop.stop();
  }, [show, x]);

  if (!show) return null;
  return (
    <View pointerEvents="none" style={[styles.track, { top: insets.top }]}>
      <Animated.View
        style={[
          styles.bar,
          { transform: [{ translateX: x.interpolate({ inputRange: [0, 1], outputRange: [-160, 480] }) }] },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  track: { position: 'absolute', left: 0, right: 0, height: 3, overflow: 'hidden', zIndex: 9999, backgroundColor: 'rgba(22,163,74,0.15)' },
  bar: { width: 160, height: 3, borderRadius: 2, backgroundColor: colors.primary },
});
