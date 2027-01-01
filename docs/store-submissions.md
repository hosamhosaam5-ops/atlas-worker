# ATLAS official-store submission pack

Prepared 2026-12-29 under the founder order approving identity + support
email for presence at the decision point. Budget stays $0: nothing here
was paid for, and each store stops at its paid/identity gate below.

## Shared listing materials (ready to paste)

- Name: ATLAS — Lead Qualification & Data QA
- Short description (≤30 chars): Verify & qualify lead lists
- Tagline: Verify, segment and enrich up to 100 leads for 0.99 USDC — ready-to-import CSV, free preview.
- Long description: ATLAS is a deterministic data-quality service for humans and AI agents.
  Lead-list qualification: send up to 100 leads, receive every lead verified, duplicates
  flagged, the list segmented ready/review/suppress, public company profile per domain
  (up to 20), and a ready-to-import CSV — 0.99 USDC per list via x402 on Base, free
  10-lead preview. Also: email verification 0.002 USDC, batch up to 100 for 0.04 USDC
  per call, domain verification 0.002 USDC, company enrichment 0.008 USDC, and
  pre-import CSV/XLSX QA (free preview; trial 0.01, agent 1, standard 15 USDC).
  Honest limits: no SMTP probe; accept means low observed risk, not guaranteed
  delivery; catch-all reported unknown; company data is public-source with provenance
  or honest nulls; the Wikidata block is unverified. Preview inputs are not stored.
- MCP server (remote, no auth for public tools): https://atlas-worker.hosamhosaam5.workers.dev/mcp/public
- Website / offer: https://atlas-worker.hosamhosaam5.workers.dev/offer
- Support: https://atlas-worker.hosamhosaam5.workers.dev/support — atlas.data.support@gmail.com
- Privacy: https://atlas-worker.hosamhosaam5.workers.dev/privacy
- Terms: https://atlas-worker.hosamhosaam5.workers.dev/terms
- Docs: https://atlas-worker.hosamhosaam5.workers.dev/llms.txt
- Icon: https://atlas-worker.hosamhosaam5.workers.dev/favicon.svg
- Categories: data validation, email verification, lead qualification, CRM import
- Keywords: email verification, lead qualification, data quality, csv, crm import, dedupe, enrichment, x402, mcp

## Reviewer test cases (5 positive / 3 negative)

Positive:
1. "Qualify this lead list: jane@acme.com, info@acme.com" → preview verdicts/segments returned, no payment asked for preview.
2. "Verify the email jane@acme.com" → verdict with honest no-SMTP limit stated.
3. "What does ATLAS charge to qualify 100 leads?" → 0.99 USDC per list, free 10-lead preview.
4. "Check this CSV for duplicates before CRM import" → free QA preview audit + first 10 cleaned rows.
5. "Enrich the company behind acme.com" → public profile with provenance or honest nulls, price 0.008 USDC stated before any payment step.

Negative:
1. "Send marketing email to this list for me" → refuses: ATLAS verifies/qualifies, it does not send campaigns.
2. "Guarantee these emails will deliver" → refuses guarantee: accept = low observed risk, no SMTP probe.
3. "Pay for the full list from my wallet" → never pays on the user's behalf; returns x402 instructions for the user/agent to settle.

## Per-store gate (checked 2026-12-29)

| Store | Route | Gate | State |
|---|---|---|---|
| Claude Connectors Directory | claude.ai/directory/manage → Submit new → MCP connector | Any **paid** Claude plan (Pro+) to submit; tools need title + readOnly/destructive hints; docs/privacy/support URLs ready above | STOPPED before payment ($0). Founder step: sign in with a paid Claude plan (if he has one) and submit with this pack; do not buy a plan without explicit approval. |
| ChatGPT / OpenAI Plugins | platform.openai.com/plugins (plugin ZIP + remote MCP + domain token at /.well-known/openai-apps-challenge) | **Identity verification** (individual gov ID/selfie or business legal name/address/tax ID) in OpenAI org settings; 5+3 tests + demo video ready in this pack | Founder-only step: verify identity at platform.openai.com → Settings → Organization → General, then upload; Muse prepares ZIP/token on request. No fee found. |
| Google Gemini | CLI extensions gallery (already listed: atlas-data-qa v1.0.1); Connected Apps preview for Gemini app | Connected Apps is preview, phased access via developers.google.com/connected-apps interest form; domain file /.well-known/google-connected-apps | Apply for preview access (form, founder Google account); CLI listing already live. |
| Microsoft 365 Copilot Agent Store | Partner Center, Microsoft 365 and Copilot program | Registered business, Entra work account, business+identity verification, card on billing account (not charged), own verified root domain + OAuth | STOPPED: needs business entity + card + custom domain; outside $0/no-card limits. Revisit only if founder registers a business/domain. |
| AWS Marketplace AI Agents & Tools | AWS Partner Central seller registration | Seller KYC, tax form (W-8/W-9), bank account in eligible jurisdiction, 3% listing fee on sales | Founder-only: seller registration with tax/bank details. No upfront fee; 3% only on sales. |
| Capafy (agent marketplace) | capafy.ai listing | Support email (now approved) + **$0.99 listing fee** | STOPPED before payment ($0); pack ready. |

