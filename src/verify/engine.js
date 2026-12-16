// ATLAS Verify engine (CEO launch decision 2026-12-16): batch email +
// domain verification and public company enrichment, $0 on Workers.
//
// Honesty contract (do not weaken):
//   * No SMTP probe is performed (Workers cannot open SMTP sockets, and
//     probing third-party mail servers is not something we sell).
//     catch_all is therefore always "unknown".
//   * verdict "accept" means LOW OBSERVED RISK from syntax, bundled
//     lists, and live DNS — never guaranteed delivery. A mailbox can
//     still not exist behind a healthy domain.
//   * Upstream failure (DoH/RDAP/homepage timeout or error) yields
//     review/unknown, never reject: we do not punish an address for our
//     own lookup failing.
//   * Enrichment fields carry per-field provenance and honest nulls.
//     Nothing is inferred from a model; every value came from a public
//     source named in its provenance, or it is null.
//
// All network access goes through an injectable fetchFn so tests run
// fully mocked (no live network in tests).

import {
  FREE_PROVIDER_DOMAINS, DISPOSABLE_DOMAINS, ROLE_LOCALPARTS,
  TYPO_TARGET_DOMAINS, RESERVED_DOMAINS, RESERVED_SUFFIXES,
} from './lists.js';
import { isPrivateHost } from '../mcp/browser-policy.js';
import { fetchWikidataProfile, WIKIDATA_MAX_COMPANY_NAME_LENGTH } from './wikidata.js';

export const VERIFY_LIMITS = Object.freeze({
  preview_max_emails: 10,
  batch_max_emails: 100,
  // Workers subrequest budget: one DoH query per unique domain in a
  // batch, plus facilitator verify/settle. Beyond this many unique
  // domains the remaining addresses return review/domain_resolution_limit
  // instead of silently pretending they were checked.
  batch_max_unique_domains: 40,
  max_email_length: 254,
  max_domain_length: 253,
  max_company_name_length: WIKIDATA_MAX_COMPANY_NAME_LENGTH,
});

const DOH_ENDPOINTS = [
  'https://cloudflare-dns.com/dns-query',
  'https://dns.google/resolve',
];
const DOH_TIMEOUT_MS = 4000;
const RDAP_TIMEOUT_MS = 6000;
const HOMEPAGE_TIMEOUT_MS = 6000;
const HOMEPAGE_MAX_BYTES = 512_000;
const RDAP_MAX_BYTES = 262_144;
const MAX_REDIRECTS = 3;

export const VERDICT_MEANING = Object.freeze({
  accept: 'Low observed risk from syntax, lists, and live DNS. Not a delivery guarantee: no SMTP probe is performed and catch-all status is unknown.',
  review: 'Some evidence is missing, ambiguous, or risky. A human or a second check should decide before sending.',
  reject: 'Observed evidence says this address/domain cannot or should not receive mail (invalid syntax, reserved/disposable domain, or no mail route in DNS).',
});

// ---- Normalization + syntax ---------------------------------------------

export function normalizeDomain(raw) {
  if (typeof raw !== 'string') return null;
  let d = raw.trim().toLowerCase();
  if (d.startsWith('http://') || d.startsWith('https://')) {
    try { d = new URL(d).hostname; } catch { return null; }
  }
  d = d.replace(/\/.*$/, '').replace(/:\d+$/, '').replace(/\.$/, '');
  if (d.startsWith('www.')) d = d.slice(4);
  if (!d || d.length > VERIFY_LIMITS.max_domain_length) return null;
  // Punycode IDN via URL; also rejects spaces/underscores in most cases.
  let host;
  try { host = new URL('https://' + d).hostname; } catch { return null; }
  if (!host || host !== d && !/^xn--/.test(host) && /[^\x00-\x7f]/.test(d) === false) {
    // URL rewrote something unexpected (e.g. stripped characters): only
    // accept the rewrite for genuine IDN input.
    if (host !== d) return null;
  }
  if (!isValidDomainSyntax(host)) return null;
  return host;
}

export function isValidDomainSyntax(domain) {
  if (!domain || domain.length > 253 || !domain.includes('.')) return false;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(domain)) return false; // IP literal, not a domain
  const labels = domain.split('.');
  for (const label of labels) {
    if (!label || label.length > 63) return false;
    if (!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label)) return false;
  }
  const tld = labels[labels.length - 1];
  if (!/^[a-z]{2,}$/.test(tld) && !/^xn--[a-z0-9-]{2,}$/.test(tld)) return false;
  return true;
}

export function isReservedDomain(domain) {
  if (!domain) return true;
  if (RESERVED_DOMAINS.has(domain)) return true;
  if (domain === 'localhost') return true;
  return RESERVED_SUFFIXES.some((s) => domain.endsWith(s));
}

