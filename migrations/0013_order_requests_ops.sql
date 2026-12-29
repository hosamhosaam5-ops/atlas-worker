-- Founder order 2026-12-29: human order-request form + ops counters/checks.
CREATE TABLE IF NOT EXISTS order_requests (
  id TEXT PRIMARY KEY, created_at TEXT NOT NULL DEFAULT (datetime('now')),
  name TEXT, email TEXT NOT NULL, service TEXT NOT NULL, message TEXT,
  status TEXT NOT NULL DEFAULT 'NEW', source TEXT);
CREATE TABLE IF NOT EXISTS ops_counters (
  counter TEXT NOT NULL, day TEXT NOT NULL, count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (counter, day));
CREATE TABLE IF NOT EXISTS ops_checks (
  id INTEGER PRIMARY KEY AUTOINCREMENT, check_name TEXT NOT NULL,
  ok INTEGER NOT NULL, detail TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')));
