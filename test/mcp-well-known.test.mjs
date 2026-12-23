// /.well-known/mcp.json is the conventional discovery probe used by
// MCP directories (for example mcpub.dev). It must stay public, cheap,
// and identical to the Official MCP Registry manifest at production.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MCP_DISCOVERY_PATH, mcpDiscoveryDocument } from '../src/mcp/discovery.js';
import { needsAutonomySchema } from '../src/core/read-only-routes.js';

const PRODUCTION_ORIGIN = 'https://atlas-worker.hosamhosaam5.workers.dev';

test('well-known MCP document mirrors server.json at production origin', () => {
  const server = JSON.parse(readFileSync(new URL('../server.json', import.meta.url), 'utf8'));
  assert.equal(MCP_DISCOVERY_PATH, '/.well-known/mcp.json');
  assert.deepEqual(mcpDiscoveryDocument(PRODUCTION_ORIGIN), server);
});

test('well-known MCP document derives endpoint from serving origin', () => {
  const doc = mcpDiscoveryDocument('https://preview.example/');
  assert.equal(doc.websiteUrl, 'https://preview.example');
  assert.deepEqual(doc.remotes, [{
    type: 'streamable-http',
    url: 'https://preview.example/mcp/public',
  }]);
  assert.equal(doc.name, 'io.github.hosamhosaam5-ops/atlas');
  assert.equal(doc.version, '1.0.1');
});

test('index serves well-known MCP discovery publicly without schema DDL', () => {
  const index = readFileSync(new URL('../src/index.ts', import.meta.url), 'utf8');
  assert.match(index, /pathname === MCP_DISCOVERY_PATH/);
  assert.match(index, /request\.method === "GET" \|\| request\.method === "HEAD"/);
  assert.match(index, /mcpDiscoveryDocument\(origin\)/);
  assert.match(index, /"access-control-allow-origin": "\*"/);
  assert.equal(needsAutonomySchema('GET', MCP_DISCOVERY_PATH), false);
  assert.equal(needsAutonomySchema('HEAD', MCP_DISCOVERY_PATH), false);
  assert.equal(needsAutonomySchema('POST', MCP_DISCOVERY_PATH), true);
});
