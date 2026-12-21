// CEO cycle 42 (2026-12-21): Handora marketplace host-ownership proof.
// Handora listing ol_9315b7b24e2c9cf6 verifies by fetching
// /.well-known/a2a-marketplace-claim.txt and matching its exact body
// to the claim token issued at submission (public proof, not a secret).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const indexTs = readFileSync(new URL('../src/index.ts', import.meta.url), 'utf8');

test('a2a-marketplace claim route serves the exact Handora claim token', () => {
  assert.ok(indexTs.includes('pathname === "/.well-known/a2a-marketplace-claim.txt"'));
  assert.ok(indexTs.includes('new Response("claim_65b1d0ae8b8d0b1b7baad0f6f5a09ff0"'));
});
