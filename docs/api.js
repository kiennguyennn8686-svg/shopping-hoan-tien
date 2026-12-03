import { config } from "./config.js?v=4";

export const live = Boolean(config.apiUrl);
const storageKey = "shopping-hoan-tien-v1";
const encoder = new TextEncoder();

export const random = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2, "0")).join("");

export async function derive(password, salt) {
  const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt: encoder.encode(salt), iterations: 310000, hash: "SHA-256" }, key, 256);
  return Array.from(new Uint8Array(bits), byte => byte.toString(16).padStart(2, "0")).join("");
}

export function platformFor(value) {
  let url;
  try { url = new URL(value.trim()); } catch { throw new Error("Vui lòng dán một link sản phẩm hợp lệ."); }
  if (url.protocol !== "https:" || url.username || url.password || url.port) throw new Error("Vui lòng dùng link HTTPS chính thức của sàn.");
  const host = url.hostname;
  if (["shopee.vn", "www.shopee.vn", "s.shopee.vn", "vn.shp.ee", "shp.ee"].includes(host)) return { platform: "shopee", url: url.href };
  if (["tiktok.com", "www.tiktok.com", "shop.tiktok.com", "vt.tiktok.com", "vm.tiktok.com", "m.tiktok.com"].includes(host)) return { platform: "tiktok", url: url.href };
  throw new Error("Link cần đến từ Shopee Việt Nam hoặc TikTok Shop.");
}

const example = { id: "demo", name: "Minh Anh", email: "minhanh@example.com", phone: "" };
const demoOrders = [
  { id: "SH260128F72", platform: "shopee", title: "Tai nghe Bluetooth TWS", status: "paid", date: "2026-11-28T08:12:00Z", amount: 24500, icon: "headphones" },
  { id: "TT260127D41", platform: "tiktok", title: "Balo laptop chống sốc", status: "pending", date: "2026-11-27T07:00:00Z", amount: 36000, icon: "bag" },
  { id: "SH260126B19", platform: "shopee", title: "Bộ chăm sóc da cơ bản", status: "ordered", date: "2026-11-26T09:40:00Z", amount: 18900, icon: "gift" },
  { id: "TT260125Q28", platform: "tiktok", title: "Áo thun basic", status: "approved", date: "2026-11-25T07:00:00Z", amount: 42000, icon: "bag" },
  { id: "SH260124M13", platform: "shopee", title: "Bình giữ nhiệt inox", status: "approved", date: "2026-11-24T03:00:00Z", amount: 56500, icon: "gift" }
];

const demoPrizes = [
  { id: "diem-5", name: "5 điểm", points: 5, weight: 30 },
  { id: "diem-10", name: "10 điểm", points: 10, weight: 25 },
  { id: "diem-20", name: "20 điểm", points: 20, weight: 15 },
  { id: "diem-50", name: "50 điểm", points: 50, weight: 8 },
  { id: "diem-100", name: "100 điểm", points: 100, weight: 2 },
  { id: "lan-sau", name: "May mắn lần sau", points: 0, weight: 20 }
];

