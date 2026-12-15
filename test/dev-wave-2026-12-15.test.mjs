// Development wave 2026-12-15 tests: free preview endpoint, PR #192
// breaker-observability migration 0008 + snapshot recording, PR #104 MCP
// handshake probe script, Clean v1 retirement switch, and an end-to-end
// mock human journey (landing -> preview -> paused checkout/quote ->
// delivery artifact -> retention deletion). Payment stays MOCK, offer
// stays PAUSED, preview stores nothing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { buildPreview, handleFreePreview, PREVIEW_MAX_INPUT_ROWS } from '../src/human/preview.js';
import { renderLandingPage, handleHumanCheckout } from '../src/human/pages.js';
import { BODY_LIMITS, rateLimit } from '../src/core/http-limits.js';
import { recordDemandScanSourceRun } from '../src/autonomy/engine.js';
import { pickToken, runProbe, TOKEN_ENV_NAMES } from '../scripts/mcp-handshake-probe.mjs';
import { createCleanV1Worker } from '../src/clean-v1/worker.js';
import { cleanAndQA } from '../src/orders/intake.js';
import { serializeCsv } from '../src/data-cleaning/engine.js';
import { getFileStorage } from '../src/orders/storage.js';
import { ensureOrderSchema } from '../src/orders/schema.js';
import { ensureCommercialSchema, createQuote } from '../src/commercial/control.js';
import { getEmailProvider } from '../src/orders/email.js';
import { runRetention } from '../src/crons/retention.js';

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

const enc = (s) => new TextEncoder().encode(s);
function previewRequest(body, contentType = 'application/json', ip = '203.0.113.7') {
  return new Request('https://atlas.example/preview', {
    method: 'POST',
    headers: { 'content-type': contentType, 'cf-connecting-ip': ip },
    body,
  });
}

// ---- 1. Free preview ---------------------------------------------------------

