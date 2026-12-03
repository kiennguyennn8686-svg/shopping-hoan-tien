const SCHEMA = {
  Users: ["id", "name", "email", "phone", "salt", "verifier", "verified", "providerKey", "username"],
  Sessions: ["hash", "userId", "expires"],
  Tickets: ["hash", "purpose", "subject", "verifier", "expires"],
  Links: ["tracking", "userId", "platform", "url", "affiliateUrl", "createdAt"],
  Orders: ["key", "id", "userId", "platform", "tracking", "title", "status", "date", "amount", "confirmed"],
  Cashouts: ["id", "userId", "requestId", "amount", "bank", "number", "holder", "status", "date", "reference"],
  Support: ["id", "userId", "text", "date"],
  Reconciliation: ["platform", "tracking", "orderId", "title", "orderDate", "status", "commissionVnd", "imported"],
  Transfers: ["withdrawalId", "status", "bankReference", "imported"],
  "Phần thưởng": ["Mã", "Loại", "Tên phần thưởng", "Điểm", "Trọng số", "Bật"],
  Attendance: ["userId", "day", "streak", "bonusName", "bonusPoints", "spinRequestId", "spinPrizeId", "spinName", "spinPoints", "spunAt"]
};
const MIN_WITHDRAWAL = 10000;
const SESSION_LIFETIME_MS = 30 * 86400000;

function setup() {
  const props = PropertiesService.getScriptProperties();
  let spreadsheetId = props.getProperty("SPREADSHEET_ID");
  if (!spreadsheetId) {
    const book = SpreadsheetApp.create("Shopping Hoàn Tiền");
    spreadsheetId = book.getId();
    props.setProperty("SPREADSHEET_ID", spreadsheetId);
  }
  if (!props.getProperty("APP_PEPPER")) props.setProperty("APP_PEPPER", random_());
  if (!props.getProperty("CASHBACK_PERCENT")) props.setProperty("CASHBACK_PERCENT", "60");
  const book = SpreadsheetApp.openById(spreadsheetId);
  book.setSpreadsheetTimeZone("Asia/Ho_Chi_Minh");
  for (const [name, headers] of Object.entries(SCHEMA)) {
    if (name !== "Attendance" && name !== "Phần thưởng") prepareSheet_(book, name, headers);
  }
  prepareAttendanceSheets_(book);
  console.log(book.getUrl());
}

function prepareSheet_(book, name, headers) {
  const tab = book.getSheetByName(name) || book.insertSheet(name);
  const header = tab.getRange(1, 1, 1, headers.length);
  const current = header.getValues()[0];
  const previousUsers = name === "Users" && current.every((value, i) => value === (headers[i] === "username" ? "" : headers[i]));
  if (tab.getLastRow() && !previousUsers && JSON.stringify(current) !== JSON.stringify(headers)) {
    throw new Error("Tiêu đề trang " + name + " không đúng với cấu trúc ứng dụng.");
  }
  header.setValues([headers]).setBackground("#a9320e").setFontColor("#ffffff").setFontWeight("bold");
  tab.setFrozenRows(1);
  for (const textName of ["phone", "number", "orderId", "withdrawalId", "bankReference", "day", "spunAt"]) {
    const index = headers.indexOf(textName);
    if (index >= 0) tab.getRange(2, index + 1, tab.getMaxRows() - 1, 1).setNumberFormat("@");
  }
  return tab;
}

function setupUsernames() {
  locked_(() => prepareSheet_(SpreadsheetApp.openById(prop_("SPREADSHEET_ID")), "Users", SCHEMA.Users));
}

function doGet() {
  return output_({ ok: true, service: "Shopping Hoàn Tiền" });
}

function doPost(event) {
  const raw = event?.postData?.contents || "";
  try {
    if (!raw || raw.length > 12000) fail_("Yêu cầu không hợp lệ.");
    const { action, data = {}, token = "" } = JSON.parse(raw);
    if (typeof action !== "string" || !data || typeof data !== "object") fail_("Yêu cầu không hợp lệ.");
    return output_({ ok: true, data: dispatch_(action, data, token) });
  } catch (error) {
    if (!error.userMessage) console.error(error.name || "Error", "API request failed");
    return output_({ ok: false, error: error.userMessage || "Máy chủ chưa xử lý được yêu cầu. Vui lòng thử lại.", code: error.code || "request" });
  }
}

