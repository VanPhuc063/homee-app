// Dựng bộ icon + splash + logo đăng nhập từ logo gốc (nền trong suốt).
// Chạy từ thư mục mobile: node scripts/make-icons.js assets/brand/logo-source.png .
// Nguồn: logo gốc 2000×1824 nền trong suốt. Sau khi chạy: bỏ kênh alpha của assets/icon.png và
// public/icon-180.png (Apple từ chối icon có alpha), VD: sips -s format jpeg … rồi đổi lại png.
const path = require('path');
const [, , SRC, MOBILE] = process.argv;
const Jimp = require(path.resolve(MOBILE, 'node_modules/jimp-compact'));

const BG = 0xecfdf5ff; // mint nhạt — khớp colors.primaryLight họ xanh của app
// Toạ độ trên ảnh gốc 2000×1824 (đã đo):
const MARK = { x: 542, y: 0, w: 916, h: 1223 }; // ngôi nhà + cây (icon)
const FULL = { x: 330, y: 0, w: 1340, h: 1660 }; // nhà + cây + sóng + chữ "NHẬT KÝ AN CƯ"
const TREE = { cx: 1000, cy: 85, rx: 162, ry: 114.5 }; // elip tán cây (bị cắt ~30px ở mép trên)
const PAD = 30;

/**
 * Cắt 1 vùng ảnh gốc và vá 2 lỗi của logo:
 * - Chấm trang trí ô liu (≈125,160,82) đè lên mép thân nhà/thân cây → thay bằng màu điểm cách
 *   18px phía trên (ngoài bán kính chấm ~8px), không xoá để khỏi thủng mép nhà.
 * - Ngọn tán cây bị cắt bằng ở mép trên → thêm PAD px phía trên, tô phần elip thiếu bằng màu hàng
 *   đầu (làm mượt ngang ±40px để không ra vệt sọc), khử răng cưa bằng siêu lấy mẫu 4×4.
 * removeFaint: xoá luôn các chấm mờ không phải màu xanh — chỉ dùng cho icon (ở cỡ nhỏ thành nhiễu);
 * logo đầy đủ giữ nguyên vì sóng nước nhạt cũng có alpha thấp.
 */
function patch(src, rect, { removeFaint }) {
  const raw = src.clone().crop(rect.x, rect.y, rect.w, rect.h);
  const isOlive = (r, g, b) => r > 70 && r < 160 && g < 185 && b < 0.7 * g;
  const fixed = raw.clone();
  raw.scan(0, 0, rect.w, rect.h, function (x, y, i) {
    const d = this.bitmap.data;
    if (d[i + 3] > 0 && isOlive(d[i], d[i + 1], d[i + 2]) && y >= 18) {
      const j = raw.getPixelIndex(x, y - 18);
      for (let k = 0; k < 4; k++) fixed.bitmap.data[i + k] = d[j + k];
    }
  });
  if (removeFaint) {
    fixed.scan(0, 0, rect.w, rect.h, function (x, y, i) {
      const d = this.bitmap.data;
      if (d[i + 3] < 160 && !(d[i + 1] > d[i] + 20)) d[i + 3] = 0;
    });
  }

  const out = new Jimp(rect.w, rect.h + PAD, 0x00000000);
  out.composite(fixed, 0, PAD);
  const cx = TREE.cx - rect.x, cy = TREE.cy + PAD, { rx, ry } = TREE;
  const x0 = Math.floor(cx - rx), x1 = Math.ceil(cx + rx);
  const rowRGB = {};
  for (let x = x0; x <= x1; x++) {
    const i = out.getPixelIndex(x, PAD), d = out.bitmap.data;
    rowRGB[x] = d[i + 3] >= 200 ? [d[i], d[i + 1], d[i + 2]] : [59, 170, 133];
  }
  const smooth = (x) => {
    const acc = [0, 0, 0];
    let n = 0;
    for (let k = Math.max(x0, x - 40); k <= Math.min(x1, x + 40); k++) {
      acc[0] += rowRGB[k][0]; acc[1] += rowRGB[k][1]; acc[2] += rowRGB[k][2]; n++;
    }
    return acc.map((v) => Math.round(v / n));
  };
  for (let y = 0; y < PAD; y++) {
    for (let x = x0; x <= x1; x++) {
      let hit = 0;
      for (let sy = 0; sy < 4; sy++)
        for (let sx = 0; sx < 4; sx++) {
          const px = x + (sx + 0.5) / 4, py = y + (sy + 0.5) / 4;
          if (((px - cx) / rx) ** 2 + ((py - cy) / ry) ** 2 <= 1) hit++;
        }
      if (!hit) continue;
      const to = out.getPixelIndex(x, y), d = out.bitmap.data;
      const [r, g, b] = smooth(x);
      d[to] = r; d[to + 1] = g; d[to + 2] = b;
      d[to + 3] = Math.round(255 * (hit / 16));
    }
  }
  return out;
}

/** Đặt hình vào canvas vuông `size`, cao `h` px, căn giữa. */
function place(img, size, h, bg) {
  const canvas = new Jimp(size, size, bg);
  const m = img.clone().resize(Jimp.AUTO, h, Jimp.RESIZE_BICUBIC);
  canvas.composite(m, Math.round((size - m.bitmap.width) / 2), Math.round((size - m.bitmap.height) / 2));
  return canvas;
}

(async () => {
  const src = await Jimp.read(SRC);
  const mark = patch(src, MARK, { removeFaint: true });
  const full = patch(src, FULL, { removeFaint: false });
  const T = 0x00000000;

  const out = [
    // iOS + Android legacy: vuông, nền đặc (iOS không cho nền trong suốt). Nhà ~66% chiều cao.
    ['assets/icon.png', place(mark, 1024, 680, BG)],
    // Android adaptive foreground: nền trong suốt, hình nằm trong vùng an toàn r=313px (66/108).
    ['assets/adaptive-icon.png', place(mark, 1024, 520, T)],
    // PWA: 512 maskable (vùng an toàn 80%), 192 thường, 180 Apple touch.
    ['public/icon-512.png', place(mark, 512, 300, BG)],
    ['public/icon-192.png', place(mark, 192, 122, BG)],
    ['public/icon-180.png', place(mark, 180, 116, BG)],
    // Favicon tab trình duyệt: cần đậm, chiếm gần hết ô.
    ['public/favicon.png', place(mark, 64, 54, BG)],
    // Splash: logo đầy đủ có chữ, nền trong suốt (màu nền do app.json quyết định), vuông 1024.
    ['assets/splash-icon.png', place(full, 1024, 1000, T)],
    // Logo màn đăng nhập (src/brand.ts) — rộng 720, giữ tỉ lệ.
    ['assets/logo-nhat-ky-an-cu.png', full.clone().resize(720, Jimp.AUTO, Jimp.RESIZE_BICUBIC)],
  ];
  for (const [rel, img] of out) {
    await img.writeAsync(path.join(MOBILE, rel));
    console.log('wrote', rel, img.bitmap.width + 'x' + img.bitmap.height);
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