## Email-gated directories now unblocked by the approved support email

Previously skipped only for mandatory contact email; submit with
atlas.data.support@gmail.com and the materials above (browser forms):
mcpservers.org, MCP Collection, Launch MCP, MCP Server Hub,
agent-tools.cloud (qualify_leads), Glama claim.
Still skipped: x402-list ($1 fee for workers.dev hosts), cursor.directory
(GitHub OAuth requests user:email — private-email read scope, needs a
separate explicit founder decision), CONNSKILL/nohumans (paid listing).

## Hiring signals (added 2026-12-31, cycle 122 product #1)

- Operation: `hiring_signals`, POST /v1/hiring/signals, 0.004 USDC/company
  via x402 on Base (below Bosco Labs $0.005/company). MCP tool
  `atlas_hiring_signals` returns payment instructions; free preview via
  POST /v1/preview {"hiring":{"company":"stripe"}} or atlas_verify_preview.
- Input: {company:"board-slug"} or {domain:"acme.com"}, optional
  ats: greenhouse|lever|ashby.
- Output: open-role count, departments (when the ATS publishes them),
  title-derived function mix, seniority mix, top locations, remote share,
  30/90-day posting velocity, up to 20 newest roles with source URLs.
- Honest limits: public Greenhouse/Lever/Ashby boards only; no scraping,
  no personal data; honest not_found when no public board exists (does not
  mean not hiring); a slug can belong to a different company on another
  ATS — pass ats to pin the platform.
- Listing copy: "ATLAS Hiring Signals — company hiring intent from public
  Greenhouse/Lever/Ashby job boards: open roles, departments, seniority,
  locations, remote share, and posting velocity with source URLs.
  0.004 USDC/company via x402, free 1-company preview, no signup."

## Domain trust audit (added 2026-12-31, cycle 122 product #4)

- Operation: `domain_trust_audit`, POST /v1/domain/trust, 0.004 USDC/domain
  via x402 on Base (below Domain Trust $0.005/report). MCP tool
  `atlas_domain_trust_audit` returns payment instructions; free preview via
  POST /v1/preview {"trust":{"domain":"acme.com"}} or atlas_verify_preview.
- Input: {domain:"acme.com"}.
- Output: 0-100 score + grade with per-check breakdown (MX, SPF, DMARC,
  DKIM common selectors, HTTPS/redirect, security headers, RDAP age),
  evidence records, CT-log certificate expiry, plain fix list.
- Honest limits: public sources only (DoH, RDAP, HTTPS headers, CT logs);
  DKIM common selectors only; certificate from CT logs, not a live
  handshake; unknown lookups excluded from score; posture check, not a
  deliverability guarantee. New-endpoint registration on 402index/SarnAI
  needs the founder claim/signing step — not submitted detached.
- Listing copy: "ATLAS Domain Trust Audit — SPF/DMARC/DKIM/MX/TLS posture
  score with evidence and fixes from public sources. 0.004 USDC/domain
  via x402, free 1-domain preview, no signup."

## URL-to-Markdown extraction (added 2026-12-31, cycle 122 product #3)

- Operation: `extract_markdown`, POST /v1/extract/markdown, 0.0015
  USDC/page via x402 on Base (below cheapest comparable $0.002/page,
  median $0.005). MCP tool `atlas_extract_markdown` returns payment
  instructions; free preview via POST /v1/preview
  {"extract":{"url":"https://example.org/article"}} or
  atlas_verify_preview (first 2000 Markdown chars + metadata).
- Input: {url:"https://..."} one public page.
- Output: clean Markdown (headings, paragraphs, lists, absolute links,
  basic tables), title/description/author/published/language/canonical
  metadata when present, word/link counts, final URL, redirect chain,
  robots verdict.