// Returns { ok, email, local, domain, reasons[] } — reasons are stable
// machine codes, safe to show customers.
export function parseEmail(raw) {
  const reasons = [];
  if (typeof raw !== 'string') return { ok: false, email: null, local: null, domain: null, reasons: ['not_a_string'] };
  const email = raw.trim();
  if (!email) return { ok: false, email, local: null, domain: null, reasons: ['empty'] };
  if (email.length > VERIFY_LIMITS.max_email_length) reasons.push('too_long');
  if (/\s/.test(email)) reasons.push('contains_whitespace');
  const atCount = (email.match(/@/g) || []).length;
  if (atCount !== 1) {
    reasons.push(atCount === 0 ? 'missing_at' : 'multiple_at');
    return { ok: false, email, local: null, domain: null, reasons };
  }
  const [localRaw, domainRaw] = email.split('@');
  const local = localRaw.toLowerCase();
  if (!local) reasons.push('empty_local');
  if (local.length > 64) reasons.push('local_too_long');
  if (local.startsWith('"')) reasons.push('quoted_local_unsupported');
  else if (local && !/^[a-z0-9!#$%&'*+/=?^_`{|}~.-]+$/.test(local)) reasons.push('invalid_local_characters');
  if (local.startsWith('.') || local.endsWith('.')) reasons.push('local_dot_edge');
  if (local.includes('..')) reasons.push('local_consecutive_dots');
  let domain = null;
  const domainLower = String(domainRaw || '').trim().toLowerCase().replace(/\.$/, '');
  if (!domainLower) reasons.push('empty_domain');
  else if (/^\[.*\]$/.test(domainLower) || /^\d+\.\d+\.\d+\.\d+$/.test(domainLower)) reasons.push('ip_literal_unsupported');
  else {
    domain = normalizeDomain(domainLower);
    if (!domain) reasons.push('invalid_domain_syntax');
  }
  return { ok: reasons.length === 0, email: domain ? local + '@' + domain : email.toLowerCase(), local, domain, reasons };
}

// ---- Typo suggestion ------------------------------------------------------

function levenshtein(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 99;
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 0; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
  }
  return dp[a.length][b.length];
}

export function typoSuggestion(domain) {
  if (!domain || TYPO_TARGET_DOMAINS.includes(domain)) return null;
  if (FREE_PROVIDER_DOMAINS.has(domain) || DISPOSABLE_DOMAINS.has(domain)) return null;
  let best = null;
  for (const target of TYPO_TARGET_DOMAINS) {
    const d = levenshtein(domain, target);
    const threshold = target.length <= 8 ? 1 : 2;
    if (d >= 1 && d <= threshold && (!best || d < best.distance)) {
      best = { suggestion: target, distance: d };
    }
  }
  return best ? best.suggestion : null;
}

// ---- DNS over HTTPS --------------------------------------------------------

async function dohQuery(fetchFn, name, type) {
  let lastError = null;
  for (const endpoint of DOH_ENDPOINTS) {
    try {
      const url = endpoint + '?name=' + encodeURIComponent(name) + '&type=' + type;
      const res = await fetchFn(url, {
        headers: { accept: 'application/dns-json' },
        signal: AbortSignal.timeout(DOH_TIMEOUT_MS),
      });
      if (!res.ok) { lastError = new Error('DOH_HTTP_' + res.status); continue; }
      const data = await res.json();
      return {
        ok: true,
        status: Number(data.Status ?? -1), // 0 NOERROR, 3 NXDOMAIN
        ad: data.AD === true,
        answers: Array.isArray(data.Answer) ? data.Answer : [],
        source: endpoint.includes('cloudflare') ? 'cloudflare_doh' : 'google_doh',
      };
    } catch (e) {
      lastError = e;
    }
  }
  return { ok: false, status: null, ad: false, answers: [], error: String(lastError?.name || lastError?.message || 'DOH_UNAVAILABLE') };
}

const TYPE = { A: 1, CNAME: 5, MX: 15, TXT: 16, AAAA: 28 };

function txtRecords(answers) {
  return answers
    .filter((a) => Number(a.type) === TYPE.TXT)
    .map((a) => String(a.data || '').replace(/^"|"$/g, '').replace(/"\s+"/g, ''));
}

export async function lookupMailDns(fetchFn, domain, { auth = false, addresses = false } = {}) {
  const [mx, txt, dmarc, a, aaaa] = await Promise.all([
    dohQuery(fetchFn, domain, 'MX'),
    auth ? dohQuery(fetchFn, domain, 'TXT') : Promise.resolve(null),
    auth ? dohQuery(fetchFn, '_dmarc.' + domain, 'TXT') : Promise.resolve(null),
    addresses ? dohQuery(fetchFn, domain, 'A') : Promise.resolve(null),
    addresses ? dohQuery(fetchFn, domain, 'AAAA') : Promise.resolve(null),
  ]);

  const out = {
    domain,
    dns_status: 'unknown', // ok | nxdomain | unknown
    mx: { status: 'unknown', hosts: [], null_mx: false },
    spf: null,
    dmarc: null,
    addresses: null,
    dnssec_ad: mx.ok ? mx.ad : null,
    source: mx.ok ? mx.source : null,
  };

  if (!mx.ok) return out; // upstream failure -> unknown, never reject
  if (mx.status === 3) {
    out.dns_status = 'nxdomain';
    out.mx = { status: 'nxdomain', hosts: [], null_mx: false };
  } else if (mx.status === 0) {
    out.dns_status = 'ok';
    const hosts = mx.answers
      .filter((ans) => Number(ans.type) === TYPE.MX)
      .map((ans) => {
        const m = /^(\d+)\s+(\S+)$/.exec(String(ans.data || '').trim());
        return m ? { priority: Number(m[1]), host: m[2].replace(/\.$/, '').toLowerCase() } : null;
      })
      .filter(Boolean)
      .sort((x, y) => x.priority - y.priority);
    const nullMx = hosts.length === 1 && hosts[0].priority === 0 && (hosts[0].host === '.' || hosts[0].host === '');
    out.mx = {
      status: nullMx ? 'null_mx' : hosts.length ? 'present' : 'absent',
      hosts: nullMx ? [] : hosts.slice(0, 10),
      null_mx: nullMx,
    };
  } else {
    out.dns_status = 'unknown'; // SERVFAIL etc: not evidence against the domain
  }

  if (auth) {
    out.spf = parseSpf(txt);
    out.dmarc = parseDmarc(dmarc);
  }
  if (addresses) {
    const collect = (r, type) => (r && r.ok
      ? r.answers.filter((ans) => Number(ans.type) === type).map((ans) => String(ans.data)).slice(0, 8)
      : null);
    out.addresses = { a: collect(a, TYPE.A), aaaa: collect(aaaa, TYPE.AAAA) };
  }
  // Implicit-MX fallback (RFC 5321): no MX but an A record can still
  // receive mail. Only checked when MX is absent and caller asked.
  if (out.mx.status === 'absent' && !addresses) {
    const aOnly = await dohQuery(fetchFn, domain, 'A');
    out.addresses = {
      a: aOnly.ok ? aOnly.answers.filter((ans) => Number(ans.type) === TYPE.A).map((ans) => String(ans.data)).slice(0, 8) : null,
      aaaa: null,
    };
  }
  return out;
}

function parseSpf(txt) {
  if (!txt || !txt.ok) return { status: 'unknown', record: null, policy: null };
  if (txt.status === 3) return { status: 'absent', record: null, policy: null };
  const records = txtRecords(txt.answers).filter((r) => /^v=spf1(\s|$)/i.test(r));
  if (!records.length) return { status: 'absent', record: null, policy: null };
  const record = records[0].slice(0, 512);
  const all = /(?:^|\s)([-+~?])all(?:\s|$)/.exec(record);
  const policy = records.length > 1 ? 'multiple_records_invalid'
    : all ? { '-': 'hardfail', '~': 'softfail', '?': 'neutral', '+': 'pass_all_unsafe' }[all[1]]
    : 'no_all_mechanism';
  return { status: 'present', record, policy, record_count: records.length };
}

function parseDmarc(dmarc) {
  if (!dmarc || !dmarc.ok) return { status: 'unknown', record: null, policy: null };
  if (dmarc.status === 3) return { status: 'absent', record: null, policy: null };
  const records = txtRecords(dmarc.answers).filter((r) => /^v=DMARC1(\s|;|$)/i.test(r));
  if (!records.length) return { status: 'absent', record: null, policy: null };
  const record = records[0].slice(0, 512);
  const p = /(?:^|;)\s*p\s*=\s*(none|quarantine|reject)/i.exec(record);
  const pct = /(?:^|;)\s*pct\s*=\s*(\d{1,3})/i.exec(record);
  return {
    status: 'present',
    record,
    policy: p ? p[1].toLowerCase() : 'missing_p_tag_invalid',
    pct: pct ? Math.min(100, Number(pct[1])) : 100,
  };
}

// ---- RDAP -------------------------------------------------------------------

async function readBodyCapped(res, maxBytes) {
  if (!res.body || typeof res.body.getReader !== 'function') {
    const text = await res.text();
    return text.slice(0, maxBytes);
  }
  const reader = res.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    while (size <= maxBytes) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      chunks.push(value);
      if (size > maxBytes) { try { await reader.cancel(); } catch { /* noop */ } break; }
    }
  } finally {
    try { reader.releaseLock(); } catch { /* noop */ }
  }
  const bytes = new Uint8Array(Math.min(size, maxBytes));
  let offset = 0;
  for (const chunk of chunks) {
    const take = Math.min(chunk.byteLength, bytes.length - offset);
    if (take <= 0) break;
    bytes.set(chunk.subarray(0, take), offset);
    offset += take;
  }
  return new TextDecoder().decode(bytes);
}

