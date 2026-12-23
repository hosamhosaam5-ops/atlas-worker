// Single source of truth for ATLAS money constants (Wave 1 hardening).
//
// These are PUBLIC addresses, not secrets. Changing any of them is a founder
// decision: the production recipient must stay identical to
// ATLAS_WALLET_ADDRESS in wrangler.toml, and the USDC contract is the
// approved Base Mainnet contract. Wave 1 only deduplicated literals that
// were previously repeated across payment paths; no effective value changed.

// Production x402 recipient wallet (matches wrangler.toml ATLAS_WALLET_ADDRESS
// and the Clean v1 payTo). The legacy wallet that used to appear in docs and
// in the orders/payment.js test fallback is intentionally NOT used for
// receiving payments anymore.
export const ATLAS_PAY_TO_WALLET = '0x8c2Afa56FC7474C9902f7bBf43eABe642C06E8fb';

// Founder signing wallet expected by the SIWE / BountyBook identity bridges.
// This is an identity check for external platforms, NOT a payment recipient;
// it is kept as a separate named constant so it is never confused with the
// pay-to wallet above.
export const FOUNDER_SIGNING_WALLET = '0xAC2Af2Dd2343F4EAab2de64C89129b7B9283666F';

// Approved USDC contract on Base Mainnet (6 decimals).
export const BASE_USDC_CONTRACT = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
export const USDC_DECIMALS = 6;
export const BASE_NETWORK = 'eip155:8453'; // Base Mainnet (CAIP-2)

// Convert a USDC amount (number or decimal string) to exact integer base
// units as BigInt. Floats must never decide whether a payment is enough:
// 0.1 + 0.2 style error has no place in a payment gate. Amounts with more
// than 6 decimal places are rejected instead of silently rounded.
export function usdcToBaseUnits(value) {
  const text = String(value).trim();
  const match = /^(\d+)(?:\.(\d+))?$/.exec(text);
  if (!match) throw new Error('INVALID_USDC_AMOUNT: ' + text);
  const fraction = match[2] || '';
  if (fraction.length > USDC_DECIMALS) throw new Error('INVALID_USDC_AMOUNT_PRECISION: ' + text);
  return BigInt(match[1]) * 10n ** BigInt(USDC_DECIMALS) + BigInt(fraction.padEnd(USDC_DECIMALS, '0') || '0');
}

// Format integer base units back to an exact decimal USDC string.
export function baseUnitsToUsdc(baseUnits) {
  const units = BigInt(baseUnits);
  const scale = 10n ** BigInt(USDC_DECIMALS);
  const whole = units / scale;
  const fraction = (units % scale).toString().padStart(USDC_DECIMALS, '0').replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : `${whole}`;
}
