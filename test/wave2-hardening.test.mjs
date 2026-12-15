// Wave 2 hardening tests (2026-12-15): founder-gated MCP writes, reserved
// state keys, body caps + rate limit, webhook SSRF/HMAC/no-PII, retention,
// single-use expiring quotes, payment confirmations, Resend remainder,
// migration 0009, and static ordering guards for index.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import { MCP_TOOLS, REQUIRED_SCOPE_BY_TOOL, FOUNDER_GATED_TOOLS } from '../src/mcp/tools-registry.js';
import { validateStateRow, validateMemoryRow } from '../src/mcp/write-guards.js';
import { BODY_LIMITS, BodyTooLargeError, contentLengthPreReject, readBodyLimited, rateLimit } from '../src/core/http-limits.js';
import { createWebhook, emitAgentEvent, signWebhookPayload, MAX_WEBHOOKS_PER_AGENT } from '../src/autonomy/p1.js';
import { runRetention } from '../src/crons/retention.js';
import { createQuote, claimQuote, ensureCommercialSchema } from '../src/commercial/control.js';
import { fetchReceipt, evaluatePaymentSafe, REQUIRED_CONFIRMATIONS } from '../src/orders/payment.js';
import { getEmailProvider } from '../src/orders/email.js';
import { ensureOrderSchema } from '../src/orders/schema.js';

function makeD1() {
  const sqlite = new DatabaseSync(':memory:');
  const statement = (sql, params = []) => ({
    bind(...args) { return statement(sql, args); },
    async run() {
      const r = sqlite.prepare(sql).run(...params);
      return { success: true, meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } };
    },
    async first() { return sqlite.prepare(sql).get(...params) ?? null; },
    async all() { return { success: true, results: sqlite.prepare(sql).all(...params) }; },
  });
  return {
    _sqlite: sqlite,
    prepare(sql) { return statement(sql); },
    async exec(sql) { sqlite.exec(sql); return { count: 0, duration: 0 }; },
    async batch(statements) {
      const results = [];
      for (const stmt of statements) results.push(await stmt.run());
      return results;
    },
  };
}

const indexSource = readFileSync(new URL('../src/index.ts', import.meta.url), 'utf8');

// ---- 1. Founder gating -------------------------------------------------

test('every MCP write/execute tool is founder-gated; reads are not', () => {
  assert.equal(MCP_TOOLS.length, 42); // + verify_email/verify_emails_batch/verify_domain/enrich_company (ATLAS Verify 2026-12-16; read-scope payment-instruction tools)
  assert.equal(Object.keys(REQUIRED_SCOPE_BY_TOOL).length, 42);
  for (const [name, scope] of Object.entries(REQUIRED_SCOPE_BY_TOOL)) {
    if (scope === 'mcp:read') assert.ok(!FOUNDER_GATED_TOOLS.has(name), name + ' read must not be founder-gated');
    else assert.ok(FOUNDER_GATED_TOOLS.has(name), name + ' ' + scope + ' must be founder-gated');
  }
  for (const name of ['write_state', 'write_memory', 'upsert_product', 'create_quote',
    'request_financial_approval', 'decide_financial_approval', 'create_agent_webhook',
    'create_commerce_session', 'advance_commerce_session', 'discover_capabilities',
    'scan_agent_demand', 'acquisition_cycle', 'discover_agent_marketplaces',
    'prepare_offer', 'negotiate_offer', 'run_growth_cycle',
    'execute_ceo', 'browser_control', 'start_demand_window']) {
    assert.ok(FOUNDER_GATED_TOOLS.has(name), name);
  }
  assert.match(indexSource, /FOUNDER_GATED_TOOLS\.has\(name\)/);
  assert.match(indexSource, /assertFounderIdentity\(ctx,env\)/);
});

