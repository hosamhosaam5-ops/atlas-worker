// Guards for MCP write_state / write_memory (Wave 2).
//
// execution_state is shared with internal machinery: x402 nonce claims, CEO
// request/action results, cron report/watch/alert markers. A generic MCP
// upsert must never overwrite those rows, so reserved idempotency-key
// prefixes and record kinds are denied outright. Legitimate MCP state writes
// live under the `mcp|` namespace (enforced: keys are prefixed server-side
// when the caller did not already use it).

export const RESERVED_STATE_KEY_PREFIXES = [
  'x402_nonce|',
  'act|',
  'req|',
  'ceo|',
  'watch|',
  'report|',
  'offer|',
  'order|',
  'tg|',
  'cron|',
];

export const RESERVED_STATE_RECORD_KINDS = new Set([
  'approval',
  'x402_nonce',
  'atlas_report',
  'telegraph_alert',
  'revenue_watch_state',
  'request_result',
  'action_result',
  'ceo_state',
  'delivery',
]);

export const MCP_STATE_NAMESPACE = 'mcp|';
const MAX_STATE_KEY_CHARS = 200;
const MAX_STATE_PAYLOAD_CHARS = 20_000;

// Validate one write_state row; returns the normalized idempotency key to
// store (namespaced under mcp|). Throws with a stable error code.
export function validateStateRow(row) {
  if (!row || typeof row !== 'object' || Array.isArray(row)) throw new Error('INVALID_STATE_ROW');
  const rawKey = String(row.idempotency_key || '').trim();
  if (!rawKey || rawKey.length > MAX_STATE_KEY_CHARS) throw new Error('INVALID_STATE_ROW');
  const lowerKey = rawKey.toLowerCase();
  for (const prefix of RESERVED_STATE_KEY_PREFIXES) {
    if (lowerKey.startsWith(prefix)) throw new Error('RESERVED_STATE_KEY_FORBIDDEN');
  }
  const kind = String(row.record_kind || '').trim().toLowerCase();
  const entityType = String(row.entity_type || '').trim().toLowerCase();
  if (RESERVED_STATE_RECORD_KINDS.has(kind) || RESERVED_STATE_RECORD_KINDS.has(entityType)) {
    throw new Error('RESERVED_STATE_KIND_FORBIDDEN');
  }
  const payload = row.payload_json !== undefined ? String(row.payload_json) : JSON.stringify(row.payload ?? {});
  if (payload.length > MAX_STATE_PAYLOAD_CHARS) throw new Error('STATE_PAYLOAD_TOO_LARGE');
  try { JSON.parse(payload); } catch { throw new Error('INVALID_STATE_PAYLOAD_JSON'); }
  const key = lowerKey.startsWith(MCP_STATE_NAMESPACE) ? rawKey : MCP_STATE_NAMESPACE + rawKey;
  return { key, payload };
}

// CEO memory categories the pipeline actually reads (see src/ceo/memory.js).
// MCP-appended rows are namespaced `mcp:<category>` so founder/CEO-authored
// memory is distinguishable and a tool call cannot impersonate a founder
// decision/preference row.
export const MEMORY_CATEGORIES = new Set(['decision', 'goal', 'preference', 'task', 'fact', 'general']);
const MAX_MEMORY_CONTENT_CHARS = 4_000;

export function validateMemoryRow(row) {
  if (!row || typeof row !== 'object' || Array.isArray(row)) throw new Error('INVALID_MEMORY_ROW');
  const content = String(row.content || '').trim();
  if (!content || content.length > MAX_MEMORY_CONTENT_CHARS) throw new Error('INVALID_MEMORY_ROW');
  let category = String(row.category || 'fact').trim().toLowerCase();
  if (category.startsWith('mcp:')) category = category.slice(4);
  if (!MEMORY_CATEGORIES.has(category)) throw new Error('INVALID_MEMORY_CATEGORY');
  return { category: 'mcp:' + category, content };
}
