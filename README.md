# ATLAS Worker — the digital employee

ATLAS is a semi-autonomous digital company on Cloudflare Workers: an "AI CEO"
the founder talks to on Telegram, selling CSV/XLSX data cleaning and QA paid
in USDC on Base via x402, aimed at AI agents first and human customers next.

**Current honest state lives in [STATUS.md](STATUS.md)** — read that before
believing any other document, including this one. Short version: zero sales
so far, main product paused, Clean v1 live without discovery, payment proof
mock-only, company budget $0 (everything must stay free).

## Layout

- `src/index.ts` — Worker entry: routes, x402 paid resource, Telegram webhook
- `src/ceo/` — CEO pipeline (Telegram founder channel, AI router, tools)
- `src/orders/` — order intake, payment verification, delivery, storage
- `src/clean-v1/` — the deployed Clean v1 cleaning worker
- `src/data-cleaning/` — deterministic data-cleaning engine
- `src/autonomy/` — demand scan, offers, agent commerce surfaces
- `src/mcp/` — MCP server and Cloudflare Access authorization
- `src/core/` — shared money constants, CSV safety, founder gate, outbox, alerts
- `test/` — Node test suite (`npm test`)
- `docs/` — policies, runbooks, evidence. `docs/approved-behaviors.md` is the
  project constitution: behavior changes merge only after the founder sees
  the diff and explicitly approves.

## Develop

```bash
npm ci
npm test
```

Node >= 22. Tests use local fixtures and mock providers only: no real
payments, emails, or external sends.

## Configuration

See [CONFIG.md](CONFIG.md) for every environment variable (names only, never
secret values) and [STATUS.md](STATUS.md) for what is live, paused, or mock.

<!-- registry submission trigger 2026-10-05 -->