// SSRF-safe public fetch: http/https only, no credentials, no private /
// loopback / link-local / metadata literal hosts, manual redirects with
// the guard re-applied to every hop, size + time caps. DNS-rebinding to a
// private address cannot be pinned from a Worker; Cloudflare's fetch
// additionally refuses private destinations at the platform layer.
export function assertPublicHttpUrl(raw) {
  const u = new URL(String(raw || ''));
  if (!['http:', 'https:'].includes(u.protocol)) throw new Error('SSRF_SCHEME_BLOCKED');
  if (u.username || u.password) throw new Error('SSRF_CREDENTIALS_BLOCKED');
  if (u.port && !['80', '443'].includes(u.port)) throw new Error('SSRF_PORT_BLOCKED');
  const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (isPrivateHost(host)) throw new Error('SSRF_PRIVATE_HOST_BLOCKED');
  return u;
}

export async function fetchPublic(fetchFn, rawUrl, { timeoutMs = HOMEPAGE_TIMEOUT_MS, maxBytes = HOMEPAGE_MAX_BYTES, accept = '*/*' } = {}) {
  let url = assertPublicHttpUrl(rawUrl).toString();
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const res = await fetchFn(url, {
      method: 'GET',
      redirect: 'manual',
      headers: { accept, 'user-agent': 'ATLAS-Verify/1.0 (+https://atlas-worker.hosamhosaam5.workers.dev/llms.txt)' },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if ([301, 302, 303, 307, 308].includes(res.status)) {
      const location = res.headers.get('location');
      if (!location || hop === MAX_REDIRECTS) {
        return { ok: false, status: res.status, final_url: url, error: 'TOO_MANY_REDIRECTS', text: null, content_type: null };
      }
      url = assertPublicHttpUrl(new URL(location, url).toString()).toString();
      continue;
    }
    const text = res.ok ? await readBodyCapped(res, maxBytes) : null;
    return {
      ok: res.ok,
      status: res.status,
      final_url: url,
      error: res.ok ? null : 'HTTP_' + res.status,
      text,
      content_type: res.headers.get('content-type'),
    };
  }
  return { ok: false, status: null, final_url: url, error: 'TOO_MANY_REDIRECTS', text: null, content_type: null };
}

export async function lookupRdap(fetchFn, domain) {
  const unknown = { status: 'unknown', registered: null, registrar: null, created_at: null, expires_at: null, age_days: null, domain_status: [], nameservers: [], source: 'rdap.org' };
  let res;
  try {
    res = await fetchPublic(fetchFn, 'https://rdap.org/domain/' + encodeURIComponent(domain), {
      timeoutMs: RDAP_TIMEOUT_MS, maxBytes: RDAP_MAX_BYTES, accept: 'application/rdap+json, application/json',
    });
  } catch (e) {
    return { ...unknown, error: String(e?.name || 'RDAP_UNAVAILABLE') };
  }
  if (res.status === 404) return { ...unknown, status: 'not_registered', registered: false };
  if (!res.ok || !res.text) return { ...unknown, error: res.error || 'RDAP_UNAVAILABLE' };
  let data;
  try { data = JSON.parse(res.text); } catch { return { ...unknown, error: 'RDAP_INVALID_JSON' }; }
  const events = Array.isArray(data.events) ? data.events : [];
  const eventDate = (action) => {
    const e = events.find((x) => String(x.eventAction || '').toLowerCase() === action);
    return e?.eventDate ? String(e.eventDate) : null;
  };
  const created = eventDate('registration');
  const createdMs = created ? Date.parse(created) : NaN;
  let registrar = null;
  for (const entity of Array.isArray(data.entities) ? data.entities : []) {
    const roles = Array.isArray(entity.roles) ? entity.roles : [];
    if (!roles.includes('registrar')) continue;
    const vcard = Array.isArray(entity.vcardArray) ? entity.vcardArray[1] : null;
    if (Array.isArray(vcard)) {
      const fn = vcard.find((row) => Array.isArray(row) && row[0] === 'fn');
      if (fn) registrar = String(fn[3] || '').slice(0, 200) || null;
    }
    if (!registrar && entity.handle) registrar = String(entity.handle).slice(0, 200);
    break;
  }
  return {
    status: 'registered',
    registered: true,
    registrar,
    created_at: created,
    expires_at: eventDate('expiration'),
    age_days: Number.isFinite(createdMs) ? Math.max(0, Math.floor((Date.now() - createdMs) / 86_400_000)) : null,
    domain_status: (Array.isArray(data.status) ? data.status : []).map(String).slice(0, 12),
    nameservers: (Array.isArray(data.nameservers) ? data.nameservers : [])
      .map((n) => String(n.ldhName || '').toLowerCase()).filter(Boolean).slice(0, 8),
    source: 'rdap.org',
  };
}

// ---- Email verdict -----------------------------------------------------------

function baseChecks(parsed) {
  const domain = parsed.domain;
  const localBase = parsed.local ? parsed.local.split('+')[0] : null;
  return {
    syntax: { valid: parsed.ok, reasons: parsed.reasons },
    disposable_domain: domain ? DISPOSABLE_DOMAINS.has(domain) : null,
    free_provider: domain ? FREE_PROVIDER_DOMAINS.has(domain) : null,
    role_account: localBase ? ROLE_LOCALPARTS.has(localBase) : null,
    plus_addressing: parsed.local ? parsed.local.includes('+') : null,
    typo_suggestion: domain ? typoSuggestion(domain) : null,
    reserved_domain: domain ? isReservedDomain(domain) : null,
    mx: null,
    spf: null,
    dmarc: null,
    catch_all: 'unknown',
    smtp_probe: 'not_performed',
  };
}

function verdictFromChecks(checks, dns) {
  const reasons = [];
  let score = 100;
  if (!checks.syntax.valid) {
    return { verdict: 'reject', score: 0, reasons: ['syntax_invalid', ...checks.syntax.reasons] };
  }
  if (checks.reserved_domain) return { verdict: 'reject', score: 0, reasons: ['reserved_domain'] };
  if (checks.disposable_domain) return { verdict: 'reject', score: 5, reasons: ['disposable_domain'] };

  let hardReject = false;
  let needsReview = false;
  if (!dns || dns.dns_status === 'unknown' || dns.mx.status === 'unknown') {
    needsReview = true;
    reasons.push('dns_unknown_upstream');
    score = Math.min(score, 50);
  } else if (dns.dns_status === 'nxdomain' || dns.mx.status === 'nxdomain') {
    hardReject = true;
    reasons.push('domain_nxdomain');
    score = 0;
  } else if (dns.mx.null_mx) {
    hardReject = true;
    reasons.push('null_mx_no_mail_accepted');
    score = 0;
  } else if (dns.mx.status === 'absent') {
    const a = dns.addresses?.a;
    if (Array.isArray(a) && a.length) {
      needsReview = true;
      reasons.push('no_mx_implicit_a_fallback');
      score = Math.min(score, 45);
    } else if (Array.isArray(a)) {
      hardReject = true;
      reasons.push('no_mail_route_no_mx_no_a');
      score = 0;
    } else {
      needsReview = true;
      reasons.push('mx_absent_a_unknown');
      score = Math.min(score, 50);
    }
  } else {
    reasons.push('mx_present');
  }

  if (checks.typo_suggestion) {
    needsReview = true;
    reasons.push('possible_domain_typo');
    score = Math.min(score, 40);
  }
  if (checks.role_account) {
    needsReview = true;
    reasons.push('role_account');
    score -= 25;
  }
  if (checks.free_provider) {
    reasons.push('free_provider');
    score -= 10;
  }
  if (dns?.spf) {
    if (dns.spf.status === 'absent') { reasons.push('no_spf_record'); score -= 5; }
    else if (dns.spf.status === 'present') reasons.push('spf_present');
  }
  if (dns?.dmarc) {
    if (dns.dmarc.status === 'absent') { reasons.push('no_dmarc_record'); score -= 5; }
    else if (dns.dmarc.status === 'present') reasons.push('dmarc_' + (dns.dmarc.policy || 'present'));
  }

  score = Math.max(0, Math.min(100, score));
  const verdict = hardReject ? 'reject' : needsReview ? 'review' : 'accept';
  return { verdict, score, reasons };
}

function emailResult(parsed, checks, dns) {
  const { verdict, score, reasons } = verdictFromChecks(checks, dns);
  return {
    email: parsed.email,
    local: parsed.local,
    domain: parsed.domain,
    verdict,
    deliverability: verdict === 'accept' ? 'low_observed_risk'
      : verdict === 'reject' ? 'undeliverable_observed' : 'uncertain_review',
    score,
    reasons,
    checks: {
      ...checks,
      mx: dns ? { status: dns.mx.status, hosts: dns.mx.hosts, null_mx: dns.mx.null_mx } : null,
      spf: dns?.spf ?? null,
      dmarc: dns?.dmarc ?? null,
      dns_source: dns?.source ?? null,
    },
    verdict_meaning: VERDICT_MEANING[verdict],
  };
}

export async function verifyEmail(fetchFn, rawEmail, { auth = true } = {}) {
  const parsed = parseEmail(rawEmail);
  const checks = baseChecks(parsed);
  let dns = null;
  if (parsed.ok && !checks.reserved_domain && !checks.disposable_domain) {
    dns = await lookupMailDns(fetchFn, parsed.domain, { auth });
  }
  return emailResult(parsed, checks, dns);
}

async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return out;
}

