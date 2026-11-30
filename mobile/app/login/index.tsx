import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { api } from '@/api/client';
import { APP_NAME, APP_TAGLINE, LOGO, LOGO_RATIO } from '@/brand';
import { Feather } from '@/components/Feather';
import { registerPushToken } from '@/notifications';
import { useAuth, AuthUser } from '@/store/auth';
import { colors, HIT_SLOP } from '@/theme';

type OnboardRole = 'OWNER' | 'MAIN_CONTRACTOR';
type Mode = 'login' | 'register';

const PHONE_RE = /^(0|\+?84)\d{9,10}$/;
const cleanPhone = (p: string) => p.replace(/[\s.\-()]/g, '');

/**
 * Màn vào app chính: Đăng nhập (email HOẶC SĐT + mật khẩu) / Đăng ký (họ tên + email + SĐT + mật
 * khẩu). SĐT + mã OTP (login/otp.tsx) là lối vào phụ cho ai không muốn dùng mật khẩu.
 *
 * "Chọn vai trò" khi đăng ký chỉ để định hướng — vai trò thật gắn theo từng dự án
 * (ProjectMember.role), xem ghi chú ở store/auth.
 */
export default function Login() {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>('login');
  const isRegister = mode === 'register';
  const [name, setName] = useState('');
  const [identifier, setIdentifier] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [role, setRole] = useState<OnboardRole>('OWNER');
  const [showReferral, setShowReferral] = useState(false);
  const [referralCode, setReferralCode] = useState('');
  const [touched, setTouched] = useState(false);
  const [loading, setLoading] = useState(false);
  const setSession = useAuth((s) => s.setSession);
  const setJustRegistered = useAuth((s) => s.setJustRegistered);
  const qc = useQueryClient();

  const emailOk = /^\S+@\S+\.\S+$/.test(email.trim());
  const phoneOk = PHONE_RE.test(cleanPhone(phone));
  const errors: Record<string, string | null> = isRegister
    ? {
        name: !name.trim() ? 'Nhập họ và tên' : null,
        email: !emailOk ? 'Email không hợp lệ' : null,
        phone: !phoneOk ? 'Số điện thoại không hợp lệ (VD 0901 234 567)' : null,
        password: password.length < 6 ? 'Mật khẩu tối thiểu 6 ký tự' : null,
      }
    : {
        identifier: !identifier.trim() ? 'Nhập email hoặc số điện thoại' : null,
        password: !password ? 'Nhập mật khẩu' : null,
      };
  const canSubmit = Object.values(errors).every((e) => !e);
  // Chỉ báo lỗi sau lần bấm gửi đầu tiên — không đỏ cả form khi người dùng chưa kịp gõ.
  const err = (k: string) => (touched ? errors[k] : null);

  const switchMode = (m: Mode) => {
    setMode(m);
    setTouched(false);
  };

  const submit = async () => {
    setTouched(true);
    if (!canSubmit) return;
    setLoading(true);
    try {
      const res = await api<{ user: AuthUser; accessToken: string; refreshToken: string }>(
        isRegister ? '/auth/register' : '/auth/login',
        {
          method: 'POST',
          auth: false,
          body: isRegister
            ? {
                name: name.trim(),
                email: email.trim(),
                phone: cleanPhone(phone),
                password,
                referralCode: referralCode.trim() || undefined,
                // Gửi lên server để admin biết khách là Chủ nhà hay Nhà thầu (chọn đúng gói dùng thử).
                role,
              }
            : { identifier: identifier.trim(), password },
        },
      );
      qc.clear();
      setJustRegistered(isRegister);
      await setSession(isRegister ? { ...res.user, signupRole: role } : res.user, res.accessToken, res.refreshToken);
      registerPushToken();
    } catch (e) {
      Alert.alert(isRegister ? 'Không đăng ký được' : 'Không đăng nhập được', (e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const field = (key: string, label: string, input: React.ReactNode) => (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      {input}
      {!!err(key) && <Text style={styles.error}>{err(key)}</Text>}
    </View>
  );

  return (
    <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets contentContainerStyle={styles.scroll}>
        <Image source={LOGO} style={styles.logo} resizeMode="contain" accessibilityLabel={APP_NAME} />
        <Text style={styles.tagline}>{APP_TAGLINE}</Text>

        {/* Chuyển Đăng nhập / Đăng ký rõ ràng ngay đầu form thay vì link nhỏ ở cuối. */}
        <View style={styles.segment}>
          {(['login', 'register'] as const).map((m) => (
            <TouchableOpacity
              key={m}
              style={[styles.segmentItem, mode === m && styles.segmentItemOn]}
              onPress={() => switchMode(m)}
              accessibilityRole="tab"
              accessibilityState={{ selected: mode === m }}
            >
              <Text style={[styles.segmentText, mode === m && styles.segmentTextOn]}>
                {m === 'login' ? 'Đăng nhập' : 'Đăng ký'}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        {isRegister ? (
          <>
            {field(
              'name',
              'Họ và tên',
              <TextInput
                style={[styles.input, !!err('name') && styles.inputError]}
                placeholder="Nguyễn Văn An"
                placeholderTextColor={colors.textMuted}
                autoComplete="name"
                textContentType="name"
                value={name}
                onChangeText={setName}
              />,
            )}
            {field(
              'email',
              'Email',
              <TextInput
                style={[styles.input, !!err('email') && styles.inputError]}
                placeholder="an.nguyen@email.com"
                placeholderTextColor={colors.textMuted}
                keyboardType="email-address"
                autoCapitalize="none"
                autoComplete="email"
                textContentType="emailAddress"
                value={email}
                onChangeText={setEmail}
              />,
            )}
            {field(
              'phone',
              'Số điện thoại',
              <TextInput
                style={[styles.input, !!err('phone') && styles.inputError]}
                placeholder="0901 234 567"
                placeholderTextColor={colors.textMuted}
                keyboardType="phone-pad"
                autoComplete="tel"
                textContentType="telephoneNumber"
                value={phone}
                onChangeText={setPhone}
              />,
            )}
          </>
        ) : (
          field(
            'identifier',
            'Email hoặc số điện thoại',
            <TextInput
              style={[styles.input, !!err('identifier') && styles.inputError]}
              placeholder="Email hoặc 0901 234 567"
              placeholderTextColor={colors.textMuted}
              autoCapitalize="none"
              autoComplete="username"
              textContentType="username"
              value={identifier}
              onChangeText={setIdentifier}
            />,
          )
        )}

        {field(
          'password',
          'Mật khẩu',
          <View>
            <TextInput
              style={[styles.input, styles.passwordInput, !!err('password') && styles.inputError]}
              placeholder={isRegister ? 'Tối thiểu 6 ký tự' : '••••••••'}
              placeholderTextColor={colors.textMuted}
              secureTextEntry={!showPassword}
              autoCapitalize="none"
              autoComplete={isRegister ? 'new-password' : 'current-password'}
              textContentType={isRegister ? 'newPassword' : 'password'}
              value={password}
              onChangeText={setPassword}
              onSubmitEditing={isRegister ? undefined : submit}
              returnKeyType={isRegister ? 'next' : 'go'}
            />
            <TouchableOpacity
              style={styles.eye}
              onPress={() => setShowPassword((v) => !v)}
              accessibilityRole="button"
              accessibilityLabel={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
            >
              <Feather name={showPassword ? 'eye-off' : 'eye'} size={18} color={colors.textMuted} />
            </TouchableOpacity>
          </View>,
        )}

        {isRegister && (
          <>
            <Text style={styles.label}>Bạn là</Text>
            <View style={styles.roleRow}>
              {([
                ['OWNER', 'home', 'Chủ nhà', 'Theo dõi tiến độ'],
                ['MAIN_CONTRACTOR', 'tool', 'Nhà thầu', 'Quản lý dự án'],
              ] as const).map(([value, icon, title, hint]) => {
                const active = role === value;
                return (
                  <TouchableOpacity
                    key={value}
                    style={[styles.roleCard, active && styles.roleCardActive]}
                    onPress={() => setRole(value)}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: active }}
                  >
                    <Feather name={icon} size={22} color={active ? colors.primary : colors.textMuted} />
                    <Text style={[styles.roleTitle, active && styles.roleTitleActive]}>{title}</Text>
                    <Text style={styles.roleHint}>{hint}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            {showReferral ? (
              <TextInput
                style={[styles.input, { marginBottom: 14 }]}
                placeholder="Mã giới thiệu"
                placeholderTextColor={colors.textMuted}
                autoCapitalize="none"
                value={referralCode}
                onChangeText={setReferralCode}
              />
            ) : (
              <TouchableOpacity hitSlop={HIT_SLOP} onPress={() => setShowReferral(true)}>
                <Text style={styles.referralToggle}>+ Có mã giới thiệu?</Text>
              </TouchableOpacity>
            )}
          </>
        )}

        <TouchableOpacity
          style={[styles.button, loading && { opacity: 0.6 }]}
          disabled={loading}
          onPress={submit}
          accessibilityRole="button"
        >
          {loading ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <Text style={styles.buttonText}>{isRegister ? 'Tạo tài khoản' : 'Đăng nhập'}</Text>
          )}
        </TouchableOpacity>

        <View style={styles.dividerRow}>
          <View style={styles.dividerLine} />
          <Text style={styles.dividerText}>hoặc</Text>
          <View style={styles.dividerLine} />
        </View>

        <TouchableOpacity style={styles.otpButton} onPress={() => router.push('/login/otp')} accessibilityRole="button">
          <Feather name="smartphone" size={16} color={colors.text} />
          <Text style={styles.otpButtonText}>Đăng nhập bằng mã OTP</Text>
        </TouchableOpacity>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#fff' },
  scroll: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: 24, paddingVertical: 32 },
  logo: { width: 150, height: 150 / LOGO_RATIO, alignSelf: 'center' },
  tagline: { textAlign: 'center', color: colors.textMuted, fontSize: 13, marginTop: 8, marginBottom: 20 },
  segment: { flexDirection: 'row', backgroundColor: '#F1F5F4', borderRadius: 12, padding: 4, marginBottom: 18 },
  segmentItem: { flex: 1, minHeight: 40, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  segmentItemOn: {
    backgroundColor: '#fff',
    shadowColor: '#0F172A',
    shadowOpacity: 0.08,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  segmentText: { fontSize: 14, fontWeight: '600', color: colors.textMuted },
  segmentTextOn: { color: colors.primary, fontWeight: '700' },
  field: { marginBottom: 14 },
  label: { fontSize: 13, fontWeight: '600', color: colors.text, marginBottom: 6 },
  input: {
    backgroundColor: '#fff',
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: 12,
    paddingHorizontal: 14,
    minHeight: 48,
    fontSize: 15,
    color: colors.text,
  },
  inputError: { borderColor: colors.danger },
  passwordInput: { paddingRight: 48 },
  eye: { position: 'absolute', right: 0, top: 0, bottom: 0, width: 48, alignItems: 'center', justifyContent: 'center' },
  error: { color: colors.danger, fontSize: 12, marginTop: 4 },
  roleRow: { flexDirection: 'row', gap: 8, marginBottom: 14 },
  roleCard: {
    flex: 1,
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: 12,
    paddingVertical: 14,
    paddingHorizontal: 10,
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#fff',
  },
  roleCardActive: { borderWidth: 2, borderColor: colors.primary, backgroundColor: colors.primaryLight },
  roleTitle: { fontSize: 13, fontWeight: '700', color: colors.text },
  roleTitleActive: { color: colors.primary },
  roleHint: { fontSize: 11, color: colors.textMuted },
  referralToggle: { color: colors.textMuted, fontSize: 13, marginBottom: 14, textAlign: 'center' },
  button: { backgroundColor: colors.primary, borderRadius: 12, minHeight: 50, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
  buttonText: { color: '#fff', fontWeight: '700', fontSize: 16 },
  dividerRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginVertical: 18 },
  dividerLine: { flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: colors.border },
  dividerText: { color: colors.textMuted, fontSize: 12 },
  otpButton: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 48,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: colors.border,
  },
  otpButtonText: { color: colors.text, fontWeight: '600', fontSize: 14 },
});
