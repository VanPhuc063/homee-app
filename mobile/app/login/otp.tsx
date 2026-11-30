import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { api } from '@/api/client';
import { APP_NAME, LOGO, LOGO_RATIO } from '@/brand';
import { Feather } from '@/components/Feather';
import { registerPushToken } from '@/notifications';
import { useAuth, AuthUser } from '@/store/auth';
import { colors, HIT_SLOP } from '@/theme';

const OTP_LENGTH = 6;

/**
 * 6 ô riêng biệt nhưng thực chất chỉ là hiển thị — bàn phím thật gõ vào 1 TextInput ẩn (invisible,
 * phủ toàn bộ hàng ô) để tránh phải tự quản lý focus/backspace giữa 6 input riêng (dễ lỗi trên
 * RN, nhất là paste hoặc autofill OTP từ SMS). Chạm vào bất kỳ ô nào cũng focus vào input ẩn đó.
 */
function OtpInput({
  value,
  onChange,
  autoFocus,
}: {
  value: string;
  onChange: (v: string) => void;
  autoFocus?: boolean;
}) {
  const inputRef = useRef<TextInput>(null);

  useEffect(() => {
    if (autoFocus) {
      const t = setTimeout(() => inputRef.current?.focus(), 250);
      return () => clearTimeout(t);
    }
  }, [autoFocus]);

  return (
    <TouchableOpacity
      activeOpacity={1}
      style={styles.otpRow}
      onPress={() => inputRef.current?.focus()}
    >
      {Array.from({ length: OTP_LENGTH }).map((_, i) => {
        const digit = value[i];
        const isCursor = i === value.length;
        return (
          <View key={i} style={[styles.otpBox, isCursor && styles.otpBoxActive]}>
            <Text style={styles.otpDigit}>{digit ?? ''}</Text>
          </View>
        );
      })}
      <TextInput
        ref={inputRef}
        value={value}
        onChangeText={(t) => onChange(t.replace(/[^0-9]/g, '').slice(0, OTP_LENGTH))}
        keyboardType="number-pad"
        maxLength={OTP_LENGTH}
        style={styles.otpHiddenInput}
        // Không dùng opacity 0 (iOS đôi khi bỏ qua input ẩn hoàn toàn) — để 1px là đủ vô hình.
        textContentType="oneTimeCode"
        autoComplete="sms-otp"
      />
    </TouchableOpacity>
  );
}

// Lối vào phụ: SĐT + mã OTP (gửi qua Zalo, không được thì SMS) — cho ai không muốn dùng mật khẩu.
// Luồng chính là email/SĐT + mật khẩu (login/index.tsx). Vai trò + mã giới thiệu chọn ở form Đăng ký.

