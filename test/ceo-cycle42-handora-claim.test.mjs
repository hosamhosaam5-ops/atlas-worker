// CEO cycle 42/43 (2026-12-21): Handora marketplace host-ownership proof.
// Cycle 43: live Handora sellers serve handora_claim_<hex>; serve that
// form plus the bare claim_<hex> form so either issued token matches.
// Handora listing ol_9315b7b24e2c9cf6 verifies by fetching
// /.well-known/a2a-marketplace-claim.txt and matching its exact body
// to the claim token issued at submission (public proof, not a secret).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const indexTs = readFileSync(new URL('../src/index.ts', import.meta.url), 'utf8');

test('a2a-marketplace claim route serves the exact Handora claim token', () => {
  assert.ok(indexTs.includes('pathname === "/.well-known/a2a-marketplace-claim.txt"'));
  assert.ok(indexTs.includes('new Response("handora_claim_65b1d0ae8b8d0b1b7baad0f6f5a09ff0\\nclaim_65b1d0ae8b8d0b1b7baad0f6f5a09ff0\\n"'));
});
