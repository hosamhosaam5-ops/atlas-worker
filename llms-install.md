# ATLAS — installation instructions for AI agents (Cline and other MCP clients)

ATLAS is a remote MCP server. There is nothing to build or run locally:
no `npm install`, no API key, and no account are required for the free
read-only tools and previews.

## Add the server

In Cline, open the MCP Servers panel, choose **Configure MCP Servers**
(or edit `cline_mcp_settings.json`), and add this entry under `mcpServers`:

```json
{
  "mcpServers": {
    "atlas": {
      "type": "streamableHttp",
      "url": "https://atlas-worker.hosamhosaam5.workers.dev/mcp/public",
      "disabled": false,
      "autoApprove": []
    }
  }
}
```

Other MCP clients that accept a remote HTTP (streamable HTTP) server can
use the same URL: `https://atlas-worker.hosamhosaam5.workers.dev/mcp/public`.
Claude Code users can instead run:

```bash
claude mcp add --transport http atlas https://atlas-worker.hosamhosaam5.workers.dev/mcp/public
```

## Verify the installation

After connecting, the client should list 8 tools, including
`atlas_catalog`, `atlas_verify_preview`, `atlas_verify_email`,
`atlas_verify_emails_batch`, `atlas_verify_domain`, `atlas_enrich_company`
and `atlas_data_qa_x402`. Calling `atlas_catalog` (free, read-only)
returns the live product list and prices; a successful response confirms
the installation works.

## Free vs paid — read before calling paid tools

- Free, no payment: `atlas_catalog`, the verify preview tool, and the
  HTTP previews `POST /preview` and `POST /v1/preview` on
  `https://atlas-worker.hosamhosaam5.workers.dev`.
- Paid tools return x402 payment instructions and the exact HTTP 402
  challenge instead of executing a charge themselves. Prices (USDC on
  Base): email/domain verification 0.002 per call, batch verification
  0.04 per 100, company enrichment 0.008 per call, pre-import data QA
  0.01 trial / 200 rows (once per customer), 1 per 1,000 rows,
  15 per 5,000 rows.
- Never pay without the user's explicit approval for that specific call
  and amount. Show the user the price from the 402 challenge first.

## Honest limits

- Email/domain verification checks syntax, DNS/MX, disposable and role
  flags. It does **not** perform an SMTP mailbox probe, so a passing
  result does not guarantee the mailbox exists; catch-all domains are
  reported as unknown risk.
- The company-enrichment Wikidata block is source-attributed and
  explicitly unverified.
- Data-QA deduplication removes exact duplicate rows only; near
  duplicates (case/whitespace variants) are reported, not merged.
