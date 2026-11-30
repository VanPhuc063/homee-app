import { ScrollView, StyleSheet, Text, TouchableOpacity } from 'react-native';
import { CHIP_HIT_SLOP, colors } from '@/theme';

/**
 * Hàng chip lọc cuộn ngang — thay cho hàng chữ trơn (vùng chạm chỉ ~14pt, tràn ngang khi nhiều
 * danh mục). Chip cao 36pt + hitSlop ≈ 44pt, trạng thái đang chọn có nền + viền, không chỉ đổi màu chữ.
 */
export function FilterChips<T extends string>({
  options,
  value,
  onChange,
}: {
  options: readonly T[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.row}
      style={styles.scroll}
      keyboardShouldPersistTaps="handled"
    >
      {options.map((c) => {
        const on = c === value;
        return (
          <TouchableOpacity
            key={c}
            onPress={() => onChange(c)}
            hitSlop={CHIP_HIT_SLOP}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            style={[styles.chip, on && styles.chipOn]}
          >
            <Text style={[styles.text, on && styles.textOn]}>{c}</Text>
          </TouchableOpacity>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { marginVertical: 12, marginHorizontal: -16, flexGrow: 0 },
  row: { gap: 8, paddingHorizontal: 16 },
  chip: {
    minHeight: 36,
    paddingHorizontal: 14,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
    justifyContent: 'center',
  },
  chipOn: { backgroundColor: colors.primaryLight, borderColor: colors.primary },
  text: { fontSize: 13, fontWeight: '500', color: colors.text },
  textOn: { color: colors.primary, fontWeight: '700' },
});
