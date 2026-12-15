// CEO launch 2026-12-16 tests: tiered x402 (trial/agent/standard),
// atomic trial claim, direct API delivery, confirmation-depth 202 +
// recovery, discovery completeness, preview upgrade, demand window gate,
// clean-v1 retirement. Local fixtures only — no real payment/email.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import {
  OFFER_TIERS, PAID_TIERS, tierForRows, paidTierByBaseUnits,
  claimTrial, releaseTrialClaim, trialAlreadyUsed, publicOfferSummary,
} from '../src/core/offer.js';
import { x402Requirements, agentCard } from '../src/autonomy/p1.js';
import { buildCatalog } from '../src/autonomy/p2.js';
import { commerceManifest } from '../src/autonomy/p3.js';
import { buildPreview, handleFreePreview, PREVIEW_MAX_INPUT_ROWS } from '../src/human/preview.js';
import { renderLandingPage, handleHumanCheckout } from '../src/human/pages.js';
import { processOrder, completePendingX402Order, recoverPendingX402Orders } from '../src/orders/intake.js';
import { ensureOrderSchema } from '../src/orders/schema.js';
import { ensureCommercialSchema } from '../src/commercial/control.js';
import { getFileStorage } from '../src/orders/storage.js';
import { classifyIntent, startDemandWindow, getDemandStatus } from '../src/autonomy/demand-status.js';
import { getPaidOfferReadinessError } from '../src/core/paidOfferReadiness.js';
import { MCP_TOOLS, REQUIRED_SCOPE_BY_TOOL, FOUNDER_GATED_TOOLS } from '../src/mcp/tools-registry.js';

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

const WALLET_A = '0x' + 'a'.repeat(40);
const WALLET_B = '0x' + 'b'.repeat(40);

async function makeOrderDb() {
  const db = makeD1();
  db._sqlite.exec(`CREATE TABLE order_ledger (order_id TEXT PRIMARY KEY, client_email TEXT, tx_hash TEXT,
    quote_ref TEXT, status TEXT, created_at TEXT DEFAULT (datetime('now')), updated_at TEXT, error TEXT)`);
  db._sqlite.exec(`CREATE TABLE event_log (id INTEGER PRIMARY KEY AUTOINCREMENT, source TEXT, external_id TEXT,
    payload_json TEXT, status TEXT, error TEXT, created_at TEXT DEFAULT (datetime('now')), UNIQUE(source, external_id))`);
  await ensureOrderSchema(db);
  await ensureCommercialSchema(db);
  await db.prepare("INSERT INTO products (product_id,name,description,unit,price_usdc,pricing_mode,status,version) VALUES (?,?,?,?,?,?,?,1)")
    .bind('atlas_ai_data_qa_v1', 'ATLAS Pre-Import Data QA', 'fixture', 'order', 15, 'FIXED_TIERS', 'ACTIVE').run();
  return db;
}

function orderEnv(overrides = {}) {
  return {
    PAYMENT_PROVIDER: 'MOCK', PAYMENT_MOCK_SCENARIO: 'valid', PAYMENT_MOCK_AMOUNT_USDC: '1',
    ATLAS_WALLET_ADDRESS: '0x1111111111111111111111111111111111111111',
    EMAIL_PROVIDER: 'MOCK', DELIVERY_PROVIDER: 'API', FILE_STORAGE: 'LOCAL',
    X402_CONFIRMATION_RETRIES: '0', X402_CONFIRMATION_DELAY_MS: '0',
    ...overrides,
  };
}

