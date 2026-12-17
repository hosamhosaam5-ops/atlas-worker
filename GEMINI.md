# ATLAS Data QA & Verify

ATLAS is a deterministic data-quality and verification service for agents,
exposed through the public remote MCP server in `gemini-extension.json`
(no signup, no API key, nothing stored by the free tools).

## Tools

- `atlas_catalog` — products, ACTIVE/PAUSED state, per-call pricing in USDC
  on Base via x402, free-preview limits, endpoint URLs.
- `atlas_preview_qa` — free pre-import QA preview over CSV text: audit
  report + change log for up to 100 rows, cleaned output truncated to the
  first 10 rows.
- `atlas_verify_preview` — free preview for up to 10 emails or 1 domain,
  truncated evidence. No SMTP probe; catch-all is unknown; an accept means
  low observed risk, not guaranteed delivery.
- `atlas_data_qa_x402`, `atlas_verify_email`, `atlas_verify_emails_batch`,
  `atlas_verify_domain`, `atlas_enrich_company` — these MCP tools only
  return payment instructions and the exact x402 v2 challenge; they never
  charge, settle payment, or run the paid job. Paid work runs on the HTTP
  endpoints with a `PAYMENT-SIGNATURE` header.

## Paid pricing (USDC on Base, x402, per call)

- Email verification: 0.002 single, 0.04 per batch of up to 100.
- Domain mail-auth profile: 0.002.
- Company enrichment: 0.008 (includes a source-attributed, explicitly
  unverified Wikidata block).
- Data QA: 0.01 trial / 200 rows once per customer, 1 per 1,000 rows
  (agent tier), 15 per 5,000 rows (standard).

Never pay without the user's explicit approval for that specific call and
amount. Prefer the free previews first; they prove quality on real input
before any payment. Malformed paid input is refused before settlement and
is never charged.
