// Standalone tests for page_watch. Run: node --test pagewatch.test.mjs
// pagewatch.js imports ./extract.js and ./engine.js (siblings in the
// repo). When they are not beside this test (staging modules/ dir),
// copy pagewatch.js to a temp dir with re-exports to the real repo
// copies so the REAL fetchPublicHtml runs: it fetches /robots.txt
// first, then the page, and returns ok:false/charged:false on
// robots-disallowed or failed reads. The mock fetchFn below answers
// robots.txt first, then the page, exactly in that order.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as mod from '../src/verify/pagewatch.js';

const PAGE_URL = 'https://shop.example.com/product/widget';
const html = (price) => `<!doctype html><html><head><title>Widget Pro - Shop</title></head>
<body><main>
<h1>Widget Pro</h1>
<p>Price: $${price} today</p>
<p>Also available for SAR 250 or €45.50 or £39 and $1,299.99 bundle</p>
<p>Duplicate price $${price} again</p>
<p>In stock now, free shipping</p>
</main></body></html>`;

// Mock fetchFn: robots.txt first (fetchPublicHtml/checkRobots), then page.
function mockFetch({ robots = 'User-agent: *\nAllow: /\n', pageHtml = html('49.99'), pageStatus = 200 } = {}) {
  const calls = [];
  const fetchFn = async (url) => {
    calls.push(String(url));
    if (String(url).endsWith('/robots.txt')) {
      return new Response(robots, { status: 200, headers: { 'content-type': 'text/plain' } });
    }
    return new Response(pageHtml, { status: pageStatus, headers: { 'content-type': 'text/html; charset=utf-8' } });
  };
  return { fetchFn, calls };
}

test('validatePageWatchInput: accepts valid, rejects unknown/private/bad fields', () => {
  const { validatePageWatchInput } = mod;
  const ok = validatePageWatchInput({
    url: PAGE_URL, previous_hash: 'A'.repeat(64), previous_text: 'old', keyword: ' stock ',
  });
  assert.equal(ok.ok, true);
  assert.equal(ok.input.previous_hash, 'a'.repeat(64));
  assert.equal(ok.input.keyword, 'stock');

  assert.equal(validatePageWatchInput({ url: PAGE_URL, watch: true }).error, 'UNKNOWN_FIELDS');
  assert.equal(validatePageWatchInput({}).error, 'URL_REQUIRED');
  assert.equal(validatePageWatchInput({ url: 'http://127.0.0.1/admin' }).ok, false);
  assert.equal(validatePageWatchInput({ url: 'ftp://example.com/x' }).ok, false);
  assert.equal(validatePageWatchInput({ url: PAGE_URL, previous_hash: 'xyz' }).error, 'INVALID_PREVIOUS_HASH');
  assert.equal(validatePageWatchInput({ url: PAGE_URL, previous_text: 'x'.repeat(20001) }).error, 'PREVIOUS_TEXT_TOO_LONG');
  assert.equal(validatePageWatchInput({ url: PAGE_URL, keyword: 'k'.repeat(121) }).error, 'KEYWORD_TOO_LONG');
});

test('baseline mode: changed=null, hash, title, deduped sorted prices, robots first', async () => {
  const { fetchFn, calls } = mockFetch();
  const r = await mod.pageWatch(fetchFn, { url: PAGE_URL, keyword: 'in stock' });
  assert.equal(r.ok, true);
  assert.equal(calls[0], 'https://shop.example.com/robots.txt');
  assert.equal(calls[1], PAGE_URL);
  assert.equal(r.changed, null);
  assert.match(r.content_hash, /^[0-9a-f]{64}$/);
  assert.equal(r.baseline.hash_to_send_next_time, r.content_hash);
  assert.equal(r.title, 'Widget Pro');
  assert.equal(r.status, 200);
  assert.equal(r.final_url, PAGE_URL);
  assert.ok(r.text_length > 0);
  assert.equal(r.keyword_present, true);
  assert.equal(r.inputs_stored, false);
  assert.match(r.note, /stores nothing/);
  assert.match(r.note, /no push\/webhook/);
  assert.ok(!('diff_summary' in r));
  // deduped ($49.99 twice -> once), sorted by amount, currencies mapped
  assert.deepEqual(
    r.prices.map((p) => [p.amount, p.currency]),
    [[39, 'GBP'], [45.5, 'EUR'], [49.99, 'USD'], [250, 'SAR'], [1299.99, 'USD']],
  );
});

test('same hash changed=false, different hash changed=true, keyword absent', async () => {
  const first = await mod.pageWatch(mockFetch().fetchFn, { url: PAGE_URL });
  const same = await mod.pageWatch(mockFetch().fetchFn, {
    url: PAGE_URL, previous_hash: first.content_hash, keyword: 'sold out',
  });
  assert.equal(same.changed, false);
  assert.equal(same.keyword_present, false);

  const moved = await mod.pageWatch(mockFetch({ pageHtml: html('44.99') }).fetchFn, {
    url: PAGE_URL, previous_hash: first.content_hash,
  });
  assert.equal(moved.changed, true);
  assert.notEqual(moved.content_hash, first.content_hash);
});

test('diff_summary detects the price line change from previous_text', async () => {
  const previousText = [
    '# Widget Pro',
    'Price: $39.99 today',
    'Also available for SAR 250 or €45.50 or £39 and $1,299.99 bundle',
    'Duplicate price $39.99 again',
    'In stock now, free shipping',
  ].join('\n');
  const r = await mod.pageWatch(mockFetch().fetchFn, { url: PAGE_URL, previous_text: previousText });
  assert.equal(r.ok, true);
  assert.equal(r.changed, true);
  assert.ok(r.diff_summary.added_lines.some((l) => l.includes('$49.99')));
  assert.ok(r.diff_summary.removed_lines.some((l) => l.includes('$39.99')));
  assert.equal(r.diff_summary.added_count, r.diff_summary.added_lines.length);
  assert.equal(r.diff_summary.removed_count, r.diff_summary.removed_lines.length);
  assert.ok(r.diff_summary.added_lines.length <= 10);
});

test('robots disallow and HTTP failure: ok:false, charged:false, page not fetched', async () => {
  const blocked = mockFetch({ robots: 'User-agent: *\nDisallow: /product/\n' });
  const r = await mod.pageWatch(blocked.fetchFn, { url: PAGE_URL });
  assert.equal(r.ok, false);
  assert.equal(r.charged, false);
  assert.equal(r.error, 'ROBOTS_DISALLOWED');
  assert.equal(blocked.calls.length, 1); // robots only

  const failed = await mod.pageWatch(mockFetch({ pageStatus: 503 }).fetchFn, { url: PAGE_URL });
  assert.equal(failed.ok, false);
  assert.equal(failed.charged, false);
});

test('truncatePageWatchResult: changed, hash, title, first 5 prices, paid note', async () => {
  const full = await mod.pageWatch(mockFetch().fetchFn, { url: PAGE_URL });
  const t = mod.truncatePageWatchResult(full);
  assert.equal(t.ok, true);
  assert.equal(t.changed, null);
  assert.equal(t.content_hash, full.content_hash);
  assert.equal(t.title, 'Widget Pro');
  assert.ok(t.prices.length <= 5);
  assert.match(t.note, /0\.0015 USDC/);
  const err = { ok: false, error: 'X', charged: false };
  assert.equal(mod.truncatePageWatchResult(err), err);
});
