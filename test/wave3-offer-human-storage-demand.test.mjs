// Wave 3 tests (2026-12-15): one official offer + anti-arbitrage tiers,
// human landing/support/checkout (truthful while PAUSED), R2+SHA-256
// storage with D1 fallback, demand-window instrumentation, test-harness
// removal from production MCP, migration 0010, typecheck config.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import {
  OFFICIAL_OFFER, OFFER_TIERS, PREVIEW_TIER, TRIAL_TIER, STANDARD_TIER,
  tierForRows, publicOfferSummary, trialAlreadyUsed,
} from '../src/core/offer.js';
import { renderLandingPage, renderSupportPage, handleHumanCheckout } from '../src/human/pages.js';
import { getFileStorage, sha256Hex } from '../src/orders/storage.js';
import { ensureOrderSchema } from '../src/orders/schema.js';
import { getDemandStatus, startDemandWindow, hasPayOrTrialIntent, DEMAND_CRITERION } from '../src/autonomy/demand-status.js';
import { MCP_TOOLS, REQUIRED_SCOPE_BY_TOOL } from '../src/mcp/tools-registry.js';
import { agentCard, x402Requirements } from '../src/autonomy/p1.js';
import { buildCatalog } from '../src/autonomy/p2.js';
import { commerceManifest } from '../src/autonomy/p3.js';
import { cleanAndQA } from '../src/orders/intake.js';
import { getPaidOfferReadinessError } from '../src/core/paidOfferReadiness.js';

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

function makeR2() {
  const objects = new Map();
  return {
    objects,
    async put(key, bytes, opts) { objects.set(key, { bytes: new Uint8Array(bytes), opts }); },
    async get(key) {
      const o = objects.get(key);
      if (!o) return null;
      return { arrayBuffer: async () => o.bytes.buffer.slice(o.bytes.byteOffset, o.bytes.byteOffset + o.bytes.byteLength) };
    },
    async delete(key) { objects.delete(key); },
  };
}

// ---- 1. One official offer -------------------------------------------------

test('official offer: one product, one engine, anti-arbitrage tiers', () => {
  assert.equal(OFFICIAL_OFFER.product_id, 'atlas_ai_data_qa_v1');
  assert.equal(OFFICIAL_OFFER.default_status, 'PAUSED');
  assert.equal(OFFICIAL_OFFER.engine.module, 'src/data-cleaning/engine.js');
  assert.equal(OFFICIAL_OFFER.engine.deprecated_engines[0].id, 'clean-v1');
  assert.deepEqual(OFFER_TIERS.map(t => [t.id, t.price_usdc, t.max_rows]),
    [['preview', 0, 100], ['trial', 0.01, 200], ['agent', 1, 1000], ['standard', 15, 5000]]);
  // Anti-arbitrage: preview output is truncated; trial is one-per-customer;
  // repeatable standard price scales with rows.
  assert.equal(PREVIEW_TIER.output, 'TRUNCATED_PREVIEW');
  assert.equal(TRIAL_TIER.per_customer_limit, 1);
  assert.equal(STANDARD_TIER.per_customer_limit, null);
  assert.equal(tierForRows(10).id, 'preview');
  assert.equal(tierForRows(200).id, 'trial');
  assert.equal(tierForRows(200, { trialAvailable: false }).id, 'agent');
  assert.equal(tierForRows(1000).id, 'agent');
  assert.equal(PREVIEW_TIER.max_output_rows, 10);
  assert.equal(tierForRows(5000).id, 'standard');
  assert.equal(tierForRows(5001), null);
  const paused = publicOfferSummary({ active: false, origin: 'https://atlas.example' });
  assert.equal(paused.offer_status, 'PAUSED');
  assert.match(paused.message, /Do not submit payment/);
  assert.equal(paused.payment_mode, 'PAUSED');
  assert.equal(publicOfferSummary({ active: true }).payment_mode, 'X402_LIVE');
});

test('trial eligibility: prior trial order blocks repeat, fails closed on error', async () => {
  const db = makeD1();
  db._sqlite.exec(`CREATE TABLE order_ledger (order_id TEXT, client_email TEXT, product_id TEXT,
    price_source TEXT, expected_amount REAL, status TEXT)`);
  assert.equal(await trialAlreadyUsed(db, 'a@example.com'), false);
  db._sqlite.prepare(`INSERT INTO order_ledger VALUES ('O1','A@Example.com','atlas_ai_data_qa_v1','TRIAL',0.01,'DELIVERED')`).run();
  assert.equal(await trialAlreadyUsed(db, 'a@example.com'), true);
  assert.equal(await trialAlreadyUsed(db, 'b@example.com'), false);
  const broken = { prepare() { throw new Error('boom'); } };
  assert.equal(await trialAlreadyUsed(broken, 'a@example.com'), true);
});

