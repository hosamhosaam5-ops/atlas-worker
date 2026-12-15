# ATLAS — STATUS (single source of truth)

Last updated: 2026-12-15 (Wave 3: one official offer, human path,
R2+SHA-256 storage abstraction, demand instrumentation, typecheck,
test harness removed from production MCP, migration 0010).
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
- **One official offer, still PAUSED.** Wave 3 merged the two cleaning
  products into a single offer definition (`src/core/offer.js`):
  free preview (truncated, ≤10 rows), trial 0.01 USDC ≤200 rows
  (**one per customer** — that limit is the anti-arbitrage mechanism),
  standard 15 USDC ≤5,000 rows, one engine
  (`src/data-cleaning/engine.js`) for every tier. The offer is **not
  live**: discovery/human surfaces say do not pay and x402/checkout
  return 503 while paused. Defining tiers did not launch anything.
- **Clean v1 is still deployed** on workers.dev as a separate worker
  (0.01 USDC, up to 200 rows, free preview). Its engine
  (`src/clean-v1/engine.js`) is **deprecated for the official offer**
  (200-row/100KB cap) and kept only because that worker and its tests
  pin it. The founder still needs to decide when to retire that worker
  so only one offer is purchasable anywhere.
- Live: Telegram (founder channel), AI router (Workers AI first, OpenRouter
  fallback), Tavily web search, BASE_RPC payment verification in code, crons.
- Mock/planned: customer email delivery (MOCK; Resend adapter is
  free-tier-ready but not enabled), live payment proof, R2 bucket
  (abstraction shipped, bucket not created — see Wave 3 manual steps).
- Human path exists in code: landing `/` + `/offer`, `/support`
  (refund/retention policy), `POST /checkout` (honest 503 while paused,
  mock labeled). Not deployed yet (see Deploy).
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

1. **Merge the two cleaning products into one official offer.** Done in
   code in Wave 3 (`src/core/offer.js`, one engine, three tiers). The
   separately deployed Clean v1 worker still exists until the founder
   retires it; do not market competing prices meanwhile.
2. **Payment proof is MOCK only** until the founder decides otherwise.
3. **Telegram bot is founder-only**, never a customer channel. Non-founder
   senders are rejected before CEO processing (fail closed).
4. **ChatGPT and Claude have Cloudflare Access to MCP tools.** Since Wave 2,
   every MCP write/execute tool additionally requires the founder OAuth
   subject in code; Access alone no longer authorizes state changes.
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

## Wave 2 hardening (2026-12-15)

- **MCP:** all 20 write/execute tools require the founder OAuth subject
  (reads stay scope-gated). `write_state` rejects reserved internal keys
  (`x402_nonce|`, `act|`, `req|`, `ceo|`, `watch|`, `report|`, …) and
  namespaces writes under `mcp|`; `write_memory` validates category/content
  and stores `mcp:<category>`. Tool registry extracted to
  `src/mcp/tools-registry.js` (x402 route + scheduled extraction deferred:
  static tests pin their source ordering in `src/index.ts`).
- **HTTP limits:** streaming body caps + content-length pre-reject +
  best-effort per-IP rate limits on x402/A2A/order/MCP/telegram routes.
  `PAYMENT-SIGNATURE` presence/format/requirements are checked **before**
  the dataset is read or parsed; dataset validation still runs before
  nonce claim/verify/settle.
- **Webhooks:** SSRF guard (public HTTPS only, re-validated at send time),
  per-webhook HMAC secret (`x-atlas-signature: sha256=…`, secret returned
  once at creation), registration caps (20 total / 5 per agent), and
  `client_email` is never sent to registrants or stored in
  `customer_events`.
- **Retention:** daily cron deletes customer file bodies and scrubs
  email-bearing payloads 7 days after a terminal order state, purges
  metadata after 12 months, and never touches PENDING/REVIEW_REQUIRED.
- **Quotes:** expire after 7 days by default (max 90) and are single-use —
  claimed atomically only after payment is PAID; a consumed/expired quote
  with confirmed payment routes to REVIEW_REQUIRED, never free delivery.
- **Payment:** PAID requires ≥2 confirmations (receipt block + 1). A
  receipt in the latest block is `PENDING_CONFIRMATION` →
  REVIEW_REQUIRED, not a payment failure. Mock path unaffected.
- **Schema:** `migrations/` is canonical. Migration
  `0009_wave2_hardening.sql` captures runtime-only drift (quote/ledger
  columns, webhook secret, retention marker, runtime-only tables).
  **Not applied to production D1** — see `docs/migrations-state.md` for the
  PRAGMA preflight before applying. 0008 stays reserved for PR #192.
- **Discovery:** `/.well-known/security.txt` and `/sitemap.xml` added;
  both stay truthful while the paid offer is PAUSED.