export async function verifyEmailsBatch(fetchFn, rawEmails, { maxUniqueDomains = VERIFY_LIMITS.batch_max_unique_domains } = {}) {
  const parsedList = rawEmails.map((e) => parseEmail(e));
  // Dedupe domains needing DNS (valid syntax, not reserved/disposable).
  const domains = [];
  const seen = new Set();
  for (const parsed of parsedList) {
    if (!parsed.ok || !parsed.domain || seen.has(parsed.domain)) continue;
    if (isReservedDomain(parsed.domain) || DISPOSABLE_DOMAINS.has(parsed.domain)) continue;
    seen.add(parsed.domain);
    domains.push(parsed.domain);
  }
  const resolvable = domains.slice(0, maxUniqueDomains);
  const overLimit = new Set(domains.slice(maxUniqueDomains));
  const dnsByDomain = new Map();
  await mapLimit(resolvable, 8, async (domain) => {
    dnsByDomain.set(domain, await lookupMailDns(fetchFn, domain, { auth: false }));
  });

  const results = parsedList.map((parsed) => {
    const checks = baseChecks(parsed);
    if (parsed.domain && overLimit.has(parsed.domain)) {
      const result = emailResult(parsed, checks, null);
      result.verdict = 'review';
      result.deliverability = 'uncertain_review';
      result.score = Math.min(result.score, 50);
      result.reasons = ['domain_resolution_limit', ...result.reasons.filter((r) => r !== 'dns_unknown_upstream')];
      result.verdict_meaning = VERDICT_MEANING.review;
      return result;
    }
    return emailResult(parsed, checks, parsed.domain ? dnsByDomain.get(parsed.domain) || null : null);
  });

  const summary = { total: results.length, accept: 0, review: 0, reject: 0, unique_domains: domains.length, domains_resolved: resolvable.length, domains_over_limit: overLimit.size };
  for (const r of results) summary[r.verdict] += 1;
  return { results, summary };
}

