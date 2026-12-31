// ATLAS Website QA Audit (2025 top-10 gap #8): ATLAS cannot safely
// run a cloud browser or arbitrary code sandbox at $0, so this is NOT
// a browser. It is a fetch-based QA audit of one public page: status,
// HTTPS/redirects, security headers, title/meta/lang/viewport,
// heading structure, image alt coverage, same-origin link sample
// liveness, page weight and compression. No JS rendering; failed or
// robots-disallowed reads never charged.

import { fetchPublicHtml, extractMetadata } from './extract.js';
import { assertPublicHttpUrl } from './engine.js';

export function validateSiteQaInput(body) {
  const fail = (error, detail = {}) => ({ ok: false, error, ...detail });
  if (!body || typeof body !== 'object' || Array.isArray(body)) return fail('INVALID_JSON_BODY');
  const extra = Object.keys(body).filter((k) => !['url', 'domain'].includes(k));
  if (extra.length) return fail('UNKNOWN_FIELDS', { fields: extra, message: 'Send {url} or {domain}. Not charged.' });
  if (body.url !== undefined && body.domain !== undefined) return fail('SEND_ONE', { message: 'Send url or domain, not both. Not charged.' });
  const raw = body.url ?? (typeof body.domain === 'string' ? 'https://' + body.domain.trim() + '/' : null);
  if (!raw || typeof raw !== 'string' || raw.length > 2048) return fail('URL_REQUIRED', { message: 'Send {url:"https://..."} or {domain:"acme.com"}. Not charged.' });
  let url;
  try { url = assertPublicHttpUrl(raw); } catch (e) {
    return fail(String(e?.message || 'INVALID_URL'), { message: 'Only public http/https URLs on ports 80/443, without credentials. Not charged.' });
  }
  url.hash = '';
  return { ok: true, input: { url: url.toString() } };
}

async function checkLinks(fetchFn, html, baseUrl) {
  const hrefs = [...html.matchAll(/<a\b[^>]*href="([^"]+)"/gi)].map((m) => m[1]);
  const origin = new URL(baseUrl).origin;
  const sameOrigin = [...new Set(hrefs
    .map((h) => { try { return new URL(h, baseUrl).toString(); } catch { return null; } })
    .filter((u) => u && u.startsWith(origin) && !u.includes('#')))].slice(0, 10);
  const results = [];
  for (const link of sameOrigin) {
    try {
      const res = await fetchFn(link, { method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(5000) });
      try { await res.body?.cancel?.(); } catch { /* noop */ }
      results.push({ url: link, status: res.status, broken: res.status >= 400 });
    } catch {
      results.push({ url: link, status: null, broken: null });
    }
  }
  return results;
}

