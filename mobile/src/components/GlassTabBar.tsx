import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, glass } from '@/theme';

/** Chiều cao phần viên kính (không tính safe area) — các thành phần nổi (VD bong bóng chat) canh theo số này. */
export const GLASS_TAB_BAR_HEIGHT = 64;
/** Khoảng hở dưới viên kính, phía trên safe area. */
export const GLASS_TAB_BAR_GAP = 10;

const INDICATOR_INSET = 5;
const SPRING = { damping: 18, stiffness: 220, mass: 0.8 };

/**
 * Thanh tab "Liquid Glass": viên kính mờ (frosted) nổi trên nền có đốm sáng xanh lá nhạt, tab đang
 * chọn là 1 giọt kính trong suốt trượt mượt (spring) tới, icon/chữ xanh primary theo logo.
 *
 * Thanh nằm trong luồng layout (không position absolute) để KHÔNG che nội dung/nút cuối các màn
 * hiện có — nên lớp kính làm mờ phần đốm sáng phía sau thay vì nội dung cuộn.
 *
 * Tab có `href: null` (expo-router chuyển thành `tabBarItemStyle: { display: 'none' }`) bị bỏ qua.
 */
export function GlassTabBar({ state, descriptors, navigation }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const [width, setWidth] = useState(0);

  const visible = state.routes.filter((r) => {
    const s = StyleSheet.flatten(descriptors[r.key].options.tabBarItemStyle as StyleProp<ViewStyle>);
    return s?.display !== 'none';
  });
  const activeKey = state.routes[state.index]?.key;
  const activeIdx = Math.max(0, visible.findIndex((r) => r.key === activeKey));
  const itemW = visible.length ? width / visible.length : 0;
  // 5 tab (màn dự án) trên điện thoại 375pt chỉ còn ~68pt/tab → chữ nhỏ hơn, viên chỉ báo sát mép hơn.
  const compact = visible.length >= 5;
  const inset = compact ? 2 : INDICATOR_INSET;

  const x = useSharedValue(0);
  useEffect(() => {
    if (itemW) x.value = withSpring(activeIdx * itemW, SPRING);
  }, [activeIdx, itemW, x]);
  const indicatorStyle = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));

  // Màn đang mở là tab ẩn (VD "progress" trong dự án) → không tô viên chỉ báo nào.
  const activeVisible = visible.some((r) => r.key === activeKey);

  return (
    <View
      style={[
        styles.root,
        { paddingBottom: insets.bottom + GLASS_TAB_BAR_GAP, paddingHorizontal: compact ? 10 : 16 },
      ]}
    >
      {/* Đốm sáng mềm phía sau để lớp kính có màu để làm mờ. */}
      <LinearGradient
        colors={[glass.glowLeft, 'transparent']}
        start={{ x: 0, y: 0.5 }}
        end={{ x: 1, y: 0.5 }}
        style={[styles.glow, { left: -20 }]}
        pointerEvents="none"
      />
      <LinearGradient
        colors={['transparent', glass.glowRight]}
        start={{ x: 0, y: 0.5 }}
        end={{ x: 1, y: 0.5 }}
        style={[styles.glow, { right: -20 }]}
        pointerEvents="none"
      />
      {/* Làm mờ mép trên của đốm sáng vào nền màn hình — tránh viền cứng. */}
      <LinearGradient
        colors={[colors.bg, 'rgba(247,248,250,0)']}
        locations={[0, 0.75]}
        style={StyleSheet.absoluteFill}
        pointerEvents="none"
      />

      <View style={styles.shadowWrap}>
        <View style={styles.pill} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
          <BlurView
            intensity={Platform.OS === 'android' ? 60 : 45}
            tint="light"
            experimentalBlurMethod="dimezisBlurView"
            style={StyleSheet.absoluteFill}
          />
          <LinearGradient
            colors={[glass.surfaceTop, glass.surfaceBottom]}
            start={{ x: 0, y: 0 }}
            end={{ x: 0, y: 1 }}
            style={StyleSheet.absoluteFill}
            pointerEvents="none"
          />
          {/* Viền sáng phía trên — điểm nhấn "liquid" của kính. */}
          <View style={styles.highlight} pointerEvents="none" />

          {activeVisible && itemW > 0 && (
            <Animated.View
              pointerEvents="none"
              style={[styles.indicatorWrap, { width: itemW, paddingHorizontal: inset }, indicatorStyle]}
            >
              <View style={styles.indicatorGlow}>
                <LinearGradient
                  colors={[glass.bubbleTop, glass.bubbleBottom]}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 0, y: 1 }}
                  style={styles.indicator}
                >
                  <LinearGradient
                    colors={['rgba(255,255,255,0.9)', 'rgba(255,255,255,0)']}
                    style={styles.indicatorShine}
                  />
                </LinearGradient>
              </View>
            </Animated.View>
          )}

          {visible.map((route) => {
            const { options } = descriptors[route.key];
            const focused = route.key === activeKey;
            const color = focused ? glass.activeTint : glass.inactiveTint;
            const label =
              typeof options.tabBarLabel === 'string'
                ? options.tabBarLabel
                : (options.title ?? route.name);

            const onPress = () => {
              const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
              if (!focused && !event.defaultPrevented) navigation.navigate(route.name, route.params);
            };
            const onLongPress = () => navigation.emit({ type: 'tabLongPress', target: route.key });

            return (
              <Pressable
                key={route.key}
                accessibilityRole="tab"
                accessibilityState={{ selected: focused }}
                accessibilityLabel={options.tabBarAccessibilityLabel ?? label}
                testID={options.tabBarButtonTestID}
                onPress={onPress}
                onLongPress={onLongPress}
                style={styles.item}
              >
                {options.tabBarIcon?.({ focused, color, size: 22 })}
                <Text
                  numberOfLines={1}
                  style={[
                    styles.label,
                    compact && styles.labelCompact,
                    // Máy hẹp (≤ 340pt) + 5 tab: thu chữ thêm để "Thành viên" vừa viên chỉ báo.
                    compact && itemW > 0 && itemW < 62 && { fontSize: 9.5 },
                    { color },
                    focused && styles.labelActive,
                  ]}
                >
                  {label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    backgroundColor: 'transparent',
    paddingTop: 8,
    paddingHorizontal: 16,
  },
  glow: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: '65%',
  },
  shadowWrap: {
    borderRadius: 32,
    backgroundColor: glass.shadowBase,
    shadowColor: glass.shadow,
    shadowOpacity: 0.1,
    shadowRadius: 22,
    shadowOffset: { width: 0, height: 10 },
    elevation: 10,
  },
  pill: {
    height: GLASS_TAB_BAR_HEIGHT,
    borderRadius: 32,
    overflow: 'hidden',
    flexDirection: 'row',
    borderWidth: StyleSheet.hairlineWidth * 2,
    borderColor: glass.border,
  },
  highlight: {
    position: 'absolute',
    top: 0,
    left: 24,
    right: 24,
    height: 1.5,
    borderRadius: 1,
    backgroundColor: 'rgba(255,255,255,0.95)',
  },
  indicatorWrap: {
    position: 'absolute',
    top: INDICATOR_INSET,
    bottom: INDICATOR_INSET,
    left: 0,
  },
  indicatorGlow: {
    flex: 1,
    borderRadius: 26,
    shadowColor: glass.shadow,
    shadowOpacity: 0.12,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 3 },
    elevation: 3,
    // Nền gần như trong suốt — Android cần có background thì elevation mới đổ bóng.
    backgroundColor: 'rgba(255,255,255,0.2)',
  },
  indicator: {
    flex: 1,
    borderRadius: 26,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: glass.bubbleRing,
  },
  indicatorShine: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: '65%',
  },
  item: {
    flex: 1,
    paddingHorizontal: 2,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  label: { fontSize: 11, fontWeight: '600', letterSpacing: 0.1 },
  labelCompact: { fontSize: 10, letterSpacing: -0.1 },
  labelActive: { fontWeight: '700' },
});