// ---- Domain profile -----------------------------------------------------------

export async function verifyDomain(fetchFn, rawDomain) {
  const domain = normalizeDomain(rawDomain);
  if (!domain) return null;
  const reserved = isReservedDomain(domain);
  const [dns, rdap] = reserved
    ? [null, null]
    : await Promise.all([
        lookupMailDns(fetchFn, domain, { auth: true, addresses: true }),
        lookupRdap(fetchFn, domain),
      ]);

  const flags = [];
  let mailReadiness = 'review';
  if (reserved) { mailReadiness = 'reject'; flags.push('reserved_domain'); }
  else if (dns.dns_status === 'nxdomain') { mailReadiness = 'reject'; flags.push('domain_nxdomain'); }
  else if (dns.mx.null_mx) { mailReadiness = 'reject'; flags.push('null_mx_no_mail_accepted'); }
  else if (dns.mx.status === 'present') {
    mailReadiness = 'accept';
    flags.push('mx_present');
    if (dns.spf?.status === 'absent') flags.push('no_spf_record');
    if (dns.dmarc?.status === 'absent') flags.push('no_dmarc_record');
    if (dns.dmarc?.policy === 'none') flags.push('dmarc_monitoring_only');
    if (dns.spf?.policy === 'pass_all_unsafe') flags.push('spf_pass_all_unsafe');
  } else if (dns.mx.status === 'absent') {
    const hasA = Array.isArray(dns.addresses?.a) && dns.addresses.a.length > 0;
    mailReadiness = hasA ? 'review' : 'reject';
    flags.push(hasA ? 'no_mx_implicit_a_fallback' : 'no_mail_route_no_mx_no_a');
  } else {
    flags.push('dns_unknown_upstream');
  }
  if (rdap?.registered === false && mailReadiness === 'accept') {
    mailReadiness = 'review';
    flags.push('rdap_not_registered_but_dns_present');
  }
  if (rdap?.age_days !== null && rdap?.age_days !== undefined && rdap.age_days < 30) flags.push('newly_registered_under_30d');
  if (DISPOSABLE_DOMAINS.has(domain)) flags.push('disposable_domain');
  if (FREE_PROVIDER_DOMAINS.has(domain)) flags.push('free_provider_domain');

  return {
    domain,
    mail_readiness: mailReadiness,
    flags,
    dns: dns ? {
      status: dns.dns_status,
      mx: dns.mx,
      spf: dns.spf,
      dmarc: dns.dmarc,
      a: dns.addresses?.a ?? null,
      aaaa: dns.addresses?.aaaa ?? null,
      dnssec_ad: dns.dnssec_ad,
      source: dns.source,
    } : null,
    rdap,
    disposable_domain: DISPOSABLE_DOMAINS.has(domain),
    free_provider_domain: FREE_PROVIDER_DOMAINS.has(domain),
    typo_suggestion: typoSuggestion(domain),
    catch_all: 'unknown',
    smtp_probe: 'not_performed',
    verdict_meaning: VERDICT_MEANING[mailReadiness],
  };
}

