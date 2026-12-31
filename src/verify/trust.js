// ATLAS Domain Trust Audit (cycle 122 product #4, founder-approved
// 2026-12-31): one-call domain/email-auth posture from PUBLIC sources
// only — DNS-over-HTTPS (MX/SPF/DMARC/DKIM common selectors), public
// RDAP, HTTPS response + security headers, and public CT logs for
// certificate expiry. Every finding carries evidence + source; failed
// lookups are honest "unknown", never invented or scored as failure
// of the domain. Posture check, not a deliverability guarantee.

import { normalizeDomain, isReservedDomain, lookupMailDns, lookupRdap, assertPublicHttpUrl } from './engine.js';

const DOH_ENDPOINTS = ['https://cloudflare-dns.com/dns-query', 'https://dns.google/resolve'];
const DKIM_SELECTORS = ['default', 'google', 'selector1', 'selector2', 'k1', 's1', 's2', 'mail', 'dkim', 'smtp', 'mandrill', 'sendgrid'];
const CACHE_TTL_MS = 60 * 60 * 1000;
const cache = new Map();

export function validateTrustInput(body) {
  const fail = (error, detail = {}) => ({ ok: false, error, ...detail });
  if (!body || typeof body !== 'object' || Array.isArray(body)) return fail('INVALID_JSON_BODY');
  const extra = Object.keys(body).filter((k) => k !== 'domain');
  if (extra.length) return fail('UNKNOWN_FIELDS', { fields: extra, message: 'Send {domain:"acme.com"}. Not charged.' });
  const domain = normalizeDomain(body.domain);
  if (!domain) return fail('INVALID_DOMAIN_SYNTAX', { message: 'Not charged: domain is not a syntactically valid public domain name.' });
  if (isReservedDomain(domain)) return fail('RESERVED_DOMAIN', { message: 'Not charged: reserved/local domains have no public trust posture to audit.' });
  return { ok: true, input: { domain } };
}

async function dohTxt(fetchFn, name) {
  for (const endpoint of DOH_ENDPOINTS) {
    try {
      const res = await fetchFn(endpoint + '?name=' + encodeURIComponent(name) + '&type=TXT', {
        headers: { accept: 'application/dns-json' },
        signal: AbortSignal.timeout(4000),
      });
      if (!res.ok) continue;
      const data = await res.json();
      const records = (Array.isArray(data.Answer) ? data.Answer : [])
        .filter((a) => Number(a.type) === 16)
        .map((a) => String(a.data || '').replace(/^"|"$/g, '').replace(/"\s+"/g, ''));
      return { ok: true, status: Number(data.Status ?? -1), records, source: endpoint.includes('cloudflare') ? 'cloudflare_doh' : 'google_doh' };
    } catch { /* try next endpoint */ }
  }
  return { ok: false, status: null, records: [], source: null };
}

async function lookupDkim(fetchFn, domain) {
  const results = await Promise.all(DKIM_SELECTORS.map(async (selector) => {
    const r = await dohTxt(fetchFn, selector + '._domainkey.' + domain);
    const record = r.records.find((x) => /v=DKIM1|k=rsa|p=[A-Za-z0-9+/=]{20,}/i.test(x)) || null;
    return { selector, found: !!record, lookup_ok: r.ok, record: record ? record.slice(0, 200) : null, source: r.source };
  }));
  const found = results.filter((r) => r.found);
  const anyOk = results.some((r) => r.lookup_ok);
  return {
    status: found.length ? 'present' : anyOk ? 'absent_common_selectors' : 'unknown',
    selectors_checked: DKIM_SELECTORS,
    selectors_found: found.map((r) => r.selector),
    records: found,
    note: 'Only common selectors are probed; a custom selector can exist without appearing here. Absent means "not found on common selectors", not proof DKIM is missing.',
  };
}

