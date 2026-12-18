# Clean an email list before a campaign: a bounce-reduction checklist

Sending to a dirty list costs more than the bounces: mailbox providers
watch bounce and complaint rates, and a bad send can push future mail —
including to good addresses — into spam. This is the order we recommend
cleaning any list in before a campaign, whether you do it by hand, in a
spreadsheet, or with a tool.

## 1. Deduplicate and normalize first

- Trim whitespace and lowercase every address before comparing; `" Jane@Acme.com "`
  and `"jane@acme.com"` are the same contact.
- Deduplicate on the full address. Decide the rule before deleting:
  keep first, keep most complete, or merge fields.
- Remove obvious placeholders: `test@test.com`, `example@example.com`,
  `a@a.com`, `noemail@…`, addresses with spaces or missing `@`.

## 2. Syntax and domain checks (the cheap wins)

- Syntax: one `@`, a non-empty local part, a domain with a dot, no spaces
  or consecutive dots.
- Domain: does it resolve and publish MX records? A domain with no MX
  (or a null MX) cannot receive mail — sending is a guaranteed bounce.
- Typos: `gmial.com`, `hotmial.com`, `yaho.com` are almost always
  misspellings of real providers. Flag them for review instead of
  silently "fixing" them; a corrected guess can mail a stranger.

## 3. Risk flags, not just valid/invalid

- **Role accounts** (`info@`, `support@`, `sales@`, `admin@`) are real
  mailboxes but poor campaign targets: low engagement, higher complaint
  risk. Segment them out of marketing sends.
- **Disposable domains** (temporary-inbox providers) signal throwaway
  signups; suppress them from campaigns.
- **Free-provider addresses** (Gmail/Yahoo/Outlook) are fine for B2C but
  usually not decision-makers in a B2B list — segment, don't delete.
- Honest limit: syntax + DNS checks cannot prove a mailbox exists.
  Without an SMTP probe, any tool's verdict is "likely deliverable /
  risky / undeliverable", not a guarantee. Treat certainty claims
  accordingly.

## 4. Engagement and consent hygiene

- Suppress anyone who hard-bounced, unsubscribed, or complained in past
  sends — before importing the list anywhere new.
- Addresses that have never engaged after several sends are sunset
  candidates; mailing them harder does not revive them and hurts
  sender reputation.
- Only mail people with a lawful basis (consent or a legitimate
  relationship) and always include a working unsubscribe. Cleaning a
  list does not make an unsolicited list compliant.

## 5. Test before the real send

- Send to a small seed segment first (your own inboxes across major
  providers plus a few real contacts) and check bounce rate and inbox
  placement before the full run.
- Watch the first campaign's hard-bounce rate: above ~2% means the
  cleaning missed something — pause and re-check rather than pushing
  through.

## Run the checks automatically (free preview)

ATLAS Verify does the syntax, DNS/MX, disposable, role-account and
typo checks as a deterministic API step — no signup, nothing stored
in the free preview (up to 10 emails, truncated evidence):

```bash
curl -s -X POST https://atlas-worker.hosamhosaam5.workers.dev/v1/preview \
  -H 'content-type: application/json' \
  -d '{"emails":["jane@acme.com","info@acme.com","bad@gmial.com"]}'
```

Paid tiers are pay-per-call in USDC on Base via x402 (no account, no
API key): email verification 0.002 USDC each or 0.04 USDC per 100,
domain verification 0.002 USDC, company enrichment 0.008 USDC. For a
whole CSV/XLSX list, pre-import data QA (audit report, cleaned file,
change log) is 0.01 USDC / 200 rows trial, 1 USDC / 1,000 rows,
15 USDC / 5,000 rows, with a free 100-row preview at `POST /preview`.
An unpaid call to a paid endpoint returns HTTP 402 with the exact
payment requirements — you only pay when you retry with the payment
header. Full catalog: `GET /openapi.json` and `/llms.txt` on the same
host, or the free read-only MCP tools at `/mcp/public`
(Official MCP Registry: `io.github.hosamhosaam5-ops/atlas`).

Limits, plainly: verification is syntax + DNS based (no SMTP probe),
so verdicts are risk signals, not proof a mailbox exists; the free
preview truncates evidence; delivery is the immediate API response —
no email delivery is promised.
