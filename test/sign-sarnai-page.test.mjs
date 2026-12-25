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
  assert.equal(SIGN_SARNAI_ITEMS[0].body_sha256, '2badffc21e99cc91a817d81006a5c962b4178b68c1877c6dc448aba6c5aaafcc');
  assert.equal(SIGN_SARNAI_ITEMS[1].body_sha256, '425f184a10d91dd7e2cc61965d924a7184ced56809929af6af20dc619480fd99');
  assert.equal(SIGN_SARNAI_ITEMS[2].body_sha256, '3600d38f4bdbb09cd737e3af0dd1b585ede0aac38be1477a0b87a410f2152d72');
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