function demoAttendance(db, action, userId, data) {
  db.attendance ||= [];
  const rows = db.attendance.filter(row => row.userId === userId);
  const now = new Date();
  const day = new Intl.DateTimeFormat("sv-SE", { dateStyle: "short", timeZone: "Asia/Ho_Chi_Minh" }).format(now);
  const yesterday = new Date(Date.parse(day + "T00:00:00Z") - 86400000).toISOString().slice(0, 10);
  const bonus = { id: "chuoi-10", name: "Thưởng chuỗi 10 ngày", points: 50 };
  const last = rows.at(-1);
  let streak = last && [day, yesterday].includes(last.day) ? last.streak : 0;
  let recorded = false;
  let award = null;
  let result = null;
  if (action === "attendance.checkIn" && last?.day !== day) {
    recorded = true;
    streak++;
    if (streak % 10 === 0) award = bonus;
    const row = { userId, day, streak, award };
    db.attendance.push(row);
    rows.push(row);
  }
  if (action === "attendance.spin") {
    const prior = rows.find(row => row.requestId === data.requestId);
    if (prior) result = prior.result;
    else {
      const entry = rows.find(row => !row.requestId);
      if (!entry) throw new Error("Bạn chưa có lượt quay. Hãy điểm danh để nhận một lượt.");
      let cursor = Math.random() * 100;
      result = demoPrizes.find(prize => (cursor -= prize.weight) < 0);
      Object.assign(entry, { requestId: data.requestId, result, spunAt: now.toISOString() });
    }
  }
  const history = rows.flatMap(row => [
    ...(row.award ? [{ ...row.award, type: "bonus", date: row.day }] : []),
    ...(row.result ? [{ ...row.result, type: "spin", date: row.spunAt }] : [])
  ]).sort((a, b) => b.date.localeCompare(a.date));
  return { day, checkedIn: rows.at(-1)?.day === day, streak, target: 10, bonus, prizes: demoPrizes,
    points: history.reduce((sum, row) => sum + row.points, 0), history: history.slice(0, 12),
    available: rows.filter(row => !row.requestId).length, recorded, award, result };
}

function readDemo() {
  try { return JSON.parse(localStorage.getItem(storageKey)) || { accounts: [], cashouts: [], tickets: [] }; }
  catch { return { accounts: [], cashouts: [], tickets: [] }; }
}

function demoUsername(value) {
  const username = String(value ?? "").trim().toLowerCase();
  if (!/^[a-z][a-z0-9._-]{2,29}$/.test(username)) throw new Error("Tên người dùng phải có 3–30 ký tự, bắt đầu bằng chữ cái và chỉ dùng chữ không dấu, số, dấu chấm, gạch dưới hoặc gạch ngang.");
  return username;
}