function dispatch_(action, data, token) {
  switch (action) {
    case "public": return { providers: providers_() };
    case "auth.challenge": return authChallenge_(data);
    case "auth.register": return register_(data);
    case "auth.login": return login_(data);
    case "auth.verify": return verify_(data);
    case "auth.forgot": return forgot_(data);
    case "auth.reset": return reset_(data);
    case "auth.oauthStart": return oauthStart_(data);
    case "auth.oauthFinish": return oauthFinish_(data);
  }
  const session = session_(token);
  const user = session.user;
  switch (action) {
    case "dashboard": return dashboard_(user);
    case "attendance.view": return viewAttendance_(user);
    case "attendance.checkIn": return checkIn_(user);
    case "attendance.spin": return spinAttendance_(user, data.requestId);
    case "logout":
      changed_("Sessions", session.row, { expires: 0 });
      return {};
    case "affiliate.create": return createAffiliate_(user, data.url);
    case "account.update": return updateAccount_(user, data);
    case "withdraw.create": return withdraw_(user, data);
    case "support.create":
      throttle_("help:" + user.id, 5, 3600);
      append_("Support", { id: random_(), userId: user.id, text: clean_(data.text, 10, 1500), date: new Date().toISOString() });
      return {};
    default: fail_("Tính năng không tồn tại.");
  }
}

function output_(value) {
  return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(ContentService.MimeType.JSON);
}

function fail_(message, code = "request") {
  const error = new Error(message);
  error.userMessage = message;
  error.code = code;
  throw error;
}

function prop_(name) {
  return PropertiesService.getScriptProperties().getProperty(name) || "";
}

let activeBook_;
function sheet_(name) {
  if (!activeBook_) {
    const id = prop_("SPREADSHEET_ID");
    if (!id) fail_("Máy chủ chưa được kết nối với Google Sheets.");
    activeBook_ = SpreadsheetApp.openById(id);
  }
  const tab = activeBook_.getSheetByName(name);
  if (!tab) fail_("Chưa khởi tạo dữ liệu máy chủ.");
  return tab;
}

function read_(name) {
  const tab = sheet_(name);
  const length = tab.getLastRow() - 1;
  if (length <= 0) return [];
  const keys = SCHEMA[name];
  return tab.getRange(2, 1, length, keys.length).getValues().map((values, index) => {
    const result = { _row: index + 2 };
    for (let i = 0; i < keys.length; i++) result[keys[i]] = values[i];
    return result;
  });
}

function sheetValue_(value) {
  return typeof value === "string" && /^[=+@-]/.test(value) ? "'" + value : value ?? "";
}

function append_(name, row) {
  sheet_(name).appendRow(SCHEMA[name].map(key => sheetValue_(row[key])));
}

function changed_(name, before, changes) {
  const values = SCHEMA[name].map(key => sheetValue_(Object.prototype.hasOwnProperty.call(changes, key) ? changes[key] : before[key]));
  sheet_(name).getRange(before._row, 1, 1, values.length).setValues([values]);
  return { ...before, ...changes };
}

function locked_(callback) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(12000)) fail_("Máy chủ đang bận. Vui lòng thử lại.");
  try {
    return callback();
  } finally {
    try { SpreadsheetApp.flush(); } finally { lock.releaseLock(); }
  }
}

function clean_(value, minimum, maximum) {
  const result = typeof value === "string" ? value.trim() : "";
  if (result.length < minimum || result.length > maximum || /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(result)) fail_("Vui lòng kiểm tra lại thông tin đã nhập.");
  return result;
}