test('write_state rejects reserved keys/kinds and namespaces the rest', () => {
  for (const key of ['x402_nonce|abc', 'act|1', 'req|1', 'ceo|1', 'watch|bb|completed',
    'report|2026-12-15', 'offer|3', 'order|ORD-1|email', 'X402_NONCE|ABC']) {
    assert.throws(() => validateStateRow({ idempotency_key: key }), /RESERVED_STATE_KEY_FORBIDDEN/, key);
  }
  for (const kind of ['approval', 'atlas_report', 'telegraph_alert', 'revenue_watch_state', 'x402_nonce']) {
    assert.throws(() => validateStateRow({ idempotency_key: 'note-1', record_kind: kind }), /RESERVED_STATE_KIND_FORBIDDEN/, kind);
  }
  assert.equal(validateStateRow({ idempotency_key: 'note-1', payload: { a: 1 } }).key, 'mcp|note-1');
  assert.equal(validateStateRow({ idempotency_key: 'mcp|note-1' }).key, 'mcp|note-1');
  assert.throws(() => validateStateRow({ idempotency_key: 'x', payload_json: '{bad' }), /INVALID_STATE_PAYLOAD_JSON/);
});

test('write_memory validates category/content and namespaces category', () => {
  assert.deepEqual(validateMemoryRow({ category: 'fact', content: ' hello ' }), { category: 'mcp:fact', content: 'hello' });
  assert.equal(validateMemoryRow({ content: 'x' }).category, 'mcp:fact');
  assert.throws(() => validateMemoryRow({ category: 'founder-decision', content: 'x' }), /INVALID_MEMORY_CATEGORY/);
  assert.throws(() => validateMemoryRow({ category: 'fact', content: '  ' }), /INVALID_MEMORY_ROW/);
  assert.throws(() => validateMemoryRow({ category: 'fact', content: 'x'.repeat(4001) }), /INVALID_MEMORY_ROW/);
});

// ---- 2. Body caps + rate limit + signature-first -----------------------

test('content-length pre-reject and streaming cap bound the body', async () => {
  const big = new Request('http://local/x', { method: 'POST', headers: { 'content-length': String(BODY_LIMITS.mcp + 1) }, body: 'x' });
  assert.equal(contentLengthPreReject(big, BODY_LIMITS.mcp)?.status, 413);
  const small = new Request('http://local/x', { method: 'POST', body: 'hello' });
  assert.equal(contentLengthPreReject(small, BODY_LIMITS.mcp), null);
  assert.equal(new TextDecoder().decode(await readBodyLimited(small, 100)), 'hello');
  const stream = new Request('http://local/x', { method: 'POST', body: 'x'.repeat(5000) });
  await assert.rejects(readBodyLimited(stream, 1000), (e) => e instanceof BodyTooLargeError && e.status === 413);
});

test('per-IP rate limit trips after the window budget', () => {
  const bucket = 'wave2-test-' + Date.now();
  const req = () => new Request('http://local/x', { method: 'POST', headers: { 'cf-connecting-ip': '203.0.113.9' }, body: '{}' });
  assert.equal(rateLimit(req(), { bucket, limit: 2, windowMs: 60_000 }), null);
  assert.equal(rateLimit(req(), { bucket, limit: 2, windowMs: 60_000 }), null);
  assert.equal(rateLimit(req(), { bucket, limit: 2, windowMs: 60_000 })?.status, 429);
});

test('x402 checks PAYMENT-SIGNATURE before reading/parsing the dataset', () => {
  const route = indexSource.slice(indexSource.indexOf('pathname === "/x402/atlas_ai_data_qa_v1"'));
  const sig = route.indexOf('const signatureHeader');
  const bodyRead = route.indexOf('readBodyLimited(request, BODY_LIMITS.order)');
  const xlsx = route.indexOf('extractXLSX');
  const nonceClaim = route.indexOf('const nonceKey = "x402_nonce|"');
  assert.ok(sig >= 0 && bodyRead > sig, 'signature check must precede body read');
  assert.ok(xlsx > sig, 'signature check must precede XLSX parse');
  assert.ok(nonceClaim > xlsx, 'dataset validation must still precede nonce claim/settle');
});

// ---- 3. Webhooks ---------------------------------------------------------

