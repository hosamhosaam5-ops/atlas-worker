// The ONE official ATLAS offer (Wave 3, founder decision 2026-12-14:
// merge the two cleaning products into one official offer).
//
// This module is the single source of truth for the offer's product id,
// name, pricing tiers, and cleaning engine. Catalog, agent-card, llms.txt,
// commerce manifest, x402 requirements, and the human pages read from here
// instead of repeating literals. Changing a price or a row cap is a founder
// decision made in this file, not scattered across surfaces.
//
// Launch gate: defining the offer here does NOT launch it. The offer stays
// PAUSED until the founder activates the product row AND the paid-offer
// readiness gates pass (see src/core/paidOfferReadiness.js and STATUS.md).
// Every public surface must stay truthful while paused: do not pay.
//
// Pricing / anti-arbitrage rationale (same engine, same output quality at
// every tier — only the row cap and the purchase limit differ):
//   * preview  — free, output truncated to the first 10 cleaned rows. A
//     truncated preview cannot be stitched into a full cleaned file, so
//     free cannot substitute for paid.
//   * trial    — 0.01 USDC, up to 200 rows, ONE order per customer
//     (per_customer_limit: 1). The one-per-customer limit is what makes
//     this tier anti-arbitrage: without it, 25 trial orders would clean
//     5,000 rows for 0.25 USDC instead of the 15 USDC standard price.
//     Trial must therefore never be sold repeatably to the same email or
//     wallet; assertTrialEligible() below is the check the checkout path
//     must run before accepting a trial payment (launch gate, see
//     STATUS.md). Until that enforcement is wired into a live checkout,
//     the trial tier is defined but not sold on the main Worker.
//   * standard — 15 USDC, up to 5,000 rows, repeatable. Price scales with
//     the row cap, so there is no cheaper combination of repeatable tiers
//     that reaches 5,000 rows for less.
// Payment proof remains MOCK only until the founder decides otherwise;
// no tier here claims live payment acceptance.

export const OFFER_PRODUCT_ID = 'atlas_ai_data_qa_v1';
export const OFFER_NAME = 'ATLAS Data Cleaning & QA';
export const OFFER_DESCRIPTION =
  'CSV/XLSX data cleaning and QA: trim fields, empty-to-null, exact-duplicate removal, and a QA report, delivered by email or A2A.';

// One engine for every tier. src/data-cleaning/engine.js is the official
// deterministic engine (supports the full 5,000-row standard tier).
// src/clean-v1/engine.js is DEPRECATED for the official offer: it is capped
// at 200 rows / 100KB and remains only because the separately deployed
// Clean v1 worker (wrangler.clean-v1.toml) and its tests still pin it.
// Do not route new offer work through the clean-v1 engine.
export const OFFER_ENGINE = Object.freeze({
  id: 'data-cleaning',
  module: 'src/data-cleaning/engine.js',
  operations: Object.freeze(['trim_fields', 'empty_to_null', 'dedupe_exact']),
  deprecated_engines: Object.freeze([
    Object.freeze({
      id: 'clean-v1',
      module: 'src/clean-v1/engine.js',
      reason: 'Capped at 200 rows / 100KB; kept only for the separately deployed Clean v1 worker and its pinned tests.',
    }),
  ]),
});

export const OFFER_TIERS = Object.freeze([
  Object.freeze({
    id: 'preview',
    name: 'Free preview',
    price_usdc: 0,
    max_rows: 10,
    paid: false,
    output: 'TRUNCATED_PREVIEW',
    per_customer_limit: null,
    note: 'First 10 cleaned rows only; not a deliverable file.',
  }),
  Object.freeze({
    id: 'trial',
    name: 'Trial',
    price_usdc: 0.01,
    max_rows: 200,
    paid: true,
    output: 'FULL_FILE',
    per_customer_limit: 1,
    note: 'One trial order per customer (email/wallet). Repeat trial purchases are refused; use standard.',
  }),
  Object.freeze({
    id: 'standard',
    name: 'Standard',
    price_usdc: 15,
    max_rows: 5000,
    paid: true,
    output: 'FULL_FILE',
    per_customer_limit: null,
    note: 'Repeatable. The canonical x402 paid resource sells this tier.',
  }),
]);

