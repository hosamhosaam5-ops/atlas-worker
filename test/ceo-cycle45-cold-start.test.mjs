// CEO cycle 45: cold-start latency. Public read/discovery routes must not
// pay autonomy schema DDL; write routes keep bootstrap, batched in D1.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { needsAutonomySchema } from '../src/core/read-only-routes.js';
import { ensureAutonomySchema } from '../src/autonomy/registry.js';
import { getDemandStatus } from '../src/autonomy/demand-status.js';
import { trustSnapshot, commerceSnapshot } from '../src/autonomy/p3.js';

const indexTs = readFileSync(new URL('../src/index.ts', import.meta.url), 'utf8');

test('read/discovery/health routes skip autonomy schema init', () => {
  for (const path of [
    '/health', '/demand/status', '/.well-known/x402', '/llms.txt',
    '/offer', '/', '/catalog.json', '/openapi.json', '/robots.txt',
    '/sitemap.xml', '/.well-known/agent-card.json', '/commerce.json',
    '/trust.json', '/x402/atlas_ai_data_qa_v1', '/v1/verify/email',
    '/v1/verify/emails', '/v1/verify/domain', '/v1/enrich/company',
    '/orders/X402-abc',
  ]) {
    assert.equal(needsAutonomySchema('GET', path), false, `GET ${path}`);
    assert.equal(needsAutonomySchema('HEAD', path), false, `HEAD ${path}`);
  }
  for (const path of ['/preview', '/v1/preview', '/mcp/public']) {
    assert.equal(needsAutonomySchema('POST', path), false, `POST ${path}`);
  }
  // Fetch handler actually gates init on the classifier.
  assert.match(indexTs, /if \(needsAutonomySchema\(request\.method, pathname\)\)/);
});

test('write/stateful routes keep autonomy schema bootstrap', () => {
  for (const [method, path] of [
    ['POST', '/mcp'], ['POST', '/a2a'], ['POST', '/x402/atlas_ai_data_qa_v1'],
    ['POST', '/v1/verify/email'], ['POST', '/v1/enrich/company'],
    ['POST', '/webhook/order'], ['POST', '/bridge/chatgpt'],
    ['GET', '/r/refcode'], ['POST', '/checkout'], ['GET', '/unknown'],
  ]) {
    assert.equal(needsAutonomySchema(method, path), true, `${method} ${path}`);
  }
});

test('demand status read issues zero DDL writes', async () => {
  const calls = [];
  const db = {
    prepare(sql) {
      calls.push(sql);
      const stmt = {
        bind() { return stmt; },
        async run() { throw new Error('read path must not write'); },
        async first() { return { started_at: '2026-12-16T00:56:00.000Z' }; },
        async all() { return { results: [] }; },
      };
      return stmt;
    },
  };
  const status = await getDemandStatus(db, { now: new Date('2026-12-22T00:00:00Z'), env: {}, offerActive: true });
  assert.equal(status.window.started, true);
  assert.equal(status.qualified_count, 0);
  assert.ok(calls.every((sql) => /^\s*SELECT/i.test(sql)), calls.join('\n'));
});

test('trust/commerce snapshots read without DDL and missing tables stay zero', async () => {
  const calls = [];
  const db = {
    prepare(sql) {
      calls.push(sql);
      const stmt = {
        bind() { return stmt; },
        async run() { throw new Error('read path must not write'); },
        async first() { throw new Error('no such table'); },
        async all() { throw new Error('no such table'); },
      };
      return stmt;
    },
  };
  const trust = await trustSnapshot(db);
  assert.equal(trust.metrics.verified_production_orders, 0);
  assert.equal(trust.metrics.delivered_orders, 0);
  const commerce = await commerceSnapshot(db);
  assert.deepEqual(commerce.sessions, []);
  assert.ok(calls.every((sql) => /^\s*SELECT/i.test(sql)), calls.join('\n'));
});

test('autonomy schema init uses one D1 batch when available', async () => {
  const batches = [];
  const runs = [];
  const db = {
    prepare(sql) {
      const stmt = {
        sql,
        bind() { return stmt; },
        async run() { runs.push(sql); return { meta: { changes: 1 } }; },
      };
      return stmt;
    },
    async batch(statements) { batches.push(statements); return statements.map(() => ({ success: true })); },
  };
  await ensureAutonomySchema(db);
  assert.equal(batches.length, 1, 'exactly one batch round-trip');
  assert.ok(batches[0].length >= 20, `batch carries schema+seeds, got ${batches[0].length}`);
  // Only the three caught ALTERs run outside the batch.
  assert.equal(runs.length, 3);
  assert.ok(runs.every((sql) => sql.startsWith('ALTER TABLE demand_signals')));
});
