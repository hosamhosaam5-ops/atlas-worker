// Public MCP endpoint tests (2026-12-16): stateless streamable HTTP at
// /mcp/public for Official MCP Registry discovery. Free/informational
// tools only — no founder/write tools, no DB, paid tools return x402
// instructions only. All network is mocked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  handlePublicMcp, PUBLIC_MCP_PATH, PUBLIC_MCP_TOOLS, PUBLIC_MCP_TOOL_NAMES,
} from '../src/mcp/public.js';
import { MCP_TOOLS, FOUNDER_GATED_TOOLS } from '../src/mcp/tools-registry.js';

const ORIGIN = 'https://atlas.example';
const WALLET = '0x1111111111111111111111111111111111111111';

function mockFetch() {
  return async (url) => {
    const u = new URL(String(url));
    if (u.hostname === 'cloudflare-dns.com' || u.hostname === 'dns.google') {
      const name = u.searchParams.get('name');
      const type = u.searchParams.get('type');
      const answers = {
        'acme.com|MX': [{ type: 15, data: '10 mail.acme.com.' }],
        'acme.com|TXT': [{ type: 16, data: '"v=spf1 -all"' }],
        '_dmarc.acme.com|TXT': [{ type: 16, data: '"v=DMARC1; p=reject"' }],
        'acme.com|A': [{ type: 1, data: '93.184.216.34' }],
      }[name + '|' + type] || [];
      return Response.json({ Status: 0, AD: true, Answer: answers });
    }
    if (u.hostname === 'rdap.org') return Response.json({ errorCode: 404 }, { status: 404 });
    throw new Error('unexpected fetch in public MCP test: ' + u.hostname);
  };
}

function rpc(body, { headers = {}, ...ctx } = {}) {
  return handlePublicMcp(new Request(ORIGIN + PUBLIC_MCP_PATH, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  }), {
    origin: ORIGIN, qaActive: true, verifyActive: true, wallet: WALLET,
    fetchFn: mockFetch(), skipRateLimit: true, ...ctx,
  });
}
const call = (name, args = {}, opts) =>
  rpc({ jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name, arguments: args } }, opts);

test('public MCP initialize negotiates protocol version and identifies the server', async () => {
  const res = await rpc({
    jsonrpc: '2.0', id: 1, method: 'initialize',
    params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 't', version: '0' } },
  });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('mcp-protocol-version'), '2025-03-26');
  const body = await res.json();
  assert.equal(body.result.protocolVersion, '2025-03-26');
  assert.equal(body.result.serverInfo.name, 'io.github.hosamhosaam5-ops/atlas');
  assert.equal(body.result.capabilities.tools.listChanged, false);

  const future = await (await rpc({
    jsonrpc: '2.0', id: 2, method: 'initialize', params: { protocolVersion: '2999-01-01' },
  })).json();
  assert.equal(future.result.protocolVersion, '2025-06-18'); // latest supported

  const note = await rpc({ jsonrpc: '2.0', method: 'notifications/initialized' });
  assert.equal(note.status, 202);
  const ping = await (await rpc({ jsonrpc: '2.0', id: 3, method: 'ping' })).json();
  assert.deepEqual(ping.result, {});
});

test('public MCP tools/list contains only the public free/instruction tools', async () => {
  const body = await (await rpc({ jsonrpc: '2.0', id: 1, method: 'tools/list' })).json();
  const names = body.result.tools.map((t) => t.name);
  assert.deepEqual(names, [...PUBLIC_MCP_TOOL_NAMES]);
  assert.deepEqual(names, [
    'atlas_catalog', 'atlas_preview_qa', 'atlas_verify_preview', 'atlas_data_qa_x402',
    'atlas_verify_email', 'atlas_verify_emails_batch', 'atlas_verify_domain', 'atlas_enrich_company', 'atlas_qualify_leads', 'atlas_hiring_signals', 'atlas_domain_trust_audit', 'atlas_extract_markdown', 'atlas_tech_stack', 'atlas_company_profile', 'atlas_agent_readiness', 'atlas_token_safety', 'atlas_model_route', 'atlas_vertical_search', 'atlas_feed_reader', 'atlas_places_search', 'atlas_site_qa', 'atlas_card_image', 'atlas_link_safety', 'atlas_doc_extract', 'atlas_page_watch', 'atlas_arabic_text', 'atlas_currency_convert', 'atlas_phone_validate', 'atlas_page_extract', 'atlas_domain_availability',
  ]);
  const founderNames = new Set(MCP_TOOLS.map((t) => t.name));
  for (const tool of body.result.tools) {
    assert.ok(!founderNames.has(tool.name), tool.name + ' must not shadow a founder MCP tool');
    assert.ok(!FOUNDER_GATED_TOOLS.has(tool.name));
    assert.equal(tool.annotations.readOnlyHint, true);
    assert.equal(tool.annotations.destructiveHint, false);
    assert.equal(tool.inputSchema.type, 'object');
    assert.equal(tool.outputSchema.type, 'object', tool.name + ' needs an outputSchema');
    assert.ok(tool.outputSchema.description, tool.name + ' outputSchema needs a description');
  }
});

