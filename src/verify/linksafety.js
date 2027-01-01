// link_safety — URL/file safety check before opening. Price: 0.002 USDC
// (competitors: scam-check 0.002, url_check 0.003, SafeFetch 0.005, URL Threat 0.01).
// Heuristic signals only: no malware scan, no blocklist guarantee, not a safety guarantee.
import { assertPublicHttpUrl, lookupRdap } from './engine.js';

const NOTE = 'Heuristic signals only: no malware scan was performed and no blocklist ' +
  'guarantee is made. This is not a safety guarantee — a "safe" verdict does not prove ' +
  'a link is harmless. Inputs are not stored.';
const SHORTENERS = new Set(['bit.ly', 't.co', 'tinyurl.com', 'rb.gy', 'cutt.ly', 'is.gd', 'ow.ly']);
const BAD_TLDS = new Set(['zip', 'mov', 'top', 'xyz', 'click', 'loan', 'work', 'rest', 'country', 'kim', 'gq', 'tk', 'ml', 'cf']);
const DOWNLOAD_EXTS = new Set(['exe', 'msi', 'dmg', 'apk', 'bat', 'scr', 'jar', 'ps1', 'zip', 'rar']);
const EXEC_EXTS = new Set(['exe', 'msi', 'dmg', 'apk', 'bat', 'scr', 'jar', 'ps1']);
const BRANDS = {
  paypal: ['paypal.com'], apple: ['apple.com', 'icloud.com'],
  google: ['google.com', 'youtube.com', 'gmail.com'],
  microsoft: ['microsoft.com', 'office.com', 'outlook.com', 'live.com', 'bing.com'],
  amazon: ['amazon.com'], meta: ['meta.com', 'facebook.com', 'instagram.com', 'whatsapp.com'],
  binance: ['binance.com'], coinbase: ['coinbase.com'],
};
const SECOND_LEVEL = new Set(['co.uk', 'org.uk', 'com.au', 'net.au', 'co.jp', 'com.br', 'co.nz', 'com.cn', 'co.in', 'co.kr', 'com.mx', 'co.za']);
const DOWNLOAD_TYPES = ['application/octet-stream', 'application/x-msdownload', 'application/x-executable',
  'application/x-msi', 'application/vnd.android.package-archive', 'application/java-archive',
  'application/zip', 'application/x-rar', 'application/x-7z-compressed'];

const isIp = (host) => /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(':');
function registrableDomain(host) {
  if (isIp(host)) return null;
  const labels = host.split('.').filter(Boolean);
  if (labels.length < 2) return host;
  const last2 = labels.slice(-2).join('.');
  return SECOND_LEVEL.has(last2) && labels.length >= 3 ? labels.slice(-3).join('.') : last2;
}
function header(res, name) {
  const h = res?.headers;
  if (!h) return null;
  if (typeof h.get === 'function') return h.get(name);
  return h[name] ?? h[name.toLowerCase()] ?? null;
}
const extOf = (u) => {
  const m = /\.([a-z0-9]{2,5})$/i.exec(u.pathname || '');
  return m ? m[1].toLowerCase() : null;
};

export function validateLinkSafetyInput(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, error: 'INVALID_INPUT', message: 'Provide an object like {"url":"https://example.com/page"}.' };
  }
  for (const key of Object.keys(body)) {
    if (key !== 'url') return { ok: false, error: 'UNKNOWN_FIELD', field: key, message: `Unknown field "${key}"; only "url" is accepted.` };
  }
  if (typeof body.url !== 'string' || !body.url.trim()) {
    return { ok: false, error: 'URL_REQUIRED', message: 'Provide a non-empty "url" string.' };
  }
  const raw = body.url.trim();
  if (raw.length > 4096) return { ok: false, error: 'URL_TOO_LONG', message: 'URL exceeds 4096 characters.' };
  let u;
  try { u = new URL(raw); } catch { return { ok: false, error: 'INVALID_URL', message: 'URL could not be parsed.' }; }
  if (!['http:', 'https:'].includes(u.protocol)) {
    return { ok: false, error: 'SSRF_SCHEME_BLOCKED', message: 'Only public http/https URLs are accepted.' };
  }
  // Credentials are flagged, never silently accepted and never fetched with:
  // detect them before assertPublicHttpUrl (which throws SSRF_CREDENTIALS_BLOCKED),
  // strip them for every fetch, and carry the flag into the report.
  const embedded = Boolean(u.username || u.password);
  const stripped = new URL(u.toString());
  stripped.username = ''; stripped.password = '';
  try {
    assertPublicHttpUrl(stripped.toString());
  } catch (e) {
    return { ok: false, error: String(e?.message || 'SSRF_BLOCKED'), message: 'URL is not a public http/https URL.' };
  }
  return {
    ok: true,
    input: {
      url: raw,
      fetch_url: stripped.toString(),
      embedded_credentials: embedded,
      flags: embedded ? ['embedded_credentials'] : [],
    },
  };
}

