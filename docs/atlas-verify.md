# ATLAS Verify

Email + domain verification and public company enrichment, priced below
market per call, paid per call in USDC on Base via x402 v2. Built
2026-12-16 (CEO mandate: strongest/most-demanded $0-buildable service;
batch verification is the agent-native wedge).

## Operations

| Operation | Endpoint | Price | Input |
|---|---|---|---|
| Free preview | `POST /v1/preview` | 0 | `{"emails":[...up to 10]}` or `{"domain":"acme.com"}` — truncated evidence, nothing stored, rate-limited 10/min/IP |
| `verify_email` | `POST /v1/verify/email` | 0.002 USDC | `{"email":"jane@acme.com"}` |
| `verify_emails_batch` | `POST /v1/verify/emails` | 0.04 USDC | `{"emails":[...up to 100]}` — domains deduplicated, summary counts |
| `verify_domain` | `POST /v1/verify/domain` | 0.002 USDC | `{"domain":"acme.com"}` |
| `enrich_company` | `POST /v1/enrich/company` | 0.008 USDC | `{"domain":"acme.com"}` or `{"domain":"acme.com","company_name":"Acme Inc"}` |

`GET`/`HEAD` on a paid endpoint returns the x402 v2 challenge
(`PAYMENT-REQUIRED` header). `POST` needs a `PAYMENT-SIGNATURE` header
(base64 x402 v2 payload) for the exact operation amount. Delivery is the
immediate API response.

Batch limit honesty: at most 40 unique domains are DNS-resolved per
batch call (Workers subrequest budget). Addresses beyond that return
`review` / `domain_resolution_limit` instead of a guessed verdict.

## Honesty contract

- **No SMTP probe** (Workers cannot, and we do not sell mailbox probing).
  `catch_all` is always `"unknown"`, `smtp_probe` is `"not_performed"`.
- `accept` = **low observed risk** from syntax, bundled
  disposable/free/role lists, typo detection, and live MX/SPF/DMARC
  DNS. It is **not** a delivery guarantee.
- `review` = missing/ambiguous/risky evidence (role account, possible
  typo, implicit-MX fallback, upstream lookup failure).
- `reject` = invalid syntax (batch verdicts), reserved/disposable
  domain, NXDOMAIN, null MX, or no mail route (no MX and no A).
- **Upstream failure → review/unknown, never reject.**
- **Malformed input is never charged**: structural validation (types,
  batch size, single email/domain syntax) runs before nonce claim,
  facilitator verify, and settlement. Inside a batch, individual
  invalid-syntax addresses are verdicts — that is the product.
- Enrichment fields carry **per-field provenance** (`source`,
  `confidence`) and honest nulls. Sources: homepage (title/meta/OG/
  JSON-LD Organization/public contact links), DNS-over-HTTPS
  (Cloudflare, Google fallback), RDAP (rdap.org). Nothing is guessed.
- `enrich_company` also returns a **`wikidata` block** (merged
  2026-12-16 from `data-enrich-qa-agent`; see
  `docs/wikidata-enrichment-merge.md`): a source-attributed,
  explicitly **unverified** (`verification_status:
  "source_attributed_unverified"`, `is_verified: false`) profile
  returned only for one exact-label English organization match in
  Wikidata. The lookup name is the optional `company_name` input
  (≤200 chars, validated before settlement — malformed is never
  charged), else the homepage-extracted company name (JSON-LD
  Organization, else `og:site_name`). Fields are CEO name (P169) and
  industry (P452), each with QID, property id, P854 reference URLs
  and retrieval time; `match_confidence: "exact_label_match_only"`
  describes the name match, not truth. No CEO email is sourced or
  generated, and no CEO LinkedIn URL is returned (personal data,
  excluded). No unique match or any Wikidata failure ⇒
  `wikidata: null`; the block never overrides homepage/RDAP fields
  and never fails a paid call. Priced 0.008 USDC, slightly below comparable ~0.01 USDC market offers (checked 2026-12-16).
