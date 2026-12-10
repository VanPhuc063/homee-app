import * as Location from 'expo-location';

export interface GpsFix {
  lat: number;
  lng: number;
  accuracy: number | null;
}

/**
 * Vị trí hiện tại để gắn lên ảnh chấm công (Nhóm A · 3). Không có quyền / hết 8 giây thì trả null —
 * ảnh vẫn gửi được, chủ nhà thấy ảnh "không có GPS". Bản web dùng định vị của trình duyệt.
 */
export async function currentFix(timeoutMs = 8000): Promise<GpsFix | null> {
  try {
    const perm = await Location.requestForegroundPermissionsAsync();
    if (perm.status !== 'granted') return null;
    const pos = await Promise.race([
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
      new Promise<null>((r) => setTimeout(() => r(null), timeoutMs)),
    ]);
    if (!pos) return null;
    return { lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy ?? null };
  } catch {
    return null;
  }
}
