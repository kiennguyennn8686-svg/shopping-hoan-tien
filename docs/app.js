import { call, derive, live, platformFor, random } from "./api.js?v=5";
import { attendanceContent, animateWheel } from "./attendance.js?v=4";
import { config } from "./config.js?v=4";

const root = document.querySelector("#app");
const panel = document.querySelector("#panel");
const notice = document.querySelector("#notice");
const sessionKey = live ? "sht-session" : "sht-demo-session";
const savedSession = readSavedSession();
const state = { token: savedSession.token, rememberedName: savedSession.name, auth: "login", legacyLogin: false, tab: "home", filter: "all", dash: null, result: null, url: "", read: new Set(), cashoutId: "", attendance: newAttendanceState() };
let toastTimer;
let authBusy = false;
let recoverGoogleButton;

const iconPaths = {
  bag: '<path d="M5 8h14l1 13H4L5 8Z"/><path d="M9 9V6a3 3 0 0 1 6 0v3"/>',
  home: '<path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  orders: '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M8 9h8m-8 4h8m-8 4h4"/>',
  user: '<circle cx="12" cy="8" r="3.5"/><path d="M4.5 21v-2a4 4 0 0 1 4-4h7a4 4 0 0 1 4 4v2"/>',
  bell: '<path d="M18 8a6 6 0 0 0-12 0c0 6-3 7-3 9h18c0-2-3-3-3-9m-8 12a2 2 0 0 0 4 0"/>',
  link: '<path d="m10 13 4-4m-6 7-1 1a3 3 0 1 1-4-4l4-4a3 3 0 0 1 4 0m2-1 1-1a3 3 0 1 1 4 4l-4 4a3 3 0 0 1-4 0"/>',
  cart: '<path d="M2 4h3l3 11h10l3-8H6"/><circle cx="9" cy="20" r="1"/><circle cx="17" cy="20" r="1"/>',
  check: '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  wallet: '<path d="M4 7V6a2 2 0 0 1 2-2h11v3m-11 0h13a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H6a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2Zm14 5h-5a1 1 0 0 0 0 3h5"/>',
  bank: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18m-14 5h4"/>',
  coin: '<circle cx="12" cy="12" r="9"/><path d="M16 10a4 4 0 1 0 0 4m0-7v3h-3"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  calendar: '<rect x="4" y="6" width="16" height="15" rx="2"/><path d="M8 3v6m8-6v6M4 11h16m-12 5 2 2 5-4"/>',
  chevron: '<path d="m9 6 6 6-6 6"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M10 3h4l1 3 3 1 3 3v4l-3 1-1 3-3 3h-4l-1-3-3-1-3-3v-4l3-1 1-3z"/>',
  headphones: '<path d="M3 14v-2a9 9 0 0 1 18 0v2m-18 0a2 2 0 0 1 2-2h2v7H5a2 2 0 0 1-2-2zm18 0a2 2 0 0 0-2-2h-2v7h2a2 2 0 0 0 2-2z"/>',
  shield: '<path d="m12 3 8 3v6c0 4-4 7-8 9-4-2-8-5-8-9V6l8-3Z"/><path d="m9 12 2 2 4-4"/>',
  logout: '<path d="M11 4H5v16h6m-1-8h11m-4-4 4 4-4 4"/>',
  gift: '<rect x="4" y="8" width="16" height="12" rx="2"/><path d="M3 12h18m-9 8V8m0 0C7 8 6 5 8 4s4 1 4 4Zm0 0c5 0 6-3 4-4s-4 1-4 4Z"/>',
  note: '<path d="M6 3h8l4 4v14H6zM9 11h6m-6 4h6"/>'
};

