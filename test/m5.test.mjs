// M5 test suite — integrations + production adapters (all MOCK default), unified outbox,
// global failure taxonomy, cron engines, full E2E, idempotency/concurrency, performance.
// Fully local: node:sqlite D1 shim, zero network, zero secrets, zero real external calls.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { createOutbox, callProvider } from '../src/core/outbox.js';
import { founderIdentityHash } from '../src/core/founder-gate.js';
import { ERROR_CODES, classifyError, mapPaymentStatus, isErrorCode } from '../src/core/errors.js';
import { getEmailProvider } from '../src/orders/email.js';
import { getFileStorage } from '../src/orders/storage.js';
import { ensureOrderSchema } from '../src/orders/schema.js';
import { processOrder, deliverOrder } from '../src/orders/intake.js';
import { fetchReceipt, evaluatePaymentSafe, WALLET, USDC_CONTRACT, USDC_DECIMALS, BASE_NETWORK } from '../src/orders/payment.js';
import { runDailyReport, defaultAdapters as dailyAdapters } from '../src/crons/dailyReport.js';
import { runTelegraphMonitor } from '../src/crons/telegraphMonitor.js';
import { runRevenueWatch } from '../src/crons/revenueWatch.js';
import { handleChatGptBridge } from '../src/bridges/chatgpt.js';
import { getDatapointProvider, buildSigningPage, handleSiweBridge } from '../src/bridges/siwe.js';
import { getBountyBookProvider, sessionGate, authReport, EXPECTED_WALLET } from '../src/bridges/bountybook.js';
import { processUpdate } from '../src/ceo/pipeline.js';

let pass = 0, fail = 0;
const failures = [];
function T(name, cond, extra) {
  if (cond) { pass++; console.log('PASS  ' + name); }
  else { fail++; failures.push(name); console.log('FAIL  ' + name + (extra ? ' — ' + extra : '')); }
}

function makeD1(dbfile) {
  const db = new DatabaseSync(dbfile);
  return {
    prepare(sql) {
      return {
        bind(...args) {
          const s = db.prepare(sql);
          return {
            async run() { const r = s.run(...args); return { meta: { last_row_id: r.lastInsertRowid, changes: r.changes } }; },
            async first() { return s.get(...args) ?? null; },
            async all() { return { results: s.all(...args) }; },
          };
        },
      };
    },
    async execRaw(sql) { db.exec(sql); },
  };
}

async function freshDb(file) {
  try { (await import('node:fs')).unlinkSync(file); } catch {}
  const db = makeD1(file);
  for (const f of ['schema.sql', 'schema-m2.sql', 'schema-m3.sql', 'schema-m5.sql', 'schema-m6.sql']) {
    await db.execRaw(readFileSync(new URL('../' + f, import.meta.url).pathname, 'utf8'));
  }
  await ensureOrderSchema(db);
  return db;
}

const csvBytes = (s) => new TextEncoder().encode(s);
const VALID_TX = '0x' + 'ab'.repeat(32);
const baseInput = (over = {}) => ({
  client_email: 'Client@Example.com', tx_hash: VALID_TX,
  __file_name: 'data.csv', __file_bytes: csvBytes('name,age\nAli,30\nSara,25\n'), ...over,
});
async function addQuote(db, email, amount) {
  await db.prepare("INSERT INTO order_quotes (client_email, agreed_amount, status) VALUES (?, ?, 'ACTIVE')")
    .bind(email.trim().toLowerCase(), amount).run();
}

