// Agent-readiness audit tests (cycle 122 product #7): public-signal
// checks only, evidence per check, unknown excluded from the score,
// paste-ready fixes, failed reads never charged. All network mocked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  validateAgentReadinessInput, agentReadiness, truncateAgentReadinessResult,
  evaluateLlmsTxt, evaluateAiCrawlers, schemaTypesFromHtml, AI_CRAWLERS,
  READINESS_CHECKS,
} from '../src/verify/readiness.js';

const HOME = `<!doctype html><html lang="en"><head>
<title>Acme - Widgets for agents</title>
<meta name="description" content="Acme sells widgets with an agent API.">
<meta property="og:title" content="Acme">
<meta property="og:description" content="Acme sells widgets with an agent API.">
<meta property="og:type" content="website">
<meta property="og:image" content="https://acme.example/og.png">
<meta name="twitter:card" content="summary">
<link rel="canonical" href="https://acme.example/">
<script type="application/ld+json">{"@context":"https://schema.org","@graph":[
{"@type":"Organization","name":"Acme","url":"https://acme.example"},
{"@type":"WebSite","name":"Acme","url":"https://acme.example"}]}</script>
</head><body><h1>Acme</h1></body></html>`;

function siteFetch(pages) {
  return async (url) => {
    const u = new URL(String(url));
    const page = pages[u.pathname];
    if (!page) return new Response('not found', { status: 404 });
    if (page.throw) throw new Error('network down');
    return new Response(page.body, {
      status: page.status || 200,
      headers: { 'content-type': page.type || 'text/plain', ...(page.headers || {}) },
    });
  };
}

const FULL_SITE = {
  '/': { body: HOME, type: 'text/html' },
  '/robots.txt': { body: 'User-agent: *\nAllow: /\n\nSitemap: https://acme.example/sitemap.xml\n' },
  '/llms.txt': { body: '# Acme\n\n> Widgets with an agent API.\n\n## Docs\n- [Overview](https://acme.example/): home\n- [API](https://acme.example/openapi.json): contract\n- [Pricing](https://acme.example/pricing): plans\n' },
  '/sitemap.xml': { body: '<?xml version="1.0"?><urlset><url><loc>https://acme.example/</loc></url><url><loc>https://acme.example/pricing</loc></url></urlset>', type: 'application/xml' },
  '/openapi.json': { body: JSON.stringify({ openapi: '3.1.0', info: { title: 'Acme API', version: '1' }, paths: { '/widgets': { get: {} } } }), type: 'application/json' },
  '/.well-known/mcp.json': { body: JSON.stringify({ name: 'acme', endpoint: 'https://acme.example/mcp', tools: [] }), type: 'application/json' },
  '/.well-known/x402.json': { body: JSON.stringify({ x402Version: 2, resources: [{ url: 'https://acme.example/widgets', accepts: [{ scheme: 'exact', network: 'eip155:8453', amount: '3000' }] }] }), type: 'application/json' },
  '/.well-known/agent-card.json': { body: JSON.stringify({ name: 'Acme Agent', url: 'https://acme.example/a2a', skills: [{ id: 'widgets', name: 'Widgets' }] }), type: 'application/json' },
};

test('check weights sum to 100', () => {
  assert.equal(READINESS_CHECKS.reduce((s, c) => s + c.max_points, 0), 100);
  assert.equal(READINESS_CHECKS.length, 11);
});

test('validation: url xor domain, SSRF and reserved hosts refused', () => {
  assert.equal(validateAgentReadinessInput({ domain: 'acme.example' }).ok, false); // reserved suffix
  assert.equal(validateAgentReadinessInput({ domain: 'acme.com' }).input.url, 'https://acme.com/');
  assert.equal(validateAgentReadinessInput({ domain: 'example.org' }).ok, true); // real public demo site, auditable
  assert.equal(validateAgentReadinessInput({ url: 'https://acme.com', domain: 'acme.com' }).ok, false);
  assert.equal(validateAgentReadinessInput({}).ok, false);
  assert.equal(validateAgentReadinessInput({ url: 'http://127.0.0.1/admin' }).ok, false);
  assert.equal(validateAgentReadinessInput({ url: 'https://user:pass@acme.com/' }).ok, false);
  assert.equal(validateAgentReadinessInput({ url: 'https://acme.com:8080/' }).ok, false);
  assert.equal(validateAgentReadinessInput({ domain: 'acme.com', extra: 1 }).ok, false);
});

test('full agent-ready site scores 100 with evidence and no fixes', async () => {
  const result = await agentReadiness(siteFetch(FULL_SITE), { url: 'https://acme.example/', domain: 'acme.example' });
  assert.equal(result.ok, true);
  assert.equal(result.score, 100);
  assert.equal(result.grade, 'strong');
  assert.equal(result.fixes.length, 0);
  assert.equal(result.score_breakdown.checks_unknown, 0);
  for (const c of result.checks) {
    assert.equal(c.status, 'pass', c.id);
    assert.ok(c.evidence && typeof c.evidence === 'object', c.id);
  }
  const crawlers = result.checks.find((c) => c.id === 'ai_crawlers');
  assert.equal(crawlers.evidence.allowed, AI_CRAWLERS.length);
  const schema = result.checks.find((c) => c.id === 'structured_data');
  assert.deepEqual(schema.evidence.schema_types.sort(), ['Organization', 'WebSite']);
  assert.match(result.note, /not a ranking, citation, traffic, or revenue/);
});

