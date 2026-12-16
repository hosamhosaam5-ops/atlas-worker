# Merge record: data-enrich-qa-agent → atlas-worker (2026-12-16)

Founder decision 2026-12-16 («ادمجه» / «اجعلهم الاثنين في مستودع واحد
مدموج»): ATLAS has one home. The deterministic Wikidata engine from
`hosamhosaam5-ops/data-enrich-qa-agent` (`src/wikidata.js` at
`5b579e3`) now lives in `src/verify/wikidata.js` and runs inside the
existing ATLAS Verify `enrich_company` operation
(`POST /v1/enrich/company`, repriced **0.008 USDC** (founder instruction 2026-12-16: slightly below comparable market ~0.01 USDC) per call via
x402). Input stays `{domain}`; an optional `company_name` (≤200
chars, validated before settlement) may be added. Without it, the
company name extracted from the homepage (JSON-LD Organization name,
else `og:site_name`) is used for the Wikidata lookup. The result
gains a `wikidata` block — or an explicit `null` when there is no
unique exact-label organization match or Wikidata fails. The block
never overrides homepage/RDAP fields, and a Wikidata failure never
fails a paid call.

## What moved, what did not

Moved: exact-label (NFKC) English organization search
(`wbsearchentities`, limit 5), CEO (P169) and industry (P452) claims
with preferred/non-deprecated statement selection, P854 reference
URLs (max 5), 5s timeout, 1MB response cap, injectable fetch, and
the `source_attributed_unverified` / `is_verified: false` marking
with per-field QID/property/reference provenance.

Not moved, deliberately:

- **Workers AI fallback profile** — model-generated CEO/industry
  facts can hallucinate; ATLAS enrichment is public-source only with
  honest nulls.
- **RapidAPI proxy-secret auth and open CORS** — ATLAS paid
  operations are x402-gated; no RapidAPI surface, pricing, or
  marketplace terms carry over.
- **CEO email** — never sourced and never generated; the field does
  not exist in the merged output.
- **CEO LinkedIn URL (P6634)** — excluded on privacy grounds: a
  personal-profile link is personal data this product does not need,
  even though Wikidata publishes it.
- **Old terms/marketplace docs** — they describe the RapidAPI + AI
  service and its proposed pricing, which no longer exists; copying
  them would mislead. The honesty terms that still apply live in
  `docs/atlas-verify.md`. No document containing the old credential
  value was copied.

## Old hard-coded credential

The old repository once contained a self-made hard-coded test
credential (`RAPIDAPI_TEST_KEY`, introduced in `3dd2dc5`, removed in
`01cc81b` / PR #1). It was not a provider-issued key, the current
old code does not depend on it (fail-closed `env.RAPIDAPI_KEY`), and
its value is **not** reproduced here or anywhere in atlas-worker. It
must be treated as compromised history and never reused anywhere.

## Old repository

After this merge is deployed and verified live, the
`data-enrich-qa-agent` README points here as the single home and the
repository is archived on GitHub (archive, not deletion) so history
stays readable. Sales/revenue from the merged capability: zero to
date, claimed honestly.
