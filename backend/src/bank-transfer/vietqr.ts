/**
 * Tạo nội dung mã QR chuyển khoản theo chuẩn VietQR (NAPAS 247, EMVCo) — mọi app ngân hàng Việt
 * Nam quét được, tự điền sẵn tài khoản nhận, số tiền và nội dung. Tự sinh ở server, không gọi dịch
 * vụ ngoài (thông tin tài khoản/số tiền không đi qua bên thứ ba).
 */

/** Ngân hàng phổ biến + mã BIN NAPAS. Admin chọn từ danh sách này ở trang quản trị. */
export const VN_BANKS: { bin: string; code: string; name: string }[] = [
  { bin: '970436', code: 'VCB', name: 'Vietcombank' },
  { bin: '970415', code: 'CTG', name: 'VietinBank' },
  { bin: '970418', code: 'BIDV', name: 'BIDV' },
  { bin: '970405', code: 'AGRIBANK', name: 'Agribank' },
  { bin: '970407', code: 'TCB', name: 'Techcombank' },
  { bin: '970422', code: 'MB', name: 'MB Bank' },
  { bin: '970416', code: 'ACB', name: 'ACB' },
  { bin: '970432', code: 'VPB', name: 'VPBank' },
  { bin: '970423', code: 'TPB', name: 'TPBank' },
  { bin: '970403', code: 'STB', name: 'Sacombank' },
  { bin: '970441', code: 'VIB', name: 'VIB' },
  { bin: '970437', code: 'HDB', name: 'HDBank' },
  { bin: '970443', code: 'SHB', name: 'SHB' },
  { bin: '970448', code: 'OCB', name: 'OCB' },
  { bin: '970426', code: 'MSB', name: 'MSB' },
  { bin: '970440', code: 'SEAB', name: 'SeABank' },
  { bin: '970431', code: 'EIB', name: 'Eximbank' },
  { bin: '970449', code: 'LPB', name: 'LPBank' },
  { bin: '970428', code: 'NAB', name: 'Nam A Bank' },
  { bin: '970409', code: 'BAB', name: 'Bac A Bank' },
  { bin: '970425', code: 'ABB', name: 'ABBANK' },
  { bin: '970412', code: 'PVCB', name: 'PVcomBank' },
  { bin: '970452', code: 'KLB', name: 'KienlongBank' },
  { bin: '970454', code: 'VCCB', name: 'Viet Capital Bank' },
];

const tlv = (id: string, value: string) => id + String(value.length).padStart(2, '0') + value;

/** CRC16-CCITT (poly 0x1021, init 0xFFFF) — trường 63 bắt buộc của EMVCo. */
function crc16(s: string) {
  let crc = 0xffff;
  for (const ch of Buffer.from(s, 'utf8')) {
    crc ^= ch << 8;
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

/** Nội dung chuyển khoản an toàn cho mọi ngân hàng: không dấu, chỉ chữ/số/khoảng trắng, ≤ 25 ký tự. */
export function sanitizeTransferContent(s: string) {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[đĐ]/g, 'D')
    .replace(/[^A-Za-z0-9 ]/g, '')
    .toUpperCase()
    .slice(0, 25)
    .trim();
}

export function buildVietQrPayload(opts: { bankBin: string; accountNumber: string; amount?: number; content?: string }) {
  const beneficiary = tlv('00', opts.bankBin) + tlv('01', opts.accountNumber.replace(/\s/g, ''));
  const merchant = tlv('00', 'A000000727') + tlv('01', beneficiary) + tlv('02', 'QRIBFTTA');
  let payload =
    tlv('00', '01') +
    tlv('01', opts.amount ? '12' : '11') +
    tlv('38', merchant) +
    tlv('53', '704') +
    (opts.amount ? tlv('54', String(Math.round(opts.amount))) : '') +
    tlv('58', 'VN') +
    (opts.content ? tlv('62', tlv('08', sanitizeTransferContent(opts.content))) : '');
  payload += '6304';
  return payload + crc16(payload);
}
