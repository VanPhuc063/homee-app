import { useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Feather } from '@/components/Feather';
import { colors } from '@/theme';

/** Ô nhập mã khuyến mãi + nút áp dụng; dùng ở màn thanh toán (mã giảm %) và trang Gói (mã dùng thử). */
export function PromoCodeInput({
  onSubmit,
  pending,
  error,
  success,
  buttonLabel = 'Áp dụng',
}: {
  onSubmit: (code: string) => void;
  pending?: boolean;
  error?: string | null;
  success?: string | null;
  buttonLabel?: string;
}) {
  const [code, setCode] = useState('');
  const clean = code.trim();
  return (
    <View>
      <View style={styles.row}>
        <View style={styles.inputWrap}>
          <Feather name="tag" size={15} color={colors.textMuted} />
          <TextInput
            value={code}
            onChangeText={(t) => setCode(t.toUpperCase())}
            placeholder="Nhập mã khuyến mãi"
            placeholderTextColor={colors.textMuted}
            autoCapitalize="characters"
            autoCorrect={false}
            style={styles.input}
            returnKeyType="done"
            onSubmitEditing={() => clean && onSubmit(clean)}
          />
        </View>
        <TouchableOpacity
          style={[styles.btn, (!clean || pending) && { opacity: 0.5 }]}
          disabled={!clean || pending}
          onPress={() => onSubmit(clean)}
        >
          {pending ? <ActivityIndicator color="#fff" size="small" /> : <Text style={styles.btnText}>{buttonLabel}</Text>}
        </TouchableOpacity>
      </View>
      {!!error && <Text style={styles.error}>{error}</Text>}
      {!!success && <Text style={styles.success}>{success}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 8 },
  inputWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    backgroundColor: '#fff',
    minHeight: 44,
  },
  input: { flex: 1, fontSize: 14, fontWeight: '700', letterSpacing: 0.5, color: colors.text, paddingVertical: 10 },
  btn: { backgroundColor: colors.primary, borderRadius: 10, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center', minHeight: 44 },
  btnText: { color: '#fff', fontWeight: '800', fontSize: 14 },
  error: { color: colors.danger, fontSize: 12, marginTop: 6 },
  success: { color: colors.primary, fontSize: 12, fontWeight: '700', marginTop: 6 },
});
