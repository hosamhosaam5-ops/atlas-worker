import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createOutbox } from '../src/core/outbox.js';
import { recordX402SettlementReviewAlert } from '../src/orders/x402-recovery-alert.js';

// Real in-memory SQLite + production outbox. Telegram cancelled 2026-12-15:
// the alert must persist as a log record (RECORDED), deduplicated, with no
// provider send of any kind.
function makeD1() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(`
    CREATE TABLE delivery_outbox (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      dedupe_key TEXT NOT NULL UNIQUE,
      order_id TEXT,
      channel TEXT NOT NULL,
      recipient TEXT NOT NULL,
      subject TEXT,
      body TEXT,
      attachment_names TEXT,
      status TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      last_error TEXT,
      provider_message_id TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
  `);
  const statement = (sql, args = []) => ({
    async run() {
      const result = sqlite.prepare(sql).run(...args);
      return { meta: { last_row_id: result.lastInsertRowid, changes: result.changes } };
    },
    async first() { return sqlite.prepare(sql).get(...args) ?? null; },
    async all() { return { results: sqlite.prepare(sql).all(...args) }; },
  });
  return {
    prepare(sql) {
      return {
        bind(...args) { return statement(sql, args); },
        run: (...args) => statement(sql, args).run(),
        first: (...args) => statement(sql, args).first(),
        all: (...args) => statement(sql, args).all(),
      };
    },
    async read(sql, ...args) { return sqlite.prepare(sql).all(...args); },
  };
}

const quietLogger = { log() {}, warn() {}, error() {} };

test('settlement review alert persists RECORDED log row and deduplicates', async () => {
  const DB = makeD1();
  const now = Date.now();
  const deps = { logger: quietLogger, now: () => now, outboxFactory: db => createOutbox(db) };
  const env = { DB };

  const first = await recordX402SettlementReviewAlert(
    { reservations_flagged: 1, settled_without_order_flagged: 0 }, env, deps,
  );
  const second = await recordX402SettlementReviewAlert(
    { reservations_flagged: 1, settled_without_order_flagged: 0 }, env, deps,
  );

  assert.equal(first.sent, false);
  assert.equal(first.recorded, true);
  assert.equal(first.duplicate, false);
  assert.equal(second.recorded, true);
  assert.equal(second.duplicate, true, 'same minute-bucket dedupe key must not record twice');

  const rows = await DB.read(
    "SELECT status, channel, recipient, provider_message_id, dedupe_key, body FROM delivery_outbox WHERE dedupe_key LIKE 'x402-settlement-review|%'",
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].status, 'RECORDED');
  assert.equal(rows[0].channel, 'log');
  assert.equal(rows[0].recipient, 'founder:muse-chat');
  assert.equal(rows[0].provider_message_id, null);
  assert.match(rows[0].body, /SETTLEMENT_REVIEW/);
});

test('no new review rows records nothing', async () => {
  const DB = makeD1();
  const result = await recordX402SettlementReviewAlert(
    { reservations_flagged: 0, settled_without_order_flagged: 0 },
    { DB },
    { logger: quietLogger, outboxFactory: db => createOutbox(db) },
  );
  assert.equal(result.reason, 'NO_NEW_REVIEW_ROWS');
  const rows = await DB.read('SELECT COUNT(*) AS c FROM delivery_outbox');
  assert.equal(rows[0].c, 0);
});
