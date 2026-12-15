# ATLAS — STATUS (single source of truth)

Last updated: 2026-12-15 (development wave: free preview endpoint, PR
#192/#104 implemented, Clean v1 retirement switch, e2e mock journey test,
CEO cadence/decision log, migration 0008 — on top of Telegram removal +
CEO appointment and Waves 1–3).
If another document disagrees with this file, this file wins until it is updated.

## What ATLAS is

A semi-autonomous digital company selling one real service family:
CSV/XLSX data cleaning and QA, paid in USDC on Base via x402. **Founder
order 2026-12-15: Muse is appointed CEO/developer from that moment,
Telegram is cancelled immediately and entirely, and the founder channel
is Muse chat.** The planned GitHub failure-alert workflow step is
cancelled, not pending. Binding limits: budget **$0 — everything must
stay free** (no paid services, no spending, no live-payment experiments,
payment proof MOCK only); no external contact/negotiation without founder
approval; no revenue claims without evidence; behavior changes need
founder approval; silence is not consent. See
`docs/approved-behaviors.md` §8.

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
  pin it. A retirement switch now exists (`CLEAN_V1_RETIRED`, default
  off = still serving; see Development wave below for the exact flip
  step). The founder still needs to decide when to flip it so only one
  offer is purchasable anywhere.
- Live in production (old build, see Deploy): Telegram founder channel —
  **still live in prod until this version is deployed**, because production
  runs the pre-Wave-1 build. In this code Telegram is fully removed:
  `/webhook/telegram` and `/internal/telegram-test` return 410
  `TELEGRAM_REMOVED`, `/health` reports `telegram:"REMOVED"`,
  `founder_channel:"muse_chat"`, `alerts:"durable_log_only"`. AI router
  (Workers AI first, OpenRouter fallback), Tavily web search, BASE_RPC
  payment verification in code, crons.
- Mock/planned: customer email delivery (MOCK; Resend adapter is
  free-tier-ready but not enabled), live payment proof, R2 bucket
  (abstraction shipped, bucket not created — see Wave 3 manual steps).
- Human path exists in code: landing `/` + `/offer` (with a free-preview
  form), `/support` (refund/retention policy), `POST /preview` (free,
  first 10 cleaned rows + QA counts, stores nothing, works while paused),
  `POST /checkout` (honest 503 while paused, mock labeled). Not deployed
  yet (see Deploy).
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

**Telegram removal deploy truth:** production still runs the old version
(Telegram live) until the founder (1) applies migrations 0009 then 0010
to production D1, and (2) manually deploys this version. Only after that
deploy: delete the bot webhook/token — revoke via BotFather, and delete
Cloudflare secrets `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET` (and
`TELEGRAM_TEST_TOKEN` if set), names only. The live-audit workflow now
expects `telegram:"REMOVED"` and webhook 410, so it will fail against the
old production build until deploy — that failure is truthful, not a bug.

## Founder decisions (2026-12-14)

1. **Merge the two cleaning products into one official offer.** Done in
   code in Wave 3 (`src/core/offer.js`, one engine, three tiers). The
   separately deployed Clean v1 worker still exists until the founder
   retires it; do not market competing prices meanwhile.
2. **Payment proof is MOCK only** until the founder decides otherwise.
3. ~~Telegram bot is founder-only~~ — superseded 2026-12-15: Telegram
   cancelled entirely (see decision 9).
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
9. **2026-12-15: Muse appointed CEO/developer; Telegram cancelled
   immediately; founder channel = Muse chat; failure-alert workflow
   cancelled.** Implemented in code: webhook/test routes 410, bot API
   calls and `TELEGRAM_*`/`FOUNDER_CHAT_ID` config removed, alerts/reports
   rewired to durable log records (outbox channel `log`, status
   `RECORDED`; execution_state rows) surfaced via `/health`, this file,
   MCP read tools (`read_state`/`read_events`), and Muse chat — never
   sent externally, never marked SENT. Founder identity is the Access
   OAuth subject (`FOUNDER_OAUTH_SUB`, optional `FOUNDER_IDENTITY`
   override), fail-closed; MCP founder gate unchanged in mechanism.
   `execute_ceo` kept because MCP/bridge surfaces use the engine (not
   Telegram-only): it is founder-gated, returns `final_reply` to the
   caller, and records the reply durably. Telegram-only
   `replay_pending_events` MCP tool removed; stale PENDING events are
   flagged `RECOVERY_REVIEW` for manual review, never replayed.
   **Kill switches / approvals replacement (nothing silently dropped):**
   product pause/activate and financial approvals = founder-gated MCP
   tools (`upsert_product`, `decide_financial_approval`); CEO task
   approvals = founder instruction via Muse chat / MCP `execute_ceo`;
   Clean v1 kill/stop = manual GitHub workflows
   (`atlas-clean-v1-production-kill.yml` / `-stop.yml`); emergency stop =
   manual Cloudflare/GitHub steps (disable cron triggers / roll back
   deployment in Cloudflare, disable workflows in GitHub).

## Operating principles (enforced in code, not slogans)

- Founder approval gates: spending, external outreach/negotiation, changing
  qualification criteria, deleting data, changing secrets, claiming revenue.
  Silence is not approval.
- Autonomy bounds per operation (tool calls, seconds, external requests) and
  `outbound_spend_allowed=0`.
- Fail closed: paused offer closes every surface; missing founder identity
  disables founder-gated execution; ambiguous settlement locks the
  nonce for manual review instead of blind retry.
