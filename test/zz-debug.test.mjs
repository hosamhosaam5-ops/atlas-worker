import test from 'node:test';
import assert from 'node:assert/strict';

test('debug suspect assertions', async () => {
  const steps = [];
  const step = async (name, fn) => { try { await fn(); steps.push(name + ':ok'); } catch (e) { steps.push(name + ':FAIL ' + String(e && e.message || e).slice(0, 400)); } };
  await step('bazaar', async () => {
    const { VERIFY_OPERATIONS, verifyRequirements } = await import('../src/verify/catalog.js');
    for (const op of VERIFY_OPERATIONS) {
      const c = verifyRequirements('https://atlas.example', op, '0x' + '1'.repeat(40));
      assert.ok(c.resource.serviceName.length <= 32, op.id + ' serviceName');
      assert.ok(c.resource.tags.length <= 5, op.id + ' tags');
      for (const t of c.resource.tags) assert.ok(t.length <= 32, op.id + ' tag ' + t);
      assert.ok(c.resource.description.length > 40, op.id + ' desc');
      btoa(JSON.stringify(c));
    }
  });
  await step('manifest', async () => {
    const { x402ManifestDocument } = await import('../src/core/x402-manifest.js');
    const { ATLAS_PAY_TO_WALLET } = await import('../src/core/money.js');
    const doc = x402ManifestDocument('https://atlas-worker.hosamhosaam5.workers.dev', { wallet: ATLAS_PAY_TO_WALLET });
    assert.equal(doc.resources.length, 19, 'resources ' + doc.resources.length);
    assert.doesNotMatch(JSON.stringify(doc), /[\w.+-]+@[\w-]+\.[\w.]+/);
  });
  await step('offer', async () => {
    const { renderLandingPage } = await import('../src/human/pages.js');
    const html = renderLandingPage({ active: true, verifyActive: true, origin: 'https://atlas.example' });
    const m = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
    JSON.parse(m[1]);
  });
  await step('mcp-names', async () => {
    const { PUBLIC_MCP_TOOLS, PUBLIC_MCP_TOOL_NAMES } = await import('../src/mcp/public.js');
    const { MCP_TOOLS, FOUNDER_GATED_TOOLS } = await import('../src/mcp/tools-registry.js');
    const founderNames = new Set(MCP_TOOLS.map((t) => t.name));
    for (const tool of PUBLIC_MCP_TOOLS) {
      assert.ok(!founderNames.has(tool.name), tool.name + ' shadows founder');
      assert.ok(!FOUNDER_GATED_TOOLS.has(tool.name), tool.name + ' gated');
    }
    assert.equal(PUBLIC_MCP_TOOL_NAMES.length, 22);
  });
  await step('six', async () => {
    const { validateSiteQaInput, siteQa } = await import('../src/verify/siteqa.js');
    const html = '<html lang="en"><head><title>Acme Widgets Home</title><meta name="description" content="Widgets"><meta name="viewport" content="width=device-width"></head><body><h1>Acme</h1><img src="/a.png" alt="A"><a href="/ok">ok</a><a href="/gone">gone</a></body></html>';
    const fetchFn = async (url) => {
      const u = String(url);
      if (u.endsWith('/robots.txt')) return new Response('', { status: 404 });
      if (u.endsWith('/gone')) return new Response('no', { status: 404 });
      if (u.endsWith('/ok')) return new Response('ok', { status: 200, headers: { 'content-type': 'text/html' } });
      return new Response(html, { status: 200, headers: { 'content-type': 'text/html', 'strict-transport-security': 'max-age=1', 'content-encoding': 'gzip' } });
    };
    const out = await siteQa(fetchFn, validateSiteQaInput({ domain: 'acme.example.com' }).input);
    assert.equal(out.ok, true, JSON.stringify(out).slice(0, 300));
    assert.equal(out.link_sample.broken_count, 1);
  });
  console.error('::error title=DEBUG-SIX::' + steps.join(' ;; ').replace(/\n/g, ' ').slice(0, 1500));
  assert.ok(steps.every((s) => s.endsWith(':ok')), steps.join(' ;; '));
});
