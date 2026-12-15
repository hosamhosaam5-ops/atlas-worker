// Founder identity gate (founder order 2026-12-15: Telegram cancelled,
// Muse appointed CEO/developer, founder channel = Muse chat).
//
// The founder identity is the Cloudflare Access OAuth subject already used
// by the MCP founder gate (env.FOUNDER_OAUTH_SUB, see src/mcp/authorization.js).
// env.FOUNDER_IDENTITY may override it with another stable, non-secret
// identifier; it must match the identity the authenticated surface presents.
// Fail closed: with neither configured, founder-gated execution is disabled.
// There is no chat-id identity anymore and no fallback identity.
export function getFounderIdentity(env) {
  return String(env?.FOUNDER_IDENTITY || env?.FOUNDER_OAUTH_SUB || '').trim();
}

// Surfaces that may carry a founder instruction into the CEO pipeline.
// 'bridge' = secret-authenticated ChatGPT bridge, 'mcp' = founder-gated MCP
// execute_ceo, 'muse_chat' = founder instruction relayed from Muse chat.
// Any other source (including legacy Telegram events) is rejected.
export const FOUNDER_SOURCES = new Set(['bridge', 'mcp', 'muse_chat']);

// SHA-256 hex of the configured founder identity, so event payloads and
// audit rows never store the raw Access subject. Returns '' when unset.
export async function founderIdentityHash(env) {
  const identity = getFounderIdentity(env);
  if (!identity) return '';
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('atlas-founder:' + identity));
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
}

// Gate one pipeline update: source must be a founder surface and the
// presented founder id hash must match the configured identity hash.
export async function founderGate(env, update) {
  const source = String(update?.__source || '');
  if (!FOUNDER_SOURCES.has(source)) return { allowed: false, reason: 'SOURCE_NOT_FOUNDER_CHANNEL' };
  const expected = await founderIdentityHash(env);
  if (!expected) return { allowed: false, reason: 'FOUNDER_IDENTITY_NOT_CONFIGURED' };
  const presented = String(update?.message?.from?.id || '');
  if (presented !== expected) return { allowed: false, reason: 'NON_FOUNDER_SENDER' };
  return { allowed: true, reason: 'FOUNDER', source };
}
