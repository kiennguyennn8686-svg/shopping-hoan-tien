const wheelColors = ["#ffc680", "#ff9362", "#ffe7a5", "#aee0d3", "#dcc9f8", "#ffc8ce"];
const pointsText = new Intl.NumberFormat("vi-VN");

function wheelSectors(prizes) {
  const total = prizes.reduce((sum, prize) => sum + prize.weight, 0);
  let edge = 0;
  return prizes.map((prize, index) => {
    const first = edge;
    edge += 360 * prize.weight / total;
    return { ...prize, first, last: edge, center: (first + edge) / 2, color: wheelColors[index % wheelColors.length] };
  });
}

function wheelGraphic(sectors, angle) {
  if (!sectors.length) return "";
  const colors = sectors.map(({ color, first, last }) => `${color} ${first}deg ${last}deg`).join(", ");
  const labels = sectors.map(({ first, last, center }, index) => last - first >= 13
    ? `<span class="wheel-number" style="--angle:${center}deg">${index + 1}</span>` : "").join("");
  return `<div class="wheel-stage" aria-hidden="true"><span class="wheel-pointer"></span><div class="prize-wheel" style="--sectors:conic-gradient(${colors});transform:rotate(${angle}deg)">${labels}<span class="wheel-center">✦</span></div></div>`;
}

export function attendanceContent({ data, error, busy, loading, result, angle }, { escape, formatDate, icon }) {
  if (!data) return `<section class="card attendance-card">${error
    ? `<p class="error" role="alert">${escape(error)}</p><button type="button" class="btn secondary" data-action="attendance-refresh">Thử lại</button>`
    : '<p class="wait-line" role="status"><span class="spinner"></span>Đang tải điểm danh…</p>'}</section>`;

  const { checkedIn, streak, target, available, points, prizes, bonus, history } = data;
  const progress = streak > 0 ? (streak - 1) % target + 1 : 0;
  const days = Array.from({ length: target }, (_, index) => {
    const filled = index < progress;
    return `<li class="${filled ? "completed" : ""}" aria-label="Ngày ${index + 1}${filled ? ", đã điểm danh" : ""}">${filled ? icon("check", 17) : index + 1}</li>`;
  }).join("");
  const sectors = wheelSectors(prizes);
  const rows = sectors.map((prize, index) =>
    `<li><span class="prize-dot" style="--prize-color:${prize.color}">${index + 1}</span><span>${escape(prize.name)}</span><small>${pointsText.format((prize.last - prize.first) / 3.6)}%</small></li>`).join("");
  const resultScore = result?.points ? `${pointsText.format(result.points)} điểm` : "";
  const earnedPrize = result
    ? `<p class="reward-result" role="status">${icon("gift", 19)} <strong>${escape(result.name)}</strong>${resultScore && result.name !== resultScore ? ` <span>· +${resultScore}</span>` : ""}</p>`
    : "";
  return `<section class="card attendance-card">
    <div class="attendance-heading"><div><h2>Điểm danh hằng ngày</h2><p class="hint">Điểm danh một lần mỗi ngày để nhận một lượt quay.</p></div><div class="attendance-points"><strong>${pointsText.format(points)}</strong><span>Điểm</span></div></div>
    <div class="row-between"><strong>Chuỗi ${pointsText.format(streak)} ngày</strong><span class="hint">${progress}/${target} ngày</span></div>
    <ol class="streak-days" aria-label="Tiến độ chuỗi 10 ngày">${days}</ol>
    <p class="hint">${bonus ? `Quà mỗi mốc ${target} ngày liên tiếp · ${escape(bonus.name)}${bonus.points ? ` · +${pointsText.format(bonus.points)} điểm` : ""}` : `Quà mốc ${target} ngày đang được cập nhật.`}</p>
    <button type="button" class="btn primary wide" data-action="attendance-check" ${checkedIn || busy || loading ? "disabled" : ""}>${icon(checkedIn ? "check" : "calendar")} ${checkedIn ? "Đã điểm danh hôm nay" : "Điểm danh hôm nay"}</button>
  </section>
  <section class="card attendance-card spin-card">
    <div class="row-between"><h2>Vòng quay may mắn</h2><strong class="turn-count">${pointsText.format(available)} lượt</strong></div>
    ${wheelGraphic(sectors, angle)}
    ${earnedPrize}
    <button type="button" class="btn primary wide" data-action="attendance-spin" ${!available || !sectors.length || busy || loading ? "disabled" : ""}>Quay ngay</button>
    ${!sectors.length ? '<p class="hint">Phần thưởng đang được cập nhật. Lượt quay đã nhận vẫn được giữ.</p>' :
      !available ? '<p class="hint">Điểm danh để nhận thêm lượt quay.</p>' : ""}
    ${rows ? `<details class="wheel-prizes"><summary>Phần thưởng và xác suất</summary><ol>${rows}</ol></details>` : ""}
  </section>
  <section class="card attendance-card"><h2>Lịch sử phần thưởng</h2>
    ${history.length ? `<ul class="reward-history">${history.map(row => `<li><div><strong>${escape(row.name)}</strong><small>${row.type === "bonus" ? "Thưởng chuỗi" : "Vòng quay"} · ${formatDate(row.date)}</small></div><span>${row.points ? `+${pointsText.format(row.points)} điểm` : "—"}</span></li>`).join("")}</ul>` :
      '<p class="hint">Chưa có kết quả điểm danh hoặc vòng quay để hiển thị.</p>'}
  </section>`;
}

export async function animateWheel(element, prizes, winner, from) {
  const sector = wheelSectors(prizes).find(prize => prize.id === winner);
  if (!sector) return 0;
  const target = 360 - sector.center;
  if (!element || matchMedia("(prefers-reduced-motion: reduce)").matches || typeof element.animate !== "function") return target;
  const finalAngle = from + 1800 + ((target - from + 360) % 360);
  const animation = element.animate([{ transform: `rotate(${from}deg)` }, { transform: `rotate(${finalAngle}deg)` }],
    { duration: 1350, easing: "cubic-bezier(.16,.8,.18,1)", fill: "forwards" });
  await animation.finished.catch(() => {});
  return target;
}
