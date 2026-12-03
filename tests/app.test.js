import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import { call, derive, platformFor, random } from "../docs/api.js";

test("uses only supported shopping HTTPS hosts", () => {
  assert.equal(platformFor(" https://s.shopee.vn/example ").platform, "shopee");
  assert.equal(platformFor("https://vt.tiktok.com/example").platform, "tiktok");
  for (const link of ["https://shopee.vn.example.com/a", "http://shopee.vn/a", "https://user@shopee.vn/a", "javascript:alert(1)"]) {
    assert.throws(() => platformFor(link));
  }
});

test("demo account, link and cashout flows are isolated and persist expected state", async () => {
  const store = new Map();
  globalThis.localStorage = { getItem: key => store.get(key), setItem: (key, value) => store.set(key, value) };
  const { token: demo } = await call("demo");
  const salt = random();
  const proof = await derive("mat-khau-test-2026", salt);
  const { token } = await call("auth.register", { name: "Thử nghiệm", username: "mua.sam", phone: "", proof, salt });
  assert.equal((await call("auth.challenge", { username: "MUA.SAM" })).salt, salt);
  assert.equal((await call("auth.login", { username: "mua.sam", proof })).token, token);
  assert.equal((await call("dashboard", {}, token)).user.username, "mua.sam");
  assert.equal((await call("dashboard", {}, token)).orders.length, 0);
  assert.equal((await call("affiliate.create", { url: "https://shopee.vn/product/123/456" }, token)).example, true);
  const request = { requestId: random(), amount: 10000, bank: "Ngân hàng mẫu" };
  const before = await call("dashboard", {}, demo);
  const after = await call("withdraw.create", request, demo);
  const retried = await call("withdraw.create", request, demo);
  assert.equal(after.available, before.available - 10000);
  assert.equal(after.withdrawals.length, 1);
  assert.equal(retried.withdrawals.length, 1);
  assert.equal((await call("dashboard", {}, token)).withdrawals.length, 0);
  assert.ok(!Array.from(store.values()).join("").includes("mat-khau-test-2026"));
});

function backend() {
  const tables = Object.fromEntries(["Users", "Sessions", "Tickets", "Links", "Orders", "Cashouts", "Support", "Reconciliation", "Transfers", "Attendance", "Phần thưởng"].map(name => [name, []]));
  const props = { SHOPEE_APP_ID: "app", SHOPEE_SECRET: "test-shopee-secret", CASHBACK_PERCENT: "60", SITE_URL: "https://example.invalid/" };
  const mail = [];
  let request;
  const context = vm.createContext({
    console,
    MailApp: { sendEmail: (address, subject, body) => mail.push({ address, subject, body }) },
    Utilities: { getUuid: random },
    UrlFetchApp: {
      fetch(url, options) {
        request = { url, ...options };
        return { getResponseCode: () => 200, getContentText: () => '{"data":{"generateShortLink":{"shortLink":"https://s.shopee.vn/generated"}}}' };
      }
    }
  });
  for (const file of ["Code.gs", "Affiliate.gs", "OAuth.gs", "Attendance.gs"]) {
    vm.runInContext(readFileSync(new URL("../apps-script/" + file, import.meta.url), "utf8"), context, { filename: file });
  }
  Object.assign(context, {
    read_: name => tables[name].map(row => ({ ...row })),
    append_: (name, row) => tables[name].push({ ...row, _row: tables[name].length + 2 }),
    changed_: (name, before, changes) => Object.assign(tables[name][before._row - 2], changes),
    sheet_: name => ({ getLastRow: () => tables[name].length + 1 }),
    locked_: fn => fn(),
    throttle_: () => {},
    prop_: name => props[name] || "",
    digest_: value => createHash("sha256").update(value).digest("hex"),
    seal_: value => createHash("sha256").update("test-pepper:" + value).digest("hex")
  });
  return { context, tables, mail, request: () => request };
}

