import { Redirect } from 'expo-router';

/** Bảng giá cũ theo đối tượng đã ngừng bán (bảng giá 10/12/2026) — chuyển về màn Gói & thanh toán. */
export default function LegacyPlans() {
  return <Redirect href="/subscription" />;
}
