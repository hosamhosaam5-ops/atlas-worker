// The ONE official ATLAS offer.
//
// Positioning (CEO launch decision 2026-12-16, founder mandate: real
// x402/USDC revenue authorized, $0 spend, no false claims): deterministic
// pre-import QA for humans and agents — an audit/QA report, the cleaned
// file, and a change log, delivered immediately in the API/A2A response
// (email is MOCK and is never promised as the delivery channel).
//
// This module is the single source of truth for the offer's product id,
// name, pricing tiers, and cleaning engine. Catalog, agent-card, llms.txt,
// commerce manifest, x402 requirements, OpenAPI, and the human pages read
// from here instead of repeating literals. Changing a price or a row cap
// is a founder/CEO decision made in this file, not scattered across
// surfaces.
//
// Launch gate: defining the offer here does NOT launch it. Live status is
// decided at request time by the product row (ACTIVE, canonical standard
// price) AND the paid-offer readiness gates
// (src/core/paidOfferReadiness.js). While inactive every surface must say
// PAUSED / do-not-pay; while active no surface may claim MOCK_ONLY.
//
// Tiers (same deterministic engine, same output quality — only the row
// cap, price, and purchase limit differ):
//   * preview  — free. QA/audit report over up to 100 rows, cleaned output
//     truncated to the first 10 rows, nothing stored. A truncated preview
//     cannot be stitched into a full cleaned file.
//   * trial    — 0.01 USDC, up to 200 rows, ONE order per customer
//     (email AND payer wallet, claimed atomically before settlement —
//     claimTrial() below). Repeat trial purchases are refused before any
//     payment is taken; use agent/standard instead.
//   * agent    — 1 USDC, up to 1,000 rows, repeatable. The agent-native
//     tier: priced for programmatic pre-import checks.
//   * standard — 15 USDC, up to 5,000 rows, repeatable. The canonical
//     product-row price; the row cap is the largest single file accepted.

export const OFFER_PRODUCT_ID = 'atlas_ai_data_qa_v1';
export const OFFER_NAME = 'ATLAS Pre-Import Data QA';
export const OFFER_DESCRIPTION =
  'Deterministic pre-import QA for CSV/XLSX: audit report, cleaned file (trim fields, empty-to-null, exact-duplicate removal), and change log, delivered immediately via API/A2A response. For humans and AI agents; pay per file in USDC on Base via x402.';
export const OFFER_POSITIONING = 'deterministic_pre_import_qa';
export const OFFER_DELIVERY =
  'Immediate API/A2A response (cleaned CSV + QA audit report + change log) plus order-status lookup. Email delivery is not promised.';

export const OFFER_ENGINE = Object.freeze({
  id: 'data-cleaning',
  module: 'src/data-cleaning/engine.js',
  operations: Object.freeze(['trim_fields', 'empty_to_null', 'dedupe_exact']),
  deprecated_engines: Object.freeze([
    Object.freeze({
      id: 'clean-v1',
      module: 'src/clean-v1/engine.js',
      reason: 'Capped at 200 rows / 100KB; retired by CLEAN_V1_RETIRED="true" in wrangler.clean-v1.toml, kept only for its pinned tests.',
    }),
  ]),
});

