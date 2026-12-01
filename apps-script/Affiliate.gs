const MARKET_HOSTS = {
  shopee: ["shopee.vn", "www.shopee.vn", "s.shopee.vn", "vn.shp.ee", "shp.ee"],
  tiktok: ["tiktok.com", "www.tiktok.com", "shop.tiktok.com", "vt.tiktok.com", "vm.tiktok.com", "m.tiktok.com"]
};

function host_(url) {
  if (typeof url !== "string" || url.length > 2048 || /[\s\\]/.test(url)) return "";
  return url.match(/^https:\/\/([a-z0-9.-]+)(?=[/?#]|$)/i)?.[1].toLowerCase() || "";
}

function createAffiliate_(user, input) {
  const url = clean_(input, 12, 2048);
  const host = host_(url);
  const platform = Object.keys(MARKET_HOSTS).find(key => MARKET_HOSTS[key].includes(host));
  if (!platform) fail_("Link phải đến từ Shopee Việt Nam hoặc TikTok Shop.");
  throttle_("links:" + user.id, 24, 300);
  const tracking = "sht" + random_().slice(0, 24);
  let converted;
  if (platform === "shopee") {
    const result = shopeeQuery_("mutation { generateShortLink(input: { originUrl: " + JSON.stringify(url) +
      ", subIds: [" + JSON.stringify(tracking) + "] }) { shortLink longLink } }");
    const link = result.generateShortLink;
    converted = { url: link?.shortLink || link?.longLink };
  } else {
    converted = tiktokConvert_(url, tracking);
  }
  const partnerHosts = platform === "tiktok" ? prop_("TIKTOK_LINK_HOSTS").split(",").map(value => value.trim().toLowerCase()).filter(Boolean) : [];
  if (!MARKET_HOSTS[platform].concat(partnerHosts).includes(host_(converted.url))) fail_("Đối tác chưa trả về một link mua sắm hợp lệ.");
  locked_(() => append_("Links", { tracking, userId: user.id, platform, url, affiliateUrl: converted.url, createdAt: new Date().toISOString() }));
  const estimate = Number.isSafeInteger(converted.estimate) && converted.estimate >= 0 ? cashback_(converted.estimate) : null;
  return { url: converted.url, platform, tracking, estimate };
}

function shopeeQuery_(query) {
  const appId = prop_("SHOPEE_APP_ID");
  const secret = prop_("SHOPEE_SECRET");
  if (!appId || !secret) fail_("Kênh hoàn tiền Shopee đang chờ kết nối tài khoản Affiliate.");
  const timestamp = Math.floor(Date.now() / 1000);
  const body = JSON.stringify({ query });
  const signature = digest_(appId + timestamp + body + secret);
  const response = UrlFetchApp.fetch("https://open-api.affiliate.shopee.vn/graphql", {
    method: "post", contentType: "application/json", payload: body, muteHttpExceptions: true, followRedirects: false,
    headers: { Authorization: "SHA256 Credential=" + appId + ", Timestamp=" + timestamp + ", Signature=" + signature }
  });
  if (response.getResponseCode() !== 200) fail_("Shopee chưa phản hồi thành công. Vui lòng thử lại.");
  const reply = JSON.parse(response.getContentText());
  if (reply.errors?.length || !reply.data) fail_("Shopee chưa chấp nhận yêu cầu. Hãy kiểm tra quyền Affiliate hoặc link sản phẩm.");
  return reply.data;
}

function tiktokConvert_(url, tracking) {
  const endpoint = prop_("TIKTOK_PROVIDER_URL");
  const token = prop_("TIKTOK_PROVIDER_TOKEN");
  if (!host_(endpoint) || !token) fail_("Kênh TikTok Shop đang chờ kết nối đối tác cashback.");
  // This contract is for a conversion adapter for the merchant-approved campaign.
  const response = UrlFetchApp.fetch(endpoint, {
    method: "post", contentType: "application/json", payload: JSON.stringify({ url, tracking }),
    muteHttpExceptions: true, followRedirects: false, headers: { Authorization: "Bearer " + token }
  });
  if (response.getResponseCode() !== 200) fail_("Đối tác TikTok Shop chưa tạo được link. Vui lòng thử lại.");
  const result = JSON.parse(response.getContentText());
  return { url: result.url, estimate: result.estimatedCommissionVnd };
}

function cashback_(commission) {
  const raw = prop_("CASHBACK_PERCENT");
  const percentage = raw === "" ? 60 : Number(raw);
  if (!Number.isFinite(percentage) || percentage < 0 || percentage > 100) fail_("Tỷ lệ tiền hoàn chưa được cấu hình hợp lệ.");
  return Math.floor(commission * percentage / 100);
}

function syncShopeePending() {
  const timestamp = Math.floor(Date.now() / 1000);
  const rawOrders = [];
  let cursor = "";
  let complete = false;
  for (let page = 0; page < 30; page++) {
    const args = "purchaseTimeStart:" + (timestamp - 7 * 86400) + ", purchaseTimeEnd:" + timestamp +
      ", limit:100" + (cursor ? ", scrollId:" + JSON.stringify(cursor) : "");
    const query = "query { conversionReport(" + args + ") { nodes { purchaseTime utmContent orders { orderId orderStatus items { itemName itemTotalCommission } } } pageInfo { hasNextPage scrollId } } }";
    const report = shopeeQuery_(query).conversionReport;
    if (!report || !Array.isArray(report.nodes)) fail_("Shopee chưa trả về báo cáo đơn hàng hợp lệ.");
    for (const node of report.nodes) {
      const tracking = String(node.utmContent || "").match(/(?:^|[^a-z0-9])(sht[a-f0-9]{24})(?:$|[^a-z0-9])/i)?.[1]?.toLowerCase();
      if (!tracking) continue;
      for (const order of node.orders || []) {
        const stamp = new Date(Number(node.purchaseTime) * 1000);
        if (!Number.isFinite(stamp.valueOf()) || !order.orderId) continue;
        const status = { UNPAID: "ordered", PENDING: "pending", COMPLETED: "pending", CANCELLED: "rejected" }[order.orderStatus];
        if (!status) continue;
        const items = order.items || [];
        const amount = items.reduce((sum, item) => sum + (Math.max(0, Number(item.itemTotalCommission)) || 0), 0);
        rawOrders.push({ id: String(order.orderId), platform: "shopee", tracking, title: String(items[0]?.itemName || "Đơn Shopee").slice(0, 180), status, date: stamp.toISOString(), amount: status === "rejected" ? 0 : cashback_(amount), confirmed: false });
      }
    }
    if (!report.pageInfo?.hasNextPage) { complete = true; break; }
    if (!report.pageInfo.scrollId || report.pageInfo.scrollId === cursor) fail_("Shopee trả về con trỏ báo cáo không hợp lệ.");
    cursor = report.pageInfo.scrollId;
  }
  locked_(() => {
    const links = read_("Links");
    const orders = read_("Orders");
    for (const row of rawOrders) upsertOrder_(links, orders, row);
  });
  console.log("Đã xử lý " + rawOrders.length + " dòng báo cáo Shopee.");
  if (!complete) console.warn("Báo cáo vượt giới hạn của lượt đồng bộ. Cần kiểm tra và đối soát phần còn lại.");
}

function upsertOrder_(links, orders, row) {
  const link = links.find(item => item.tracking === row.tracking && item.platform === row.platform);
  if (!link) return "Không tìm thấy mã theo dõi";
  const key = row.platform + ":" + row.id;
  const value = { ...row, key, userId: link.userId };
  const previous = orders.find(item => item.key === key);
  if (previous && (previous.userId !== link.userId || previous.tracking !== row.tracking)) return "Đơn đã thuộc mã theo dõi khác";
  if (previous?.confirmed && !row.confirmed) return "Giữ kết quả đã đối soát";
  if (previous) {
    Object.assign(previous, changed_("Orders", previous, value));
  } else {
    append_("Orders", value);
    orders.push({ ...value, _row: sheet_("Orders").getLastRow() });
  }
  return "OK";
}

function processReconciliation() {
  locked_(() => {
    const links = read_("Links");
    const orders = read_("Orders");
    for (const row of read_("Reconciliation").filter(item => item.platform && item.imported !== "OK")) {
      const platform = String(row.platform).trim().toLowerCase();
      const id = String(row.orderId).trim();
      const tracking = String(row.tracking).trim();
      const status = String(row.status).trim().toLowerCase();
      const parsed = new Date(row.orderDate);
      const commission = Number(row.commissionVnd);
      if (!["shopee", "tiktok"].includes(platform) || !/^[a-zA-Z0-9_-]{2,100}$/.test(id) || !/^sht[a-f0-9]{24}$/.test(tracking) ||
        !["approved", "rejected", "pending", "ordered"].includes(status) || !Number.isFinite(parsed.valueOf()) ||
        row.commissionVnd === "" || !Number.isSafeInteger(commission) || commission < 0) {
        changed_("Reconciliation", row, { imported: "Dữ liệu chưa hợp lệ" });
        continue;
      }
      const confirmed = ["approved", "rejected"].includes(status);
      const result = upsertOrder_(links, orders, { id, platform, tracking, title: String(row.title || "Đơn mua sắm").slice(0, 180), status,
        date: parsed.toISOString(), amount: status === "rejected" ? 0 : cashback_(commission), confirmed });
      changed_("Reconciliation", row, { imported: result });
    }
  });
}

function processTransfers() {
  locked_(() => {
    const cashouts = read_("Cashouts");
    for (const row of read_("Transfers").filter(item => item.withdrawalId && item.imported !== "OK")) {
      const record = cashouts.find(item => item.id === row.withdrawalId);
      const status = String(row.status).trim().toLowerCase();
      const reference = String(row.bankReference).trim();
      if (!record || !["paid", "rejected"].includes(status) || status === "paid" && !reference) {
        changed_("Transfers", row, { imported: "Dữ liệu chưa hợp lệ" });
        continue;
      }
      if (record.status !== "pending" && (record.status !== status || String(record.reference) !== reference)) {
        changed_("Transfers", row, { imported: "Yêu cầu đã xử lý" });
        continue;
      }
      if (record.status === "pending") Object.assign(record, changed_("Cashouts", record, { status, reference }));
      changed_("Transfers", row, { imported: "OK" });
    }
  });
}

function installShopeeSync() {
  if (!prop_("SHOPEE_APP_ID") || !prop_("SHOPEE_SECRET")) fail_("Cần cấu hình tài khoản Shopee Affiliate trước.");
  if (ScriptApp.getProjectTriggers().some(trigger => trigger.getHandlerFunction() === "syncShopeePending")) return;
  ScriptApp.newTrigger("syncShopeePending").timeBased().everyHours(6).create();
}
