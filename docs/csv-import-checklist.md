# Check a CSV before you import it: a 10-minute pre-import QA checklist

Bad rows are cheap to catch before an import and expensive after it: duplicate
contacts in a CRM, bounced campaign emails, broken product feeds, and reports
that quietly double-count. This checklist is the order we recommend checking
any CSV/XLSX file in, whether you do it by hand, in a spreadsheet, or with a
tool.

## 1. Headers and shape

- One header row, no blank or duplicated column names.
- Every row has the same number of columns as the header; watch for unquoted
  commas inside names and addresses.
- No merged cells, totals rows, or notes mixed into the data area (XLSX).
- Encoding is UTF-8, so names with accents or Arabic text survive the import.

## 2. Duplicates

- Check exact duplicate rows first, then duplicates on the key that matters
  (email, SKU, phone, customer ID) — the same person with two name spellings
  is still one contact.
- Decide the rule before deleting: keep first, keep most complete, or merge.

## 3. Missing and placeholder values

- Count empty cells per column; a column that is 40% empty will break filters
  and required-field rules downstream.
- Hunt placeholders that look like data: `N/A`, `-`, `test@test.com`,
  `0000000000`, `unknown`.

## 4. Emails and domains (before any send)

- Syntax: one `@`, a real domain part, no spaces.
- Domain: does it have MX records? Is it a disposable or role account
  (`info@`, `support@`)? A typo'd domain (`gmial.com`) is a guaranteed bounce.
- Honest limit: syntax + DNS checks cannot prove a mailbox exists. Any tool
  claiming certainty without an SMTP probe is overstating; treat results as
  "likely deliverable / risky / undeliverable", not a guarantee.

## 5. Formats that imports love to mangle

- Dates: one format everywhere (`YYYY-MM-DD` is safest); mixed `01/02/2026`
  styles swap day and month silently.
- Numbers: no thousand separators or currency symbols inside numeric cells;
  leading zeros in phone numbers and ZIP codes need text columns.
- Whitespace: trim leading/trailing spaces and collapse double spaces —
  `" Jane "` and `"Jane"` are different values to most importers.
- Case: normalize emails to lowercase before deduplicating.

## 6. A small test import

Import 20–50 rows into a sandbox or a copy first, check the result, then run
the full file. Keep the original file untouched so you can diff what changed.

## Run the checks automatically (free preview)

ATLAS does this as a deterministic pre-import QA step — audit report, cleaned
file, and a change log of every edit — with no signup. The free preview
audits up to 100 rows and stores nothing:

```bash
curl -s -X POST https://atlas-worker.hosamhosaam5.workers.dev/preview \
  -H 'content-type: application/json' \
  -d '{"csv":"email,name\njane@acme.com,Jane\nbad-email,John\njane@acme.com,Jane"}'

# Email/domain verify preview: up to 10 emails, truncated evidence
curl -s -X POST https://atlas-worker.hosamhosaam5.workers.dev/v1/preview \
  -H 'content-type: application/json' \
  -d '{"emails":["jane@acme.com","info@acme.com"]}'
```

Paid tiers are pay-per-call in USDC on Base via x402 (no account, no API
key): data QA trial 0.01 USDC / 200 rows once per customer, agent
1 USDC / 1,000 rows, standard 15 USDC / 5,000 rows; email verification
0.002 USDC each or 0.04 USDC per 100; domain verification 0.002 USDC;
company enrichment 0.008 USDC. An unpaid call to a paid endpoint returns
HTTP 402 with the exact payment requirements — you only pay when you retry
with the payment header. Full catalog: `GET /openapi.json` and `/llms.txt`
on the same host, or the free read-only MCP tools at `/mcp/public`
(Official MCP Registry: `io.github.hosamhosaam5-ops/atlas`).

Limits, plainly: email verification is syntax + DNS based (no SMTP probe),
the free preview truncates cleaned output to 10 rows, and delivery is the
immediate API response — no email delivery is promised.