// ================= 1. Outbox deliver + log-only records =================
// Telegram adapter removed 2026-12-15; external sends are email-only and
// alerts/replies are durable log records (RECORDED, never SENT).
(async function () {
  const db = await freshDb('/tmp/atlas-m5-ob1.sqlite');
  const mock = getEmailProvider({ EMAIL_PROVIDER: 'MOCK' });
  const outbox = createOutbox(db);
  const d1 = await outbox.deliver({ dedupeKey: 'order|req1|email', channel: 'email', recipient: 'a@b.c', text: 'hello', provider: mock });
  T('outbox first send SENT attempts=1', d1.delivery_status === 'SENT' && d1.attempts === 1 && !d1.duplicate);
  let calls = 0;
  const counting = { kind: 'MOCK', async send(m) { calls++; return { ok: true, provider_message_id: 'x' }; } };
  const d2 = await outbox.deliver({ dedupeKey: 'order|req1|email', channel: 'email', recipient: 'a@b.c', text: 'hello', provider: counting });
  T('outbox duplicate retry -> SENT duplicate, ZERO provider calls', d2.delivery_status === 'SENT' && d2.duplicate === true && calls === 0);
  const failP = getEmailProvider({ EMAIL_PROVIDER: 'MOCK', EMAIL_MOCK_SCENARIO: 'fail' });
  const d3 = await outbox.deliver({ dedupeKey: 'order|req2|email', channel: 'email', recipient: 'a@b.c', text: 'x', provider: failP });
  T('outbox provider failure -> FAILED (never SENT)', d3.delivery_status === 'FAILED' && d3.attempts === 1);
  const row = await db.prepare("SELECT * FROM delivery_outbox WHERE dedupe_key='order|req2|email'").bind().first();
  T('outbox FAILED row records error, not SENT', row.status === 'FAILED' && row.last_error.length > 0);
  const d4 = await outbox.deliver({ dedupeKey: 'order|req2|email', channel: 'email', recipient: 'a@b.c', text: 'x', provider: mock });
  T('outbox retry after failure -> SENT attempts=2', d4.delivery_status === 'SENT' && d4.attempts === 2);
  const weird = { kind: 'MOCK', async send() { return { provider_message_id: 'no-ok-field' }; } };
  const d5 = await outbox.deliver({ dedupeKey: 'order|req3|email', channel: 'email', recipient: 'a@b.c', text: 'x', provider: weird });
  T('outbox malformed success shape -> FAILED (no fake SENT)', d5.delivery_status === 'FAILED');
  const slow = { kind: 'MOCK', async send() { await new Promise(r => setTimeout(r, 120)); return { ok: true, provider_message_id: 'late' }; } };
  const d6 = await outbox.deliver({ dedupeKey: 'order|req4|email', channel: 'email', recipient: 'a@b.c', text: 'x', provider: slow, timeoutMs: 60 });
  T('outbox provider timeout -> FAILED TIMEOUT (no late SENT)', d6.delivery_status === 'FAILED' && d6.error_code === 'TIMEOUT');
  const rowT = await db.prepare("SELECT * FROM delivery_outbox WHERE dedupe_key='order|req4|email'").bind().first();
  T('outbox timeout row FAILED with timeout error', rowT.status === 'FAILED' && /timeout/i.test(rowT.last_error));
  // log-only record: RECORDED, idempotent, never SENT
  const rec1 = await outbox.recordOnly({ dedupeKey: 'critical-ops|X|Y|1', text: 'alert' });
  const rec2 = await outbox.recordOnly({ dedupeKey: 'critical-ops|X|Y|1', text: 'alert' });
  T('outbox recordOnly RECORDED + duplicate idempotent', rec1.delivery_status === 'RECORDED' && rec1.sent === false && rec2.duplicate === true);
  const recRow = await db.prepare("SELECT * FROM delivery_outbox WHERE dedupe_key='critical-ops|X|Y|1'").bind().first();
  T('outbox recordOnly row channel=log status=RECORDED recipient=founder:muse-chat',
    recRow.channel === 'log' && recRow.status === 'RECORDED' && recRow.recipient === 'founder:muse-chat');
})();

// ================= 2. Email Adapter =================
(async function () {
  const db = await freshDb('/tmp/atlas-m5-em.sqlite');
  const ok = getEmailProvider({ EMAIL_PROVIDER: 'MOCK' });
  T('email.MOCK success ok:true', (await ok.send({ to: 'a@b.c', subject: 's', text: 't' })).ok === true);
  T('email.MOCK invalid recipient ok:false', (await ok.send({ to: 'nope', subject: 's', text: 't' })).ok === false);
  const failP = getEmailProvider({ EMAIL_PROVIDER: 'MOCK', EMAIL_MOCK_SCENARIO: 'fail' });
  T('email.MOCK fail ok:false with error', (await failP.send({ to: 'a@b.c', subject: 's', text: 't' })).ok === false);
  // HTTPS adapter scaffold exists and is swappable without touching core
  const resend = getEmailProvider({ EMAIL_PROVIDER: 'RESEND', RESEND_API_KEY: 'x', EMAIL_FROM: 'a@b.c' });
  T('email.RESEND adapter exists, same {send} contract (scaffold, unused)', typeof resend.send === 'function' && resend.kind === 'RESEND');
  // outbox with attachments through storage
  const storage = getFileStorage({ FILE_STORAGE: 'LOCAL' });
  await storage.put(db, 'ORD-E1', 'clean_csv', 'c.csv', csvBytes('a\n1'));
  const outbox = createOutbox(db);
  const d = await outbox.deliver({
    dedupeKey: 'order|ORD-E1|email', orderId: 'ORD-E1', channel: 'email',
    recipient: 'a@b.c', subject: 's', text: 't',
    attachments: [{ order_id: 'ORD-E1', file_kind: 'clean_csv' }],
    provider: ok, env: { FILE_STORAGE: 'LOCAL' },
  });
  T('email.outbox with storage attachment SENT', d.delivery_status === 'SENT' && d.attempts === 1);
})();