test('preview: truncates to 10 rows, QA counts cover whole file, formulas neutralized', () => {
  const lines = ['name,note'];
  for (let i = 0; i < 15; i++) lines.push(` user${i} ,=SUM(A1:A2)`);
  lines.push(' user0 ,=SUM(A1:A2)'); // exact duplicate after trim
  lines.push(','); // fully empty row
  const p = buildPreview(lines.join('\n'));
  assert.equal(p.qa.rows_in, 17);
  assert.equal(p.qa.rows_out, 15);
  assert.equal(p.qa.rows_returned, 10);
  assert.equal(p.qa.truncated, true);
  assert.equal(p.qa.duplicates_removed, 1);
  assert.equal(p.qa.dropped_empty_rows, 1);
  assert.ok(p.qa.cells_trimmed >= 15);
  assert.equal(p.preview_rows.length, 10);
  assert.equal(p.preview_rows[0].name, 'user0');
  // Formula cell is inert text in both JSON rows and CSV text.
  assert.equal(p.preview_rows[0].note, "'=SUM(A1:A2)");
  assert.match(p.preview_csv, /'=SUM\(A1:A2\)/);
  assert.equal(p.qa.formula_cells_neutralized, 10);
  assert.equal(p.qa.empty_by_column.name, 0);
});

test('preview handler: JSON and text/csv, truthful while PAUSED, stores nothing', async () => {
  const csv = 'a,b\n 1 ,\n2,x\n';
  const viaJson = await handleFreePreview(previewRequest('{}'), enc(JSON.stringify({ csv })), { active: false, origin: 'https://atlas.example' });
  assert.equal(viaJson.status, 200);
  const body = await viaJson.json();
  assert.equal(body.ok, true);
  assert.equal(body.tier, 'preview');
  assert.equal(body.price_usdc, 0);
  assert.equal(body.offer_status, 'PAUSED');
  assert.equal(body.payment_mode, 'PAUSED');
  assert.equal(body.stored, false);
  assert.match(body.message, /nothing stored/);
  assert.match(body.message, /PAUSED/);
  assert.equal(body.offer.preview_endpoint, 'https://atlas.example/preview');
  assert.deepEqual(body.preview_rows[0], { a: '1', b: null });

  const viaCsv = await handleFreePreview(previewRequest(csv, 'text/csv'), enc(csv), { active: false });
  assert.equal(viaCsv.status, 200);
  assert.equal((await viaCsv.json()).qa.rows_out, 2);

  // The handler module has no storage access at all.
  const src = readFileSync(new URL('../src/human/preview.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /env\.DB|FILES_R2|INSERT INTO|prepare\(/);
});

test('preview handler: bad input is a truthful 4xx, row cap enforced', async () => {
  const badJson = await handleFreePreview(previewRequest('{'), enc('{nope'), {});
  assert.equal(badJson.status, 400);
  assert.equal((await badJson.json()).error, 'INVALID_JSON');

  const missing = await handleFreePreview(previewRequest('{}'), enc('{}'), {});
  assert.equal(missing.status, 400);
  assert.equal((await missing.json()).error, 'CSV_REQUIRED');

  const wrongType = await handleFreePreview(previewRequest('x', 'application/xml'), enc('<x/>'), {});
  assert.equal(wrongType.status, 415);

  const malformed = await handleFreePreview(previewRequest('{}'), enc(JSON.stringify({ csv: 'a,b\n"unterminated,2' })), {});
  assert.equal(malformed.status, 400);

  const tooMany = 'a\n' + Array.from({ length: PREVIEW_MAX_INPUT_ROWS + 1 }, (_, i) => String(i)).join('\n');
  const capped = await handleFreePreview(previewRequest(tooMany, 'text/csv'), enc(tooMany), {});
  assert.equal(capped.status, 413);
  assert.equal((await capped.json()).error, 'ROW_LIMIT_EXCEEDED');
});

test('preview limits: body cap exists and rate limiter trips', () => {
  assert.equal(BODY_LIMITS.preview, 512_000);
  const req = () => previewRequest('{}', 'application/json', '198.51.100.99');
  let limited = null;
  for (let i = 0; i < 12 && !limited; i++) limited = rateLimit(req(), { bucket: 'preview-test', limit: 10, windowMs: 60_000 });
  assert.ok(limited);
  assert.equal(limited.status, 429);
});

test('landing page wires the preview form and paused checkout note', () => {
  const html = renderLandingPage({ active: false, origin: 'https://atlas.example' });
  assert.match(html, /id="preview-csv"/);
  assert.match(html, /fetch\('\/preview'/);
  assert.match(html, /لا تُحفظ بياناتك/);
  assert.match(html, /not stored/);
  assert.match(html, /PAUSED/);
  assert.match(html, /Do not submit payment/);
});

// ---- 2a. PR #192: migration 0008 + breaker snapshot --------------------------

function demandSchemaDb({ withBreakerColumns }) {
  const db = makeD1();
  db._sqlite.exec(`CREATE TABLE demand_scan_source_runs (
    id INTEGER PRIMARY KEY AUTOINCREMENT, scan_id TEXT NOT NULL, source TEXT NOT NULL,
    raw_count INTEGER NOT NULL DEFAULT 0, raw_recent_count INTEGER NOT NULL DEFAULT 0,
    accepted_count INTEGER NOT NULL DEFAULT 0, rejected_count INTEGER NOT NULL DEFAULT 0,
    rejection_counts_json TEXT NOT NULL DEFAULT '{}', duplicate_count INTEGER NOT NULL DEFAULT 0,
    response_ms INTEGER, http_status INTEGER, source_status TEXT NOT NULL, error_code TEXT,
    started_at TEXT NOT NULL DEFAULT (datetime('now')), finished_at TEXT NOT NULL DEFAULT (datetime('now')),
    created_at TEXT NOT NULL DEFAULT (datetime('now')), UNIQUE(scan_id, source))`);
  db._sqlite.exec(`CREATE TABLE demand_source_health (
    source TEXT PRIMARY KEY, state TEXT NOT NULL DEFAULT 'CLOSED',
    consecutive_failures INTEGER NOT NULL DEFAULT 0, opened_at TEXT, next_probe_at TEXT,
    cooldown_ms INTEGER NOT NULL DEFAULT 900000, last_status INTEGER, last_error_code TEXT,
    last_success_at TEXT, last_attempt_at TEXT, last_http_status INTEGER,
    last_response_ms INTEGER, updated_at TEXT NOT NULL DEFAULT (datetime('now')))`);
  if (withBreakerColumns) {
    db._sqlite.exec(readFileSync(new URL('../migrations/0008_demand_scan_breaker_observability.sql', import.meta.url), 'utf8'));
  }
  return db;
}

const scanMetrics = (over = {}) => ({
  scan_id: 'scan-1', source: 'src_a', raw_count: 3, raw_recent_count: 1,
  accepted_count: 0, rejected_count: 3, rejection_counts_json: '{}',
  duplicate_count: 0, response_ms: 42, http_status: 500,
  source_status: 'HTTP_ERROR', error_code: 'HTTP_500',
  started_at: '2026-12-15T00:00:00.000Z', finished_at: '2026-12-15T00:00:01.000Z',
  ...over,
});

test('migration 0008: three nullable columns, historical rows survive as NULL', () => {
  const db = demandSchemaDb({ withBreakerColumns: false });
  db._sqlite.prepare(`INSERT INTO demand_scan_source_runs (scan_id,source,source_status) VALUES ('old','src_a','OK')`).run();
  db._sqlite.exec(readFileSync(new URL('../migrations/0008_demand_scan_breaker_observability.sql', import.meta.url), 'utf8'));
  const cols = db._sqlite.prepare(`PRAGMA table_info(demand_scan_source_runs)`).all();
  for (const name of ['breaker_state', 'consecutive_failures', 'cooldown_ms']) {
    const col = cols.find((c) => c.name === name);
    assert.ok(col, name);
    assert.equal(col.notnull, 0, name + ' nullable');
    assert.equal(col.dflt_value, null, name + ' no default');
  }
  const old = db._sqlite.prepare(`SELECT breaker_state,consecutive_failures,cooldown_ms FROM demand_scan_source_runs WHERE scan_id='old'`).get();
  assert.deepEqual({ ...old }, { breaker_state: null, consecutive_failures: null, cooldown_ms: null });
});

test('recordDemandScanSourceRun snapshots OPEN/HALF_OPEN/missing health', async () => {
  const db = demandSchemaDb({ withBreakerColumns: true });
  db._sqlite.prepare(`INSERT INTO demand_source_health (source,state,consecutive_failures,cooldown_ms) VALUES ('src_a','OPEN',3,1800000)`).run();
  assert.equal(await recordDemandScanSourceRun(db, scanMetrics()), true);
  let row = db._sqlite.prepare(`SELECT breaker_state,consecutive_failures,cooldown_ms FROM demand_scan_source_runs WHERE scan_id='scan-1'`).get();
  assert.deepEqual({ ...row }, { breaker_state: 'OPEN', consecutive_failures: 3, cooldown_ms: 1800000 });

  db._sqlite.prepare(`UPDATE demand_source_health SET state='HALF_OPEN' WHERE source='src_a'`).run();
  assert.equal(await recordDemandScanSourceRun(db, scanMetrics({ scan_id: 'scan-2' })), true);
  row = db._sqlite.prepare(`SELECT breaker_state FROM demand_scan_source_runs WHERE scan_id='scan-2'`).get();
  assert.equal(row.breaker_state, 'HALF_OPEN');

  // Missing health row: snapshot stays NULL, metrics still write.
  assert.equal(await recordDemandScanSourceRun(db, scanMetrics({ scan_id: 'scan-3', source: 'unknown_src' })), true);
  row = db._sqlite.prepare(`SELECT breaker_state,consecutive_failures,cooldown_ms FROM demand_scan_source_runs WHERE scan_id='scan-3'`).get();
  assert.deepEqual({ ...row }, { breaker_state: null, consecutive_failures: null, cooldown_ms: null });

  // Explicit snapshot from the caller wins over the health row.
  assert.equal(await recordDemandScanSourceRun(db, scanMetrics({
    scan_id: 'scan-4', breaker_state: 'CLOSED', consecutive_failures: 0, cooldown_ms: 900000,
  })), true);
  row = db._sqlite.prepare(`SELECT breaker_state,consecutive_failures FROM demand_scan_source_runs WHERE scan_id='scan-4'`).get();
  assert.deepEqual({ ...row }, { breaker_state: 'CLOSED', consecutive_failures: 0 });
});

test('recordDemandScanSourceRun falls back on pre-0008 schema (prod before apply)', async () => {
  const db = demandSchemaDb({ withBreakerColumns: false });
  db._sqlite.prepare(`INSERT INTO demand_source_health (source,state,consecutive_failures,cooldown_ms) VALUES ('src_a','OPEN',3,1800000)`).run();
  assert.equal(await recordDemandScanSourceRun(db, scanMetrics()), true);
  const row = db._sqlite.prepare(`SELECT source_status,http_status FROM demand_scan_source_runs WHERE scan_id='scan-1'`).get();
  assert.deepEqual({ ...row }, { source_status: 'HTTP_ERROR', http_status: 500 });
});

// ---- 2b. PR #104: MCP handshake probe ----------------------------------------

test('probe: no token exits gracefully, token picked by env-name priority', async () => {
  assert.deepEqual(TOKEN_ENV_NAMES, ['ATLAS_MCP_ACCESS_TOKEN', 'MCP_ACCESS_TOKEN', 'MCP_BEARER_TOKEN']);
  assert.equal(pickToken({}), null);
  assert.equal(pickToken({ MCP_BEARER_TOKEN: ' x ' }).name, 'MCP_BEARER_TOKEN');
  assert.equal(pickToken({ MCP_BEARER_TOKEN: 'b', ATLAS_MCP_ACCESS_TOKEN: 'a' }).name, 'ATLAS_MCP_ACCESS_TOKEN');
  const lines = [];
  const result = await runProbe({ env: {}, log: (l) => lines.push(l) });
  assert.equal(result.ok, true);
  assert.equal(result.skipped, true);
  assert.match(lines.join('\n'), /BLOCKED: no test access token/);
});

test('probe: handshake + tools/list + health, token never printed', async () => {
  const secret = 'test-token-value-must-not-appear';
  const calls = [];
  const fetchFn = async (url, init) => {
    const payload = JSON.parse(init.body);
    calls.push({ url, method: payload.method, auth: init.headers.authorization });
    const respond = (obj, status = 200, headers = {}) => ({
      status,
      headers: { get: (n) => headers[n.toLowerCase()] ?? null },
      text: async () => JSON.stringify(obj),
    });
    if (payload.method === 'initialize') {
      return respond({ jsonrpc: '2.0', id: payload.id, result: { protocolVersion: '2025-03-26', serverInfo: { name: 'ATLAS' } } }, 200, { 'mcp-session-id': 'sess-1' });
    }
    if (payload.method === 'notifications/initialized') return respond({}, 202);
    if (payload.method === 'tools/list') {
      return respond({ jsonrpc: '2.0', id: payload.id, result: { tools: [{ name: 'health' }, { name: 'read_state' }] } });
    }
    if (payload.method === 'tools/call') {
      assert.equal(payload.params.name, 'health');
      return respond({ jsonrpc: '2.0', id: payload.id, result: { isError: false, content: [] } });
    }
    throw new Error('unexpected method ' + payload.method);
  };
  const lines = [];
  const result = await runProbe({ env: { MCP_ACCESS_TOKEN: secret }, fetchFn, log: (l) => lines.push(l) });
  assert.equal(result.ok, true);
  assert.equal(result.tool_count, 2);
  assert.equal(result.health_checked, true);
  assert.deepEqual(calls.map((c) => c.method), ['initialize', 'notifications/initialized', 'tools/list', 'tools/call']);
  assert.ok(calls.every((c) => c.auth === `Bearer ${secret}`));
  assert.doesNotMatch(lines.join('\n'), new RegExp(secret));
  assert.match(lines.join('\n'), /MCP_ACCESS_TOKEN/);
});

// ---- 3. Clean v1 retirement switch -------------------------------------------

test('clean-v1 retirement: default off serves, on returns 410 to official offer', async () => {
  const worker = createCleanV1Worker();
  const healthOff = await worker.fetch(new Request('https://clean.example/health'), {});
  assert.equal((await healthOff.json()).retired, false);
  const healthFalse = await worker.fetch(new Request('https://clean.example/health'), { CLEAN_V1_RETIRED: 'false' });
  assert.equal((await healthFalse.json()).retired, false);
  const previewReq = () => new Request('https://clean.example/x402/clean_v1/preview?format=csv', {
    method: 'POST', headers: { 'content-type': 'text/csv' }, body: 'a,b\n1,2\n',
  });

  const on = await worker.fetch(previewReq(), {});
  assert.notEqual(on.status, 410);

  const retired = await worker.fetch(previewReq(), { CLEAN_V1_RETIRED: 'true' });
  assert.equal(retired.status, 410);
  const retiredBody = await retired.json();
  assert.equal(retiredBody.code, 'CLEAN_V1_RETIRED');
  assert.match(retiredBody.official_offer, /\/offer$/);
  assert.match(retiredBody.message, /official ATLAS offer is live/);
  assert.equal(retiredBody.offer_status, 'ACTIVE');

  const paid = await worker.fetch(
    new Request('https://clean.example/x402/clean_v1', { method: 'POST', body: 'a,b\n1,2\n' }),
    { CLEAN_V1_RETIRED: 'true' },
  );
  assert.equal(paid.status, 410);

  const health = await worker.fetch(new Request('https://clean.example/health'), { CLEAN_V1_RETIRED: 'true' });
  assert.equal(health.status, 200);
  assert.equal((await health.json()).retired, true);
});

// ---- 4. End-to-end mock human journey ----------------------------------------

test('e2e mock journey: landing -> preview -> paused checkout/quote -> delivery -> retention', async () => {
  // 1. Landing (paused truth + preview form).
  const landing = renderLandingPage({ active: false, origin: 'https://atlas.example' });
  assert.match(landing, /PAUSED/);
  assert.match(landing, /id="preview-run"/);

  // 2. Free preview of the customer's CSV (no storage).
  const csv = 'name,email\n alpha ,a@example.com\nbeta,\nalpha,a@example.com\n';
  const previewRes = await handleFreePreview(
    previewRequest(JSON.stringify({ csv })), enc(JSON.stringify({ csv })),
    { active: false, origin: 'https://atlas.example' },
  );
  assert.equal(previewRes.status, 200);
  const preview = await previewRes.json();
  assert.equal(preview.qa.rows_in, 3);
  assert.equal(preview.qa.rows_out, 2);
  assert.equal(preview.stored, false);

  // 3. Checkout while paused: honest 503, mock labeled, nothing accepted.
  const checkout = handleHumanCheckout({ active: false, origin: 'https://atlas.example', rows: preview.qa.rows_out });
  assert.equal(checkout.status, 503);
  const checkoutBody = await checkout.json();
  assert.equal(checkoutBody.error, 'OFFER_PAUSED');
  assert.equal(checkoutBody.payment_mode, 'PAUSED');

  // 4. Mock quote + delivery artifact on a local D1 shim: quote recorded,
  //    cleaned file stored with hash, mock email "delivered".
  const db = makeD1();
  db._sqlite.exec(`CREATE TABLE order_ledger (order_id TEXT PRIMARY KEY, client_email TEXT, tx_hash TEXT,
    quote_ref TEXT, status TEXT, created_at TEXT DEFAULT (datetime('now')), updated_at TEXT)`);
  await ensureOrderSchema(db);
  await ensureCommercialSchema(db);
  const quote = await createQuote(db, { client_email: 'a@example.com', agreed_amount: 0.01, note: 'MOCK journey' });
  assert.equal(quote.status, 'ACTIVE');

  const qa = cleanAndQA({ test_mode: true }, { payment_status: 'MOCK_PAID' }, [
    { name: ' alpha ', email: 'a@example.com' },
    { name: 'beta', email: '' },
    { name: 'alpha', email: 'a@example.com' },
  ]);
  assert.equal(qa.qa_passed, true);
  assert.equal(qa.rows_out, 2);
  const artifact = serializeCsv(qa.clean_rows, ['name', 'email']);
  const storage = getFileStorage({});
  const put = await storage.put(db, 'ORD-MOCK-1', 'cleaned', 'cleaned.csv', artifact);
  assert.ok(put.sha256);
  const got = await storage.get(db, 'ORD-MOCK-1', 'cleaned');
  assert.deepEqual([...got.bytes], [...artifact]);

  const email = getEmailProvider({ EMAIL_PROVIDER: 'MOCK' });
  const sent = await email.send({ to: 'a@example.com', subject: 'ATLAS cleaned file (MOCK)', text: qa.qa_report });
  assert.equal(sent.ok, true);
  assert.match(sent.provider_message_id, /^mock-/);

  // 5. Retention: delivered 8 days ago -> file body deleted, metadata kept.
  db._sqlite.prepare(`INSERT INTO order_ledger (order_id,client_email,status,created_at,updated_at)
    VALUES ('ORD-MOCK-1','a@example.com','DELIVERED',datetime('now','-8 days'),datetime('now','-8 days'))`).run();
  const summary = await runRetention(db, { env: {} });
  assert.equal(summary.files_deleted, 1);
  assert.equal(await storage.get(db, 'ORD-MOCK-1', 'cleaned'), null);
  const ledger = db._sqlite.prepare(`SELECT status FROM order_ledger WHERE order_id='ORD-MOCK-1'`).get();
  assert.equal(ledger.status, 'DELIVERED'); // metadata kept 12 months
});
