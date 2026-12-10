import { ADMIN_LOGO_DATA_URI } from './admin-logo';

/**
 * Trang admin 1 file — không build tool, không thư viện. Phiên đăng nhập lưu localStorage (access +
 * refresh token, tự gia hạn khi access token hết hạn — giữ đăng nhập tới 30 ngày). Mọi nội dung từ server đều được escape (esc) trước khi chèn vào HTML.
 *
 * Bố cục: sidebar trái (thu thành drawer trên điện thoại) + vùng nội dung có tiêu đề trang. Các
 * mục quản lý nội dung (Bài viết/Sản phẩm/Quảng cáo) chia 2 cột: danh sách + form thêm/sửa.
 */
export const ADMIN_HTML = String.raw`<!doctype html>
<html lang="vi">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Quản trị — Nhật Ký An Cư</title>
<link rel="icon" type="image/png" href="${ADMIN_LOGO_DATA_URI}" />
<style>
  :root {
    --brand:#16a34a; --brand-600:#15803d; --brand-50:#f0fdf4; --brand-100:#dcfce7; --mint:#ecfdf5;
    --ink:#0f172a; --ink-2:#334155; --muted:#64748b; --line:#e2e8f0; --bg:#f6f8f7; --card:#fff;
    --red:#dc2626; --red-50:#fef2f2; --amber:#b45309; --amber-50:#fffbeb; --blue:#1d4ed8; --blue-50:#eff6ff;
    --radius:14px; --shadow:0 1px 2px rgba(15,23,42,.04), 0 4px 16px rgba(15,23,42,.04);
  }
  * { box-sizing:border-box; }
  html, body { margin:0; height:100%; }
  body { font-family: Inter, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; color:var(--ink); background:var(--bg); font-size:14px; line-height:1.45; -webkit-font-smoothing:antialiased; }
  button, input, select, textarea { font:inherit; color:inherit; }
  svg.i { width:18px; height:18px; flex:none; stroke:currentColor; fill:none; stroke-width:2; stroke-linecap:round; stroke-linejoin:round; }

  /* ---------- Đăng nhập ---------- */
  #login { min-height:100%; display:none; align-items:center; justify-content:center; padding:24px;
    background: radial-gradient(1200px 500px at 50% -10%, var(--brand-100), transparent 60%), var(--bg); }
  .login-card { width:100%; max-width:380px; background:var(--card); border:1px solid var(--line); border-radius:20px; padding:32px 28px; box-shadow:0 20px 50px rgba(15,23,42,.08); }
  .login-card img { width:64px; height:64px; border-radius:16px; display:block; margin:0 auto 14px; }
  .login-card h1 { font-size:20px; margin:0; text-align:center; }
  .login-card p.sub { text-align:center; color:var(--muted); margin:6px 0 22px; font-size:13px; }

  /* ---------- Khung app ---------- */
  #app { display:none; min-height:100%; }
  .sidebar { position:fixed; inset:0 auto 0 0; width:248px; background:var(--card); border-right:1px solid var(--line); display:flex; flex-direction:column; padding:18px 14px; z-index:30; transition:transform .2s ease; }
  .brand { display:flex; align-items:center; gap:10px; padding:4px 8px 18px; }
  .brand img { width:38px; height:38px; border-radius:11px; }
  .brand b { display:block; font-size:15px; }
  .brand span { display:block; font-size:12px; color:var(--muted); }
  .nav { display:flex; flex-direction:column; gap:2px; }
  .nav-label { font-size:11px; font-weight:700; letter-spacing:.06em; text-transform:uppercase; color:var(--muted); padding:14px 10px 6px; }
  .nav button { display:flex; align-items:center; gap:10px; width:100%; border:0; background:none; padding:10px 10px; border-radius:10px; cursor:pointer; color:var(--ink-2); font-weight:500; text-align:left; min-height:42px; }
  .nav button:hover { background:#f1f5f4; }
  .nav button.on { background:var(--brand-50); color:var(--brand-600); font-weight:700; }
  .nav button .count { margin-left:auto; background:var(--amber); color:#fff; font-size:11px; font-weight:700; border-radius:999px; padding:1px 7px; }
  .side-foot { margin-top:auto; border-top:1px solid var(--line); padding-top:12px; display:flex; align-items:center; gap:10px; }
  .avatar { width:34px; height:34px; border-radius:50%; background:var(--brand-100); color:var(--brand-600); display:flex; align-items:center; justify-content:center; font-weight:700; font-size:13px; flex:none; }
  .side-foot .who { min-width:0; flex:1; }
  .side-foot .who b { display:block; font-size:13px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
  .side-foot .who span { font-size:12px; color:var(--muted); }
  .icon-btn { width:38px; height:38px; border-radius:10px; border:1px solid var(--line); background:var(--card); display:inline-flex; align-items:center; justify-content:center; cursor:pointer; color:var(--ink-2); flex:none; }
  .icon-btn:hover { background:#f1f5f4; }

  .main { margin-left:248px; min-height:100vh; }
  .topbar { position:sticky; top:0; z-index:20; background:rgba(246,248,247,.85); backdrop-filter:saturate(1.4) blur(8px); border-bottom:1px solid transparent; }
  .topbar-in { max-width:1200px; margin:0 auto; padding:18px 28px 14px; display:flex; align-items:center; gap:12px; }
  .topbar h2 { margin:0; font-size:22px; letter-spacing:-.01em; }
  .topbar p { margin:2px 0 0; color:var(--muted); font-size:13px; }
  #menuBtn { display:none; }
  #view { max-width:1200px; margin:0 auto; padding:8px 28px 48px; }
  .scrim { display:none; }

  /* ---------- Thành phần ---------- */
  .card { background:var(--card); border:1px solid var(--line); border-radius:var(--radius); box-shadow:var(--shadow); margin-bottom:16px; }
  .card-h { display:flex; align-items:center; gap:10px; padding:16px 18px; border-bottom:1px solid var(--line); flex-wrap:wrap; }
  .card-h h3 { margin:0; font-size:15px; }
  .card-h .muted { margin-left:auto; }
  .card-b { padding:18px; }
  .grid-2 { display:grid; grid-template-columns:minmax(0,1.6fr) minmax(320px,1fr); gap:16px; align-items:start; }
  .grid-2 > .sticky { position:sticky; top:84px; }
  .row { display:flex; gap:12px; flex-wrap:wrap; }
  .row > * { flex:1; min-width:150px; }
  label { font-size:12px; font-weight:600; color:var(--ink-2); display:block; margin:12px 0 6px; }
  .row label { margin-top:0; }
  input, select, textarea { width:100%; padding:9px 12px; border:1px solid #cbd5e1; border-radius:10px; background:#fff; min-height:40px; outline:none; transition:border-color .15s, box-shadow .15s; }
  input:focus, select:focus, textarea:focus { border-color:var(--brand); box-shadow:0 0 0 3px rgba(22,163,74,.15); }
  textarea { min-height:110px; resize:vertical; }
  input[type=file] { padding:7px; }

  .btn { display:inline-flex; align-items:center; justify-content:center; gap:6px; border:1px solid transparent; border-radius:10px; padding:0 16px; min-height:40px; font-weight:600; cursor:pointer; white-space:nowrap; background:var(--brand); color:#fff; }
  .btn:hover { background:var(--brand-600); }
  .btn.ghost { background:#fff; color:var(--ink-2); border-color:var(--line); }
  .btn.ghost:hover { background:#f8fafc; }
  .btn.danger { background:#fff; color:var(--red); border-color:#fecaca; }
  .btn.danger:hover { background:var(--red-50); }
  .btn.sm { min-height:32px; padding:0 10px; font-size:13px; border-radius:8px; }
  .btn.block { width:100%; }
  button:disabled { opacity:.6; cursor:default; }
  .actions { display:flex; gap:6px; flex-wrap:nowrap; justify-content:flex-end; }

  .table-wrap { overflow-x:auto; }
  table { width:100%; border-collapse:collapse; font-size:13px; }
  th { text-align:left; font-size:11px; font-weight:700; letter-spacing:.05em; text-transform:uppercase; color:var(--muted); background:#f8faf9; padding:10px 14px; border-bottom:1px solid var(--line); white-space:nowrap; }
  td { padding:12px 14px; border-bottom:1px solid #eef2f1; vertical-align:middle; }
  tr:last-child td { border-bottom:0; }
  tbody tr:hover { background:#fafcfb; }
  td.num { font-variant-numeric:tabular-nums; font-weight:700; white-space:nowrap; }
  .cell-title { font-weight:600; }
  .muted { color:var(--muted); font-size:12px; }
  .thumb { width:56px; height:36px; object-fit:cover; border-radius:6px; background:#f1f5f9; display:block; }
  .emoji { font-size:20px; width:36px; height:36px; border-radius:10px; background:var(--mint); display:inline-flex; align-items:center; justify-content:center; }

  .badge { display:inline-flex; align-items:center; gap:5px; font-size:12px; font-weight:600; padding:3px 9px; border-radius:999px; background:#f1f5f9; color:var(--ink-2); white-space:nowrap; }
  .badge::before { content:''; width:6px; height:6px; border-radius:50%; background:currentColor; opacity:.8; }
  .PENDING, .WAIT { background:var(--amber-50); color:var(--amber); }
  .PROCESSING, .TRIAL { background:var(--blue-50); color:var(--blue); }
  .COMPLETED, .ACTIVE, .RUN { background:var(--brand-50); color:var(--brand-600); }
  .REJECTED, .CANCELLED, .EXPIRED, .OFF { background:var(--red-50); color:var(--red); }

  .seg { display:inline-flex; background:#eef2f1; border-radius:10px; padding:3px; gap:2px; flex-wrap:wrap; }
  .seg button { border:0; background:none; padding:6px 12px; border-radius:8px; cursor:pointer; color:var(--muted); font-weight:600; font-size:13px; min-height:32px; }
  .seg button.on { background:#fff; color:var(--ink); box-shadow:0 1px 2px rgba(15,23,42,.08); }

  .search { display:flex; gap:10px; }
  .search .field { position:relative; flex:1; }
  .search .field svg { position:absolute; left:12px; top:50%; transform:translateY(-50%); color:var(--muted); }
  .search input { padding-left:38px; min-height:44px; }

  .user-h { display:flex; align-items:center; gap:12px; padding:16px 18px; border-bottom:1px solid var(--line); }
  .user-h .avatar { width:42px; height:42px; font-size:15px; }
  .user-h b { font-size:15px; }
  .merge { margin:0 18px 14px; padding:14px; border:1px dashed #fca5a5; border-radius:12px; background:#fffafa; }
  .merge-list { margin-top:12px; display:flex; flex-direction:column; gap:8px; }
  .merge-item { display:flex; gap:12px; align-items:center; padding:10px 12px; border:1px solid var(--line); border-radius:10px; background:#fff; flex-wrap:wrap; }
  .sub-h { padding:14px 18px 6px; font-size:11px; font-weight:700; letter-spacing:.06em; text-transform:uppercase; color:var(--muted); }
  .panels { display:grid; grid-template-columns:1fr 1fr; gap:14px; padding:18px; }
  .panel { border:1px solid var(--line); border-radius:12px; padding:14px; }
  .panel.trial { background:var(--mint); border-color:#bbf7d0; }
  .panel h4 { margin:0 0 2px; font-size:14px; display:flex; align-items:center; gap:8px; }
  .panel p { margin:0 0 10px; color:var(--muted); font-size:12px; }
  .days { display:flex; gap:6px; flex-wrap:wrap; }
  .days input { flex:1 1 80px; min-width:80px; }
  .chips { display:flex; gap:6px; flex-wrap:wrap; }
  .chips button { flex:none; min-height:40px; }
  .tpl-phase { border-top:1px solid var(--line); }
  .tpl-phase > summary { list-style:none; cursor:pointer; padding:12px 18px; display:flex; gap:10px; align-items:center; }
  .tpl-phase > summary::-webkit-details-marker { display:none; }
  .tpl-phase[open] > summary { background:#f8fafc; }
  .tpl-code { font-weight:700; color:var(--brand); min-width:52px; }
  .tpl-body { padding:6px 18px 16px; }
  .tpl-step { display:grid; grid-template-columns:1fr 92px auto auto auto; gap:8px; align-items:center; padding:8px 0; border-bottom:1px dashed var(--line); }
  .tpl-step label.ck { display:flex; gap:6px; align-items:center; margin:0; font-size:12px; white-space:nowrap; }
  .tpl-step label.ck input { width:auto; min-height:0; }
  @media (max-width:720px) { .tpl-step { grid-template-columns:1fr 1fr; } }

  .state { text-align:center; padding:44px 20px; color:var(--muted); }
  .state .ic { width:48px; height:48px; border-radius:50%; margin:0 auto 12px; display:flex; align-items:center; justify-content:center; background:#f1f5f9; color:var(--muted); }
  .state.err .ic { background:var(--red-50); color:var(--red); }
  .state b { display:block; color:var(--ink); font-size:15px; margin-bottom:4px; }
  .state .btn { margin-top:14px; }
  .spin { display:inline-block; width:14px; height:14px; border:2px solid currentColor; border-right-color:transparent; border-radius:50%; animation:sp .7s linear infinite; }
  .state .spin { width:26px; height:26px; border-width:3px; color:var(--brand); margin-bottom:10px; }
  @keyframes sp { to { transform:rotate(360deg); } }
  .preview { margin-top:10px; border-radius:10px; max-height:140px; max-width:100%; border:1px solid var(--line); }
  .form-actions { display:flex; gap:8px; margin-top:16px; }

  #msg { position:fixed; right:20px; bottom:20px; z-index:50; display:flex; align-items:center; gap:10px; max-width:min(420px, calc(100vw - 40px)); padding:12px 16px; border-radius:12px; background:var(--ink); color:#fff; box-shadow:0 12px 30px rgba(15,23,42,.25); font-size:13px; transform:translateY(20px); opacity:0; pointer-events:none; transition:all .2s ease; }
  #msg.show { transform:none; opacity:1; }
  #msg.ok { background:#14532d; } #msg.err { background:#7f1d1d; }

  /* ---------- Điện thoại / máy tính bảng ---------- */
  @media (max-width: 960px) {
    .grid-2 { grid-template-columns:1fr; }
    .grid-2 > .sticky { position:static; order:-1; }
    .panels { grid-template-columns:1fr; }
  }
  @media (max-width: 860px) {
    .sidebar { transform:translateX(-100%); box-shadow:none; }
    body.nav-open .sidebar { transform:none; box-shadow:0 0 40px rgba(15,23,42,.2); }
    body.nav-open .scrim { display:block; position:fixed; inset:0; background:rgba(15,23,42,.35); z-index:25; }
    .main { margin-left:0; }
    #menuBtn { display:inline-flex; }
    .topbar-in { padding:14px 16px 10px; }
    .topbar h2 { font-size:18px; }
    #view { padding:6px 16px 40px; }
    .card-b { padding:14px; }
    .search { flex-direction:column; }
    /* Bảng → thẻ: cuộn ngang trên điện thoại làm khuất cột thao tác. Nhãn lấy từ data-label do
       labelTables() gắn tự động theo tiêu đề cột. */
    .table-wrap { overflow:visible; }
    table thead { display:none; }
    table, tbody, tr, td { display:block; width:100%; }
    tbody tr { padding:10px 2px; border-bottom:1px solid var(--line); }
    tbody tr:last-child { border-bottom:0; }
    /* Lưới 2 cột: nhãn trái, nội dung (có thể nhiều dòng: tên + email…) xếp dọc, canh phải. */
    td { display:grid; grid-template-columns:auto minmax(0,1fr); column-gap:14px; justify-items:end; align-items:center; padding:6px 14px; border:0; text-align:right; }
    td::before { content:attr(data-label); grid-column:1; grid-row:1 / span 6; justify-self:start; align-self:start; font-size:12px; color:var(--muted); font-weight:600; padding-top:2px; }
    td > * { grid-column:2; }
    td[data-label=""] { grid-template-columns:1fr; justify-items:start; }
    td[data-label=""]::before, td[colspan]::before { display:none; }
    td[colspan] { display:block; }
    td .actions { justify-content:flex-end; flex-wrap:wrap; }
  }
</style>
</head>
<body>
<div id="login">
  <div class="login-card">
    <img src="${ADMIN_LOGO_DATA_URI}" alt="Nhật Ký An Cư" />
    <h1>Nhật Ký An Cư</h1>
    <p class="sub">Trang quản trị — chỉ dành cho quản trị viên</p>
    <label for="em">Email</label><input id="em" type="email" autocomplete="username" placeholder="admin@email.com" />
    <label for="pw">Mật khẩu</label><input id="pw" type="password" autocomplete="current-password" placeholder="Nhập mật khẩu" onkeydown="if(event.key==='Enter')login()" />
    <button class="btn block" id="loginBtn" style="margin-top:18px;min-height:44px" onclick="login()">Đăng nhập</button>
    <p class="muted" style="text-align:center;margin:14px 0 0">Chỉ email nằm trong ADMIN_EMAILS trên server mới vào được.</p>
  </div>
</div>

<div id="app">
  <aside class="sidebar" aria-label="Điều hướng">
    <div class="brand"><img src="${ADMIN_LOGO_DATA_URI}" alt="" /><div><b>Nhật Ký An Cư</b><span>Quản trị hệ thống</span></div></div>
    <nav class="nav" id="nav"></nav>
    <div class="side-foot">
      <div class="avatar" id="meAvatar">A</div>
      <div class="who"><b id="meEmail">Quản trị viên</b><span>Quản trị viên</span></div>
      <button class="icon-btn" title="Đăng xuất" aria-label="Đăng xuất" onclick="logout()"><svg class="i" viewBox="0 0 24 24"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/></svg></button>
    </div>
  </aside>
  <div class="scrim" onclick="document.body.classList.remove('nav-open')"></div>
  <div class="main">
    <div class="topbar"><div class="topbar-in">
      <button class="icon-btn" id="menuBtn" aria-label="Mở menu" onclick="document.body.classList.add('nav-open')"><svg class="i" viewBox="0 0 24 24"><path d="M3 6h18M3 12h18M3 18h18"/></svg></button>
      <div><h2 id="pageTitle"></h2><p id="pageSub"></p></div>
    </div></div>
    <main id="view"></main>
  </div>
</div>
<div id="msg" role="status" aria-live="polite"></div>

<script>
const PLANS = {
  STANDARD_FIRST_MONTH:'Tháng đầu — 79K', STANDARD_MONTHLY:'Theo tháng — 500K',
  OWNER_MONTHLY:'Chủ nhà — Theo tháng', OWNER_6MONTH:'Chủ nhà — 6 tháng', OWNER_9MONTH:'Chủ nhà — 9 tháng', OWNER_12MONTH:'Chủ nhà — 12 tháng',
  CONTRACTOR_MONTHLY:'Nhà thầu — Theo tháng', CONTRACTOR_10PROJECTS:'Nhà thầu — 10 dự án', CONTRACTOR_YEARLY:'Nhà thầu — Gói năm', AI_PREMIUM:'AI Premium',
};
const SUBSTATUS = { ACTIVE:'Đang dùng', EXPIRED:'Hết hạn', CANCELLED:'Đã huỷ' };
const WSTATUS = { PENDING:'Chờ xử lý', PROCESSING:'Đang xử lý', COMPLETED:'Đã chuyển', REJECTED:'Từ chối' };
const ICON = {
  wallet:'<path d="M20 12V8H6a2 2 0 0 1 0-4h12v4"/><path d="M4 6v12a2 2 0 0 0 2 2h14v-4"/><path d="M18 12a2 2 0 0 0 0 4h4v-4z"/>',
  crown:'<path d="m2 4 3 12h14l3-12-6 7-4-7-4 7z"/><path d="M5 20h14"/>',
  book:'<path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/>',
  bag:'<path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"/><path d="M3 6h18"/><path d="M16 10a4 4 0 0 1-8 0"/>',
  mega:'<path d="m3 11 18-5v12L3 14v-3z"/><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"/>',
  search:'<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',
  cash:'<rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/><path d="M6 12h.01M18 12h.01"/>',
  tag:'<path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z"/><circle cx="7.5" cy="7.5" r="1.5"/>',
  bank:'<path d="M3 21h18M4 10h16M12 3 3 8h18z"/><path d="M6 10v8M10 10v8M14 10v8M18 10v8"/>',
  list:'<path d="M8 6h13M8 12h13M8 18h13"/><path d="M3 6h.01M3 12h.01M3 18h.01"/>',
  inbox:'<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>',
  alert:'<path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><path d="M12 9v4M12 17h.01"/>',
  gift:'<path d="M20 12v10H4V12"/><path d="M2 7h20v5H2z"/><path d="M12 22V7"/><path d="M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7z"/><path d="M12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z"/>',
  spark:'<path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1"/>',
  user:'<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
};
const icon = (n, size) => '<svg class="i" viewBox="0 0 24 24"' + (size ? ' style="width:' + size + 'px;height:' + size + 'px"' : '') + '>' + ICON[n] + '</svg>';
const PAGES = {
  withdrawals: { title:'Rút tiền', sub:'Duyệt yêu cầu rút hoa hồng Affiliate của người dùng.', icon:'wallet', group:'Vận hành' },
  bank: { title:'Thanh toán chuyển khoản', sub:'Tài khoản nhận tiền + mã QR cho khách, xác nhận đã nhận tiền để lên gói.', icon:'bank', group:'Vận hành' },
  promos: { title:'Mã khuyến mãi', sub:'Mã giảm % giá trị đơn hàng và mã dùng thử gói theo số ngày.', icon:'tag', group:'Vận hành' },
  prices: { title:'Giá gói', sub:'Chỉnh giá bán từng gói — áp dụng ngay cho bảng giá trong app và thanh toán chuyển khoản.', icon:'cash', group:'Vận hành' },
  subs: { title:'Người dùng & gói', sub:'Khách mới đăng ký, vai trò, dự án đang dùng thử — kích hoạt dùng thử, tặng hoặc huỷ gói.', icon:'crown', group:'Vận hành' },
  tips: { title:'Bài viết', sub:'Nội dung tab Thông tin trong app.', icon:'book', group:'Nội dung' },
  products: { title:'Sản phẩm', sub:'Shop vật dụng + link Shopee affiliate.', icon:'bag', group:'Nội dung' },
  ads: { title:'Quảng cáo', sub:'Popup và banner hiển thị trong app.', icon:'mega', group:'Nội dung' },
  templates: { title:'Bộ bước mẫu', sub:'Hạng mục và bước thi công mẫu cho từng hình thức hợp đồng — áp dụng cho dự án tạo mới.', icon:'list', group:'Nội dung' },
};

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' })[c]);
const vnd = (n) => Number(n || 0).toLocaleString('vi-VN') + 'đ';
const day = (d) => d ? new Date(d).toLocaleDateString('vi-VN') : '—';
// Bỏ phần trong ngoặc ("Anh Minh (Chủ nhà)") và ký tự không phải chữ, lấy chữ đầu của 2 từ cuối.
const initials = (s) => {
  const words = String(s || '').replace(/\(.*?\)/g, ' ').split(/\s+/).map((w) => w.replace(/[^\p{L}\p{N}]/gu, '')).filter(Boolean);
  return (words.slice(-2).map((w) => w[0]).join('') || '?').toUpperCase();
};
const $ = (id) => document.getElementById(id);
// Giữ đăng nhập: lưu cả refresh token (30 ngày) trong localStorage — access token chỉ sống 30 phút,
// hết hạn thì tự xin token mới rồi gửi lại yêu cầu, không bắt đăng nhập lại. Đóng trình duyệt mở lại vẫn còn phiên.
const LS = window.localStorage;
for (const k of ['adminToken', 'adminEmail']) { const v = sessionStorage.getItem(k); if (v && !LS.getItem(k)) LS.setItem(k, v); sessionStorage.removeItem(k); }
let token = LS.getItem('adminToken');
let refreshing = null;
function saveSession(r) {
  token = r.accessToken; LS.setItem('adminToken', token);
  if (r.refreshToken) LS.setItem('adminRefresh', r.refreshToken);
}
// Nhiều yêu cầu cùng gặp 401 thì chỉ xin token mới 1 lần.
function refreshToken() {
  const rt = LS.getItem('adminRefresh');
  if (!rt) return Promise.resolve(false);
  if (!refreshing) {
    refreshing = fetch('/auth/refresh', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refreshToken: rt }) })
      .then(async (r) => { if (!r.ok) return false; saveSession(await r.json()); return true; })
      .catch(() => false)
      .finally(() => { setTimeout(() => { refreshing = null; }, 0); });
  }
  return refreshing;
}
let state = { tab: 'withdrawals', editTip: null, editProduct: null, editAd: null, ads: [], users: [], tips: [], products: [], loaded: {}, pending: 0, recent: [], openId: null, mergeFor: null, mergeResults: [], mergeQ: '' };

const friendlyError = (msg) => /failed to fetch|networkerror|load failed/i.test(msg || '') ? 'Không kết nối được máy chủ — kiểm tra mạng rồi thử lại.' : msg;
// kind: 'ok' (xanh) | 'err' (đỏ) | mặc định (tối)
function toast(t, kind) {
  const m = $('msg'); m.textContent = friendlyError(t); m.className = 'show ' + (kind || '');
  clearTimeout(m._t); m._t = setTimeout(() => (m.className = kind || ''), 3200);
}

async function api(path, opts = {}, retried) {
  const res = await fetch(path, {
    method: opts.method || 'GET',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  // 401 = token hết hạn, yêu cầu chưa được xử lý → xin token mới rồi gửi lại 1 lần (an toàn cả với POST).
  if (res.status === 401 && path !== '/auth/login') {
    if (!retried && await refreshToken()) return api(path, opts, true);
    logout(); throw new Error('Phiên đăng nhập hết hạn, vui lòng đăng nhập lại');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(Array.isArray(data.message) ? data.message.join(', ') : data.message || ('Lỗi ' + res.status));
  return data;
}

// Khoá nút trong lúc chờ server (chống bấm 2 lần → VD tặng 2 gói, chuyển trạng thái 2 lần).
async function busy(btn, fn, label) {
  if (btn && btn.disabled) return;
  const html = btn ? btn.innerHTML : '';
  if (btn) { btn.disabled = true; btn.innerHTML = '<span class="spin"></span>' + (label || 'Đang xử lý…'); }
  try { return await fn(); } finally { if (btn && btn.isConnected) { btn.disabled = false; btn.innerHTML = html; } }
}
const loadingView = (t) => '<div class="card state"><span class="spin"></span><div>' + (t || 'Đang tải…') + '</div></div>';
const errorView = (msg, retry) => '<div class="card state err"><div class="ic">' + icon('alert', 22) + '</div><b>Không tải được dữ liệu</b><div>' + esc(friendlyError(msg)) + '</div><button class="btn" onclick="' + retry + '">Thử lại</button></div>';
const emptyRow = (cols, ic, title, sub) => '<tr><td colspan="' + cols + '"><div class="state" style="padding:28px 8px"><div class="ic">' + icon(ic, 22) + '</div><b>' + title + '</b><div>' + (sub || '') + '</div></div></td></tr>';
// Tải dữ liệu cho 1 tab: lần đầu hiện "Đang tải…", lỗi thì thẻ lỗi + Thử lại. Trả null nếu lỗi
// hoặc người dùng đã chuyển tab trong lúc chờ (tránh ghi đè màn hình tab mới).
async function load(tabName, path, retry) {
  if (!state.loaded[tabName]) $('view').innerHTML = loadingView();
  try {
    const data = await api(path);
    if (state.tab !== tabName) return null;
    state.loaded[tabName] = true;
    return data;
  } catch (e) {
    if (state.tab === tabName) { $('view').innerHTML = errorView(e.message, retry); state.loaded[tabName] = false; }
    return null;
  }
}

// ---------- Khung: đăng nhập, điều hướng ----------
async function login() {
  await busy($('loginBtn'), async () => {
    try {
      const r = await api('/auth/login', { method: 'POST', body: { identifier: $('em').value.trim(), password: $('pw').value } });
      saveSession(r);
      LS.setItem('adminEmail', (r.user && r.user.email) || $('em').value.trim());
      await api('/admin/me');
      await start();
    } catch (e) { token = null; LS.removeItem('adminToken'); LS.removeItem('adminRefresh'); toast(e.message, 'err'); }
  }, 'Đang đăng nhập…');
}
function logout() {
  token = null; state.loaded = {}; LS.removeItem('adminToken'); LS.removeItem('adminRefresh');
  $('app').style.display = 'none'; $('login').style.display = 'flex';
}
async function start() {
  try { await api('/admin/me'); } catch (e) { return logout(); }
  $('login').style.display = 'none'; $('app').style.display = 'block';
  const email = LS.getItem('adminEmail') || 'Quản trị viên';
  $('meEmail').textContent = email; $('meAvatar').textContent = initials(email.split('@')[0]);
  renderNav(); applyRoute(); refreshPending();
}
function renderNav() {
  let group = '';
  $('nav').innerHTML = Object.entries(PAGES).map(([k, p]) => {
    const head = p.group !== group ? '<div class="nav-label">' + (group = p.group) + '</div>' : '';
    const n = k === 'withdrawals' ? state.pending : k === 'bank' ? state.bankPending : 0;
    const count = n ? '<span class="count">' + n + '</span>' : '';
    return head + '<button data-t="' + k + '" class="' + (state.tab === k ? 'on' : '') + '" onclick="tab(\'' + k + '\')">' + icon(p.icon) + '<span>' + p.title + '</span>' + count + '</button>';
  }).join('');
}
// Số yêu cầu rút tiền đang chờ — hiện trên menu để admin không bỏ sót.
async function refreshPending() {
  try { const l = await api('/admin/withdrawals?status=PENDING'); state.pending = l.length; renderNav(); } catch (e) {}
  try { const r = await api('/admin/bank-transfer/orders/pending-count'); state.bankPending = r.count; renderNav(); } catch (e) {}
}
// ---------- Định tuyến theo URL (#/muc?tham=so) ----------
// Mỗi mục có địa chỉ riêng → tải lại trang / Back-Forward / gửi link đều mở đúng chỗ. Dùng hash vì
// API admin cũng nằm dưới /admin/... (VD /admin/users) — đường dẫn thật sẽ trùng route API.
const WSTATUS_KEYS = ['PENDING', 'PROCESSING', 'COMPLETED', 'REJECTED', 'ALL'];
function parseHash() {
  const [p, qs] = location.hash.replace(/^#\/?/, '').split('?');
  return { page: PAGES[p] ? p : 'withdrawals', params: new URLSearchParams(qs || '') };
}
function setHash(page, params, replace) {
  const qs = params ? new URLSearchParams(Object.entries(params).filter(([, v]) => v)).toString() : '';
  const h = '#/' + page + (qs ? '?' + qs : '');
  if (location.hash !== h) history[replace ? 'replaceState' : 'pushState'](null, '', h);
}
// Đọc URL → đặt trạng thái → hiển thị (lúc mở trang và khi bấm Back/Forward).
function applyRoute() {
  const { page, params } = parseHash();
  if (page === 'withdrawals') {
    const st = WSTATUS_KEYS.includes(params.get('status')) ? params.get('status') : 'PENDING';
    if (state.wFilter !== st) { state.wFilter = st; state.loaded.withdrawals = false; }
  }
  if (page === 'subs') {
    const uid = params.get('user'), q = params.get('q') || '';
    state.mergeFor = null; state.mergeResults = [];
    if (uid) { state.openId = uid; state.lastQ = ''; state.users = null; }       // null = cần tải theo URL
    else if (q) { state.lastQ = q; state.openId = null; state.users = null; }
    else { state.users = []; state.lastQ = ''; state.openId = null; }
  }
  if (page === 'bank') {
    const st = BSTATUS_KEYS.includes(params.get('status')) ? params.get('status') : 'CLAIMED';
    if (state.bFilter !== st) { state.bFilter = st; state.loaded.bank = false; }
  }
  if (page === 'templates') {
    const ty = params.get('type');
    if (ty && ty !== state.tplType) { state.tplType = ty; state.loaded.templates = false; }
  }
  tab(page, true);
}
window.addEventListener('popstate', () => { if (token && $('app').style.display !== 'none') applyRoute(); });

function tab(t, fromRoute) {
  if (!fromRoute) {
    setHash(t);
    if (t === 'subs') { state.users = []; state.lastQ = ''; state.openId = null; state.mergeFor = null; }
  }
  state.tab = t;
  document.body.classList.remove('nav-open');
  $('pageTitle').textContent = PAGES[t].title; $('pageSub').textContent = PAGES[t].sub;
  document.querySelectorAll('#nav button').forEach((b) => b.classList.toggle('on', b.dataset.t === t));
  ({ withdrawals: renderWithdrawals, subs: renderSubs, tips: renderTips, products: renderProducts, ads: renderAds, templates: renderTemplates, bank: renderBank, promos: renderPromos, prices: renderPrices })[t]();
  window.scrollTo(0, 0);
}

// ---------- Rút tiền ----------
async function renderWithdrawals() {
  const filter = state.wFilter || 'PENDING';
  const list = await load('withdrawals', '/admin/withdrawals' + (filter === 'ALL' ? '' : '?status=' + filter), 'renderWithdrawals()');
  if (!list) return;
  const seg = ['PENDING','PROCESSING','COMPLETED','REJECTED','ALL'].map((s) => '<button class="' + (s === filter ? 'on' : '') + '" onclick="setWFilter(\'' + s + '\')">' + (WSTATUS[s] || 'Tất cả') + '</button>').join('');
  const total = list.reduce((a, w) => a + Number(w.amount || 0), 0);
  $('view').innerHTML = '<div class="card"><div class="card-h"><div class="seg">' + seg + '</div><span class="muted">' + list.length + ' yêu cầu · ' + vnd(total) + '</span></div>'
    + '<div class="table-wrap"><table><thead><tr><th>Ngày</th><th>Người dùng</th><th>Số tiền</th><th>Tài khoản nhận</th><th>Trạng thái</th><th style="text-align:right">Thao tác</th></tr></thead><tbody>'
    + (list.length ? list.map((w) => '<tr><td>' + day(w.createdAt) + '</td><td><div class="cell-title">' + esc(w.user.name) + '</div><div class="muted">' + esc(w.user.phone || w.user.email || '') + '</div></td>'
      + '<td class="num">' + vnd(w.amount) + '</td><td>' + esc(w.bankName) + '<div class="muted">' + esc(w.bankAccount) + (w.accountHolder ? ' — ' + esc(w.accountHolder) : '') + '</div></td>'
      + '<td><span class="badge ' + w.status + '">' + WSTATUS[w.status] + '</span></td><td><div class="actions">' + wActions(w) + '</div></td></tr>').join('')
      : emptyRow(6, 'inbox', 'Không có yêu cầu nào', filter === 'PENDING' ? 'Đã xử lý hết yêu cầu đang chờ.' : 'Thử chọn trạng thái khác.'))
    + '</tbody></table></div></div>';
}
function setWFilter(st) {
  state.wFilter = st; state.loaded.withdrawals = false;
  setHash('withdrawals', st === 'PENDING' ? null : { status: st });
  renderWithdrawals();
}
function wActions(w) {
  // cls: undefined = nút viền (ghost), '' = nút chính xanh, 'danger' = nút đỏ.
  const b = (s, label, cls) => '<button class="btn sm ' + (cls === undefined ? 'ghost' : cls) + '" onclick="setW(\'' + w.id + '\',\'' + s + '\',this)">' + label + '</button>';
  if (w.status === 'PENDING') return b('PROCESSING','Đang xử lý') + b('COMPLETED','Đã chuyển','') + b('REJECTED','Từ chối','danger');
  if (w.status === 'PROCESSING') return b('COMPLETED','Đã chuyển','') + b('REJECTED','Từ chối','danger');
  return '<span class="muted">—</span>';
}
async function setW(id, status, btn) {
  if (status === 'REJECTED' && !confirm('Từ chối yêu cầu này? Số tiền sẽ hoàn lại số dư của user.')) return;
  if (status === 'COMPLETED' && !confirm('Xác nhận ĐÃ CHUYỂN KHOẢN cho user?')) return;
  // Khoá cả hàng: bấm "Đã chuyển" rồi "Từ chối" liền nhau cũng là gửi 2 lệnh mâu thuẫn.
  const row = btn && btn.closest('tr'); if (row) row.querySelectorAll('button').forEach((b) => { if (b !== btn) b.disabled = true; });
  await busy(btn, async () => {
    try { await api('/admin/withdrawals/' + id, { method: 'PATCH', body: { status } }); toast('Đã cập nhật yêu cầu', 'ok'); refreshPending(); await renderWithdrawals(); }
    catch (e) { toast(e.message, 'err'); if (row) row.querySelectorAll('button').forEach((b) => (b.disabled = false)); }
  });
}

// ---------- Thanh toán chuyển khoản ----------
const BSTATUS = { CLAIMED:'Khách báo đã chuyển', PENDING:'Đang xem QR', PAID:'Đã lên gói', CANCELLED:'Đã huỷ' };
const BSTATUS_KEYS = ['CLAIMED', 'PENDING', 'PAID', 'CANCELLED', 'ALL'];
const BCLASS = { CLAIMED:'PENDING', PENDING:'', PAID:'COMPLETED', CANCELLED:'CANCELLED' };
const time = (d) => d ? new Date(d).toLocaleString('vi-VN', { hour:'2-digit', minute:'2-digit', day:'2-digit', month:'2-digit' }) : '—';
async function renderBank() {
  const filter = state.bFilter || 'CLAIMED';
  if (!state.loaded.bank) $('view').innerHTML = loadingView();
  let st, banks, list;
  try {
    [st, banks, list] = await Promise.all([
      api('/admin/bank-transfer/settings'),
      state.banks ? Promise.resolve(state.banks) : api('/admin/bank-transfer/banks'),
      api('/admin/bank-transfer/orders' + (filter === 'ALL' ? '' : '?status=' + filter)),
    ]);
  } catch (e) { if (state.tab === 'bank') { $('view').innerHTML = errorView(e.message, 'renderBank()'); state.loaded.bank = false; } return; }
  if (state.tab !== 'bank') return;
  state.loaded.bank = true; state.banks = banks;
  const bankOpts = '<option value="">— Chọn ngân hàng —</option>' + banks.map((b) => '<option value="' + b.bin + '"' + (b.bin === st.bankBin ? ' selected' : '') + '>' + esc(b.name) + ' (' + b.code + ')</option>').join('');
  const plat = (k, label) => '<label class="ck" style="display:inline-flex;gap:6px;align-items:center;margin:0 14px 0 0"><input type="checkbox" style="width:auto;min-height:0" id="bp-' + k + '"' + (st.platforms.includes(k) ? ' checked' : '') + ' />' + label + '</label>';
  const ready = st.bankBin && st.accountNumber && st.accountName;
  const settings = '<div class="card"><div class="card-h"><h3>Tài khoản nhận tiền</h3>'
    + '<span class="badge ' + (st.enabled ? 'COMPLETED' : 'OFF') + '">' + (st.enabled ? 'Đang bật — khách thấy mã QR' : 'Đang tắt') + '</span></div><div class="card-b">'
    + '<div class="row"><div><label style="margin-top:0">Ngân hàng</label><select id="bBin">' + bankOpts + '</select></div>'
    + '<div><label style="margin-top:0">Số tài khoản</label><input id="bAcc" value="' + esc(st.accountNumber) + '" placeholder="VD: 0011001234567" /></div></div>'
    + '<div class="row" style="margin-top:12px"><div><label>Tên chủ tài khoản</label><input id="bName" value="' + esc(st.accountName) + '" placeholder="IN HOA KHÔNG DẤU, VD: CONG TY ABC" /></div>'
    + '<div style="max-width:200px"><label>Tiền tố nội dung CK</label><input id="bPre" value="' + esc(st.contentPrefix) + '" placeholder="NKAC" /></div></div>'
    + '<div class="muted" style="margin-top:6px">Mỗi đơn có nội dung riêng = tiền tố + 6 số (VD <b>' + esc(st.contentPrefix) + '482193</b>) để đối chiếu sao kê, và để sau này nối SePay/Casso tự xác nhận.</div>'
    + '<label>Ghi chú hiện dưới mã QR</label><input id="bNote" value="' + esc(st.note) + '" placeholder="VD: Gói được kích hoạt trong 30 phút (8:00–21:00)" />'
    + '<label>Hiện thanh toán chuyển khoản trên</label><div style="margin-top:4px">' + plat('android', 'Android') + plat('web', 'Web') + plat('ios', 'iPhone (iOS)') + '</div>'
    + '<div class="muted" style="margin-top:4px">Lưu ý: Apple yêu cầu gói dịch vụ số trong app iOS mua qua App Store — bật chuyển khoản trên iOS có thể bị từ chối khi duyệt app.</div>'
    + '<div class="form-actions"><button class="btn" onclick="saveBank(this)">Lưu cấu hình</button>'
    + (st.enabled ? '<button class="btn danger" onclick="toggleBank(false,this)">Tắt thanh toán chuyển khoản</button>' : '<button class="btn ghost" onclick="toggleBank(true,this)"' + (ready ? '' : ' disabled title="Lưu đủ ngân hàng, số tài khoản, tên chủ tài khoản trước"') + '>Bật cho khách</button>')
    + '</div></div></div>';
  const seg = BSTATUS_KEYS.map((k) => '<button class="' + (k === filter ? 'on' : '') + '" onclick="setBFilter(\'' + k + '\')">' + (BSTATUS[k] || 'Tất cả') + '</button>').join('');
  const rows = list.length ? list.map((o) => '<tr><td><b style="font-family:ui-monospace,monospace">' + esc(o.code) + '</b><div class="muted">' + time(o.claimedAt || o.createdAt) + '</div></td>'
    + '<td><div class="cell-title">' + esc(o.user.name) + '</div><div class="muted">' + esc(o.user.email || o.user.phone || '') + '</div></td>'
    + '<td>' + esc(PLANS[o.plan] || o.plan) + '</td><td class="num">' + vnd(o.amountVnd) + (o.promoCode ? '<div class="muted" style="font-weight:500">Mã ' + esc(o.promoCode.code) + ' −' + o.promoCode.percentOff + '% (gốc ' + vnd(o.listPriceVnd) + ')</div>' : '') + '</td>'
    + '<td><span class="badge ' + BCLASS[o.status] + '">' + BSTATUS[o.status] + '</span>' + (o.provider && o.provider !== 'MANUAL' ? '<div class="muted">Tự động · ' + o.provider + '</div>' : '') + '</td>'
    + '<td><div class="actions">' + (o.status === 'PAID' || o.status === 'CANCELLED' ? (o.status === 'PAID' ? '<span class="muted">' + time(o.paidAt) + '</span>' : '<span class="muted">—</span>')
      : '<button class="btn sm" onclick="confirmOrder(\'' + o.id + '\',\'' + esc(o.code) + '\',' + o.amountVnd + ',this)">Đã nhận tiền · lên gói</button><button class="btn sm danger" onclick="cancelOrder(\'' + o.id + '\',this)">Huỷ</button>') + '</div></td></tr>').join('')
    : emptyRow(6, 'inbox', 'Không có đơn nào', filter === 'CLAIMED' ? 'Chưa có khách nào báo đã chuyển khoản.' : 'Thử chọn trạng thái khác.');
  const orders = '<div class="card"><div class="card-h"><div class="seg">' + seg + '</div><span class="muted">' + list.length + ' đơn</span></div>'
    + '<div class="card-b muted" style="padding-top:0">Mở app ngân hàng, tìm giao dịch có đúng <b>nội dung</b> và <b>số tiền</b> rồi bấm "Đã nhận tiền" — gói được kích hoạt ngay và khách nhận thông báo.</div>'
    + '<div class="table-wrap"><table><thead><tr><th>Nội dung CK</th><th>Khách</th><th>Gói</th><th>Số tiền</th><th>Trạng thái</th><th style="text-align:right">Thao tác</th></tr></thead><tbody>' + rows + '</tbody></table></div></div>';
  $('view').innerHTML = settings + orders;
}
function setBFilter(k) { state.bFilter = k; state.loaded.bank = false; setHash('bank', k === 'CLAIMED' ? null : { status: k }); renderBank(); }
function bankBody() {
  return { bankBin: $('bBin').value, accountNumber: $('bAcc').value.trim(), accountName: $('bName').value.trim(), contentPrefix: $('bPre').value.trim(), note: $('bNote').value,
    platforms: ['android', 'web', 'ios'].filter((k) => $('bp-' + k).checked) };
}
async function saveBank(btn) {
  await busy(btn, async () => { try { await api('/admin/bank-transfer/settings', { method: 'PUT', body: bankBody() }); toast('Đã lưu cấu hình', 'ok'); await renderBank(); } catch (e) { toast(e.message, 'err'); } }, 'Đang lưu…');
}
async function toggleBank(on, btn) {
  if (!on && !confirm('Tắt thanh toán chuyển khoản? Khách sẽ không thấy mã QR nữa.')) return;
  await busy(btn, async () => { try { await api('/admin/bank-transfer/settings', { method: 'PUT', body: { ...bankBody(), enabled: on } }); toast(on ? 'Đã bật — khách thấy mã QR khi mua gói' : 'Đã tắt', 'ok'); await renderBank(); } catch (e) { toast(e.message, 'err'); } });
}
async function confirmOrder(id, code, amount, btn) {
  if (!confirm('Xác nhận ĐÃ NHẬN ' + vnd(amount) + ' với nội dung ' + code + '?\nGói sẽ được kích hoạt ngay cho khách.')) return;
  const row = btn.closest('tr'); row.querySelectorAll('button').forEach((b) => { if (b !== btn) b.disabled = true; });
  await busy(btn, async () => { try { await api('/admin/bank-transfer/orders/' + id + '/confirm', { method: 'POST' }); toast('Đã lên gói cho khách', 'ok'); refreshPending(); await renderBank(); } catch (e) { toast(e.message, 'err'); row.querySelectorAll('button').forEach((b) => (b.disabled = false)); } }, 'Đang kích hoạt…');
}
async function cancelOrder(id, btn) {
  if (!confirm('Huỷ đơn này?')) return;
  await busy(btn, async () => { try { await api('/admin/bank-transfer/orders/' + id + '/cancel', { method: 'POST' }); toast('Đã huỷ đơn', 'ok'); refreshPending(); await renderBank(); } catch (e) { toast(e.message, 'err'); } }, 'Đang huỷ…');
}

// ---------- Mã khuyến mãi ----------
// PERCENT: giảm % đơn chuyển khoản. TRIAL: khách nhập mã nhận gói dùng thử N ngày.
function promoStatus(p) {
  const now = Date.now();
  if (!p.active) return '<span class="badge OFF">Đã tắt</span>';
  if (p.startsAt && now < +new Date(p.startsAt)) return '<span class="badge WAIT">Chưa đến ngày</span>';
  if (p.expiresAt && now >= +new Date(p.expiresAt)) return '<span class="badge EXPIRED">Hết hạn</span>';
  if (p.maxUses !== null && p.usedCount >= p.maxUses) return '<span class="badge EXPIRED">Hết lượt</span>';
  return '<span class="badge RUN">Đang áp dụng</span>';
}
function promoValue(p) {
  if (p.type === 'TRIAL') return 'Dùng thử <b>' + esc(PLANS[p.trialPlan] || p.trialPlan) + '</b> · ' + p.trialDays + ' ngày';
  return 'Giảm <b>' + p.percentOff + '%</b><div class="muted">' + planScope(p.plans) + '</div>';
}
// Gọn danh sách gói áp mã: đủ cả nhóm thì ghi "Mọi gói Chủ nhà" thay vì liệt kê.
function planScope(plans) {
  if (!plans.length) return 'Mọi gói';
  const groups = [['OWNER_', 'Chủ nhà'], ['CONTRACTOR_', 'Nhà thầu']];
  const out = [];
  let rest = plans.slice();
  for (const [pre, name] of groups) {
    const all = Object.keys(PLANS).filter((k) => k.startsWith(pre));
    if (all.every((k) => plans.includes(k))) { out.push('Mọi gói ' + name); rest = rest.filter((k) => !k.startsWith(pre)); }
  }
  return out.concat(rest.map((x) => esc(PLANS[x] || x))).join(', ');
}
async function renderPromos() {
  const data = await load('promos', '/admin/promos', 'renderPromos()');
  if (!data) return;
  state.promos = data;
  const p = state.editPromo || { type: state.promoType || 'PERCENT', plans: [] };
  const type = p.type;
  const table = '<table><thead><tr><th>Mã</th><th>Ưu đãi</th><th>Đã dùng</th><th>Thời hạn</th><th>Trạng thái</th><th></th></tr></thead><tbody>'
    + (data.length ? data.map((x, i) => '<tr' + (p.id === x.id ? ' style="background:var(--brand-50)"' : '') + '><td><b style="font-family:ui-monospace,monospace">' + esc(x.code) + '</b>' + (x.note ? '<div class="muted">' + esc(x.note) + '</div>' : '') + '</td>'
      + '<td>' + promoValue(x) + '</td><td class="num">' + x.usedCount + (x.maxUses !== null ? ' / ' + x.maxUses : '') + (x.redemptions.length ? '<div class="muted" style="font-weight:400">' + x.redemptions.slice(0, 3).map((r) => esc(r.user.name)).join(', ') + (x.usedCount > 3 ? '…' : '') + '</div>' : '') + '</td>'
      + '<td style="white-space:nowrap">' + (x.startsAt || x.expiresAt ? (x.startsAt ? day(x.startsAt) : '…') + ' → ' + (x.expiresAt ? day(new Date(+new Date(x.expiresAt) - 1).toISOString()) : '…') : '<span class="muted">Không giới hạn</span>') + '</td>'
      + '<td>' + promoStatus(x) + '</td>'
      + '<td><div class="actions"><button class="btn sm ghost" onclick="state.editPromo=state.promos[' + i + '];renderPromos();scrollTo(0,0)">Sửa</button>'
      + (x.active ? '<button class="btn sm danger" onclick="delPromo(\'' + x.id + '\',' + x.usedCount + ',this)">' + (x.usedCount ? 'Tắt' : 'Xoá') + '</button>' : '<button class="btn sm ghost" onclick="togglePromo(\'' + x.id + '\',true,this)">Bật lại</button>') + '</div></td></tr>').join('')
      : emptyRow(6, 'tag', 'Chưa có mã khuyến mãi', 'Tạo mã giảm % hoặc mã dùng thử ở bên phải.'))
    + '</tbody></table>';
  const used = p.id && p.usedCount > 0;
  const seg = '<div class="seg" style="margin-bottom:4px">' + [['PERCENT', 'Giảm % đơn hàng'], ['TRIAL', 'Mã dùng thử']].map(([k, l]) => '<button type="button" class="' + (k === type ? 'on' : '') + '"' + (used ? ' disabled' : '') + ' onclick="state.promoType=\'' + k + '\';state.editPromo=Object.assign({},state.editPromo||{plans:[]},{type:\'' + k + '\'});renderPromos()">' + l + '</button>').join('') + '</div>';
  const planCk = Object.keys(PLANS).map((k) => '<label class="ck" style="display:flex;gap:6px;align-items:center;margin:4px 0;font-weight:500"><input type="checkbox" style="width:auto;min-height:0" class="pp-plan" value="' + k + '"' + (p.plans && p.plans.includes(k) ? ' checked' : '') + ' />' + esc(PLANS[k]) + '</label>').join('');
  const trialOpts = Object.keys(PLANS).map((k) => '<option value="' + k + '"' + (k === (p.trialPlan || 'STANDARD_MONTHLY') ? ' selected' : '') + '>' + esc(PLANS[k]) + '</option>').join('');
  const body = type === 'PERCENT'
    ? '<label>Giảm (%)</label><input id="ppPct" type="number" min="1" max="100" value="' + (p.percentOff || '') + '" placeholder="VD: 20" />'
      + '<label>Áp dụng cho gói</label><div class="muted" style="margin-bottom:4px">Không tick gói nào = áp dụng mọi gói.</div>' + planCk
      + '<div class="muted" style="margin-top:6px">Mã giảm % áp vào số tiền trên mã QR chuyển khoản. Giảm 100% = khách nhận gói ngay, không cần chuyển khoản.</div>'
    : '<div class="row" style="margin-top:12px"><div><label>Gói dùng thử</label><select id="ppPlan">' + trialOpts + '</select></div>'
      + '<div style="max-width:120px"><label>Số ngày</label><input id="ppDays" type="number" min="1" max="365" value="' + (p.trialDays || 14) + '" /></div></div>'
      + '<div class="muted" style="margin-top:6px">Khách nhập mã ở trang Gói &amp; Thanh toán → nhận gói ngay. Không áp dụng nếu khách đang có gói cùng loại còn hạn.</div>';
  const form = seg
    + '<label>Mã</label><input id="ppCode" value="' + esc(p.code) + '" placeholder="VD: TET2027" style="text-transform:uppercase;font-family:ui-monospace,monospace"' + (used ? ' disabled title="Mã đã có người dùng"' : '') + ' />'
    + body
    + '<div class="row" style="margin-top:12px"><div><label>Tổng lượt dùng</label><input id="ppMax" type="number" min="1" value="' + (p.maxUses ?? '') + '" placeholder="Không giới hạn" /></div></div>'
    + '<div class="muted" style="margin-top:4px">Mỗi khách dùng 1 mã tối đa 1 lần.</div>'
    + '<div class="row" style="margin-top:12px"><div><label>Từ ngày</label><input id="ppStart" type="date" value="' + dIn(p.startsAt) + '" /></div><div><label>Đến hết ngày</label><input id="ppEnd" type="date" value="' + (p.expiresAt ? dIn(new Date(+new Date(p.expiresAt) - 1).toISOString()) : '') + '" /></div></div>'
    + '<label>Ghi chú nội bộ</label><input id="ppNote" value="' + esc(p.note) + '" placeholder="VD: Khuyến mãi Tết, gửi nhóm Zalo" />'
    + '<div class="form-actions"><button class="btn" onclick="savePromo(this)">' + (p.id ? 'Lưu thay đổi' : 'Tạo mã') + '</button>' + (p.id ? '<button class="btn ghost" onclick="state.editPromo=null;renderPromos()">Huỷ sửa</button>' : '') + '</div>';
  $('view').innerHTML = twoCol('Mã khuyến mãi', data.length, 'state.editPromo=null;renderPromos();$(\'ppCode\').focus()', table, p.id ? 'Sửa mã ' + esc(p.code) : 'Tạo mã mới', form);
}
async function savePromo(btn) {
  const p = state.editPromo || {};
  const type = p.type || state.promoType || 'PERCENT';
  const num = (id) => { const v = $(id).value.trim(); return v === '' ? null : Number(v); };
  const body = { type, code: $('ppCode').value.trim(), maxUses: num('ppMax'), note: $('ppNote').value,
    startsAt: $('ppStart').value ? new Date($('ppStart').value + 'T00:00:00+07:00').toISOString() : null,
    expiresAt: $('ppEnd').value ? new Date(+new Date($('ppEnd').value + 'T00:00:00+07:00') + 86400000).toISOString() : null };
  if (type === 'PERCENT') { body.percentOff = num('ppPct'); body.plans = [...document.querySelectorAll('.pp-plan:checked')].map((c) => c.value); }
  else { body.trialPlan = $('ppPlan').value; body.trialDays = num('ppDays'); }
  if (p.id && p.usedCount > 0) { delete body.code; delete body.type; }
  await busy(btn, async () => { try {
    await api('/admin/promos' + (p.id ? '/' + p.id : ''), { method: p.id ? 'PATCH' : 'POST', body });
    state.editPromo = null; toast(p.id ? 'Đã lưu mã' : 'Đã tạo mã', 'ok'); await renderPromos();
  } catch (e) { toast(e.message, 'err'); } }, 'Đang lưu…');
}
async function delPromo(id, used, btn) {
  if (!confirm(used ? 'Tắt mã này? Khách sẽ không dùng được nữa (giữ lịch sử ' + used + ' lượt đã dùng).' : 'Xoá mã này?')) return;
  await busy(btn, async () => { try { await api('/admin/promos/' + id, { method: 'DELETE' }); if (state.editPromo && state.editPromo.id === id) state.editPromo = null; toast(used ? 'Đã tắt mã' : 'Đã xoá mã', 'ok'); await renderPromos(); } catch (e) { toast(e.message, 'err'); } });
}
async function togglePromo(id, on, btn) {
  await busy(btn, async () => { try { await api('/admin/promos/' + id, { method: 'PATCH', body: { active: on } }); toast('Đã bật lại mã', 'ok'); await renderPromos(); } catch (e) { toast(e.message, 'err'); } });
}

// ---------- Giá gói ----------
async function renderPrices() {
  const data = await load('prices', '/admin/plans', 'renderPrices()');
  if (!data) return;
  const AUD = { OWNER: 'Chủ nhà', CONTRACTOR: 'Nhà thầu', ALL: 'Chủ nhà & chủ thầu', ADDON: 'Tiện ích' };
  const rows = Object.entries(data).map(([k, d]) => {
    const changed = d.priceVnd !== d.basePriceVnd;
    return '<tr><td><div class="cell-title">' + esc(d.label) + '</div><div class="muted">' + AUD[d.audience] + ' · ' + (d.durationDays ? d.durationDays + ' ngày' : 'Vĩnh viễn') + (d.retired ? ' · Ngừng bán' : '') + '</div></td>'
      + '<td class="num muted" style="font-weight:500">' + vnd(d.basePriceVnd) + '</td>'
      + '<td><div style="display:flex;gap:6px;align-items:center"><input id="pr-' + k + '" type="number" min="1000" step="1000" value="' + d.priceVnd + '" style="width:150px;flex:none" onkeydown="if(event.key===\'Enter\')savePrice(\'' + k + '\',this.nextElementSibling)" />'
      + '<button class="btn sm" onclick="savePrice(\'' + k + '\',this)">Lưu</button>'
      + (changed ? '<button class="btn sm ghost" onclick="resetPrice(\'' + k + '\',this)">Về mặc định</button>' : '') + '</div></td>'
      + '<td>' + (changed ? '<span class="badge PROCESSING">Đã chỉnh</span>' : '<span class="muted">Mặc định</span>') + '</td></tr>';
  }).join('');
  $('view').innerHTML = '<div class="card"><div class="card-h"><h3>Giá bán các gói</h3></div>'
    + '<div class="card-b muted" style="padding-bottom:0">Giá mới hiện ngay trên bảng giá trong app và áp cho thanh toán chuyển khoản (QR). Giá thu qua App Store / Google Play phải chỉnh riêng trên App Store Connect / Play Console cho khớp.</div>'
    + '<div class="table-wrap" style="margin-top:12px"><table><thead><tr><th>Gói</th><th>Giá mặc định</th><th>Giá bán hiện tại (đ)</th><th></th></tr></thead><tbody>' + rows + '</tbody></table></div></div>';
}
async function savePrice(plan, btn) {
  const v = Number($('pr-' + plan).value);
  if (!v || v < 1000) return toast('Giá phải từ 1.000đ trở lên', 'err');
  await busy(btn, async () => { try { await api('/admin/plans/' + plan, { method: 'PUT', body: { priceVnd: Math.round(v) } }); toast('Đã cập nhật giá ' + (PLANS[plan] || plan) + ': ' + vnd(v), 'ok'); await renderPrices(); } catch (e) { toast(e.message, 'err'); } }, 'Đang lưu…');
}
async function resetPrice(plan, btn) {
  await busy(btn, async () => { try { await api('/admin/plans/' + plan, { method: 'PUT', body: { priceVnd: null } }); toast('Đã về giá mặc định', 'ok'); await renderPrices(); } catch (e) { toast(e.message, 'err'); } });
}

// ---------- Gói ----------
const DEFAULT_TRIAL_DAYS = 14;
// Gói theo tháng là đúng tinh thần "dùng thử"; vẫn cho chọn AI Premium để khách thử tính năng AI.
const TRIAL_PLANS = ['STANDARD_MONTHLY', 'OWNER_MONTHLY', 'CONTRACTOR_MONTHLY'];
function subSource(s) {
  if (s.transactionId.startsWith('admin-trial-')) return '<span class="badge TRIAL">Dùng thử</span>';
  if (s.transactionId.startsWith('admin-grant-')) return '<span class="badge">Admin tặng</span>';
  if (s.store === 'PROMO' || s.transactionId.startsWith('promo-trial-')) return '<span class="badge TRIAL">Mã dùng thử</span>';
  if (s.store === 'BANK') return '<span class="badge COMPLETED">Chuyển khoản</span>';
  return '<span class="badge">' + (s.store === 'GOOGLE' ? 'Google Play' : 'App Store') + '</span>';
}
const ROLE = { OWNER: 'Chủ nhà', MAIN_CONTRACTOR: 'Nhà thầu', SUB_CONTRACTOR: 'Thầu phụ', SUPERVISOR: 'Giám sát' };
const PSTATUS = { DRAFT: 'Nháp', PLANNING: 'Lập kế hoạch', ACTIVE: 'Đang thi công', HANDOVER: 'Bàn giao', DONE: 'Hoàn thành' };
const roleBadge = (r) => r ? '<span class="badge ' + (r === 'MAIN_CONTRACTOR' ? 'PROCESSING' : 'COMPLETED') + '">' + (ROLE[r] || esc(r)) + '</span>' : '<span class="badge">Chưa rõ vai trò</span>';
// Gói đang có hiệu lực (không tính add-on AI) — dùng cho cột "Gói" ở danh sách khách mới.
function currentPlan(u) {
  const now = Date.now();
  const s = u.subscriptions.find((x) => x.status === 'ACTIVE' && (!x.expiresAt || +new Date(x.expiresAt) > now) && x.plan !== 'AI_PREMIUM');
  if (!s) return '<span class="muted">Miễn phí</span>';
  return esc(PLANS[s.plan]) + (s.transactionId.startsWith('admin-trial-') ? ' <span class="badge TRIAL">Dùng thử</span>' : '');
}
function trialCell(p) {
  if (p.trialDaysLeft > 0) return '<span class="badge ' + (p.trialDaysLeft <= 7 ? 'WAIT' : 'RUN') + '">Còn ' + p.trialDaysLeft + ' ngày</span><div class="muted">đến ' + day(p.trialEndsAt) + '</div>';
  if (p.readOnly === true) return '<span class="badge OFF">Hết — đang chỉ đọc</span>';
  if (p.readOnly === false) return '<span class="badge RUN">Hết — đã có gói</span>';
  return '<span class="muted">Theo gói của người trả tiền</span>';
}
function userCard(u) {
  const planOpts = (def) => Object.entries(PLANS).map(([k, v]) => '<option value="' + k + '"' + (k === def ? ' selected' : '') + '>' + esc(v) + '</option>').join('');
  // Nhà thầu cần gói Nhà thầu mới tạo thêm được dự án — chọn sẵn cho đúng, tránh kích hoạt nhầm.
  const defPlan = 'STANDARD_MONTHLY';
  const trialPlanOpts = TRIAL_PLANS.map((k) => '<option value="' + k + '"' + (k === defPlan ? ' selected' : '') + '>' + esc(PLANS[k]) + '</option>').join('');
  return '<div class="card">'
    + '<div class="user-h"><div class="avatar">' + esc(initials(u.name)) + '</div><div style="min-width:0;flex:1"><b>' + esc(u.name) + '</b> ' + roleBadge(u.role)
    + '<div class="muted">' + [u.phone, u.email].filter(Boolean).map(esc).join(' · ') + ' · đăng ký ' + day(u.createdAt) + ' · ' + (u.loginMethod === 'PASSWORD' ? 'đăng nhập bằng mật khẩu' : 'chưa đặt mật khẩu (OTP / được mời)') + '</div></div>'
    + '<button class="btn sm ghost" onclick="toggleMerge(\'' + u.id + '\')">' + (state.mergeFor === u.id ? 'Đóng gộp' : 'Gộp tài khoản') + '</button></div>'
    + (state.mergeFor === u.id ? mergePanel(u) : '')
    + '<div class="sub-h">Gói</div>'
    + '<div class="table-wrap"><table><thead><tr><th>Gói</th><th>Nguồn</th><th>Bắt đầu</th><th>Hết hạn</th><th>Trạng thái</th><th></th></tr></thead><tbody>'
    + (u.subscriptions.length ? u.subscriptions.map((s) => '<tr><td class="cell-title">' + esc(PLANS[s.plan] || s.plan) + '</td><td>' + subSource(s) + '</td><td>' + day(s.startedAt) + '</td><td>' + (s.expiresAt ? day(s.expiresAt) : 'Vĩnh viễn') + '</td>'
      + '<td><span class="badge ' + s.status + '">' + (SUBSTATUS[s.status] || esc(s.status)) + '</span></td><td><div class="actions">' + (s.status === 'ACTIVE' ? '<button class="btn sm danger" onclick="cancelSub(\'' + s.id + '\',this)">Huỷ gói</button>' : '') + '</div></td></tr>').join('')
      : emptyRow(6, 'crown', 'Chưa có gói nào', 'Người dùng đang ở gói miễn phí.'))
    + '</tbody></table></div>'
    + '<div class="sub-h">Dự án (' + u.projects.length + ')</div>'
    + '<div class="table-wrap"><table><thead><tr><th>Dự án</th><th>Vai trò</th><th>Trạng thái</th><th>Dùng thử miễn phí 61 ngày</th></tr></thead><tbody>'
    + (u.projects.length ? u.projects.map((p) => '<tr><td><div class="cell-title">' + esc(p.name) + '</div>' + (p.isBillingOwner ? '<div class="muted">Người trả tiền của dự án</div>' : '') + '</td><td>' + (ROLE[p.role] || esc(p.role)) + '</td>'
      + '<td>' + (PSTATUS[p.status] || esc(p.status)) + '</td><td>' + trialCell(p) + '</td></tr>').join('')
      : emptyRow(4, 'inbox', 'Chưa tham gia dự án nào', u.role === 'MAIN_CONTRACTOR' ? 'Nhà thầu được tạo miễn phí dự án đầu tiên.' : 'Mỗi dự án chủ nhà tạo được dùng thử miễn phí 61 ngày.'))
    + '</tbody></table></div>'
    + '<div class="panels">'
    // Kích hoạt trải nghiệm: cho khách dùng thử trước khi cài app mua qua App Store/Google Play.
    + '<div class="panel trial"><h4>' + icon('spark', 16) + 'Kích hoạt gói trải nghiệm</h4><p>Dùng thử đủ tính năng, tự hết hạn, khách nhận thông báo trong app.</p>'
    + '<label>Gói</label><select id="tp-' + u.id + '">' + trialPlanOpts + '</select>'
    + '<label>Số ngày (tối đa 90)</label><div class="days"><input id="td-' + u.id + '" type="number" min="1" max="90" value="' + DEFAULT_TRIAL_DAYS + '" /><div class="chips">'
    + [7, 14, 30].map((n) => '<button class="btn sm ghost" onclick="$(\'td-' + u.id + '\').value=' + n + '">' + n + ' ngày</button>').join('') + '</div></div>'
    + '<button class="btn block" style="margin-top:12px" onclick="activateTrial(\'' + u.id + '\',this)">Kích hoạt dùng thử</button></div>'
    + '<div class="panel"><h4>' + icon('gift', 16) + 'Tặng / gia hạn gói</h4><p>Khuyến mãi hoặc bù lỗi thanh toán. Không tính hoa hồng affiliate.</p>'
    + '<label>Gói</label><select id="gp-' + u.id + '">' + planOpts(defPlan) + '</select>'
    + '<label>Số ngày (để trống = theo gói)</label><input id="gd-' + u.id + '" type="number" min="1" />'
    + '<button class="btn ghost block" style="margin-top:12px" onclick="grant(\'' + u.id + '\',this)">Tặng gói</button></div>'
    + '</div></div>';
}
// ---------- Gộp tài khoản ----------
// Cùng 1 người có 2 tài khoản (VD được mời bằng email ở dự án này, bằng SĐT ở dự án khác, hoặc từng
// đăng nhập OTP) → đăng ký báo "Email và SĐT thuộc 2 tài khoản". Admin xác minh rồi gộp tại đây.
function toggleMerge(id) { state.mergeFor = state.mergeFor === id ? null : id; state.mergeResults = []; state.mergeQ = ''; renderSubs(); }
function mergePanel(u) {
  const bothNoPwd = (c) => u.loginMethod !== 'PASSWORD' && c.loginMethod !== 'PASSWORD';
  return '<div class="merge"><b>Gộp một tài khoản khác VÀO tài khoản này</b>'
    + '<p class="muted" style="margin:4px 0 10px">Toàn bộ dự án, lời mời, gói, hoa hồng, ảnh, bình luận… của tài khoản kia được chuyển sang <b>' + esc(u.name) + '</b>, rồi tài khoản kia bị xoá. Chỉ gộp khi đã xác minh 2 tài khoản là của cùng 1 người.</p>'
    + '<div class="search"><div class="field">' + icon('search') + '<input id="mq" value="' + esc(state.mergeQ) + '" placeholder="SĐT, email hoặc tên của tài khoản cần gộp vào" onkeydown="if(event.key===\'Enter\')findMerge(\'' + u.id + '\')" /></div>'
    + '<button class="btn ghost" id="mqBtn" onclick="findMerge(\'' + u.id + '\')">Tìm</button></div>'
    + (state.mergeResults.length ? '<div class="merge-list">' + state.mergeResults.map((c, i) => '<div class="merge-item"><div style="min-width:0;flex:1"><b>' + esc(c.name) + '</b> ' + roleBadge(c.role)
        + '<div class="muted">' + [c.phone, c.email].filter(Boolean).map(esc).join(' · ') + ' · ' + c.projects.length + ' dự án · ' + c.subscriptions.length + ' gói · ' + (c.loginMethod === 'PASSWORD' ? 'có mật khẩu' : 'chưa đặt mật khẩu') + '</div>'
        + (bothNoPwd(c) ? '<label style="display:flex;gap:8px;align-items:center;margin:8px 0 0;font-weight:500"><input type="checkbox" id="mp-' + i + '" checked style="width:auto;min-height:0" /> Cho khách đặt mật khẩu bằng cách Đăng ký lại (đăng xuất phiên OTP cũ)</label>' : '')
        + '</div><button class="btn sm danger" onclick="mergeInto(\'' + u.id + '\',' + i + ',this)">Gộp vào đây</button></div>').join('') + '</div>' : '')
    + '</div>';
}
async function findMerge(keepId) {
  state.mergeQ = $('mq').value.trim();
  if (!state.mergeQ) return toast('Nhập SĐT, email hoặc tên để tìm');
  await busy($('mqBtn'), async () => {
    try {
      state.mergeResults = (await api('/admin/users?q=' + encodeURIComponent(state.mergeQ))).filter((x) => x.id !== keepId);
      if (!state.mergeResults.length) toast('Không tìm thấy tài khoản khác phù hợp');
      renderSubs();
    } catch (e) { toast(e.message, 'err'); }
  }, 'Đang tìm…');
}
async function mergeInto(keepId, i, btn) {
  const keep = state.users.find((x) => x.id === keepId); const drop = state.mergeResults[i];
  const allow = $('mp-' + i) ? $('mp-' + i).checked : false;
  if (!confirm('GỘP "' + drop.name + '" (' + [drop.phone, drop.email].filter(Boolean).join(', ') + ') VÀO "' + keep.name + '"?\n\n'
    + drop.projects.length + ' dự án, ' + drop.subscriptions.length + ' gói và toàn bộ dữ liệu sẽ chuyển sang. Tài khoản "' + drop.name + '" sẽ bị XOÁ. Không hoàn tác được.')) return;
  await busy(btn, async () => {
    try {
      const r = await api('/admin/users/merge', { method: 'POST', body: { keepId, dropId: drop.id, allowPasswordSetup: allow } });
      const n = Object.values(r.moved).reduce((a, b) => a + b, 0);
      toast('Đã gộp tài khoản — chuyển ' + n + ' mục dữ liệu' + (allow ? '. Khách có thể Đăng ký lại để đặt mật khẩu.' : ''), 'ok');
      state.mergeFor = null; state.mergeResults = [];
      if (state.lastQ) { await findUsers(); } else { state.openId = keepId; setHash('subs', { user: keepId }, true); await refreshSubs(); }
    } catch (e) { toast(e.message, 'err'); }
  }, 'Đang gộp…');
}
function recentTable() {
  const list = state.recent || [];
  return '<div class="card"><div class="card-h"><h3>Khách mới đăng ký</h3><span class="muted">' + list.length + ' người gần nhất</span>'
    + '<button class="btn sm ghost" onclick="state.loaded.subs=false;renderSubs()">Làm mới</button></div>'
    + '<div class="table-wrap"><table><thead><tr><th>Người dùng</th><th>Vai trò</th><th>Đăng ký</th><th>Dự án</th><th>Gói hiện tại</th><th></th></tr></thead><tbody>'
    + (list.length ? list.map((u, i) => {
        const trial = u.projects.filter((p) => p.isBillingOwner && p.trialDaysLeft > 0).map((p) => p.trialDaysLeft);
        return '<tr><td><div class="cell-title">' + esc(u.name) + '</div><div class="muted">' + [u.phone, u.email].filter(Boolean).map(esc).join(' · ') + '</div></td>'
          + '<td>' + roleBadge(u.role) + '</td><td>' + day(u.createdAt) + '<div class="muted">' + (u.loginMethod === 'PASSWORD' ? 'Mật khẩu' : 'OTP') + '</div></td>'
          + '<td>' + u.projects.length + (trial.length ? '<div class="muted">dùng thử còn ' + Math.min(...trial) + ' ngày</div>' : '') + '</td>'
          + '<td>' + currentPlan(u) + '</td><td><div class="actions"><button class="btn sm" onclick="openUser(' + i + ')">Xem</button></div></td></tr>';
      }).join('')
      : emptyRow(6, 'user', 'Chưa có người dùng nào', ''))
    + '</tbody></table></div></div>';
}
async function renderSubs() {
  // Danh sách khách mới — tải 1 lần, bấm "Làm mới" để tải lại.
  if (!state.loaded.subs) {
    const data = await load('subs', '/admin/users/recent?limit=30', 'renderSubs()');
    if (!data) return;
    state.recent = data;
  }
  // Mở từ URL (#/subs?user=… hoặc ?q=…) → tải người dùng tương ứng.
  if (state.users === null) {
    const path = '/admin/users?q=' + encodeURIComponent(state.openId || state.lastQ);
    $('view').innerHTML = loadingView();
    try {
      const users = await api(path);
      if (state.tab !== 'subs') return;
      state.users = state.openId ? users.filter((u) => u.id === state.openId) : users;
      if (!state.users.length) toast(state.openId ? 'Không tìm thấy người dùng này (có thể đã bị gộp/xoá)' : 'Không tìm thấy người dùng phù hợp');
    } catch (e) {
      if (state.tab === 'subs') $('view').innerHTML = errorView(e.message, 'state.users=null;renderSubs()');
      return;
    }
  }
  const searchBox = '<div class="card"><div class="card-b"><div class="search"><div class="field">' + icon('search') + '<input id="uq" placeholder="Tìm theo số điện thoại, email hoặc tên" onkeydown="if(event.key===\'Enter\')findUsers()" /></div>'
    + '<button class="btn" id="uqBtn" onclick="findUsers()">Tìm người dùng</button></div></div></div>';
  const back = state.users.length ? '<button class="btn sm ghost" style="margin-bottom:12px" onclick="backToRecent()">← Khách mới đăng ký</button>' : '';
  $('view').innerHTML = searchBox + back + (state.users.length ? state.users.map(userCard).join('') : recentTable());
  if (state.lastQ) $('uq').value = state.lastQ;
}
function backToRecent() { state.users = []; state.lastQ = ''; state.openId = null; state.mergeFor = null; setHash('subs'); renderSubs(); }
function openUser(i) {
  state.users = [state.recent[i]]; state.openId = state.recent[i].id; state.lastQ = '';
  setHash('subs', { user: state.openId });
  renderSubs(); window.scrollTo(0, 0);
}
async function findUsers() {
  state.lastQ = $('uq').value;
  if (!state.lastQ.trim()) return toast('Nhập SĐT, email hoặc tên để tìm');
  await busy($('uqBtn'), async () => {
    try {
      const users = await api('/admin/users?q=' + encodeURIComponent(state.lastQ));
      if (state.tab !== 'subs') return;
      state.users = users; state.openId = null;
      setHash('subs', { q: state.lastQ.trim() });
      if (!users.length) toast('Không tìm thấy người dùng phù hợp');
      renderSubs();
    }
    catch (e) { toast(e.message, 'err'); }
  }, 'Đang tìm…');
}
// Tải lại sau khi tặng/kích hoạt/huỷ gói: theo kết quả tìm kiếm, hoặc người đang mở từ danh sách khách mới.
async function refreshSubs() {
  if (state.lastQ) return findUsers();
  const recent = await api('/admin/users/recent?limit=30');
  state.recent = recent;
  state.users = state.openId ? recent.filter((u) => u.id === state.openId) : [];
  renderSubs();
}
async function grant(userId, btn) {
  const plan = $('gp-' + userId).value; const d = $('gd-' + userId).value;
  if (!confirm('Tặng gói "' + PLANS[plan] + '" cho user này?')) return;
  await busy(btn, async () => {
    try { await api('/admin/subscriptions', { method: 'POST', body: { userId, plan, ...(d ? { days: Number(d) } : {}) } }); toast('Đã tặng gói', 'ok'); await refreshSubs(); } catch (e) { toast(e.message, 'err'); }
  });
}
async function activateTrial(userId, btn) {
  const plan = $('tp-' + userId).value; const d = Number($('td-' + userId).value || DEFAULT_TRIAL_DAYS);
  if (!(d >= 1 && d <= 90)) return toast('Số ngày phải từ 1 đến 90', 'err');
  if (!confirm('Kích hoạt dùng thử "' + PLANS[plan] + '" trong ' + d + ' ngày cho user này?')) return;
  await busy(btn, async () => {
    try { await api('/admin/subscriptions/trial', { method: 'POST', body: { userId, plan, days: d } }); toast('Đã kích hoạt gói trải nghiệm', 'ok'); await refreshSubs(); } catch (e) { toast(e.message, 'err'); }
  });
}
async function cancelSub(id, btn) {
  if (!confirm('Huỷ gói này ngay (VD user đã được hoàn tiền)?')) return;
  await busy(btn, async () => {
    try { await api('/admin/subscriptions/' + id + '/cancel', { method: 'POST' }); toast('Đã huỷ gói', 'ok'); await refreshSubs(); } catch (e) { toast(e.message, 'err'); }
  });
}

// ---------- Khung 2 cột dùng chung cho Bài viết / Sản phẩm / Quảng cáo ----------
function twoCol(listTitle, count, onNew, tableHtml, formTitle, formHtml) {
  return '<div class="grid-2"><div class="card"><div class="card-h"><h3>' + listTitle + '</h3><span class="muted">' + count + ' mục</span>'
    + '<button class="btn sm" onclick="' + onNew + '">' + icon('plus', 16) + 'Thêm mới</button></div><div class="table-wrap">' + tableHtml + '</div></div>'
    + '<div class="card sticky"><div class="card-h"><h3>' + formTitle + '</h3></div><div class="card-b">' + formHtml + '</div></div></div>';
}

// ---------- Bộ bước mẫu theo hình thức hợp đồng ----------
async function renderTemplates() {
  const types = await load('templates', '/admin/templates', 'renderTemplates()');
  if (!types) return;
  state.tplTypes = types;
  const cur = types.find((x) => x.value === state.tplType) ? state.tplType : types[0].value;
  state.tplType = cur;
  const chips = types.map((x) => '<button class="btn sm ' + (x.value === cur ? '' : 'ghost') + '" onclick="pickTpl(\'' + x.value + '\')">' + esc(x.label) + (x.custom ? ' · riêng' : '') + '</button>').join('');
  $('view').innerHTML = '<div class="card"><div class="card-b"><div class="chips">' + chips + '</div></div></div><div id="tplBox">' + loadingView() + '</div>';
  let d;
  try { d = await api('/admin/templates/' + cur); } catch (e) { $('tplBox').innerHTML = errorView(e.message, 'renderTemplates()'); return; }
  if (state.tab !== 'templates' || state.tplType !== cur) return;
  state.tpl = d;
  const label = types.find((x) => x.value === cur).label;
  const head = d.custom
    ? '<div class="card-h"><h3>' + esc(label) + ' — bộ bước riêng</h3><span class="muted">' + d.phases.length + ' hạng mục</span><button class="btn sm danger" onclick="resetTpl(this)">Bỏ bộ riêng, dùng quy trình chuẩn</button></div>'
    : '<div class="card-h"><h3>' + esc(label) + ' — đang dùng quy trình chuẩn</h3><span class="muted">' + d.phases.length + ' hạng mục · chỉ xem</span><button class="btn sm" onclick="forkTpl(this)">' + icon('plus', 16) + 'Tạo bộ bước riêng để chỉnh</button></div>';
  const ro = !d.custom;
  const phases = d.phases.map((ph) => {
    const steps = ph.steps.map((st) => ro
      ? '<div class="tpl-step"><div>' + st.order + '. ' + esc(st.name) + (st.mandatory ? ' <span style="color:var(--red)">*</span>' : '') + '</div><div class="muted">≥ ' + st.minPhotos + ' ảnh</div><div class="muted">' + (st.requiresVideo ? 'Có video' : '') + '</div><div></div><div></div></div>'
      : '<div class="tpl-step"><input id="sn-' + st.id + '" value="' + esc(st.name) + '" />'
        + '<input id="sp-' + st.id + '" type="number" min="0" max="20" value="' + st.minPhotos + '" title="Số ảnh tối thiểu" />'
        + '<label class="ck"><input type="checkbox" id="sv-' + st.id + '"' + (st.requiresVideo ? ' checked' : '') + ' />Video</label>'
        + '<label class="ck"><input type="checkbox" id="sm-' + st.id + '"' + (st.mandatory ? ' checked' : '') + ' />Bắt buộc</label>'
        + '<div class="actions"><button class="btn sm ghost" onclick="saveStep(\'' + st.id + '\',this)">Lưu</button><button class="btn sm danger" onclick="delStep(\'' + st.id + '\',this)">Xoá</button></div></div>').join('');
    const addStep = ro ? '' : '<div class="tpl-step"><input id="ns-' + ph.id + '" placeholder="Tên bước mới" /><input id="np-' + ph.id + '" type="number" min="0" max="20" value="2" title="Số ảnh tối thiểu" />'
      + '<label class="ck"><input type="checkbox" id="nv-' + ph.id + '" />Video</label><label class="ck"><input type="checkbox" id="nm-' + ph.id + '" checked />Bắt buộc</label>'
      + '<div class="actions"><button class="btn sm" onclick="addStep(\'' + ph.id + '\',this)">' + icon('plus', 14) + 'Thêm bước</button></div></div>';
    const phaseEdit = ro ? '' : '<div class="row" style="margin-bottom:8px"><div><label style="margin-top:0">Tên hạng mục</label><input id="pn-' + ph.id + '" value="' + esc(ph.name) + '" /></div>'
      + '<div style="max-width:140px"><label style="margin-top:0">Số ngày dự kiến</label><input id="pd-' + ph.id + '" type="number" min="1" value="' + ph.defaultDurationDays + '" /></div></div>'
      + '<div class="actions" style="margin-bottom:6px"><button class="btn sm ghost" onclick="savePhase(\'' + ph.id + '\',this)">Lưu hạng mục</button><button class="btn sm danger" onclick="delPhase(\'' + ph.id + '\',this)">Xoá hạng mục</button></div>';
    const open = state.tplOpen === ph.id ? ' open' : '';
    return '<details class="tpl-phase"' + open + ' ontoggle="if(this.open)state.tplOpen=\'' + ph.id + '\'"><summary><span class="tpl-code">' + esc(ph.code) + '</span><b style="flex:1">' + esc(ph.name) + '</b><span class="muted">' + ph.steps.length + ' bước · ' + ph.defaultDurationDays + ' ngày</span></summary><div class="tpl-body">' + phaseEdit + steps + addStep + '</div></details>';
  }).join('');
  const addPhase = ro ? '' : '<div class="card-b" style="border-top:1px solid var(--line)"><div class="row"><div><label style="margin-top:0">Thêm hạng mục chính</label><input id="newPhase" placeholder="VD: Ốp gạch trang trí bếp" /></div><div style="max-width:140px"><label style="margin-top:0">Số ngày</label><input id="newPhaseDays" type="number" min="1" value="3" /></div></div><div class="form-actions"><button class="btn" onclick="addPhase(this)">' + icon('plus', 16) + 'Thêm hạng mục</button></div></div>';
  $('tplBox').innerHTML = '<div class="card">' + head + '<div class="card-b muted" style="padding-top:0">Sửa ở đây chỉ áp dụng cho dự án tạo mới — dự án đang chạy giữ nguyên.</div>' + phases + addPhase + '</div>';
}
function pickTpl(t) { state.tplType = t; state.tplOpen = null; setHash('templates', { type: t }); renderTemplates(); }
async function tplCall(btn, fn, ok, label) {
  await busy(btn, async () => { try { await fn(); if (ok) toast(ok, 'ok'); state.loaded.templates = false; await renderTemplates(); } catch (e) { toast(e.message, 'err'); } }, label || 'Đang lưu…');
}
const tplBase = () => '/admin/templates/' + state.tplType;
function forkTpl(btn) { tplCall(btn, () => api(tplBase() + '/fork', { method: 'POST' }), 'Đã tạo bộ bước riêng — giờ có thể chỉnh sửa', 'Đang sao chép…'); }
function resetTpl(btn) { if (!confirm('Bỏ bộ bước riêng? Hình thức này sẽ quay về dùng quy trình chuẩn, các chỉnh sửa sẽ mất.')) return; tplCall(btn, () => api(tplBase(), { method: 'DELETE' }), 'Đã quay về quy trình chuẩn', 'Đang xoá…'); }
function addPhase(btn) {
  const name = $('newPhase').value.trim(); if (!name) return toast('Nhập tên hạng mục', 'err');
  tplCall(btn, async () => { const ph = await api(tplBase() + '/phases', { method: 'POST', body: { name, defaultDurationDays: Number($('newPhaseDays').value) || 3 } }); state.tplOpen = ph.id; }, 'Đã thêm hạng mục');
}
function savePhase(id, btn) { state.tplOpen = id; tplCall(btn, () => api('/admin/templates/phases/' + id, { method: 'PATCH', body: { name: $('pn-' + id).value, defaultDurationDays: Number($('pd-' + id).value) || 1 } }), 'Đã lưu hạng mục'); }
function delPhase(id, btn) { if (!confirm('Xoá hạng mục này cùng mọi bước bên trong?')) return; tplCall(btn, () => api('/admin/templates/phases/' + id, { method: 'DELETE' }), 'Đã xoá hạng mục', 'Đang xoá…'); }
function addStep(phaseId, btn) {
  const name = $('ns-' + phaseId).value.trim(); if (!name) return toast('Nhập tên bước', 'err');
  state.tplOpen = phaseId;
  tplCall(btn, () => api('/admin/templates/phases/' + phaseId + '/steps', { method: 'POST', body: { name, minPhotos: Number($('np-' + phaseId).value) || 0, requiresVideo: $('nv-' + phaseId).checked, mandatory: $('nm-' + phaseId).checked } }), 'Đã thêm bước');
}
function stepPhase(id) { const ph = (state.tpl.phases || []).find((p) => p.steps.some((s) => s.id === id)); return ph && ph.id; }
function saveStep(id, btn) { state.tplOpen = stepPhase(id); tplCall(btn, () => api('/admin/templates/steps/' + id, { method: 'PATCH', body: { name: $('sn-' + id).value, minPhotos: Number($('sp-' + id).value) || 0, requiresVideo: $('sv-' + id).checked, mandatory: $('sm-' + id).checked } }), 'Đã lưu bước'); }
function delStep(id, btn) { if (!confirm('Xoá bước này?')) return; state.tplOpen = stepPhase(id); tplCall(btn, () => api('/admin/templates/steps/' + id, { method: 'DELETE' }), 'Đã xoá bước', 'Đang xoá…'); }

// ---------- Bài viết ----------
async function renderTips() {
  const data = await load('tips', '/admin/tips', 'renderTips()');
  if (!data) return;
  state.tips = data;
  const t = state.editTip || {};
  const cats = ['', 'Phần thô', 'Hoàn thiện', 'Chống thấm', 'Mẹo hay'].map((c) => '<option value="' + c + '"' + (c === (t.category || '') ? ' selected' : '') + '>' + (c || '— Không —') + '</option>').join('');
  const table = '<table><thead><tr><th></th><th>Tiêu đề</th><th>Nhóm</th><th>Ngày</th><th></th></tr></thead><tbody>'
    + (state.tips.length ? state.tips.map((x, i) => '<tr' + (t.id === x.id ? ' style="background:var(--brand-50)"' : '') + '><td><span class="emoji">' + esc(x.emoji || '📘') + '</span></td><td class="cell-title">' + esc(x.title) + '</td><td>' + (x.category ? '<span class="badge">' + esc(x.category) + '</span>' : '<span class="muted">—</span>') + '</td><td>' + day(x.createdAt) + '</td>'
      + '<td><div class="actions"><button class="btn sm ghost" onclick="state.editTip=state.tips[' + i + '];renderTips();scrollTo(0,0)">Sửa</button><button class="btn sm danger" onclick="delTip(\'' + x.id + '\',this)">Xoá</button></div></td></tr>').join('')
      : emptyRow(5, 'book', 'Chưa có bài viết', 'Bài viết thêm ở đây sẽ hiện trong tab Thông tin của app.'))
    + '</tbody></table>';
  const form = '<label style="margin-top:0">Tiêu đề</label><input id="tt" value="' + esc(t.title) + '" placeholder="VD: 5 sai lầm khi chống thấm WC" />'
    + '<div class="row" style="margin-top:12px"><div><label>Nhóm</label><select id="tc">' + cats + '</select></div><div style="max-width:110px"><label>Emoji</label><input id="te" value="' + esc(t.emoji) + '" placeholder="💧" /></div></div>'
    + '<div class="row" style="margin-top:12px"><div><label>Phút đọc</label><input id="tm" type="number" min="1" value="' + esc(t.readMinutes) + '" /></div><div><label>Mã hạng mục</label><input id="tp" value="' + esc(t.phaseCode) + '" placeholder="B-16 (tuỳ chọn)" /></div></div>'
    + '<label>Nội dung</label><textarea id="tb">' + esc(t.body) + '</textarea>'
    + '<label>Link xem thêm (tuỳ chọn)</label><input id="tl" value="' + esc(t.linkUrl) + '" placeholder="https://..." />'
    + '<div class="form-actions"><button class="btn" onclick="saveTip(this)">' + (t.id ? 'Lưu thay đổi' : 'Đăng bài viết') + '</button>' + (t.id ? '<button class="btn ghost" onclick="state.editTip=null;renderTips()">Huỷ sửa</button>' : '') + '</div>';
  $('view').innerHTML = twoCol('Tất cả bài viết', state.tips.length, 'state.editTip=null;renderTips();$(\'tt\').focus()', table, t.id ? 'Sửa bài viết' : 'Thêm bài viết', form);
}
async function saveTip(btn) {
  const body = { title: $('tt').value, body: $('tb').value, category: $('tc').value || undefined, emoji: $('te').value || undefined,
    readMinutes: $('tm').value ? Number($('tm').value) : undefined, phaseCode: $('tp').value || undefined, linkUrl: $('tl').value || undefined };
  await busy(btn, async () => {
    try {
      const id = state.editTip && state.editTip.id;
      await api('/admin/tips' + (id ? '/' + id : ''), { method: id ? 'PATCH' : 'POST', body });
      state.editTip = null; toast('Đã lưu bài viết', 'ok'); await renderTips();
    } catch (e) { toast(e.message, 'err'); }
  }, 'Đang lưu…');
}
async function delTip(id, btn) { if (!confirm('Xoá bài viết này?')) return; await busy(btn, async () => { try { await api('/admin/tips/' + id, { method: 'DELETE' }); toast('Đã xoá bài viết', 'ok'); await renderTips(); } catch (e) { toast(e.message, 'err'); } }, 'Đang xoá…'); }

// ---------- Sản phẩm ----------
async function renderProducts() {
  const data = await load('products', '/admin/products', 'renderProducts()');
  if (!data) return;
  state.products = data;
  const p = state.editProduct || {};
  const offer = (p.offers || []).find((o) => o.supplier && o.supplier.name === 'Shopee') || (p.offers || [])[0] || {};
  const cats = ['Dụng cụ', 'Vật liệu', 'An toàn', 'Nội thất'].map((c) => '<option' + (c === p.category ? ' selected' : '') + '>' + c + '</option>').join('');
  const table = '<table><thead><tr><th></th><th>Sản phẩm</th><th>Nhóm</th><th>Giá</th><th>Link</th><th></th></tr></thead><tbody>'
    + (state.products.length ? state.products.map((x, i) => { const o = (x.offers || [])[0] || {};
      return '<tr' + (p.id === x.id ? ' style="background:var(--brand-50)"' : '') + '><td><span class="emoji">' + esc(x.emoji || '📦') + '</span></td><td class="cell-title">' + esc(x.name) + '</td><td><span class="badge">' + esc(x.category) + '</span></td>'
        + '<td class="num">' + (o.price != null ? vnd(o.price) : '—') + (x.originalPrice ? '<div class="muted"><s>' + vnd(x.originalPrice) + '</s></div>' : '') + '</td>'
        + '<td>' + (o.affiliateUrl ? '<span class="badge RUN">Có link</span>' : '<span class="badge WAIT">Chưa có</span>') + '</td>'
        + '<td><div class="actions"><button class="btn sm ghost" onclick="state.editProduct=state.products[' + i + '];renderProducts();scrollTo(0,0)">Sửa</button><button class="btn sm danger" onclick="delProduct(\'' + x.id + '\',this)">Xoá</button></div></td></tr>'; }).join('')
      : emptyRow(6, 'bag', 'Chưa có sản phẩm', 'Sản phẩm thêm ở đây hiện trong Shop vật dụng của app.'))
    + '</tbody></table>';
  const form = '<label style="margin-top:0">Tên sản phẩm</label><input id="pn" value="' + esc(p.name) + '" placeholder="VD: Máy khoan Bosch GSB 550" />'
    + '<div class="row" style="margin-top:12px"><div><label>Nhóm</label><select id="pc">' + cats + '</select></div><div style="max-width:110px"><label>Emoji</label><input id="pe" value="' + esc(p.emoji) + '" placeholder="🔧" /></div></div>'
    + '<label>Mô tả</label><textarea id="pd">' + esc(p.description) + '</textarea>'
    + '<div class="row" style="margin-top:12px"><div><label>Giá bán (đ)</label><input id="pp" type="number" min="0" value="' + esc(offer.price) + '" /></div><div><label>Giá gốc để gạch</label><input id="po" type="number" min="0" value="' + esc(p.originalPrice) + '" placeholder="Tuỳ chọn" /></div></div>'
    + '<label>Link Shopee (affiliate)</label><input id="pu" value="' + esc(offer.affiliateUrl) + '" placeholder="https://shopee.vn/..." />'
    + '<p class="muted" style="margin:10px 0 0">Sản phẩm có link Shopee cũng được dùng cho banner "Tài trợ" trong tab Báo cáo.</p>'
    + '<div class="form-actions"><button class="btn" onclick="saveProduct(this)">' + (p.id ? 'Lưu thay đổi' : 'Thêm sản phẩm') + '</button>' + (p.id ? '<button class="btn ghost" onclick="state.editProduct=null;renderProducts()">Huỷ sửa</button>' : '') + '</div>';
  $('view').innerHTML = twoCol('Tất cả sản phẩm', state.products.length, 'state.editProduct=null;renderProducts();$(\'pn\').focus()', table, p.id ? 'Sửa sản phẩm' : 'Thêm sản phẩm', form);
}
async function saveProduct(btn) {
  const body = { name: $('pn').value, category: $('pc').value, description: $('pd').value || undefined, emoji: $('pe').value || undefined,
    price: Number($('pp').value || 0), originalPrice: $('po').value ? Number($('po').value) : undefined, affiliateUrl: $('pu').value || undefined };
  await busy(btn, async () => {
    try {
      const id = state.editProduct && state.editProduct.id;
      await api('/admin/products' + (id ? '/' + id : ''), { method: id ? 'PATCH' : 'POST', body });
      state.editProduct = null; toast('Đã lưu sản phẩm', 'ok'); await renderProducts();
    } catch (e) { toast(e.message, 'err'); }
  }, 'Đang lưu…');
}
async function delProduct(id, btn) { if (!confirm('Xoá sản phẩm này?')) return; await busy(btn, async () => { try { await api('/admin/products/' + id, { method: 'DELETE' }); toast('Đã xoá sản phẩm', 'ok'); await renderProducts(); } catch (e) { toast(e.message, 'err'); } }, 'Đang xoá…'); }

// ---------- Quảng cáo ----------
const dIn = (iso) => (iso ? new Date(iso).toISOString().slice(0, 10) : '');
async function renderAds() {
  const data = await load('ads', '/admin/ads', 'renderAds()');
  if (!data) return;
  state.ads = data;
  const a = state.editAd || {};
  const now = Date.now();
  const status = (x) => !x.active ? '<span class="badge OFF">Tắt</span>' : now < +new Date(x.startsAt) ? '<span class="badge WAIT">Chờ chạy</span>' : now >= +new Date(x.endsAt) ? '<span class="badge EXPIRED">Hết hạn</span>' : '<span class="badge RUN">Đang chạy</span>';
  const pl = ['POPUP', 'BANNER'].map((v) => '<option value="' + v + '"' + (v === a.placement ? ' selected' : '') + '>' + (v === 'POPUP' ? 'Popup (1 lần/ngày)' : 'Banner') + '</option>').join('');
  const table = '<table><thead><tr><th>Ảnh</th><th>Tiêu đề</th><th>Vị trí</th><th>Thời gian</th><th>Trạng thái</th><th></th></tr></thead><tbody>'
    + (state.ads.length ? state.ads.map((x, i) => '<tr' + (a.id === x.id ? ' style="background:var(--brand-50)"' : '') + '><td><img class="thumb" src="' + esc(x.imageUrl) + '" alt="" /></td><td class="cell-title">' + esc(x.title) + '</td><td>' + (x.placement === 'POPUP' ? 'Popup' : 'Banner') + '</td>'
      + '<td style="white-space:nowrap">' + day(x.startsAt) + ' → ' + day(new Date(+new Date(x.endsAt) - 1).toISOString()) + '</td><td>' + status(x) + '</td>'
      + '<td><div class="actions"><button class="btn sm ghost" onclick="state.editAd=state.ads[' + i + '];renderAds();scrollTo(0,0)">Sửa</button><button class="btn sm danger" onclick="delAd(\'' + x.id + '\',this)">Xoá</button></div></td></tr>').join('')
      : emptyRow(6, 'mega', 'Chưa có quảng cáo', 'Popup hiện tối đa 1 lần/ngày; banner hiện xen trong danh sách.'))
    + '</tbody></table>';
  const form = '<label style="margin-top:0">Tiêu đề (nhà quảng cáo)</label><input id="at" value="' + esc(a.title) + '" />'
    + '<label>Vị trí</label><select id="ap">' + pl + '</select>'
    + '<label>Ảnh (popup ~ 4:5, banner ~ 3:1)</label><input id="af" type="file" accept="image/jpeg,image/png,image/webp,image/gif" />'
    + '<input id="ai" style="margin-top:8px" value="' + esc(a.imageUrl) + '" placeholder="hoặc dán URL ảnh https://..." />'
    + (a.imageUrl ? '<img class="preview" src="' + esc(a.imageUrl) + '" alt="" />' : '')
    + '<label>Link khi bấm (tuỳ chọn)</label><input id="al" value="' + esc(a.linkUrl) + '" placeholder="https://..." />'
    + '<div class="row" style="margin-top:12px"><div><label>Từ ngày</label><input id="as" type="date" value="' + dIn(a.startsAt) + '" /></div><div><label>Đến hết ngày</label><input id="ae" type="date" value="' + (a.endsAt ? dIn(new Date(+new Date(a.endsAt) - 1).toISOString()) : '') + '" /></div></div>'
    + '<label>Trạng thái</label><select id="aa"><option value="1">Bật</option><option value="0"' + (a.active === false ? ' selected' : '') + '>Tắt</option></select>'
    + '<div class="form-actions"><button class="btn" onclick="saveAd(this)">' + (a.id ? 'Lưu thay đổi' : 'Tạo quảng cáo') + '</button>' + (a.id ? '<button class="btn ghost" onclick="state.editAd=null;renderAds()">Huỷ sửa</button>' : '') + '</div>';
  $('view').innerHTML = twoCol('Tất cả quảng cáo', state.ads.length, 'state.editAd=null;renderAds();$(\'at\').focus()', table, a.id ? 'Sửa quảng cáo' : 'Thêm quảng cáo', form);
}
async function saveAd(btn) {
  await busy(btn, async () => { try {
    let imageUrl = $('ai').value.trim();
    const file = $('af').files[0];
    if (file) {
      const up = await api('/admin/ads/upload-url', { method: 'POST', body: { contentType: file.type } });
      const r = await fetch(up.uploadUrl, { method: 'PUT', headers: { 'Content-Type': file.type }, body: file });
      if (!r.ok) throw new Error('Upload ảnh lỗi ' + r.status);
      imageUrl = up.publicUrl;
    }
    if (!$('as').value || !$('ae').value) throw new Error('Chọn ngày bắt đầu và kết thúc');
    // Ngày theo giờ VN; "đến hết ngày" = 0h ngày hôm sau.
    const startsAt = new Date($('as').value + 'T00:00:00+07:00').toISOString();
    const endsAt = new Date(+new Date($('ae').value + 'T00:00:00+07:00') + 86400000).toISOString();
    const body = { title: $('at').value, imageUrl, linkUrl: $('al').value.trim() || undefined, placement: $('ap').value, startsAt, endsAt, active: $('aa').value === '1' };
    const id = state.editAd && state.editAd.id;
    await api('/admin/ads' + (id ? '/' + id : ''), { method: id ? 'PATCH' : 'POST', body });
    state.editAd = null; toast('Đã lưu quảng cáo', 'ok'); await renderAds();
  } catch (e) { toast(e.message, 'err'); } }, 'Đang lưu…');
}
async function delAd(id, btn) { if (!confirm('Xoá quảng cáo này?')) return; await busy(btn, async () => { try { await api('/admin/ads/' + id, { method: 'DELETE' }); toast('Đã xoá quảng cáo', 'ok'); await renderAds(); } catch (e) { toast(e.message, 'err'); } }, 'Đang xoá…'); }

document.addEventListener('keydown', (e) => { if (e.key === 'Escape') document.body.classList.remove('nav-open'); });
// Gắn data-label (tên cột) cho từng ô — dùng khi bảng hiển thị dạng thẻ trên màn hẹp.
function labelTables() {
  document.querySelectorAll('#view table').forEach((t) => {
    const heads = [...t.querySelectorAll('thead th')].map((th) => th.textContent.trim());
    t.querySelectorAll('tbody tr').forEach((tr) => [...tr.children].forEach((td, i) => { if (!td.hasAttribute('data-label')) td.setAttribute('data-label', heads[i] || ''); }));
  });
}
new MutationObserver(labelTables).observe($('view'), { childList: true, subtree: true });
token ? start() : logout();
</script>
</body>
</html>`;
