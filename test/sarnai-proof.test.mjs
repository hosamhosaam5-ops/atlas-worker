// SarnAI Agent Discovery Board domain-ownership proof (2026-12-26).
// Public proof token supplied by the founder from the official ownership
// page for the ATLAS company enrichment listing; not a secret. The
// board fetches /.well-known/agent-discovery-board.txt and matches the
// exact body. Previous tokens claimed the verify-email and batch listings.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const indexTs = readFileSync(new URL('../src/index.ts', import.meta.url), 'utf8');
const readOnly = readFileSync(new URL('../src/core/read-only-routes.js', import.meta.url), 'utf8');

test('agent-discovery-board proof route serves the exact founder-supplied token', () => {
  assert.ok(indexTs.includes('pathname === "/.well-known/agent-discovery-board.txt"'));
  assert.ok(indexTs.includes('"adb-b209f9f2ffc22f6c736d15d328f8344ce65a90c5"'));
  assert.ok(readOnly.includes("'/.well-known/agent-discovery-board.txt'"));
});
