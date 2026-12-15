-- CEO launch 2026-12-16: tiered x402 (trial/agent/standard), atomic
-- one-trial-per-customer claims, payer-wallet recording.
--   * trial_claims: one row per identity key ('email:<addr>' and
--     'wallet:<addr>'), PRIMARY KEY is the atomicity authority. The x402
--     route claims BOTH keys in a single INSERT ... ON CONFLICT DO
--     NOTHING statement BEFORE verify/settle; a repeat trial is refused
--     before any payment is taken.
--   * order_ledger.payer_wallet: EIP-3009 authorization sender, recorded
--     for trial-eligibility checks and reconciliation.
--
-- Apply BEFORE deploying the ceo-launch Worker (runtime DDL in
-- ensureOrderSchema/ensureTrialClaimSchema is only a safety net).
-- Preflight: PRAGMA table_info(order_ledger) — skip the ALTER if
-- payer_wallet already exists (runtime DDL may have added it). Capture a
-- Time Travel bookmark first; verify /health afterwards.

CREATE TABLE IF NOT EXISTS trial_claims (
  claim_key TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('email','wallet')),
  identity TEXT NOT NULL,
  claim_ref TEXT NOT NULL,
  order_id TEXT,
  status TEXT NOT NULL DEFAULT 'CLAIMED',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_trial_claims_ref ON trial_claims(claim_ref);

ALTER TABLE order_ledger ADD COLUMN payer_wallet TEXT;
CREATE INDEX IF NOT EXISTS idx_order_ledger_payer_wallet ON order_ledger(payer_wallet);
CREATE INDEX IF NOT EXISTS idx_order_ledger_status_created ON order_ledger(status, created_at);
