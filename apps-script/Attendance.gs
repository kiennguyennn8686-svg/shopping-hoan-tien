const ATTENDANCE_STREAK_TARGET = 10;
const ATTENDANCE_TIME_ZONE = "Asia/Ho_Chi_Minh";
const ATTENDANCE_DEFAULT_REWARDS = [
  ["chuoi-10", "chuoi_10", "Thưởng chuỗi 10 ngày", 50, "", true],
  ["diem-5", "quay", "5 điểm", 5, 30, true],
  ["diem-10", "quay", "10 điểm", 10, 25, true],
  ["diem-20", "quay", "20 điểm", 20, 15, true],
  ["diem-50", "quay", "50 điểm", 50, 8, true],
  ["diem-100", "quay", "100 điểm", 100, 2, true],
  ["lan-sau", "quay", "May mắn lần sau", 0, 20, true]
];

function setupAttendance() {
  const spreadsheetId = prop_("SPREADSHEET_ID");
  if (!spreadsheetId) throw new Error("Hãy chạy setup cho dự án trước.");
  const book = SpreadsheetApp.openById(spreadsheetId);
  locked_(() => prepareAttendanceSheets_(book));
  console.log(book.getUrl());
}

function prepareAttendanceSheets_(book) {
  const rewardSheet = book.getSheetByName("Phần thưởng") || book.insertSheet("Phần thưởng");
  if (!rewardSheet.getLastRow()) {
    const initial = [SCHEMA["Phần thưởng"], ...ATTENDANCE_DEFAULT_REWARDS];
    rewardSheet.getRange(1, 1, initial.length, initial[0].length).setValues(initial);
  }
  const prizes = prepareSheet_(book, "Phần thưởng", SCHEMA["Phần thưởng"]);
  const space = prizes.getMaxRows() - 1;
  prizes.getRange(2, 2, space, 1).setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(["quay", "chuoi_10"], true).setAllowInvalid(false).build());
  prizes.getRange(2, 6, space, 1).setDataValidation(SpreadsheetApp.newDataValidation().requireCheckbox().build());
  prizes.getRange(1, 1, 1, 6).setNotes([[
    "Dùng mã riêng cho mỗi phần thưởng.",
    "quay là quà vòng quay. chuoi_10 là quà khi đạt 10, 20, 30 ngày liên tục.",
    "Tên hiển thị trên web và lịch sử nhận thưởng.",
    "Điểm cộng vào tài khoản điểm danh. Quà hiện vật hoặc voucher có thể đặt 0 điểm và xử lý theo nhật ký.",
    "Chỉ dùng cho vòng quay. Xác suất của từng quà bằng trọng số chia cho tổng trọng số các quà đang bật.",
    "Bỏ chọn để ngừng sử dụng phần thưởng này."
  ]]);
  [140, 125, 225, 80, 98, 80].forEach((width, i) => prizes.setColumnWidth(i + 1, width));
  prepareSheet_(book, "Attendance", SCHEMA.Attendance);
}

function attendanceDay_(instant) {
  return Utilities.formatDate(instant, ATTENDANCE_TIME_ZONE, "yyyy-MM-dd");
}

function previousAttendanceDay_(day) {
  const midnight = Date.parse(day + "T00:00:00Z");
  return new Date(midnight - 86400000).toISOString().slice(0, 10);
}

function attendanceRows_(userId) {
  return read_("Attendance")
    .filter(row => row.userId === userId && /^\d{4}-\d{2}-\d{2}$/.test(row.day))
    .sort((a, b) => a.day.localeCompare(b.day));
}

function attendanceRewards_() {
  const prizes = [];
  const seen = new Set();
  let bonus = null;
  for (const row of read_("Phần thưởng")) {
    if (row["Bật"] !== true) continue;
    const id = String(row["Mã"]).trim().toLowerCase();
    const type = String(row["Loại"]).trim().toLowerCase();
    const name = String(row["Tên phần thưởng"]).trim();
    const points = Number(row["Điểm"]);
    const weight = Number(row["Trọng số"]);
    if (!/^[a-z0-9_-]{1,40}$/.test(id) || seen.has(id) || !name || name.length > 120 ||
      !Number.isSafeInteger(points) || points < 0 || points > 1000000000) continue;
    if (type === "chuoi_10" && !bonus) {
      bonus = { id, name, points };
      seen.add(id);
    } else if (type === "quay" && Number.isSafeInteger(weight) && weight > 0 && weight <= 1000000) {
      prizes.push({ id, name, points, weight });
      seen.add(id);
    }
  }
  return { bonus, prizes };
}

