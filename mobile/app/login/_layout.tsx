import { Stack } from 'expo-router';

// Cụm màn đăng nhập: index = email/SĐT + mật khẩu (chính), otp = SĐT + mã OTP (phụ).
export default function LoginLayout() {
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="index" />
      <Stack.Screen name="otp" />
    </Stack>
  );
}
