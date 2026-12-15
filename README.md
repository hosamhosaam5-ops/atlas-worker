# ATLAS Worker — the digital employee

ATLAS is a semi-autonomous digital company on Cloudflare Workers selling
CSV/XLSX data cleaning and QA paid in USDC on Base via x402, aimed at AI
agents first and human customers next. Founder order 2026-12-15: **Muse is
appointed CEO/developer, Telegram is cancelled entirely, and the founder
channel is Muse chat.** Limits: $0 spend, no external contact/negotiation
without founder approval, no revenue claims without evidence, behavior
changes need founder approval, silence is not consent.

**Current honest state lives in [STATUS.md](STATUS.md)** — read that before
believing any other document, including this one. Short version: zero sales
so far, one official offer (preview/trial/standard tiers in
`src/core/offer.js`) still **paused**, Clean v1 still separately deployed
with a deprecated engine, payment proof mock-only, company budget $0
(everything must stay free), deploy manual and founder-triggered.

## Layout

- `src/index.ts` — Worker entry: routes, x402 paid resource, MCP, crons
- `src/core/offer.js` — the ONE official offer: product, tiers, engine
- `src/human/` — human landing/offer, support/refund pages, checkout
- `src/autonomy/demand-status.js` — 14-day demand-window instrumentation
- `src/ceo/` — internal CEO engine (founder-gated MCP/bridge entry, AI router, tools); replies returned to caller + recorded durably, never sent externally
- `src/orders/` — order intake, payment verification, delivery, storage
- `src/clean-v1/` — separately deployed Clean v1 worker (engine deprecated
  for the official offer; kept until the founder retires that worker)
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
