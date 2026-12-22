// Demand measurement instrumentation (Wave 3).
//
// Founder criterion (2026-12-14): a 14-day measurement window that starts
// ONLY when discovery surfaces are live; success = 3 qualified requests
// from at least 2 sources, at least 1 with explicit pay/trial intent.
// The criterion is not loosened here and no number is fabricated: while
// the window has not started, window counts are honest zeros and any
// pre-window qualified signals are reported separately, never counted.
//
// Window start is state, not a guess: a singleton row in
// demand_measurement_window (migration 0010 / runtime DDL below), or the
// DEMAND_WINDOW_STARTED_AT config override. Nothing in this module starts
// the window automatically — startDemandWindow() is founder tooling and is
// deliberately not exposed on any public route. While the offer is
// PAUSED, discovery is not live and the window must stay not-started.

export const DEMAND_WINDOW_DAYS = 14;
export const DEMAND_CRITERION = Object.freeze({
  qualified_requests: 3,
  distinct_sources: 2,
  pay_or_trial_intent: 1,
  window_days: DEMAND_WINDOW_DAYS,
});

// Conservative explicit-intent phrases. A signal counts as pay/trial intent
// only when its recorded intent column says PAY/TRIAL or its summary
// contains one of these explicit phrases — vague interest never counts.
const INTENT_PHRASES = [
  'willing to pay', 'ready to pay', 'pay for', 'paid trial', 'trial',
  'budget', 'price', 'pricing', 'quote', 'hire', 'purchase', 'buy ',
  'usdc', 'x402 payment', 'subscription',
];

// Classify a signal at scan-insert time so intent is populated in the
// row, not re-derived later. Explicit phrases only; otherwise UNKNOWN
// (never counted as pay/trial intent).
export function classifyIntent(summary) {
  const text = String(summary || '').toLowerCase();
  if (!text) return 'UNKNOWN';
  if (text.includes('trial')) return 'TRIAL';
  return INTENT_PHRASES.some((phrase) => text.includes(phrase)) ? 'PAY' : 'UNKNOWN';
}

export function hasPayOrTrialIntent(signal) {
  const intent = String(signal?.intent || '').trim().toUpperCase();
  if (intent === 'PAY' || intent === 'TRIAL' || intent === 'PAY_OR_TRIAL') return true;
  if (intent && intent !== 'UNKNOWN') return false;
  const summary = String(signal?.request_summary || '').toLowerCase();
  return INTENT_PHRASES.some((phrase) => summary.includes(phrase));
}

export async function ensureDemandWindowSchema(db) {
  await db.prepare(`CREATE TABLE IF NOT EXISTS demand_measurement_window (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    started_at TEXT,
    discovery_live_at TEXT,
    note TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT
  )`).run();
  // intent column arrives via migration 0010; runtime DDL is the safety net.
  try {
    await db.prepare('ALTER TABLE demand_signals ADD COLUMN intent TEXT').run();
  } catch { /* column already present, or demand_signals not created yet */ }
}

// Founder tooling only (founder-gated MCP start_demand_window; no public
// route). The window may start ONLY when discovery is live — callers pass
// discoveryLive from the launch gates and this refuses otherwise, so the
// 14-day clock can never start against a paused/invisible offer.
export async function startDemandWindow(db, { startedAt, note = null, discoveryLive = true } = {}) {
  if (!discoveryLive) throw new Error('DISCOVERY_NOT_LIVE');
  await ensureDemandWindowSchema(db);
  const start = startedAt ? new Date(startedAt) : new Date();
  if (Number.isNaN(start.getTime())) throw new Error('INVALID_WINDOW_START');
  const existing = await db.prepare('SELECT started_at FROM demand_measurement_window WHERE id = 1').first();
  if (existing?.started_at) throw new Error('DEMAND_WINDOW_ALREADY_STARTED');
  await db.prepare(
    `INSERT INTO demand_measurement_window (id, started_at, discovery_live_at, note, updated_at)
     VALUES (1, ?, ?, ?, datetime('now'))
     ON CONFLICT(id) DO UPDATE SET started_at = excluded.started_at,
       discovery_live_at = excluded.discovery_live_at, note = excluded.note,
       updated_at = datetime('now')`,
  ).bind(start.toISOString(), start.toISOString(), note).run();
  return { started_at: start.toISOString() };
}