async function fetchHead(fetchFn, url) {
  // Manual redirects, SSRF guard per hop, headers captured, body not read.
  let current = assertPublicHttpUrl(url).toString();
  const chain = [];
  for (let hop = 0; hop <= 3; hop++) {
    let res;
    try {
      res = await fetchFn(current, {
        method: 'GET', redirect: 'manual',
        headers: { accept: 'text/html,*/*', 'user-agent': 'ATLAS-domain-trust/1.0 (+https://atlas-worker.hosamhosaam5.workers.dev/offer)' },
        signal: AbortSignal.timeout(6000),
      });
    } catch (e) {
      return { ok: false, status: null, final_url: current, chain, headers: {}, error: String(e?.name || 'FETCH_FAILED') };
    }
    chain.push({ url: current, status: res.status });
    if ([301, 302, 303, 307, 308].includes(res.status)) {
      const location = res.headers.get('location');
      if (!location || hop === 3) return { ok: false, status: res.status, final_url: current, chain, headers: {}, error: 'TOO_MANY_REDIRECTS' };
      try { current = assertPublicHttpUrl(new URL(location, current).toString()).toString(); }
      catch { return { ok: false, status: res.status, final_url: current, chain, headers: {}, error: 'REDIRECT_BLOCKED' }; }
      continue;
    }
    const headers = {};
    for (const name of ['strict-transport-security', 'content-security-policy', 'x-content-type-options', 'x-frame-options', 'referrer-policy', 'permissions-policy']) {
      const v = res.headers.get(name);
      if (v) headers[name] = String(v).slice(0, 300);
    }
    try { await res.body?.cancel?.(); } catch { /* noop */ }
    return { ok: res.ok, status: res.status, final_url: current, chain, headers, error: res.ok ? null : 'HTTP_' + res.status };
  }
  return { ok: false, status: null, final_url: current, chain, headers: {}, error: 'TOO_MANY_REDIRECTS' };
}

