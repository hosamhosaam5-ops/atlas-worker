# Decision log

Append-only. One entry per decision: date, decision, who decided, where it
is implemented. `STATUS.md` remains the single source of truth for current
state; this file records how it got that way.

## 2026-12-14

- **Merge the two cleaning products into one official offer** (founder).
  Implemented Wave 3: `src/core/offer.js` — free preview ≤10 truncated
  rows, trial 0.01 USDC ≤200 rows one-per-customer, standard 15 USDC
  ≤5,000 rows, one engine (`src/data-cleaning/engine.js`). Offer PAUSED.
- **Payment proof is MOCK only** until the founder decides otherwise
  (founder). No live-payment experiments; zero sales/revenue claims.
- **Budget $0** (founder): everything free, no paid services or spending.
- **Refund/retention durations** (Muse, delegated "set the standard
  durations"): files deleted 7 days after delivery; order/payment
  metadata 12 months; refund review starts ≤72h, resolved ≤7 days.
  Shipped Wave 1 (PR #261), stated on `/support`.
- **Demand criterion** (Muse, delegated "choose the best"): 14-day
  measurement window starting only when discovery surfaces are live;
  success = 3 qualified requests from ≥2 sources, ≥1 with explicit
  pay/trial intent. Not loosened without founder approval.
- **Human customers are an intended path** alongside AI agents (founder).
  Landing/offer/support/checkout shipped Wave 3; free preview endpoint
  on the main Worker shipped in the 2026-12-15 development wave.
- **ChatGPT/Claude have Cloudflare Access to MCP** (founder); since Wave 2
  every MCP write/execute tool additionally requires the founder OAuth
  subject in code.
- **Waves 1–3 approved** (founder, 2026-12-15 confirmation of the
  2026-12-14 plan): implement, test, push and merge each wave PR; close
  verified-stale PRs/issues. Deploy remains founder-triggered.

## 2026-12-15

- **Muse appointed CEO/developer; Telegram cancelled immediately and
  entirely; founder channel = Muse chat** (founder). Implemented:
  webhook/test routes 410 `TELEGRAM_REMOVED`, alerts are durable log
  records only, failure-alert workflow step cancelled (not pending).
  Production still runs the old build (Telegram live) until the founder
  applies migrations and deploys manually.
- **Development wave ordered** (founder: "don't settle, real
  improvement"): free preview endpoint on the main Worker, PR #192/#104
  disposition, Clean v1 retirement switch (default off), end-to-end mock
  human journey test, CEO operating cadence + this decision log.
  Constraints unchanged: $0, mock payment only, offer PAUSED, no external
  contact/spend, no production D1/deploy by Muse.
- **Clean v1 retirement is a founder flip, not a silent break** (Muse,
  within the wave order): `CLEAN_V1_RETIRED` var, default off = current
  truth; when `"true"` + redeploy of the clean-v1 worker, its surfaces
  return 410 pointing at the official offer. Exact step in `STATUS.md`.

## 2026-12-16

- **Founder CEO mandate supersedes MOCK-only** (founder): real x402/USDC
  revenue authorized, budget $0 spend, no false claims, market the
  company and get clients until real revenue; daily midnight report +
  6h CEO cycles. Live `/demand/status` at mandate time: offer_active
  and discovery_live true, window NOT_STARTED, qualified 0.
- **Positioning + tiers** (Muse CEO, within mandate): deterministic
  pre-import QA (audit report + cleaned file + change log) for humans
  and agents. Free preview QA ≤100 rows / cleaned output truncated to
  10 rows / nothing stored; trial 0.01 USDC ≤200 rows once per customer
  (email AND payer wallet, atomic claim before settlement, migration
  0011); agent 1 USDC ≤1,000 rows; standard 15 USDC ≤5,000 rows.
  Delivery = immediate API/A2A response + order-status lookup; email is
  MOCK and never promised. Direct x402 purchase allowed (not A2A-only).
- **Confirmation depth** (Muse CEO): bounded receipt retry/wait after
  facilitator settlement, then 202 PENDING_CONFIRMATION + recovery-sweep
  completion — never a 500 to a paying customer for pending
  confirmations.
- **Clean v1 retired in config** (Muse CEO): `CLEAN_V1_RETIRED="true"`
  in `wrangler.clean-v1.toml`, 410 wording points at the live official
  offer; takes effect on clean-v1 redeploy.
- **Demand criterion reconciled** (Muse CEO): approved-behaviors §4 now
  states the implemented 14d/3/2/1 criterion; window starts only via
  founder-gated MCP `start_demand_window` when discovery is live; scan
  inserts populate `intent`.
