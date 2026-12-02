const localPreview = !globalThis.location || ["localhost", "127.0.0.1", "[::1]"].includes(globalThis.location.hostname);

export const config = Object.freeze({
  apiUrl: localPreview ? "" : "https://script.google.com/macros/s/AKfycbyTY8u58CYIkTwTtBpYgIpVhb_SDW3JteMXPmZigc0F4EDa4ikKappNjdSV0KCvToS7/exec",
  supportEmail: ""
});
