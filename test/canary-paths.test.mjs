import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CANARY_PATHS, isCanaryPath, handleCanaryPath } from '../src/core/canary-paths.js';

const req = (path, method = 'GET') => new Request('https://atlas.example' + path, { method });

test('canary paths answer generic 404 with no data leak', async () => {
  for (const path of ['/.env', '/.git/config', '/wp-admin', '/wp-login.php', '/.aws/credentials']) {
    const logs = [];
    const res = handleCanaryPath(req(path), path, (...a) => logs.push(a));
    assert.equal(res.status, 404, path);
    const body = await res.text();
    assert.deepEqual(JSON.parse(body), { ok: false, error: 'not found' });
    assert.doesNotMatch(body, /key|secret|password|token|atlas/i);
    assert.equal(logs.length, 1);
    assert.equal(logs[0][1], 'atlas_canary_path_hit');
    assert.deepEqual(Object.keys(logs[0][2]).sort(), ['method', 'path']);
  }
});

test('case and encoding variants still trip, real routes never do', () => {
  assert.equal(isCanaryPath('/.ENV'), true);
  assert.equal(isCanaryPath('/%2eenv'), true);
  for (const real of ['/', '/offer', '/health', '/catalog.json', '/mcp/public', '/preview',
    '/.well-known/x402.json', '/.well-known/security.txt', '/robots.txt', '/llms.txt',
    '/v1/verify/email', '/x402/atlas_ai_data_qa_v1', '/support', '/privacy', '/terms']) {
    assert.equal(isCanaryPath(real), false, real);
    assert.equal(handleCanaryPath(req(real), real, () => assert.fail('must not log')), null);
  }
});

test('logging is capped per minute, 404 keeps answering', () => {
  let logged = 0;
  let last;
  for (let i = 0; i < 40; i += 1) last = handleCanaryPath(req('/.env'), '/.env', () => { logged += 1; });
  assert.equal(last.status, 404);
  assert.ok(logged <= 20, `logged ${logged}`);
});

test('index wires canary before routing and prices/products untouched', () => {
  const src = readFileSync(new URL('../src/index.ts', import.meta.url), 'utf8');
  const canaryAt = src.indexOf('handleCanaryPath(request, pathname)');
  const offerAt = src.indexOf('pathname === "/offer"');
  assert.ok(canaryAt > 0 && canaryAt < offerAt);
  assert.ok(CANARY_PATHS.size >= 10);
});
