// The only currently approved paid offer has a fixed product ID and price
// (the standard tier of the one official offer, src/core/offer.js).
// Do not advertise arbitrary caller-supplied values as if they were an active offer.
import { OFFER_PRODUCT_ID, STANDARD_TIER } from './offer.js';

const APPROVED_PRODUCT_ID = OFFER_PRODUCT_ID;
const APPROVED_PRICE_USDC = STANDARD_TIER.price_usdc;

export function normalizeActiveCommerceManifestRequest(args = {}) {
  const product_id = args.product_id === undefined
    ? APPROVED_PRODUCT_ID
    : String(args.product_id).trim();
  const price_usdc = args.price_usdc === undefined
    ? APPROVED_PRICE_USDC
    : Number(args.price_usdc);

  if (product_id !== APPROVED_PRODUCT_ID || !Number.isFinite(price_usdc) || price_usdc !== APPROVED_PRICE_USDC) {
    throw new Error("COMMERCE_MANIFEST_OFFER_MISMATCH");
  }

  return { product_id, price_usdc };
}