test('surfaces read tiers/product from the offer module', async () => {
  const card = agentCard('https://atlas.example');
  assert.equal(card.offer.product_id, 'atlas_ai_data_qa_v1');
  assert.equal(card.offer.tiers.length, 4);
  assert.match(card.skills[0].description, /5,000 rows/);
  const req = x402Requirements('https://atlas.example', { wallet: '0x1111111111111111111111111111111111111111', asset: '0x2222222222222222222222222222222222222222' });
  assert.deepEqual(req.accepts.map(a => a.amount), ['10000', '1000000', '15000000']);
  assert.match(req.resource.url, /\/x402\/atlas_ai_data_qa_v1$/);
  const manifest = commerceManifest('https://atlas.example');
  assert.equal(manifest.offer.tiers[3].price_usdc, 15);
  assert.equal(manifest.pricing.mode, 'FIXED_TIERS');
  assert.equal(manifest.pricing.tiers[1].max_rows, 200);
  const db = { prepare() { return { run: async () => ({}), all: async () => ({ results: [
    { product_id: 'atlas_ai_data_qa_v1', name: 'x', description: 'y', unit: 'dataset', price_usdc: 15, pricing_mode: 'FIXED', status: 'ACTIVE', version: 1 },
  ] }) }; } };
  const catalog = await buildCatalog(db, 'https://atlas.example');
  assert.equal(catalog.offer.offer_status, 'ACTIVE');
  assert.equal(catalog.offer.tiers.length, 4);
  assert.match(catalog.products[0].order_endpoint, /\/x402\/atlas_ai_data_qa_v1$/);
  assert.equal(catalog.products[0].pricing_mode, 'FIXED_TIERS');
});

test('intake cleaning delegates to the official engine, report format preserved', () => {
  const rows = [
    { ' name ': ' alpha ', v: '1' }, { name: 'alpha', v: '1' },
    { name: '', v: '' }, { name: 'beta', v: '2' },
  ];
  const qa = cleanAndQA({ test_mode: true }, { payment_status: 'PAID' }, rows);
  assert.equal(qa.qa_passed, true);
  assert.equal(qa.rows_in, 4);
  assert.equal(qa.rows_out, 2);
  assert.match(qa.qa_report, /dropped_empty=1/);
  assert.match(qa.qa_report, /duplicates_removed=1/);
  assert.deepEqual(qa.clean_rows[0], { name: 'alpha', v: '1' });
});

// ---- 2. Human path -----------------------------------------------------------

test('landing page is Arabic+English, shows tiers, truthful while paused', () => {
  const html = renderLandingPage({ active: false, origin: 'https://atlas.example' });
  assert.match(html, /PAUSED/);
  assert.match(html, /لا ترسل أي دفعة/);
  assert.match(html, /Do not submit payment/);
  assert.match(html, /Email delivery is not promised/);
  assert.match(html, /1 USDC/);
  assert.match(html, /0\.01 USDC/);
  assert.match(html, /15 USDC/);
  assert.match(html, /5,000/);
  assert.match(html, /\/support/);
  const live = renderLandingPage({ active: true, origin: 'https://atlas.example' });
  assert.doesNotMatch(live, /Do not submit payment/);
});

test('support page states refund/retention policy durations', () => {
  const html = renderSupportPage({ active: false });
  assert.match(html, /72 ساعة/);
  assert.match(html, /72 hours/);
  assert.match(html, /7 أيام/);
  assert.match(html, /7 days/);
  assert.match(html, /12 شهراً/);
  assert.match(html, /12 months/);
  assert.match(html, /PAUSED/);
});

