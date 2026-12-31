import test from 'node:test';
import assert from 'node:assert/strict';

test('debug six products wiring', async () => {
  try {
    const catalog = await import('../src/verify/catalog.js');
    assert.equal(catalog.VERIFY_OPERATIONS.length, 18, 'ops length');
    const handler = await import('../src/verify/handler.js');
    const mcp = await import('../src/mcp/public.js');
    assert.equal(mcp.PUBLIC_MCP_TOOLS.length, 22, 'mcp tools');
    const req = new Request('https://atlas.example/v1/preview', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model_route: { task: 'chat' } }),
    });
    const res = await handler.handleVerifyPreview(req, { origin: 'https://atlas.example', skipRateLimit: true });
    const body = await res.json();
    assert.equal(body.ok, true, 'preview model_route: ' + JSON.stringify(body).slice(0, 300));
    const req2 = new Request('https://atlas.example/v1/preview', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ card_image: { title: 'Hi' } }),
    });
    const res2 = await handler.handleVerifyPreview(req2, { origin: 'https://atlas.example', skipRateLimit: true });
    assert.equal((await res2.json()).ok, true, 'preview card_image');
  } catch (e) {
    process.stdout.write('::error title=DEBUG-SIX::' + String(e && e.message || e).replace(/\n/g, ' | ').slice(0, 900) + '\n');
    throw e;
  }
});
