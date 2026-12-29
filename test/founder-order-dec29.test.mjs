import test from 'node:test';
import assert from 'node:assert/strict';
import { renderLandingPage, renderSupportPage, renderPrivacyPage, renderTermsPage, SUPPORT_EMAIL } from '../src/human/pages.js';
import { handleOrderRequest, verifyTurnstile } from '../src/human/order-request.js';
import { runSelfCheck } from '../src/core/ops.js';
import { readFileSync } from 'node:fs';

test('offer page: before/after illustrative, live status, order form, support email, beacon', () => {
  const html = renderLandingPage({ active: true, verifyActive: true, origin: 'https://x.example', analyticsToken: 'tok123', turnstileSitekey: 'sitekey123' });
  assert.match(html, /illustrative example/i);
  assert.match(html, /not real customer data/i);
  assert.match(html, /live-status/);
  assert.match(html, /order-form/);
  assert.match(html, /cf-turnstile/);
  assert.match(html, /sitekey123/);
  assert.match(html, /cloudflareinsights\.com\/beacon\.min\.js/);
  assert.match(html, /tok123/);
  assert.ok(html.includes(SUPPORT_EMAIL));
  assert.match(html, /0\.99 USDC/);
});

test('support/privacy/terms pages carry support email and honest limits', () => {
  assert.ok(renderSupportPage({ active: true }).includes(SUPPORT_EMAIL));
  assert.match(renderPrivacyPage({}), /not stored/);
  assert.match(renderPrivacyPage({}), /no cookies/);
  assert.match(renderTermsPage({}), /no SMTP probe/);
  assert.match(renderTermsPage({}), /72 hours/);
});

function fakeDb() {
  const rows = { order_requests: [], delivery_outbox: [], ops_counters: [], ops_checks: [] };
  return {
    rows,
    prepare(sql) {
      return {
        _args: [],
        bind(...args) { this._args = args; return this; },
        async run() {
          if (sql.startsWith('INSERT INTO order_requests')) rows.order_requests.push(this._args);
          if (sql.startsWith('INSERT OR IGNORE INTO delivery_outbox')) rows.delivery_outbox.push(this._args);
          if (sql.startsWith('INSERT INTO ops_counters')) rows.ops_counters.push(this._args);
          if (sql.startsWith('INSERT INTO ops_checks')) rows.ops_checks.push(this._args);
          return { meta: { changes: 1 } };
        },
        async first() {
          if (sql.includes('COUNT(*)')) return { n: rows.order_requests.filter(r => r[2] === this._args[0]).length };
          if (sql.includes('sqlite_master')) return { name: this._args[0] };
          return { ok: 1 };
        },
      };
    },
  };
}

test('order request: stored + MOCK outbox, no email sent', async () => {
  const db = fakeDb();
  const req = new Request('https://x.example/v1/order-request', { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Jane', email: 'Jane@Acme.com', service: 'lead_qualification', message: 'hi' }) });
  const res = await handleOrderRequest(req, { DB: db });
  assert.equal(res.status, 201);
  const data = await res.json();
  assert.equal(data.ok, true);
  assert.match(data.request_id, /^req_/);
  assert.equal(db.rows.order_requests.length, 1);
  assert.equal(db.rows.delivery_outbox.length, 1);
});

test('order request: invalid email/service and honeypot', async () => {
  const db = fakeDb();
  const bad = await handleOrderRequest(new Request('https://x.example/', { method: 'POST', body: JSON.stringify({ email: 'nope', service: 'verify' }) }), { DB: db });
  assert.equal(bad.status, 400);
  const bot = await handleOrderRequest(new Request('https://x.example/', { method: 'POST', body: JSON.stringify({ email: 'a@b.com', service: 'verify', website: 'spam' }) }), { DB: db });
  assert.equal(bot.status, 200);
  assert.equal(db.rows.order_requests.length, 0);
});

test('turnstile verify: skipped without secret, enforced with secret', async () => {
  assert.deepEqual(await verifyTurnstile('', ''), { ok: true, skipped: true });
  const okFetch = async () => ({ json: async () => ({ success: true }) });
  assert.equal((await verifyTurnstile('s', 't', null, okFetch)).ok, true);
  const badFetch = async () => ({ json: async () => ({ success: false, 'error-codes': ['invalid-input-response'] }) });
  assert.equal((await verifyTurnstile('s', 't', null, badFetch)).ok, false);
});

test('self check records ok', async () => {
  const db = fakeDb();
  const r = await runSelfCheck(db);
  assert.equal(r.ok, true);
  assert.equal(db.rows.ops_checks.length, 1);
});

test('health workflow scheduled with issue alert; backup scheduled', () => {
  const health = readFileSync(new URL('../.github/workflows/atlas-health-check.yml', import.meta.url), 'utf8');
  assert.match(health, /schedule:/);
  assert.match(health, /gh issue create/);
  const backup = readFileSync(new URL('../.github/workflows/d1-backup.yml', import.meta.url), 'utf8');
  assert.match(backup, /schedule:/);
  assert.match(backup, /alert-on-failure/);
});
