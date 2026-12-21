// CEO cycle 39 (2026-12-21): /offer metadata accuracy fixes from the
// Codex review of PR #297. Verify JSON-LD availability must follow
// Verify's own gate (not the QA gate), prices carry a structured
// priceCurrency, the free preview is audit + first 10 cleaned rows
// (not the complete cleaned file), and batch is priced per call for
// up to 100 emails (not per 100).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderLandingPage } from '../src/human/pages.js';
import { VERIFY_OPERATIONS } from '../src/verify/catalog.js';

function jsonLd(html) {
  const match = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  assert.ok(match, 'JSON-LD script present');
  return JSON.parse(match[1]);
}

test('Verify availability follows Verify gate, QA tiers follow QA gate', () => {
  const data = jsonLd(renderLandingPage({ active: true, verifyActive: false, origin: 'https://atlas.example' }));
  const verify = data.offers.filter((o) => o.name.startsWith('ATLAS Verify'));
  assert.ok(verify.length > 0);
  assert.ok(verify.every((o) => o.availability === 'https://schema.org/OutOfStock'));
  const qaPaid = data.offers.filter((o) => !o.name.startsWith('ATLAS Verify') && o.price > 0);
  assert.ok(qaPaid.every((o) => o.availability === 'https://schema.org/InStock'));

  const inverse = jsonLd(renderLandingPage({ active: false, verifyActive: true, origin: 'https://atlas.example' }));
  assert.ok(inverse.offers.filter((o) => o.name.startsWith('ATLAS Verify'))
    .every((o) => o.availability === 'https://schema.org/InStock'));
  assert.ok(inverse.offers.filter((o) => !o.name.startsWith('ATLAS Verify') && o.price > 0)
    .every((o) => o.availability === 'https://schema.org/OutOfStock'));
});

test('every JSON-LD price carries structured priceCurrency USDC', () => {
  const data = jsonLd(renderLandingPage({ active: true, verifyActive: true, origin: 'https://atlas.example' }));
  assert.ok(data.offers.length > 0);
  for (const offer of data.offers) {
    assert.equal(offer.priceCurrency, 'USDC', offer.name);
    assert.equal(offer.priceSpecification.priceCurrency, 'USDC', offer.name);
    assert.equal(offer.priceSpecification.price, offer.price, offer.name);
  }
});

test('description states preview limit and per-call batch pricing honestly', () => {
  const html = renderLandingPage({ active: true, verifyActive: true, origin: 'https://atlas.example' });
  const batchPrice = VERIFY_OPERATIONS.find((op) => op.id === 'verify_emails_batch').price_usdc;
  assert.ok(html.includes('first 10 cleaned rows'), 'preview cleaned-output limit stated');
  assert.ok(html.includes(`${batchPrice} USDC per call for up to 100 emails`), 'batch priced per call');
  assert.ok(!html.includes(`${batchPrice} USDC per 100`), 'no per-100 wording');
});