test('webhook creation enforces SSRF guard, event allowlist, caps, and returns a secret once', async () => {
  const db = makeD1();
  await assert.rejects(createWebhook(db, { agent_id: 'a', url: 'http://example.com/hook' }), /INVALID_WEBHOOK_URL/);
  await assert.rejects(createWebhook(db, { agent_id: 'a', url: 'https://127.0.0.1/hook' }), /INVALID_WEBHOOK_URL/);
  await assert.rejects(createWebhook(db, { agent_id: 'a', url: 'https://169.254.169.254/latest' }), /INVALID_WEBHOOK_URL/);
  await assert.rejects(createWebhook(db, { agent_id: 'a', url: 'https://user:pass@example.com/hook' }), /INVALID_WEBHOOK_URL/);
  await assert.rejects(createWebhook(db, { agent_id: 'a', url: 'https://example.com/hook', events: ['order.shipped'] }), /INVALID_WEBHOOK_EVENTS/);
  const created = await createWebhook(db, { agent_id: 'a', url: 'https://example.com/hook' });
  assert.ok(created.webhook_id && created.secret.length === 64);
  for (let i = 1; i < MAX_WEBHOOKS_PER_AGENT; i++) {
    await createWebhook(db, { agent_id: 'a', url: 'https://example.com/hook' + i });
  }
  await assert.rejects(createWebhook(db, { agent_id: 'a', url: 'https://example.com/one-more' }), /WEBHOOK_AGENT_LIMIT_REACHED/);
});

test('webhook delivery strips client_email, signs with HMAC, and records no PII', async () => {
  const db = makeD1();
  const { secret } = await createWebhook(db, { agent_id: 'a', url: 'https://example.com/hook' });
  const originalFetch = globalThis.fetch;
  let captured = null;
  globalThis.fetch = async (url, init) => { captured = { url, init }; return new Response('ok', { status: 200 }); };
  try {
    const res = await emitAgentEvent(db, {
      type: 'order.completed',
      data: { order_id: 'ORD-1', client_email: 'customer@example.com', status: 'DELIVERED' },
    });
    assert.equal(res.sent, 1);
  } finally { globalThis.fetch = originalFetch; }
  assert.ok(captured, 'webhook fetch expected');
  assert.ok(!captured.init.body.includes('customer@example.com'), 'payload must not contain client_email');
  assert.equal(captured.init.headers['x-atlas-signature'], await signWebhookPayload(secret, captured.init.body));
  const row = await db.prepare('SELECT entity_id, payload_json FROM customer_events').first();
  assert.equal(row.entity_id, 'ORD-1');
  assert.ok(!row.payload_json.includes('customer@example.com'));
});

// ---- 4. Retention --------------------------------------------------------

