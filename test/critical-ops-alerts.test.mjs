import test from 'node:test';
import assert from 'node:assert/strict';
import { recordCriticalOpsAlert } from '../src/core/critical-alerts.js';

const quietLogger = { error() {}, warn() {} };

test('critical operational alert is recorded durably, never sent externally', async () => {
  const records = [];
  const env = { DB: {} };
  const deps = {
    logger: quietLogger,
    now: () => 1_800_000_000_000,
    outboxFactory: () => ({ async recordOnly(options) {
      records.push(options);
      return { delivery_status: 'RECORDED', recorded: true, sent: false, duplicate: false };
    } }),
  };
  const result = await recordCriticalOpsAlert(env, 'revenue-watch', 'record failed', deps);
  assert.equal(result.sent, false);
  assert.equal(result.recorded, true);
  assert.equal(result.reason, 'RECORDED_LOG_ONLY');
  assert.equal(records.length, 1);
  assert.match(records[0].dedupeKey, /^critical-ops\|REVENUE-WATCH\|RECORD_FAILED\|/);
  assert.doesNotMatch(records[0].text, /token|secret|password/i);
});

test('critical alert fails closed when durable D1 outbox is not configured', async () => {
  let called = false;
  const result = await recordCriticalOpsAlert({}, 'scheduler', 'failed', {
    logger: quietLogger,
    outboxFactory: () => { called = true; return {}; },
  });
  assert.deepEqual(result, { sent: false, recorded: false, reason: 'D1_NOT_CONFIGURED' });
  assert.equal(called, false);
});

test('critical alert reports record failure rather than false success', async () => {
  const result = await recordCriticalOpsAlert({ DB: {} }, 'scheduler', 'failed', {
    logger: quietLogger,
    outboxFactory: () => ({ async recordOnly() { throw Object.assign(new Error('d1 down'), { code: 'D1_DOWN' }); } }),
  });
  assert.equal(result.sent, false);
  assert.equal(result.recorded, false);
  assert.equal(result.reason, 'RECORD_EXCEPTION');
});