function demoCall(action, data, token) {
  const db = readDemo();
  const save = value => { localStorage.setItem(storageKey, JSON.stringify(db)); return value; };
  const account = token === "demo" ? example : db.accounts.find(row => row.id === token);
  const findAccount = () => {
    if (data.username !== undefined) {
      const username = demoUsername(data.username);
      return db.accounts.find(row => row.username === username);
    }
    const identifier = String(data.identifier || "").trim().toLowerCase();
    return db.accounts.find(row => !row.username && identifier && (row.email === identifier || row.phone === identifier));
  };
  const loginReply = row => ({ token: row.id });
  if (action === "public") return { providers: { google: true } };
  if (action === "demo") return loginReply(example);
  if (action === "auth.challenge") return { salt: findAccount()?.salt || random() };
  if (action === "auth.login") {
    const row = findAccount();
    if (!row || row.proof !== data.proof) throw new Error(data.username === undefined ? "Thông tin đăng nhập tài khoản cũ chưa đúng." : "Tên người dùng hoặc mật khẩu chưa đúng.");
    return loginReply(row);
  }
  if (action === "auth.register") {
    const email = String(data.email || "").trim().toLowerCase();
    const username = data.username === undefined && email ? "" : demoUsername(data.username);
    if (username && db.accounts.some(row => row.username === username)) throw new Error("Tên người dùng đã được sử dụng.");
    if (db.accounts.some(row => email && row.email === email || data.phone && row.phone === data.phone)) throw new Error("Email hoặc số điện thoại đã được sử dụng.");
    const row = { id: random(), name: data.name.trim(), username, email, phone: data.phone, proof: data.proof, salt: data.salt };
    db.accounts.push(row);
    return save(loginReply(row));
  }
  if (action === "auth.forgot") return { demo: true };
  if (action === "auth.oauthStart") return { ...loginReply(example), demo: true };
  if (!account) throw new Error("Phiên đã hết. Vui lòng đăng nhập lại.");
  if (["attendance.view", "attendance.checkIn", "attendance.spin"].includes(action)) {
    const attendance = demoAttendance(db, action, account.id, data);
    return action === "attendance.view" ? attendance : save(attendance);
  }
  const orders = account.id === "demo" ? demoOrders : [];
  const cashouts = () => db.cashouts.filter(row => row.userId === account.id);
  const dashboard = () => ({
    user: { name: account.name, email: account.email, phone: account.phone, username: account.username || "", canSetUsername: Boolean(account.proof && !account.username) },
    orders,
    withdrawals: cashouts().reverse(),
    available: Math.max(0, orders.filter(row => row.status === "approved").reduce((sum, row) => sum + row.amount, 0) - cashouts().reduce((sum, row) => sum + row.amount, 0)),
    pending: orders.filter(row => ["ordered", "pending"].includes(row.status)).reduce((sum, row) => sum + row.amount, 0),
    notifications: account.id === "demo" ? [{ id: "welcome", title: "Đơn Shopee đã hoàn tiền", text: "24.500 ₫ đã được ghi nhận trong lịch sử đơn.", date: demoOrders[0].date }] : []
  });
  switch (action) {
    case "dashboard": return dashboard();
    case "logout": return {};
    case "affiliate.create": {
      const link = platformFor(data.url);
      return { ...link, example: true, estimate: null };
    }
    case "account.update": {
      if (account.id === "demo") throw new Error("Đăng ký tài khoản thử để lưu thay đổi hồ sơ.");
      if (data.phone && db.accounts.some(row => row.id !== account.id && row.phone === data.phone)) throw new Error("Số điện thoại đã được sử dụng.");
      if (data.username !== undefined) {
        const username = demoUsername(data.username);
        if (account.username && account.username !== username) throw new Error("Tên người dùng không thể thay đổi.");
        if (db.accounts.some(row => row.id !== account.id && row.username === username)) throw new Error("Tên người dùng đã được sử dụng.");
        account.username = username;
      }
      account.name = data.name;
      account.phone = data.phone;
      return save(dashboard());
    }
    case "withdraw.create": {
      if (cashouts().some(row => row.requestId === data.requestId)) return dashboard();
      if (!Number.isSafeInteger(data.amount) || data.amount < 10000 || data.amount > dashboard().available) throw new Error("Số tiền phải từ 10.000 ₫ và trong số dư khả dụng.");
      db.cashouts.push({ id: random().slice(0, 9), requestId: data.requestId, userId: account.id, amount: data.amount, bank: data.bank, last4: "0000", status: "pending", date: new Date().toISOString() });
      return save(dashboard());
    }
    case "support.create":
      db.tickets.push({ userId: account.id, text: data.text });
      return save({});
    default: throw new Error("Tính năng chưa được cấu hình.");
  }
}

export async function call(action, data = {}, token = "") {
  if (!live) return demoCall(action, data, token);
  const controller = new AbortController();
  const deadline = setTimeout(() => controller.abort(), 30000);
  let response;
  try {
    response = await fetch(config.apiUrl, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=UTF-8" },
      credentials: "omit",
      redirect: "follow",
      cache: "no-store",
      signal: controller.signal,
      body: JSON.stringify({ action, token, data })
    });
  } catch {
    throw new Error(controller.signal.aborted ? "Máy chủ phản hồi chậm. Vui lòng thử lại." : "Chưa kết nối được máy chủ. Vui lòng thử lại.", { cause: "connection" });
  } finally {
    clearTimeout(deadline);
  }
  let result;
  try { result = await response.json(); }
  catch { throw new Error("Máy chủ phản hồi sai định dạng. Hãy kiểm tra quyền Web App."); }
  if (!response.ok || !result.ok) {
    const error = new Error(result.error || "Yêu cầu chưa hoàn tất. Vui lòng thử lại.");
    error.code = result.code;
    throw error;
  }
  return result.data;
}