function attendanceView_(rows, rewards, day) {
  const last = rows[rows.length - 1];
  const checkedIn = last?.day === day;
  const streak = last && (checkedIn || last.day === previousAttendanceDay_(day)) ? Number(last.streak) || 0 : 0;
  const history = [];
  let points = 0;
  let available = 0;
  for (const row of rows) {
    if (!row.spinRequestId) available++;
    const bonusPoints = Number(row.bonusPoints) || 0;
    const spinPoints = Number(row.spinPoints) || 0;
    points += bonusPoints + spinPoints;
    if (row.bonusName) history.push({ type: "bonus", name: row.bonusName, points: bonusPoints, date: row.day });
    if (row.spinRequestId) history.push({ type: "spin", name: row.spinName, points: spinPoints, date: row.spunAt });
  }
  history.sort((a, b) => String(b.date).localeCompare(String(a.date)));
  return { day, checkedIn, streak, target: ATTENDANCE_STREAK_TARGET, available, points, ...rewards, history: history.slice(0, 12) };
}

function viewAttendance_(user) {
  return attendanceView_(attendanceRows_(user.id), attendanceRewards_(), attendanceDay_(new Date()));
}

function checkIn_(user) {
  return locked_(() => {
    const day = attendanceDay_(new Date());
    const rows = attendanceRows_(user.id);
    const rewards = attendanceRewards_();
    const last = rows[rows.length - 1];
    if (last?.day === day) return { ...attendanceView_(rows, rewards, day), recorded: false };
    const streak = last?.day === previousAttendanceDay_(day) ? Number(last.streak) + 1 : 1;
    const award = streak % ATTENDANCE_STREAK_TARGET === 0 ? rewards.bonus : null;
    const row = { userId: user.id, day, streak, bonusName: award?.name || "", bonusPoints: award?.points || 0 };
    append_("Attendance", row);
    rows.push(row);
    return { ...attendanceView_(rows, rewards, day), recorded: true, award };
  });
}

function pickAttendancePrize_(prizes, fraction) {
  const total = prizes.reduce((sum, prize) => sum + prize.weight, 0);
  let cursor = Math.floor(total * fraction);
  for (const prize of prizes) {
    if (cursor < prize.weight) return prize;
    cursor -= prize.weight;
  }
  return prizes[prizes.length - 1];
}

function spinAttendance_(user, requestId) {
  if (typeof requestId !== "string" || !/^[a-f0-9]{32}$/.test(requestId)) fail_("Mã lượt quay không hợp lệ.");
  return locked_(() => {
    const instant = new Date();
    const day = attendanceDay_(instant);
    const rows = attendanceRows_(user.id);
    const rewards = attendanceRewards_();
    const prior = rows.find(row => row.spinRequestId === requestId);
    if (prior) return { ...attendanceView_(rows, rewards, day), result: { id: prior.spinPrizeId, name: prior.spinName, points: Number(prior.spinPoints) } };
    const entry = rows.find(row => !row.spinRequestId);
    if (!entry) fail_("Bạn chưa có lượt quay. Hãy điểm danh để nhận một lượt.", "no_spin");
    if (!rewards.prizes.length) fail_("Vòng quay đang cập nhật phần thưởng. Lượt quay của bạn vẫn được giữ.", "no_prizes");
    const prize = pickAttendancePrize_(rewards.prizes, parseInt(random_().slice(0, 8), 16) / 4294967296);
    const change = { spinRequestId: requestId, spinPrizeId: prize.id, spinName: prize.name, spinPoints: prize.points, spunAt: instant.toISOString() };
    Object.assign(entry, changed_("Attendance", entry, change));
    return { ...attendanceView_(rows, rewards, day), result: { id: prize.id, name: prize.name, points: prize.points } };
  });
}