function email_(value) {
  const result = clean_(value, 3, 160).toLowerCase();
  if (!/^[\w.!#$%&'*+/=?^`{|}~-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(result) || /^[=+@-]/.test(result)) fail_("Email chưa đúng định dạng.");
  return result;
}

function phone_(value) {
  const text = clean_(value || "", 0, 16).replace(/[\s-]/g, "");
  if (!text) return "";
  const canonical = text.replace(/^\+?84(?=\d{9}$)/, "0");
  if (!/^0\d{9}$/.test(canonical)) fail_("Số điện thoại Việt Nam chưa đúng định dạng.");
  return canonical;
}

function username_(value) {
  const username = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (!/^[a-z][a-z0-9._-]{2,29}$/.test(username)) fail_("Tên người dùng phải có 3–30 ký tự, bắt đầu bằng chữ cái và chỉ dùng chữ không dấu, số, dấu chấm, gạch dưới hoặc gạch ngang.");
  return username;
}

function loginIdentity_(data) {
  if (data.username !== undefined) return { username: username_(data.username) };
  const input = clean_(data.identifier, 3, 160).toLowerCase();
  return { identifier: input.includes("@") ? input : phone_(input) };
}

function loginUser_(rows, { username, identifier }) {
  if (username) return rows.find(row => row.username === username);
  return rows.find(row => !row.username && row.verified && (row.email === identifier || row.phone === identifier)) ||
    rows.find(row => !row.username && row.email === identifier);
}

function random_() {
  return (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, "");
}

function hex_(bytes) {
  return Array.from(bytes, byte => (byte & 255).toString(16).padStart(2, "0")).join("");
}

function digest_(value) {
  return hex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, value, Utilities.Charset.UTF_8));
}

function seal_(value) {
  const pepper = prop_("APP_PEPPER");
  if (!pepper) fail_("Máy chủ chưa được khởi tạo.");
  return hex_(Utilities.computeHmacSha256Signature(value, pepper, Utilities.Charset.UTF_8));
}

function sameString_(first, second) {
  if (String(first).length !== String(second).length) return false;
  let diff = 0;
  for (let i = 0; i < String(first).length; i++) diff |= String(first).charCodeAt(i) ^ String(second).charCodeAt(i);
  return diff === 0;
}

function password_(data) {
  if (!/^[a-f0-9]{32}$/.test(data.salt || "") || !/^[a-f0-9]{64}$/.test(data.proof || "")) fail_("Thông tin mật khẩu không hợp lệ.");
  return { salt: data.salt, verifier: seal_("password:" + data.proof) };
}

function throttle_(key, max, seconds) {
  locked_(() => {
    const cache = CacheService.getScriptCache();
    const id = "rate:" + digest_(key);
    const count = Number(cache.get(id) || 0);
    if (count >= max) fail_("Bạn đã gửi nhiều yêu cầu. Vui lòng thử lại sau.");
    cache.put(id, String(count + 1), seconds);
  });
}

function authChallenge_(data) {
  const identity = loginIdentity_(data);
  const key = identity.username || identity.identifier;
  throttle_("challenge:" + key, 20, 300);
  const user = loginUser_(read_("Users"), identity);
  return { salt: user?.salt || seal_("salt:" + key).slice(0, 32) };
}

function createTicket_(purpose, subject, verifier, durationMs) {
  const key = random_();
  append_("Tickets", { hash: digest_(key), purpose, subject, verifier, expires: Date.now() + durationMs });
  return key;
}

function consumeTicket_(key, purpose, verifier) {
  if (!/^[a-f0-9]{64}$/.test(key || "")) fail_("Liên kết xác minh đã hết hạn hoặc không hợp lệ.");
  const hash = digest_(key);
  const ticket = read_("Tickets").find(row => row.hash === hash && row.purpose === purpose && Number(row.expires) > Date.now());
  if (!ticket || verifier && !sameString_(ticket.verifier, digest_(verifier))) fail_("Liên kết xác minh đã hết hạn hoặc không hợp lệ.");
  changed_("Tickets", ticket, { expires: 0 });
  return ticket;
}

function siteUrl_() {
  const url = prop_("SITE_URL");
  if (!/^https:\/\/[a-z0-9.-]+(?::\d+)?(?:\/[a-zA-Z0-9._~/-]*)?$/.test(url) || !url.endsWith("/")) fail_("Cấu hình SITE_URL chưa hợp lệ.");
  return url;
}

