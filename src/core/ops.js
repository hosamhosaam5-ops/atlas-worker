// Structured ops logging, quota counters and scheduled self-check
// (founder order 2026-12-29: safe no-new-account infra steps).
// Logs are single-line JSON with no request bodies, emails or secrets.
export function logStructured(level, event, fields = {}) {
  const line = JSON.stringify({ event, level, ts: new Date().toISOString(), ...fields });
  if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  else console.log(line);
}

export async function ensureOpsSchema(db) {
  await db.prepare(`CREATE TABLE IF NOT EXISTS ops_counters (
    counter TEXT NOT NULL, day TEXT NOT NULL, count INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (counter, day))`).run();
  await db.prepare(`CREATE TABLE IF NOT EXISTS ops_checks (
    id INTEGER PRIMARY KEY AUTOINCREMENT, check_name TEXT NOT NULL,
    ok INTEGER NOT NULL, detail TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')))`).run();
  await db.prepare(`CREATE TABLE IF NOT EXISTS order_requests (
    id TEXT PRIMARY KEY, created_at TEXT NOT NULL DEFAULT (datetime('now')),
    name TEXT, email TEXT NOT NULL, service TEXT NOT NULL, message TEXT,
    status TEXT NOT NULL DEFAULT 'NEW', source TEXT)`).run();
}

export async function incrementCounter(db, counter) {
  const day = new Date().toISOString().slice(0, 10);
  await db.prepare(`INSERT INTO ops_counters (counter, day, count) VALUES (?, ?, 1)
    ON CONFLICT(counter, day) DO UPDATE SET count = count + 1`).bind(counter, day).run();
}

// Scheduled self-check: DB reachable + core tables present. Records the
// result in ops_checks and structured logs; GitHub Actions health check
// is the external alert path (issue on failure), this is the internal one.
export async function runSelfCheck(db) {
  const checks = [];
  try {
    await ensureOpsSchema(db);
    const row = await db.prepare("SELECT 1 AS ok").first();
    checks.push({ name: 'db_select', ok: row?.ok === 1 });
    for (const table of ['order_ledger', 'delivery_outbox', 'order_requests', 'ops_counters']) {
      const t = await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").bind(table).first();
      checks.push({ name: 'table_' + table, ok: !!t });
    }
  } catch (e) {
    checks.push({ name: 'db_select', ok: false, detail: String(e?.code || e?.name || 'ERROR') });
  }
  const ok = checks.every((c) => c.ok);
  logStructured(ok ? 'info' : 'error', 'atlas_self_check', { ok, checks: checks.map((c) => c.name + ':' + (c.ok ? 'ok' : 'fail')).join(',') });
  try {
    await db.prepare('INSERT INTO ops_checks (check_name, ok, detail) VALUES (?, ?, ?)')
      .bind('scheduled_self_check', ok ? 1 : 0, JSON.stringify(checks)).run();
    await incrementCounter(db, ok ? 'self_check_ok' : 'self_check_fail');
  } catch { /* recording must never break the cron */ }
  return { ok, checks };
}
