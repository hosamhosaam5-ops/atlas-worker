# Email verification for AI agents, pay per call (x402)

An agent that sends outreach, imports a lead list, or enriches a CRM record
needs a cheap, deterministic check before it acts on an address. ATLAS Verify
is a pay-per-call HTTP/MCP service: no signup, no API key, no subscription.
Free previews prove the output shape on your own input; paid calls settle in
USDC on Base via x402.

Base URL: `https://atlas-worker.hosamhosaam5.workers.dev`

## Free preview first (no payment, nothing stored)

- MCP: connect any MCP client to `https://atlas-worker.hosamhosaam5.workers.dev/mcp/public`
  (listed in the Official MCP Registry as `io.github.hosamhosaam5-ops/atlas`)
  and call `atlas_verify_preview` with up to 10 emails or 1 domain.
- You get a truncated verdict, score, and reasons per address, or a domain
  mail-auth profile. Nothing is stored.

## Paid endpoints (x402, USDC on Base)

| Call | Endpoint | Price |
| --- | --- | --- |
| Verify one email | `POST /v1/verify/email` | 0.002 USDC |
| Verify a batch (up to 100) | `POST /v1/verify/emails` | 0.04 USDC |
| Domain mail-auth profile | `POST /v1/verify/domain` | 0.002 USDC |
| Company enrichment (public sources, source-attributed) | `POST /v1/enrich/company` | 0.008 USDC |

An unpaid call returns HTTP 402 with the exact x402 v2 challenge; retry the
same request with a `PAYMENT-SIGNATURE` header from any x402 client and the
result is delivered in the immediate API response. The MCP tools
`atlas_verify_email`, `atlas_verify_emails_batch`, `atlas_verify_domain`, and
`atlas_enrich_company` return the same payment instructions and challenge;
MCP itself never settles payment.

## Honest limits (read before you rely on a verdict)

- No SMTP probe is performed. Checks are syntax, domain/MX and mail-auth
  signals, disposable/role-account detection, and risk scoring.
- Catch-all domains are reported as unknown risk, not as deliverable.
- An "accept" verdict means low observed risk, not guaranteed delivery.
- Company enrichment is compiled from public sources, is source-attributed,
  and is explicitly unverified.

## Suggested agent workflow

1. Run the free preview on a sample of the list.
2. Batch-verify the full list (0.04 USDC per 100) before import or outreach.
3. Drop invalid/disposable addresses, flag catch-all and role accounts for
   human review, and keep the verdict reasons in your audit log.
4. For CSV/XLSX imports, run the free pre-import QA preview
   (`atlas_preview_qa`, up to 100 rows) before loading the file into a CRM.

Prices and endpoints above are the live catalog at
`https://atlas-worker.hosamhosaam5.workers.dev/.well-known/x402`; if this
guide and the catalog ever disagree, the catalog wins.
