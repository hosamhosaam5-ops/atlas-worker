import test from 'node:test';
import assert from 'node:assert/strict';
import { runTelegraphMonitor } from '../src/crons/telegraphMonitor.js';
import { runRevenueWatch } from '../src/crons/revenueWatch.js';

// Telegram cancelled 2026-12-15: cron alerts are durable log records
// (execution_state, status RECORDED), never external sends. Minimal
// D1-compatible fake; no network requests are possible.
function fakeDb() {
  const rows = new Map();
  return {
    rows,
    prepare(sql) {
      let args = [];
      return {
        bind(...values) { args = values; return this; },
        async first() {
          const row = rows.get(args[0]);
          return row ? { idempotency_key: row.idempotency_key } : null;
        },
        async run() {
          const key = args[0];
          if (key != null) rows.set(key, { idempotency_key: key, values: args, sql });
          return { meta: { changes: 1 } };
        },
      };
    },
  };
}

const quietLogger = { error() {}, warn() {}, log() {} };

test('Telegraph alert is recorded once and not re-recorded', async () => {
  const DB = fakeDb();
  const env = { DB };
  const adapters = {
    async loadTelegraphRequests() {
      return [{ id: 7, request_key: 'request-7', attr_content: 'fixture only' }];
    },
    async loadAlertState() { return [...DB.rows.values()]; },
  };
  const first = await runTelegraphMonitor(env, adapters, quietLogger);
  assert.deepEqual({ new_requests: first.new_requests, alerted: first.alerted, failed: first.failed }, { new_requests: 1, alerted: 1, failed: 0 });
  const row = DB.rows.get('telegraph_alert|request-7');
  assert.ok(row);
  assert.ok(row.values.includes('RECORDED'), 'alert row status is RECORDED, never SENT');

  const second = await runTelegraphMonitor(env, adapters, quietLogger);
  assert.deepEqual({ new_requests: second.new_requests, alerted: second.alerted, failed: second.failed }, { new_requests: 0, alerted: 0, failed: 0 });
});

test('Revenue watch alert is recorded once with its text, never sent', async () => {
  const DB = fakeDb();
  const env = { DB };
  const adapters = {
    async checkAgentSouk() { return [{ id: 'synthetic-bounty', buyer: { first_party: false } }]; },
    async checkDatapoint() { return {}; },
    async checkBountyBook() { return {}; },
    async loadWatchState() { return [...DB.rows.values()]; },
  };
  const first = await runRevenueWatch(env, adapters, quietLogger);
  assert.equal(first.events_detected, 1);
  assert.equal(first.alerted, 1);
  assert.equal(first.failed, 0);
  const row = DB.rows.get('watch|alerted|watch|souk|synthetic-bounty');
  assert.ok(row);
  assert.ok(row.values.includes('RECORDED'));
  assert.match(String(row.values[4]), /REVENUE EVENT/);

  const second = await runRevenueWatch(env, adapters, quietLogger);
  assert.equal(second.alerted, 0);
  assert.equal(second.failed, 0);
});