export const PREVIEW_TIER = OFFER_TIERS[0];
export const TRIAL_TIER = OFFER_TIERS[1];
export const STANDARD_TIER = OFFER_TIERS[2];

export const OFFICIAL_OFFER = Object.freeze({
  product_id: OFFER_PRODUCT_ID,
  name: OFFER_NAME,
  description: OFFER_DESCRIPTION,
  // Default posture. Live status is decided by the product row + readiness
  // gates at request time, never by this constant alone.
  default_status: 'PAUSED',
  engine: OFFER_ENGINE,
  tiers: OFFER_TIERS,
  currency: 'USDC',
  network: 'eip155:8453',
  payment_proof: 'MOCK_ONLY',
});

export function tierById(id) {
  return OFFER_TIERS.find((t) => t.id === String(id || '')) || null;
}

// Cheapest tier that covers `rows` for a customer who may still use the
// trial. Repeat customers (trial already used) skip straight to standard.
export function tierForRows(rows, { trialAvailable = true } = {}) {
  const n = Number(rows);
  if (!Number.isFinite(n) || n < 0) return null;
  if (n <= PREVIEW_TIER.max_rows) return PREVIEW_TIER;
  if (trialAvailable && n <= TRIAL_TIER.max_rows) return TRIAL_TIER;
  if (n <= STANDARD_TIER.max_rows) return STANDARD_TIER;
  return null;
}

// Public, surface-ready summary. `active` must come from the launch gates
// (product row ACTIVE + readiness), never assumed. While inactive the
// summary says PAUSED and do-not-pay in plain terms.
export function publicOfferSummary({ active = false, origin = '' } = {}) {
  return {
    product_id: OFFER_PRODUCT_ID,
    name: OFFER_NAME,
    description: OFFER_DESCRIPTION,
    offer_status: active ? 'ACTIVE' : 'PAUSED',
    payment_proof: 'MOCK_ONLY',
    currency: 'USDC',
    network: 'eip155:8453',
    engine: OFFER_ENGINE.id,
    tiers: OFFER_TIERS.map((t) => ({
      id: t.id,
      name: t.name,
      price_usdc: t.price_usdc,
      max_rows: t.max_rows,
      paid: t.paid,
      per_customer_limit: t.per_customer_limit,
      note: t.note,
    })),
    ...(origin
      ? {
          human_page: origin + '/offer',
          support_page: origin + '/support',
          checkout_endpoint: origin + '/checkout',
          preview_endpoint: origin + '/preview',
          x402_resource: origin + '/x402/' + OFFER_PRODUCT_ID,
        }
      : {}),
    ...(active
      ? {}
      : { message: 'This offer is paused. Do not submit payment; no paid order will be accepted.' }),
  };
}

// Anti-arbitrage gate for the trial tier: one trial order per customer.
// A prior order counts when it was recorded for this product at the trial
// price (price_source 'TRIAL' or expected_amount = trial price) in a
// non-rejected state. The live checkout must call this before accepting a
// trial payment; it is not wired into a live path while the offer is
// paused and payment proof is mock-only.
export async function trialAlreadyUsed(db, clientEmail) {
  const email = String(clientEmail || '').trim().toLowerCase();
  if (!email) return false;
  try {
    const row = await db.prepare(
        `SELECT order_id FROM order_ledger
         WHERE product_id = ? AND lower(client_email) = ?
           AND (price_source = 'TRIAL' OR expected_amount = ?)
           AND status NOT IN ('REJECTED', 'NO_QUOTE', 'MULTIPLE_QUOTES', 'PAYMENT_FAILED')
         LIMIT 1`,
      )
      .bind(OFFER_PRODUCT_ID, email, TRIAL_TIER.price_usdc)
      .first();
    return !!row;
  } catch {
    // Fail closed for trial eligibility: if prior usage cannot be checked,
    // do not sell the arbitrage-priced tier.
    return true;
  }
}
