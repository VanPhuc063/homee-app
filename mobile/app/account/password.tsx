import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Stack, useRouter } from 'expo-router';
import { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { api } from '@/api/client';
import { Feather } from '@/components/Feather';
import { ErrorView, LoadingView } from '@/components/StateViews';
import { colors } from '@/theme';

interface MeBasic {
  phone: string | null;
  email: string | null;
  hasPassword: boolean;
}

/**
 * Đặt / đổi mật khẩu đăng nhập (mở từ Hồ sơ).
 * - Tài khoản cũ đăng nhập bằng OTP (chưa có mật khẩu): đặt mật khẩu lần đầu, kèm email nếu chưa có
 *   → từ nay đăng nhập được bằng SĐT/email + mật khẩu.
 * - Đã có mật khẩu: nhập mật khẩu hiện tại rồi đổi.
 */
export default function PasswordScreen() {
  const router = useRouter();
  const qc = useQueryClient();
  const { data: me, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['me-full'],
    queryFn: () => api<MeBasic>('/me'),
  });
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [email, setEmail] = useState('');
  const [show, setShow] = useState(false);
  const [touched, setTouched] = useState(false);

  const firstTime = !!me && !me.hasPassword;
  const needEmailField = !!me && !me.email;
  const errors = {
    current: !firstTime && !current ? 'Nhập mật khẩu hiện tại' : null,
    next: next.length < 6 ? 'Mật khẩu mới tối thiểu 6 ký tự' : null,
    confirm: confirm !== next ? 'Mật khẩu nhập lại không khớp' : null,
    email: email.trim() && !/^\S+@\S+\.\S+$/.test(email.trim()) ? 'Email không hợp lệ' : null,
  };
  const valid = Object.values(errors).every((e) => !e);
  const err = (k: keyof typeof errors) => (touched ? errors[k] : null);

  const save = useMutation({
    mutationFn: () =>
      api<{ ok: boolean; email: string | null }>('/me/password', {
        method: 'POST',
        body: {
          currentPassword: firstTime ? undefined : current,
          newPassword: next,
          email: needEmailField && email.trim() ? email.trim() : undefined,
        },
      }),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ['me-full'] });
      const ways = [me?.phone && 'số điện thoại', r.email && 'email'].filter(Boolean).join(' hoặc ');
      Alert.alert(
        firstTime ? 'Đã đặt mật khẩu' : 'Đã đổi mật khẩu',
        `Từ lần sau bạn có thể đăng nhập bằng ${ways || 'tài khoản'} + mật khẩu này.`,
        [{ text: 'Xong', onPress: () => router.back() }],
      );
    },
    onError: (e) => Alert.alert('Không lưu được', (e as Error).message),
  });

  const submit = () => {
    setTouched(true);
    if (valid && !save.isPending) save.mutate();
  };

  if (isLoading) return <LoadingView fullScreen />;
  if (isError || !me) return <ErrorView fullScreen error={error} onRetry={refetch} />;

  const input = (
    key: keyof typeof errors,
    label: string,
    value: string,
    onChange: (v: string) => void,
    props: Partial<React.ComponentProps<typeof TextInput>> = {},
  ) => (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        style={[styles.input, !!err(key) && styles.inputError]}
        value={value}
        onChangeText={onChange}
        placeholderTextColor={colors.textMuted}
        autoCapitalize="none"
        {...props}
      />
      {!!err(key) && <Text style={styles.error}>{err(key)}</Text>}
    </View>
  );

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={{ padding: 16, paddingBottom: 40 }}
      keyboardShouldPersistTaps="handled"
      automaticallyAdjustKeyboardInsets
    >
      <Stack.Screen options={{ title: firstTime ? 'Đặt mật khẩu' : 'Đổi mật khẩu' }} />

      <View style={styles.hint}>
        <Feather name={firstTime ? 'key' : 'lock'} size={18} color={colors.primary} />
        <Text style={styles.hintText}>
          {firstTime
            ? 'Tài khoản của bạn đang đăng nhập bằng mã OTP. Đặt mật khẩu để lần sau đăng nhập bằng số điện thoại hoặc email + mật khẩu, không cần chờ mã.'
            : 'Nhập mật khẩu hiện tại rồi chọn mật khẩu mới.'}
        </Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.account}>
          Tài khoản: <Text style={{ fontWeight: '700' }}>{[me.phone, me.email].filter(Boolean).join(' · ')}</Text>
        </Text>

        {!firstTime &&
          input('current', 'Mật khẩu hiện tại', current, setCurrent, {
            secureTextEntry: !show,
            autoComplete: 'current-password',
            textContentType: 'password',
            placeholder: '••••••••',
          })}
        {needEmailField &&
          input('email', 'Email (tuỳ chọn — để đăng nhập bằng email)', email, setEmail, {
            keyboardType: 'email-address',
            autoComplete: 'email',
            textContentType: 'emailAddress',
            placeholder: 'an.nguyen@email.com',
          })}
        {input('next', firstTime ? 'Mật khẩu' : 'Mật khẩu mới', next, setNext, {
          secureTextEntry: !show,
          autoComplete: 'new-password',
          textContentType: 'newPassword',
          placeholder: 'Tối thiểu 6 ký tự',
        })}
        {input('confirm', 'Nhập lại mật khẩu', confirm, setConfirm, {
          secureTextEntry: !show,
          autoComplete: 'new-password',
          textContentType: 'newPassword',
          placeholder: 'Nhập lại để chắc chắn',
          returnKeyType: 'done',
          onSubmitEditing: submit,
        })}

        <TouchableOpacity style={styles.showRow} onPress={() => setShow((v) => !v)} hitSlop={8}>
          <Feather name={show ? 'eye-off' : 'eye'} size={16} color={colors.textMuted} />
          <Text style={styles.showText}>{show ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.button, save.isPending && { opacity: 0.6 }]}
          onPress={submit}
          disabled={save.isPending}
          accessibilityRole="button"
        >
          {save.isPending ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <Text style={styles.buttonText}>{firstTime ? 'Đặt mật khẩu' : 'Đổi mật khẩu'}</Text>
          )}
        </TouchableOpacity>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  hint: {
    flexDirection: 'row',
    gap: 10,
    backgroundColor: colors.primaryLight,
    borderRadius: 12,
    padding: 14,
    marginBottom: 14,
  },
  hintText: { flex: 1, color: colors.text, fontSize: 13, lineHeight: 19 },
  card: { backgroundColor: colors.card, borderRadius: 14, borderWidth: 1, borderColor: colors.border, padding: 16 },
  account: { color: colors.textMuted, fontSize: 13, marginBottom: 14 },
  field: { marginBottom: 14 },
  label: { fontSize: 13, fontWeight: '600', color: colors.text, marginBottom: 6 },
  input: {
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: 12,
    paddingHorizontal: 14,
    minHeight: 48,
    fontSize: 15,
    color: colors.text,
    backgroundColor: '#fff',
  },
  inputError: { borderColor: colors.danger },
  error: { color: colors.danger, fontSize: 12, marginTop: 4 },
  showRow: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', marginBottom: 16, minHeight: 32 },
  showText: { color: colors.textMuted, fontSize: 13 },
  button: { backgroundColor: colors.primary, borderRadius: 12, minHeight: 50, alignItems: 'center', justifyContent: 'center' },
  buttonText: { color: '#fff', fontWeight: '700', fontSize: 16 },
});