test('tiers: preview/trial/agent/standard with per-tier price_source', () => {
  assert.deepEqual(OFFER_TIERS.map(t => [t.id, t.price_usdc, t.max_rows, t.price_source]), [
    ['preview', 0, 100, 'FREE_PREVIEW'],
    ['trial', 0.01, 200, 'X402_TRIAL'],
    ['agent', 1, 1000, 'X402_AGENT'],
    ['standard', 15, 5000, 'X402_STANDARD'],
  ]);
  assert.equal(paidTierByBaseUnits('10000').id, 'trial');
  assert.equal(paidTierByBaseUnits('1000000').id, 'agent');
  assert.equal(paidTierByBaseUnits('15000000').id, 'standard');
  assert.equal(paidTierByBaseUnits('500000'), null);
  assert.equal(tierForRows(50).id, 'trial'); // preview QA free, full file needs paid
  assert.equal(tierForRows(50, { trialAvailable: false }).id, 'agent');
  assert.equal(tierForRows(1001).id, 'standard');
  const live = publicOfferSummary({ active: true, origin: 'https://atlas.example' });
  assert.equal(live.payment_mode, 'X402_LIVE');
  assert.doesNotMatch(JSON.stringify(live), /MOCK_ONLY|FOUNDER_QUOTE/);
  assert.match(live.delivery, /Email delivery is not promised/);
});

test('trial claim: atomic email+wallet, repeat refused, partial rollback, release', async () => {
  const db = await makeOrderDb();
  const first = await claimTrial(db, { clientEmail: 'A@Example.com', payerWallet: WALLET_A, claimRef: 'nonce-1' });
  assert.equal(first.ok, true);
  // Same email, different wallet -> refused, and wallet B is NOT burned.
  const repeatEmail = await claimTrial(db, { clientEmail: 'a@example.com', payerWallet: WALLET_B, claimRef: 'nonce-2' });
  assert.deepEqual(repeatEmail, { ok: false, error: 'TRIAL_ALREADY_USED' });
  assert.equal(await trialAlreadyUsed(db, 'other@example.com', WALLET_B), false);
  // Same wallet, different email -> refused.
  const repeatWallet = await claimTrial(db, { clientEmail: 'other@example.com', payerWallet: WALLET_A, claimRef: 'nonce-3' });
  assert.equal(repeatWallet.ok, false);
  // Wallet B + fresh email still works (partial claim was rolled back).
  const second = await claimTrial(db, { clientEmail: 'other@example.com', payerWallet: WALLET_B, claimRef: 'nonce-4' });
  assert.equal(second.ok, true);
  // Release (verify-rejected path) frees both identities.
  await releaseTrialClaim(db, 'nonce-4');
  assert.equal(await trialAlreadyUsed(db, 'other@example.com', WALLET_B), false);
  // Identity required.
  assert.equal((await claimTrial(db, { clientEmail: '', payerWallet: '', claimRef: 'n' })).error, 'TRIAL_IDENTITY_REQUIRED');
});

test('x402 challenge lists all paid tiers; ?tier narrows', () => {
  const req = x402Requirements('https://atlas.example', { wallet: WALLET_A, asset: '0x2222222222222222222222222222222222222222' });
  assert.deepEqual(req.accepts.map(a => [a.extra.tier_id, a.amount, a.extra.max_rows]), [
    ['trial', '10000', 200], ['agent', '1000000', 1000], ['standard', '15000000', 5000],
  ]);
  const agentOnly = x402Requirements('https://atlas.example', { wallet: WALLET_A, asset: '0x2', tier: 'agent' });
  assert.equal(agentOnly.accepts.length, 1);
  assert.equal(agentOnly.accepts[0].amount, '1000000');
});

