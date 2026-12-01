function providers_() {
  return {
    google: Boolean(prop_("GOOGLE_CLIENT_ID") && prop_("GOOGLE_CLIENT_SECRET")),
    apple: Boolean(prop_("APPLE_CLIENT_ID") && prop_("APPLE_CLIENT_SECRET"))
  };
}

const OAUTH_PROVIDERS = {
  google: { token: "https://oauth2.googleapis.com/token", issuer: "https://accounts.google.com", prefix: "GOOGLE" },
  apple: { token: "https://appleid.apple.com/auth/token", issuer: "https://appleid.apple.com", prefix: "APPLE" }
};

function oauthStart_(data) {
  const provider = data.provider;
  if (!Object.prototype.hasOwnProperty.call(OAUTH_PROVIDERS, provider) || !providers_()[provider]) fail_("Đăng nhập qua nhà cung cấp này chưa được cấu hình.");
  if (!/^[a-f0-9]{64}$/.test(data.verifier || "")) fail_("Phiên đăng nhập không hợp lệ.");
  const clientId = prop_(OAUTH_PROVIDERS[provider].prefix + "_CLIENT_ID");
  const redirectURI = siteUrl_();
  const nonce = random_();
  throttle_("oauth:" + provider, 90, 300);
  const state = locked_(() => createTicket_("oauth", provider + ":" + nonce, digest_(data.verifier), 15 * 60000));
  if (provider === "apple") return { clientId, redirectURI, nonce, state };
  const params = {
    client_id: clientId, redirect_uri: redirectURI, scope: "openid email profile",
    response_type: "code", state, nonce, prompt: "select_account",
    code_challenge: Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, data.verifier, Utilities.Charset.UTF_8)).replace(/=+$/, ""),
    code_challenge_method: "S256"
  };
  return { url: "https://accounts.google.com/o/oauth2/v2/auth?" + query_(params) };
}

function query_(params) {
  return Object.entries(params).map(([key, value]) => encodeURIComponent(key) + "=" + encodeURIComponent(value)).join("&");
}

function oauthFinish_(data) {
  if (!/^[a-f0-9]{64}$/.test(data.verifier || "")) fail_("Phiên đăng nhập không hợp lệ.");
  const code = clean_(data.code, 8, 2048);
  const ticket = locked_(() => consumeTicket_(data.state, "oauth", data.verifier));
  const [provider, nonce] = String(ticket.subject).split(":");
  if (!Object.prototype.hasOwnProperty.call(OAUTH_PROVIDERS, provider) || !providers_()[provider]) fail_("Đăng nhập qua nhà cung cấp này chưa được cấu hình.");
  const settings = OAUTH_PROVIDERS[provider];
  const clientId = prop_(settings.prefix + "_CLIENT_ID");
  const fields = {
    code, client_id: clientId, client_secret: prop_(settings.prefix + "_CLIENT_SECRET"),
    grant_type: "authorization_code", redirect_uri: siteUrl_()
  };
  if (provider === "google") fields.code_verifier = data.verifier;
  const response = UrlFetchApp.fetch(settings.token, {
    method: "post", contentType: "application/x-www-form-urlencoded", payload: query_(fields),
    followRedirects: false, muteHttpExceptions: true
  });
  if (response.getResponseCode() !== 200) fail_("Nhà cung cấp chưa xác nhận đăng nhập. Vui lòng thử lại.");
  // Accept the ID token only from our direct HTTPS code exchange with the provider.
  const token = JSON.parse(response.getContentText()).id_token;
  const payload = String(token || "").split(".")[1];
  if (!payload) fail_("Nhà cung cấp chưa trả về thông tin đăng nhập.");
  const padded = payload.padEnd(Math.ceil(payload.length / 4) * 4, "=");
  const claims = JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(padded)).getDataAsString("UTF-8"));
  const expectedIssuer = claims.iss === settings.issuer || provider === "google" && claims.iss === "accounts.google.com";
  if (!expectedIssuer || claims.aud !== clientId || claims.nonce !== nonce || !claims.sub || !(Number(claims.exp) * 1000 > Date.now())) fail_("Phiên đăng nhập không hợp lệ.");
  const providerKey = provider + ":" + digest_(claims.sub);
  return locked_(() => {
    const users = read_("Users");
    const existing = users.find(row => row.providerKey === providerKey && row.verified);
    if (existing) return newSession_(existing.id);
    if (claims.email_verified !== true && claims.email_verified !== "true") fail_("Nhà cung cấp chưa xác minh email của bạn.");
    const email = email_(claims.email);
    if (users.some(row => row.email === email)) fail_("Email đã có tài khoản. Vui lòng đăng nhập bằng cách đã đăng ký.");
    const name = String(claims.name || data.name || email.split("@")[0]).trim().slice(0, 65) || "Người mua";
    const user = { id: random_(), name, email, verified: true, providerKey };
    append_("Users", user);
    return newSession_(user.id);
  });
}