const html = value => String(value ?? "").replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
const icon = (name, size = 20) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${iconPaths[name] || iconPaths.bag}</svg>`;
const money = amount => new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND" }).format(Number(amount || 0));
const date = value => {
  const instant = new Date(value);
  return Number.isNaN(instant.valueOf()) ? "—" : new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeZone: "Asia/Ho_Chi_Minh" }).format(instant);
};
const statuses = { ordered: "Đã đặt", pending: "Chờ xác nhận", approved: "Đã xác nhận", paid: "Đã hoàn tiền", rejected: "Không hợp lệ" };
const withdrawalStatuses = { pending: "Chờ xử lý", paid: "Đã chuyển khoản", rejected: "Đã từ chối" };
const platform = name => `<span class="platform ${name === "shopee" ? "shop-color" : ""}">${icon("bag", 14)}${name === "shopee" ? "Shopee" : "TikTok Shop"}</span>`;
const brand = () => `<div class="brand"><span class="mark">${icon("bag", 23)}</span><span>Shopping Hoàn Tiền</span></div>`;
const demoBadge = () => live ? "" : '<p class="demo">Bản dùng thử · Dữ liệu mẫu, không có giao dịch thật.</p>';
const field = (label, name, attrs = "", value = "") => `<label class="field"><span>${label}</span><input name="${name}" ${attrs} value="${html(value)}"></label>`;
const usernameAttrs = 'autocomplete="username" autocapitalize="none" spellcheck="false" minlength="3" maxlength="30"';
const chooseUsername = required => field("Tên người dùng", "username", usernameAttrs + ` aria-describedby="username-hint" ${required ? "required" : ""}`) +
  '<p class="hint" id="username-hint">3–30 ký tự, bắt đầu bằng chữ cái. Dùng chữ không dấu, số, dấu chấm, gạch dưới hoặc gạch ngang.</p>';
const message = '<p class="error" data-error role="alert" hidden></p>';
const action = (label, attrs, type = "secondary") => `<button class="btn ${type}" ${attrs}>${label}</button>`;
const spinner = '<span class="spinner" aria-hidden="true"></span>';
const authWaitLabels = { login: "Đang đăng nhập…", register: "Đang tạo tài khoản…", forgot: "Đang gửi…", reset: "Đang lưu…" };

function newAttendanceState() {
  return { data: null, error: "", busy: false, loading: false, result: null, requestId: "", angle: 0 };
}

function loginScreen() {
  const mode = state.auth;
  const title = { login: "Mua sắm thông minh, nhận hoàn tiền", register: "Tạo tài khoản", forgot: "Quên mật khẩu", reset: "Đặt lại mật khẩu", verify: "Xác minh email" }[mode];
  const password = `<div class="field"><label for="password">Mật khẩu</label><div class="password-row"><input id="password" name="password" type="password" autocomplete="${mode === "login" ? "current-password" : "new-password"}" maxlength="128" ${mode === "login" ? "" : 'minlength="10"'} required><button type="button" class="text-button" data-action="show-password" aria-controls="password" aria-pressed="false">Hiện</button></div></div>`;
  const loginField = state.legacyLogin
    ? field("Email hoặc số điện thoại", "identifier", 'autocomplete="username" autocapitalize="none" maxlength="160" required')
    : field("Tên người dùng", "username", usernameAttrs + " required");
  const alternateLogin = state.legacyLogin ? "Đăng nhập bằng tên người dùng" : "Đăng nhập tài khoản cũ bằng email hoặc số điện thoại";
  const forms = {
    login: loginField + password +
      '<div class="inline-actions"><button type="button" class="text-button" data-action="auth-forgot">Quên mật khẩu?</button></div>' + action("Đăng nhập", 'type="submit"', "primary") + action("Đăng ký tài khoản", 'type="button" data-action="auth-register"'),
    register: field("Họ và tên", "name", 'autocomplete="name" maxlength="65" required') + chooseUsername(true) + password +
      field("Email khôi phục (không bắt buộc)", "email", 'type="email" autocomplete="email" maxlength="160" aria-describedby="recovery-hint"') +
      '<p class="hint" id="recovery-hint">Nếu thêm email, hãy xác minh qua thư để dùng khi quên mật khẩu.</p>' +
      field("Số điện thoại (không bắt buộc)", "phone", 'type="tel" autocomplete="tel" maxlength="16"') + action("Đăng ký", 'type="submit"', "primary"),
    forgot: '<p class="hint">Dùng email đã xác minh trên tài khoản để đặt lại mật khẩu.</p>' + field("Email khôi phục", "email", 'type="email" autocomplete="email" maxlength="160" required') + action("Gửi hướng dẫn đặt lại", 'type="submit"', "primary"),
    reset: password + action("Lưu mật khẩu mới", 'type="submit"', "primary"),
    verify: '<p class="hint">Đang xác minh email của bạn…</p>'
  };
  return `<main class="shell"><div class="auth">${brand()}
    ${mode === "login" ? '<div class="auth-art"><img src="assets/shopping-hero.webp" width="560" height="420" alt=""></div>' : "<br>"}
    <h1>${title}</h1>
    ${mode === "login" ? '<p class="intro">Tạo link mua hàng Shopee hoặc TikTok Shop và theo dõi tiền hoàn ở một nơi.</p>' : ""}
    ${demoBadge()}
    <form class="stack" data-form="${mode}">${message}${forms[mode]}</form>
    ${mode === "login" ? `<button type="button" class="text-button wide" data-action="legacy-login">${alternateLogin}</button>
      <p class="social-title">Hoặc đăng nhập nhanh</p>
      <button type="button" class="btn wide google-signin" data-action="oauth">
        <img src="assets/google-g.png" width="18" height="18" alt="">Đăng nhập bằng Google
      </button>
      ${!live ? '<button class="text-button wide" style="text-align:center" data-action="demo">Dùng thử với dữ liệu mẫu</button>' : ""}
    ` : '<button class="text-button wide" style="text-align:center" data-action="auth-login">Về trang đăng nhập</button>'}
    <nav class="auth-links" aria-label="Thông tin dịch vụ"><a href="privacy.html">Chính sách bảo mật</a><a href="terms.html">Điều khoản sử dụng</a></nav>
  </div></main>`;
}

function resultCard() {
  const result = state.result;
  if (!result) return "";
  return `<section class="card result" aria-live="polite"><h2>${icon("check")} ${result.example ? "Link sản phẩm mẫu" : "Link hoàn tiền đã tạo"}</h2>
    <div class="link-value"><span title="${html(result.url)}">${html(result.url)}</span><button aria-label="Sao chép link" data-action="copy-link">${icon("copy", 17)}</button></div>
    <div class="row-between"><small>Ước tính hoàn tiền</small><strong class="cash">${result.estimate == null ? "Chờ sàn ghi nhận" : money(result.estimate)}</strong></div>
    <div class="btn-row">${action(icon("copy", 17) + " Sao chép", 'data-action="copy-link"', "success")}
      <a class="btn primary" href="${html(result.url)}" target="_blank" rel="noopener noreferrer sponsored">${result.example ? "Mở sản phẩm" : "Mua để nhận hoàn tiền"}</a></div>
    ${result.example ? "<small>Link mẫu mở sản phẩm gốc và không tạo hoa hồng.</small>" : ""}
  </section>`;
}

function home() {
  const name = state.dash.user.name.trim();
  return `<h1 class="home-greeting">${name ? `Xin chào, ${html(name)}!` : "Xin chào!"}</h1>
    <section class="hero"><div class="hero-copy"><h2>Dán link mua sắm, nhận hoàn tiền</h2><p>Mua trên Shopee và TikTok Shop.</p></div>
    <img class="hero-art" src="assets/shopping-hero.webp" width="560" height="420" alt=""></section>
    <form class="card converter" data-form="link"><div class="input-line">${icon("link")}
      <input name="url" aria-label="Link Shopee hoặc TikTok Shop" inputmode="url" autocomplete="off" placeholder="Dán link Shopee hoặc TikTok" value="${html(state.url)}" maxlength="2048" required>
      <button type="button" data-action="clear-link" aria-label="Xóa link" ${state.url ? "" : "hidden"}>${icon("close", 18)}</button>
      <button type="button" data-action="paste">Dán</button>
    </div>${message}${action(icon("link") + " Tạo link hoàn tiền", 'type="submit"', "primary")}</form>
    ${resultCard()}
    <section class="card guide"><h2 class="section-title">Nhận hoàn tiền trong 3 bước</h2><ol>
      <li><span class="step-icon">${icon("link")}</span>Dán link sản phẩm</li>
      <li><span class="step-icon">${icon("check")}</span>Tạo link hoàn tiền</li>
      <li><span class="step-icon">${icon("cart")}</span>Mua hàng qua link</li>
    </ol></section>
    <section class="card shop-band row-between"><h2 class="section-title">Sàn mua sắm</h2><div class="shops">${platform("shopee")}${platform("tiktok")}</div></section>`;
}

function orderCard(order) {
  const status = statuses[order.status] || "Đang cập nhật";
  const statusClass = statuses[order.status] ? order.status : "";
  const label = ["approved", "paid"].includes(order.status) ? "Tiền hoàn" : "Hoàn dự kiến";
  return `<article class="card order"><div class="order-top">
    <span class="order-art">${icon(order.icon || "bag")}</span><div><h3>${html(order.title)}</h3>${platform(order.platform)}</div>
    <span class="pill ${statusClass}">${status}</span></div><div class="row-between">
    <div class="order-meta">Mã đơn: ${html(order.id)}<button aria-label="Sao chép mã đơn ${html(order.id)}" data-action="copy-order" data-id="${html(order.id)}">${icon("copy", 14)}</button><br>Ngày đặt: ${date(order.date)}</div>
    <div class="order-amount"><small>${label}</small><strong class="cash">${money(order.amount)}</strong></div>
    </div></article>`;
}

function orders() {
  const { orders: rows, pending } = state.dash;
  const shown = rows.filter(order => state.filter === "all" || order.status === state.filter);
  return `<section class="card summary"><span class="summary-icon">${icon("wallet", 23)}</span><div><small>Tổng hoàn tiền dự kiến</small><strong>${money(pending)}</strong></div></section>
    <div class="filters" aria-label="Lọc theo trạng thái đơn">${Object.entries({ all: "Tất cả", ...statuses }).map(([key, label]) => {
      const count = key === "all" ? rows.length : rows.filter(row => row.status === key).length;
      return `<button data-action="filter" data-filter="${key}" aria-pressed="${state.filter === key}">${label} (${count})</button>`;
    }).join("")}</div>
    <section class="order-list" aria-label="Danh sách đơn hàng">${shown.length ? shown.map(orderCard).join("") : '<div class="card empty"><strong>Chưa có đơn trong mục này</strong><p>Đơn đủ điều kiện sẽ xuất hiện sau khi sàn gửi dữ liệu.</p></div>'}</section>`;
}

const menuItems = [
  ["clock", "Lịch sử rút tiền", "history"], ["settings", "Cài đặt tài khoản", "profile"],
  ["headphones", "Hỗ trợ & liên hệ", "support"], ["note", "Điều khoản sử dụng", "terms"], ["shield", "Chính sách bảo mật", "privacy"]
];

function account() {
  const { user, available } = state.dash;
  const initials = user.name.trim().split(/\s+/).slice(-2).map(word => word[0]).join("").toUpperCase();
  const accountId = user.username || user.email;
  return `<button class="card profile" data-action="open" data-panel="profile"><span class="avatar">${html(initials)}</span><span><strong>${html(user.name)}</strong>${accountId ? `<br><small>${html(accountId)}</small>` : ""}</span>${icon("chevron", 18)}</button>
    <section class="balance"><small>Số dư có thể rút</small><strong>${money(available)}</strong><span class="coin">${icon("coin", 49)}</span></section>
    <div class="btn-row account-shortcuts">
      <button class="card" data-action="open" data-panel="wallet"><span class="menu-icon">${icon("wallet")}</span>Ví hoàn tiền</button>
      <button class="card" data-action="open" data-panel="withdraw"><span class="menu-icon withdraw">${icon("bank")}</span>Rút tiền</button>
    </div>
    <section class="card menu">${menuItems.map(([symbol, label, key]) => `<button data-action="open" data-panel="${key}">${icon(symbol)}<span>${label}</span>${icon("chevron", 16)}</button>`).join("")}</section>
    ${action(icon("logout") + " Đăng xuất", 'data-action="logout"', "danger")}`;
}

function render() {
  if (!state.dash) { root.innerHTML = loginScreen(); return; }
  const tabs = [["home", "Trang chủ", "home"], ["orders", "Đơn hàng", "orders"], ["attendance", "Điểm danh", "calendar"], ["account", "Tài khoản", "user"]];
  const headings = { orders: "Theo dõi đơn hàng", attendance: "Điểm danh", account: "Tài khoản" };
  const views = { home, orders, account, attendance: () => attendanceContent(state.attendance, { escape: html, formatDate: date, icon }) };
  const unread = state.dash.notifications.some(row => !state.read.has(row.id));
  root.innerHTML = `<div class="shell"><header class="topbar">${state.tab === "home" ? brand() : `<h1>${headings[state.tab]}</h1>`}
    <button class="icon-btn" aria-label="Thông báo" data-action="open" data-panel="notifications">${icon("bell")}${unread ? '<span class="dot"></span>' : ""}</button></header>
    <main class="main">${demoBadge()}${views[state.tab]()}</main>
    <nav class="tabs" aria-label="Điều hướng chính">${tabs.map(([key, label, symbol]) => `<button data-action="tab" data-tab="${key}" ${state.tab === key ? 'aria-current="page"' : ""}><span class="tab-icon">${icon(symbol)}</span>${label}</button>`).join("")}</nav></div>`;
}

const formShell = (name, fields, label) => `<form class="stack" data-form="${name}">${fields}${message}${action(label, 'type="submit"', "primary")}</form>`;

function openPanel(key) {
  const { user, available, pending, withdrawals, notifications } = state.dash;
  const usernameField = user.username ? field("Tên người dùng", "username", "readonly", user.username)
    : user.canSetUsername ? chooseUsername(false) : "";
  const bodies = {
    notifications: ["Thông báo", notifications.length ? notifications.map(row => `<article class="notify-item"><strong>${html(row.title)}</strong><p>${html(row.text)}</p><small class="muted">${date(row.date)}</small></article>`).join("") : "<p>Chưa có thông báo mới.</p>"],
    wallet: ["Ví hoàn tiền", `<div class="card summary"><span class="summary-icon">${icon("wallet")}</span><div><small>Có thể rút</small><strong>${money(available)}</strong></div></div><p class="notify-item">Đang chờ xác nhận: <strong>${money(pending)}</strong></p><p class="hint">Số dư khả dụng tăng sau khi hoa hồng được đối soát.</p>`],
    withdraw: ["Rút tiền", `<p class="hint">Có thể rút ${money(available)}. Tối thiểu ${money(10000)} mỗi yêu cầu.</p>${available >= 10000 ? formShell("withdraw",
      field("Số tiền (₫)", "amount", `type="number" inputmode="numeric" min="10000" max="${Number(available)}" step="1" required`) +
      (live ? field("Ngân hàng", "bank", 'maxlength="80" required') + field("Số tài khoản", "number", 'inputmode="numeric" pattern="[0-9]{6,24}" required') + field("Tên chủ tài khoản", "holder", 'maxlength="80" required') : '<p class="hint">Yêu cầu dùng thử sử dụng tài khoản ngân hàng mẫu.</p>'), "Gửi yêu cầu rút") : '<p class="notify-item">Số dư chưa đủ để rút.</p>'}`],
    history: ["Lịch sử rút tiền", `<div class="history">${withdrawals.length ? withdrawals.map(row => `<div class="history-row"><div class="row-between"><strong>${money(row.amount)}</strong><span class="pill ${row.status === "paid" ? "paid" : "pending"}">${html(withdrawalStatuses[row.status])}</span></div><small class="muted">${html(row.bank)} ····${html(row.last4)} · ${date(row.date)}</small></div>`).join("") : "<p>Chưa có yêu cầu rút tiền.</p>"}</div>`],
    profile: ["Cài đặt tài khoản", formShell("profile", field("Họ và tên", "name", 'autocomplete="name" maxlength="65" required', user.name) + usernameField +
      (user.email ? field("Email", "email", 'type="email" readonly', user.email) : "") +
      field("Số điện thoại", "phone", 'type="tel" maxlength="16" autocomplete="tel"', user.phone), "Lưu thay đổi")],
    support: ["Hỗ trợ & liên hệ", `${config.supportEmail ? `<p class="hint">Email hỗ trợ: ${html(config.supportEmail)}</p>` : ""}${formShell("support", '<label class="field"><span>Nội dung cần hỗ trợ</span><textarea name="text" required minlength="10" maxlength="1500" rows="4"></textarea></label>', "Gửi hỗ trợ")}`],
    terms: ["Điều khoản sử dụng", '<div class="legal"><p>Shopping Hoàn Tiền tạo link mua sắm. Bạn đặt hàng và thanh toán trực tiếp trên sàn.</p><p>Tiền hoàn dựa trên hoa hồng được sàn hoặc đối tác xác nhận. Đơn bị hủy, trả lại hoặc không đủ điều kiện có thể bị loại khỏi số dư.</p><p>Yêu cầu rút tiền được kiểm tra trước khi chuyển khoản.</p></div>'],
    privacy: ["Chính sách bảo mật", '<div class="legal"><p>Tên và tên người dùng dùng để quản lý tài khoản. Email khôi phục và số điện thoại là tùy chọn khi đăng ký bằng tên người dùng.</p><p>Mã theo dõi dùng để ghép đơn hàng với tài khoản. Thông tin ngân hàng được thu thập khi bạn gửi yêu cầu rút tiền.</p><p>Gửi yêu cầu hỗ trợ trong ứng dụng để cập nhật hoặc đề nghị xóa thông tin.</p></div>']
  };
  if (key === "withdraw") state.cashoutId = random();
  if (key === "notifications") notifications.forEach(row => state.read.add(row.id));
  const [title, content] = bodies[key];
  panel.innerHTML = `<header class="panel-head row-between"><h2 id="panel-title">${title}</h2><button class="icon-btn" aria-label="Đóng" data-action="close">${icon("close")}</button></header>${content}`;
  if (!panel.open) panel.showModal();
  if (key === "notifications") root.querySelector(".dot")?.remove();
}

function toast(text) {
  clearTimeout(toastTimer);
  notice.textContent = text;
  notice.hidden = false;
  toastTimer = setTimeout(() => { notice.hidden = true; }, 3800);
}

async function copy(value) {
  if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(value); return; }
  const temporary = document.createElement("textarea");
  temporary.value = value;
  (panel.open ? panel : root).append(temporary);
  temporary.select();
  const success = document.execCommand("copy");
  temporary.remove();
  if (!success) throw new Error("Trình duyệt chưa cho phép sao chép.");
}

function readSavedSession() {
  try {
    const record = JSON.parse(localStorage.getItem(sessionKey) || "null");
    if (typeof record?.token === "string" && record.token) return { token: record.token, name: String(record.name || "").slice(0, 65) };
  } catch {}
  try { return { token: sessionStorage.getItem(sessionKey) || "", name: "" }; }
  catch { return { token: "", name: "" }; }
}

function setSession(token, name = "") {
  state.token = token || "";
  state.rememberedName = name;
  try {
    if (token) localStorage.setItem(sessionKey, JSON.stringify({ token, name }));
    else localStorage.removeItem(sessionKey);
    sessionStorage.removeItem(sessionKey);
  } catch {
    try {
      if (token) sessionStorage.setItem(sessionKey, token);
      else sessionStorage.removeItem(sessionKey);
    } catch {}
  }
}

function endLocalSession() {
  setSession("");
  state.dash = null;
  state.attendance = newAttendanceState();
  state.auth = "login";
  panel.close();
  render();
}

async function enter(token, dashboard) {
  state.dash = dashboard || await call("dashboard", {}, token);
  setSession(token, state.dash.user.name);
  state.tab = "home";
  state.filter = "all";
  state.result = null;
  state.url = "";
  state.attendance = newAttendanceState();
  state.read.clear();
  render();
  window.scrollTo(0, 0);
}

function loadingButton(button, label) {
  if (!button) return () => {};
  const previous = button.innerHTML;
  button.disabled = true;
  if (label) {
    button.setAttribute("aria-busy", "true");
    button.innerHTML = `${spinner}<span>${label}</span>`;
  }
  return () => {
    button.innerHTML = previous;
    button.disabled = false;
    button.removeAttribute("aria-busy");
  };
}

function showRestore(error = "") {
  root.innerHTML = `<main class="shell"><div class="boot-view">${brand()}<h1>Chào mừng trở lại!</h1>
    ${state.rememberedName ? `<p class="boot-name">${html(state.rememberedName)}</p>` : ""}
    ${error ? `<p class="error" role="alert">${html(error)}</p><button class="btn primary" data-action="restore-session">Thử lại</button><button class="text-button" data-action="forget-session">Về trang đăng nhập</button>`
      : `<p class="wait-line" role="status">${spinner}Đang khôi phục đăng nhập…</p>`}</div></main>`;
}

async function restoreSession() {
  const token = state.token;
  showRestore();
  try {
    const dashboard = await call("dashboard", {}, token);
    if (state.token === token) await enter(token, dashboard);
  }
  catch (error) {
    if (state.token !== token) return;
    if (error.code === "session") { endLocalSession(); toast(error.message); }
    else showRestore(error.message);
  }
}

async function loadAttendance() {
  const view = state.attendance;
  if (view.loading || view.busy) return;
  view.loading = true;
  view.error = "";
  try { view.data = await call("attendance.view", {}, state.token); }
  catch (error) {
    if (state.attendance !== view) return;
    if (error.code === "session") { endLocalSession(); toast(error.message); return; }
    view.error = error.message;
    if (view.data) toast(error.message);
  } finally {
    view.loading = false;
    if (state.attendance === view && state.tab === "attendance") render();
  }
}

async function attendanceAction(button, spin) {
  const view = state.attendance;
  if (view.busy || view.loading || !view.data) return;
  view.busy = true;
  const finish = loadingButton(button, spin ? "Đang quay…" : "Đang điểm danh…");
  const other = root.querySelector(spin ? '[data-action="attendance-check"]' : '[data-action="attendance-spin"]');
  const otherWasDisabled = other?.disabled;
  if (other) other.disabled = true;
  let refresh = false;
  try {
    const requestId = spin ? (view.requestId ||= random()) : undefined;
    const next = await call(spin ? "attendance.spin" : "attendance.checkIn", { requestId }, state.token);
    if (state.attendance !== view) return;
    if (spin) {
      const matchingWheel = next.prizes.length === view.data.prizes.length && next.prizes.every((prize, i) =>
        prize.id === view.data.prizes[i].id && prize.weight === view.data.prizes[i].weight);
      view.angle = await animateWheel(matchingWheel ? root.querySelector(".prize-wheel") : null, next.prizes, next.result.id, view.angle);
      view.result = next.result;
      view.requestId = "";
    } else {
      if (next.award) toast(`Bạn đã nhận ${next.award.name}.`);
      else toast(next.recorded ? "Đã điểm danh và nhận một lượt quay." : "Bạn đã điểm danh hôm nay.");
    }
    view.data = next;
  } catch (error) {
    if (state.attendance !== view) return;
    if (error.code === "session") endLocalSession();
    if (error.code === "no_spin" || error.code === "no_prizes") refresh = true;
    toast(error.message);
  } finally {
    view.busy = false;
    finish();
    if (other) other.disabled = otherWasDisabled;
    if (state.attendance === view && state.tab === "attendance") {
      render();
      if (refresh) await loadAttendance();
    }
  }
}

window.addEventListener("storage", event => {
  if (event.key === sessionKey && !event.newValue && state.token) endLocalSession();
});
window.addEventListener("pageshow", event => {
  if (event.persisted && recoverGoogleButton) {
    recoverGoogleButton();
    recoverGoogleButton = undefined;
    authBusy = false;
  }
});
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && state.dash && state.tab === "attendance") void loadAttendance();
});

function showError(form, error) {
  const target = form.querySelector("[data-error]");
  if (!target) return toast(error.message);
  target.textContent = error.message;
  target.hidden = false;
}

const profileFields = data => ({ name: data.name.trim(), phone: String(data.phone || "").replace(/[\s-]/g, ""), username: data.username?.trim().toLowerCase() || undefined });

function linkChanged(input) {
  state.url = input.value;
  root.querySelector('[data-action="clear-link"]').hidden = !state.url;
  input.form.querySelector("[data-error]").hidden = true;
  if (state.result) {
    state.result = null;
    root.querySelector(".result")?.remove();
  }
}

document.addEventListener("input", event => {
  if (event.target.matches('[data-form="link"] input')) linkChanged(event.target);
});

document.addEventListener("submit", async event => {
  const form = event.target;
  if (!(form instanceof HTMLFormElement) || !form.dataset.form) return;
  event.preventDefault();
  const submit = event.submitter || form.querySelector('button[type="submit"]');
  if (submit?.disabled) return;
  const authLabel = authWaitLabels[form.dataset.form];
  if (authLabel && authBusy) return;
  if (authLabel) authBusy = true;
  const releaseButton = loadingButton(submit, authLabel);
  form.querySelector("[data-error]")?.setAttribute("hidden", "");
  const data = Object.fromEntries(new FormData(form));
  try {
    switch (form.dataset.form) {
      case "login": {
        const legacy = state.legacyLogin;
        const identity = legacy ? { identifier: data.identifier.trim() } : { username: data.username.trim() };
        const { salt } = await call("auth.challenge", identity);
        const proof = await derive(data.password, salt);
        const reply = await call("auth.login", { ...identity, proof });
        await enter(reply.token, reply.dashboard);
        state.legacyLogin = false;
        if (legacy && state.dash.user.canSetUsername) {
          openPanel("profile");
          toast("Chọn tên người dùng cho lần đăng nhập sau.");
        }
        break;
      }
      case "register": {
        const salt = random();
        const proof = await derive(data.password, salt);
        const reply = await call("auth.register", { ...profileFields(data), username: data.username.trim(), email: data.email.trim().toLowerCase(), salt, proof });
        if (reply.token) await enter(reply.token, reply.dashboard);
        else { state.auth = "login"; render(); toast("Hãy mở email để xác minh tài khoản."); }
        break;
      }
      case "forgot":
        await call("auth.forgot", { email: data.email.trim().toLowerCase() });
        state.auth = "login";
        render();
        toast(live ? "Nếu email đã đăng ký, bạn sẽ nhận được hướng dẫn." : "Bản dùng thử mô phỏng yêu cầu, không gửi email.");
        break;
      case "reset": {
        const salt = random();
        const proof = await derive(data.password, salt);
        await call("auth.reset", { ticket: state.ticket, salt, proof });
        state.auth = "login";
        state.ticket = "";
        render();
        toast("Đã đặt lại mật khẩu.");
        break;
      }
      case "link": {
        state.url = platformFor(data.url).url;
        const submitted = state.url;
        const token = state.token;
        const result = await call("affiliate.create", { url: submitted }, token);
        if (state.url !== submitted || state.token !== token) break;
        state.result = result;
        render();
        if (state.tab === "home") root.querySelector(".result")?.scrollIntoView({ block: "nearest" });
        break;
      }
      case "withdraw":
        state.dash = await call("withdraw.create", { amount: Number(data.amount), requestId: state.cashoutId, bank: data.bank || "Ngân hàng mẫu", number: data.number, holder: data.holder }, state.token);
        render();
        openPanel("history");
        toast("Đã gửi yêu cầu rút tiền.");
        break;
      case "profile":
        state.dash = await call("account.update", profileFields(data), state.token);
        setSession(state.token, state.dash.user.name);
        panel.close();
        render();
        toast("Đã lưu cài đặt.");
        break;
      case "support":
        await call("support.create", { text: data.text.trim() }, state.token);
        panel.close();
        toast(live ? "Đã gửi yêu cầu hỗ trợ." : "Đã lưu yêu cầu hỗ trợ mẫu.");
        break;
    }
  } catch (error) {
    if (error.code === "session") { endLocalSession(); toast(error.message); }
    else showError(form, error);
  } finally {
    releaseButton();
    if (authLabel) authBusy = false;
  }
});

document.addEventListener("click", async event => {
  const button = event.target.closest("[data-action]");
  if (!button) return;
  const mode = button.dataset.action;
  let finishGoogle;
  let redirecting = false;
  try {
    if (mode.startsWith("auth-") || mode === "legacy-login") {
      if (!authBusy) {
        state.legacyLogin = mode === "legacy-login" && !state.legacyLogin;
        state.auth = mode === "legacy-login" ? "login" : mode.slice(5);
        render();
        if (mode === "legacy-login") root.querySelector('form input')?.focus();
      }
      return;
    }
    switch (mode) {
      case "demo":
        await enter((await call("demo")).token);
        break;
      case "oauth": {
        if (authBusy) break;
        authBusy = true;
        finishGoogle = loadingButton(button, "Đang mở Google…");
        const verifier = random() + random();
        const reply = await call("auth.oauthStart", { provider: "google", verifier });
        if (reply.demo) await enter(reply.token);
        else {
          sessionStorage.setItem("sht-oauth", verifier);
          window.location.assign(reply.url);
          redirecting = true;
          recoverGoogleButton = finishGoogle;
        }
        break;
      }
      case "show-password": {
        const input = root.querySelector("#password");
        input.type = input.type === "password" ? "text" : "password";
        button.textContent = input.type === "text" ? "Ẩn" : "Hiện";
        button.setAttribute("aria-pressed", String(input.type === "text"));
        break;
      }
      case "tab":
        if (state.tab === button.dataset.tab) break;
        state.tab = button.dataset.tab;
        {
          const update = state.tab === "attendance" ? loadAttendance() : null;
          render();
          window.scrollTo(0, 0);
          root.querySelector('[aria-current="page"]')?.focus({ preventScroll: true });
          if (update) await update;
        }
        break;
      case "attendance-refresh": await loadAttendance(); break;
      case "attendance-check": await attendanceAction(button, false); break;
      case "attendance-spin": await attendanceAction(button, true); break;
      case "restore-session": await restoreSession(); break;
      case "forget-session": endLocalSession(); break;
      case "filter":
        state.filter = button.dataset.filter;
        render();
        root.querySelector('.filters [aria-pressed="true"]')?.focus({ preventScroll: true });
        root.querySelector('.filters [aria-pressed="true"]')?.scrollIntoView({ block: "nearest", inline: "nearest" });
        break;
      case "paste": {
        const input = root.querySelector('input[name="url"]');
        try {
          const value = (await navigator.clipboard.readText()).trim();
          if (!value) throw new Error("empty clipboard");
          input.value = value;
          linkChanged(input);
        }
        catch { toast("Chạm giữ ô link và chọn Dán."); }
        input.focus();
        break;
      }
      case "clear-link": {
        const input = root.querySelector('input[name="url"]');
        input.value = "";
        linkChanged(input);
        input.focus();
        break;
      }
      case "copy-link":
      case "copy-order":
        await copy(mode === "copy-link" ? state.result.url : button.dataset.id);
        toast("Đã sao chép.");
        break;
      case "open": openPanel(button.dataset.panel); break;
      case "close": panel.close(); break;
      case "logout": {
        const token = state.token;
        endLocalSession();
        try { await call("logout", {}, token); }
        catch (error) { if (error.code !== "session" && !state.token) toast("Đã đăng xuất trên thiết bị này. Máy chủ chưa xác nhận kết thúc phiên."); }
        break;
      }
    }
  } catch (error) {
    if (error.code === "session") endLocalSession();
    toast(error.message);
  } finally {
    if (finishGoogle && !redirecting) { finishGoogle(); authBusy = false; }
  }
});

panel.addEventListener("click", event => {
  if (event.target !== panel) return;
  const bounds = panel.getBoundingClientRect();
  if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) panel.close();
});

async function initialize() {
  const fragment = new URLSearchParams(location.hash.slice(1));
  const query = new URLSearchParams(location.search);
  if (live && (fragment.has("reset") || fragment.has("verify") || query.has("state") || query.has("error"))) {
    history.replaceState(null, "", location.pathname);
  }
  try {
    if (live && fragment.has("reset")) {
      state.auth = "reset";
      state.ticket = fragment.get("reset");
    } else if (live && fragment.has("verify")) {
      await call("auth.verify", { ticket: fragment.get("verify") });
      toast("Email đã xác minh. Bạn có thể đăng nhập.");
    } else if (live && query.has("code")) {
      const verifier = sessionStorage.getItem("sht-oauth") || "";
      sessionStorage.removeItem("sht-oauth");
      const reply = await call("auth.oauthFinish", { code: query.get("code"), state: query.get("state"), verifier });
      await enter(reply.token, reply.dashboard);
      return;
    } else if (live && query.has("error")) {
      sessionStorage.removeItem("sht-oauth");
      toast("Phiên đăng nhập đã hủy.");
    } else if (state.token) {
      await restoreSession();
      return;
    }
  } catch (error) {
    if (error.code === "session") setSession("");
    toast(error.message);
  }
  render();
}

initialize();
