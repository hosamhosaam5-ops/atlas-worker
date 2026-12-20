# ATLAS — STATUS (single source of truth)

Last updated: 2026-12-20 (production git_sha `616d26b`, db ok, Telegram
REMOVED, email MOCK, Clean v1 retired; tiered x402 data QA + ATLAS
Verify ACTIVE; public MCP `/mcp/public` live with 8 read-only tools,
each with described arguments and an outputSchema, listed in the
Official MCP Registry as `io.github.hosamhosaam5-ops/atlas` v1.0.1;
demand window RUNNING 2026-12-15T21:56Z to 2026-12-29T21:56Z,
qualified 0, distinct sources 0, pay/trial intent 0; zero
sales/revenue to date — honest baseline, no revenue claimed).
Discovery live: `/.well-known/x402`, `/llms.txt`, `/openapi.json`
(with per-operation `x-payment-info` and response schemas),
`/offer`, agent skill `skills/atlas-data-qa/SKILL.md`, Gemini CLI
extension manifest, and directory listings including Glama,
x402scan, 402index.io (6 verified services), Agent402, AllMCPs,
Serverdex and the Gemini CLI extensions gallery; some third-party
snapshots are stale (e.g. enrich shown 0.01, live price 0.008).
Prices (USDC on Base via x402, no signup): free QA preview
<=100 rows; trial 0.01/200 rows once per customer; agent
1/1,000 rows; standard 15/5,000 rows; Verify email 0.002, batch
up to 100 emails 0.04, domain 0.002, company enrichment 0.008.
Honest limits: no SMTP probe, catch-all reported unknown, accept
means low observed risk not guaranteed delivery, enrichment
Wikidata block is source-attributed and explicitly unverified,
dedupe removes exact duplicate rows only.
2026-12-16 merge: `data-enrich-qa-agent`'s Wikidata engine merged
into ATLAS Verify `enrich_company` (repriced 0.008 USDC, slightly
below comparable ~0.01 market); atlas-worker is the single home
and the old repo is archived read-only.
If another document disagrees with this file, this file wins until
it is updated. Sections below "Deploy" are historical record;
where they conflict with this launch section, this section wins.

## What ATLAS is

A semi-autonomous digital company selling deterministic pre-import QA
for CSV/XLSX — audit report, cleaned file, change log — paid per file in
USDC on Base via x402, for humans and AI agents. Founder order
2026-12-15: **Muse is appointed CEO/developer, Telegram is cancelled
entirely, founder channel is Muse chat.** Founder CEO mandate
2026-12-16: **real x402/USDC revenue authorized** (supersedes MOCK-only),
budget **$0 spend**, no false claims, revenue only with on-chain
evidence, market the company and get clients until real revenue. See
`docs/approved-behaviors.md` §8–§9 and `docs/decision-log.md`.

## Honest state today

- **Production:** deployed git_sha `616d26b` (2026-12-20; CEO launch 2026-12-16;
  migrations 0011/0012 applied, Telegram removed, email MOCK, Clean v1
  retired). Products are **ACTIVE**: data-QA tiers and ATLAS Verify
  paid operations are purchasable via x402. Demand window is RUNNING
  (started 2026-12-16, ends 2026-12-29) with qualified 0 so far.
  Zero proven sales/revenue claimed anywhere.
- **One official offer** (`src/core/offer.js`): free preview (QA audit
  ≤100 rows, cleaned output truncated to 10 rows, nothing stored),
  trial 0.01 USDC ≤200 rows **once per customer** (email AND payer
  wallet, atomic claim before settlement — migration 0011
  `trial_claims`), agent 1 USDC ≤1,000 rows, standard 15 USDC ≤5,000
  rows (canonical product-row price). One deterministic engine
  (`src/data-cleaning/engine.js`) for every tier.
- **Delivery is the immediate API/A2A response** (audit report +
  cleaned CSV + change log) plus `GET /orders/{order_id}?tx_hash=…`
  status/artifact lookup. Direct x402 purchase is allowed (not
  A2A-only). **Email is MOCK and is never promised**; readiness no
  longer gates on email.
- **Confirmation depth:** bounded receipt retry/wait after facilitator
  settlement; still pending ⇒ 202 `PENDING_CONFIRMATION` with order id,
  paid input persisted, 5-minute recovery sweep re-verifies and
  delivers. Never a 500 to a paying customer for pending confirmations.
- **Discovery:** `/openapi.json` (contact + `x-payment-info` per paid
  op), `/.well-known/x402` (paid route + tier variants), agent card
  with tier pricing, `/llms.txt`, `/sitemap.xml`, catalog/commerce
  fixed-tier pricing with `order_endpoint` = x402 route (no
  FOUNDER_QUOTE, no MOCK_ONLY while live). GET/HEAD on the paid route
  returns the tiered 402 challenge when active. Public MCP at
  `POST /mcp/public` (unauthenticated, stateless streamable HTTP; free
  catalog/preview tools + x402 instructions only, no DB access) for
  Official MCP Registry discovery via repo-root `server.json`
  (`io.github.hosamhosaam5-ops/atlas`); the founder MCP at `/mcp`
  stays OAuth-gated and unchanged.
- **Clean v1 retired:** `CLEAN_V1_RETIRED="true"` in
  `wrangler.clean-v1.toml`, redeployed 2026-12-16; its routes return
  410 pointing at the live official offer.
- **Demand window:** 14d/3/2/1 criterion; started 2026-12-16 via
  founder-gated MCP `start_demand_window` after discovery went live,
  RUNNING to 2026-12-29, qualified 0 at last check; scan inserts
  populate `intent`.

## Launch activation steps (completed 2026-12-16; kept as record)

1. Apply migration `0011_ceo_launch_trial_claims.sql` to production D1
   (PRAGMA preflight for `payer_wallet`, Time Travel bookmark first).
   Runtime DDL is only a safety net.
2. Merge + deploy main Worker; verify `/health` git_sha, then
   `GET /x402/atlas_ai_data_qa_v1` returns 402 with trial/agent/standard
   accepts, `/openapi.json` carries `x-payment-info`, `/demand/status`
   shows offer_active/discovery_live true.
3. Confirm product row `atlas_ai_data_qa_v1`: `status=ACTIVE`,
   `price_usdc=15`, `pricing_mode=FIXED_TIERS` (founder-gated
   `upsert_product` if it needs fixing).
4. Redeploy Clean v1 worker with `wrangler.clean-v1.toml`
   (`CLEAN_V1_RETIRED="true"`); verify its routes return 410 and
   `/health` reports `retired:true`.
5. Start the demand window via founder-gated MCP `start_demand_window`
   (only after step 2 verification); confirm `/demand/status` window
   `RUNNING` with started/ends timestamps.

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
