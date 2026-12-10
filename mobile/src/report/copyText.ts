import { Platform, Share } from 'react-native';

/**
 * Copy nội dung để thầu dán vào nhóm Zalo. Web: clipboard. Điện thoại: bảng chia sẻ hệ thống (có
 * "Sao chép" và gửi thẳng Zalo) — thêm expo-clipboard thì phải build lại app native.
 */
export async function copyText(text: string): Promise<'copied' | 'shared' | 'failed'> {
  if (Platform.OS === 'web') {
    try {
      await navigator.clipboard.writeText(text);
      return 'copied';
    } catch {
      return 'failed';
    }
  }
  try {
    await Share.share({ message: text });
    return 'shared';
  } catch {
    return 'failed';
  }
}