test('preview upgrade: QA up to 100 rows, output truncated to 10, audit + change log', async () => {
  assert.equal(PREVIEW_MAX_INPUT_ROWS, 100);
  const lines = ['name,v'];
  for (let i = 0; i < 100; i++) lines.push(` user${i} ,${i}`);
  const p = buildPreview(lines.join('\n'));
  assert.equal(p.qa.rows_in, 100);
  assert.equal(p.preview_rows.length, 10);
  assert.match(p.audit_report, /pre-import QA audit/);
  assert.match(p.change_log, /trim_fields: 100/);
  assert.match(p.change_log, /preview_truncation/);

  const tooMany = 'a\n' + Array.from({ length: 101 }, (_, i) => String(i)).join('\n');
  const res = await handleFreePreview(
    new Request('https://atlas.example/preview', { method: 'POST', headers: { 'content-type': 'text/csv' }, body: tooMany }),
    new TextEncoder().encode(tooMany), { active: true, origin: 'https://atlas.example' });
  assert.equal(res.status, 413);
  assert.match((await res.json()).message, /agent 1 USDC/);

  const live = await handleFreePreview(
    new Request('https://atlas.example/preview', { method: 'POST', headers: { 'content-type': 'text/csv' }, body: 'a\n1\n' }),
    new TextEncoder().encode('a\n1\n'), { active: true, origin: 'https://atlas.example' });
  const liveBody = await live.json();
  assert.equal(liveBody.payment_mode, 'X402_LIVE');
  assert.doesNotMatch(JSON.stringify(liveBody), /MOCK_ONLY/);
});

test('human surfaces live: no MOCK_ONLY, no email promise, tiers shown', async () => {
  const landing = renderLandingPage({ active: true, origin: 'https://atlas.example' });
  assert.match(landing, /offer is live/i);
  assert.match(landing, /1 USDC/);
  assert.match(landing, /Email delivery is not promised/);
  assert.doesNotMatch(landing, /MOCK_ONLY|arrive by email|delivered.*by email/i);
  const checkout = handleHumanCheckout({ active: true, readinessError: null, origin: 'https://atlas.example', tierId: 'agent' });
  const body = await checkout.json();
  assert.equal(body.tier.id, 'agent');
  assert.equal(body.payment.amount_usdc, 1);
  assert.equal(body.delivery, 'IMMEDIATE_API_RESPONSE');
  assert.doesNotMatch(JSON.stringify(body), /MOCK_ONLY|FOUNDER_QUOTE/);
});

