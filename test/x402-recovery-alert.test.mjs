import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recordX402SettlementReviewAlert } from '../src/orders/x402-recovery-alert.js';

// Telegram cancelled 2026-12-15: settlement-review alerts are durable log
// records only — never sent, never reported as delivered.
function logger() {
  const entries = [];
  return {
    entries,
    warn: (...args) => entries.push(['warn', ...args]),
    log: (...args) => entries.push(['log', ...args]),
    error: (...args) => entries.push(['error', ...args]),
  };
}

test('review alert records one bounded notice only when new rows were flagged', async () => {
  const logs = logger();
  const calls = [];
  const result = await recordX402SettlementReviewAlert(
    { reservations_flagged: 2, settled_without_order_flagged: 1 },
    { DB: {} },
    {
      logger: logs,
      now: () => Date.parse('2026-12-15T12:00:00Z'),
      outboxFactory: () => ({ recordOnly: async opts => { calls.push(opts); return { delivery_status: 'RECORDED', duplicate: false }; } }),
    },
  );
  assert.equal(result.sent, false);
  assert.equal(result.recorded, true);
  assert.equal(result.reason, 'RECORDED_LOG_ONLY');
  assert.equal(calls.length, 1);
  assert.match(calls[0].dedupeKey, /^x402-settlement-review\|/);
  assert.match(calls[0].text, /SETTLEMENT_REVIEW/);
  assert.equal(calls[0].text.includes('\\n'), false, 'message must not contain literal backslash-n sequences');
  assert.ok(calls[0].text.split('\n').length >= 6, 'message must contain real line breaks');
  assert.match(calls[0].text, /لم تُفك حجوزات nonce ولم تُعَد أي تسوية تلقائيًا/);
  assert.equal(logs.entries.filter(e => e[0] === 'log' && e[1] === 'X402_PAYMENT_RECOVERY_ALERT_RECORDED').length, 1);
});

test('repeat sweep with no newly flagged rows records nothing', async () => {
  const logs = logger();
  let records = 0;
  const result = await recordX402SettlementReviewAlert(
    { reservations_flagged: 0, settled_without_order_flagged: 0 },
    { DB: {} },
    { logger: logs, outboxFactory: () => ({ recordOnly: async () => { records++; } }) },
  );
  assert.deepEqual(result, { sent: false, recorded: false, reason: 'NO_NEW_REVIEW_ROWS' });
  assert.equal(records, 0);
});

test('missing D1 fails closed without recording', async () => {
  const logs = logger();
  const result = await recordX402SettlementReviewAlert(
    { reservations_flagged: 1, settled_without_order_flagged: 0 },
    {},
    { logger: logs },
  );
  assert.equal(result.sent, false);
  assert.equal(result.recorded, false);
  assert.equal(result.reason, 'D1_NOT_CONFIGURED');
});

test('record failure is logged and never reported as recorded', async () => {
  const logs = logger();
  const result = await recordX402SettlementReviewAlert(
    { reservations_flagged: 0, settled_without_order_flagged: 1 },
    { DB: {} },
    { logger: logs, outboxFactory: () => ({ recordOnly: async () => { throw new Error('synthetic failure'); } }) },
  );
  assert.equal(result.sent, false);
  assert.equal(result.recorded, false);
  assert.equal(result.reason, 'RECORD_EXCEPTION');
  assert.equal(logs.entries.filter(e => e[0] === 'error' && e[1] === 'X402_PAYMENT_RECOVERY_ALERT_FAILED').length, 1);
});
