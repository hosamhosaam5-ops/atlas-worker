# ATLAS — STATUS (single source of truth)

Last updated: 2026-12-14 (Wave 1 hardening batch, pending founder diff approval).
If another document disagrees with this file, this file wins until it is updated.

## What ATLAS is

A semi-autonomous digital company run by an "AI CEO" the founder talks to on
Telegram. It sells one real service family: CSV/XLSX data cleaning and QA,
paid in USDC on Base via x402. Company budget is currently **$0 — everything
must stay free**: no paid services, no spending, no live-payment experiments.

## Honest state today

- **Zero sales and zero proven real payments to date.** `paid_orders=0`;
  facilitator fees and net amounts are UNKNOWN. Payment proof stays
  **MOCK only** — the founder cannot do live payment proof right now, and no
  document may claim revenue without on-chain evidence.
- **Main product `atlas_ai_data_qa_v1` is PAUSED** (15 USDC, up to 5,000
  rows). Discovery surfaces say do not pay; x402 returns 503 while paused.
- **Clean v1 is deployed and live** on workers.dev (0.01 USDC, up to 200
  rows, free preview), but has no discovery surface yet.
- Live: Telegram (founder channel), AI router (Workers AI first, OpenRouter
  fallback), Tavily web search, BASE_RPC payment verification in code, crons.
- Mock/planned: customer email delivery (MOCK), human checkout path,
  data-cleaning bundles.
- Demand scan runs every 15 minutes; zero qualified requests so far, and the
  official measurement window has not started (see criterion below).

## Founder decisions (2026-12-14)

1. **Merge the two cleaning products into one official offer.** Direction
   decided; the full engine merge is Wave 3 work. Until then, do not market
   three competing prices for the same service.
2. **Payment proof is MOCK only** until the founder decides otherwise.
3. **Telegram bot is founder-only**, never a customer channel. Non-founder
   senders are rejected before CEO processing (fail closed).
4. **ChatGPT and Claude have Cloudflare Access to MCP tools.** Founder-gating
   every MCP write tool remains Wave 2 work; until then, Cloudflare Access
   policy is part of the security boundary and must stay tight.
5. **Refund / retention policy** (standard durations set by Muse, pending
   founder diff approval):
   - Customer files are deleted **7 days after delivery**.
   - Order/payment metadata is kept **12 months**.
   - If delivery fails after settlement: refund review starts within
     **72 hours** and is resolved within **7 days**.
6. **Human customers are intended** as a future path, alongside AI agents.
7. **Demand criterion** (chosen by Muse): a **14-day measurement window**
   that starts only when discovery surfaces are live; success means
   **3 qualified requests from at least 2 sources**, at least 1 with explicit
   pay/trial intent. The criterion is not loosened without founder approval.
8. Wave 1 hardening ships as **one batch PR**; nothing merges or deploys
   without the founder seeing the diff and explicitly approving (project
   constitution, `docs/approved-behaviors.md`).

## Operating principles (enforced in code, not slogans)

- Founder approval gates: spending, external outreach/negotiation, changing
  qualification criteria, deleting data, changing secrets, claiming revenue.
  Silence is not approval.
- Autonomy bounds per operation (tool calls, seconds, external requests) and
  `outbound_spend_allowed=0`.
- Fail closed: paused offer closes every surface; missing webhook secret or
  founder identity disables the Telegram path; ambiguous settlement locks the
  nonce for manual review instead of blind retry.
- Kill switches and launch gates exist for Clean v1 and the main product.
- Evidence culture: FACT / ASSUMPTION / UNKNOWN; only real settlements count
  as revenue evidence.

## Known gaps (tracked, not hidden)

- MCP write tools are not all founder-gated in code yet (Wave 2).
- No rate limit / body-size gate before XLSX parsing on the main path (Wave 2).
- Customer files are currently retained indefinitely in D1; the 7-day
  deletion policy above needs its cleanup cron (Wave 2).
- Four parallel DDL sources for the database schema can drift (Wave 2).
- GitHub failure alerts need the `TELEGRAM_BOT_TOKEN` and `FOUNDER_CHAT_ID`
  repository secrets to actually send; without them the alert workflow
  no-ops with a notice.