test('retention deletes files/scrubs PII after 7d terminal, never touches non-terminal, purges 12mo metadata', async () => {
  const db = makeD1();
  db._sqlite.exec(`
    CREATE TABLE order_ledger (order_id TEXT PRIMARY KEY, client_email TEXT, status TEXT, created_at TEXT, updated_at TEXT, files_purged_at TEXT);
    CREATE TABLE order_files (id INTEGER PRIMARY KEY, order_id TEXT, file_kind TEXT, content_base64 TEXT, created_at TEXT);
    CREATE TABLE delivery_outbox (id INTEGER PRIMARY KEY, order_id TEXT, recipient TEXT, subject TEXT, body TEXT, status TEXT, created_at TEXT, updated_at TEXT);
    CREATE TABLE event_log (id INTEGER PRIMARY KEY, source TEXT, external_id TEXT, payload_json TEXT, status TEXT, created_at TEXT);
    CREATE TABLE customer_events (id INTEGER PRIMARY KEY, event_type TEXT, entity_id TEXT, payload_json TEXT, status TEXT, created_at TEXT);
    CREATE TABLE agent_tasks (task_id TEXT PRIMARY KEY, status TEXT, input_json TEXT, output_json TEXT, created_at TEXT, updated_at TEXT);
    CREATE TABLE order_quotes (quote_id INTEGER PRIMARY KEY, status TEXT, created_at TEXT);
    INSERT INTO order_ledger VALUES
      ('OLD-DELIVERED','a@b.c','DELIVERED',datetime('now','-30 days'),datetime('now','-8 days'),NULL),
      ('FRESH-DELIVERED','a@b.c','DELIVERED',datetime('now','-2 days'),datetime('now','-1 days'),NULL),
      ('OLD-REVIEW','a@b.c','REVIEW_REQUIRED',datetime('now','-30 days'),datetime('now','-8 days'),NULL),
      ('ANCIENT','a@b.c','DELIVERED',datetime('now','-400 days'),datetime('now','-400 days'),NULL);
    INSERT INTO order_files VALUES
      (1,'OLD-DELIVERED','clean_csv','AAAA',datetime('now','-8 days')),
      (2,'FRESH-DELIVERED','clean_csv','AAAA',datetime('now','-1 days')),
      (3,'OLD-REVIEW','clean_csv','AAAA',datetime('now','-8 days'));
    INSERT INTO delivery_outbox VALUES (1,'OLD-DELIVERED','a@b.c','subj','body','SENT',datetime('now','-8 days'),datetime('now','-8 days'));
    INSERT INTO event_log VALUES (1,'order','OLD-DELIVERED','{"client_email":"a@b.c"}','DELIVERED',datetime('now','-8 days'));
    INSERT INTO customer_events VALUES (1,'order.completed','OLD-DELIVERED','{"client_email":"a@b.c"}','DELIVERED',datetime('now','-8 days'));
    INSERT INTO agent_tasks VALUES ('t1','COMPLETED','{"h":"x"}','{"qa":1}',datetime('now','-8 days'),datetime('now','-8 days'));
  `);
  const summary = await runRetention(db);
  assert.equal(summary.files_deleted, 1);
  const files = (await db.prepare('SELECT order_id FROM order_files ORDER BY order_id').all()).results.map(r => r.order_id);
  assert.deepEqual(files, ['FRESH-DELIVERED', 'OLD-REVIEW']);
  const outbox = await db.prepare('SELECT recipient, body FROM delivery_outbox WHERE order_id=?').bind('OLD-DELIVERED').first();
  assert.equal(outbox.recipient, '');
  assert.equal(outbox.body, null);
  assert.equal((await db.prepare("SELECT payload_json FROM event_log WHERE external_id='OLD-DELIVERED'").first()).payload_json, '{}');
  assert.equal((await db.prepare("SELECT payload_json FROM customer_events WHERE entity_id='OLD-DELIVERED'").first()).payload_json, '{}');
  assert.equal((await db.prepare("SELECT input_json FROM agent_tasks WHERE task_id='t1'").first()).input_json, '{}');
  const purged = await db.prepare("SELECT files_purged_at FROM order_ledger WHERE order_id='OLD-DELIVERED'").first();
  assert.ok(purged.files_purged_at);
  // 12-month metadata purge removed ANCIENT but kept the rest.
  const ledger = (await db.prepare('SELECT order_id FROM order_ledger ORDER BY order_id').all()).results.map(r => r.order_id);
  assert.deepEqual(ledger, ['FRESH-DELIVERED', 'OLD-DELIVERED', 'OLD-REVIEW']);
});

// ---- 5. Quotes -----------------------------------------------------------

test('quotes expire by default in 7 days and claim exactly once', async () => {
  const db = makeD1();
  await ensureCommercialSchema(db);
  const quote = await createQuote(db, { client_email: 'A@B.c', agreed_amount: 15 });
  assert.ok(quote.expires_at > new Date().toISOString().replace('T', ' ').slice(0, 19));
  assert.equal(await claimQuote(db, quote.quote_id, 'ORD-1'), true);
  assert.equal(await claimQuote(db, quote.quote_id, 'ORD-2'), false);
  const row = await db.prepare('SELECT status, consumed_by_order_id FROM order_quotes WHERE quote_id=?').bind(quote.quote_id).first();
  assert.equal(row.status, 'USED');
  assert.equal(row.consumed_by_order_id, 'ORD-1');
  // Expired quote cannot be claimed.
  const stale = await createQuote(db, { client_email: 'a@b.c', agreed_amount: 15 });
  await db.prepare("UPDATE order_quotes SET expires_at=datetime('now','-1 day') WHERE quote_id=?").bind(stale.quote_id).run();
  assert.equal(await claimQuote(db, stale.quote_id, 'ORD-3'), false);
});

// ---- 6. Payment confirmations -------------------------------------------

