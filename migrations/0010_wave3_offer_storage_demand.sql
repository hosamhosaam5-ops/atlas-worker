-- Wave 3: one official offer support schema.
--   * order_files: SHA-256 hash + storage-backend metadata for the
--     R2-or-D1 file storage abstraction (src/orders/storage.js). Hash is
--     computed and stored on every put regardless of backend; R2 rows keep
--     content_base64 = '' and point at r2_key.
--   * demand_signals.intent: explicit pay/trial intent classification for
--     the 14-day demand criterion (NULL = unclassified; the demand-status
--     module falls back to conservative summary phrases).
--   * demand_measurement_window: singleton state for the 14-day window.
--     started_at stays NULL until discovery is live and the founder starts
--     the window; nothing auto-starts it.
--
-- NOT APPLIED TO PRODUCTION. Before applying: production D1 may already
-- carry some columns from runtime DDL (ensureOrderSchema /
-- ensureDemandWindowSchema), and ALTER TABLE ADD COLUMN fails on a
-- duplicate. Run the read-only PRAGMA preflight in docs/migrations-state.md
-- first, skip statements whose column already exists, capture a Time
-- Travel bookmark in the same run, and verify /health afterwards — the
-- same controls used for 0006/0009.

ALTER TABLE order_files ADD COLUMN sha256 TEXT;
ALTER TABLE order_files ADD COLUMN byte_size INTEGER;
ALTER TABLE order_files ADD COLUMN storage_backend TEXT NOT NULL DEFAULT 'D1';
ALTER TABLE order_files ADD COLUMN r2_key TEXT;

ALTER TABLE demand_signals ADD COLUMN intent TEXT;

CREATE TABLE IF NOT EXISTS demand_measurement_window (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  started_at TEXT,
  discovery_live_at TEXT,
  note TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT
);