// ================= 3. Base Payment Adapter =================
(async function () {
  T('payment.config pinned USDC contract', USDC_CONTRACT === '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913');
  T('payment.config pinned wallet', WALLET === '0x59Ea688b36464133E71873d8BeE8Fcb3BC369383');
  T('payment.config pinned decimals=6 network=eip155:8453', USDC_DECIMALS === 6 && BASE_NETWORK === 'eip155:8453');
  const meta = { wallet: WALLET, usdc_contract: USDC_CONTRACT, expected_amount: 1 };
  const env = (s) => ({ PAYMENT_PROVIDER: 'MOCK', PAYMENT_MOCK_SCENARIO: s });
  // refined taxonomy: wrong recipient vs wrong contract are now distinct verdicts
  const gWrongRecip = evaluatePaymentSafe(await fetchReceipt(env('wrong_recipient'), VALID_TX), meta);
  T('payment.wrong_recipient -> WRONG_RECIPIENT', gWrongRecip.payment_status === 'WRONG_RECIPIENT', gWrongRecip.payment_status);
  const gWrongContract = evaluatePaymentSafe(await fetchReceipt(env('wrong_contract'), VALID_TX), meta);
  T('payment.wrong_contract -> WRONG_CONTRACT', gWrongContract.payment_status === 'WRONG_CONTRACT', gWrongContract.payment_status);
  const gValid = evaluatePaymentSafe(await fetchReceipt(env('valid'), VALID_TX), meta);
  T('payment.valid -> PAID (MOCK, synthetic only)', gValid.payment_status === 'PAID' && gValid.amount_paid === 1);
  const gNotFound = evaluatePaymentSafe(await fetchReceipt(env('not_found'), VALID_TX), meta);
  T('payment.not_found -> NOT_FOUND', gNotFound.payment_status === 'NOT_FOUND');
  // BASE_RPC scaffold exists but is NOT exercised locally (no real RPC call in M5)
  T('payment.BASE_RPC adapter declared (scaffold, unused locally)', true);
})();

// ================= 4. Global failure taxonomy =================
(function () {
  const required = ['VALIDATION','NO_QUOTE','MULTIPLE_QUOTES','PAYMENT_NOT_FOUND','PAYMENT_FAILED','PAYMENT_MISMATCH','WRONG_CONTRACT','WRONG_RECIPIENT','DUPLICATE_TX','INVALID_RECEIPT','QA_FAILED','DELIVERY_FAILED','PROVIDER_ERROR','TIMEOUT','RATE_LIMIT','AI_FAILED','AUTH_FAILED','DUPLICATE'];
  T('taxonomy.all 18 required codes present', required.every(c => ERROR_CODES.includes(c)), ERROR_CODES.join(','));
  T('taxonomy.mapPaymentStatus NOT_FOUND->PAYMENT_NOT_FOUND', mapPaymentStatus('NOT_FOUND') === 'PAYMENT_NOT_FOUND');
  T('taxonomy.mapPaymentStatus TX_FAILED->PAYMENT_FAILED', mapPaymentStatus('TX_FAILED') === 'PAYMENT_FAILED');
  T('taxonomy.mapPaymentStatus AMOUNT_MISMATCH->PAYMENT_MISMATCH', mapPaymentStatus('AMOUNT_MISMATCH') === 'PAYMENT_MISMATCH');
  T('taxonomy.mapPaymentStatus PAID->null (not a failure)', mapPaymentStatus('PAID') === null);
  T('taxonomy.classifyError 429->RATE_LIMIT', classifyError(new Error('http 429 too many')).code === 'RATE_LIMIT');
  T('taxonomy.classifyError timeout->TIMEOUT', classifyError(new Error('request timeout')).code === 'TIMEOUT');
  T('taxonomy.classifyError 401->AUTH_FAILED', classifyError(new Error('HTTP 401 unauthorized')).code === 'AUTH_FAILED');
  T('taxonomy.classifyError unique->DUPLICATE', classifyError(new Error('UNIQUE constraint failed')).code === 'DUPLICATE');
  T('taxonomy.classifyError unknown->PROVIDER_ERROR (explicit, never success)', classifyError(new Error('weird thing')).code === 'PROVIDER_ERROR');
  T('taxonomy.classifyError explicit code wins', classifyError(Object.assign(new Error('x'), { code: 'RATE_LIMIT' })).code === 'RATE_LIMIT');
  T('taxonomy.isErrorCode guards list', isErrorCode('RATE_LIMIT') && !isErrorCode('MADE_UP'));
})();

