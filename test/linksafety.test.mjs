// Standalone tests: node --test linksafety.test.mjs
// engine.js lives beside linksafety.js in production; here a loader hook swaps in a
// faithful stub (same contract: assertPublicHttpUrl throws SSRF_* codes, lookupRdap
// goes through fetchFn to rdap.org) so the test is deterministic with no network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

const ENGINE_STUB = `
export function assertPublicHttpUrl(raw) {
  const u = new URL(String(raw || ''));
  if (!['http:', 'https:'].includes(u.protocol)) throw new Error('SSRF_SCHEME_BLOCKED');
  if (u.username || u.password) throw new Error('SSRF_CREDENTIALS_BLOCKED');
  if (u.port && !['80', '443'].includes(u.port)) throw new Error('SSRF_PORT_BLOCKED');
  const host = u.hostname.toLowerCase().replace(/^\\[|\\]$/g, '');
  if (host === 'localhost' || host.endsWith('.local') || host === '::1' ||
      /^127\\./.test(host) || /^10\\./.test(host) || /^192\\.168\\./.test(host) ||
      /^172\\.(1[6-9]|2\\d|3[01])\\./.test(host) || /^169\\.254\\./.test(host)) {
    throw new Error('SSRF_PRIVATE_HOST_BLOCKED');
  }
  return u;
}
export async function lookupRdap(fetchFn, domain) {
  const unknown = { status: 'unknown', registered: null, created_at: null, age_days: null, source: 'rdap.org' };
  let res;
  try { res = await fetchFn('https://rdap.org/domain/' + encodeURIComponent(domain), { redirect: 'manual' }); }
  catch { return { ...unknown, error: 'RDAP_UNAVAILABLE' }; }
  if (!res.ok) return { ...unknown, error: 'RDAP_UNAVAILABLE' };
  let data;
  try { data = await res.json(); } catch { return { ...unknown, error: 'RDAP_INVALID_JSON' }; }
  const ev = (data.events || []).find((e) => String(e.eventAction || '').toLowerCase() === 'registration');
  const created = ev?.eventDate || null;
  const ms = created ? Date.parse(created) : NaN;
  return { status: 'registered', registered: true, created_at: created,
    age_days: Number.isFinite(ms) ? Math.max(0, Math.floor((Date.now() - ms) / 86400000)) : null, source: 'rdap.org' };
}
`;
const loader = `
const ENGINE = ${JSON.stringify(ENGINE_STUB)};
export async function resolve(specifier, context, next) {
  if (specifier === './engine.js' && (context.parentURL || '').includes('linksafety')) {
    return { url: 'data:text/javascript,' + encodeURIComponent(ENGINE), shortCircuit: true };
  }
  return next(specifier, context);
}`;
register('data:text/javascript,' + encodeURIComponent(loader));

const { validateLinkSafetyInput, linkSafety, truncateLinkSafetyResult } =
  await import('../src/verify/linksafety.js');

const daysAgo = (n) => new Date(Date.now() - n * 86_400_000).toISOString();
const calls = [];
function mockFetch(url, opts = {}) {
  const u = new URL(String(url));
  calls.push(String(url));
  if (u.hostname === 'rdap.org') {
    const domain = decodeURIComponent(u.pathname.split('/').pop());
    const created = domain.endsWith('.xyz') ? daysAgo(5)
      : domain === 'example.com' ? '1995-08-14T04:00:00Z' : '2010-01-01T00:00:00Z';
    return Promise.resolve(new Response(JSON.stringify({
      events: [{ eventAction: 'registration', eventDate: created }],
    }), { status: 200, headers: { 'content-type': 'application/rdap+json' } }));
  }
  if (u.hostname === 'bit.ly') {
    return Promise.resolve(new Response(null, { status: 301, headers: { location: 'https://example.com/landing' } }));
  }
  if (u.pathname === '/redir-private') {
    return Promise.resolve(new Response(null, { status: 302, headers: { location: 'http://127.0.0.1/admin' } }));
  }
  if (u.pathname.endsWith('.exe')) {
    return Promise.resolve(new Response('MZ', { status: 200, headers: { 'content-type': 'application/octet-stream' } }));
  }
  return Promise.resolve(new Response('<html>ok</html>', { status: 200, headers: { 'content-type': 'text/html' } }));
}
const check = (r, id) => r.checks.find((c) => c.id === id);

test('validation rejects unknown fields, bad schemes and private hosts', () => {
  assert.equal(validateLinkSafetyInput({ url: 'https://example.com', extra: 1 }).ok, false);
  assert.equal(validateLinkSafetyInput({}).ok, false);
  assert.equal(validateLinkSafetyInput({ url: 'ftp://example.com/x' }).ok, false);
  assert.equal(validateLinkSafetyInput({ url: 'http://127.0.0.1/admin' }).ok, false);
  assert.equal(validateLinkSafetyInput({ url: 'not a url' }).ok, false);
});