test('bare site scores low with prioritized paste-ready fixes', async () => {
  const result = await agentReadiness(siteFetch({
    '/': { body: '<html><head></head><body>hi</body></html>', type: 'text/html' },
    '/robots.txt': { body: 'User-agent: GPTBot\nDisallow: /\n\nUser-agent: ClaudeBot\nDisallow: /\n' },
  }), { url: 'https://bare.example/', domain: 'bare.example' });
  assert.equal(result.ok, true);
  assert.ok(result.score < 40, 'score ' + result.score);
  assert.equal(result.grade, 'poor');
  const crawlers = result.checks.find((c) => c.id === 'ai_crawlers');
  assert.deepEqual(crawlers.evidence.blocked.sort(), ['ClaudeBot', 'GPTBot']);
  assert.equal(crawlers.status, 'partial');
  assert.ok(result.fixes.length >= 8);
  for (let i = 1; i < result.fixes.length; i++) {
    assert.ok(result.fixes[i - 1].points_available >= result.fixes[i].points_available);
    assert.equal(result.fixes[i].priority, i + 1);
  }
  const llmsFix = result.fixes.find((f) => f.check === 'llms_txt');
  assert.match(llmsFix.action, /^# bare\.example/);
  const preview = truncateAgentReadinessResult(result);
  assert.equal(preview.top_fixes.length, 3);
  assert.equal(preview.checks.length, 11);
  assert.ok(!('evidence' in preview.checks[0]));
});

test('SPA HTML fallback at discovery paths counts as absent, not present', async () => {
  const spa = { body: HOME, type: 'text/html' };
  const result = await agentReadiness(siteFetch({
    '/': spa, '/llms.txt': spa, '/openapi.json': spa,
    '/.well-known/mcp.json': spa, '/.well-known/x402.json': spa,
    '/.well-known/agent-card.json': spa,
  }), { url: 'https://spa.example/', domain: 'spa.example' });
  for (const id of ['llms_txt', 'openapi', 'mcp_discovery', 'x402_discovery', 'agent_card']) {
    assert.equal(result.checks.find((c) => c.id === id).status, 'fail', id);
  }
});

test('unreadable discovery endpoints are unknown and excluded from score', async () => {
  const result = await agentReadiness(siteFetch({
    '/': { body: HOME, type: 'text/html' },
    '/robots.txt': { body: 'User-agent: *\nAllow: /\n' },
    '/llms.txt': { body: 'boom', status: 503 },
    '/openapi.json': { throw: true },
    '/.well-known/openapi.json': { throw: true },
    '/openapi.yaml': { throw: true },
  }), { url: 'https://acme.example/', domain: 'acme.example' });
  const llms = result.checks.find((c) => c.id === 'llms_txt');
  assert.equal(llms.status, 'unknown');
  assert.equal(llms.points, null);
  assert.equal(result.checks.find((c) => c.id === 'openapi').status, 'unknown');
  assert.ok(result.score_breakdown.checks_unknown >= 2);
  assert.ok(result.score_breakdown.points_possible < 100);
});

test('robots disallow for the auditor skips homepage, still audits discovery', async () => {
  let homeFetched = false;
  const fetchFn = async (url) => {
    const u = new URL(String(url));
    if (u.pathname === '/') homeFetched = true;
    return siteFetch({
      '/': { body: HOME, type: 'text/html' },
      '/robots.txt': { body: 'User-agent: *\nDisallow: /\n' },
      '/llms.txt': FULL_SITE['/llms.txt'],
    })(url);
  };
  const result = await agentReadiness(fetchFn, { url: 'https://closed.example/', domain: 'closed.example' });
  assert.equal(homeFetched, false);
  assert.equal(result.homepage.fetched, false);
  assert.equal(result.checks.find((c) => c.id === 'structured_data').status, 'unknown');
  assert.equal(result.checks.find((c) => c.id === 'llms_txt').status, 'pass');
  assert.equal(result.checks.find((c) => c.id === 'ai_crawlers').status, 'fail');
});

test('completely unreachable site fails honestly, never charged', async () => {
  const result = await agentReadiness(async () => { throw new Error('dns fail'); },
    { url: 'https://down.example/', domain: 'down.example' });
  assert.equal(result.ok, false);
  assert.equal(result.error, 'SITE_UNREACHABLE');
  assert.equal(result.charged, false);
});

test('llms.txt validity: thin file is partial, valid file passes', () => {
  const thin = evaluateLlmsTxt({ ok: true, status: 200, url: 'https://x.example/llms.txt', final_url: 'https://x.example/llms.txt', text: 'hello agents', bytes: 12 });
  assert.equal(thin.status, 'partial');
  const good = evaluateLlmsTxt({ ok: true, status: 200, url: 'https://x.example/llms.txt', final_url: 'https://x.example/llms.txt', text: '# X\n\n> Summary.\n\n## Docs\n- [A](https://x.example/a)\n- [B](https://x.example/b)\n- [C](https://x.example/c)\n', bytes: 90 });
  assert.equal(good.status, 'pass');
  assert.equal(good.points, 12);
});

test('no robots.txt means no AI crawler is blocked', () => {
  const verdict = evaluateAiCrawlers({ ok: false, status: 404, url: 'https://x.example/robots.txt', text: '' });
  assert.equal(verdict.status, 'pass');
  assert.equal(verdict.evidence.robots_file, false);
});

test('invalid JSON-LD is reported, not counted as schema', () => {
  const found = schemaTypesFromHtml('<script type="application/ld+json">{not json</script>');
  assert.equal(found.json_ld_blocks, 1);
  assert.equal(found.invalid_json_ld_blocks, 1);
  assert.deepEqual(found.schema_types, []);
});
