// Shared x402 v2 settlement for paid API operations (ATLAS Verify).
//
// This mirrors the production data-QA route in src/index.ts step for
// step — nonce claimed atomically in execution_state before verify,
// facilitator /verify then /settle with an Idempotency-Key, ambiguous
// settle outcomes lock the nonce in SETTLEMENT_REVIEW and are never
// released for retry — generalized so new paid operations reuse the
// same payment infrastructure instead of inventing a second one. The
// QA route keeps its inline copy because it interleaves trial-claim
// release hooks; its ordering is pinned by contract tests.
//
// Callers MUST validate the paid request before calling this: malformed
// input is refused pre-settle and never charged.

export function parsePaymentSignatureHeader(headerValue) {
  if (!headerValue) return { ok: false, error: 'PAYMENT-SIGNATURE header is required' };
  let payload;
  try {
    payload = JSON.parse(atob(String(headerValue)));
  } catch {
    return { ok: false, error: 'INVALID_PAYMENT_SIGNATURE' };
  }
  if (payload?.x402Version !== 2 || !payload?.accepted || !payload?.payload) {
    return { ok: false, error: 'INVALID_PAYMENT_PAYLOAD' };
  }
  return { ok: true, payload };
}

export function paymentRequirementsMatch(accepted, requirements) {
  const expected = requirements?.accepts?.[0];
  if (!accepted || !expected) return false;
  return String(accepted.scheme || '') === String(expected.scheme)
    && String(accepted.network || '') === String(expected.network)
    && String(accepted.asset || '').toLowerCase() === String(expected.asset).toLowerCase()
    && String(accepted.payTo || '').toLowerCase() === String(expected.payTo).toLowerCase()
    && String(accepted.amount || '') === String(expected.amount);
}

