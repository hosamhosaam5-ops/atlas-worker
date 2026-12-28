// CORS for the public, unauthenticated ATLAS API surface (cycle 80).
//
// Lumiere PayCheck flagged every ATLAS paid endpoint "Browser agents:
// Can't pay it yet: CORS headers missing (server-side agents are fine)".
// A browser agent must (1) pass an OPTIONS preflight before it may send
// the PAYMENT-SIGNATURE header and (2) be allowed to read the
// PAYMENT-REQUIRED challenge header on the 402 response. Without both,
// the x402 flow is impossible from a browser origin.
//
// Scope is deliberately narrow: only the public paid operations, the
// free previews and the public discovery documents. Founder/OAuth
// routes (/mcp, /authorize, /token, bridges, /dev/*) are NOT listed and
// keep their existing same-origin behaviour. No credentials are ever
// allowed: payment is a signed payload, not a cookie, so a wildcard
// origin grants no ambient authority.
export const PUBLIC_CORS_PATHS = new Set([
  // Paid x402 operations
  '/v1/verify/email',
  '/v1/verify/emails',
  '/v1/verify/domain',
  '/v1/enrich/company',
  '/v1/leads/qualify',
  '/x402/atlas_ai_data_qa_v1',
  // Free previews
  '/preview',
  '/v1/preview',
  // Public discovery documents a browser agent reads before paying
  '/catalog.json',
  '/openapi.json',
  '/llms.txt',
  '/commerce.json',
  '/trust.json',
  '/demand/status',
  '/.well-known/x402',
  '/.well-known/x402.json',
  '/.well-known/mcp.json',
  '/.well-known/agent-card.json',
]);

export const CORS_HEADERS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, HEAD, POST, OPTIONS',
  'access-control-allow-headers':
    'content-type, payment-signature, x-payment, x-atlas-a2a-task-id',
  'access-control-expose-headers':
    'payment-required, payment-response, x-payment-response',
  'access-control-max-age': '86400',
};

export function isPublicCorsPath(pathname) {
  return PUBLIC_CORS_PATHS.has(pathname);
}

// Answer an OPTIONS preflight for a public path; null for anything else
// so normal routing (including 404s) is unchanged off the allowlist.
export function corsPreflight(request) {
  if (request.method !== 'OPTIONS') return null;
  const pathname = new URL(request.url).pathname;
  if (!isPublicCorsPath(pathname)) return null;
  return new Response(null, { status: 204, headers: { ...CORS_HEADERS } });
}

// Attach CORS headers to a response for a public path. Status, body and
// every existing header are preserved; only the CORS set is added.
export function withPublicCors(request, response) {
  const pathname = new URL(request.url).pathname;
  if (!isPublicCorsPath(pathname)) return response;
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(CORS_HEADERS)) {
    headers.set(name, value);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
