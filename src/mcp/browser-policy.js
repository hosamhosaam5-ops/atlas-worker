// Shared SSRF host policy: public hosts only. Used by browser_control,
// agent webhooks, and ATLAS Verify homepage/RDAP fetching so every
// outbound-fetch surface applies the exact same guard.
export function isPrivateHost(rawHost) {
  const host = String(rawHost || "").toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (!host || host === "localhost" || host.endsWith(".localhost") ||
      host.endsWith(".local") || host.endsWith(".internal") ||
      host === "metadata.google.internal") {
    return true;
  }
  // IPv6 literals (contain ':'): loopback, unspecified, link-local,
  // unique-local, and IPv4-mapped private addresses.
  if (host.includes(":")) {
    return host === "::1" || host === "::" ||
      /^fe[89ab][0-9a-f]:/.test(host) || /^f[cd][0-9a-f]{2}:/.test(host) ||
      host.startsWith("::ffff:127.") || host.startsWith("::ffff:10.") ||
      host.startsWith("::ffff:169.254.") || host.startsWith("::ffff:192.168.") ||
      host.startsWith("::ffff:0:");
  }
  // IPv4 literals in non-public ranges.
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (m) {
    const [a, b] = [Number(m[1]), Number(m[2])];
    return a === 0 || a === 10 || a === 127 ||
      (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) ||
      (a === 198 && (b === 18 || b === 19)) || a >= 240;
  }
  return false;
}

export function validatePublicHttpsUrl(raw) {
  const u = new URL(String(raw || ""));
  if (u.protocol !== "https:") throw new Error("BROWSER_HTTPS_ONLY");
  if (u.username || u.password) throw new Error("BROWSER_URL_CREDENTIALS_FORBIDDEN");
  if (isPrivateHost(u.hostname)) {
    throw new Error("BROWSER_PRIVATE_HOST_BLOCKED");
  }
  return u.toString();
}

export function validateAction(action) {
  if (!action || typeof action !== "object" || Array.isArray(action)) throw new Error("BROWSER_INVALID_ACTION");
  const type = String(action.type || "");
  if (!["navigate", "click", "fill", "press", "select", "wait", "inspect"].includes(type)) throw new Error("BROWSER_ACTION_NOT_ALLOWED");
  if (type !== "wait" && type !== "inspect" && type !== "navigate" && !String(action.selector || "").trim()) throw new Error("BROWSER_SELECTOR_REQUIRED");
  if (type === "navigate") return { type, url: validatePublicHttpsUrl(action.url) };
  if (type === "fill") return { type, selector: String(action.selector).slice(0, 500), value: String(action.value ?? "").slice(0, 2000) };
  if (type === "press") return { type, selector: String(action.selector).slice(0, 500), key: String(action.key || "Enter").slice(0, 30) };
  if (type === "select") return { type, selector: String(action.selector).slice(0, 500), value: String(action.value ?? "").slice(0, 500) };
  if (type === "click") return { type, selector: String(action.selector).slice(0, 500) };
  if (type === "wait") return { type, ms: Math.min(3000, Math.max(0, Number(action.ms || 0))) };
  return { type };
}