- **Manual founder steps** (environment protection, branch protection,
  workflow reduction): `docs/manual-github-hardening.md`. Workflow files
  were not touched; the failure-alert workflow + secrets remain postponed
  to the end of Waves 1–3.

## Wave 3 — one official offer + human path (2026-12-15)

- **One offer** (`src/core/offer.js` is the single source for product
  id/name/tiers/engine): preview free ≤10 rows with **truncated output**
  (cannot be stitched into a full file), trial 0.01 USDC ≤200 rows
  **one per customer** (without that limit 25 trials would undercut the
  standard price — `trialAlreadyUsed()` is the gate checkout must run
  before selling trial; it is not wired into a live path while paused),
  standard 15 USDC ≤5,000 rows repeatable. Same engine
  (`src/data-cleaning/engine.js`) and output quality at every tier;
  catalog/agent-card/llms/commerce/x402/human surfaces read from the
  offer module. Intake `cleanAndQA` now delegates trim/empty-to-null/
  dedupe to that engine. Clean-v1 engine deprecated in code/docs, not
  deleted (deployed worker + tests pin it). **Offer stays PAUSED**;
  zero sales; payment proof MOCK only.
- **Human path:** `GET /` and `/offer` (Arabic + English landing with
  tiers/how-it-works, truthful paused banner), `GET /support` (refund
  review 72h, resolve 7d, files deleted 7d after delivery, metadata
  12mo), `GET|POST /checkout` reusing the x402 flow — 503
  `OFFER_PAUSED`/`CHECKOUT_NOT_READY` with mock labeled while paused or
  unready; when genuinely live it hands off to the canonical x402
  resource. Human delivery reuses `src/orders/email.js`;
  `EMAIL_PROVIDER=MOCK` remains the default, Resend is the
  free-tier-ready adapter. Free-preview endpoint is **not** exposed on
  the main Worker yet (tier defined; Clean v1 still has its preview).
- **Storage:** `src/orders/storage.js` computes SHA-256 on every put and
  verifies on get. If `env.FILES_R2` is bound, bytes go to R2
  (`orders/<order_id>/<file_kind>`) with D1 metadata; otherwise D1
  fallback (current behavior). Retention cron deletes R2 objects too.
  Migration `0010_wave3_offer_storage_demand.sql` adds hash/backend
  columns, `demand_signals.intent`, and the demand-window table.
  **Not applied to production**; runtime DDL is the safety net and
  pre-0010 databases keep working (hash returned, not persisted).
- **Demand instrumentation:** `GET /demand/status` (counts only, no PII)
  computes the 14-day window, qualified count, sources, pay/trial-intent
  count, and the 3/2/1 criterion from `demand_signals`. Window start is
  state (`demand_measurement_window`) or `DEMAND_WINDOW_STARTED_AT`
  config; **not started while paused**, zeros are honest, pre-window
  signals reported separately. Starting the window is founder tooling
  (`startDemandWindow`), not a public route.
- **Typecheck:** `tsconfig.json` + `npm run typecheck` pass over
  `src/**/*.ts` and `src/**/*.js` (checkJs off). The commercial test
  harness is **removed from production MCP/routes** (37 tools; tests
  import it directly). `typescript`/`wrangler`/`@cloudflare/workers-types`
  moved to devDependencies (lockfile regenerated, no version changes);
  `ethers` (bountybook), `@cloudflare/playwright` (browser-control),
  `xlsx` (intake), and the OAuth provider stay runtime deps because
  `src/` imports them.
- **Manual founder steps, in order:** (1) merge Wave 3 PR; (2) apply
  migrations 0009 then 0010 to production D1 with the PRAGMA preflight
  in `docs/migrations-state.md`; (3) optional R2: `npx wrangler r2
  bucket create atlas-order-files`, uncomment the `[[r2_buckets]]`
  `FILES_R2` block in `wrangler.toml`, optionally set
  `FILE_STORAGE = "R2"`; (4) deploy manually (below) and verify
  `/health` git_sha, `/offer`, `/support`, `/demand/status`;
  (5) decide Clean v1 worker retirement and any offer activation —
  activation is a separate founder decision, not part of Wave 3.

## Known gaps (tracked, not hidden)

- Waves 1–3 merged ≠ deployed: production still runs the pre-Wave-1 build
  until the founder triggers deploy (see Deploy above), and migrations
  0009/0010 are not applied to production D1 yet (runtime DDL is the
  safety net).
- Trial-tier one-per-customer enforcement (`trialAlreadyUsed`) and a
  main-Worker free-preview endpoint are launch gates, not live paths.
- The Clean v1 worker remains separately deployed until the founder
  retires it; until then two purchasable surfaces technically exist,
  which is why the main offer must stay paused or Clean v1 retired
  before any activation.
- GitHub failure alerts need the `TELEGRAM_BOT_TOKEN` and `FOUNDER_CHAT_ID`
  repository secrets to actually send; without them the alert workflow
  no-ops with a notice.