export const OFFER_TIERS = Object.freeze([
  Object.freeze({
    id: 'preview',
    name: 'Free preview',
    price_usdc: 0,
    // max_rows = QA-report input cap; cleaned output is truncated harder.
    max_rows: 100,
    max_output_rows: 10,
    paid: false,
    output: 'TRUNCATED_PREVIEW',
    per_customer_limit: null,
    price_source: 'FREE_PREVIEW',
    note: 'QA audit report up to 100 rows; cleaned output truncated to 10 rows; nothing stored.',
  }),
  Object.freeze({
    id: 'trial',
    name: 'Trial',
    price_usdc: 0.01,
    max_rows: 200,
    max_output_rows: 200,
    paid: true,
    output: 'FULL_FILE',
    per_customer_limit: 1,
    price_source: 'X402_TRIAL',
    note: 'One trial order per customer (email and payer wallet). Repeat trial purchases are refused before payment; use agent or standard.',
  }),
  Object.freeze({
    id: 'agent',
    name: 'Agent',
    price_usdc: 1,
    max_rows: 1000,
    max_output_rows: 1000,
    paid: true,
    output: 'FULL_FILE',
    per_customer_limit: null,
    price_source: 'X402_AGENT',
    note: 'Repeatable agent tier for programmatic pre-import QA up to 1,000 rows.',
  }),
  Object.freeze({
    id: 'standard',
    name: 'Standard',
    price_usdc: 15,
    max_rows: 5000,
    max_output_rows: 5000,
    paid: true,
    output: 'FULL_FILE',
    per_customer_limit: null,
    price_source: 'X402_STANDARD',
    note: 'Repeatable. Largest single file accepted (5,000 rows); canonical product-row price.',
  }),
]);

export const PREVIEW_TIER = OFFER_TIERS[0];
export const TRIAL_TIER = OFFER_TIERS[1];
export const AGENT_TIER = OFFER_TIERS[2];
export const STANDARD_TIER = OFFER_TIERS[3];
export const PAID_TIERS = Object.freeze(OFFER_TIERS.filter((t) => t.paid));

export const OFFICIAL_OFFER = Object.freeze({
  product_id: OFFER_PRODUCT_ID,
  name: OFFER_NAME,
  description: OFFER_DESCRIPTION,
  positioning: OFFER_POSITIONING,
  delivery: OFFER_DELIVERY,
  // Default posture. Live status is decided by the product row + readiness
  // gates at request time, never by this constant alone.
  default_status: 'PAUSED',
  engine: OFFER_ENGINE,
  tiers: OFFER_TIERS,
  currency: 'USDC',
  network: 'eip155:8453',
});

export function tierById(id) {
  return OFFER_TIERS.find((t) => t.id === String(id || '')) || null;
}

export function paidTierByAmountUsdc(amount) {
  const n = Number(amount);
  if (!Number.isFinite(n)) return null;
  return PAID_TIERS.find((t) => Math.round(t.price_usdc * 1e6) === Math.round(n * 1e6)) || null;
}

export function paidTierByBaseUnits(amountBaseUnits) {
  const text = String(amountBaseUnits ?? '').trim();
  if (!/^\d+$/.test(text)) return null;
  return PAID_TIERS.find((t) => String(Math.round(t.price_usdc * 1e6)) === text) || null;
}

// Cheapest tier that covers `rows` as a deliverable file. Preview only
// covers a file whose cleaned output fits the 10-row truncation; a
// 50-row file can preview its QA report free but needs trial/agent/
// standard for the full cleaned file. Repeat customers (trial already
// used) skip straight to agent.
export function tierForRows(rows, { trialAvailable = true } = {}) {
  const n = Number(rows);
  if (!Number.isFinite(n) || n < 0) return null;
  if (n <= PREVIEW_TIER.max_output_rows) return PREVIEW_TIER;
  if (trialAvailable && n <= TRIAL_TIER.max_rows) return TRIAL_TIER;
  if (n <= AGENT_TIER.max_rows) return AGENT_TIER;
  if (n <= STANDARD_TIER.max_rows) return STANDARD_TIER;
  return null;
}