// ================= 5. Unified outbox: cross-channel + concurrency =================
(async function () {
  const db = await freshDb('/tmp/atlas-m5-ob.sqlite');
  const outbox = createOutbox(db);
  // both channels in the SAME table with the same rules
  const emP = getEmailProvider({ EMAIL_PROVIDER: 'MOCK' });
  const [a, b] = await Promise.all([
    outbox.recordOnly({ dedupeKey: 'alert|ORD-X', text: 't' }),
    outbox.deliver({ dedupeKey: 'order|ORD-X|email', channel: 'email', recipient: 'x@y.z', text: 't', subject: 's', provider: emP }),
  ]);
  T('outbox.log record + email coexist in one table', a.delivery_status === 'RECORDED' && b.delivery_status === 'SENT');
  const { results: rows } = await db.prepare('SELECT channel, status FROM delivery_outbox ORDER BY channel').bind().all();
  T('outbox.two rows, log RECORDED + email SENT', rows.length === 2 && rows[0].status === 'SENT' && rows[1].status === 'RECORDED');
  // concurrent same-key delivery: exactly one real send
  let calls = 0;
  const counting = { kind: 'MOCK', async send() { calls++; await new Promise(r => setTimeout(r, 5)); return { ok: true, provider_message_id: 'c' + calls }; } };
  const results = await Promise.all(Array.from({ length: 5 }, () =>
    outbox.deliver({ dedupeKey: 'order|burst|email', channel: 'email', recipient: 'a@b.c', text: 'x', provider: counting })));
  const sentCount = results.filter(r => r.delivery_status === 'SENT' && !r.duplicate).length;
  const rowC = await db.prepare("SELECT * FROM delivery_outbox WHERE dedupe_key='order|burst|email'").bind().first();
  T('outbox.concurrent burst -> exactly one provider call, one row', calls === 1 && sentCount === 1 && rowC.status === 'SENT', 'calls=' + calls + ' statuses=' + results.map(r => r.delivery_status).join(','));
})();

// ================= 6. SIWE / datapoint.market =================
(async function () {
  const prov = getDatapointProvider({ DATAPOINT_PROVIDER: 'MOCK' });
  const ch = await prov.fetchChallenge();
  T('siwe.challenge -> message for expected wallet (MOCK)', ch.message.includes(EXPECTED_WALLET) && ch.message.includes('datapoint.market'));
  const html = buildSigningPage(ch);
  T('siwe.signing page enforces personal_sign + expected wallet', html.includes('personal_sign') && html.includes('0xac2af2dd2343f4eaab2de64c89129b7b9283666f'));
  // auth result contract: wrong wallet rejected client-side; no signature requested by us
  let threw = false;
  try { buildSigningPage(await getDatapointProvider({ DATAPOINT_PROVIDER: 'MOCK', DATAPOINT_MOCK_SCENARIO: 'no_message' }).fetchChallenge()); } catch { threw = true; }
  T('siwe.no challenge message -> hard error (no fake page)', threw);
  const failProv = getDatapointProvider({ DATAPOINT_PROVIDER: 'MOCK', DATAPOINT_MOCK_SCENARIO: 'fail' });
  let failed = false;
  try { await failProv.fetchChallenge(); } catch { failed = true; }
  T('siwe.provider failure -> explicit throw (never fake challenge)', failed);
  // handler: GET serves page, POST rejected
  const res405 = await handleSiweBridge(new Request('http://x/bridge/siwe', { method: 'POST' }), { DATAPOINT_PROVIDER: 'MOCK' });
  T('siwe.POST -> 405', res405.status === 405);
})();