test("usernames work without email and legacy accounts keep their data after choosing a username", () => {
  const { context, tables, mail } = backend();
  const credentials = { salt: "a".repeat(32), proof: "b".repeat(64) };
  const registration = { name: "Người mua", username: "Mua.Sam", ...credentials };
  const { token, dashboard } = context.register_(registration);
  assert.match(token, /^[a-f0-9]{64}$/);
  assert.equal(dashboard.user.username, "mua.sam");
  assert.equal(mail.length, 0);
  assert.equal(context.authChallenge_({ username: "MUA.SAM" }).salt, credentials.salt);
  assert.equal(context.login_({ username: "Mua.Sam", proof: credentials.proof }).dashboard.user.username, "mua.sam");
  assert.throws(() => context.login_({ username: "Mua.Sam", proof: "c".repeat(64) }), /mật khẩu chưa đúng/);
  assert.throws(() => context.register_(registration), /đã được sử dụng/);
  assert.throws(() => context.register_({ ...registration, username: "@mua.sam" }), /3–30 ký tự/);
  context.register_({ ...registration, username: "mua-khac" });

  context.append_("Users", { id: "legacy", email: "old@example.invalid", phone: "0912345678", name: "Tài khoản cũ", verified: true,
    salt: credentials.salt, verifier: context.seal_("password:" + credentials.proof) });
  context.append_("Orders", { userId: "legacy", id: "one", status: "approved", amount: 12000 });
  const legacy = context.login_({ identifier: "old@example.invalid", proof: credentials.proof });
  assert.equal(legacy.dashboard.user.canSetUsername, true);
  const legacyUser = context.session_(legacy.token).user;
  assert.throws(() => context.updateAccount_(legacyUser, { name: legacyUser.name, phone: legacyUser.phone, username: "mua.sam" }), /đã được sử dụng/);
  context.updateAccount_(legacyUser, { name: legacyUser.name, phone: legacyUser.phone, username: "tai-khoan-cu" });
  assert.throws(() => context.login_({ identifier: "old@example.invalid", proof: credentials.proof }), /tài khoản cũ chưa đúng/);
  assert.equal(context.login_({ username: "tai-khoan-cu", proof: credentials.proof }).dashboard.available, 12000);
  assert.equal(tables.Users.find(row => row.id === "legacy").email, "old@example.invalid");
});

test("optional recovery email must be verified and can reset a username account", () => {
  const { context, mail } = backend();
  const credentials = { salt: "a".repeat(32), proof: "b".repeat(64) };
  const username = "mua-dien-thoai";
  const email = "recovery@example.invalid";
  const result = context.register_({ name: "Người mua", username, email, ...credentials });
  assert.equal(result.verificationRequired, true);
  assert.throws(() => context.login_({ username, proof: credentials.proof }), /xác minh email/);
  context.verify_({ ticket: mail[0].body.split("#verify=")[1] });
  const { token } = context.login_({ username, proof: credentials.proof });
  context.forgot_({ email });
  const proof = "c".repeat(64);
  context.reset_({ ticket: mail[1].body.split("#reset=")[1], salt: "d".repeat(32), proof });
  assert.throws(() => context.session_(token), /Phiên đã hết/);
  assert.equal(context.login_({ username, proof }).dashboard.user.email, email);
});

test("Shopee requests are signed and contain an opaque tracked Sub ID", () => {
  const { context, tables, request } = backend();
  const user = { id: "buyer-42", email: "person@example.com" };
  const link = context.createAffiliate_(user, "https://shopee.vn/product/123/456");
  assert.match(link.tracking, /^sht[a-f0-9]{24}$/);
  assert.equal(tables.Links[0].userId, user.id);
  const outgoing = request();
  const timestamp = outgoing.headers.Authorization.match(/Timestamp=(\d+)/)[1];
  const signature = createHash("sha256").update("app" + timestamp + outgoing.payload + "test-shopee-secret").digest("hex");
  assert.equal(outgoing.headers.Authorization, `SHA256 Credential=app, Timestamp=${timestamp}, Signature=${signature}`);
  assert.match(JSON.parse(outgoing.payload).query, new RegExp('subIds: \\["' + link.tracking + '"\\]'));
  assert.ok(!outgoing.payload.includes(user.email));
});

