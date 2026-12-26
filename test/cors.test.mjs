// Browser agents could not pay ATLAS: no CORS preflight on the paid
// endpoints and the PAYMENT-REQUIRED challenge header was not exposed
// to cross-origin JavaScript (Lumiere PayCheck, checked 2026-12-26).
// These tests pin the narrow fix: public paid/preview/discovery paths
// get CORS; founder/OAuth routes never do.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  PUBLIC_CORS_PATHS,
  corsPreflight,
  isPublicCorsPath,
  withPublicCors,
} from '../src/core/cors.js';

const ORIGIN = 'https://atlas-worker.hosamhosaam5.workers.dev';

test('every paid operation and free preview is CORS-enabled', () => {
  for (const path of [
    '/v1/verify/email',
    '/v1/verify/emails',
    '/v1/verify/domain',
    '/v1/enrich/company',
    '/x402/atlas_ai_data_qa_v1',
    '/preview',
    '/v1/preview',
  ]) {
    assert.equal(isPublicCorsPath(path), true, path);
  }
});

test('founder, OAuth and internal routes are never CORS-enabled', () => {
  for (const path of [
    '/mcp',
    '/authorize',
    '/token',
    '/register',
    '/callback',
    '/bridge/chatgpt',
    '/dev/state',
    '/checkout',
    '/orders/abc',
    '/sign-sarnai',
  ]) {
    assert.equal(isPublicCorsPath(path), false, path);
    assert.equal(
      corsPreflight(new Request(ORIGIN + path, { method: 'OPTIONS' })),
      null,
      path,
    );
  }
});

test('preflight answers 204 with payment headers allowed', () => {
  const res = corsPreflight(
    new Request(ORIGIN + '/v1/verify/email', {
      method: 'OPTIONS',
      headers: {
        origin: 'https://agent.example',
        'access-control-request-method': 'POST',
        'access-control-request-headers': 'content-type,payment-signature',
      },
    }),
  );
  assert.equal(res.status, 204);
  assert.equal(res.headers.get('access-control-allow-origin'), '*');
  assert.match(res.headers.get('access-control-allow-methods'), /POST/);
  assert.match(
    res.headers.get('access-control-allow-headers'),
    /payment-signature/,
  );
  assert.equal(res.headers.get('access-control-allow-credentials'), null);
});

test('402 challenge header is readable cross-origin, body/status kept', async () => {
  const challenge = new Response(JSON.stringify({ x402Version: 2 }), {
    status: 402,
    headers: {
      'content-type': 'application/json',
      'payment-required': 'base64-challenge',
    },
  });
  const res = withPublicCors(
    new Request(ORIGIN + '/v1/verify/domain', { method: 'GET' }),
    challenge,
  );
  assert.equal(res.status, 402);
  assert.equal(res.headers.get('payment-required'), 'base64-challenge');
  assert.match(
    res.headers.get('access-control-expose-headers'),
    /payment-required/,
  );
  assert.equal(res.headers.get('access-control-allow-origin'), '*');
  assert.deepEqual(await res.json(), { x402Version: 2 });
});

test('non-public responses pass through untouched', () => {
  const res = new Response('ok', { status: 200 });
  const out = withPublicCors(new Request(ORIGIN + '/mcp'), res);
  assert.equal(out, res);
  assert.equal(out.headers.get('access-control-allow-origin'), null);
});

test('index wires preflight before routing and wraps public responses', () => {
  const index = readFileSync(
    new URL('../src/index.ts', import.meta.url),
    'utf8',
  );
  assert.match(index, /from '\.\/core\/cors\.js'/);
  assert.match(index, /corsPreflight\(request\)/);
  assert.match(index, /withPublicCors\(request, await handleFetch\(request, env, ctx\)\)/);
  assert.ok(PUBLIC_CORS_PATHS.size >= 17);
});