export async function linkSafety(fetchFn, input) {
  const raw = typeof input === 'string' ? input : input?.url;
  const v = validateLinkSafetyInput({ url: raw });
  if (!v.ok) return v;
  const { url, fetch_url, embedded_credentials } = v.input;
  const u = new URL(fetch_url);
  const original = new URL(url);
  const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const labels = host.split('.').filter(Boolean);
  const regDomain = registrableDomain(host);
  const tld = labels[labels.length - 1] || '';
  const checks = [];
  let score = 0;
  const add = (id, status, evidence, points = 0) => { checks.push({ id, status, evidence }); score += points; };

  if (u.protocol === 'https:') add('scheme_https', 'pass', 'URL uses HTTPS.');
  else add('scheme_https', 'warn', 'URL uses plain HTTP; traffic is unencrypted and can be altered in transit.', 20);

  if (embedded_credentials) {
    add('embedded_credentials', 'fail',
      'URL embeds credentials in user:pass@host form, which disguises the real host. Credentials were stripped before fetching and are never shown.', 35);
  } else add('embedded_credentials', 'pass', 'No embedded credentials in the URL.');

  if (embedded_credentials || url.includes('@')) {
    add('url_at_sign', 'warn', 'URL contains "@"; everything before the last "@" in the authority is not the host.', embedded_credentials ? 0 : 5);
  } else add('url_at_sign', 'pass', 'No "@" in the URL.');

  if (isIp(host)) add('ip_literal_host', 'fail', `Host is a raw IP address (${host}), not a domain name.`, 25);
  else add('ip_literal_host', 'pass', 'Host is a domain name, not a raw IP address.');

  if (labels.some((l) => l.startsWith('xn--'))) {
    add('punycode_host', 'warn', 'Host contains a punycode (xn--) label; internationalized names can imitate familiar brands.', 20);
  } else add('punycode_host', 'pass', 'No punycode (xn--) labels in the host.');

  const shortenerHost = [...SHORTENERS].find((s) => host === s || host.endsWith('.' + s));
  if (shortenerHost) add('url_shortener', 'warn', `Host is a known URL shortener (${shortenerHost}); the real destination is hidden until the redirect is followed.`, 20);
  else add('url_shortener', 'pass', 'Host is not a known URL shortener.');

  if (!isIp(host) && labels.length > 3) add('deep_subdomains', 'warn', `Host has ${labels.length} labels (${host}); deep subdomains can bury the real registrable domain (${regDomain}).`, 10);
  else add('deep_subdomains', 'pass', `Host has ${labels.length} label(s); registrable domain is ${regDomain || host}.`);

  if (BAD_TLDS.has(tld)) add('suspicious_tld', 'warn', `Top-level domain ".${tld}" is cheap/free and heavily abused for phishing and malware.`, 20);
  else add('suspicious_tld', 'pass', `Top-level domain ".${tld}" is not on the high-abuse list.`);

  // Brand lookalike: brand token in host (or in the deceptive username part)
  // while the registrable domain is not that brand's own domain.
  const tokens = (host + '.' + decodeURIComponent(original.username || '')).toLowerCase().split(/[.\-_]+/).filter(Boolean);
  let brandHit = null;
  for (const [brand, domains] of Object.entries(BRANDS)) {
    const mentioned = tokens.some((t) => t === brand ||
      (brand.length >= 6 && t.includes(brand)) ||
      (t.startsWith(brand) && /^(id|login|secure|verify|support|account|auth|wallet)$/.test(t.slice(brand.length))));
    if (!mentioned) continue;
    const regLabel = regDomain ? regDomain.split('.')[0] : '';
    if (domains.includes(regDomain) || regLabel === brand) continue;
    brandHit = brand; break;
  }
  if (brandHit) add('brand_lookalike', 'fail', `URL mentions "${brandHit}" but the registrable domain is ${regDomain || host}, not ${brandHit}'s own domain — a classic impersonation pattern.`, 35);
  else add('brand_lookalike', 'pass', 'No major brand name impersonated in the host.');

  if (url.length > 200) add('long_url', 'warn', `URL is ${url.length} characters (>200); long URLs can hide the real destination and payload.`, 10);
  else add('long_url', 'pass', `URL length is ${url.length} characters.`);

  const hyphens = (host.match(/-/g) || []).length;
  const digits = (host.match(/\d/g) || []).length;
  if (hyphens >= 3 || digits >= 4) add('host_hyphens_digits', 'warn', `Host contains ${hyphens} hyphen(s) and ${digits} digit(s); machine-generated phishing hosts often look like this.`, 10);
  else add('host_hyphens_digits', 'pass', `Host contains ${hyphens} hyphen(s) and ${digits} digit(s).`);

  // --- Redirect trace (manual, SSRF-guarded every hop, body never downloaded) ---
  const redirect_chain = [];
  let current = fetch_url, finalUrl = fetch_url, finalStatus = null, contentType = null;
  let fetchStatus = 'unknown', fetchError = null, crossHost = false, downgrade = false;
  let tooMany = false, blockedHop = null;
  for (let hop = 0; hop <= 5; hop++) {
    let res;
    try {
      assertPublicHttpUrl(current);
      res = await fetchFn(current, {
        method: 'GET', redirect: 'manual',
        headers: { accept: '*/*', 'user-agent': 'ATLAS-LinkSafety/1.0' },
        signal: AbortSignal.timeout(6000),
      });
    } catch (e) {
      const code = String(e?.message || e?.name || 'FETCH_FAILED');
      if (code.startsWith('SSRF_')) blockedHop = code; else fetchError = code.slice(0, 80);
      break;
    }
    finalUrl = current;
    finalStatus = res.status ?? null;
    contentType = header(res, 'content-type');
    redirect_chain.push({ url: current, status: finalStatus });
    try { await res.body?.cancel?.(); } catch { /* body intentionally not downloaded */ }
    const location = header(res, 'location');
    if (![301, 302, 303, 307, 308].includes(finalStatus) || !location) { fetchStatus = 'ok'; break; }
    if (hop === 5) { tooMany = true; fetchStatus = 'ok'; break; }
    let next;
    try { next = new URL(location, current); } catch { fetchError = 'INVALID_REDIRECT_LOCATION'; break; }
    if (next.hostname.toLowerCase() !== new URL(current).hostname.toLowerCase()) crossHost = true;
    if (new URL(current).protocol === 'https:' && next.protocol === 'http:') downgrade = true;
    if (next.username || next.password) { blockedHop = 'SSRF_CREDENTIALS_BLOCKED'; break; }
    try { assertPublicHttpUrl(next.toString()); } catch (e) { blockedHop = String(e?.message || 'SSRF_BLOCKED'); break; }
    current = next.toString();
  }
  if (blockedHop) fetchStatus = 'blocked';

  if (blockedHop) add('redirect_chain', 'fail', `Redirect chain reached a blocked target (${blockedHop}); tracing stopped and that target was not fetched.`, 25);
  else if (fetchStatus === 'unknown') {
    add('redirect_chain', 'unknown', `Could not fetch the URL (${fetchError || 'network error'}); redirect destination is unverified. A failed fetch is evidence, not proof of safety or danger.`, 10);
  } else if (redirect_chain.length <= 1) add('redirect_chain', 'pass', `No redirects; final status ${finalStatus}.`);
  else {
    const parts = [`${redirect_chain.length - 1} redirect hop(s) to ${finalUrl} (final status ${finalStatus}).`];
    let pts = 0;
    if (crossHost) { parts.push('Chain crosses to a different host.'); pts += 10; }
    if (downgrade) { parts.push('Chain downgrades HTTPS to HTTP.'); pts += 20; }
    if (tooMany) { parts.push('Chain exceeded 5 hops and was cut off.'); pts += 10; }
    add('redirect_chain', pts ? 'warn' : 'pass', parts.join(' '), pts);
  }
  if (fetchStatus === 'ok' && finalStatus >= 400) {
    add('fetch_status', 'warn', `Final HTTP status is ${finalStatus}; the page/file may be gone, blocked, or cloaked.`, 10);
  } else if (fetchStatus === 'ok') add('fetch_status', 'pass', `Final HTTP status is ${finalStatus}.`);
  else add('fetch_status', 'unknown', 'Fetch did not complete; live status is unknown.');

  // --- Download detection (extension of final URL, else initial; plus content-type) ---
  const finalExt = extOf(new URL(finalUrl));
  const initialExt = extOf(u);
  const extension = (finalExt && DOWNLOAD_EXTS.has(finalExt)) ? finalExt
    : (initialExt && DOWNLOAD_EXTS.has(initialExt)) ? initialExt : null;
  const typeIsDownload = Boolean(contentType && DOWNLOAD_TYPES.some((t) => contentType.toLowerCase().includes(t)));
  const isDownload = Boolean(extension || typeIsDownload);
  if (extension && EXEC_EXTS.has(extension)) {
    add('download_extension', 'fail', `URL points to a ".${extension}" file — an executable/installer. Only open it if you fully trust the source.`, 30);
  } else if (extension) {
    add('download_extension', 'warn', `URL points to a ".${extension}" archive, which can contain executables.`, 15);
  } else if (typeIsDownload) {
    add('download_extension', 'warn', `Server responded with download content-type "${contentType}" even though the URL has no download extension.`, 15);
  } else add('download_extension', 'pass', 'URL does not point to a known executable/archive download.');

  // --- Domain age via RDAP (unknown is unknown, never a failure) ---
  let domainAgeDays = null;
  if (!regDomain) {
    add('domain_age', 'unknown', 'No registrable domain (IP-literal host); RDAP age check not applicable.');
  } else {
    let rdap = null;
    try { rdap = await lookupRdap(fetchFn, regDomain); } catch { rdap = null; }
    if (rdap && Number.isFinite(rdap.age_days)) domainAgeDays = rdap.age_days;
    else if (rdap?.created_at && Number.isFinite(Date.parse(rdap.created_at))) {
      domainAgeDays = Math.max(0, Math.floor((Date.now() - Date.parse(rdap.created_at)) / 86_400_000));
    }
    if (domainAgeDays === null) {
      add('domain_age', 'unknown', `RDAP age for ${regDomain} is unknown (no registration date returned); treated as unknown, not as a failure.`);
    } else if (domainAgeDays < 30) {
      add('domain_age', 'fail', `Domain ${regDomain} is only ${domainAgeDays} day(s) old (<30); newly registered domains are a strong phishing/malware signal.`, 30);
    } else if (domainAgeDays < 180) {
      add('domain_age', 'warn', `Domain ${regDomain} is ${domainAgeDays} day(s) old (<180); relatively new domains deserve extra caution.`, 12);
    } else add('domain_age', 'pass', `Domain ${regDomain} is ${domainAgeDays} day(s) old.`);
  }

  const risk_score = Math.max(0, Math.min(100, Math.round(score)));
  const verdict = risk_score >= 50 ? 'avoid' : risk_score >= 20 ? 'caution' : 'safe';
  return {
    ok: true,
    url,
    final_url: finalUrl,
    verdict,
    risk_score,
    checks,
    flags: checks.filter((c) => c.status === 'warn' || c.status === 'fail').map((c) => c.id),
    redirect_chain,
    fetch_status: fetchStatus,
    final_status: finalStatus,
    content_type: contentType,
    domain_age_days: domainAgeDays,
    download: { is_download: isDownload, extension, content_type: contentType },
    note: NOTE,
  };
}

export function truncateLinkSafetyResult(result) {
  if (!result || result.ok !== true) {
    return {
      ok: false,
      error: result?.error || 'INVALID_URL',
      note: 'Free preview: no verdict for an invalid URL. The full link_safety check costs 0.002 USDC.',
    };
  }
  const rank = { fail: 0, warn: 1 };
  const flags = (result.checks || [])
    .filter((c) => c.status === 'fail' || c.status === 'warn')
    .sort((a, b) => rank[a.status] - rank[b.status])
    .slice(0, 5)
    .map((c) => c.id);
  return {
    ok: true,
    verdict: result.verdict,
    risk_score: result.risk_score,
    flags,
    final_url: result.final_url,
    note: 'Free preview only. Paid link_safety report (0.002 USDC) includes every check with ' +
      'evidence, the full redirect chain, domain age and download analysis. ' +
      'Heuristic signals only — not a safety guarantee.',
  };
}