test('discovery surfaces: catalog/commerce/agent-card fixed tiers, x402 order endpoint', async () => {
  const db = { prepare() { return { run: async () => ({}), all: async () => ({ results: [
    { product_id: 'atlas_ai_data_qa_v1', name: 'x', description: 'y', unit: 'order', price_usdc: 15, pricing_mode: 'FOUNDER_QUOTE', status: 'ACTIVE', version: 1 },
  ] }) }; } };
  const catalog = await buildCatalog(db, 'https://atlas.example');
  assert.equal(catalog.products[0].pricing_mode, 'FIXED_TIERS');
  assert.match(catalog.products[0].order_endpoint, /\/x402\/atlas_ai_data_qa_v1$/);
  assert.deepEqual(catalog.products[0].tiers.map(t => t.id), ['trial', 'agent', 'standard']);
  const manifest = commerceManifest('https://atlas.example');
  assert.equal(manifest.pricing.mode, 'FIXED_TIERS');
  assert.doesNotMatch(JSON.stringify(manifest), /FOUNDER_QUOTE/);
  const card = agentCard('https://atlas.example');
  assert.match(card.description, /agent 1 USDC/);
  assert.equal(card.offer.tiers.length, 4);
  // Static: index discovery completeness.
  const index = readFileSync(new URL('../src/index.ts', import.meta.url), 'utf8');
  assert.match(index, /"x-payment-info": paymentInfo/);
  assert.match(index, /contact = \{ name: "ATLAS support"/);
  assert.match(index, /PAID_TIERS\.map\(\(tier:any\) => origin \+ "\/x402\/"/);
  assert.match(index, /request\.method === "HEAD"/);
  assert.match(index, /pathname\.startsWith\("\/orders\/"\)/);
  assert.match(index, /status: 202/);
  assert.doesNotMatch(index, /A2A_TASK_CONTEXT_REQUIRED/);
});

test('direct API purchase: agent tier delivers artifacts + change log, price_source recorded', async () => {
  const db = await makeOrderDb();
  const csv = 'name,score\n Alice ,10\nBob,20\nBob,20\n';
  const order = await processOrder(db, orderEnv(), {
    client_email: '', __delivery_mode: 'API',
    tx_hash: '0x' + '1a'.repeat(32),
    __file_name: 'in.csv', __file_bytes: new TextEncoder().encode(csv),
    __order_id: 'X402-AGENT-1', __x402_expected_amount: 1, __x402_tier_id: 'agent',
    __x402_product_id: 'atlas_ai_data_qa_v1', __settlement_mode: 'REAL', __payer_wallet: WALLET_A,
  });
  assert.equal(order.order_status, 'DELIVERED');
  assert.equal(order.tier, 'agent');
  assert.equal(order.price_source, 'X402_AGENT');
  assert.match(order.artifacts.cleaned_csv, /Alice,10/);
  assert.match(order.artifacts.qa_report, /pre-import QA audit/);
  assert.match(order.change_log, /dedupe_exact: 1/);
  const ledger = db._sqlite.prepare("SELECT status,price_source,delivery_channel,payer_wallet FROM order_ledger WHERE order_id='X402-AGENT-1'").get();
  assert.deepEqual([ledger.status, ledger.price_source, ledger.delivery_channel, ledger.payer_wallet],
    ['DELIVERED', 'X402_AGENT', 'api', WALLET_A]);
  const storage = getFileStorage({});
  assert.ok(await storage.get(db, 'X402-AGENT-1', 'change_log'));
});

test('per-tier row cap enforced in intake (trial 200)', async () => {
  const db = await makeOrderDb();
  const csv = 'a\n' + Array.from({ length: 201 }, (_, i) => String(i)).join('\n');
  const order = await processOrder(db, orderEnv({ PAYMENT_MOCK_AMOUNT_USDC: '0.01' }), {
    client_email: 't@example.com', __delivery_mode: 'API',
    tx_hash: '0x' + '2b'.repeat(32),
    __file_name: 'in.csv', __file_bytes: new TextEncoder().encode(csv),
    __order_id: 'X402-TRIAL-CAP', __x402_expected_amount: 0.01, __x402_tier_id: 'trial',
    __x402_product_id: 'atlas_ai_data_qa_v1', __settlement_mode: 'REAL', __payer_wallet: WALLET_A,
  });
  assert.equal(order.order_status, 'REJECTED');
  assert.match(order.reason, /ROW_LIMIT_EXCEEDED: maximum 200/);
});

test('confirmation depth: pending returns PENDING_CONFIRMATION, recovery delivers', async () => {
  const db = await makeOrderDb();
  const csv = 'name\nAlice\nBob\n';
  const pending = await processOrder(db, orderEnv({ PAYMENT_MOCK_SCENARIO: 'pending_confirmation' }), {
    client_email: '', __delivery_mode: 'API',
    tx_hash: '0x' + '3c'.repeat(32),
    __file_name: 'in.csv', __file_bytes: new TextEncoder().encode(csv),
    __order_id: 'X402-PENDING-1', __x402_expected_amount: 1, __x402_tier_id: 'agent',
    __x402_product_id: 'atlas_ai_data_qa_v1', __settlement_mode: 'REAL', __payer_wallet: WALLET_A,
  });
  assert.equal(pending.order_status, 'PENDING_CONFIRMATION');
  assert.match(pending.message, /Do not pay again/);
  const storage = getFileStorage({});
  assert.ok(await storage.get(db, 'X402-PENDING-1', 'original'), 'paid input persisted for recovery');

  // Still pending: recovery is a no-op.
  const still = await completePendingX402Order(db, orderEnv({ PAYMENT_MOCK_SCENARIO: 'pending_confirmation' }), 'X402-PENDING-1');
  assert.equal(still.order_status, 'PENDING_CONFIRMATION');

  // Receipt buried: recovery sweep completes delivery.
  const counts = await recoverPendingX402Orders(db, orderEnv());
  assert.deepEqual(counts, { checked: 1, delivered: 1, still_pending: 0, review_required: 0 });
  const ledger = db._sqlite.prepare("SELECT status,delivery_channel FROM order_ledger WHERE order_id='X402-PENDING-1'").get();
  assert.equal(ledger.status, 'DELIVERED');
  assert.ok(await storage.get(db, 'X402-PENDING-1', 'clean_csv'));
  assert.ok(await storage.get(db, 'X402-PENDING-1', 'change_log'));
});

test('demand: intent classification, window starts only when discovery live', async () => {
  assert.equal(classifyIntent('Need CSV cleaning, willing to pay in USDC'), 'PAY');
  assert.equal(classifyIntent('Looking for a paid trial of data QA'), 'TRIAL');
  assert.equal(classifyIntent('Interesting project'), 'UNKNOWN');
  const engine = readFileSync(new URL('../src/autonomy/engine.js', import.meta.url), 'utf8');
  assert.match(engine, /INSERT INTO demand_signals\(source,signal_key,request_summary,score,status,source_url,created_at,intent\)/);

  const db = makeD1();
  db._sqlite.exec(`CREATE TABLE demand_signals (id INTEGER PRIMARY KEY, source TEXT, request_summary TEXT,
    status TEXT, intent TEXT, created_at TEXT)`);
  await assert.rejects(startDemandWindow(db, { discoveryLive: false }), /DISCOVERY_NOT_LIVE/);
  const started = await startDemandWindow(db, { discoveryLive: true, note: 'test' });
  assert.ok(started.started_at);
  const status = await getDemandStatus(db, { offerActive: true });
  assert.equal(status.window.state, 'RUNNING');
  assert.deepEqual(status.criterion, { qualified_requests: 3, distinct_sources: 2, pay_or_trial_intent: 1, window_days: 14 });

  // Founder-gated MCP tool exists.
  assert.ok(MCP_TOOLS.some(t => t.name === 'start_demand_window'));
  assert.equal(REQUIRED_SCOPE_BY_TOOL.start_demand_window, 'mcp:execute');
  assert.ok(FOUNDER_GATED_TOOLS.has('start_demand_window'));
});

test('migration 0011 + clean-v1 retirement config', () => {
  const db = makeD1();
  db._sqlite.exec(`CREATE TABLE order_ledger (order_id TEXT PRIMARY KEY, status TEXT, created_at TEXT)`);
  const sql = readFileSync(new URL('../migrations/0011_ceo_launch_trial_claims.sql', import.meta.url), 'utf8');
  db._sqlite.exec(sql);
  const cols = db._sqlite.prepare('PRAGMA table_info(order_ledger)').all().map(r => r.name);
  assert.ok(cols.includes('payer_wallet'));
  db._sqlite.prepare("INSERT INTO trial_claims (claim_key,kind,identity,claim_ref) VALUES ('email:a@example.com','email','a@example.com','n1')").run();
  assert.throws(() => db._sqlite.prepare(
    "INSERT INTO trial_claims (claim_key,kind,identity,claim_ref) VALUES ('email:a@example.com','email','a@example.com','n2')").run(),
    /UNIQUE/);
  const toml = readFileSync(new URL('../wrangler.clean-v1.toml', import.meta.url), 'utf8');
  assert.match(toml, /CLEAN_V1_RETIRED = "true"/);
});

test('readiness: API delivery live without email; payment/wallet/storage still gated', () => {
  const base = { PAYMENT_PROVIDER: 'BASE_RPC', ATLAS_WALLET_ADDRESS: WALLET_A, FILE_STORAGE: 'LOCAL', DB: {}, EMAIL_PROVIDER: 'MOCK' };
  assert.equal(getPaidOfferReadinessError({ ...base, DELIVERY_PROVIDER: 'API' }), null);
  assert.equal(getPaidOfferReadinessError({ ...base, PAYMENT_PROVIDER: 'MOCK' }), 'PAID_PAYMENT_PROVIDER_NOT_READY');
  assert.equal(getPaidOfferReadinessError({ ...base, ATLAS_WALLET_ADDRESS: '' }), 'PAID_WALLET_NOT_CONFIGURED');
});
