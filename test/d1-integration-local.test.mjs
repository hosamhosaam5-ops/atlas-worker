// Local regression test for the isolated-D1 commercial integration suite.
//
// The 'ATLAS isolated D1 commercial integration' workflow runs
// test/d1-integration-worker.mjs against a real remote D1 database, which
// needs Cloudflare secrets and network access, so it cannot run in the
// ordinary CI test gate. This test runs the exact same worker suite
// (POST /run, MOCK payment + MOCK email) against a node:sqlite-backed D1
// shim, applying the same schema files in the same order as the workflow
// (schema.sql, schema-m2.sql, schema-m3.sql, schema-m5.sql). That proves
// the order pipeline itself in CI without Cloudflare secrets; a failure in
// the remote workflow before the pipeline starts is then attributable to
// its infrastructure steps (checkout, npm ci, secret/schema-apply, deploy),
// not to the pipeline code.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import worker from './d1-integration-worker.mjs';

// --- Minimal D1 binding shim over node:sqlite ---
// Same prepare/bind/run/first/all surface as test/m3.cron.test.mjs, plus the
// unbound run/first/all, exec and batch primitives that
// src/orders/schema.js uses when they are present (as they are on real D1).
function makeD1() {
  const sqlite = new DatabaseSync(':memory:');
  const statement = (sql, params = []) => ({
    bind(...args) { return statement(sql, args); },
    async run() {
      const r = sqlite.prepare(sql).run(...params);
      return { success: true, meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } };
    },
    async first() { return sqlite.prepare(sql).get(...params) ?? null; },
    async all() { return { success: true, results: sqlite.prepare(sql).all(...params) }; },
  });
  return {
    prepare(sql) { return statement(sql); },
    async exec(sql) { sqlite.exec(sql); return { count: 0, duration: 0 }; },
    async batch(statements) {
      const results = [];
      for (const stmt of statements) results.push(await stmt.run());
      return results;
    },
  };
}

function makeEnv() {
  const env = {
    DB: makeD1(),
    TEST_TOKEN: 'local-test-token',
    PAYMENT_PROVIDER: 'MOCK',
    PAYMENT_MOCK_SCENARIO: 'valid',
    EMAIL_PROVIDER: 'MOCK',
    EMAIL_MOCK_SCENARIO: 'success',
    TELEGRAM_PROVIDER: 'MOCK',
    FILE_STORAGE: 'D1',
  };
  // Same schema files, same order as atlas-isolated-d1-integration.yml.
  for (const file of ['schema.sql', 'schema-m2.sql', 'schema-m3.sql', 'schema-m5.sql']) {
    env.DB.exec(readFileSync(new URL('../' + file, import.meta.url), 'utf8'));
  }
  return env;
}

test('isolated D1 integration suite passes locally against node:sqlite D1 shim', async () => {
  const env = makeEnv();

  const health = await worker.fetch(new Request('http://local/health'), env);
  assert.equal(health.status, 200);
  assert.equal((await health.json()).ok, true);

  const response = await worker.fetch(new Request('http://local/run', {
    method: 'POST',
    headers: { authorization: `Bearer ${env.TEST_TOKEN}`, 'content-type': 'application/json' },
    body: JSON.stringify({ run_id: 20261215 }),
  }), env);
  const result = await response.json();

  assert.equal(response.status, 200, JSON.stringify(result));
  assert.equal(result.ok, true, JSON.stringify(result.assertions));
  assert.ok(Array.isArray(result.assertions) && result.assertions.length >= 7,
    `expected >= 7 assertions, got ${result.assertions?.length}`);
  assert.ok(result.assertions.every(a => a.passed),
    JSON.stringify(result.assertions.filter(a => !a.passed)));
});