function register_(data) {
  const email = data.email ? email_(data.email) : "";
  const username = data.username === undefined && email ? "" : username_(data.username);
  const phone = phone_(data.phone);
  const name = clean_(data.name, 2, 65);
  const password = password_(data);
  const url = email ? siteUrl_() : "";
  throttle_("register:" + (email || username), 3, 3600);
  throttle_(email ? "mail:register" : "register:username", email ? 25 : 60, 3600);
  const result = locked_(() => {
    const rows = read_("Users");
    const existing = email ? rows.find(row => row.email === email) : undefined;
    if (existing?.verified) fail_("Email đã đăng ký.");
    if (username && rows.some(row => row.username === username && row.id !== existing?.id)) fail_("Tên người dùng đã được sử dụng.");
    if (phone && rows.some(row => row.phone === phone && row.id !== existing?.id && row.verified)) fail_("Số điện thoại đã được sử dụng.");
    const user = { id: existing?.id || random_(), name, username, email, phone, ...password, verified: !email };
    if (existing) {
      for (const prior of read_("Tickets").filter(row => row.subject === user.id && row.purpose === "verify" && row.expires > 0)) {
        changed_("Tickets", prior, { expires: 0 });
      }
      changed_("Users", existing, user);
    } else append_("Users", user);
    return email ? { ticket: createTicket_("verify", user.id, "", 86400000) } : { user, session: newSession_(user.id) };
  });
  if (result.session) return { ...result.session, dashboard: dashboard_(result.user) };
  MailApp.sendEmail(email, "Xác minh email Shopping Hoàn Tiền", "Mở liên kết để xác minh tài khoản:\n" + url + "#verify=" + result.ticket);
  return { verificationRequired: true };
}

function verify_(data) {
  return locked_(() => {
    const ticket = consumeTicket_(data.ticket, "verify");
    const rows = read_("Users");
    const user = rows.find(row => row.id === ticket.subject);
    if (!user) fail_("Không tìm thấy tài khoản.");
    if (user.phone && rows.some(row => row.id !== user.id && row.verified && row.phone === user.phone)) {
      changed_("Users", user, { verified: true, phone: "" });
    } else changed_("Users", user, { verified: true });
    return {};
  });
}

function newSession_(userId) {
  const token = random_();
  append_("Sessions", { hash: digest_(token), userId, expires: Date.now() + SESSION_LIFETIME_MS });
  return { token };
}

function login_(data) {
  const identity = loginIdentity_(data);
  throttle_("login:" + (identity.username || identity.identifier), 8, 600);
  const user = loginUser_(read_("Users"), identity);
  if (!user || !/^[a-f0-9]{64}$/.test(data.proof || "") || !sameString_(user.verifier, seal_("password:" + data.proof))) {
    fail_(identity.username ? "Tên người dùng hoặc mật khẩu chưa đúng." : "Thông tin đăng nhập tài khoản cũ chưa đúng.");
  }
  if (!user.verified) fail_("Hãy xác minh email trước khi đăng nhập.");
  const result = locked_(() => {
    const fresh = read_("Users").find(row => row.id === user.id);
    if (!fresh || !fresh.verified || fresh.verifier !== user.verifier || fresh.username !== user.username) fail_("Thông tin đăng nhập vừa thay đổi. Vui lòng thử lại.");
    return { user: fresh, session: newSession_(fresh.id) };
  });
  return { ...result.session, dashboard: dashboard_(result.user) };
}

function forgot_(data) {
  const email = email_(data.email);
  throttle_("forgot:" + email, 3, 3600);
  const user = read_("Users").find(row => row.email === email && row.verified);
  if (user) {
    throttle_("mail:reset", 25, 3600);
    const token = locked_(() => createTicket_("reset", user.id, "", 30 * 60000));
    MailApp.sendEmail(email, "Đặt lại mật khẩu Shopping Hoàn Tiền", "Mở liên kết trong 30 phút để đổi mật khẩu:\n" + siteUrl_() + "#reset=" + token);
  }
  return {};
}