test('human checkout: honest 503 while paused or not ready, x402 handoff when live', async () => {
  const paused = handleHumanCheckout({ active: false, origin: 'https://atlas.example' });
  assert.equal(paused.status, 503);
  const pausedBody = await paused.json();
  assert.equal(pausedBody.error, 'OFFER_PAUSED');
  assert.equal(pausedBody.payment_mode, 'PAUSED');
  assert.match(pausedBody.message, /Do not submit payment/);

  const notReady = handleHumanCheckout({ active: true, readinessError: 'PAID_DELIVERY_PROVIDER_NOT_LIVE', origin: 'https://atlas.example', emailProvider: 'MOCK' });
  assert.equal(notReady.status, 503);
  assert.equal((await notReady.json()).error, 'CHECKOUT_NOT_READY');

  const live = handleHumanCheckout({ active: true, readinessError: null, origin: 'https://atlas.example', tierId: 'standard' });
  assert.equal(live.status, 200);
  const liveBody = await live.json();
  assert.equal(liveBody.payment.protocol, 'x402');
  assert.match(liveBody.payment.resource, /\/x402\/atlas_ai_data_qa_v1$/);
  assert.equal(liveBody.tier.price_usdc, 15);
  assert.equal(liveBody.payment_mode, 'X402_LIVE');
  assert.equal(liveBody.email_delivery, 'NOT_PROMISED');
  assert.match(liveBody.payment.instructions, /immediate in the API response/);
});

// ---- 3. R2 + hash storage ----------------------------------------------------

test('D1 fallback storage stores and verifies SHA-256', async () => {
  const db = makeD1();
  db._sqlite.exec(`CREATE TABLE order_ledger (order_id TEXT PRIMARY KEY, client_email TEXT, tx_hash TEXT,
    quote_ref TEXT, status TEXT, created_at TEXT DEFAULT (datetime('now')), updated_at TEXT)`);
  await ensureOrderSchema(db);
  const storage = getFileStorage({});
  assert.equal(storage.kind, 'D1');
  const bytes = new TextEncoder().encode('name,v\nalpha,1\n');
  const put = await storage.put(db, 'ORD-1', 'original', 'in.csv', bytes);
  assert.equal(put.sha256, await sha256Hex(bytes));
  assert.equal(put.hash_persisted, true);
  const row = db._sqlite.prepare(`SELECT sha256, byte_size, storage_backend FROM order_files WHERE order_id='ORD-1'`).get();
  assert.equal(row.sha256, put.sha256);
  assert.equal(row.byte_size, bytes.length);
  assert.equal(row.storage_backend, 'D1');
  const got = await storage.get(db, 'ORD-1', 'original');
  assert.deepEqual([...got.bytes], [...bytes]);
  // Tamper detection: corrupt the stored body, get must throw.
  db._sqlite.prepare(`UPDATE order_files SET content_base64 = ? WHERE order_id='ORD-1'`)
    .run(Buffer.from('tampered').toString('base64'));
  await assert.rejects(storage.get(db, 'ORD-1', 'original'), /FILE_HASH_MISMATCH/);
});

test('R2 storage when FILES_R2 bound: bytes in bucket, metadata+hash in D1', async () => {
  const db = makeD1();
  db._sqlite.exec(`CREATE TABLE order_ledger (order_id TEXT PRIMARY KEY, client_email TEXT, tx_hash TEXT,
    quote_ref TEXT, status TEXT, created_at TEXT DEFAULT (datetime('now')), updated_at TEXT)`);
  await ensureOrderSchema(db);
  const bucket = makeR2();
  const storage = getFileStorage({ FILES_R2: bucket });
  assert.equal(storage.kind, 'R2');
  const bytes = new TextEncoder().encode('a,b\n1,2\n');
  const put = await storage.put(db, 'ORD-2', 'clean_csv', 'clean.csv', bytes);
  assert.equal(put.storage_backend, 'R2');
  assert.equal(bucket.objects.size, 1);
  assert.equal(bucket.objects.get('orders/ORD-2/clean_csv').opts.customMetadata.sha256, put.sha256);
  const row = db._sqlite.prepare(`SELECT content_base64, sha256, storage_backend, r2_key FROM order_files WHERE order_id='ORD-2'`).get();
  assert.equal(row.content_base64, '');
  assert.equal(row.storage_backend, 'R2');
  assert.equal(row.r2_key, 'orders/ORD-2/clean_csv');
  const got = await storage.get(db, 'ORD-2', 'clean_csv');
  assert.deepEqual([...got.bytes], [...bytes]);
  // Duplicate put fails closed and does not overwrite the object.
  await assert.rejects(storage.put(db, 'ORD-2', 'clean_csv', 'other.csv', new TextEncoder().encode('x')), /UNIQUE/);
  assert.deepEqual([...bucket.objects.get('orders/ORD-2/clean_csv').bytes], [...bytes]);
  // Missing binding on read fails closed, never silent null.
  await assert.rejects(getFileStorage({}).get(db, 'ORD-2', 'clean_csv'), /STORAGE_R2_BINDING_MISSING/);
  // Retention delete removes object + metadata.
  const del = await storage.deleteOrderFiles(db, 'ORD-2');
  assert.equal(del.r2_objects_deleted, 1);
  assert.equal(bucket.objects.size, 0);
  assert.equal(db._sqlite.prepare(`SELECT COUNT(*) c FROM order_files WHERE order_id='ORD-2'`).get().c, 0);
});