test('public MCP rejects founder/unknown tools and unknown methods', async () => {
  for (const name of ['execute_ceo', 'write_memory', 'start_demand_window', 'browser_control', 'nope']) {
    const body = await (await call(name, {})).json();
    assert.equal(body.error.code, -32602, name);
    assert.equal(body.result, undefined);
  }
  const method = await (await rpc({ jsonrpc: '2.0', id: 1, method: 'resources/list' })).json();
  assert.equal(method.error.code, -32601);
  const parse = await rpc('{not json');
  assert.equal(parse.status, 400);
  assert.equal((await parse.json()).error.code, -32700);
  const batch = await rpc([{ jsonrpc: '2.0', id: 1, method: 'ping' }]);
  assert.equal(batch.status, 400);
});

test('public MCP GET is 405 with endpoint info (stateless, no SSE)', async () => {
  const res = await handlePublicMcp(new Request(ORIGIN + PUBLIC_MCP_PATH), { origin: ORIGIN });
  assert.equal(res.status, 405);
  assert.match(res.headers.get('allow'), /POST/);
  const body = await res.json();
  assert.equal(body.endpoint, ORIGIN + '/mcp/public');
  assert.deepEqual(body.tools, [...PUBLIC_MCP_TOOL_NAMES]);
});

test('atlas_catalog reports honest ACTIVE/PAUSED state and endpoints', async () => {
  const active = (await (await call('atlas_catalog')).json()).result.structuredContent;
  assert.equal(active.offer.offer_status, 'ACTIVE');
  assert.equal(active.verify.offer_status, 'ACTIVE');
  assert.equal(active.endpoints.public_mcp, ORIGIN + '/mcp/public');
  assert.deepEqual(active.offer.tiers.map((t) => t.id), ['preview', 'trial', 'agent', 'standard']);

  const paused = (await (await call('atlas_catalog', {}, { qaActive: false, verifyActive: false })).json())
    .result.structuredContent;
  assert.equal(paused.offer.offer_status, 'PAUSED');
  assert.equal(paused.verify.offer_status, 'PAUSED');
  assert.match(paused.offer.message, /Do not submit payment/);
});

test('atlas_preview_qa runs the free preview engine, truncated and unstored', async () => {
  const csv = 'name,email\n Ada ,ada@acme.com\nAda,ada@acme.com\n, \nBob,bob@acme.com\n';
  const body = await (await call('atlas_preview_qa', { csv })).json();
  const out = body.result.structuredContent;
  assert.equal(out.ok, true);
  assert.equal(out.price_usdc, 0);
  assert.equal(out.stored, false);
  assert.equal(out.qa.rows_in, 4);
  assert.ok(out.preview_rows.length <= 10);
  assert.match(out.audit_report, /rows_in=4/);

  const tooMany = 'a\n' + Array.from({ length: 101 }, (_, i) => 'r' + i).join('\n');
  const refused = await (await call('atlas_preview_qa', { csv: tooMany })).json();
  assert.equal(refused.result.isError, true);
  assert.equal(refused.result.structuredContent.error, 'ROW_LIMIT_EXCEEDED');

  const missing = await (await call('atlas_preview_qa', {})).json();
  assert.equal(missing.result.structuredContent.error, 'CSV_REQUIRED');
});

test('atlas_verify_preview returns truncated verdicts, capped at 10 emails', async () => {
  const body = await (await call('atlas_verify_preview', { emails: ['jane@acme.com'] })).json();
  const out = body.result.structuredContent;
  assert.equal(out.ok, true);
  assert.equal(out.preview, true);
  assert.equal(out.stored, false);
  assert.equal(out.results.length, 1);
  assert.equal(out.results[0].verdict, 'accept');
  assert.equal(out.summary.total, 1);

  const tooMany = await (await call('atlas_verify_preview', {
    emails: Array.from({ length: 11 }, (_, i) => 'u' + i + '@acme.com'),
  })).json();
  assert.equal(tooMany.result.structuredContent.error, 'PREVIEW_TOO_LARGE');
});