async function readWindowStart(db, env) {
  const configured = String(env?.DEMAND_WINDOW_STARTED_AT || '').trim();
  if (configured) {
    const parsed = new Date(configured);
    if (!Number.isNaN(parsed.getTime())) return { startedAt: parsed, source: 'config' };
  }
  try {
    // Read-only (cycle 45): migrations/startDemandWindow own DDL. A
    // missing table means the window honestly has not started; do not
    // pay schema writes on every cold /demand/status probe.
    const row = await db.prepare('SELECT started_at FROM demand_measurement_window WHERE id = 1').first();
    if (row?.started_at) {
      const parsed = new Date(String(row.started_at).replace(' ', 'T') + (String(row.started_at).endsWith('Z') ? '' : 'Z'));
      if (!Number.isNaN(parsed.getTime())) return { startedAt: parsed, source: 'state' };
    }
  } catch { /* table unavailable: window is honestly not started */ }
  return { startedAt: null, source: null };
}

async function qualifiedSignals(db) {
  try {
    const q = await db.prepare("SELECT id, source, request_summary, intent, created_at FROM demand_signals WHERE status = 'QUALIFIED'")
      .all();
    return q?.results || [];
  } catch {
    try {
      const q = await db.prepare("SELECT id, source, request_summary, created_at FROM demand_signals WHERE status = 'QUALIFIED'")
        .all();
      return q?.results || [];
    } catch {
      return [];
    }
  }
}

function parseSignalTime(value) {
  if (!value) return null;
  const text = String(value);
  const parsed = new Date(text.includes('T') ? text : text.replace(' ', 'T') + 'Z');
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

// Computes the criterion status from existing demand tables. `now` is
// injectable for tests. Counts include only QUALIFIED signals created
// inside [started_at, started_at + 14 days); signals outside the window
// are reported as pre/post-window, never silently merged in.
export async function getDemandStatus(db, { now = new Date(), env = {}, offerActive = false } = {}) {
  const { startedAt, source: startSource } = await readWindowStart(db, env);
  const signals = await qualifiedSignals(db);
  const base = {
    ok: true,
    criterion: { ...DEMAND_CRITERION },
    offer_active: !!offerActive,
    discovery_live: !!offerActive,
  };
  if (!startedAt) {
    return {
      ...base,
      window: {
        started: false,
        started_at: null,
        ends_at: null,
        days: DEMAND_WINDOW_DAYS,
        state: 'NOT_STARTED',
        note: 'The 14-day window starts only when discovery surfaces are live. It has not started; window counts are zero by definition.',
      },
      qualified_count: 0,
      distinct_sources: 0,
      sources: [],
      pay_or_trial_intent_count: 0,
      pre_window_qualified_count: signals.length,
      criterion_met: false,
    };
  }
  const endsAt = new Date(startedAt.getTime() + DEMAND_WINDOW_DAYS * 24 * 60 * 60 * 1000);
  const inWindow = signals.filter((s) => {
    const t = parseSignalTime(s.created_at);
    return t && t >= startedAt && t < endsAt;
  });
  const sources = [...new Set(inWindow.map((s) => String(s.source || 'unknown')))].sort();
  const intentCount = inWindow.filter(hasPayOrTrialIntent).length;
  const criterionMet =
    inWindow.length >= DEMAND_CRITERION.qualified_requests &&
    sources.length >= DEMAND_CRITERION.distinct_sources &&
    intentCount >= DEMAND_CRITERION.pay_or_trial_intent;
  return {
    ...base,
    window: {
      started: true,
      started_at: startedAt.toISOString(),
      ends_at: endsAt.toISOString(),
      days: DEMAND_WINDOW_DAYS,
      start_source: startSource,
      state: now < endsAt ? 'RUNNING' : 'ENDED',
    },
    qualified_count: inWindow.length,
    distinct_sources: sources.length,
    sources,
    pay_or_trial_intent_count: intentCount,
    pre_window_qualified_count: signals.length - inWindow.length,
    criterion_met: criterionMet,
  };
}
