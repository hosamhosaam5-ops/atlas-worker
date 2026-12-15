# ATLAS Worker — CONFIG

Environment variables the Worker references. No secret value is stored here
or anywhere in source — names only. For what is live/paused/mock today, see
[STATUS.md](STATUS.md); production values below mirror `wrangler.toml`.

## REQUIRED at deploy (must be set or the feature is OFF)

| Variable | Kind | Used by | Why required |
|---|---|---|---|
| `DB` | D1 binding | everything | primary database |
| `TELEGRAM_BOT_TOKEN` | secret | core/outbox.js (LIVE telegram) | real Telegram delivery; MOCK never sends |
| `TELEGRAM_WEBHOOK_SECRET` | secret | index.ts webhook guard | webhook is disabled (503) until configured; wrong key is rejected (403) |
| `CHATGPT_BRIDGE_SECRET` | secret | bridges/chatgpt.js | bridge is disabled (503) until configured; wrong/missing key is rejected |
| `FOUNDER_CHAT_ID` | var | index.ts, ceo/pipeline.js, crons/*.js, core/critical-alerts.js | founder identity: Telegram bot is founder-only and fails closed without it; also the alert destination |

## PROVIDER MODES (production values in wrangler.toml; anything else needs a founder decision)

| Variable | Default | LIVE value | Secret needed |
|---|---|---|---|
| `AI_PROVIDER` | `ROUTER` in production (Workers AI first, OpenRouter fallback); `MOCK` in tests | `OPENROUTER` | `OPENROUTER_API_KEY` |
| `BRAVE` | `TAVILY` in production — legacy variable name: `TAVILY` selects Tavily search, `LIVE` selects Brave, `MOCK` in tests | `LIVE` | `TAVILY_API_KEY` for Tavily, `BRAVE_API_KEY` for Brave |
| `TELEGRAM_PROVIDER` | `LIVE` in production (founder channel only); `MOCK` in tests | `LIVE` | `TELEGRAM_BOT_TOKEN` |
| `EMAIL_PROVIDER` | `MOCK` | `RESEND` | `RESEND_API_KEY`, `EMAIL_FROM` |
| `PAYMENT_PROVIDER` | `BASE_RPC` in production config, but payment proof stays MOCK-only until the founder decides otherwise (see STATUS.md) | `BASE_RPC` | none (public RPC) |
| `FILE_STORAGE` | `LOCAL` | `R2` | `FILES_R2` R2 bucket binding (see commented block in wrangler.toml; bucket not created yet) |
| `DATAPOINT_PROVIDER` | `MOCK` | `LIVE` | none (public endpoint) |
| `BOUNTYBOOK_PROVIDER` | `MOCK` | `LIVE` | none (session token at runtime) |
| `BOUNTYBOOK_LIVE_VERIFIED` | unset | `1` only after real nonce/signature smoke verification | no secret; explicit founder readiness gate |

## OPTIONAL (tuning / test seams)

| Variable | Default | Purpose |
|---|---|---|
| `AI_MOCK_SCENARIO` | `default` | local AI failure injection |
| `BRAVE_MOCK_SCENARIO` | `ok` | local Brave failure injection |
| `EMAIL_MOCK_SCENARIO` | `success` | local email failure injection |
| `PAYMENT_MOCK_SCENARIO` | `valid` | local payment receipt fixture selection |
| `TELEGRAM_MOCK_SCENARIO` | `success` | local telegram failure injection |
| `DATAPOINT_MOCK_SCENARIO` | `ok` | local SIWE challenge fixture |
| `BOUNTYBOOK_MOCK_SCENARIO` | `ok` | local BountyBook fixture |
| `EMAIL_TIMEOUT_MS` | `15000` | email provider timeout |
| `TELEGRAM_TIMEOUT_MS` | `15000` | telegram provider timeout |
| `BASE_RPC_URL` | `https://mainnet.base.org` | Base RPC override (read-only) |
| `PROCESS_SYNC` | unset | LOCAL ONLY: run CEO pipeline inline for tests. NEVER set in production. |
| `FILES_R2` | binding (not yet enabled) | R2 customer-file storage; D1 fallback when unbound. SHA-256 is stored either way |
| `DEMAND_WINDOW_STARTED_AT` | unset | optional config override for the 14-day demand window start; unset = window state table decides (not started while paused) |

## PINNED IN CODE (not env — changing requires a founder decision)

- Recipient wallet: `ATLAS_WALLET_ADDRESS` in wrangler.toml, mirrored as `ATLAS_PAY_TO_WALLET` in `src/core/money.js` (the single money-constants module). The legacy wallet formerly listed here is no longer a payment recipient.
- USDC contract `BASE_USDC_CONTRACT` in `src/core/money.js` (Base Mainnet, 6 decimals)
- Network `eip155:8453`
- AI model: `AI_MODEL` var, `@cf/zai-org/glm-4.7-flash` in production (Workers AI); same value is the code fallback in pipeline.js/provider.js
- Founder identity comes only from `FOUNDER_CHAT_ID`; there is no fallback identity for the Telegram gate or critical alerts (fail closed)