// Returns one of:
//   { ok:true, nonce, payerWallet, settleData, txHash }
//   { ok:false, status, body, paymentRequired:boolean }
// body is JSON-ready; paymentRequired means the caller should attach the
// PAYMENT-REQUIRED challenge header.
export async function settleX402Payment({
  db, env, fetchFn = fetch, paymentPayload, paymentRequirements,
  discovery = null, productId, priceSource, operationId = null,
}) {
  const nonce = String(paymentPayload.payload?.authorization?.nonce || '').trim();
  if (!nonce) {
    return { ok: false, status: 402, paymentRequired: true, body: { ok: false, error: 'PAYMENT_NONCE_REQUIRED' } };
  }
  const payerWallet = String(paymentPayload.payload?.authorization?.from || '').trim().toLowerCase();

  // Idempotency is claimed before settlement. A unique D1 key prevents
  // the same EIP-3009 nonce from reaching /settle twice, across every
  // paid ATLAS operation (one nonce namespace for the whole Worker).
  const nonceKey = 'x402_nonce|' + nonce;
  const nonceClaim = await db.prepare(
    "INSERT INTO execution_state (idempotency_key,record_kind,status,payload_json,updated_at) VALUES (?,?,?,?,datetime('now')) ON CONFLICT(idempotency_key) DO NOTHING",
  ).bind(nonceKey, 'x402_nonce', 'SETTLEMENT_RESERVED',
    JSON.stringify({ nonce, product_id: productId, operation_id: operationId, price_source: priceSource })).run();
  if (Number(nonceClaim.meta?.changes || 0) !== 1) {
    return { ok: false, status: 409, paymentRequired: false, body: { ok: false, error: 'PAYMENT_NONCE_ALREADY_USED' } };
  }
  const releaseNonce = async () => {
    await db.prepare("DELETE FROM execution_state WHERE idempotency_key=? AND status='SETTLEMENT_RESERVED'")
      .bind(nonceKey).run();
  };
  const lockForReview = async (payload) => {
    await db.prepare("UPDATE execution_state SET status='SETTLEMENT_REVIEW', payload_json=?, updated_at=datetime('now') WHERE idempotency_key=? AND status='SETTLEMENT_RESERVED'")
      .bind(JSON.stringify({ nonce, product_id: productId, operation_id: operationId, ...payload }), nonceKey).run();
  };

  const facilitator = String(env?.X402_FACILITATOR_URL || 'https://facilitator.payai.network').replace(/\/$/, '');
  // Bazaar catalogs read the declaration from the payment payload. If the
  // buyer's client dropped resource/extensions, re-attach our own declared
  // discovery metadata so a cataloging facilitator can index the endpoint.
  const facilitatorPayload = discovery ? {
    ...paymentPayload,
    resource: paymentPayload.resource || discovery.resource,
    extensions: paymentPayload.extensions || discovery.extensions,
  } : paymentPayload;
  const facilitatorBody = JSON.stringify({ x402Version: 2, paymentPayload: facilitatorPayload, paymentRequirements });

  let verifyResponse;
  try {
    verifyResponse = await fetchFn(facilitator + '/verify', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: facilitatorBody, signal: AbortSignal.timeout(15000),
    });
  } catch (e) {
    await releaseNonce();
    return {
      ok: false, status: 503, paymentRequired: false,
      body: { ok: false, error: 'X402_VERIFY_UNAVAILABLE', detail: String(e?.message || e) },
    };
  }
  let verifyData;
  try { verifyData = await verifyResponse.json(); } catch { verifyData = { isValid: false, invalidReason: 'invalid_facilitator_response' }; }
  if (!verifyResponse.ok || verifyData?.isValid !== true) {
    await releaseNonce();
    return {
      ok: false, status: 402, paymentRequired: true,
      body: { ok: false, error: 'PAYMENT_NOT_VERIFIED', reason: verifyData?.invalidReason || 'facilitator_rejected_payment' },
    };
  }

  let settleResponse;
  try {
    settleResponse = await fetchFn(facilitator + '/settle', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'Idempotency-Key': 'x402-' + nonce },
      body: facilitatorBody, signal: AbortSignal.timeout(30000),
    });
  } catch {
    // The facilitator may have settled before the connection failed.
    // Never release this nonce on an ambiguous outcome.
    await lockForReview({ settlement_state: 'UNKNOWN', reason: 'settle_request_outcome_unknown' });
    return {
      ok: false, status: 503, paymentRequired: false,
      body: { ok: false, error: 'X402_SETTLEMENT_REVIEW_REQUIRED', detail: 'Settlement outcome is unknown; nonce locked to prevent duplicate settlement. Do not pay again.' },
    };
  }
  let settleData;
  try { settleData = await settleResponse.json(); } catch { settleData = { success: false, errorReason: 'invalid_facilitator_response' }; }
  if (!settleResponse.ok || settleData?.success !== true
    || !/^0x[0-9a-fA-F]{64}$/.test(String(settleData?.transaction || ''))) {
    await lockForReview({
      settlement_state: 'UNKNOWN_OR_UNCONFIRMED',
      http_status: settleResponse.status,
      reason: String(settleData?.errorReason || 'invalid_facilitator_settlement_response'),
    });
    return {
      ok: false, status: 503, paymentRequired: false,
      body: { ok: false, error: 'X402_SETTLEMENT_REVIEW_REQUIRED', reason: 'Facilitator did not provide a confirmed settlement transaction; nonce locked to prevent duplicate settlement. Do not pay again.' },
    };
  }

  const txHash = String(settleData.transaction);
  await db.prepare("UPDATE execution_state SET status='SETTLED', payload_json=?, updated_at=datetime('now') WHERE idempotency_key=?")
    .bind(JSON.stringify({
      nonce, tx_hash: txHash, product_id: productId,
      operation_id: operationId, price_source: priceSource,
    }), nonceKey).run();

  return { ok: true, nonce, payerWallet, settleData, txHash };
}