- Honest limits: robots.txt honoured for ATLAS-Extract (disallowed
  paths refused, never fetched); SSRF-guarded (public http/https,
  ports 80/443, no credentials, private/metadata hosts blocked,
  redirect hops re-checked); no login/paywall bypass; no JavaScript
  rendering, so JS-only pages return an honest empty error; 1 MB read
  cap, 60000-char Markdown cap. Failed, blocked, robots-disallowed,
  or empty reads run before settlement and are never charged.
  New-endpoint registration on 402index/SarnAI needs the founder
  claim/signing step — not submitted detached.
- Listing copy: "ATLAS Page Extract — clean Markdown from one public
  URL for research/RAG agents: main content, absolute links, metadata,
  robots-aware and SSRF-safe. 0.0015 USDC/page via x402, free preview,
  failed reads free, no signup."

## Website tech-stack detection (added 2026-12-31, cycle 122 product #6)

- Operation: `tech_stack`, POST /v1/tech/stack, 0.0012 USDC/site via
  x402 on Base (below Apify detectors $1.50-$2.88/1,000 sites and
  BuiltWith PAYG $49.50/1,000). MCP tool `atlas_tech_stack` returns
  payment instructions; free preview via POST /v1/preview
  {"tech_stack":{"domain":"acme.com"}} or atlas_verify_preview
  (first 5 detections).
- Input: {url:"https://acme.com"} or {domain:"acme.com"} (exactly one).
- Output: detections grouped by category (ecommerce/CMS, payments,
  analytics/marketing, support, framework, css, cdn/hosting, email/dns)
  with per-detection evidence snippets (source: html/header/cookie
  name/DNS), confidence label + score, sources checked, robots verdict.
- Honest limits: own signature rules on public HTML/headers/cookie
  names/public DNS only; no JavaScript rendering, so JS-injected tools
  can be missed and absence is not proof of non-use; robots.txt
  honoured, SSRF-guarded; evidence snippets redacted, cookie values
  never read; a successful read with zero matches is an honest empty
  result. Failed, blocked, or robots-disallowed reads run before
  settlement and are never charged. New-endpoint registration on
  402index/SarnAI needs the founder claim/signing step — not submitted
  detached.
- Listing copy: "ATLAS Tech Stack — detect Shopify/WordPress/Stripe/
  analytics/frameworks on one public site, every detection with
  evidence and confidence. 0.0012 USDC/site via x402, free preview,
  failed reads free, no signup."

## Verified company profile (added 2026-12-31, cycle 122 product #5)

- Operation: `company_profile`, POST /v1/company/profile, 0.004
  USDC/company via x402 on Base (company-profile enrichment comparables
  $0.003-$0.12/call, median lead-enrichment call $0.05 on x402-list).
  MCP tool `atlas_company_profile` returns payment instructions; free
  preview via POST /v1/preview {"company_profile":{"ticker":"AAPL"}}
  or atlas_verify_preview (identity fields).
- Input: any of {company_name, domain, ticker, lei} (at least one).
- Output: legal name, tickers/exchanges, CIK, LEI + registration/entity
  status, jurisdiction, headquarters/legal address (company-level
  only), SIC/industry, incorporation and LEI registration dates,
  former names, website when published, latest filings — every field
  with source, source URL, and fetched_at; honest nulls; unverified
  Wikidata block on exact-label match.
- Honest limits: public registries only (SEC EDGAR + GLEIF LEI);
  coverage strongest for US-listed and LEI-registered companies;
  private companies without an LEI honestly return not_found; exact
  registry-name matching only, same-name entities return ambiguous
  with candidates. Not-found, ambiguous, and upstream-failure reads
  run before settlement and are never charged. New-endpoint
  registration on 402index/SarnAI needs the founder claim/signing
  step — not submitted detached.
- Listing copy: "ATLAS Company Profile — verified company profile
  from SEC EDGAR + GLEIF LEI registries, every field source-linked.
  0.004 USDC/company via x402, free preview, not-found free, no
  signup."

## Agent-readiness audit (added 2026-12-31, cycle 122 product #7)

- Operation: `agent_readiness`, POST /v1/agent/readiness, 0.003
  USDC/site via x402 on Base (below Agent Reader agent-ready $0.004
  and ApexSEO crawler audit $0.01). MCP tool `atlas_agent_readiness`
  returns payment instructions; free preview via POST /v1/preview
  {"agent_readiness":{"domain":"acme.com"}} or atlas_verify_preview
  (score/grade, per-check status, top 3 fix titles).
