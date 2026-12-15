-- Migration 0008 — per-scan circuit-breaker observability (PR #192,
-- implemented in the development wave 2026-12-15).
--
-- Persist an explicit snapshot of each source's existing circuit-breaker
-- state with every per-source demand scan row, so a scan row is
-- self-describing without joining demand_source_health (which only holds
-- the latest state). Exactly three nullable columns; historical rows keep
-- NULL (no backfill — the breaker state at their scan time is unknown and
-- must not be invented).
--
-- Additive only: no defaults, no deletes, no d1_migrations access.
-- Numbering note: 0009/0010 were merged while 0008 was reserved for this
-- change, so this file fills the gap. Applying it after 0009/0010 is safe:
-- it only touches demand_scan_source_runs columns nothing else references.
-- Production application is a separate founder-triggered step (see
-- docs/migrations-state.md); until then recordDemandScanSourceRun falls
-- back to the legacy insert so scan metrics keep flowing.
ALTER TABLE demand_scan_source_runs ADD COLUMN breaker_state TEXT;
ALTER TABLE demand_scan_source_runs ADD COLUMN consecutive_failures INTEGER;
ALTER TABLE demand_scan_source_runs ADD COLUMN cooldown_ms INTEGER;