// ---- Company enrichment (public sources only) --------------------------------

function decodeEntities(text) {
  return String(text || '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => {
      const code = Number(n);
      return code >= 32 && code < 0x110000 ? String.fromCodePoint(code) : '';
    })
    .replace(/\s+/g, ' ').trim();
}

function metaContent(html, key) {
  const patterns = [
    new RegExp('<meta[^>]+(?:property|name)\\s*=\\s*["\']' + key + '["\'][^>]+content\\s*=\\s*["\']([^"\']*)["\']', 'i'),
    new RegExp('<meta[^>]+content\\s*=\\s*["\']([^"\']*)["\'][^>]+(?:property|name)\\s*=\\s*["\']' + key + '["\']', 'i'),
  ];
  for (const pattern of patterns) {
    const m = pattern.exec(html);
    if (m && decodeEntities(m[1])) return decodeEntities(m[1]).slice(0, 500);
  }
  return null;
}

const SOCIAL_HOSTS = [
  ['linkedin', /(^|\.)linkedin\.com$/],
  ['twitter', /(^|\.)(twitter\.com|x\.com)$/],
  ['github', /(^|\.)github\.com$/],
  ['facebook', /(^|\.)facebook\.com$/],
  ['instagram', /(^|\.)instagram\.com$/],
  ['youtube', /(^|\.)(youtube\.com|youtu\.be)$/],
  ['crunchbase', /(^|\.)crunchbase\.com$/],
];

export function parseHomepage(html, finalUrl, domain) {
  const out = {
    title: null, site_name: null, description: null, logo_url: null,
    language: null, socials: {}, contact_emails: [], phone_numbers: [],
    json_ld_organization: null,
  };
  if (!html) return out;
  const title = /<title[^>]*>([^<]{1,300})<\/title>/i.exec(html);
  if (title) out.title = decodeEntities(title[1]).slice(0, 300) || null;
  out.site_name = metaContent(html, 'og:site_name');
  out.description = metaContent(html, 'og:description') || metaContent(html, 'description')
    || metaContent(html, 'twitter:description');
  const ogTitle = metaContent(html, 'og:title');
  if (!out.title && ogTitle) out.title = ogTitle;
  const ogImage = metaContent(html, 'og:image');
  if (ogImage) {
    try { out.logo_url = assertPublicHttpUrl(new URL(ogImage, finalUrl).toString()).toString(); } catch { out.logo_url = null; }
  }
  const lang = /<html[^>]+lang\s*=\s*["']([a-zA-Z-]{2,12})["']/i.exec(html);
  if (lang) out.language = lang[1].toLowerCase();

  // JSON-LD Organization (public structured data the site publishes).
  const ldBlocks = html.match(/<script[^>]+type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]{1,20000}?)<\/script>/gi) || [];
  for (const block of ldBlocks.slice(0, 5)) {
    const jsonText = block.replace(/^<script[^>]*>/i, '').replace(/<\/script>$/i, '');
    let parsed;
    try { parsed = JSON.parse(jsonText); } catch { continue; }
    const nodes = Array.isArray(parsed) ? parsed : [parsed, ...(Array.isArray(parsed?.['@graph']) ? parsed['@graph'] : [])];
    const org = nodes.find((n) => {
      const t = n?.['@type'];
      return t === 'Organization' || (Array.isArray(t) && t.includes('Organization'))
        || t === 'Corporation' || t === 'LocalBusiness';
    });
    if (org) {
      out.json_ld_organization = {
        name: typeof org.name === 'string' ? org.name.slice(0, 300) : null,
        description: typeof org.description === 'string' ? org.description.slice(0, 500) : null,
        logo: typeof org.logo === 'string' ? org.logo.slice(0, 1000)
          : typeof org.logo?.url === 'string' ? org.logo.url.slice(0, 1000) : null,
        same_as: (Array.isArray(org.sameAs) ? org.sameAs : []).filter((u) => typeof u === 'string').slice(0, 10),
        email: typeof org.email === 'string' ? org.email.slice(0, 254) : null,
        telephone: typeof org.telephone === 'string' ? org.telephone.slice(0, 40) : null,
      };
      break;
    }
  }

  const hrefs = [...html.matchAll(/href\s*=\s*["']([^"'\s]{1,1000})["']/gi)].map((m) => m[1]);
  for (const href of hrefs.slice(0, 500)) {
    if (/^mailto:/i.test(href)) {
      const email = decodeURIComponent(href.slice(7).split('?')[0]).trim().toLowerCase();
      const parsed = parseEmail(email);
      // Same-domain public contact addresses only: we enrich companies,
      // we do not harvest third-party personal addresses off a page.
      if (parsed.ok && parsed.domain === domain && !out.contact_emails.includes(parsed.email)
        && out.contact_emails.length < 5) out.contact_emails.push(parsed.email);
      continue;
    }
    if (/^tel:/i.test(href)) {
      const phone = href.slice(4).trim().slice(0, 40);
      if (/^[+0-9][0-9\s().-]{5,}$/.test(phone) && !out.phone_numbers.includes(phone)
        && out.phone_numbers.length < 3) out.phone_numbers.push(phone);
      continue;
    }
    let u;
    try { u = new URL(href, finalUrl); } catch { continue; }
    if (!['http:', 'https:'].includes(u.protocol)) continue;
    for (const [network, pattern] of SOCIAL_HOSTS) {
      if (pattern.test(u.hostname.toLowerCase()) && !out.socials[network]
        && u.pathname.length > 1) {
        out.socials[network] = u.toString().slice(0, 500);
      }
    }
  }
  return out;
}