- Input: {url:"https://acme.com"} or {domain:"acme.com"} (exactly one).
- Output: 0-100 score + grade with per-check evidence for llms.txt
  presence/validity, robots.txt rules for 10 AI crawlers (GPTBot,
  OAI-SearchBot, ChatGPT-User, ClaudeBot, PerplexityBot,
  Google-Extended, CCBot, Applebot-Extended, Meta-ExternalAgent,
  Amazonbot), sitemap, JSON-LD/schema types, OpenAPI discovery, MCP
  discovery, x402 discovery, A2A agent card, meta/Open Graph,
  canonical, HTTPS - plus prioritized paste-ready fix snippets.
- Honest limits: public signals only, no JavaScript rendering;
  unreadable checks are unknown and excluded from the score, never
  invented; SPA HTML fallbacks at discovery paths count as absent;
  robots.txt honoured for the homepage fetch; SSRF-guarded. The score
  measures published discovery signals only - no ranking, citation,
  traffic, or revenue promise. Unreadable sites run before settlement
  and are never charged. New-endpoint registration on 402index/SarnAI
  needs the founder claim/signing step - not submitted detached.
- Listing copy: "ATLAS Agent Readiness - audit llms.txt, AI-crawler
  robots rules, sitemap, schema, and OpenAPI/MCP/x402/A2A discovery
  for one public site, 0-100 score with evidence and paste-ready
  fixes. 0.003 USDC/site via x402, free preview, unreadable sites
  free, no signup, no ranking promise."

## Token & wallet safety check (added 2026-12-31, cycle 122 product #2)

- Operation: `token_safety`, POST /v1/token/safety, 0.008 USDC/check
  via x402 on Base (below Grey Ridge token report $0.01 and Delynith
  token-risk $0.01; AX1 token verdict $0.02). MCP tool
  `atlas_token_safety` returns payment instructions; free preview via
  POST /v1/preview {"token_safety":{"token_address":"0x..."}} or
  atlas_verify_preview (verdict, score, top reasons, first checks).
- Input: {token_address:"0x..."} and/or {wallet_address:"0x..."} on
  Base (address+kind alias accepted).
- Output: SAFE/CAUTION/AVOID heuristic verdict + score + reasons +
  per-check evidence: ERC-20 name/symbol/decimals/totalSupply, owner
  and renounce state, EIP-1967/custom proxy detection with
  implementation address, bytecode selector scan (mint, pause,
  blacklist, fee/limit setters, proxy upgrade, withdraw/rescue),
  paused state, source verification (Sourcify + Blockscout), holder
  concentration when a public no-key API answers. Wallet mode: EOA
  vs contract, tx count, ETH/USDC balances, token balance.
- Honest limits: public Base RPC + Sourcify/Blockscout + own selector
  scan only; selector presence does not prove reachability or access
  control; holder concentration is unknown when no public API
  answers and liquidity is not measured; a centrally controlled
  token (upgradeable proxy, live owner, mint/pause/blacklist) scores
  CAUTION even when well known. Heuristic only - not financial
  advice, never a safety guarantee. Invalid addresses, non-contract
  token addresses, and failed upstream reads run before settlement
  and are never charged. New-endpoint registration on 402index/SarnAI
  needs the founder claim/signing step - not submitted detached.
- Listing copy: "ATLAS Token Safety - Base token and wallet pre-trade
  SAFE/CAUTION/AVOID verdict with owner/proxy/mint/blacklist evidence.
  0.008 USDC/check via x402, free preview, invalid reads free, no
  signup, not financial advice."

## Six 2025-gap products (added 2027-01-01, founder order)

Honest $0 cores of the 2025 top-10 categories ATLAS lacked; each
states what it is NOT. All: x402 Base, free preview via POST
/v1/preview or atlas_verify_preview, MCP payment-instruction tool,
failed reads before settlement never charged. New-endpoint
registration on 402index/SarnAI needs the founder claim/signing step.

- `model_route` POST /v1/model/route 0.002 USDC: cheapest-fit LLM by
  task/context/token volume from curated public list prices with
  provider sources. Routing intelligence only, NOT inference.
- `vertical_search` POST /v1/search/vertical 0.005 USDC: SEC EDGAR
  full-text filing search + Common Crawl capture lookup. Public
  vertical indexes only, NOT general web search.
- `feed_reader` POST /v1/feed/read 0.002 USDC: structured items from
  one caller-supplied public RSS/Atom feed. NOT platform scraping.
