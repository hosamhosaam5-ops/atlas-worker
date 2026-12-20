# Pre-import CSV/XLSX QA for AI agents, pay per file (x402)

An agent importing a lead list, product catalog, or CRM export needs a
deterministic check before the file lands in a system of record — not a
model's opinion of the data. ATLAS Pre-Import Data QA is a pay-per-file
HTTP/MCP service: no signup, no API key, no subscription. A free preview
proves the output shape on your own file; paid tiers settle in USDC on
Base via x402.

Base URL: `https://atlas-worker.hosamhosaam5.workers.dev`

## What you get back

- An audit report on the file as submitted.
- A cleaned file: fields trimmed, empty values converted to null, and
  exact-duplicate rows removed.
- A change log describing every transformation, so the import is
  reproducible and reviewable.

Delivery is the immediate API/A2A response (cleaned CSV + audit report +
change log) plus an order-status lookup. Email delivery is not promised.

## Free preview first (no payment, nothing stored)

- `POST /preview` with one CSV/XLSX file: QA audit report for up to 100
  rows, cleaned output truncated to 10 rows, nothing stored.
- Or connect any MCP client to
  `https://atlas-worker.hosamhosaam5.workers.dev/mcp/public` (listed in
  the Official MCP Registry as `io.github.hosamhosaam5-ops/atlas`) and
  call the free preview tool.

## Paid tiers (x402, USDC on Base)

| Tier | Endpoint | Price | Rows |
| --- | --- | --- | --- |
| Trial (once per customer) | `POST /x402/atlas_ai_data_qa_v1?tier=trial` | 0.01 USDC | up to 200 |
| Agent (repeatable) | `POST /x402/atlas_ai_data_qa_v1?tier=agent` | 1 USDC | up to 1,000 |
| Standard (repeatable) | `POST /x402/atlas_ai_data_qa_v1?tier=standard` | 15 USDC | up to 5,000 |

An unpaid call returns HTTP 402 with the exact x402 v2 challenge; retry
the same request with a `PAYMENT-SIGNATURE` header from any x402 client
for the exact tier amount. `client_email` is required for the trial tier
only (the one-trial-per-customer limit is enforced on email + payer
wallet, and repeat trial purchases are refused before payment). MCP
tools return the same payment instructions and challenge; MCP itself
never settles payment.

## Honest limits (read before you rely on the output)

- Cleaning is deterministic and exact: trim, empty-to-null, and
  exact-duplicate removal. Near-duplicates, fuzzy matching, and
  semantic fixes are not performed — two rows that differ by one
  character are both kept.
- The audit reports what is in the file; it does not verify that values
  are true, current, or deliverable. For email columns, run ATLAS
  Verify (see `docs/agent-email-verification-x402.md`) as a separate
  step.
- Largest single file accepted is 5,000 rows (standard tier). Split
  larger files before submitting.
- Malformed input is refused before settlement and never charged.

## Suggested agent workflow

1. Run the free preview on the first 100 rows and inspect the audit
   report and change log shape.
2. Pick the smallest tier that covers the full file (trial for a first
   small file, agent up to 1,000 rows, standard up to 5,000).
3. Import the cleaned file, and keep the audit report + change log with
   the import record so a human can replay exactly what changed.
4. If the file contains email addresses, batch-verify them before
   outreach or CRM import.

Prices and endpoints above are the live catalog at
`https://atlas-worker.hosamhosaam5.workers.dev/.well-known/x402`; if this
guide and the catalog ever disagree, the catalog wins.
