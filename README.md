# ATLAS Worker — the digital employee

ATLAS is a semi-autonomous digital company on Cloudflare Workers selling
deterministic pre-import QA for CSV/XLSX — audit report, cleaned file,
change log — paid per file in USDC on Base via x402, for AI agents and
human customers. Founder order 2026-12-15: **Muse is appointed
CEO/developer, Telegram is cancelled entirely, founder channel is Muse
chat.** Founder CEO mandate 2026-12-16: **real x402/USDC revenue
authorized**, budget $0 spend, no false claims, revenue only with
on-chain evidence.

**Current honest state lives in [STATUS.md](STATUS.md)** — read that before
believing any other document, including this one. Short version: one
official data-QA offer (`src/core/offer.js`) plus ATLAS Verify
(`src/verify/catalog.js`, activation-gated): free preview (QA ≤100 rows,
cleaned output truncated to 10 rows, nothing stored), trial
0.01 USDC/200 rows once per customer, agent 1 USDC/1,000 rows, standard
15 USDC/5,000 rows; delivery is the immediate API/A2A response plus
order-status lookup (email is MOCK and never promised); Clean v1 is
retired in config (`CLEAN_V1_RETIRED="true"`).

## Use ATLAS (no signup)

Base URL: `https://atlas-worker.hosamhosaam5.workers.dev`