test('credential URLs are flagged, stripped for fetch, never fetched with credentials', async () => {
  const v = validateLinkSafetyInput({ url: 'http://paypal-secure-login.xyz@evil-example.xyz/login' });
  assert.equal(v.ok, true);
  assert.equal(v.input.embedded_credentials, true);
  assert.ok(v.input.flags.includes('embedded_credentials'));
  assert.ok(!v.input.fetch_url.includes('@'));

  calls.length = 0;
  const r = await linkSafety(mockFetch, v.input);
  assert.equal(r.ok, true);
  assert.equal(r.verdict, 'avoid');
  assert.ok(r.risk_score >= 50, `risk_score ${r.risk_score}`);
  assert.equal(check(r, 'embedded_credentials').status, 'fail');
  assert.equal(check(r, 'brand_lookalike').status, 'fail');
  assert.equal(check(r, 'suspicious_tld').status, 'warn');
  assert.equal(check(r, 'domain_age').status, 'fail'); // .xyz mock registered 5 days ago
  assert.ok(calls.every((c) => !c.includes('@')), `credentials leaked into a fetch: ${calls}`);
});

test('https://example.com is safe with old domain age', async () => {
  const r = await linkSafety(mockFetch, { url: 'https://example.com/' });
  assert.equal(r.ok, true);
  assert.equal(r.verdict, 'safe');
  assert.ok(r.risk_score < 20, `risk_score ${r.risk_score}`);
  assert.equal(r.final_url, 'https://example.com/');
  assert.equal(r.fetch_status, 'ok');
  assert.ok(r.domain_age_days > 3650);
  assert.equal(r.download.is_download, false);
  assert.match(r.note, /not a safety guarantee/);
  assert.match(r.note, /not stored/);
});

test('shortener is flagged and redirect chain is traced cross-host', async () => {
  const r = await linkSafety(mockFetch, { url: 'https://bit.ly/abc123' });
  assert.equal(r.ok, true);
  assert.equal(check(r, 'url_shortener').status, 'warn');
  assert.notEqual(r.verdict, 'safe');
  assert.equal(r.redirect_chain.length, 2);
  assert.equal(r.redirect_chain[0].status, 301);
  assert.equal(r.final_url, 'https://example.com/landing');
});

test('exe download is flagged', async () => {
  const r = await linkSafety(mockFetch, { url: 'https://example.com/setup.exe' });
  assert.equal(r.ok, true);
  assert.equal(r.download.is_download, true);
  assert.equal(r.download.extension, 'exe');
  assert.equal(check(r, 'download_extension').status, 'fail');
  assert.notEqual(r.verdict, 'safe');
});

test('plain http and brand lookalike host are flagged', async () => {
  const r = await linkSafety(mockFetch, { url: 'http://paypal-secure-login.example.xyz/verify' });
  assert.equal(check(r, 'scheme_https').status, 'warn');
  assert.equal(check(r, 'brand_lookalike').status, 'fail');
  assert.equal(r.verdict, 'avoid');
  const real = await linkSafety(mockFetch, { url: 'https://www.paypal.com/signin' });
  assert.equal(check(real, 'brand_lookalike').status, 'pass');
});

test('redirect to a private host is SSRF-blocked and not fetched', async () => {
  calls.length = 0;
  const r = await linkSafety(mockFetch, { url: 'https://example.com/redir-private' });
  assert.equal(r.ok, true);
  assert.equal(check(r, 'redirect_chain').status, 'fail');
  assert.ok(calls.every((c) => !c.includes('127.0.0.1')));
});

test('total fetch failure still returns a heuristic verdict with unknown fetch status', async () => {
  const dead = () => Promise.reject(new Error('network down'));
  const r = await linkSafety(dead, { url: 'https://example.com/page' });
  assert.equal(r.ok, true);
  assert.equal(r.fetch_status, 'unknown');
  assert.equal(r.domain_age_days, null);
  assert.equal(check(r, 'domain_age').status, 'unknown');
  assert.ok(['safe', 'caution', 'avoid'].includes(r.verdict));
});

test('truncate is a preview mentioning the paid 0.002 USDC report', async () => {
  const r = await linkSafety(mockFetch, { url: 'https://bit.ly/abc123' });
  const t = truncateLinkSafetyResult(r);
  assert.equal(t.ok, true);
  assert.equal(t.verdict, r.verdict);
  assert.equal(t.risk_score, r.risk_score);
  assert.ok(t.flags.includes('url_shortener'));
  assert.equal(t.final_url, 'https://example.com/landing');
  assert.match(t.note, /0\.002 USDC/);
});