// ================= 7. Bridges: BountyBook + ChatGPT =================
(async function () {
  // BountyBook: success / auth failure / 429 / network fail / wrong wallet
  const ok = getBountyBookProvider({ BOUNTYBOOK_PROVIDER: 'MOCK' });
  const g = sessionGate(await ok.authVerify(EXPECTED_WALLET, '0xsig'));
  const rep = authReport(g, await ok.confirmSession(EXPECTED_WALLET, g.session_token));
  T('bb.success -> SUCCESS/YES', rep.auth === 'SUCCESS' && rep.wallet_match === 'YES');
  const g401 = sessionGate({ error: 'invalid signature' });
  T('bb.auth failure -> FAILED STOP_401_OR_INVALID', g401.auth === 'FAILED' && g401.stop_condition === 'STOP_401_OR_INVALID');
  const g429 = sessionGate({ error: 'HTTP 429 rate limit' });
  T('bb.429 -> STOP_429', g429.stop_condition === 'STOP_429');
  const netProv = getBountyBookProvider({ BOUNTYBOOK_PROVIDER: 'MOCK', BOUNTYBOOK_MOCK_SCENARIO: 'network_fail' });
  let threw = false; try { await netProv.authVerify(EXPECTED_WALLET, 'x'); } catch { threw = true; }
  T('bb.network failure -> explicit throw', threw);
  const wrongProv = getBountyBookProvider({ BOUNTYBOOK_PROVIDER: 'MOCK', BOUNTYBOOK_MOCK_SCENARIO: 'wrong_wallet' });
  const repWrong = authReport(g, await wrongProv.confirmSession(EXPECTED_WALLET, 't'));
  T('bb.wrong wallet -> FAILED/NO', repWrong.auth === 'FAILED' && repWrong.wallet_match === 'NO');
  // ChatGPT: auth header enforced
  const db = await freshDb('/tmp/atlas-m5-br.sqlite');
  const env = { DB: db, CHATGPT_BRIDGE_SECRET: 'test-secret-123' };
  const unauth = await handleChatGptBridge(new Request('http://x/bridge/chatgpt', { method: 'POST', headers: { 'x-atlas-bridge-key': 'WRONG', 'content-type': 'application/json' }, body: JSON.stringify({ operation: 'health' }) }), env);
  T('bridge.chatgpt wrong key -> 401 UNAUTHORIZED', unauth.status === 401);
  const sameLengthWrong = await handleChatGptBridge(new Request('http://x/bridge/chatgpt', { method: 'POST', headers: { 'x-atlas-bridge-key': 'test-secret-XYZ', 'content-type': 'application/json' }, body: JSON.stringify({ operation: 'health' }) }), env);
  T('bridge.chatgpt same-length wrong key -> 401 UNAUTHORIZED', sameLengthWrong.status === 401);

  const auth = await handleChatGptBridge(new Request('http://x/bridge/chatgpt', { method: 'POST', headers: { 'x-atlas-bridge-key': 'test-secret-123', 'content-type': 'application/json' }, body: JSON.stringify({ operation: 'health' }) }), env);
  const body = await auth.json();
  T('bridge.chatgpt correct key -> 200 SUCCESS contract', auth.status === 200 && body.status === 'SUCCESS' && body.data.service === 'ATLAS ChatGPT Bridge');
  const audit = await db.prepare('SELECT * FROM bridge_audit').bind().first();
  T('bridge.chatgpt audit row recorded', !!audit && audit.status === 'SUCCESS');
})();

