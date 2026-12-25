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

test('sign-sarnai items carry the three claimed listings with correct body hashes', () => {
  assert.deepEqual(SIGN_SARNAI_ITEMS.map(i => i.listing_id), [
    '98d9f3b4-97e4-47a6-a459-56085187d161',
    'adccd4c1-8d6d-48f5-a146-345f24ce7c4c',
    '470e8450-0d66-43da-b0b5-3af90c262a1b',
  ]);
  for (const it of SIGN_SARNAI_ITEMS) {
    const h = createHash('sha256').update(canon(it.body), 'utf8').digest('hex');
    assert.equal(h, it.body_sha256, it.key);
  }
  // Cross-checked against Python canonicalization on 2026-12-26.
  // Exact-phrase-first names for verify/enrichment (batch already #1).
  assert.ok(SIGN_SARNAI_ITEMS[0].body.name.startsWith('Email Verification API by ATLAS'));
  assert.ok(SIGN_SARNAI_ITEMS[2].body.name.startsWith('Company Enrichment API by ATLAS'));
  assert.equal(SIGN_SARNAI_ITEMS[0].body_sha256, '14cb830cb521ca1dac4fce1d99c235eaa3f5e2e4eec23a5c79ef46b04762669c');
  assert.equal(SIGN_SARNAI_ITEMS[1].body_sha256, 'd791b2544ba988b29c44ea39f286d78e470a7a0ab2d8785f9aebe3832689e906');
  assert.equal(SIGN_SARNAI_ITEMS[2].body_sha256, '4e457c6be079bfd58612ce4fe9495336b6fab2a833e138f912f1957f1b9f9774');
});

test('sign-sarnai patch bodies carry verification templates', () => {
  for (const it of SIGN_SARNAI_ITEMS) {
    assert.equal(it.body.output_schema.type, 'object', it.key);
    assert.ok(Object.keys(it.body.output_schema.properties).length >= 2, it.key);
    assert.equal(it.body.verification.enforce_rules, true, it.key);
  }
  assert.ok(SIGN_SARNAI_ITEMS[0].body.output_schema.properties.verdict);
  assert.ok(SIGN_SARNAI_ITEMS[1].body.output_schema.properties.results);
  assert.ok(SIGN_SARNAI_ITEMS[2].body.output_schema.properties.company);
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
