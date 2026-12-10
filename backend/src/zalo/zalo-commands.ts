/**
 * Đọc lệnh thợ gõ trong nhóm Zalo (Z5) và gom ảnh thành lô — theo quy tắc, không dùng AI.
 *
 *   "N"              ảnh vừa gửi thuộc việc số N
 *   "N xong"         việc N xong (kèm ảnh nếu có)
 *   "N + tên việc"   việc ngoài danh sách → bước nhỏ mới dưới việc N, chờ chủ nhà duyệt
 *   "nghỉ + lý do"   báo nghỉ
 *
 * Không phân biệt hoa thường, có dấu hay không dấu. Ảnh liền nhau của cùng người trong 5 phút gom
 * thành 1 lô; thợ cũng có thể bấm Trả lời vào ảnh rồi gõ số.
 */

export const BATCH_GAP_MS = 5 * 60 * 1000;

export type ZaloCommand =
  | { type: 'TASK'; no: number; done: boolean }
  | { type: 'NEW_SUBSTEP'; no: number; name: string }
  | { type: 'DAY_OFF'; reason: string };

/** Bỏ dấu tiếng Việt, viết thường, gộp khoảng trắng. */
export function normalizeVi(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseCommand(raw: string): ZaloCommand | null {
  const original = raw.replace(/\s+/g, ' ').trim();
  const t = normalizeVi(original);
  if (!t || t.length > 200) return null;

  let m = t.match(/^(?:viec\s*)?(\d{1,2})\s*[.:)]?$/);
  if (m) return { type: 'TASK', no: Number(m[1]), done: false };

  m = t.match(/^(?:viec\s*)?(\d{1,2})\s*[.:,-]?\s*(xong|xog|done|ok xong|hoan thanh|da xong)\.?$/);
  if (m) return { type: 'TASK', no: Number(m[1]), done: true };

  m = t.match(/^(\d{1,2})\s*\+\s*(.+)$/);
  if (m) {
    // Giữ nguyên dấu cho tên việc mới: lấy phần sau dấu "+" của chuỗi gốc.
    const name = original.slice(original.indexOf('+') + 1).trim().slice(0, 120);
    return name ? { type: 'NEW_SUBSTEP', no: Number(m[1]), name } : null;
  }

  m = t.match(/^nghi\b\s*[+:,-]?\s*(.*)$/);
  if (m) {
    const idx = original.search(/[+:,-]/);
    const reason = (idx >= 0 && idx < 8 ? original.slice(idx + 1) : original.replace(/^\S+/, '')).trim();
    return { type: 'DAY_OFF', reason: reason.slice(0, 300) };
  }
  return null;
}

export interface ParsedMessage {
  id: string;
  senderUid: string;
  senderName: string;
  kind: string;
  text: string;
  quoteMsgId: string | null;
  msgId: string;
  sentAt: Date;
}

export interface DraftItem {
  id: string;
  senderUid: string;
  senderName: string;
  messageIds: string[];
  command: string | null;
  cmd: ZaloCommand | null;
  firstAt: Date;
}

const MEDIA = new Set(['image', 'video']);

/**
 * Gom tin trong một ngày (đã sắp theo giờ gửi) thành các lô. Mỗi lô là ảnh liền nhau của một người
 * (cách nhau ≤ 5 phút) cộng lệnh gõ ngay sau đó; lệnh không có ảnh ("3 xong", "nghỉ ốm") thành lô
 * riêng. Lô ảnh không có lệnh → "chưa rõ bước".
 */
export function groupMessages(messages: ParsedMessage[]): DraftItem[] {
  const items: DraftItem[] = [];
  const openBatch = new Map<string, { item: DraftItem; lastAt: number }>();
  const itemByMediaMsgId = new Map<string, DraftItem>();

  for (const msg of messages) {
    const at = msg.sentAt.getTime();
    if (MEDIA.has(msg.kind)) {
      const open = openBatch.get(msg.senderUid);
      if (open && !open.item.cmd && at - open.lastAt <= BATCH_GAP_MS) {
        open.item.messageIds.push(msg.id);
        open.lastAt = at;
        itemByMediaMsgId.set(msg.msgId, open.item);
      } else {
        const item: DraftItem = {
          id: msg.id,
          senderUid: msg.senderUid,
          senderName: msg.senderName,
          messageIds: [msg.id],
          command: null,
          cmd: null,
          firstAt: msg.sentAt,
        };
        items.push(item);
        openBatch.set(msg.senderUid, { item, lastAt: at });
        itemByMediaMsgId.set(msg.msgId, item);
      }
      continue;
    }
    if (msg.kind !== 'text') continue;
    const cmd = parseCommand(msg.text);
    if (!cmd) continue;

    // Trả lời vào ảnh → lệnh áp cho lô chứa ảnh đó.
    const quoted = msg.quoteMsgId ? itemByMediaMsgId.get(msg.quoteMsgId) : undefined;
    const open = openBatch.get(msg.senderUid);
    const target =
      cmd.type !== 'DAY_OFF'
        ? quoted && !quoted.cmd
          ? quoted
          : open && !open.item.cmd && at - open.lastAt <= BATCH_GAP_MS
            ? open.item
            : undefined
        : undefined;
    if (target) {
      target.cmd = cmd;
      target.command = msg.text.trim().slice(0, 200);
      continue;
    }
    items.push({
      id: msg.id,
      senderUid: msg.senderUid,
      senderName: msg.senderName,
      messageIds: [],
      command: msg.text.trim().slice(0, 200),
      cmd,
      firstAt: msg.sentAt,
    });
  }
  return items;
}
