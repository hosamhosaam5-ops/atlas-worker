# Deduplicate a CRM import before it creates duplicate contacts

Most CRM duplicates are not created inside the CRM — they are imported.
A spreadsheet with the same person spelled three ways becomes three
contacts, three activity histories, and one confused sales team. This
is the order we recommend deduplicating any contact or company file in
before import, whether you do it by hand, in a spreadsheet, or with a
tool.

## 1. Pick the match key before touching the data

- **Contacts:** normalized email is the strongest key. Trim whitespace
  and lowercase first; `" Jane@Acme.com "` and `"jane@acme.com"` are
  the same person. Without email, fall back to phone (digits only,
  country code included), then to name + company domain.
- **Companies:** normalized domain beats company name. `acme.com`,
  `www.acme.com` and `https://acme.com/about` are one company;
  "Acme Inc" and "ACME Incorporated" might not be.
- Never match on name alone. Two different people share names far more
  often than one person has two emails.

## 2. Normalize, then group

- Trim, lowercase emails and domains, strip `www.` and URL paths from
  domains, and standardize phone punctuation before comparing.
- Remove obvious placeholders first (`test@test.com`, `a@a.com`,
  `noemail@…`, rows with no key at all) — they group into one giant
  fake duplicate cluster otherwise.
- Group rows by the match key and count group sizes. A file where 30%
  of rows sit in duplicate groups has a source problem worth fixing
  upstream, not just a cleanup problem.

## 3. Decide survivorship rules up front

For each duplicate group, decide before merging:

- **Keep which row?** Most complete, most recently updated, or the one
  already in the CRM (its ID and history usually win).
- **Merge fields, don't just delete:** fill empty fields on the kept
  row from the others (phone from row B, title from row C) instead of
  discarding them.
- **Conflicts need a rule, not a coin flip:** newest value wins, or
  longest value wins, or flag for human review. Write the rule down;
  the next import will need it again.
- Keep a change log of what was merged into what. When someone asks
  "where did this contact go?", the log is the answer.

## 4. Check the near-duplicates exact matching misses

- Typo domains (`gmial.com`, `acme.co` vs `acme.com`) create
  near-duplicates that exact keys never group. Flag them for review
  instead of silently "fixing" them.
- Role accounts (`info@`, `sales@`) are usually one shared mailbox,
  not a person — importing five of them as five contacts pollutes
  every segment they land in.
- Same person, personal + work email: only merge these if you have a
  second signal (same phone, same name + company). Guessing wrong
  merges two people's histories irreversibly.

## 5. Import like you might need to undo it

- Import a small test batch first (50–100 rows including known
  duplicates) and check how the CRM's own matching behaves before the
  full file.
- Tag or list every imported record with the import date/source, so a
  bad import can be found and removed as a set.
- Re-run the duplicate count after import. If duplicates still grew,
  the match key you cleaned on is not the key the CRM matched on.

## Run the checks automatically (free preview)

ATLAS pre-import data QA does the deterministic part as an API step —
exact duplicate-row removal, whitespace trimming, empty-cell handling,
an audit report, a cleaned file and a change log — no signup, nothing
stored in the free preview (up to 100 rows). Note what it does not do:
it will not merge two rows that differ in any field, so the
match-key grouping in sections 1–3 above is still your step; ATLAS
gives you the audited, cleaned file to do it on:

```bash
curl -s -X POST https://atlas-worker.hosamhosaam5.workers.dev/preview \
  -H 'content-type: application/json' \
  -d '{"csv":"email,name,company\njane@acme.com,Jane,Acme\n Jane@Acme.com ,Jane A.,Acme Inc\ninfo@acme.com,,Acme"}'
```

Paid tiers are pay-per-call in USDC on Base via x402 (no account, no
API key): data QA 0.01 USDC / 200 rows trial (once per customer),
1 USDC / 1,000 rows, 15 USDC / 5,000 rows. For checking the emails
themselves, ATLAS Verify is 0.002 USDC per email or 0.04 USDC per 100,
domain verification 0.002 USDC, company enrichment 0.008 USDC. An
unpaid call to a paid endpoint returns HTTP 402 with the exact payment
requirements — you only pay when you retry with the payment header.
Full catalog: `GET /openapi.json` and `/llms.txt` on the same host, or
the free read-only MCP tools at `/mcp/public`
(Official MCP Registry: `io.github.hosamhosaam5-ops/atlas`).

Limits, plainly: ATLAS deduplication is exact duplicate-row removal —
it will not merge "jane@acme.com, Jane" with "Jane@Acme.com, Jane A.",
let alone fuzzy-merge "Jon Smith" and "John Smith", and survivorship
decisions stay yours. Email verification is syntax + DNS
based (no SMTP probe), so verdicts are risk signals, not proof a
mailbox exists. Delivery is the immediate API response — no email
delivery is promised.