test('pre-0010 schema: D1 put/get still work, hash returned but not persisted', async () => {
  const db = makeD1();
  db._sqlite.exec(`CREATE TABLE order_files (id INTEGER PRIMARY KEY AUTOINCREMENT, order_id TEXT NOT NULL,
    file_kind TEXT NOT NULL, file_name TEXT NOT NULL, content_base64 TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')), UNIQUE(order_id,file_kind))`);
  const storage = getFileStorage({});
  const bytes = new TextEncoder().encode('legacy');
  const put = await storage.put(db, 'ORD-3', 'original', 'in.csv', bytes);
  assert.equal(put.hash_persisted, false);
  assert.equal(put.sha256, await sha256Hex(bytes));
  const got = await storage.get(db, 'ORD-3', 'original');
  assert.equal(new TextDecoder().decode(got.bytes), 'legacy');
});

test('readiness gate accepts FILES_R2 binding name', () => {
  const base = { PAYMENT_PROVIDER: 'BASE_RPC', ATLAS_WALLET_ADDRESS: '0x1111111111111111111111111111111111111111',
    FILE_STORAGE: 'R2', DELIVERY_PROVIDER: 'A2A', DB: {} };
  assert.equal(getPaidOfferReadinessError({ ...base, FILES_R2: {} }), null);
  assert.equal(getPaidOfferReadinessError(base), 'PAID_STORAGE_PROVIDER_NOT_READY');
});

// ---- 4. Demand instrumentation ------------------------------------------------

function demandDb() {
  const db = makeD1();
  db._sqlite.exec(`CREATE TABLE demand_signals (id INTEGER PRIMARY KEY AUTOINCREMENT, source TEXT NOT NULL,
    signal_key TEXT NOT NULL, request_summary TEXT, score REAL DEFAULT 0, status TEXT DEFAULT 'NEW',
    source_url TEXT, last_verified_at TEXT, intent TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT)`);
  return db;
}
function addSignal(db, { source, summary = 'need csv cleaning', status = 'QUALIFIED', created, intent = null }) {
  db._sqlite.prepare(`INSERT INTO demand_signals (source, signal_key, request_summary, status, created_at, intent)
    VALUES (?, ?, ?, ?, ?, ?)`).run(source, source + created + summary, summary, status, created, intent);
}

test('demand status: not started while paused, honest zeros, pre-window separate', async () => {
  const db = demandDb();
  addSignal(db, { source: 'agent_job_public_mcp', created: '2026-12-01 00:00:00', intent: 'PAY' });
  const status = await getDemandStatus(db, { offerActive: false });
  assert.equal(status.window.started, false);
  assert.equal(status.window.state, 'NOT_STARTED');
  assert.equal(status.qualified_count, 0);
  assert.equal(status.pay_or_trial_intent_count, 0);
  assert.equal(status.pre_window_qualified_count, 1);
  assert.equal(status.criterion_met, false);
  assert.deepEqual(status.criterion, { ...DEMAND_CRITERION });
});

test('demand status: 14-day window counts only in-window qualified, criterion 3/2/1', async () => {
  const db = demandDb();
  await startDemandWindow(db, { startedAt: '2026-12-15T00:00:00Z', note: 'test' });
  addSignal(db, { source: 'src_a', created: '2026-12-14 23:59:59', intent: 'PAY' }); // before window
  addSignal(db, { source: 'src_a', created: '2026-12-16 10:00:00', summary: 'willing to pay for csv cleaning' });
  addSignal(db, { source: 'src_b', created: '2026-12-20 10:00:00', summary: 'need data qa' });
  addSignal(db, { source: 'src_b', created: '2026-12-28 23:59:59', summary: 'trial please' });
  addSignal(db, { source: 'src_c', created: '2026-12-29 00:00:00', intent: 'PAY' }); // after window
  addSignal(db, { source: 'src_c', created: '2026-12-17 10:00:00', status: 'NEW', intent: 'PAY' }); // not qualified
  const status = await getDemandStatus(db, { now: new Date('2026-12-21T00:00:00Z'), offerActive: true });
  assert.equal(status.window.started, true);
  assert.equal(status.window.state, 'RUNNING');
  assert.equal(status.window.ends_at, '2026-12-29T00:00:00.000Z');
  assert.equal(status.qualified_count, 3);
  assert.equal(status.distinct_sources, 2);
  assert.deepEqual(status.sources, ['src_a', 'src_b']);
  assert.equal(status.pay_or_trial_intent_count, 2);
  assert.equal(status.criterion_met, true);
  await assert.rejects(startDemandWindow(db, { startedAt: '2026-12-16T00:00:00Z' }), /ALREADY_STARTED/);
});