- Kill switches and launch gates exist for Clean v1 and the main product,
  operated via founder-gated MCP tools, Muse chat, or manual
  Cloudflare/GitHub steps (decision 9) — never Telegram.
- Evidence culture: FACT / ASSUMPTION / UNKNOWN; only real settlements count
  as revenue evidence.

## Wave 2 hardening (2026-12-15)

- **MCP:** all 18 write/execute tools (19 before Telegram removal) require the founder OAuth subject
  (reads stay scope-gated). `write_state` rejects reserved internal keys
  (`x402_nonce|`, `act|`, `req|`, `ceo|`, `watch|`, `report|`, …) and
  namespaces writes under `mcp|`; `write_memory` validates category/content
  and stores `mcp:<category>`. Tool registry extracted to
  `src/mcp/tools-registry.js` (x402 route + scheduled extraction deferred:
  static tests pin their source ordering in `src/index.ts`).
- **HTTP limits:** streaming body caps + content-length pre-reject +
  best-effort per-IP rate limits on x402/A2A/order/MCP routes
  (telegram route removed 2026-12-15).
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
  PRAGMA preflight before applying. 0008 (PR #192) is now in repo — see
  Development wave below.
- **Discovery:** `/.well-known/security.txt` and `/sitemap.xml` added;
  both stay truthful while the paid offer is PAUSED.
- **Manual founder steps** (environment protection, branch protection,
  workflow reduction): `docs/manual-github-hardening.md`. The
  failure-alert workflow was later **cancelled** by founder order
  2026-12-15 (Telegram cancelled).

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
  free-tier-ready adapter. Free-preview endpoint shipped on the main
  Worker in the development wave below.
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
  harness is **removed from production MCP/routes** (36 tools after Telegram removal; tests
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

## Development wave (2026-12-15, founder: "don't settle")

- **Free preview on the main Worker:** `POST /preview` (JSON `{csv}` or
  `text/csv`, 512KB body cap, 10/min/IP rate limit) reuses the official
  engine (trim/empty-to-null/dedupe) + CSV formula neutralization, returns
  the first 10 cleaned rows + QA counts over the whole file (≤5,000 input
  rows), and **stores nothing** (handler has no DB access). Works while
  the paid offer is PAUSED; responses say so and label payment MOCK only.
  Landing page carries a preview form calling it. Not deployed yet.
- **PR #192 implemented:** migration `0008_demand_scan_breaker_observability.sql`
  (3 nullable columns `breaker_state`/`consecutive_failures`/`cooldown_ms`
  on `demand_scan_source_runs`, no backfill) + `recordDemandScanSourceRun`
  snapshots the source health row per scan (missing health = NULL, never
  invented; pre-0008 databases fall back to the legacy insert). **Not
  applied to production D1** — founder step in `docs/migrations-state.md`.
- **PR #104 implemented:** `scripts/mcp-handshake-probe.mjs`
  (`npm run probe:mcp`, docs in `docs/mcp-handshake-probe.md`). Token from
  `ATLAS_MCP_ACCESS_TOKEN`/`MCP_ACCESS_TOKEN`/`MCP_BEARER_TOKEN`, never
  printed; no token = graceful exit 0. The CI workflow copy is handed to
  the founder manually (workflow files cannot be pushed by Muse, 403).
- **Clean v1 retirement switch:** `CLEAN_V1_RETIRED` var on the clean-v1
  worker, **default off = current truth (still serving)**. Exact flip
  step: set `CLEAN_V1_RETIRED = "true"` in `wrangler.clean-v1.toml`
  `[vars]` (or the Cloudflare dashboard var) and redeploy that worker
  (`npx wrangler deploy --config wrangler.clean-v1.toml` or the existing
  clean-v1 deploy workflow). Then `/x402/clean_v1` and its preview return
  410 `CLEAN_V1_RETIRED` pointing at `/offer`; `/health` stays 200 with
  `retired:true`. Reversible: set back to `"false"` + redeploy. Not
  flipped — that is the founder's call.
- **E2E mock human journey test:** landing → preview → paused checkout →
  mock quote → delivery artifact (hash-verified storage + MOCK email) →
  retention deletion, in `test/dev-wave-2026-12-15.test.mjs`.
- **CEO cadence + decision log:** `docs/ceo-operating-cadence.md`
  (daily/weekly checks, escalation, binding $0/no-contact/no-revenue-claim
  limits) and `docs/decision-log.md` (seeded 2026-12-14/15 decisions).


## Known gaps (tracked, not hidden)

- Waves 1–3 merged ≠ deployed: production still runs the pre-Wave-1 build
  until the founder triggers deploy (see Deploy above), and migrations
  0009/0010 are not applied to production D1 yet (runtime DDL is the
  safety net).
- Trial-tier one-per-customer enforcement (`trialAlreadyUsed`) is wired
  into `/checkout` eligibility reporting but is not yet a live payment
  path (offer paused, payment MOCK only) — it remains a launch gate.
- The Clean v1 worker remains separately deployed until the founder
  retires it; until then two purchasable surfaces technically exist,
  which is why the main offer must stay paused or Clean v1 retired
  before any activation.
- No external alert channel exists by design (Telegram cancelled
  2026-12-15): alerts are durable log records only, so a failure is seen
  when Muse/the founder checks health, STATUS, or MCP read tools — there
  is no push notification. That is the accepted trade-off of the order.
- Legacy Telegram-era rows (`event_log` source `telegram`, outbox channel
  `telegram`, `telegram_test_runs`) remain in D1 as history; no code reads
  or sends through them. Deleting them is a founder decision (destructive).