function field(value, source, confidence) {
  return value === null || value === undefined || value === ''
    || (Array.isArray(value) && !value.length)
    || (typeof value === 'object' && !Array.isArray(value) && !Object.keys(value).length)
    ? { value: null, source: null, confidence: null }
    : { value, source, confidence };
}

// enrich_company (0.008 USDC): homepage/DNS/RDAP profile plus a
// source-attributed, explicitly unverified Wikidata block merged from
// data-enrich-qa-agent (2026-12-16, src/verify/wikidata.js). The
// Wikidata lookup uses the caller's optional company_name, else the
// homepage-extracted company name (JSON-LD Organization, else
// og:site_name — never the page title, which is rarely a bare name).
// No unique exact-label match or any Wikidata failure => wikidata:
// null; it never overrides homepage/RDAP fields and never throws
// after settlement.
export async function enrichCompany(fetchFn, rawDomain, { companyName = null } = {}) {
  const domain = normalizeDomain(rawDomain);
  if (!domain) return null;
  const reserved = isReservedDomain(domain);
  const [profile, homepage] = reserved
    ? [await verifyDomain(fetchFn, domain), null]
    : await Promise.all([
        verifyDomain(fetchFn, domain),
        (async () => {
          for (const scheme of ['https', 'http']) {
            try {
              const res = await fetchPublic(fetchFn, scheme + '://' + domain + '/', { accept: 'text/html,application/xhtml+xml' });
              if (res.ok && res.text) return res;
              if (res.status && res.status < 500) return res; // definitive HTTP answer
            } catch { /* try next scheme */ }
          }
          return null;
        })(),
      ]);

  const page = homepage?.ok ? parseHomepage(homepage.text, homepage.final_url, domain) : null;
  const org = page?.json_ld_organization || null;

  const socials = { ...(page?.socials || {}) };
  for (const url of org?.same_as || []) {
    try {
      const u = new URL(url);
      for (const [network, pattern] of SOCIAL_HOSTS) {
        if (pattern.test(u.hostname.toLowerCase()) && !socials[network]) socials[network] = url.slice(0, 500);
      }
    } catch { /* ignore malformed sameAs */ }
  }
  const contactEmails = [...(page?.contact_emails || [])];
  if (org?.email) {
    const parsed = parseEmail(org.email);
    if (parsed.ok && parsed.domain === domain && !contactEmails.includes(parsed.email)) contactEmails.push(parsed.email);
  }
  const phones = [...(page?.phone_numbers || [])];
  if (org?.telephone && !phones.includes(org.telephone)) phones.push(org.telephone);

  const name = org?.name
    ? field(org.name, 'homepage_json_ld', 'high')
    : page?.site_name
      ? field(page.site_name, 'homepage_og_site_name', 'medium')
      : page?.title
        ? field(page.title, 'homepage_title', 'low')
        : field(null);
  const description = org?.description
    ? field(org.description, 'homepage_json_ld', 'high')
    : page?.description
      ? field(page.description, 'homepage_meta_description', 'medium')
      : field(null);
  const logo = org?.logo
    ? field(org.logo, 'homepage_json_ld', 'high')
    : page?.logo_url
      ? field(page.logo_url, 'homepage_og_image', 'low')
      : field(null);

  const requestedName = typeof companyName === 'string' && companyName.trim()
    ? companyName.trim() : null;
  const homepageName = org?.name || page?.site_name || null;
  const wikidataQueryName = requestedName || homepageName;
  const wikidataQuerySource = requestedName
    ? 'request_company_name'
    : org?.name ? 'homepage_json_ld' : page?.site_name ? 'homepage_og_site_name' : null;
  let wikidata = null;
  if (wikidataQueryName && wikidataQueryName.length <= VERIFY_LIMITS.max_company_name_length) {
    try {
      const profile = await fetchWikidataProfile(wikidataQueryName, { fetchImpl: fetchFn });
      if (profile) wikidata = { ...profile, queried_name_source: wikidataQuerySource };
    } catch { wikidata = null; /* upstream failure => honest null block, paid call still delivers */ }
  }

  return {
    domain,
    company: {
      name,
      description,
      website: homepage?.ok
        ? field(homepage.final_url, 'homepage_fetch', 'high')
        : field(null),
      logo_url: logo,
      language: page?.language ? field(page.language, 'homepage_html_lang', 'medium') : field(null),
      socials: Object.keys(socials).length
        ? field(socials, org?.same_as?.length ? 'homepage_links_and_json_ld' : 'homepage_links', 'medium')
        : field(null),
      contact_emails: contactEmails.length
        ? field(contactEmails.slice(0, 5), 'homepage_public_contact_links', 'medium')
        : field(null),
      phone_numbers: phones.length
        ? field(phones.slice(0, 3), 'homepage_public_contact_links', 'medium')
        : field(null),
      registrar: profile.rdap?.registrar
        ? field(profile.rdap.registrar, 'rdap', 'high') : field(null),
      domain_created_at: profile.rdap?.created_at
        ? field(profile.rdap.created_at, 'rdap', 'high') : field(null),
      domain_age_days: profile.rdap?.age_days !== null && profile.rdap?.age_days !== undefined
        ? field(profile.rdap.age_days, 'rdap', 'high') : field(null),
    },
    mail_readiness: profile.mail_readiness,
    domain_flags: profile.flags,
    dns: profile.dns,
    rdap: profile.rdap,
    homepage: homepage
      ? { fetched: homepage.ok, http_status: homepage.status, final_url: homepage.final_url, error: homepage.error }
      : { fetched: false, http_status: null, final_url: null, error: reserved ? 'RESERVED_DOMAIN_NOT_FETCHED' : 'HOMEPAGE_UNREACHABLE' },
    wikidata,
    provenance_note: 'Every non-null field names its public source. Null means the public sources checked (homepage, DNS, RDAP) did not publish it — it is never guessed. The wikidata block (when non-null) is source-attributed and unverified (is_verified: false): an exact-label Wikidata match with per-field QID/property/reference provenance; it never overrides homepage/RDAP fields, and null means no unique exact-label organization match or the lookup failed.',
  };
}