test('pay/trial intent detection is conservative', () => {
  assert.equal(hasPayOrTrialIntent({ intent: 'PAY', request_summary: 'x' }), true);
  assert.equal(hasPayOrTrialIntent({ intent: 'NONE', request_summary: 'willing to pay' }), false);
  assert.equal(hasPayOrTrialIntent({ request_summary: 'looking for csv cleaning help' }), false);
  assert.equal(hasPayOrTrialIntent({ request_summary: 'budget approved, need quote' }), true);
});

// ---- 5. Harness removal, migration, typecheck, deps ---------------------------

test('test harness is not reachable from production MCP or routes', () => {
  assert.ok(!MCP_TOOLS.some(t => t.name === 'run_commercial_integration'));
  assert.ok(!('run_commercial_integration' in REQUIRED_SCOPE_BY_TOOL));
  const index = readFileSync(new URL('../src/index.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(index, /from '\.\/commercial\/testHarness\.js'/);
  assert.doesNotMatch(index, /runCommercialIntegration\(/);
  // Human + demand routes are wired.
  assert.match(index, /pathname === "\/offer"/);
  assert.match(index, /pathname === "\/support"/);
  assert.match(index, /pathname === "\/checkout"/);
  assert.match(index, /pathname === "\/demand\/status"/);
});

test('migration 0010 adds hash/storage/intent/window schema on fresh DB', () => {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(`CREATE TABLE order_files (id INTEGER PRIMARY KEY, order_id TEXT, file_kind TEXT,
    file_name TEXT, content_base64 TEXT NOT NULL);
    CREATE TABLE demand_signals (id INTEGER PRIMARY KEY, source TEXT, status TEXT);`);
  const sql = readFileSync(new URL('../migrations/0010_wave3_offer_storage_demand.sql', import.meta.url), 'utf8');
  sqlite.exec(sql);
  const fileCols = sqlite.prepare(`PRAGMA table_info(order_files)`).all().map(r => r.name);
  for (const c of ['sha256', 'byte_size', 'storage_backend', 'r2_key']) assert.ok(fileCols.includes(c), c);
  const demandCols = sqlite.prepare(`PRAGMA table_info(demand_signals)`).all().map(r => r.name);
  assert.ok(demandCols.includes('intent'));
  const tables = sqlite.prepare(`SELECT name FROM sqlite_master WHERE type='table'`).all().map(r => r.name);
  assert.ok(tables.includes('demand_measurement_window'));
});

test('typecheck config + dev tooling moved to devDependencies', () => {
  const tsconfig = JSON.parse(readFileSync(new URL('../tsconfig.json', import.meta.url), 'utf8'));
  assert.equal(tsconfig.compilerOptions.noEmit, true);
  assert.equal(tsconfig.compilerOptions.checkJs, false);
  assert.equal(tsconfig.compilerOptions.skipLibCheck, true);
  assert.ok(tsconfig.include.some(p => p.includes('src/**/*.ts')));
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(pkg.scripts.typecheck, 'tsc --noEmit -p tsconfig.json');
  for (const dev of ['typescript', 'wrangler', '@cloudflare/workers-types']) {
    assert.ok(pkg.devDependencies[dev], dev + ' in devDependencies');
    assert.ok(!pkg.dependencies[dev], dev + ' not in dependencies');
  }
  // Runtime deps provably used in src stay.
  for (const dep of ['ethers', '@cloudflare/playwright', 'xlsx', '@cloudflare/workers-oauth-provider']) {
    assert.ok(pkg.dependencies[dep], dep + ' stays a runtime dependency');
  }
  const wrangler = readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf8');
  assert.match(wrangler, /# \[\[r2_buckets\]\]/);
  assert.doesNotMatch(wrangler, /^\[\[r2_buckets\]\]/m);
  assert.match(wrangler, /EMAIL_PROVIDER = "MOCK"/);
});
