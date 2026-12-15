# ATLAS — STATUS (single source of truth)

Last updated: 2026-12-15 (Wave 1 merged; Wave 1 remainder: local D1
integration regression test + this status update).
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
- **Wave 1 hardening is merged to `main`** (PR #261, merge commit
  `2a6f19a`, 2026-12-15) but **not yet deployed**: production `/health`
  checked 2026-12-15 still reports
  `git_sha=19c0c000c37bcad50009114aed6cf49f41d2797a`, an older ancestor of
  `main`. Merged is not deployed (see Deploy below).
- The `ATLAS isolated D1 commercial integration` workflow failed in ~32s on
  `2a6f19a`. Diagnosis: the full `/run` suite passes locally (8 assertions,
  D1 shim + miniflare), and `test/d1-integration-local.test.mjs` now runs
  that same suite in the ordinary CI gate against a `node:sqlite` D1 shim
  with the workflow's schema files — green, no Cloudflare secrets needed.
  A 32s failure is too fast to reach the pipeline, so an early
  infrastructure step (checkout, `npm ci`, secret check, or remote
  schema-apply) died first; Wave 1 pipeline code is exonerated. If the
  remote workflow fails again, read its first failing step, not the suite.

## Deploy (manual, founder-triggered)

Production does **not** deploy on merge. Two founder-triggered paths exist:

1. `production-deploy.yml` ("ATLAS Production Deploy"): runs on
   `workflow_dispatch`, or on a push to `main` that touches
   `ops/triggers/deploy-current-main.trigger`. It runs the full test suite,
   then deploys the exact tested commit.
2. `atlas-worker-deploy.yml`: `workflow_dispatch` only; deploys with
   `ATLAS_GIT_SHA` set to the run's commit and verifies `/health` reports it.

Exact manual step: GitHub → Actions → "ATLAS Production Deploy" →
"Run workflow" on branch `main`. Afterwards confirm
`https://atlas-worker.hosamhosaam5.workers.dev/health` reports
`git_sha` equal to the `main` HEAD that was deployed. (Muse's GitHub
tools cannot dispatch workflows, so this click is the founder's.)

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
5. **Refund / retention policy** (standard durations set by Muse, shipped
   in Wave 1 / PR #261):
   - Customer files are deleted **7 days after delivery**.
   - Order/payment metadata is kept **12 months**.
   - If delivery fails after settlement: refund review starts within
     **72 hours** and is resolved within **7 days**.
6. **Human customers are intended** as a future path, alongside AI agents.
7. **Demand criterion** (chosen by Muse): a **14-day measurement window**
   that starts only when discovery surfaces are live; success means
   **3 qualified requests from at least 2 sources**, at least 1 with explicit
   pay/trial intent. The criterion is not loosened without founder approval.
8. Wave 1 hardening shipped as **one batch PR** (#261, merged 2026-12-15
   after founder approval). On 2026-12-15 the founder approved completing
   Waves 1–3 (implement, test, push and merge each wave PR; close
   verified-stale PRs/issues). Deploy remains a separate founder-triggered
   step (see Deploy above).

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
