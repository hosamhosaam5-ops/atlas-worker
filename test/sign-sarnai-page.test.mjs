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

test('sign-sarnai items carry the domain + Data QA claimed listings with correct body hashes', () => {
  assert.deepEqual(SIGN_SARNAI_ITEMS.map(i => i.listing_id), [
    'b273d112-8d26-45a9-8f71-dec3c8d83bf5',
    'b1128f66-b32e-4675-b7e1-34e7473e44f9',
  ]);
  for (const it of SIGN_SARNAI_ITEMS) {
    const h = createHash('sha256').update(canon(it.body), 'utf8').digest('hex');
    assert.equal(h, it.body_sha256, it.key);
  }
  // Cross-checked against Python canonicalization on 2026-12-28.
  assert.ok(SIGN_SARNAI_ITEMS[0].body.name.startsWith('Domain Verification API by ATLAS'));
  assert.ok(SIGN_SARNAI_ITEMS[1].body.name.startsWith('CSV Data Quality API by ATLAS'));
  assert.equal(SIGN_SARNAI_ITEMS[0].body_sha256, 'cee509267317f9ec883bd19440e5c60c4d4f20d1c65cce3619d1a07f903bb3c5');
  assert.equal(SIGN_SARNAI_ITEMS[1].body_sha256, 'ddf66757fa944327c5786166dc2ab026e92a1afe9b8a9e96fb31c16559fba6cd');
});

test('sign-sarnai patch bodies carry verification templates', () => {
  for (const it of SIGN_SARNAI_ITEMS) {
    assert.equal(it.body.output_schema.type, 'object', it.key);
    assert.ok(Object.keys(it.body.output_schema.properties).length >= 2, it.key);
  }
  assert.ok(SIGN_SARNAI_ITEMS[0].body.output_schema.properties.verdict);
  assert.ok(SIGN_SARNAI_ITEMS[1].body.output_schema.properties.report);
});

test('sign-sarnai page signs the documented message and guards the wallet', () => {
  for (const needle of ['Agent Discovery Board', 'action: update-listing', 'body_sha256: ',
    'personal_sign', 'eth_requestAccounts', "endsWith('e8fb')", '300 ثانية', 'توقيع رسالة فقط'])
    assert.ok(SIGN_SARNAI_HTML.includes(needle), needle);
  assert.ok(!/private[_ ]?key|seed phrase/i.test(SIGN_SARNAI_HTML));
});

test('sign-sarnai route is wired read-only', () => {
  const indexTs = readFileSync(new URL('../src/index.ts', import.meta.url), 'utf8');
  assert.ok(indexTs.includes('pathname === "/sign-sarnai"'));
  assert.equal(needsAutonomySchema('GET', '/sign-sarnai'), false);
});