test('payment requires >=2 confirmations; pending is not a failure; mock passes', async () => {
  assert.equal(REQUIRED_CONFIRMATIONS, 2);
  const meta = { wallet: '0x59Ea688b36464133E71873d8BeE8Fcb3BC369383', usdc_contract: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913', expected_amount: 1 };
  const tx = '0x' + '1'.repeat(64);
  const ok = evaluatePaymentSafe(await fetchReceipt({ PAYMENT_PROVIDER: 'MOCK', PAYMENT_MOCK_SCENARIO: 'valid' }, tx), meta, tx, '0x2105');
  assert.equal(ok.payment_status, 'PAID');
  const pending = evaluatePaymentSafe(await fetchReceipt({ PAYMENT_PROVIDER: 'MOCK', PAYMENT_MOCK_SCENARIO: 'pending_confirmation' }, tx), meta, tx, '0x2105');
  assert.equal(pending.payment_status, 'PENDING_CONFIRMATION');
});

// ---- 7. Resend remainder (#57) ------------------------------------------

test('resend adapter validates strictly and times out without retry', async () => {
  const provider = getEmailProvider({ EMAIL_PROVIDER: 'RESEND', RESEND_API_KEY: 'test-key', EMAIL_FROM: 'atlas@example.invalid' });
  assert.match((await provider.send({ to: 'not-an-email', subject: 's', text: 't' })).error, /invalid recipient/);
  assert.match((await provider.send({ to: 'a@b.c', subject: '', text: 't' })).error, /subject and text/);
  assert.match((await provider.send({ to: 'a@b.c', subject: 's', text: 't', attachments: [{ file_name: 'x.csv' }] })).error, /attachment/);
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => { calls++; throw Object.assign(new Error('timed out'), { name: 'TimeoutError' }); };
  try {
    const res = await provider.send({ to: 'a@b.c', subject: 's', text: 't' });
    assert.equal(res.ok, false);
    assert.match(res.error, /timed out/);
    assert.equal(calls, 1, 'no automatic retry');
  } finally { globalThis.fetch = originalFetch; }
});

// ---- 8. Migration 0009 + runtime DDL alignment ---------------------------

test('migration chain through 0009 applies cleanly and captures drift', async () => {
  const db = makeD1();
  const files = readdirSync(new URL('../migrations/', import.meta.url)).filter(f => f.endsWith('.sql')).sort();
  assert.ok(files.includes('0009_wave2_hardening.sql'));
  for (const f of files) {
    db._sqlite.exec(readFileSync(new URL('../migrations/' + f, import.meta.url), 'utf8'));
  }
  const cols = async (t) => (await db.prepare(`PRAGMA table_xinfo(${t})`).all()).results.map(r => r.name);
  for (const c of ['product_id', 'expires_at', 'consumed_at', 'consumed_by_order_id']) {
    assert.ok((await cols('order_quotes')).includes(c), 'order_quotes.' + c);
  }
  for (const c of ['product_id', 'settlement_mode', 'chain_id', 'files_purged_at', 'settlement_integrity']) {
    assert.ok((await cols('order_ledger')).includes(c), 'order_ledger.' + c);
  }
  assert.ok((await cols('agent_webhooks')).includes('secret'));
  for (const t of ['source_health', 'browser_control_quota', 'browser_control_sessions', 'smtp_test_runs', 'telegram_test_runs']) {
    const row = await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").bind(t).first();
    assert.ok(row, t);
  }
});

test('runtime ensureOrderSchema aligns quote/ledger columns on a legacy DB', async () => {
  const db = makeD1();
  db._sqlite.exec(`
    CREATE TABLE order_ledger (order_id TEXT PRIMARY KEY, client_email TEXT, tx_hash TEXT, status TEXT, created_at TEXT DEFAULT (datetime('now')), updated_at TEXT);
    CREATE TABLE order_quotes (quote_id INTEGER PRIMARY KEY, client_email TEXT, agreed_amount REAL, status TEXT DEFAULT 'ACTIVE', note TEXT, created_at TEXT DEFAULT (datetime('now')));
  `);
  await ensureOrderSchema(db);
  const quoteCols = (await db.prepare('PRAGMA table_info(order_quotes)').all()).results.map(r => r.name);
  for (const c of ['product_id', 'expires_at', 'consumed_at', 'consumed_by_order_id']) assert.ok(quoteCols.includes(c), c);
  const ledgerCols = (await db.prepare('PRAGMA table_xinfo(order_ledger)').all()).results.map(r => r.name);
  assert.ok(ledgerCols.includes('files_purged_at'));
});

// ---- 9. Discovery + scheduled wiring (static) ----------------------------

test('discovery surfaces stay truthful while paused; retention wired to daily cron', () => {
  assert.match(indexSource, /\/\.well-known\/security\.txt/);
  assert.match(indexSource, /\/sitemap\.xml/);
  assert.match(indexSource, /\['retention', '0 21 \* \* \*', \(\) => runRetention\(env\.DB, \{ env: env as any \}\)\]/); // Wave 3: env for R2 deletion
});