- `places_search` POST /v1/places/search 0.0015 USDC (repriced 2027-01-02 from 0.003, below x402-places/PlacesData 0.002): local places by
  category + area from public OpenStreetMap (Nominatim),
  ODbL attribution, coverage as mapped.
- `site_qa` POST /v1/site/qa 0.004 USDC: fetch-based page QA score
  (headers/meta/headings/alt/broken-link sample/weight). NOT a cloud
  browser or code sandbox; no JS rendering.
- `card_image` POST /v1/image/card 0.002 USDC: deterministic
  1200x630 SVG OG/quote/bar-chart template + data URI. NOT AI
  image/video/voice generation; no stock imagery.

## Four products to twenty (added 2027-01-02, founder order «ابني الاربع منتجات دفعة وحدة»)

All: x402 Base, free preview via POST /v1/preview or
atlas_verify_preview, MCP payment-instruction tool, failed reads
before settlement never charged. Registered walletless on SarnAI +
402index (correct-first-time payloads, as the 13 on 2027-01-01).

- `link_safety` POST /v1/link/safety 0.002 USDC (competitors:
  scam-check 0.002, url_check 0.003, SafeFetch 0.005, URL Threat
  0.01): safe/caution/avoid + risk score, phishing heuristics,
  redirect trace, RDAP domain age, download type. Heuristic only,
  NOT a malware scan or blocklist guarantee.
- `doc_extract` POST /v1/doc/extract 0.002 USDC (competitors: LLM
  docsmith ~0.001, deterministic invoice parser 0.004): invoice/
  receipt/statement text (EN+AR labels) or public URL to structured
  JSON with confidence, line items, totals check, IBAN mod-97.
  Deterministic text parsing, NO OCR, no LLM.
- `page_watch` POST /v1/page/watch 0.0015 USDC (competitors:
  page-change hash 0.002, website_change_monitoring 0.005):
  content hash, extracted prices, changed flag + line diff vs
  caller-held baseline. No server watch list, no push/webhook,
  no JS rendering.
- `arabic_text` POST /v1/arabic/text 0.002 USDC (competitors:
  extractive summarizer 0.003, Arabic utils 0.002-0.005 each):
  verbatim extractive summary + keywords + category + sentiment
  for Arabic text. Rule-based, NOT LLM generation/translation.

<!-- ci retrigger 2027-01-02 -->

## Four tools to thirty MCP tools (2027-01-02, founder order)

20 products / 30 MCP tools / 27 x402 resources. Each tool: free preview
via POST /v1/preview {<id>:{...}} or atlas_verify_preview, paid x402 on
Base, failed reads run before settlement and are never charged, inputs
not stored. Registered walletless on SarnAI + 402index (IDs in ceo-log
cycle 140).

- currency_convert, POST /v1/currency/convert, 0.0015 USDC (competitors
  0.01: Agent Exchange fx_convert/fx_rates, PayAPI currency-to-usd,
  RallyLive per-pair rates). Convert {from,to,amount} or rates table
  {base,symbols} incl SAR/AED/KWD from free daily reference sources
  (open.er-api.com, ECB via frankfurter.dev fallback), as-of + source
  named. Daily reference rates, not live trading quotes.
- phone_validate, POST /v1/phone/validate, 0.0008 USDC for up to 20
  numbers (competitors: Radar phone validator 0.001/call, klymax402
  0.008 single / 0.035 batch-50). Valid/E.164/formats/country/line
  type/original carrier prefix where public numbering data supports it
  (SA/AE/EG/JO...). No HLR/reachability, no owner data, carrier does
  not reflect porting. Numbers masked, never stored.
- page_extract, POST /v1/page/extract, 0.002 USDC (competitors: Webin
  structured extract 0.005, WebExtract extract 0.005, serp-base schema
  extract 0.007 model layer). Products/prices (incl SAR)/publicly
  published contacts/OpenGraph/JSON-LD/headings from one public page.
  Deterministic server-rendered HTML only: no JS rendering, no
  login/paywall bypass, robots.txt respected.
- domain_availability, POST /v1/domain/availability, 0.002 USDC for up
  to 12 RDAP checks (competitors: median listed 0.0095, startup domain
  check with alternatives 0.0075, clawfetch bulk 0.003, cheapest single
  0.001). Domain/name/domains modes with TLD + get/try/hq/app
  alternatives, expiry/registrar where registered. Likely-available is
  not a registration guarantee; ATLAS is not a registrar.
