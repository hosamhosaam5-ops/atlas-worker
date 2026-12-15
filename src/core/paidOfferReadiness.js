// Paid-offer readiness gates (CEO launch 2026-12-16).
//
// Delivery is the immediate API/A2A response (cleaned CSV + QA audit
// report + change log) plus order-status lookup. Email is MOCK in
// production and is never the promised channel, so email readiness must
// NOT gate a live x402 offer — requiring RESEND here was a launch
// blocker that kept a working API-delivery offer "not ready". What must
// be real before accepting payment: the BASE_RPC payment verifier, the
// pay-to wallet, and file storage for the paid input/outputs.
export function getPaidOfferReadinessError(env) {
  const paymentProvider = String(env?.PAYMENT_PROVIDER || "").trim().toUpperCase();
  if (paymentProvider !== "BASE_RPC") return "PAID_PAYMENT_PROVIDER_NOT_READY";

  const wallet = String(env?.ATLAS_WALLET_ADDRESS || "").trim();
  if (!/^0x[0-9a-fA-F]{40}$/.test(wallet)) return "PAID_WALLET_NOT_CONFIGURED";

  const storageProvider = String(env?.FILE_STORAGE || "LOCAL").trim().toUpperCase();
  if (!["LOCAL", "R2"].includes(storageProvider)) return "PAID_STORAGE_PROVIDER_NOT_READY";
  if (storageProvider === "LOCAL" && !env?.DB) return "PAID_STORAGE_PROVIDER_NOT_READY";
  if (storageProvider === "R2" && !(env?.FILES_R2 || env?.R2)) return "PAID_STORAGE_PROVIDER_NOT_READY";

  // API (direct x402), A2A (task artifact), and legacy EMAIL configs all
  // deliver through the immediate API/A2A response; EMAIL here only means
  // "email copy if a live provider is ever configured", never a promise.
  // An unknown delivery provider is a config error and fails closed.
  const deliveryProvider = String(env?.DELIVERY_PROVIDER || "API").trim().toUpperCase();
  if (!["API", "A2A", "EMAIL"].includes(deliveryProvider)) return "PAID_DELIVERY_PROVIDER_NOT_LIVE";

  return null;
}
