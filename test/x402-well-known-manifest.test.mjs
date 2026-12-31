// /.well-known/x402.json is the conventional x402 manifest probe used by
// directories such as Agent Bazaar: x402Version plus resources carrying
// a url and a populated accepts[] (scheme, network, payTo). It must
// mirror the live paid 402 challenges exactly — same amounts in USDC
// base units, same asset/network/payTo, same extra.name — and must not
// publish a contact email or advertise a paused product.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { X402_MANIFEST_PATH, x402ManifestDocument } from '../src/core/x402-manifest.js';
import { ATLAS_PAY_TO_WALLET, BASE_NETWORK, BASE_USDC_CONTRACT } from '../src/core/money.js';
import { needsAutonomySchema } from '../src/core/read-only-routes.js';

const PRODUCTION_ORIGIN = 'https://atlas-worker.hosamhosaam5.workers.dev';

function productionManifest() {
  return x402ManifestDocument(PRODUCTION_ORIGIN, { wallet: ATLAS_PAY_TO_WALLET });
}

test('well-known x402 manifest validates for Agent Bazaar shape', () => {
  const doc = productionManifest();
  assert.equal(X402_MANIFEST_PATH, '/.well-known/x402.json');
  assert.equal(doc.x402Version, 2);
  assert.equal(doc.resources.length, 19);
  for (const resource of doc.resources) {
    assert.match(resource.url, /^https:\/\/atlas-worker\.hosamhosaam5\.workers\.dev\//);
    assert.ok(resource.description.length > 0);
    assert.ok(Array.isArray(resource.accepts) && resource.accepts.length > 0);
    for (const accept of resource.accepts) {
      assert.equal(accept.scheme, 'exact');
      assert.equal(accept.network, BASE_NETWORK);
      assert.equal(accept.network, 'eip155:8453');
      assert.equal(accept.asset, BASE_USDC_CONTRACT);
      assert.equal(accept.payTo, ATLAS_PAY_TO_WALLET);
      assert.equal(accept.maxTimeoutSeconds, 300);
      assert.equal(accept.extra.name, 'USD Coin');
      assert.equal(accept.extra.version, '2');
      assert.match(accept.amount, /^\d+$/);
    }
  }
  assert.doesNotMatch(JSON.stringify(doc), /[\w.+-]+@[\w-]+\.[\w.]+/);
});

test('manifest amounts mirror live paid endpoints in base units', () => {
  const doc = productionManifest();
  const byUrl = new Map(doc.resources.map((r) => [r.url, r]));
  const qa = byUrl.get(PRODUCTION_ORIGIN + '/x402/atlas_ai_data_qa_v1');
  assert.deepEqual(qa.accepts.map((a) => a.amount), ['10000', '1000000', '15000000']);
  assert.deepEqual(qa.accepts.map((a) => a.extra.tier_id), ['trial', 'agent', 'standard']);
  assert.equal(qa.accepts[0].extra.per_customer_limit, 1);
  assert.match(qa.description, /trial 0\.01 USDC\/200 rows once per customer/);
  const expected = {
    '/v1/verify/email': '2000',
    '/v1/verify/emails': '40000',
    '/v1/verify/domain': '2000',
    '/v1/enrich/company': '8000',
    '/v1/leads/qualify': '990000',
    '/v1/hiring/signals': '4000',
    '/v1/domain/trust': '4000',
    '/v1/extract/markdown': '1500',
    '/v1/tech/stack': '1200',
    '/v1/company/profile': '4000',
    '/v1/agent/readiness': '3000',
    '/v1/token/safety': '8000',
  };
  for (const [path, amount] of Object.entries(expected)) {
    const resource = byUrl.get(PRODUCTION_ORIGIN + path);
    assert.ok(resource, path);
    assert.deepEqual(resource.accepts.map((a) => a.amount), [amount]);
    assert.match(resource.description, /No SMTP probe is performed/);
  }
});

test('manifest derives urls from serving origin and respects gates', () => {
  const doc = x402ManifestDocument('https://preview.example/', { wallet: ATLAS_PAY_TO_WALLET });
  assert.ok(doc.resources.every((r) => r.url.startsWith('https://preview.example/')));
  const qaOnly = x402ManifestDocument(PRODUCTION_ORIGIN, {
    wallet: ATLAS_PAY_TO_WALLET, qaActive: true, verifyActive: false,
  });
  assert.deepEqual(qaOnly.resources.map((r) => r.url), [PRODUCTION_ORIGIN + '/x402/atlas_ai_data_qa_v1']);
  const paused = x402ManifestDocument(PRODUCTION_ORIGIN, {
    wallet: ATLAS_PAY_TO_WALLET, qaActive: false, verifyActive: false,
  });
  assert.deepEqual(paused, { x402Version: 2, resources: [] });
  const noWallet = x402ManifestDocument(PRODUCTION_ORIGIN, { wallet: '' });
  assert.deepEqual(noWallet.resources, []);
});

test('index serves well-known x402 manifest publicly without schema DDL', () => {
  const index = readFileSync(new URL('../src/index.ts', import.meta.url), 'utf8');
  assert.match(index, /pathname === X402_MANIFEST_PATH/);
  assert.match(index, /x402ManifestDocument\(origin/);
  // Legacy discovery document stays for backward compatibility.
  assert.match(index, /pathname === "\/\.well-known\/x402" && request\.method === "GET"/);
  assert.match(index, /"\/\.well-known\/x402\.json"/);
  assert.equal(needsAutonomySchema('GET', X402_MANIFEST_PATH), false);
  assert.equal(needsAutonomySchema('HEAD', X402_MANIFEST_PATH), false);
  assert.equal(needsAutonomySchema('POST', X402_MANIFEST_PATH), true);
  const p2 = readFileSync(new URL('../src/autonomy/p2.js', import.meta.url), 'utf8');
  assert.match(p2, /x402 manifest: '\+origin\+'\/\.well-known\/x402\.json'/);
});
