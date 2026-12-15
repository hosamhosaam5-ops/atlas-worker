-- Wave 2 hardening + schema-drift capture (2026-12-15).
--
-- migrations/ are the canonical schema from Wave 2 on. This file captures
-- every column/table that previously existed only in runtime ensure*Schema
-- DDL or root schema*.sql files, plus the Wave 2 additions (quote expiry /
-- single-use, webhook secret, retention marker).
--
-- Numbering: 0008 is reserved by open PR #192 (demand-scan breaker
-- observability); this migration is 0009 to avoid collision. If #192 is
-- abandoned, do not renumber this file after it has been applied anywhere.
--
-- Apply-once semantics: ALTER TABLE ADD COLUMN fails if the column already
-- exists. Production D1 may already carry some of these columns from runtime
-- DDL, so BEFORE applying to production run a read-only PRAGMA preflight
-- (docs/migrations-state.md) and skip statements whose column is present.
-- Nothing in this file has been applied to production by Wave 2.

-- Quotes: product link (runtime-only), expiry + single-use consumption.
ALTER TABLE order_quotes ADD COLUMN product_id TEXT;
ALTER TABLE order_quotes ADD COLUMN expires_at TEXT;
ALTER TABLE order_quotes ADD COLUMN consumed_at TEXT;
ALTER TABLE order_quotes ADD COLUMN consumed_by_order_id TEXT;
-- Legacy ACTIVE quotes get a fresh 7-day window, not an instant expiry.
UPDATE order_quotes SET expires_at = datetime('now', '+7 days')
  WHERE status = 'ACTIVE' AND expires_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_order_quotes_product ON order_quotes(product_id, status);

-- Order ledger: settlement columns (runtime-only) + retention marker.
ALTER TABLE order_ledger ADD COLUMN product_id TEXT;
ALTER TABLE order_ledger ADD COLUMN settlement_mode TEXT NOT NULL DEFAULT 'MOCK'
  CHECK (settlement_mode IN ('REAL','TESTNET','SIMULATION','MOCK'));
ALTER TABLE order_ledger ADD COLUMN chain_id TEXT;
ALTER TABLE order_ledger ADD COLUMN files_purged_at TEXT;
-- Generated integrity guard, identical to src/orders/schema.js runtime DDL.
ALTER TABLE order_ledger ADD COLUMN settlement_integrity INTEGER AS (
  CASE WHEN (
    (settlement_mode IN ('REAL','TESTNET') AND tx_hash IS NOT NULL AND tx_hash != '' AND chain_id IS NOT NULL AND chain_id != '')
    OR
    (settlement_mode IN ('SIMULATION','MOCK') AND (chain_id IS NULL OR chain_id = ''))
  ) THEN 1 ELSE NULL END
) VIRTUAL NOT NULL;

-- Webhooks: per-webhook HMAC secret (returned once at creation).
ALTER TABLE agent_webhooks ADD COLUMN secret TEXT;

-- Bridge audit identity columns (previously only in schema-m6.sql).
ALTER TABLE bridge_audit ADD COLUMN caller_ip TEXT;
ALTER TABLE bridge_audit ADD COLUMN user_agent TEXT;
ALTER TABLE bridge_audit ADD COLUMN chat_id TEXT;

-- Runtime-only tables, now canonical.
CREATE TABLE IF NOT EXISTS source_health (
  source_id TEXT PRIMARY KEY,
  consecutive_failures INTEGER NOT NULL DEFAULT 0,
  state TEXT NOT NULL DEFAULT 'HEALTHY',
  last_status TEXT,
  last_error TEXT,
  last_tested_at TEXT,
  cooldown_until TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS browser_control_quota (
  day TEXT PRIMARY KEY,
  launches INTEGER NOT NULL DEFAULT 0,
  calls INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS browser_control_sessions (
  session_key TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS smtp_test_runs (
  test_key TEXT PRIMARY KEY,
  status TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  finished_at TEXT,
  error_code TEXT
);

CREATE TABLE IF NOT EXISTS telegram_test_runs (
  test_key TEXT PRIMARY KEY,
  status TEXT NOT NULL,
  provider_message_id TEXT,
  error_code TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  finished_at TEXT
);
