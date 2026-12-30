import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { SIGN_SARNAI_HTML } from '../src/core/sign-sarnai-page.js';
const SIGN_SARNAI_ITEMS = JSON.parse(SIGN_SARNAI_HTML.match(/const ITEMS=(\[[\s\S]*?\]);\nconst \$/)[1]);
import { needsAutonomySchema } from '../src/core/read-only-routes.js';

// Canonical JSON exactly as SarnAI documents it (and as Python
// json.dumps(sort_keys=True, separators=(',',':'), ensure_ascii=False)).
function canon(v) {
  if (Array.isArray(v)) return '[' + v.map(canon).join(',') + ']';
  if (v && typeof v === 'object')
    return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}';
  return JSON.stringify(v);
}

test('sign-sarnai carries the qualify_leads listing with correct body hash', () => {
  assert.deepEqual(SIGN_SARNAI_ITEMS.map(i => i.listing_id), [
    '4790d781-ff9e-4ed8-bb9c-3b325306edef',
  ]);
  for (const it of SIGN_SARNAI_ITEMS) {
    const h = createHash('sha256').update(canon(it.body), 'utf8').digest('hex');
    assert.equal(h, it.body_sha256, it.key);
  }
  assert.ok(SIGN_SARNAI_ITEMS[0].body.name.startsWith('Lead List Qualification API by ATLAS'));
  assert.equal(SIGN_SARNAI_ITEMS[0].body.pricing_amount, '0.99 USDC per call');
  assert.equal(SIGN_SARNAI_ITEMS[0].body.connections[0].details.method, 'POST');
  assert.equal(SIGN_SARNAI_ITEMS[0].body_sha256, 'f4d067a932f7db88b1cb25a65d612a0ee4daf13d2812312a1d9f6f4b69565278');
});

test('sign-sarnai page includes the claim step and guards the wallet', () => {
  for (const needle of ['Agent Discovery Board', 'action: update-listing', 'body_sha256: ',
    'personal_sign', 'eth_requestAccounts', "endsWith('e8fb')", '300 ثانية', 'توقيع رسالة فقط',
    '/ownership?claimant=0x8c2Afa56FC7474C9902f7bBf43eABe642C06E8fb', 'file_content'])
    assert.ok(SIGN_SARNAI_HTML.includes(needle), needle);
  assert.ok(!/private[_ ]?key|seed phrase/i.test(SIGN_SARNAI_HTML));
});

test('sign-sarnai route is wired read-only', () => {
  const indexTs = readFileSync(new URL('../src/index.ts', import.meta.url), 'utf8');
  assert.ok(indexTs.includes('pathname === "/sign-sarnai"'));
  assert.equal(needsAutonomySchema('GET', '/sign-sarnai'), false);
});

test('sign page carries AgentX registration card with fresh timestamp', () => {
  for (const needle of ['بطاقة AgentX', 'AgentX-Registration-v1', 'action: register',
    'id: ', 'atlas-lead-qualification', 'priceUsdc: ', 'per_call',
    '0x8c2afa56fc7474c9902f7bbf43eabe642c06e8fb', 'e2ePublicKey: ',
    'timestamp: ', '10 دقائق', 'agentxSign', 'agentxOut',
    'Math.floor(Date.now()/1000)'])
    assert.ok(SIGN_SARNAI_HTML.includes(needle), needle);
});