[![Install in Cursor](https://cursor.com/deeplink/mcp-install-dark.svg)](https://cursor.com/link/mcp/install?name=atlas&config=eyJ1cmwiOiJodHRwczovL2F0bGFzLXdvcmtlci5ob3NhbWhvc2FhbTUud29ya2Vycy5kZXYvbWNwL3B1YmxpYyJ9)
[![Install in VS Code](https://img.shields.io/badge/VS_Code-Install_Server-0098FF?style=flat-square&logo=visualstudiocode&logoColor=white)](https://vscode.dev/redirect/mcp/install?name=atlas&config=%7B%22name%22%3A%22atlas%22%2C%22type%22%3A%22http%22%2C%22url%22%3A%22https%3A%2F%2Fatlas-worker.hosamhosaam5.workers.dev%2Fmcp%2Fpublic%22%7D)
[![Add to Claude](https://img.shields.io/badge/Claude-Add_connector-D97757?style=flat-square&logo=claude&logoColor=white)](https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=ATLAS&connectorUrl=https%3A%2F%2Fatlas-worker.hosamhosaam5.workers.dev%2Fmcp%2Fpublic)
[![ATLAS — listed on Serverdex](https://serverdex.io/brand/badge.svg)](https://serverdex.io/server/io-github-hosamhosaam5-ops-atlas?utm_source=badge)

**MCP (free preview tools)** — listed in the Official MCP Registry as
`io.github.hosamhosaam5-ops/atlas`. Add the public remote server to any
MCP client that supports streamable HTTP:

```json
{
  "mcpServers": {
    "atlas": {
      "type": "streamable-http",
      "url": "https://atlas-worker.hosamhosaam5.workers.dev/mcp/public"
    }
  }
}
```

The public MCP tools are read-only: service catalog, free CSV/XLSX QA
preview (≤100 rows), free email/domain verify preview, and x402 payment
instructions for the paid tiers. No account or API key.

**Paid tiers (x402, USDC on Base, pay per call):**

| Service | Endpoint | Price |
| --- | --- | --- |
| Data QA trial (≤200 rows, once per customer) | `POST /x402/atlas_ai_data_qa_v1?tier=trial` | 0.01 USDC |
| Data QA agent (≤1,000 rows) | `POST /x402/atlas_ai_data_qa_v1?tier=agent` | 1 USDC |
| Data QA standard (≤5,000 rows) | `POST /x402/atlas_ai_data_qa_v1?tier=standard` | 15 USDC |
| Verify one email | `POST /v1/verify/email` | 0.002 USDC |
| Verify up to 100 emails | `POST /v1/verify/emails` | 0.04 USDC |
| Verify one domain | `POST /v1/verify/domain` | 0.002 USDC |
| Enrich company by domain (+ unverified Wikidata block, optional `company_name`) | `POST /v1/enrich/company` | 0.008 USDC |

**Try the free previews first (no signup, nothing stored):**

```bash
# Data QA preview: audit report + change log for up to 100 rows
curl -s -X POST https://atlas-worker.hosamhosaam5.workers.dev/preview \
  -H 'content-type: application/json' \
  -d '{"csv":"email,name\njane@acme.com,Jane\nbad-email,John\njane@acme.com,Jane"}'

# Verify preview: up to 10 emails, truncated evidence
curl -s -X POST https://atlas-worker.hosamhosaam5.workers.dev/v1/preview \
  -H 'content-type: application/json' \
  -d '{"emails":["jane@acme.com","info@acme.com"]}'
```

New to pre-import QA? Read [the 10-minute CSV import checklist](docs/csv-import-checklist.md).
Cleaning an email list before a campaign? Read [the bounce-reduction checklist](docs/email-list-cleaning-checklist.md).
Importing contacts into a CRM? Read [the deduplication checklist](docs/crm-dedupe-checklist.md).

Discovery: [`/.well-known/x402`](https://atlas-worker.hosamhosaam5.workers.dev/.well-known/x402),
[`/openapi.json`](https://atlas-worker.hosamhosaam5.workers.dev/openapi.json),
[`/llms.txt`](https://atlas-worker.hosamhosaam5.workers.dev/llms.txt).
An unpaid call to a paid endpoint returns HTTP 402 with the exact x402
payment requirements; retry with the payment header to get the result in
the same response.

## Layout

- `src/index.ts` — Worker entry: routes, x402 paid resource, MCP, crons
- `src/core/offer.js` — the ONE official offer: product, tiers, engine
- `src/human/` — human landing/offer, support/refund pages, checkout
- `src/autonomy/demand-status.js` — 14-day demand-window instrumentation
- `src/ceo/` — internal CEO engine (founder-gated MCP/bridge entry, AI router, tools); replies returned to caller + recorded durably, never sent externally
- `src/orders/` — order intake, payment verification, delivery, storage
- `src/clean-v1/` — separately deployed Clean v1 worker (engine deprecated
  for the official offer; kept until the founder retires that worker)
- `src/verify/` — ATLAS Verify: email/domain verification + public company
  enrichment (`POST /v1/preview` free; paid per call via x402 — see
  [docs/atlas-verify.md](docs/atlas-verify.md); fail-closed until the
  `atlas_verify_v1` product row is ACTIVE). `src/verify/wikidata.js` is
  the source-attributed, explicitly unverified Wikidata layer merged
  2026-12-16 from `data-enrich-qa-agent` (now retired/archived; one
  home — see [docs/wikidata-enrichment-merge.md](docs/wikidata-enrichment-merge.md))
- `src/data-cleaning/` — the official deterministic cleaning engine
- `src/autonomy/` — demand scan, offers, agent commerce surfaces
- `src/mcp/` — MCP server and Cloudflare Access authorization
- `src/core/` — shared money constants, CSV safety, founder gate, outbox (email sends + log-only alert records), alerts
- `test/` — Node test suite (`npm test`)
- `docs/` — policies, runbooks, evidence. `docs/approved-behaviors.md` is the
  project constitution: behavior changes merge only after the founder sees
  the diff and explicitly approves.

## Develop

```bash
npm ci
npm test
npm run typecheck
```

Node >= 22. Tests use local fixtures and mock providers only: no real
payments, emails, or external sends.

## Configuration

See [CONFIG.md](CONFIG.md) for every environment variable (names only, never
secret values) and [STATUS.md](STATUS.md) for what is live, paused, or mock.

<!-- registry submission trigger 2026-10-05 -->