function reset_(data) {
  const password = password_(data);
  return locked_(() => {
    const ticket = consumeTicket_(data.ticket, "reset");
    const user = read_("Users").find(row => row.id === ticket.subject && row.verified);
    if (!user) fail_("Không tìm thấy tài khoản.");
    changed_("Users", user, password);
    for (const row of read_("Sessions").filter(item => item.userId === user.id && item.expires > 0)) changed_("Sessions", row, { expires: 0 });
    for (const row of read_("Tickets").filter(item => item.subject === user.id && item.purpose === "reset" && item.expires > 0)) changed_("Tickets", row, { expires: 0 });
    return {};
  });
}

function session_(token) {
  if (!/^[a-f0-9]{64}$/.test(token || "")) fail_("Phiên đã hết. Vui lòng đăng nhập lại.", "session");
  const hash = digest_(token);
  const row = read_("Sessions").find(item => item.hash === hash && Number(item.expires) > Date.now());
  const user = row && read_("Users").find(item => item.id === row.userId && item.verified);
  if (!user) fail_("Phiên đã hết. Vui lòng đăng nhập lại.", "session");
  return { row, user };
}

function dashboard_(user) {
  const orders = read_("Orders").filter(row => row.userId === user.id && row.status).reverse().map(row => ({
    id: String(row.id), title: row.title, platform: row.platform, status: row.status, date: row.date, amount: Number(row.amount)
  })).sort((a, b) => new Date(b.date) - new Date(a.date));
  const withdrawals = read_("Cashouts").filter(row => row.userId === user.id).reverse().map(row => ({
    id: row.id, status: row.status, date: row.date, amount: Number(row.amount), bank: row.bank, last4: String(row.number).slice(-4)
  }));
  const sum = rows => rows.reduce((total, row) => total + row.amount, 0);
  const available = Math.max(0, sum(orders.filter(row => row.status === "approved")) - sum(withdrawals.filter(row => row.status !== "rejected")));
  const pending = sum(orders.filter(row => ["ordered", "pending"].includes(row.status)));
  const notifications = orders.filter(row => ["approved", "paid"].includes(row.status)).slice(0, 10).map(row => ({
    id: row.id + row.status, title: "Đơn đã được xác nhận", text: row.title, date: row.date
  }));
  return { user: { name: user.name, email: user.email, phone: user.phone, username: user.username || "", canSetUsername: Boolean(user.verifier && !user.username) }, orders, withdrawals, available, pending, notifications };
}

function updateAccount_(user, data) {
  const name = clean_(data.name, 2, 65);
  const phone = phone_(data.phone);
  return locked_(() => {
    const rows = read_("Users");
    const fresh = rows.find(row => row.id === user.id);
    if (!fresh) fail_("Không tìm thấy tài khoản.", "session");
    if (phone && rows.some(row => row.id !== user.id && row.verified && row.phone === phone)) fail_("Số điện thoại đã được sử dụng.");
    const changes = { name, phone };
    if (data.username !== undefined) {
      const username = username_(data.username);
      if (!fresh.verifier || fresh.username && fresh.username !== username) fail_("Tên người dùng không thể thay đổi.");
      if (rows.some(row => row.id !== user.id && row.username === username)) fail_("Tên người dùng đã được sử dụng.");
      changes.username = username;
    }
    return dashboard_(changed_("Users", fresh, changes));
  });
}

function withdraw_(user, data) {
  const amount = data.amount;
  if (!Number.isSafeInteger(amount) || amount < MIN_WITHDRAWAL || !/^[a-f0-9]{32}$/.test(data.requestId || "")) fail_("Số tiền rút hoặc mã yêu cầu không hợp lệ.");
  const bank = clean_(data.bank, 2, 80);
  const holder = clean_(data.holder, 2, 80);
  const number = clean_(data.number, 6, 24);
  if (!/^\d{6,24}$/.test(number)) fail_("Số tài khoản chưa đúng định dạng.");
  return locked_(() => {
    const dashboard = dashboard_(user);
    if (read_("Cashouts").some(row => row.userId === user.id && row.requestId === data.requestId)) return dashboard;
    if (amount > dashboard.available) fail_("Số dư khả dụng không đủ.");
    append_("Cashouts", { id: random_().slice(0, 18), userId: user.id, requestId: data.requestId, amount, bank, number, holder, status: "pending", date: new Date().toISOString() });
    return dashboard_(user);
  });
}
