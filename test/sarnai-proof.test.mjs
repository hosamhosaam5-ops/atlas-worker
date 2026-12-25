// SarnAI Agent Discovery Board domain-ownership proof (2026-12-26).
// Public proof token supplied by the founder from the official ownership
// page for the ATLAS batch email verification listing; not a secret. The
// board fetches /.well-known/agent-discovery-board.txt and matches the
// exact body. Previous token claimed the single verify-email listing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const indexTs = readFileSync(new URL('../src/index.ts', import.meta.url), 'utf8');
const readOnly = readFileSync(new URL('../src/core/read-only-routes.js', import.meta.url), 'utf8');

test('agent-discovery-board proof route serves the exact founder-supplied token', () => {
  assert.ok(indexTs.includes('pathname === "/.well-known/agent-discovery-board.txt"'));
  assert.ok(indexTs.includes('"adb-663bbd3de0aad74df87b74a97c4ca391df939bd9"'));
  assert.ok(readOnly.includes("'/.well-known/agent-discovery-board.txt'"));
});