// ---- Preview truncation --------------------------------------------------------

// Free preview: verdict + score + reason codes only. Evidence detail
// (MX hosts, SPF/DMARC records, RDAP, homepage fields) is the paid part.
export function truncateEmailResult(result) {
  return {
    email: result.email,
    verdict: result.verdict,
    score: result.score,
    reasons: result.reasons,
    typo_suggestion: result.checks.typo_suggestion,
    evidence: 'truncated_preview',
  };
}

export function truncateDomainProfile(profile) {
  return {
    domain: profile.domain,
    mail_readiness: profile.mail_readiness,
    flags: profile.flags,
    mx_present: profile.dns ? profile.dns.mx.status === 'present' : null,
    spf_present: profile.dns?.spf ? profile.dns.spf.status === 'present' : null,
    dmarc_present: profile.dns?.dmarc ? profile.dns.dmarc.status === 'present' : null,
    evidence: 'truncated_preview',
  };
}

// ---- Input validation (runs BEFORE any payment settlement) ---------------------
//
// Structural malformed input is never charged: wrong types, empty or
// oversized batches, and syntactically invalid single email/domain inputs
// are refused pre-settle. Inside a batch, individual invalid-syntax
// addresses are verdicts (that is the product), so only the batch shape
// is validated here.

export function validateVerifyInput(operationId, body) {
  const fail = (error, detail = {}) => ({ ok: false, error, ...detail });
  if (!body || typeof body !== 'object' || Array.isArray(body)) return fail('INVALID_JSON_BODY');
  if (operationId === 'verify_email') {
    if (typeof body.email !== 'string' || !body.email.trim()) return fail('EMAIL_REQUIRED');
    const parsed = parseEmail(body.email);
    if (!parsed.ok) {
      return fail('INVALID_EMAIL_SYNTAX', {
        message: 'Single-email verification is not charged for syntactically invalid input. Fix the address, or use the batch endpoint to get verdicts for a list that may contain invalid addresses.',
        reasons: parsed.reasons,
        typo_suggestion: parsed.domain ? typoSuggestion(parsed.domain) : null,
      });
    }
    return { ok: true, input: { email: parsed.email } };
  }
  if (operationId === 'verify_emails_batch') {
    if (!Array.isArray(body.emails)) return fail('EMAILS_ARRAY_REQUIRED');
    if (body.emails.length === 0) return fail('EMAILS_EMPTY');
    if (body.emails.length > VERIFY_LIMITS.batch_max_emails) {
      return fail('BATCH_TOO_LARGE', { max_emails: VERIFY_LIMITS.batch_max_emails, received: body.emails.length });
    }
    if (body.emails.some((e) => typeof e !== 'string' || e.length > VERIFY_LIMITS.max_email_length)) {
      return fail('EMAILS_MUST_BE_STRINGS', { max_email_length: VERIFY_LIMITS.max_email_length });
    }
    return { ok: true, input: { emails: body.emails } };
  }
  if (operationId === 'verify_domain' || operationId === 'enrich_company') {
    if (typeof body.domain !== 'string' || !body.domain.trim()) return fail('DOMAIN_REQUIRED');
    const domain = normalizeDomain(body.domain);
    if (!domain) {
      return fail('INVALID_DOMAIN_SYNTAX', {
        message: 'Not charged: the domain is not a syntactically valid public domain name.',
      });
    }
    if (operationId === 'verify_domain') return { ok: true, input: { domain } };
    // Optional company_name for the Wikidata exact-label lookup,
    // validated here, BEFORE settlement: malformed is never charged.
    let companyName = null;
    if (body.company_name !== undefined && body.company_name !== null) {
      if (typeof body.company_name !== 'string' || !body.company_name.trim()) {
        return fail('COMPANY_NAME_INVALID', {
          message: 'Not charged: company_name, when sent, must be a non-empty string.',
        });
      }
      if (body.company_name.trim().length > VERIFY_LIMITS.max_company_name_length) {
        return fail('COMPANY_NAME_TOO_LONG', {
          max_company_name_length: VERIFY_LIMITS.max_company_name_length,
          message: 'Not charged: company_name must be at most '
            + VERIFY_LIMITS.max_company_name_length + ' characters.',
        });
      }
      companyName = body.company_name.trim();
    }
    return { ok: true, input: { domain, company_name: companyName } };
  }
  if (operationId === 'preview') {
    const hasEmails = body.emails !== undefined;
    const hasDomain = body.domain !== undefined;
    if (hasEmails === hasDomain) return fail('PREVIEW_INPUT_REQUIRED', { message: 'Send exactly one of {emails:[...up to 10]} or {domain:"..."}.' });
    if (hasEmails) {
      if (!Array.isArray(body.emails) || body.emails.length === 0) return fail('EMAILS_ARRAY_REQUIRED');
      if (body.emails.length > VERIFY_LIMITS.preview_max_emails) {
        return fail('PREVIEW_TOO_LARGE', { max_emails: VERIFY_LIMITS.preview_max_emails, received: body.emails.length });
      }
      if (body.emails.some((e) => typeof e !== 'string' || e.length > VERIFY_LIMITS.max_email_length)) {
        return fail('EMAILS_MUST_BE_STRINGS');
      }
      return { ok: true, input: { emails: body.emails } };
    }
    const domain = normalizeDomain(body.domain);
    if (!domain) return fail('INVALID_DOMAIN_SYNTAX');
    return { ok: true, input: { domain } };
  }
  return fail('UNKNOWN_OPERATION');
}
