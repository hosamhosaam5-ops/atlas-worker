# ATLAS Worker — CONFIG

Environment variables the Worker references. No secret value is stored here
or anywhere in source — names only. For what is live/paused/mock today, see
[STATUS.md](STATUS.md); production values below mirror `wrangler.toml`.

## REQUIRED at deploy (must be set or the feature is OFF)

| Variable | Kind | Used by | Why required |
|---|---|---|---|
| `DB` | D1 binding | everything | primary database |
| `CHATGPT_BRIDGE_SECRET` | secret | bridges/chatgpt.js | bridge is disabled (503) until configured; wrong/missing key is rejected |
| `FOUNDER_OAUTH_SUB` | var | mcp/authorization.js, core/founder-gate.js | founder identity: Cloudflare Access OAuth subject; MCP write/execute tools and the CEO pipeline fail closed without it |
| `FOUNDER_IDENTITY` | var (optional) | core/founder-gate.js | optional override of the founder identity; unset = `FOUNDER_OAUTH_SUB` is used |

## PROVIDER MODES (production values in wrangler.toml; anything else needs a founder decision)

| Variable | Default | LIVE value | Secret needed |
|---|---|---|---|
| `AI_PROVIDER` | `ROUTER` in production (Workers AI first, OpenRouter fallback); `MOCK` in tests | `OPENROUTER` | `OPENROUTER_API_KEY` |
| `BRAVE` | `TAVILY` in production — legacy variable name: `TAVILY` selects Tavily search, `LIVE` selects Brave, `MOCK` in tests | `LIVE` | `TAVILY_API_KEY` for Tavily, `BRAVE_API_KEY` for Brave |
| `EMAIL_PROVIDER` | `MOCK` (email never promised as delivery) | `RESEND` | `RESEND_API_KEY`, `EMAIL_FROM` |
| `DELIVERY_PROVIDER` | `API` in production (immediate API/A2A response + order status) | `API`/`A2A` | none |
| `PAYMENT_PROVIDER` | `BASE_RPC` in production; real x402/USDC revenue authorized 2026-12-16 (see STATUS.md) | `BASE_RPC` | none (public RPC) |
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
| `DATAPOINT_MOCK_SCENARIO` | `ok` | local SIWE challenge fixture |
| `BOUNTYBOOK_MOCK_SCENARIO` | `ok` | local BountyBook fixture |
| `EMAIL_TIMEOUT_MS` | `15000` | email provider timeout |
| `BASE_RPC_URL` | `https://mainnet.base.org` | Base RPC override (read-only) |
| `FILES_R2` | binding (not yet enabled) | R2 customer-file storage; D1 fallback when unbound. SHA-256 is stored either way |
| `DEMAND_WINDOW_STARTED_AT` | unset | optional config override for the 14-day demand window start; preferred start is founder-gated MCP `start_demand_window` once discovery is live |
| `X402_CONFIRMATION_RETRIES` | `5` | bounded receipt-confirmation retries after facilitator settlement before 202 PENDING_CONFIRMATION |
| `X402_CONFIRMATION_DELAY_MS` | `2000` | delay between confirmation retries |
| `CLEAN_V1_RETIRED` | `true` in `wrangler.clean-v1.toml` | clean-v1 worker returns 410 to the official offer when `true` |

## PINNED IN CODE (not env — changing requires a founder decision)

- Recipient wallet: `ATLAS_WALLET_ADDRESS` in wrangler.toml, mirrored as `ATLAS_PAY_TO_WALLET` in `src/core/money.js` (the single money-constants module). The legacy wallet formerly listed here is no longer a payment recipient.
- USDC contract `BASE_USDC_CONTRACT` in `src/core/money.js` (Base Mainnet, 6 decimals)
- Network `eip155:8453`
- AI model: `AI_MODEL` var, `@cf/zai-org/glm-4.7-flash` in production (Workers AI); same value is the code fallback in pipeline.js/provider.js
- Founder identity comes only from `FOUNDER_IDENTITY` / `FOUNDER_OAUTH_SUB`
  (Cloudflare Access subject); there is no fallback identity (fail closed).
- Telegram was cancelled 2026-12-15 (founder order; Muse appointed
  CEO/developer; founder channel = Muse chat). There are no `TELEGRAM_*`
  or `FOUNDER_CHAT_ID` variables anymore. After deploying this version,
  delete the old Cloudflare secrets `TELEGRAM_BOT_TOKEN`,
  `TELEGRAM_WEBHOOK_SECRET` (and `TELEGRAM_TEST_TOKEN` if set) and revoke
  the bot token via BotFather. Alerts/reports are durable log records
  (outbox channel `log`, status `RECORDED`) surfaced via `/health`,
  STATUS.md, MCP read tools, and Muse chat — never sent externally.
