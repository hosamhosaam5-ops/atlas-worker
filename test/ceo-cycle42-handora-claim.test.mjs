// CEO cycle 42/43 (2026-12-21): Handora marketplace host-ownership proof.
// Cycle 43: live Handora sellers serve handora_claim_<hex>; serve that
// form plus the bare claim_<hex> form so either issued token matches.
// Handora listing ol_7a0dca911ca4d8c0 (ATLAS Verify) verifies by fetching
// /.well-known/a2a-marketplace-claim.txt and matching its exact body
// to the claim token issued at submission (public proof, not a secret).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const indexTs = readFileSync(new URL('../src/index.ts', import.meta.url), 'utf8');

test('a2a-marketplace claim route serves the exact Handora claim token first', () => {
  assert.ok(indexTs.includes('pathname === "/.well-known/a2a-marketplace-claim.txt"'));
  // Cycle 44: token array, live Verify token stays the first entry exactly,
  // body is newline-joined and ends with a newline (multi-token ready).
  const route = indexTs.slice(indexTs.indexOf('/.well-known/a2a-marketplace-claim.txt'));
  const firstToken = route.indexOf('"handora_claim_9cd3f65216acc3954a6da5137adf8896"');
  assert.ok(firstToken > -1);
  assert.ok(route.indexOf('handora_claim_', firstToken + 50) === -1, 'no extra tokens yet');
  assert.ok(route.includes('].join("\\n") + "\\n"'));
});