test("only confirmed commissions fund the wallet and retries cannot pay twice", () => {
  const { context, tables } = backend();
  const user = { id: "one", email: "one@example.com", name: "One" };
  const other = { id: "two", email: "two@example.com", name: "Two" };
  const link = context.createAffiliate_(user, "https://shopee.vn/product/123/456");
  const pending = { id: "ORDER1", platform: "shopee", tracking: link.tracking, title: "Đơn thử", status: "pending", date: "2026-11-30", amount: 24000, confirmed: false };
  context.upsertOrder_(tables.Links, [], pending);
  assert.equal(context.dashboard_(user).available, 0);
  assert.equal(context.dashboard_(user).pending, 24000);
  context.append_("Reconciliation", { platform: "shopee", tracking: link.tracking, orderId: "ORDER1", title: "Đơn thử", orderDate: "2026-11-30", status: "approved", commissionVnd: 40000 });
  context.processReconciliation();
  context.processReconciliation();
  assert.equal(tables.Orders.length, 1);
  assert.equal(context.dashboard_(user).available, 24000);
  assert.equal(context.dashboard_(other).available, 0);
  assert.equal(context.upsertOrder_(tables.Links, context.read_("Orders"), pending), "Giữ kết quả đã đối soát");
  const data = { amount: 10000, requestId: "f".repeat(32), bank: "Ngân hàng thử", holder: "Một Người", number: "00123456" };
  const first = context.withdraw_(user, data);
  assert.equal(first.available, 14000);
  assert.equal(first.withdrawals[0].last4, "3456");
  assert.equal(context.withdraw_(user, data).withdrawals.length, 1);
  const id = first.withdrawals[0].id;
  context.append_("Transfers", { withdrawalId: id, status: "rejected", bankReference: "" });
  context.processTransfers();
  assert.equal(context.dashboard_(user).available, 24000);
});

test("attendance earns one turn per Vietnam day, awards each tenth day, and keeps spins idempotent", () => {
  const { context, tables } = backend();
  const user = { id: "attendance-a", name: "Thử", email: "test@example.invalid" };
  const other = { id: "attendance-b" };
  let day = "2026-11-01";
  context.attendanceDay_ = () => day;
  tables["Phần thưởng"].push(
    { "Mã": "bonus", "Loại": "chuoi_10", "Tên phần thưởng": "Quà mốc", "Điểm": 25, "Bật": true },
    { "Mã": "spin-5", "Loại": "quay", "Tên phần thưởng": "Quà 5 điểm", "Điểm": 5, "Trọng số": 1, "Bật": true },
    { "Mã": "disabled", "Loại": "quay", "Tên phần thưởng": "Quà tắt", "Điểm": 1000, "Trọng số": 999, "Bật": false }
  );
  for (let n = 1; n <= 20; n++) {
    day = "2026-11-" + String(n).padStart(2, "0");
    const checked = context.checkIn_(user);
    assert.equal(checked.streak, n);
    assert.equal(checked.award?.points, n % 10 === 0 ? 25 : undefined);
    assert.equal(context.checkIn_(user).recorded, false);
    assert.equal(checked.available, n);
  }
  assert.equal(tables.Attendance.length, 20);
  assert.equal(context.viewAttendance_(user).points, 50);
  assert.equal(context.viewAttendance_(other).available, 0);
  assert.throws(() => context.spinAttendance_(other, "1".repeat(32)), error => error.code === "no_spin");
  const id = "f".repeat(32);
  const spin = context.spinAttendance_(user, id);
  assert.equal(spin.result.id, "spin-5");
  assert.equal(spin.points, 55);
  assert.equal(spin.available, 19);
  tables["Phần thưởng"][1]["Bật"] = false;
  assert.equal(context.spinAttendance_(user, id).result.name, "Quà 5 điểm");
  assert.equal(context.viewAttendance_(user).available, 19);
  assert.throws(() => context.spinAttendance_(user, "0".repeat(32)), error => error.code === "no_prizes");
  assert.equal(context.dashboard_(user).available, 0);
  day = "2026-11-22";
  assert.equal(context.viewAttendance_(user).streak, 0);
  assert.equal(context.checkIn_(user).streak, 1);
  assert.equal(context.viewAttendance_(user).available, 20);
});

test("new sessions use an opaque 30-day token stored only as a hash on the server", () => {
  const { context, tables } = backend();
  const before = Date.now();
  const { token } = context.newSession_("user");
  const [session] = tables.Sessions;
  assert.match(token, /^[a-f0-9]{64}$/);
  assert.notEqual(session.hash, token);
  assert.equal(session.hash, createHash("sha256").update(token).digest("hex"));
  assert.ok(session.expires >= before + 30 * 86400000 && session.expires <= Date.now() + 30 * 86400000);
});
