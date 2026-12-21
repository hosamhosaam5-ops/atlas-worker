// CEO cycle 36 (2026-12-21): /offer discovery/social metadata.
// The landing page must carry a meta description, canonical, Open
// Graph/Twitter tags and JSON-LD whose prices come from the live
// catalogs and whose availability mirrors the real offer state.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderLandingPage, renderSupportPage } from '../src/human/pages.js';
import { VERIFY_OPERATIONS } from '../src/verify/catalog.js';

function jsonLd(html) {
  const match = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  assert.ok(match, 'JSON-LD script present');
  return JSON.parse(match[1]);
}

test('offer page carries description, canonical and social metadata', () => {
  const html = renderLandingPage({ active: true, origin: 'https://atlas.example' });
  const emailPrice = VERIFY_OPERATIONS.find((op) => op.id === 'verify_email').price_usdc;
  const batchPrice = VERIFY_OPERATIONS.find((op) => op.id === 'verify_emails_batch').price_usdc;
  assert.match(html, /<meta name="description" content="[^"]*pre-import QA/);
  assert.ok(html.includes(`${emailPrice} USDC per email`), 'description shows live single-email price');
  assert.ok(html.includes(`${batchPrice} USDC per call for up to 100 emails`), 'description shows live batch price per call');
  assert.ok(html.includes('No SMTP probe'), 'honest limit stays in the description');
  assert.ok(html.includes('<link rel="canonical" href="https://atlas.example/offer">'));
  assert.match(html, /property="og:title"/);
  assert.match(html, /property="og:description"/);
  assert.match(html, /name="twitter:card" content="summary"/);
});

test('JSON-LD offers mirror catalog prices and active availability', () => {
  const data = jsonLd(renderLandingPage({ active: true, origin: 'https://atlas.example' }));
  assert.equal(data['@type'], 'SoftwareApplication');
  assert.equal(data.url, 'https://atlas.example/offer');
  const verify = data.offers.find((o) => o.name === 'ATLAS Verify — verify_email');
  assert.ok(verify, 'verify_email offer present');
  assert.equal(verify.price, VERIFY_OPERATIONS.find((op) => op.id === 'verify_email').price_usdc);
  assert.equal(verify.availability, 'https://schema.org/InStock');
  assert.match(verify.priceSpecification.description, /USDC on Base/);
});

test('paused offer reports OutOfStock for paid tiers, free preview stays available', () => {
  const data = jsonLd(renderLandingPage({ active: false, origin: 'https://atlas.example' }));
  const paid = data.offers.filter((o) => o.price > 0);
  assert.ok(paid.length > 0);
  assert.ok(paid.every((o) => o.availability === 'https://schema.org/OutOfStock'));
  const free = data.offers.find((o) => o.price === 0);
  assert.ok(free, 'free preview offer present');
  assert.equal(free.availability, 'https://schema.org/InStock');
});

test('support page is unchanged apart from the shared footer', () => {
  const html = renderSupportPage({ active: true });
  assert.match(html, /Support &amp; refund policy/);
  assert.ok(!html.includes('application/ld+json'), 'no offer JSON-LD on support page');
});