- **Inputs are not stored.** Only the settlement is recorded in
  `order_ledger` (tx hash, operation, amount, payer wallet, verdict
  counts) for revenue/reconciliation. The nonce claim in
  `execution_state` prevents double-settlement across all ATLAS paid
  operations; ambiguous settle outcomes lock the nonce in
  `SETTLEMENT_REVIEW` (same recovery sweep as data QA).

## SSRF / abuse controls

- Homepage/RDAP fetching reuses the shared public-host guard
  (`src/mcp/browser-policy.js` `isPrivateHost`): http/https only, no
  credentials, ports 80/443 only, no private/loopback/link-local/
  metadata literal hosts, manual redirects (max 3) with the guard
  re-applied per hop, size caps (homepage 512KB, RDAP 256KB), timeouts.
  DNS-rebinding cannot be pinned from a Worker; Cloudflare fetch also
  refuses private destinations at the platform layer.
- Reserved/test domains (example.com, `.test`, `.local`, …) are never
  fetched or DNS-queried.
- Per-IP rate limits: preview 10/min, each paid operation 30/min.
  Body cap 64KB. Contact emails harvested only same-domain from public
  `mailto:` links (max 5); no third-party personal addresses.

## Activation (explicit, in order)

Paid operations are fail-closed until **all** of these hold: readiness
gates pass (`PAYMENT_PROVIDER=BASE_RPC`, valid `ATLAS_WALLET_ADDRESS`,
storage config — same gates as data QA), and the `atlas_verify_v1`
product row is `ACTIVE` at price `0.002`.

1. Merge + deploy this branch (normal production deploy).
2. Apply `migrations/0012_atlas_verify_product.sql` to production D1
   (inserts the product as `DRAFT`; safe to re-run). If the migration
   was skipped, the activation statement below also creates the row.
3. Activate (founder/CEO decision — this is the launch switch):

   ```sql
   INSERT INTO products (product_id, name, description, unit, price_usdc, pricing_mode, status, version)
   VALUES ('atlas_verify_v1', 'ATLAS Verify',
     'Email and domain verification plus public company enrichment. Pay per call in USDC on Base via x402.',
     'call', 0.002, 'FIXED_PER_OPERATION', 'ACTIVE', 1)
   ON CONFLICT(product_id) DO UPDATE SET
     status='ACTIVE', price_usdc=0.002, pricing_mode='FIXED_PER_OPERATION',
     version=products.version+1, updated_at=datetime('now');
   ```

4. Verify discovery flipped: `/.well-known/x402` lists the four
   operation URLs, `/openapi.json` contains the `/v1/...` paths with
   `x-payment-info`, agent card has the `verify_enrich` skill,
   `/catalog.json` and `/commerce.json` contain the verify entry,
   `/llms.txt` lists the operations. `GET /v1/verify/email` returns
   `402` with accepts amount `2000`.
5. Pause instantly at any time:
   `UPDATE products SET status='PAUSED', updated_at=datetime('now') WHERE product_id='atlas_verify_v1';`
   Paid endpoints then return `503 VERIFY_NOT_ACTIVE` (do-not-pay) and
   discovery stops advertising them; the free preview keeps working.

MCP tools `verify_email`, `verify_emails_batch`, `verify_domain`,
`enrich_company` (scope `mcp:read`) return payment instructions + the
exact x402 challenge; MCP never settles payment or executes the paid
operation for free.

## Code map

- `src/verify/catalog.js` — product/prices/discovery shapes (source of truth)
- `src/verify/engine.js` — syntax, lists, typo, DoH, RDAP, homepage, verdicts, enrichment, input validation
- `src/verify/wikidata.js` — source-attributed unverified Wikidata exact-label layer (merged from data-enrich-qa-agent)
- `src/verify/lists.js` — bundled disposable/free/role lists (small, curated; absence proves nothing)
- `src/verify/handler.js` — preview + paid HTTP flow, product gate, ledger recording
- `src/core/x402-settle.js` — shared settlement (mirrors the data-QA route)
- `test/atlas-verify.test.mjs` — mocked DNS/fetch/facilitator; no live network