test('paid tools return x402 instructions only, never execute, and refuse while paused', async () => {
  const qa = (await (await call('atlas_data_qa_x402', { tier: 'agent' })).json()).result.structuredContent;
  assert.equal(qa.payment_required, true);
  assert.equal(qa.endpoint, ORIGIN + '/x402/atlas_ai_data_qa_v1');
  assert.equal(qa.challenge.accepts.length, 1);
  assert.equal(qa.challenge.accepts[0].amount, '1000000');
  assert.equal(qa.challenge.accepts[0].payTo, WALLET);
  assert.equal(qa.order, undefined);

  const verify = (await (await call('atlas_verify_email', { email: 'jane@acme.com' })).json())
    .result.structuredContent;
  assert.equal(verify.payment_required, true);
  assert.equal(verify.price_usdc, 0.002);
  assert.equal(verify.result, undefined); // not executed for free

  const malformed = (await (await call('atlas_verify_email', { email: 'not-an-email' })).json())
    .result.structuredContent;
  assert.equal(malformed.ok, false);
  assert.equal(malformed.charged, false);

  const pausedQa = (await (await call('atlas_data_qa_x402', {}, { qaActive: false })).json())
    .result.structuredContent;
  assert.equal(pausedQa.do_not_pay, true);
  const pausedVerify = (await (await call('atlas_enrich_company', { domain: 'acme.com' }, { verifyActive: false })).json())
    .result.structuredContent;
  assert.equal(pausedVerify.do_not_pay, true);
});

test('public MCP enforces body cap and rate limit', async () => {
  const huge = JSON.stringify({
    jsonrpc: '2.0', id: 1, method: 'tools/call',
    params: { name: 'atlas_preview_qa', arguments: { csv: 'a\n' + 'x'.repeat(600_000) } },
  });
  const res = await rpc(huge);
  assert.equal(res.status, 413);

  // Fresh client IP so the shared per-isolate limiter starts clean.
  let last;
  for (let i = 0; i < 31; i++) {
    last = await handlePublicMcp(new Request(ORIGIN + PUBLIC_MCP_PATH, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.99' },
      body: JSON.stringify({ jsonrpc: '2.0', id: i, method: 'ping' }),
    }), { origin: ORIGIN, fetchFn: mockFetch() });
  }
  assert.equal(last.status, 429);
});

test('server.json matches the public endpoint for the Official MCP Registry', () => {
  const server = JSON.parse(readFileSync(new URL('../server.json', import.meta.url), 'utf8'));
  assert.equal(server.$schema, 'https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json');
  assert.equal(server.name, 'io.github.hosamhosaam5-ops/atlas');
  assert.ok(server.description.length <= 100);
  assert.equal(server.version, '1.0.1');
  assert.equal(server.icons.length, 1);
  assert.match(server.icons[0].src, /^https:\/\//);
  assert.equal(server.repository.url, 'https://github.com/hosamhosaam5-ops/atlas-worker');
  assert.equal(server.websiteUrl, 'https://atlas-worker.hosamhosaam5.workers.dev');
  assert.deepEqual(server.remotes, [{
    type: 'streamable-http',
    url: 'https://atlas-worker.hosamhosaam5.workers.dev' + PUBLIC_MCP_PATH,
  }]);
  assert.equal(PUBLIC_MCP_TOOLS.length, 30);
});

test('index routes /mcp/public publicly and keeps founder /mcp OAuth-gated', () => {
  const index = readFileSync(new URL('../src/index.ts', import.meta.url), 'utf8');
  assert.match(index, /pathname === PUBLIC_MCP_PATH/);
  assert.match(index, /apiRoute: "\/mcp"/);
  assert.match(index, /pathname === "\/mcp" \|\| pathname === "\/authorize"/);
  assert.ok(index.indexOf('pathname === PUBLIC_MCP_PATH') < index.indexOf('return mcpOAuth.fetch'));
});

test('every public MCP tool argument is described (directory quality)', () => {
  for (const tool of PUBLIC_MCP_TOOLS) {
    for (const [name, prop] of Object.entries(tool.inputSchema.properties || {})) {
      assert.ok(prop.description, tool.name + '.' + name + ' needs a description');
      if (prop.type === 'array') assert.ok(prop.items.description, tool.name + '.' + name + '[] needs a description');
    }
  }
});
