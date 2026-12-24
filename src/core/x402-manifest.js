// Public x402 manifest served at /.well-known/x402.json (CEO cycle 64,
// 2026-12-24).
//
// Agent Bazaar (bazaar.saylorinnovations.com/publish) and similar x402
// directories list a provider free, with no account, from a public
// manifest at this conventional path: a JSON document with an
// `x402Version` field and at least one resource entry carrying a `url`
// and a populated `accepts[]` (scheme, network and payTo at minimum).
// The legacy /.well-known/x402 document (version 1, resources as plain
// URL strings, no accepts[]) does not validate there and stays
// unchanged for backward compatibility.
//
// Every amount, description and accept below mirrors the live unpaid
// 402 challenges exactly: QA tiers come from PAID_TIERS (src/core/
// offer.js) with the same resource text as x402Requirements
// (src/autonomy/p1.js), and Verify operations reuse verifyRequirements
// (src/verify/catalog.js) verbatim, plus the honest no-SMTP-probe note.
// The payTo wallet is the serving deployment's ATLAS_WALLET_ADDRESS,
// passed in by the caller; nothing here hardcodes a recipient, and no
// contact email is published. A product is advertised only while its
// ACTIVE gate is on, and nothing is advertised without a payTo.

import { BASE_NETWORK, BASE_USDC_CONTRACT, usdcToBaseUnits } from './money.js';
import { OFFER_PRODUCT_ID, PAID_TIERS } from './offer.js';
import { VERIFY_OPERATIONS, verifyRequirements } from '../verify/catalog.js';

export const X402_MANIFEST_PATH = '/.well-known/x402.json';

function qaResource(origin, wallet) {
  return {
    url: origin + '/x402/' + encodeURIComponent(OFFER_PRODUCT_ID),
    description: 'CSV/XLSX data-quality audit and cleaning before CRM import: dedupe and clean lead lists, audit report + cleaned file + change log, delivered in the API/A2A response. Tiers: trial 0.01 USDC/200 rows once per customer, agent 1 USDC/1,000 rows, standard 15 USDC/5,000 rows.',
    mimeType: 'application/json',
    serviceName: 'ATLAS',
    tags: ['csv', 'xlsx', 'data-quality', 'crm-import', 'dedupe'],
    accepts: PAID_TIERS.map((tier) => ({
      scheme: 'exact',
      network: BASE_NETWORK,
      amount: String(usdcToBaseUnits(tier.price_usdc)),
      asset: BASE_USDC_CONTRACT,
      payTo: wallet,
      maxTimeoutSeconds: 300,
      extra: {
        name: 'USD Coin',
        version: '2',
        tier_id: tier.id,
        max_rows: tier.max_rows,
        per_customer_limit: tier.per_customer_limit,
      },
    })),
  };
}

function verifyResource(origin, operation, wallet) {
  const challenge = verifyRequirements(origin, operation, wallet);
  return {
    ...challenge.resource,
    // Example addresses from the challenge text are redacted: this
    // manifest publishes no email address, contact or otherwise.
    description: challenge.resource.description.replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[email]')
      + ' No SMTP probe is performed; catch-all is reported unknown and accept means low observed risk, not guaranteed delivery.',
    accepts: challenge.accepts,
  };
}

export function x402ManifestDocument(origin, { wallet = '', qaActive = true, verifyActive = true } = {}) {
  const base = String(origin || '').replace(/\/+$/, '');
  const payTo = String(wallet || '').trim();
  const resources = [];
  if (payTo && qaActive) resources.push(qaResource(base, payTo));
  if (payTo && verifyActive) {
    for (const operation of VERIFY_OPERATIONS) {
      resources.push(verifyResource(base, operation, payTo));
    }
  }
  return { x402Version: 2, resources };
}