export default function LoginPhone() {
  const router = useRouter();
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [loading, setLoading] = useState(false);
  const [channel, setChannel] = useState<'ZALO' | 'SMS' | null>(null);
  const setSession = useAuth((s) => s.setSession);
  const qc = useQueryClient();

  const requestOtp = async () => {
    setLoading(true);
    try {
      const res = await api<{ channel: 'ZALO' | 'SMS' | null }>('/auth/otp/request', {
        method: 'POST',
        body: { phone: phone.replace(/[\s.\-()]/g, '') },
        auth: false,
      });
      setChannel(res.channel);
      setOtpSent(true);
    } catch (e) {
      Alert.alert('Lỗi', (e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const verify = async (otp: string) => {
    setLoading(true);
    try {
      const res = await api<{ user: AuthUser; accessToken: string; refreshToken: string }>(
        '/auth/otp/verify',
        { method: 'POST', body: { phone, code: otp }, auth: false },
      );
      // Xoá sạch cache cũ trước khi vào — tránh hiện nhầm dữ liệu (dự án, vai trò...) của
      // phiên đăng nhập trước đó nếu máy này từng test bằng số điện thoại khác.
      qc.clear();
      await setSession(res.user, res.accessToken, res.refreshToken);
      registerPushToken();
    } catch (e) {
      Alert.alert('Lỗi', (e as Error).message);
      setCode('');
    } finally {
      setLoading(false);
    }
  };

  const handleCodeChange = (v: string) => {
    setCode(v);
    // Tự động xác nhận ngay khi gõ đủ 6 số — chuẩn UX của ô OTP dạng này, khỏi cần bấm thêm nút.
    if (v.length === OTP_LENGTH && !loading) verify(v);
  };

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <TouchableOpacity style={styles.backRow} hitSlop={HIT_SLOP} onPress={() => (router.canGoBack() ? router.back() : router.replace('/login'))}>
        <Feather name="chevron-left" size={22} color={colors.primary} />
        <Text style={styles.backText}>Đăng nhập bằng mật khẩu</Text>
      </TouchableOpacity>
      <Image source={LOGO} style={styles.logoImg} resizeMode="contain" accessibilityLabel={APP_NAME} />
      <Text style={styles.tagline}>Đăng nhập bằng mã OTP</Text>

      {!otpSent ? (
        <>
          <Text style={styles.label}>Số điện thoại</Text>
          <TextInput
            style={styles.input}
            placeholder="0901 234 567"
            placeholderTextColor={colors.textMuted}
            keyboardType="phone-pad"
            autoComplete="tel"
            textContentType="telephoneNumber"
            value={phone}
            onChangeText={setPhone}
          />
        </>
      ) : (
        <>
          <Text style={styles.otpLabel}>Mã OTP đã gửi {channel === 'ZALO' ? 'qua Zalo' : channel === 'SMS' ? 'qua SMS' : ''} tới</Text>
          <Text style={styles.phoneDisplay}>{phone}</Text>
          <OtpInput value={code} onChange={handleCodeChange} autoFocus />
        </>
      )}

      {!otpSent && (
        <TouchableOpacity
          style={[styles.button, loading && { opacity: 0.6 }]}
          disabled={loading || phone.length < 10}
          onPress={requestOtp}
        >
          {loading ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <Text style={styles.buttonText}>Nhận mã qua Zalo</Text>
          )}
        </TouchableOpacity>
      )}

      {otpSent && loading && (
        <ActivityIndicator style={{ marginTop: 16 }} color={colors.primary} />
      )}

      {otpSent && (
        <TouchableOpacity
          onPress={() => {
            setOtpSent(false);
            setCode('');
          }}
        >
          <Text style={styles.link}>Đổi số điện thoại</Text>
        </TouchableOpacity>
      )}

    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, justifyContent: 'center', padding: 24, backgroundColor: '#fff' },
  logoImg: { width: 120, height: 120 / LOGO_RATIO, alignSelf: 'center' },
  label: { fontSize: 13, fontWeight: '600', color: colors.text, marginBottom: 6 },
  backRow: {
    position: 'absolute',
    top: 56,
    left: 12,
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  backText: { color: colors.primary, fontWeight: '600', fontSize: 13 },
  tagline: { textAlign: 'center', color: colors.textMuted, marginBottom: 32, marginTop: 8 },
  input: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    padding: 16,
    fontSize: 16, color: colors.text,
    marginBottom: 12,
  },
  otpLabel: { textAlign: 'center', color: colors.textMuted, fontSize: 13 },
  phoneDisplay: {
    textAlign: 'center',
    color: colors.text,
    fontSize: 20,
    fontWeight: '800',
    marginTop: 4,
    marginBottom: 18,
  },
  otpRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 8,
  },
  otpBox: {
    flex: 1,
    aspectRatio: 1,
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: 12,
    backgroundColor: colors.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
  otpBoxActive: { borderColor: colors.primary },
  otpDigit: { fontSize: 22, fontWeight: '800', color: colors.text },
  otpHiddenInput: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    opacity: 0.01,
    fontSize: 1,
  },
  button: {
    backgroundColor: colors.primary,
    borderRadius: 12,
    padding: 16,
    alignItems: 'center',
    marginTop: 4,
  },
  buttonText: { color: '#fff', fontWeight: '700', fontSize: 16 },
  link: { color: colors.primary, textAlign: 'center', marginTop: 16 },
});