// Public, surface-ready summary. `active` must come from the launch gates
// (product row ACTIVE + readiness), never assumed. While inactive the
// summary says PAUSED and do-not-pay; while active payment is live x402
// and must not be labeled MOCK_ONLY.
export function publicOfferSummary({ active = false, origin = '' } = {}) {
  return {
    product_id: OFFER_PRODUCT_ID,
    name: OFFER_NAME,
    description: OFFER_DESCRIPTION,
    positioning: OFFER_POSITIONING,
    delivery: OFFER_DELIVERY,
    offer_status: active ? 'ACTIVE' : 'PAUSED',
    payment_mode: active ? 'X402_LIVE' : 'PAUSED',
    payment_proof: active ? 'X402_SETTLEMENT' : 'NONE_WHILE_PAUSED',
    currency: 'USDC',
    network: 'eip155:8453',
    engine: OFFER_ENGINE.id,
    tiers: OFFER_TIERS.map((t) => ({
      id: t.id,
      name: t.name,
      price_usdc: t.price_usdc,
      max_rows: t.max_rows,
      max_output_rows: t.max_output_rows,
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
          order_status_endpoint: origin + '/orders/{order_id}?tx_hash={tx_hash}',
        }
      : {}),
    ...(active
      ? { message: 'Offer is live. Pay the exact tier amount via x402; delivery is the immediate API/A2A response plus order-status lookup. Email delivery is not promised.' }
      : { message: 'This offer is paused. Do not submit payment; no paid order will be accepted.' }),
  };
}

// ---- Trial anti-arbitrage gate (one trial per customer) ------------------
// Identity is BOTH the client email and the payer wallet from the x402
// EIP-3009 authorization. claimTrial() runs BEFORE verify/settle and is
// atomic: one INSERT ... SELECT ... UNION ALL ... ON CONFLICT DO NOTHING
// statement writes the email key and the wallet key together; unless both
// rows land, any partial row is removed and the trial is refused — no
// payment has been taken at that point. Legacy trial orders recorded in
// order_ledger before trial_claims existed also block a repeat.

export function normalizeTrialEmail(email) {
  return String(email || '').trim().toLowerCase();
}
export function normalizeTrialWallet(wallet) {
  const w = String(wallet || '').trim().toLowerCase();
  return /^0x[0-9a-f]{40}$/.test(w) ? w : '';
}

export async function ensureTrialClaimSchema(db) {
  await db.prepare(`CREATE TABLE IF NOT EXISTS trial_claims (
    claim_key TEXT PRIMARY KEY,
    kind TEXT NOT NULL CHECK (kind IN ('email','wallet')),
    identity TEXT NOT NULL,
    claim_ref TEXT NOT NULL,
    order_id TEXT,
    status TEXT NOT NULL DEFAULT 'CLAIMED',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT
  )`).run();
  await db.prepare('CREATE INDEX IF NOT EXISTS idx_trial_claims_ref ON trial_claims(claim_ref)').run();
}

export async function trialAlreadyUsed(db, clientEmail, payerWallet = '') {
  const email = normalizeTrialEmail(clientEmail);
  const wallet = normalizeTrialWallet(payerWallet);
  if (!email && !wallet) return false;
  try {
    await ensureTrialClaimSchema(db);
    const claim = await db.prepare(
      'SELECT claim_key FROM trial_claims WHERE claim_key IN (?, ?) LIMIT 1',
    ).bind('email:' + email, 'wallet:' + wallet).first();
    if (claim) return true;
  } catch {
    return true; // fail closed: uncheckable trial eligibility is not sold
  }
  try {
    const row = await db.prepare(
        `SELECT order_id FROM order_ledger
         WHERE product_id = ?
           AND ((? != '' AND lower(client_email) = ?)
             OR (? != '' AND lower(COALESCE(payer_wallet,'')) = ?))
           AND (price_source IN ('TRIAL','X402_TRIAL') OR expected_amount = ?)
           AND status NOT IN ('REJECTED', 'NO_QUOTE', 'MULTIPLE_QUOTES', 'PAYMENT_FAILED')
         LIMIT 1`,
      )
      .bind(OFFER_PRODUCT_ID, email, email, wallet, wallet, TRIAL_TIER.price_usdc)
      .first();
    return !!row;
  } catch (error) {
    // Pre-migration-0011 ledger has no payer_wallet column: fall back to
    // the email-only legacy check rather than failing every trial closed
    // on schema age alone. Any other error fails closed.
    if (!/no such column|has no column named/i.test(String(error?.message || error))) return true;
    try {
      const row = await db.prepare(
          `SELECT order_id FROM order_ledger
           WHERE product_id = ? AND lower(client_email) = ?
             AND (price_source IN ('TRIAL','X402_TRIAL') OR expected_amount = ?)
             AND status NOT IN ('REJECTED', 'NO_QUOTE', 'MULTIPLE_QUOTES', 'PAYMENT_FAILED')
           LIMIT 1`,
        )
        .bind(OFFER_PRODUCT_ID, email, TRIAL_TIER.price_usdc)
        .first();
      return !!row;
    } catch {
      return true;
    }
  }
}

// Atomically claim the one trial for this email+wallet. `claimRef` is the
// x402 authorization nonce (unique per payment attempt). Returns
// {ok:true} only when both identity keys were newly claimed; otherwise
// {ok:false, error:'TRIAL_ALREADY_USED'|'TRIAL_IDENTITY_REQUIRED'|
// 'TRIAL_CLAIM_UNAVAILABLE'} and no partial claim is left behind.
export async function claimTrial(db, { clientEmail = '', payerWallet = '', claimRef = '' } = {}) {
  const email = normalizeTrialEmail(clientEmail);
  const wallet = normalizeTrialWallet(payerWallet);
  const ref = String(claimRef || '').trim();
  if (!ref || (!email && !wallet)) return { ok: false, error: 'TRIAL_IDENTITY_REQUIRED' };
  try {
    if (await trialAlreadyUsed(db, email, wallet)) {
      return { ok: false, error: 'TRIAL_ALREADY_USED' };
    }
    await ensureTrialClaimSchema(db);
    const keys = [];
    if (email) keys.push(['email:' + email, 'email', email]);
    if (wallet) keys.push(['wallet:' + wallet, 'wallet', wallet]);
    const selects = keys.map(() => 'SELECT ?,?,?,?').join(' UNION ALL ');
    const binds = keys.flatMap(([key, kind, identity]) => [key, kind, identity, ref]);
    const res = await db.prepare(
      `INSERT INTO trial_claims (claim_key, kind, identity, claim_ref)
       ${selects}
       ON CONFLICT(claim_key) DO NOTHING`,
    ).bind(...binds).run();
    const inserted = Number(res?.meta?.changes || 0);
    if (inserted !== keys.length) {
      // Lost a race on one identity: remove the partial claim we just
      // wrote (identified by claim_ref) so the other identity is not
      // burned by a refused attempt, then refuse before any payment.
      await db.prepare('DELETE FROM trial_claims WHERE claim_ref = ? AND order_id IS NULL')
        .bind(ref).run();
      return { ok: false, error: 'TRIAL_ALREADY_USED' };
    }
    return { ok: true, claim_ref: ref };
  } catch {
    return { ok: false, error: 'TRIAL_CLAIM_UNAVAILABLE' };
  }
}

// Release a claim whose payment definitively did not settle (facilitator
// verify rejected). Never call this on an ambiguous settle outcome: the
// payment may have moved, so the trial stays claimed for reconciliation.
export async function releaseTrialClaim(db, claimRef) {
  const ref = String(claimRef || '').trim();
  if (!ref) return { released: 0 };
  try {
    await ensureTrialClaimSchema(db);
    const res = await db.prepare('DELETE FROM trial_claims WHERE claim_ref = ? AND order_id IS NULL')
      .bind(ref).run();
    return { released: Number(res?.meta?.changes || 0) };
  } catch {
    return { released: 0 };
  }
}

export async function attachTrialClaimOrder(db, claimRef, orderId) {
  const ref = String(claimRef || '').trim();
  if (!ref || !orderId) return;
  try {
    await ensureTrialClaimSchema(db);
    await db.prepare("UPDATE trial_claims SET order_id = ?, status = 'SETTLED', updated_at = datetime('now') WHERE claim_ref = ?")
      .bind(String(orderId), ref).run();
  } catch { /* claim already blocks repeats; order linkage is bookkeeping */ }
}