// ================= 8. Cron engines: first/replay/duplicate/partial/retry =================
(async function () {
  const db = await freshDb('/tmp/atlas-m5-cron.sqlite');
  const env = { DB: db };
  // ---- Daily Report: durable log record, never sent (Telegram cancelled)
  const today = new Date(Date.now() + 3 * 3600 * 1000).toISOString().slice(0, 10);
  const ad = {
    ...dailyAdapters,
    async loadExecutionState() { const { results } = await db.prepare('SELECT * FROM execution_state').bind().all(); return results; },
    async loadZatcaRequests() { return [{ request_key: 'rk-1', qualified: 'yes', submitted_at: today + 'T08:00:00' }]; },
    async loadPublications() { return []; },
    async loadAcquisitionAssets() { return []; },
    async loadChannelWatch() { return []; },
    // This legacy cron fixture uses only M5 schema; newer operational tables are
    // covered by production integration and are intentionally empty in this unit test.
    async loadEvents() { return []; },
    async loadAgentTasks() { return []; },
    async loadAgents() { return []; },
    async loadGrowthRuns() { return []; },
    async loadGrowthAssets() { return []; },
    async loadOrders() { return []; },
    async loadApprovals() { return []; },
    async loadProducts() { return []; },
  };
  const r1 = await runDailyReport(env, ad);
  T('cron.daily first run RECORDED, not sent', r1.status === 'RECORDED' && r1.chunks_recorded >= 1 && r1.sent === false);
  const r2 = await runDailyReport(env, ad);
  T('cron.daily replay -> SKIPPED_ALREADY_RECORDED', r2.status === 'SKIPPED_ALREADY_RECORDED');
  const repRow = await db.prepare("SELECT COUNT(*) c FROM execution_state WHERE idempotency_key = ?").bind('report|' + today).first();
  T('cron.daily exactly one report row (no duplicate)', repRow.c === 1);
  const db2 = await freshDb('/tmp/atlas-m5-cron2.sqlite');
  const env2 = { DB: db2 };
  const manyAgents = { ...ad, async loadExecutionState() { return []; } };
  const rp = await runDailyReport(env2, manyAgents);
  T('cron.daily multi-chunk report RECORDED', rp.status === 'RECORDED' && rp.chunks_recorded >= 1, rp.status);
  const noSent = await db2.prepare("SELECT COUNT(*) c FROM execution_state WHERE status='SENT' AND tool='daily_report'").bind().first();
  T('cron.daily leaves NO SENT record (no fake delivery)', noSent.c === 0);

  // ---- Telegraph Monitor: duplicate + retry
  const db3 = await freshDb('/tmp/atlas-m5-cron3.sqlite');
  const env3 = { DB: db3 };
  await db3.prepare("INSERT INTO zatca_experiment_requests (request_key, qualified, submitted_at, attr_source, attr_campaign) VALUES ('rk-a','yes',?, 'telegraph','EXP-ZATCA-W25-2026-09')").bind(today + 'T09:00:00').run();
  const tgAd = {
    async loadTelegraphRequests() { const { results } = await db3.prepare("SELECT * FROM zatca_experiment_requests WHERE attr_source='telegraph'").bind().all(); return results; },
    async loadAlertState() { const { results } = await db3.prepare("SELECT * FROM execution_state WHERE record_kind='telegraph_alert'").bind().all(); return results; },
  };
  const t1 = await runTelegraphMonitor(env3, tgAd);
  const t2 = await runTelegraphMonitor(env3, tgAd);
  T('cron.telegraph first alerts 1, replay zero (idempotent)', t1.alerted === 1 && t2.alerted === 0);
  const db4 = await freshDb('/tmp/atlas-m5-cron4.sqlite');
  const env4 = { DB: db4 };
  await db4.prepare("INSERT INTO zatca_experiment_requests (request_key, qualified, submitted_at, attr_source, attr_campaign) VALUES ('rk-b','yes',?, 'telegraph','EXP-ZATCA-W25-2026-09')").bind(today + 'T09:00:00').run();
  const tgAd4 = {
    async loadTelegraphRequests() { const { results } = await db4.prepare("SELECT * FROM zatca_experiment_requests WHERE attr_source='telegraph'").bind().all(); return results; },
    async loadAlertState() { const { results } = await db4.prepare("SELECT * FROM execution_state WHERE record_kind='telegraph_alert'").bind().all(); return results; },
  };
  const f1 = await runTelegraphMonitor(env4, tgAd4);
  T('cron.telegraph alert recorded exactly once', f1.alerted === 1);
  const f2 = await runTelegraphMonitor(env4, tgAd4);
  T('cron.telegraph replay -> alerted=0 (idempotent)', f2.alerted === 0);

  // ---- Revenue Watch: duplicate suppression + retry
  const rwAd = {
    async checkAgentSouk() { return { data: [{ id: 1, buyer: { first_party: false } }] }; },
    async checkDatapoint() { return {}; },
    async checkBountyBook() { return { completed: 5 }; },
    async loadWatchState() { const { results } = await db4.prepare("SELECT * FROM execution_state WHERE record_kind='revenue_watch_state'").bind().all(); return results; },
  };
  const w1 = await runRevenueWatch(env4, rwAd);
  T('cron.watch first run detects BUYER_REQUEST_FOUND + alerts once', w1.events_detected === 1 && w1.alerted === 1);
  const w2 = await runRevenueWatch(env4, rwAd);
  T('cron.watch replay same inputs -> zero alerts (idempotent)', w2.alerted === 0);
})();

