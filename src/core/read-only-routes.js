// CEO cycle 45 (cold-start latency): autonomy schema DDL is write-path
// bootstrap, not a prerequisite for public read/discovery surfaces.
// Production tables come from migrations; read handlers below either do
// not touch autonomy tables or already fail honestly to zero/paused when
// a table is absent. Keeping DDL off these routes removes ~26 sequential
// D1 writes from every cold isolate that only serves discovery/health.
const READ_ONLY_GET_PATHS = new Set([
  '/',
  '/offer',
  '/support',
  '/checkout',
  '/demand/status',
  '/.well-known/mcp.json',
  '/.well-known/agent-card.json',
  '/catalog.json',
  '/.well-known/x402',
  '/.well-known/x402.json',
  '/openapi.json',
  '/llms.txt',
  '/favicon.ico',
  '/favicon.svg',
  '/robots.txt',
  '/.well-known/security.txt',
  '/.well-known/402index-verify.txt',
  '/.well-known/a2a-marketplace-claim.txt',
  '/.well-known/agent-discovery-board.txt',
  '/sign-sarnai',
  '/sitemap.xml',
  '/a2a',
  '/commerce.json',
  '/trust.json',
  '/x402/atlas_ai_data_qa_v1',
  '/.well-known/oauth-authorization-server',
  '/.well-known/oauth-protected-resource',
  '/.well-known/oauth-protected-resource/mcp',
  '/health',
]);

const VERIFY_PAID_PATHS = new Set([
  '/v1/verify/email',
  '/v1/verify/emails',
  '/v1/verify/domain',
  '/v1/enrich/company',
]);

export function needsAutonomySchema(method, pathname) {
  const verb = String(method || 'GET').toUpperCase();
  const path = String(pathname || '/');

  // Static/read-only discovery and health checks never write autonomy
  // state. HEAD mirrors GET for challenge/discovery probes.
  if ((verb === 'GET' || verb === 'HEAD') &&
      (READ_ONLY_GET_PATHS.has(path) || VERIFY_PAID_PATHS.has(path) || path.startsWith('/orders/'))) {
    return false;
  }

  // Free previews and the public MCP are informational only; their
  // handlers receive no autonomy write path. Paid POSTs still initialize.
  if (verb === 'POST' && (path === '/preview' || path === '/v1/preview' || path === '/mcp/public')) {
    return false;
  }

  // Everything else (founder MCP, A2A tasks, bridges, webhooks, paid
  // POSTs, referral tracking, unknown routes) keeps the old bootstrap.
  return true;
}
