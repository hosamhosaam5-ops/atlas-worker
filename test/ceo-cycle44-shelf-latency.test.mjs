// CEO cycle 44 (2026-12-22): shelf latency + metadata regression.
// Root cause: every request awaited ~26 sequential D1 schema writes, and
// GET /catalog.json + /llms.txt additionally rewrote growth assets.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ensureAutonomySchemaOnce } from '../src/autonomy/registry.js';
import { discoveryAssets, buildCatalog } from '../src/autonomy/p2.js';
import { x402Requirements, agentCard } from '../src/autonomy/p1.js';
import { verifyAgentSkill } from '../src/verify/catalog.js';
import { renderLandingPage } from '../src/human/pages.js';

const indexTs = readFileSync(new URL('../src/index.ts', import.meta.url), 'utf8');

function countingDb(rows = []) {
  const calls = [];
  return {
    calls,
    prepare(sql) {
      calls.push(sql);
      const stmt = {
        bind() { return stmt; },
        async run() { return { meta: { changes: 1 } }; },
        async first() { return null; },
        async all() { return { results: rows }; },
      };
      return stmt;
    },
  };
}
const writeCount = (db) => db.calls.filter((sql) => !/^\s*SELECT/i.test(sql)).length;

test('second request in same isolate issues zero schema writes', async () => {
  const db = countingDb();
  await ensureAutonomySchemaOnce(db);
  const firstWrites = writeCount(db);
  assert.ok(firstWrites >= 20, `first init should write schema, got ${firstWrites}`);
  db.calls.length = 0;
  await ensureAutonomySchemaOnce(db);
  assert.equal(db.calls.length, 0, 'memoized init must not touch D1 again');
  // Hot path uses the memoized variant, not the per-call one.
  assert.match(indexTs, /await ensureAutonomySchemaOnce\(env\.DB\)/);
});

test('catalog/llms discovery assets issue zero writes and cache per isolate', async () => {
  const rows = [
    { product_id: 'atlas_ai_data_qa_v1', name: 'ATLAS Pre-Import Data QA', description: 'qa', unit: 'order', price_usdc: 15, pricing_mode: 'FIXED_TIERS', status: 'ACTIVE', version: 1 },
    { product_id: 'atlas_verify_v1', name: 'ATLAS Verify', description: 'verify', unit: 'call', price_usdc: 0.002, pricing_mode: 'FIXED_PER_OPERATION', status: 'ACTIVE', version: 1 },
  ];
  const db = countingDb(rows);
  const assets = await discoveryAssets(db, 'https://atlas.example');
  assert.equal(writeCount(db), 0, 'discovery build must be read-only');
  assert.match(assets.catalog.audience, /AI agents and humans/);
  assert.match(assets.catalog.audience, /CRM import/);
  // llms leads with trial 0.01 before standard 15 in Current product.
  const current = assets.llms.slice(assets.llms.indexOf('## Current product'));
  assert.ok(current.indexOf('trial 0.01') > -1);
  assert.ok(current.indexOf('trial 0.01') < current.indexOf('standard 15'));
  assert.match(assets.llms, /CRM import/);
  assert.match(assets.llms, /email verification/);
  // Second call served from isolate cache: no DB access at all.
  db.calls.length = 0;
  const again = await discoveryAssets(db, 'https://atlas.example');
  assert.equal(db.calls.length, 0);
  assert.equal(again, assets);
  // buildCatalog alone is also read-only.
  const db2 = countingDb(rows);
  await buildCatalog(db2, 'https://atlas.example');
  assert.equal(writeCount(db2), 0);
  // GET routes no longer rewrite growth assets.
  assert.ok(!indexTs.includes('ensureGrowthAssets(env.DB'));
  assert.ok(!indexTs.includes('getGrowthAsset'));
  assert.match(indexTs, /public, max-age=300/);
});

test('metadata: QA 402, agent-card tags, offer title carry intent keywords', () => {
  const req = x402Requirements('https://atlas.example', { wallet: '0x0000000000000000000000000000000000000000', asset: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913' });
  for (const tag of ['csv', 'xlsx', 'data-quality', 'crm-import', 'dedupe']) {
    assert.ok(req.resource.tags.includes(tag), `QA tag ${tag}`);
  }
  assert.match(req.resource.description, /CSV\/XLSX data-quality/);
  assert.match(req.resource.description, /CRM import/);
  assert.match(req.resource.description, /dedupe/);
  // Prices unchanged.
  assert.deepEqual(req.accepts.map((a) => a.amount), ['10000', '1000000', '15000000']);

  const card = agentCard('https://atlas.example', { verifyActive: true });
  const qa = card.skills.find((s) => s.id === 'data_qa');
  for (const tag of ['x402', 'mcp', 'crm-import', 'lead-list']) assert.ok(qa.tags.includes(tag), `qa skill ${tag}`);
  const verify = verifyAgentSkill('https://atlas.example');
  for (const tag of ['x402', 'mcp', 'email-verification', 'company-enrichment']) assert.ok(verify.tags.includes(tag), `verify skill ${tag}`);

  const html = renderLandingPage({ active: true, verifyActive: true, origin: 'https://atlas.example' });
  assert.match(html, /<title>ATLAS — Lead Qualification, Email Verification &amp; Data QA \(x402\/MCP\)<\/title>/);
  // Honest trust signal: tester/scout settlement only, no customer claim.
  assert.match(html, /Settlement verified on-chain: 3 x402 payments have settled to our Base payout wallet \(tester\/scout payments, publicly visible on BaseScan\)/);
  assert.ok(html.includes('https://basescan.org/address/0x8c2Afa56FC7474C9902f7bBf43eABe642C06E8fb#tokentxns'));
});