export async function siteQa(fetchFn, input) {
  const page = await fetchPublicHtml(fetchFn, input.url);
  if (!page.ok) return page;
  const html = page.html || '';
  const headers = page.headers || {};
  const meta = extractMetadata(html);
  const checks = [];
  const add = (id, status, points, max, evidence, fix) => checks.push({ id, status, points, max_points: max, evidence, ...(status !== 'pass' && fix ? { fix } : {}) });

  const isHttps = page.final_url.startsWith('https://');
  add('https', isHttps ? 'pass' : 'fail', isHttps ? 10 : 0, 10, page.final_url, 'Serve the site over HTTPS and redirect HTTP to it.');
  add('status_ok', page.status === 200 ? 'pass' : 'warn', page.status === 200 ? 10 : 5, 10, 'HTTP ' + page.status, 'Return 200 for the canonical page URL.');
  const secHeaders = ['strict-transport-security', 'content-security-policy', 'x-content-type-options', 'referrer-policy'];
  const present = secHeaders.filter((h) => headers[h]);
  add('security_headers', present.length >= 3 ? 'pass' : present.length ? 'warn' : 'fail',
    Math.round(15 * present.length / secHeaders.length), 15,
    present.length ? 'present: ' + present.join(', ') : 'none of ' + secHeaders.join(', '),
    'Add HSTS, CSP, X-Content-Type-Options: nosniff, and Referrer-Policy headers.');
  add('title', meta.title ? (meta.title.length >= 10 && meta.title.length <= 70 ? 'pass' : 'warn') : 'fail',
    meta.title ? 10 : 0, 10, meta.title || 'missing', 'Add a descriptive <title> of 10-70 characters.');
  add('meta_description', meta.description ? 'pass' : 'fail', meta.description ? 10 : 0, 10,
    meta.description ? meta.description.slice(0, 120) : 'missing', 'Add a meta description summarizing the page.');
  const lang = (html.match(/<html[^>]*\blang="([^"]+)"/i) || [])[1] || null;
  add('html_lang', lang ? 'pass' : 'fail', lang ? 5 : 0, 5, lang || 'missing', 'Set <html lang="..."> for accessibility and search.');
  const viewport = /<meta[^>]*name="viewport"/i.test(html);
  add('viewport', viewport ? 'pass' : 'fail', viewport ? 5 : 0, 5, viewport ? 'present' : 'missing', 'Add a responsive viewport meta tag.');
  const h1Count = (html.match(/<h1[\s>]/gi) || []).length;
  add('single_h1', h1Count === 1 ? 'pass' : 'warn', h1Count === 1 ? 10 : 4, 10, h1Count + ' h1 element(s)', 'Use exactly one h1 per page.');
  const imgs = [...html.matchAll(/<img\b[^>]*>/gi)].map((m) => m[0]);
  const withAlt = imgs.filter((t) => /\balt="[^"]+"/i.test(t)).length;
  const altRatio = imgs.length ? withAlt / imgs.length : 1;
  add('image_alt', altRatio >= 0.9 ? 'pass' : altRatio >= 0.5 ? 'warn' : 'fail',
    Math.round(10 * altRatio), 10, withAlt + '/' + imgs.length + ' images have alt text',
    'Add descriptive alt text to content images (empty alt only for decoration).');
  const weightKb = Math.round((page.bytes || html.length) / 1024);
  add('page_weight', weightKb <= 500 ? 'pass' : weightKb <= 1500 ? 'warn' : 'fail',
    weightKb <= 500 ? 10 : weightKb <= 1500 ? 5 : 0, 10, weightKb + ' KB HTML read (cap 1 MB)',
    'Reduce HTML weight: inline less, defer scripts, compress images.');
  const compression = headers['content-encoding'] || null;
  add('compression', compression ? 'pass' : 'warn', compression ? 5 : 0, 5, compression || 'no content-encoding header observed', 'Enable gzip/brotli compression.');

  const links = await checkLinks(fetchFn, html, page.final_url);
  const broken = links.filter((l) => l.broken === true);
  const maxPoints = checks.reduce((s, c) => s + c.max_points, 0);
  const points = checks.reduce((s, c) => s + c.points, 0);
  const score = Math.round(100 * points / maxPoints);
  return {
    ok: true,
    url: input.url, final_url: page.final_url, status: page.status,
    score, grade: score >= 85 ? 'strong' : score >= 65 ? 'fair' : score >= 45 ? 'weak' : 'poor',
    checks,
    link_sample: { checked: links.length, broken_count: broken.length, broken },
    redirect_chain: page.chain, robots_status: page.robots?.status ?? null,
    note: 'Fetch-based QA of the public HTML only: no browser, no JavaScript rendering, no code execution, no login. JS-injected content is not audited. Inputs are not stored.',
  };
}

export function truncateSiteQaResult(result) {
  if (!result.ok) return result;
  return {
    ok: true, url: result.url, score: result.score, grade: result.grade,
    checks: result.checks.map((c) => ({ id: c.id, status: c.status })),
    top_issues: result.checks.filter((c) => c.status !== 'pass').slice(0, 3).map((c) => c.id),
    broken_links_in_sample: result.link_sample.broken_count,
    note: 'Free preview: score + check statuses. The paid site_qa operation (0.004 USDC/audit) returns evidence, fixes, and the broken-link list. Fetch-based, not a cloud browser.',
  };
}
