// x402 fail-closed contract regression tests.
// These checks intentionally do not activate the production offer, contact a facilitator,
// create an order, or submit a payment. They guard the source-level ordering of safety gates.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { getPaidOfferReadinessError } from '../src/core/paidOfferReadiness.js';

const source = readFileSync(new URL('../src/index.ts', import.meta.url), 'utf8');

function between(start, end) {
  const from = source.indexOf(start);
  assert.notEqual(from, -1, `missing source anchor: ${start}`);
  const to = source.indexOf(end, from + start.length);
  assert.notEqual(to, -1, `missing end anchor: ${end}`);
  return source.slice(from, to);
}

test('x402 route rejects missing wallet before constructing payment requirements', () => {
  const route = between(
    'if ((request.method === "GET" || request.method === "HEAD" || request.method === "POST") && pathname === "/x402/atlas_ai_data_qa_v1")',
    'const tierParam = new URL(request.url).searchParams.get("tier")'
  );
  assert.match(route, /if\s*\(!wallet\)/);
  assert.match(route, /X402_WALLET_NOT_CONFIGURED/);
  assert.match(route, /return json\(\{ ok: false, error: "X402_WALLET_NOT_CONFIGURED" \}, 503\)/);
  assert.match(route, /String\(product\.status\) !== "ACTIVE"/);
  assert.match(route, /Number\(product\.price_usdc\) !== STANDARD_TIER\.price_usdc/); // Wave 3: price from src/core/offer.js
  assert.match(route, /X402_PRODUCT_NOT_READY/);
  assert.match(route, /getPaidOfferReadinessError/);
  assert.match(route, /X402_OFFER_NOT_READY/);
});

test('test-mode bootstrap never overwrites an existing paused production product', () => {
  const route = between(
    'if ((request.method === "GET" || request.method === "HEAD" || request.method === "POST") && pathname === "/x402/atlas_ai_data_qa_v1")',
    'const wallet = String(env.ATLAS_WALLET_ADDRESS || "").trim();'
  );
  assert.match(route, /isLocalX402TestMode\(env as any, request\.url\)/);
  assert.match(route, /if \(localX402TestMode\)/);
  assert.match(route, /if \(!testProduct\) await upsertProduct/);
  assert.doesNotMatch(route, /UPDATE products SET status\s*=\s*['"]ACTIVE['"]/);
});

test('payment verification and nonce reservation occur after fail-closed product gate', () => {
  const route = between(
    'if ((request.method === "GET" || request.method === "HEAD" || request.method === "POST") && pathname === "/x402/atlas_ai_data_qa_v1")',
    'if (request.method === "GET" && pathname === "/.well-known/oauth-authorization-server")'
  );
  const productGate = route.indexOf('X402_PRODUCT_NOT_READY');
  const requirements = route.indexOf('const req = x402Requirements');
  const nonceReservation = route.indexOf('const nonceKey = "x402_nonce|"');
  const facilitatorVerify = route.indexOf('facilitator + "/verify"');
  assert.ok(productGate >= 0, 'paused/inactive product gate must exist');
  assert.ok(requirements > productGate, 'payment requirements must follow product gate');
  assert.ok(nonceReservation > requirements, 'nonce reservation must follow product gate');
  assert.ok(facilitatorVerify > nonceReservation, 'facilitator verification must follow nonce reservation');
});


test('paid readiness accepts API/A2A delivery without email; unknown delivery provider fails closed', () => {
  const base = {
    PAYMENT_PROVIDER: 'BASE_RPC',
    ATLAS_WALLET_ADDRESS: '0x1111111111111111111111111111111111111111',
    FILE_STORAGE: 'LOCAL',
    DB: {},
    EMAIL_PROVIDER: 'MOCK',
  };
  assert.equal(getPaidOfferReadinessError({ ...base, DELIVERY_PROVIDER: 'A2A' }), null);
  assert.equal(getPaidOfferReadinessError({ ...base, DELIVERY_PROVIDER: 'API' }), null);
  assert.equal(getPaidOfferReadinessError({ ...base, DELIVERY_PROVIDER: 'EMAIL' }), null); // legacy config still delivers via API response
  assert.equal(getPaidOfferReadinessError({ ...base, DELIVERY_PROVIDER: 'PIGEON' }), 'PAID_DELIVERY_PROVIDER_NOT_LIVE');
  assert.equal(getPaidOfferReadinessError({ ...base, DELIVERY_PROVIDER: 'A2A', DB: undefined }), 'PAID_STORAGE_PROVIDER_NOT_READY');
});

test('direct x402 purchase allowed; forged A2A task context refused before payment flow', () => {
  const route = between(
    'if ((request.method === "GET" || request.method === "HEAD" || request.method === "POST") && pathname === "/x402/atlas_ai_data_qa_v1")',
    'if (request.method === "GET" && pathname === "/.well-known/oauth-authorization-server")'
  );
  const contextGate = route.indexOf('A2A_TASK_CONTEXT_INVALID');
  const readinessGate = route.indexOf('getPaidOfferReadinessError');
  const nonceReservation = route.indexOf('const nonceKey = "x402_nonce|"');
  assert.ok(contextGate >= 0, 'A2A context gate must exist');
  assert.ok(readinessGate > contextGate, 'A2A context gate must run before paid readiness/payment flow');
  assert.ok(nonceReservation > contextGate, 'A2A context gate must run before nonce reservation');
  assert.match(route, /verifyA2ATaskCapability\(env\.DB, a2aTaskId, signatureForTask\)/);
  assert.doesNotMatch(route, /A2A_TASK_CONTEXT_REQUIRED/);
  assert.match(route, /claimTrial\(env\.DB/); // trial gate before settle
  assert.ok(route.indexOf('claimTrial(env.DB') < route.indexOf('facilitator + "/settle"'));
});