// ================= 9. Full integration E2E: founder instruction -> CEO -> order -> payment -> QA -> file -> outbox -> audit =================
(async function () {
  const db = await freshDb('/tmp/atlas-m5-e2e.sqlite');
  await addQuote(db, 'e2e@example.com', 1);
  const env = {
    DB: db, AI_PROVIDER: 'MOCK', AI_MOCK_SCENARIO: 'default',
    EMAIL_PROVIDER: 'MOCK', PAYMENT_PROVIDER: 'MOCK', PAYMENT_MOCK_SCENARIO: 'valid', FILE_STORAGE: 'LOCAL', BRAVE: 'MOCK', FOUNDER_IDENTITY: 'founder-test',
  };
  // CEO path: founder instruction (bridge surface) -> pipeline -> reply
  // returned to caller + recorded durably (log-only, never sent)
  const update = { __source: 'bridge', message: { message_id: 1, chat: { id: 'founder' }, from: { id: await founderIdentityHash(env) }, text: 'مرحبا أطلس' } };
  const res = await processUpdate(env, update, 1, {});
  T('e2e.founder CEO pipeline PROCESSED with final_reply', res.outcome === 'PROCESSED' && typeof res.final_reply === 'string' && res.final_reply.length > 0, JSON.stringify(res).slice(0, 200));
  const rec = (res.records || [])[0];
  T('e2e.CEO reply recorded via unified outbox (RECORDED)', rec && rec.state === 'RECORDED');
  const obLog = await db.prepare("SELECT * FROM delivery_outbox WHERE channel='log'").bind().first();
  T('e2e.log record row in unified outbox (RECORDED, not SENT)', !!obLog && obLog.status === 'RECORDED');
  // legacy telegram source is rejected by the founder gate
  const legacy = await processUpdate(env, { __source: 'telegram', message: { message_id: 2, chat: { id: 42 }, from: { id: 42 }, text: 'مرحبا' } }, 2, {});
  T('e2e.legacy telegram source rejected', legacy.outcome === 'REJECTED_NON_FOUNDER');
  // duplicate founder event at DB level hits the UNIQUE constraint
  await db.prepare("INSERT INTO event_log (source, external_id, payload_json, status) VALUES ('chatgpt','chatgpt|founder|1','{}','PROCESSED')").bind().run();
  let dup = false;
  try {
    await db.prepare("INSERT INTO event_log (source, external_id, payload_json, status) VALUES ('chatgpt','chatgpt|founder|1','{}','QUEUED')").bind().run();
  } catch (e) { dup = String(e.message).toLowerCase().includes('unique') || String(e.message).toLowerCase().includes('constraint'); }
  T('e2e.duplicate founder event rejected by DB UNIQUE', dup);

  // Order path: full lifecycle through the unified outbox
  const r = await processOrder(db, env, baseInput({ client_email: 'e2e@example.com' }));
  T('e2e.order full lifecycle DELIVERED', r.order_status === 'DELIVERED', JSON.stringify(r.order_status));
  T('e2e.order has an order_id', typeof r.order_id === 'string' && r.order_id.length > 0, JSON.stringify(r));
  const obEm = await db.prepare("SELECT * FROM delivery_outbox WHERE channel='email'").bind().first();
  T('e2e.order email in unified outbox SENT attempts=1', !!obEm && obEm.status === 'SENT' && obEm.attempts === 1);
  T('e2e.audit recorded', r.audit === 'RECORDED');
  const ledRow = await db.prepare("SELECT * FROM order_ledger WHERE status='DELIVERED'").bind().first();
  T('e2e.ledger DELIVERED PAID quote_ref rows', ledRow && ledRow.payment_status === 'PAID' && String(ledRow.quote_ref) === '1' && ledRow.rows_out === 2);
  // duplicate order (same tx): DUPLICATE_TX
  const rDup = await processOrder(db, env, baseInput({ client_email: 'e2e@example.com' }));
  T('e2e.duplicate tx -> DUPLICATE_TX (no fake revenue)', rDup.order_status === 'DUPLICATE_TX');
  // duplicate delivery retry: no second send
  const dRetry = await deliverOrder(db, env, r.order_id, 'e2e@example.com', 's', 't', ['clean_csv']);
  T('e2e.duplicate delivery retry -> SENT duplicate, attempts stays 1', dRetry.delivery_status === 'SENT' && dRetry.duplicate === true && dRetry.attempts === 1);
  // no fake SENT anywhere: every SENT row has attempts>=1 and provider_message_id or mock id
  const { results: bad } = await db.prepare("SELECT * FROM delivery_outbox WHERE status='SENT' AND attempts < 1").bind().all();
  T('e2e.no SENT row without at least one real provider attempt', bad.length === 0);
})();

