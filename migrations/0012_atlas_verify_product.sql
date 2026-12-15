-- ATLAS Verify product row (CEO decision 2026-12-16).
--
-- Inserted as DRAFT on purpose: applying this migration does NOT launch
-- paid verification. Paid operations run only while this row is ACTIVE
-- at the canonical price 0.002 (the single-email price; per-operation
-- prices live in src/verify/catalog.js) AND the paid-offer readiness
-- gates pass. Activation is the explicit UPDATE in docs/atlas-verify.md.
-- No new tables: settlements reuse execution_state (nonce claims) and
-- order_ledger; customer inputs are never stored.
INSERT OR IGNORE INTO products
  (product_id, name, description, unit, price_usdc, pricing_mode, status, version)
VALUES
  ('atlas_verify_v1',
   'ATLAS Verify',
   'Email and domain verification plus public company enrichment: syntax, disposable/free/role classification, typo suggestions, live MX/SPF/DMARC DNS evidence, RDAP, and homepage public-source company profile with per-field provenance. No SMTP probe; catch-all unknown; accept means low observed risk, not guaranteed delivery. Pay per call in USDC on Base via x402.',
   'call',
   0.002,
   'FIXED_PER_OPERATION',
   'DRAFT',
   1);
