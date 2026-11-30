import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { PanResponder, Platform, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, glass } from '@/theme';

/** Chiều cao phần viên kính (không tính safe area) — các thành phần nổi (VD bong bóng chat) canh theo số này. */
export const GLASS_TAB_BAR_HEIGHT = 64;
/** Khoảng hở dưới viên kính trên máy KHÔNG có thanh home (Android nút cứng, web). */
export const GLASS_TAB_BAR_GAP = 10;
const TOP_PAD = 8;

/**
 * Đệm dưới viên kính. Máy có thanh home (iPhone, insets.bottom ≈ 34): lấn vào vùng an toàn, chỉ
 * chừa ~20pt cho thanh home — để cả safe area + 10 thì viên kính nổi quá cao (feedback người dùng).
 */
export function glassTabBarBottomPad(insetBottom: number) {
  return insetBottom > 0 ? Math.max(insetBottom - 14, 8) : GLASS_TAB_BAR_GAP;
}
/** Tổng chiều cao thanh tab (đệm trên + viên kính + đệm dưới) — cho thành phần nổi canh phía trên. */
export function glassTabBarTotalHeight(insetBottom: number) {
  return TOP_PAD + GLASS_TAB_BAR_HEIGHT + glassTabBarBottomPad(insetBottom);
}

type DragStore = {
  width: number;
  count: number;
  start: number;
  goTo: (i: number) => void;
  responder: ReturnType<typeof PanResponder.create> | null;
};
/** Dữ liệu vuốt theo navigator (state.key) — xem giải thích ở chỗ dùng trong GlassTabBar. */
const DRAG_STORES = new Map<string, DragStore>();
function dragStoreFor(key: string, goTo: (i: number) => void, count: number): DragStore {
  let s = DRAG_STORES.get(key);
  if (!s) {
    s = { width: 0, count, start: 0, goTo, responder: null };
    DRAG_STORES.set(key, s);
  }
  return s;
}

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
  // Đang kéo: giọt kính phóng nhẹ như "nhấc lên" theo ngón tay.
  const lift = useSharedValue(1);
  const indicatorStyle = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }, { scale: lift.value }] }));

  const goTo = (i: number) => {
    const route = visible[i];
    if (!route) return;
    if (route.key === activeKey) {
      x.value = withSpring(activeIdx * itemW, SPRING); // thả lại đúng tab cũ → trượt về chỗ cũ
      return;
    }
    const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
    if (!event.defaultPrevented) navigation.navigate(route.name, route.params);
    else x.value = withSpring(activeIdx * itemW, SPRING);
  };

  // Vuốt ngang trên thanh để chuyển trang: giọt kính chạy theo ngón tay, thả ra dừng ở tab gần nhất;
  // vuốt nhanh (fling) thì sang tab kế bên. Bấm thường vẫn do Pressable của từng tab xử lý — PanResponder
  // chỉ "giành" cử chỉ khi kéo NGANG > 10pt (lúc đó Pressable bị huỷ, không tính là bấm); kéo dọc thì
  // bỏ qua. Dùng PanResponder (JS) thay vì react-native-gesture-handler: GestureDetector trên web giữ
  // callback của lần gắn đầu (lúc chưa đo được độ rộng = 0) nên vuốt không bao giờ chuyển trang.
  //
  // Dữ liệu cử chỉ lưu theo state.key của navigator (bảng dùng chung cấp module), KHÔNG theo instance:
  // trên web, RN-web gắn bộ xử lý cử chỉ vào DOM theo LẦN GẮN ĐẦU — ở dev là instance tạm StrictMode tạo
  // rồi bỏ — nên mọi ref/state của instance thật nó đều không thấy (độ rộng luôn = 0). Instance tạm và
  // thật có cùng state.key → đọc chung 1 bản ghi. Độ rộng ghi trong onLayout, điều hướng/số tab trong
  // useLayoutEffect (sau commit).
  const drag = dragStoreFor(state.key, goTo, visible.length);
  useLayoutEffect(() => {
    drag.goTo = goTo;
    drag.count = visible.length;
  });
  if (!drag.responder) {
    const itemWOf = () => (drag.count ? drag.width / drag.count : 0);
    drag.responder = PanResponder.create({
      onMoveShouldSetPanResponderCapture: (_, g) =>
        itemWOf() > 0 && Math.abs(g.dx) > 10 && Math.abs(g.dx) > Math.abs(g.dy) * 1.2,
      onPanResponderGrant: () => {
        drag.start = x.value;
        lift.value = withSpring(1.06, SPRING);
      },
      onPanResponderMove: (_, g) => {
        const w = itemWOf();
        x.value = Math.min(Math.max(drag.start + g.dx, -w * 0.15), (drag.count - 1) * w + w * 0.15);
      },
      onPanResponderRelease: (_, g) => {
        const w = itemWOf();
        lift.value = withSpring(1, SPRING);
        let target = Math.round(x.value / w);
        const from = Math.round(drag.start / w);
        // vx của PanResponder tính theo pt/ms → 0.5 ≈ 500pt/s
        if (target === from && Math.abs(g.vx) > 0.5) target = from + (g.vx > 0 ? 1 : -1);
        target = Math.min(Math.max(target, 0), drag.count - 1);
        x.value = withSpring(target * w, SPRING);
        drag.goTo(target);
      },
      onPanResponderTerminate: () => {
        const w = itemWOf();
        lift.value = withSpring(1, SPRING);
        x.value = withSpring(Math.round(drag.start / w) * w, SPRING);
      },
      onPanResponderTerminationRequest: () => false,
    });
  }
  const pan = drag.responder;

  // Màn đang mở là tab ẩn (VD "progress" trong dự án) → không tô viên chỉ báo nào.
  const activeVisible = visible.some((r) => r.key === activeKey);

  return (
    <View
      style={[
        styles.root,
        { paddingBottom: glassTabBarBottomPad(insets.bottom), paddingHorizontal: compact ? 10 : 16 },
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
        <View
          {...pan.panHandlers}
          style={styles.pill}
          onLayout={(e) => {
            drag.width = e.nativeEvent.layout.width;
            setWidth(e.nativeEvent.layout.width);
          }}
        >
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
    paddingTop: TOP_PAD,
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