async function lookupCertificate(fetchFn, domain, now) {
  // Public CT logs via crt.sh: latest non-expired cert covering domain.
  try {
    const res = await fetchFn('https://crt.sh/?q=' + encodeURIComponent(domain) + '&output=json&exclude=expired', {
      headers: { accept: 'application/json', 'user-agent': 'ATLAS-domain-trust/1.0' },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return { status: 'unknown', source: 'crt.sh', error: 'HTTP_' + res.status };
    const text = await res.text();
    if (text.length > 4 * 1024 * 1024) return { status: 'unknown', source: 'crt.sh', error: 'RESPONSE_TOO_LARGE' };
    const rows = JSON.parse(text);
    if (!Array.isArray(rows) || !rows.length) return { status: 'no_ct_record', source: 'crt.sh', note: 'No unexpired certificate in CT logs for this exact name; the live site may still serve TLS under another name.' };
    const covers = rows.filter((r) => String(r.name_value || '').split('\n').some((n) => {
      const name = n.trim().toLowerCase();
      return name === domain || name === 'www.' + domain || name === '*.' + domain;
    }));
    const pool = covers.length ? covers : rows;
    const latest = pool.sort((a, b) => Date.parse(b.not_after || 0) - Date.parse(a.not_after || 0))[0];
    const expiresMs = Date.parse(latest.not_after || '');
    return {
      status: 'ct_record_found',
      source: 'crt.sh',
      issuer: String(latest.issuer_name || '').slice(0, 200) || null,
      not_before: latest.not_before || null,
      not_after: latest.not_after || null,
      days_until_expiry: Number.isFinite(expiresMs) ? Math.floor((expiresMs - now) / 86400000) : null,
      names: String(latest.name_value || '').split('\n').map((s) => s.trim()).filter(Boolean).slice(0, 10),
      note: 'CT log evidence for the latest unexpired certificate; not a live TLS handshake probe.',
    };
  } catch (e) {
    return { status: 'unknown', source: 'crt.sh', error: String(e?.name || 'CT_UNAVAILABLE') };
  }
}

function scoreAudit({ dns, dkim, https, http, cert, rdap }) {
  const parts = [];
  const add = (id, max, points, status, evidence, fix) => parts.push({ id, max_points: max, points, status, evidence, fix: fix || null });
  // MX 15
  if (dns.mx.status === 'present') add('mx', 15, 15, 'pass', dns.mx.hosts.map((h) => h.priority + ' ' + h.host).join(', '));
  else if (dns.mx.status === 'null_mx') add('mx', 15, 15, 'pass', 'Null MX: domain explicitly accepts no mail (valid posture for non-mail domains).');
  else if (dns.mx.status === 'absent') add('mx', 15, 0, 'fail', 'No MX records.', 'Publish MX records for your mail provider, or a Null MX (0 .) if the domain never receives mail.');
  else if (dns.mx.status === 'nxdomain') add('mx', 15, 0, 'fail', 'Domain does not resolve (NXDOMAIN).', 'Check the domain spelling/registration; DNS returns NXDOMAIN.');
  else add('mx', 15, null, 'unknown', 'MX lookup failed upstream.');
  // SPF 15
  const spf = dns.spf || { status: 'unknown' };
  if (spf.status === 'present' && spf.policy === 'hardfail') add('spf', 15, 15, 'pass', spf.record);
  else if (spf.status === 'present' && spf.policy === 'softfail') add('spf', 15, 11, 'warn', spf.record, 'Move SPF from ~all (softfail) to -all (hardfail) once all senders are listed.');
  else if (spf.status === 'present' && spf.policy === 'pass_all_unsafe') add('spf', 15, 0, 'fail', spf.record, 'SPF +all lets anyone send as you. Replace with your providers and -all.');
  else if (spf.status === 'present') add('spf', 15, 6, 'warn', spf.record, 'SPF present but policy is ' + spf.policy + '; publish one record ending in -all.');
  else if (spf.status === 'absent') add('spf', 15, 0, 'fail', 'No SPF record.', 'Publish a TXT SPF record listing every service that sends mail for this domain, ending in -all.');
  else add('spf', 15, null, 'unknown', 'SPF lookup failed upstream.');
  // DMARC 20
  const dmarc = dns.dmarc || { status: 'unknown' };
  if (dmarc.status === 'present' && dmarc.policy === 'reject') add('dmarc', 20, 20, 'pass', dmarc.record);
  else if (dmarc.status === 'present' && dmarc.policy === 'quarantine') add('dmarc', 20, 16, 'warn', dmarc.record, 'Move DMARC from p=quarantine to p=reject after monitoring reports.');
  else if (dmarc.status === 'present' && dmarc.policy === 'none') add('dmarc', 20, 8, 'warn', dmarc.record, 'DMARC p=none only monitors. Add rua reporting, then enforce quarantine/reject.');
  else if (dmarc.status === 'present') add('dmarc', 20, 4, 'warn', dmarc.record, 'DMARC record present but p tag missing/invalid; set p=none with rua, then enforce.');
  else if (dmarc.status === 'absent') add('dmarc', 20, 0, 'fail', 'No DMARC record at _dmarc.', 'Publish _dmarc TXT: v=DMARC1; p=none; rua=mailto:you@domain — then move to quarantine/reject.');
  else add('dmarc', 20, null, 'unknown', 'DMARC lookup failed upstream.');
  // DKIM 15
  if (dkim.status === 'present') add('dkim', 15, 15, 'pass', 'Selectors found: ' + dkim.selectors_found.join(', '));
  else if (dkim.status === 'absent_common_selectors') add('dkim', 15, 0, 'fail', 'No DKIM key on common selectors (' + DKIM_SELECTORS.join(', ') + ').', 'Enable DKIM signing in your mail provider and publish its selector TXT record. (Custom selectors are not visible to this check.)');
  else add('dkim', 15, null, 'unknown', 'DKIM selector lookups failed upstream.');
  // HTTPS/TLS 15
  const httpsOk = https.status !== null && https.status < 400;
  const redirectsToHttps = http.chain.some((h) => h.url.startsWith('https://')) || String(http.final_url || '').startsWith('https://');
  if (httpsOk && redirectsToHttps) add('https_tls', 15, 15, 'pass', 'HTTPS ' + https.status + '; HTTP redirects to HTTPS.');
  else if (httpsOk) add('https_tls', 15, 11, 'warn', 'HTTPS ' + https.status + ' but HTTP does not redirect to HTTPS.', 'Redirect all HTTP traffic to HTTPS (301) at the server/CDN.');
  else if (https.status !== null) add('https_tls', 15, 4, 'warn', 'HTTPS responded ' + https.status + '.', 'Check the TLS/site configuration; HTTPS should serve the site with a 2xx/3xx.');
  else add('https_tls', 15, null, 'unknown', 'HTTPS fetch failed: ' + (https.error || 'unknown') + '.');
  // Headers 10
  const h = https.headers || {};
  if (https.status === null) add('security_headers', 10, null, 'unknown', 'No HTTPS response to inspect headers.');
  else {
    let pts = 0; const present = [];
    if (h['strict-transport-security']) { pts += 4; present.push('HSTS'); }
    if (h['content-security-policy']) { pts += 3; present.push('CSP'); }
    if (h['x-content-type-options']) { pts += 1; present.push('X-Content-Type-Options'); }
    if (h['x-frame-options'] || /frame-ancestors/i.test(h['content-security-policy'] || '')) { pts += 1; present.push('frame protection'); }
    if (h['referrer-policy']) { pts += 1; present.push('Referrer-Policy'); }
    add('security_headers', 10, pts, pts >= 8 ? 'pass' : pts >= 4 ? 'warn' : 'fail',
      present.length ? 'Present: ' + present.join(', ') : 'None of HSTS/CSP/X-Content-Type-Options/frame protection/Referrer-Policy found.',
      pts >= 8 ? null : 'Add Strict-Transport-Security, Content-Security-Policy, X-Content-Type-Options: nosniff, frame protection, and Referrer-Policy headers.');
  }
  // RDAP age 10
  if (rdap.status === 'registered' && rdap.age_days !== null) {
    const pts = rdap.age_days >= 365 ? 10 : rdap.age_days >= 90 ? 7 : rdap.age_days >= 30 ? 4 : 1;
    add('domain_age', 10, pts, pts >= 7 ? 'pass' : 'warn',
      'Registered ' + (rdap.created_at || 'unknown date') + ' (' + rdap.age_days + ' days), registrar ' + (rdap.registrar || 'unknown') + ', expires ' + (rdap.expires_at || 'unknown') + '.',
      rdap.age_days < 90 ? 'Very new domains score low with receivers; warm up sending volume gradually.' : null);
  } else if (rdap.status === 'not_registered') add('domain_age', 10, 0, 'fail', 'RDAP says not registered.', 'Domain appears unregistered in RDAP.');
  else add('domain_age', 10, null, 'unknown', 'RDAP lookup unavailable.');
  const known = parts.filter((p) => p.points !== null);
  const maxKnown = known.reduce((s, p) => s + p.max_points, 0);
  const earned = known.reduce((s, p) => s + p.points, 0);
  const score = maxKnown ? Math.round((earned / maxKnown) * 100) : null;
  return {
    score,
    grade: score === null ? 'unknown' : score >= 85 ? 'strong' : score >= 65 ? 'fair' : score >= 40 ? 'weak' : 'poor',
    coverage: maxKnown + '/100 points checkable (' + known.length + '/' + parts.length + ' checks known; unknown checks excluded, not scored as failure)',
    breakdown: parts,
  };
}

export async function domainTrustAudit(fetchFn, input, { now = Date.now() } = {}) {
  const domain = input.domain;
  const hit = cache.get(domain);
  if (hit && now - hit.at < CACHE_TTL_MS) return { ...hit.result, cached: true };
  const [dns, dkim, https, http, cert, rdap] = await Promise.all([
    lookupMailDns(fetchFn, domain, { auth: true, addresses: true }),
    lookupDkim(fetchFn, domain),
    fetchHead(fetchFn, 'https://' + domain + '/'),
    fetchHead(fetchFn, 'http://' + domain + '/'),
    lookupCertificate(fetchFn, domain, now),
    lookupRdap(fetchFn, domain),
  ]);
  const scoring = scoreAudit({ dns, dkim, https, http, cert, rdap });
  const result = {
    domain,
    found: dns.dns_status !== 'nxdomain',
    fetched_at: new Date(now).toISOString(),
    score: scoring.score,
    grade: scoring.grade,
    coverage: scoring.coverage,
    breakdown: scoring.breakdown,
    fixes: scoring.breakdown.filter((p) => p.fix).map((p) => ({ check: p.id, status: p.status, fix: p.fix })),
    evidence: {
      dns: { status: dns.dns_status, source: dns.source, dnssec_ad: dns.dnssec_ad, mx: dns.mx, spf: dns.spf, dmarc: dns.dmarc, addresses: dns.addresses },
      dkim,
      https: { status: https.status, final_url: https.final_url, chain: https.chain, headers: https.headers, error: https.error },
      http: { status: http.status, final_url: http.final_url, chain: http.chain, error: http.error },
      certificate: cert,
      rdap,
    },
    note: 'Public-source posture audit (DoH DNS, RDAP, HTTPS headers, CT logs). DKIM checks common selectors only; certificate evidence is from CT logs, not a live handshake; unknown checks are excluded from the score, not counted as failures. This is not a deliverability or security guarantee.',
  };
  cache.set(domain, { at: now, result });
  return result;
}

export function truncateTrustResult(result) {
  return {
    domain: result.domain,
    found: result.found,
    fetched_at: result.fetched_at,
    score: result.score,
    grade: result.grade,
    coverage: result.coverage,
    checks: result.breakdown.map((p) => ({ id: p.id, status: p.status, points: p.points, max_points: p.max_points })),
    top_fixes: result.fixes.slice(0, 3),
    note: 'Free preview: score, grade, per-check status, and top 3 fixes. The paid domain_trust_audit operation (0.004 USDC/domain) adds full evidence: DNS records, DKIM selectors, HTTPS chain/headers, certificate CT record, and RDAP detail.',
  };
}