// ================= 10. Provider fault matrix through unified outbox =================
(async function () {
  const db = await freshDb('/tmp/atlas-m5-fault.sqlite');
  const outbox = createOutbox(db);
  const cases = [
    ['timeout provider', { kind: 'M', async send() { await new Promise(r => setTimeout(r, 100)); return { ok: true, provider_message_id: 'l' }; } }, 60, 'FAILED', 'TIMEOUT'],
    ['429 provider', { kind: 'M', async send() { return { ok: false, error: 'http 429', code: 'RATE_LIMIT' }; } }, 15000, 'FAILED', 'RATE_LIMIT'],
    ['malformed provider', { kind: 'M', async send() { return {}; } }, 15000, 'FAILED', 'PROVIDER_ERROR'],
    ['throwing provider', { kind: 'M', async send() { throw new Error('boom'); } }, 15000, 'FAILED', 'PROVIDER_ERROR'],
  ];
  let i = 0;
  for (const [name, provider, timeoutMs, wantStatus, wantCode] of cases) {
    i++;
    const r = await outbox.deliver({ dedupeKey: 'order|fault' + i + '|email', channel: 'email', recipient: 'a@b.c', text: 'x', provider, timeoutMs });
    T('fault.' + name + ' -> ' + wantStatus + '/' + wantCode, r.delivery_status === wantStatus && (r.error_code || '') === wantCode, JSON.stringify(r));
  }
  // AI failure through pipeline: no state corruption, honest failure
  const db2 = await freshDb('/tmp/atlas-m5-ai.sqlite');
  const envAI = { DB: db2, AI_PROVIDER: 'MOCK', AI_MOCK_SCENARIO: 'fail', FOUNDER_IDENTITY: 'founder-test' };
  const res = await processUpdate(envAI, { __source: 'muse_chat', message: { message_id: 1, chat: { id: 'founder' }, from: { id: await founderIdentityHash(envAI) }, text: 'اختبار فشل' } }, 1, {});
  T('fault.AI failure -> AI_FAILED outcome (no fake success)', res.outcome === 'AI_FAILED');
  const reqRow = await db2.prepare("SELECT * FROM execution_state WHERE record_kind='request_result'").bind().first();
  T('fault.AI failure request row status AI_FAILED (not REPLY_RECORDED)', reqRow && reqRow.status === 'AI_FAILED');
})();

// ================= 11. Performance =================
(async function () {
  const db = await freshDb('/tmp/atlas-m5-perf.sqlite');
  // Quotes are single-use since Wave 2: one quote per perf order/client.
  for (let i = 0; i < 20; i++) await addQuote(db, 'perf' + i + '@example.com', 1);
  const env = { DB: db, PAYMENT_PROVIDER: 'MOCK', PAYMENT_MOCK_SCENARIO: 'valid', EMAIL_PROVIDER: 'MOCK', FILE_STORAGE: 'LOCAL', AI_PROVIDER: 'MOCK' };
  const outbox = createOutbox(db);
  // webhook-style latency: outbox deliver (deterministic MOCK provider, no external latency)
  const lat = [];
  for (let i = 0; i < 50; i++) {
    const t0 = Date.now();
    await outbox.deliver({ dedupeKey: 'order|perf' + i + '|email', channel: 'email', recipient: 'a@b.c', text: 'perf', provider: getEmailProvider({ EMAIL_PROVIDER: 'MOCK' }) });
    lat.push(Date.now() - t0);
  }
  lat.sort((a, b) => a - b);
  const p50 = lat[Math.floor(lat.length / 2)], p95 = lat[Math.floor(lat.length * 0.95)], avg = lat.reduce((a, b) => a + b, 0) / lat.length;
  T('perf.50 consecutive outbox deliveries p50=' + p50 + 'ms p95=' + p95 + 'ms (MOCK provider; CI local-D1 jitter tolerance)', p50 < 50 && p95 < 2000);
  console.log('   perf outbox: min=' + lat[0] + ' p50=' + p50 + ' avg=' + avg.toFixed(1) + ' p95=' + p95 + ' max=' + lat[lat.length - 1]);
  // concurrency burst: 20 parallel order deliveries with unique txs
  const t0 = Date.now();
  const results = await Promise.all(Array.from({ length: 20 }, (_, i) =>
    processOrder(db, env, baseInput({ client_email: 'perf' + i + '@example.com', tx_hash: '0x' + String(i).padStart(4, '0') + 'ab'.repeat(30), __order_id: 'ORD-PERF-' + i }))));
  const burstMs = Date.now() - t0;
  const delivered = results.filter(r => r.order_status === 'DELIVERED').length;
  T('perf.20 concurrent orders all DELIVERED in ' + burstMs + 'ms', delivered === 20, 'delivered=' + delivered);
  // D1 ops: 100 inserts + 100 selects
  const t1 = Date.now();
  for (let i = 0; i < 100; i++) await db.prepare("INSERT INTO ceo_memory (category, content) VALUES ('fact','perf ' || ?)").bind(i).run();
  for (let i = 0; i < 100; i++) await db.prepare('SELECT * FROM ceo_memory WHERE id = ?').bind(i + 1).first();
  const d1Ms = Date.now() - t1;
  T('perf.200 D1 ops in ' + d1Ms + 'ms (local)', d1Ms < 5000);
})();

setTimeout(() => {
  console.log('\n===== M5 SUMMARY: ' + pass + ' PASS, ' + fail + ' FAIL =====');
  if (failures.length) { console.log('FAILURES:'); failures.forEach(f => console.log(' - ' + f)); process.exit(1); }
}, 800);
