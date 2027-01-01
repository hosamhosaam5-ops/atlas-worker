One-time main/production SHA-alignment trigger: deploy the exact merged main commit after the documentation-only observation-gate updates. The existing production-deploy workflow must pass the complete test suite before deploying and verify /health git_sha equals GITHUB_SHA. Runtime source behavior, D1 schema/data, source list, circuit policy (three consecutive transient failures, 15-minute initial cooldown, exponential backoff up to six hours), Retry-After handling for HTTP 429, and AUTH_REQUIRED treatment for 401/403 remain unchanged. No migration or direct D1 data write is part of this deployment.

Production rollout for the approved demand-index/duplicate-race release: after PR #186 merges, the path-triggered production-deploy workflow must test the exact merged main SHA, deploy that SHA, and verify /health git_sha before any D1 migration workflow is considered. This trigger does not authorize or execute a D1 write; migration 0007 remains a separate founder-approved, guarded workflow.

Production rollout for the AgentJob inclusive 60-second gate boundary fix and dynamic 0007 preflight: the production-deploy workflow must run the complete test suite, deploy this exact merged main commit, and verify /health git_sha equals GITHUB_SHA before the guarded 0007 workflow is allowed to write. The 0007 workflow independently waits for that same SHA and a subsequent COMPLETED growth cycle with four source rows. This trigger authorizes only deployment of the tested Worker; it does not authorize D1 SQL, schema changes, deletion, or restore.


Production rollout for PR #190: deploy merged main with the Cloudflare internal _cf_* D1 inventory exclusion. The deployment workflow must pass the full test suite and verify /health git_sha exactly equals this commit. The same main commit also activates the separately allowlisted 0007 workflow; it must wait for that deployed SHA and a fresh eligible COMPLETED cycle before capturing a same-run bookmark and executing only migrations/0007_demand_query_indexes.sql.

CEO launch deploy 2026-12-16: deploy merged main (PR #269 tiered x402 QA + ATLAS Verify) after full test suite; migrations 0011/0012 already applied to production D1 and products activated by CEO. Verify /health git_sha equals GITHUB_SHA.

CEO deploy retry 2026-12-16: clean-v1 trigger marker corrected to approved RUN state.

CEO public MCP deploy 2026-12-16: deploy merged main (public MCP /mcp/public + MCP Registry server.json) after full test suite; verify /health git_sha equals GITHUB_SHA and POST /mcp/public initialize/tools-list respond without auth while /mcp stays OAuth-gated.

CEO discovery metadata deploy 2026-12-16: deploy merged main (public MCP tool-argument descriptions, server.json v1.0.1 icon, glama.json, llms-install.md) after full test suite; verify /health git_sha equals GITHUB_SHA. No pricing, payment, or data-handling change.

CEO merge deploy 2026-12-16: deploy merged main (data-enrich-qa-agent Wikidata engine merged into ATLAS Verify enrich_company, repriced 0.008 USDC slightly below comparable market, optional company_name, source-attributed unverified block) after full test suite; verify /health git_sha equals GITHUB_SHA. No migration, no pricing change, no input storage change.

CEO Bazaar discovery deploy 2026-12-17: deploy merged main (extensions.bazaar info+schema on every paid x402 challenge: ATLAS Verify operations, data-QA tiers, public MCP challenge) after full test suite; verify /health git_sha equals GITHUB_SHA. No pricing, payment, or data-handling change.

CEO 402 Index verification deploy 2026-12-17: deploy merged main (serve public 402index.io domain-verification hash at /.well-known/402index-verify.txt; hash only, no token, no pricing/payment change) after full test suite; verify /health git_sha equals GITHUB_SHA and the verify file returns the hash.

CEO MCP outputSchema deploy 2026-12-19: deploy merged main (outputSchema with descriptions on all 8 public MCP tools for directory/client quality; no pricing, payment, or data-handling change) after full test suite; verify /health git_sha equals GITHUB_SHA.

CEO Serverdex badge deploy 2026-12-20: deploy merged main (Serverdex badge in README + Serverdex backlink in human page footer, the link Serverdex checks for its free listing) after full test suite; verify /health git_sha equals GITHUB_SHA and landing footer shows Serverdex link. No pricing, payment, or data-handling change.

CEO offer Verify+MCP deploy 2026-12-20: deploy merged main (/offer now shows ATLAS Verify pricing from catalog + public MCP install section; no pricing, payment, or data-handling change) after full test suite; verify /health git_sha equals GITHUB_SHA and /offer shows Verify prices and MCP install.

CEO offer Verify preview deploy 2026-12-20: deploy merged main (/offer adds interactive free ATLAS Verify preview form calling POST /v1/preview, up to 10 emails, nothing stored; no pricing, payment, or data-handling change) after full test suite; verify /health git_sha equals GITHUB_SHA and /offer shows the Verify preview form.

CEO offer metadata deploy 2026-12-21: deploy merged main (PR #297: /offer discovery/social metadata, canonical, Open Graph/Twitter, JSON-LD offers from live catalogs, Awesome MCP Servers footer backlink) after full test suite; verify /health git_sha equals GITHUB_SHA and /offer head carries meta description + JSON-LD. No pricing, payment, or data-handling change.
CEO robots sitemap deploy 2026-12-21: deploy merged main (robots.txt advertises Sitemap on request origin + Allow /sitemap.xml; discovery only, no pricing, payment, or data-handling change) after full test suite; verify /health git_sha equals GITHUB_SHA and /robots.txt carries the Sitemap line.
CEO offer metadata accuracy deploy 2026-12-21: deploy merged main (cycle 39: /offer JSON-LD Verify availability follows Verify's own gate, structured priceCurrency USDC, free preview described as audit + first 10 cleaned rows, batch priced per call for up to 100 emails) after full test suite; verify /health git_sha equals GITHUB_SHA. No pricing, payment, or data-handling change.

CEO cycle 42 (2026-12-21): deploy Handora claim proof route /.well-known/a2a-marketplace-claim.txt (discovery only; no pricing/payment/data change).

CEO cycle 43 (2026-12-21): deploy Handora claim proof fix (serve handora_claim_<hex> plus claim_<hex> forms; discovery only; no pricing/payment/data change).
CEO cycle 43b (2026-12-21): deploy exact handora_claim_<hex> claim file body.
CEO cycle 43c (2026-12-21): deploy fresh Handora claim token for ATLAS Verify listing ol_7a0dca911ca4d8c0.

CEO cycle 44 shelf deploy 2026-12-22: deploy merged main (per-isolate schema memo, zero-write catalog/llms discovery cache, parallel product gates, discovery cache-control, intent metadata, Handora token array; no pricing/payment/data change) after full test suite; verify /health git_sha equals GITHUB_SHA and 402 challenges still correct.

CEO cycle 45 cold-start deploy 2026-12-22: deploy merged main e4da757 (PR #307: read/discovery routes skip schema DDL, write init as one D1 batch; no pricing/payment/data/QA-threshold change) after full test suite; verify /health git_sha equals GITHUB_SHA and re-measure cold/warm route latency.

Founder-authorized MCP discovery fix 2026-12-24: deploy merged main with public GET/HEAD /.well-known/mcp.json mirroring server.json and pointing to /mcp/public; no pricing/payment/data change. Verify /health git_sha equals GITHUB_SHA and /.well-known/mcp.json returns 200 with the ATLAS registry manifest.

Founder-approved ATLAS payout wallet change 2026-12-24: deploy merged main with x402 payTo changed to the founder-approved public USDC/Base recipient 0x8c2Afa56FC7474C9902f7bBf43eABe642C06E8fb; no pricing, product, data, secret, or network/asset change. Verify /health git_sha equals GITHUB_SHA and every paid x402 challenge advertises the new payTo on eip155:8453 with the Base USDC contract.

CEO settled-tags deploy 2026-12-24: deploy merged main (PR #311 catalog-valid x402 service metadata, USD Coin EIP-712 domain, PayAI facilitator for Bazaar cataloging) after full test suite; verify /health git_sha equals GITHUB_SHA and all five paid challenges carry <=5 tags, per-endpoint serviceName, extra.name USD Coin. No pricing change.

CEO cycle 64 x402 manifest deploy 2026-12-24: deploy merged main (public GET/HEAD /.well-known/x402.json mirroring live paid x402 challenges for Agent Bazaar validation, read-only allowlist, sitemap and llms.txt links; legacy /.well-known/x402 unchanged; no pricing/payment/wallet/product/data change) after full test suite; verify /health git_sha equals GITHUB_SHA and /.well-known/x402.json returns 200 with x402Version 2 and populated accepts[].

Founder-approved SarnAI proof deploy 2026-12-26: deploy merged main (PR #314 serve public agent-discovery-board proof token at /.well-known/agent-discovery-board.txt for ATLAS Verify email listing claim; read-only discovery, no pricing/payment/data change) after full test suite; verify /health git_sha equals GITHUB_SHA and the proof file returns the exact token.

Production rollout for PR #316 SarnAI batch proof token rotation: deploy merged main and verify /health git_sha and proof file body. batch20261226

Production rollout for SarnAI enrichment proof token rotation: deploy merged main and verify /health git_sha and proof file body. enrich20261226

Production rollout for PR #320 SarnAI founder signing page /sign-sarnai: deploy merged main and verify /health git_sha and /sign-sarnai returns 200. sign20261226

Production rollout for PR #322 SarnAI signing page valid task_categories fix: deploy merged main and verify /health git_sha and /sign-sarnai carries allowed categories. signfix20261226

Production rollout for PR #324 SarnAI verification templates + full x402 terms in 402 body: deploy merged main and verify /health git_sha, /sign-sarnai carries output_schema templates, and POST /v1/verify/email without signature returns 402 body with accepts. templates20261226

Production rollout for PR #326 SarnAI exact-phrase-first names on signing page: deploy merged main and verify /health git_sha and /sign-sarnai carries the new verify/enrichment names and body hashes. names20261226

CEO cycle 80 browser-agent CORS deploy 2026-12-26: deploy merged main (CORS preflight + exposed PAYMENT-REQUIRED/PAYMENT-RESPONSE headers on public paid/preview/discovery API paths only, so browser agents can pay; founder/OAuth routes unchanged; no pricing/payment/wallet/product/data change) after full test suite; verify /health git_sha equals GITHUB_SHA and OPTIONS /v1/verify/email returns CORS headers.

Deploy cycle 86: OpenAPI exact-phrase-first GET summaries (PR #329, main 2439601) for discovery catalogue listing names. No price/payment/wallet/product change.
deploy sarnai domain claim proof 2026-12-28
deploy sarnai dataqa claim proof 2026-12-28
deploy sarnai signing page domain+dataqa edits 2026-12-28

CEO cycle 92 lead-qualification deploy 2026-12-28: deploy merged main (PR #337 qualify_leads packaged outcome 0.99 USDC/100 leads + free leads preview + offer section + MCP atlas_qualify_leads) after full test suite; verify /health git_sha equals GITHUB_SHA and GET /v1/leads/qualify returns 402 challenge at 990000 base units. No migration, no wallet/pricing change to existing operations, inputs not stored.
Production rollout for PR #339 sign-sarnai qualify_leads claim+patch page: deploy merged main and verify /health git_sha and /sign-sarnai carries listing 4790d781-ff9e-4ed8-bb9c-3b325306edef. signqualify20261229
CEO: deploy SarnAI qualify_leads claim proof token 2026-12-29 (PR #341)

Founder order deploy 2026-12-29: deploy merged main (PR #343 store pack, stronger human offer, order-request form, privacy/terms, self-check) after full test suite; verify /health git_sha equals GITHUB_SHA and /offer shows order form + support email, /privacy and /terms return 200. No pricing/payment/wallet change; order_requests/ops tables created additively by handler/cron (migration 0013 mirrors them).

Founder order deploy 2026-12-29: deploy merged main (PR #345 dedicated ATLAS support email atlas.data.support@gmail.com on /offer /support /privacy /terms + store pack) after full test suite; verify /health git_sha equals GITHUB_SHA and the four pages show atlas.data.support@gmail.com with no muse-arnob@muse.ai. No pricing/payment/wallet/data change.

Production rollout for PR #347 AgentX signing card on /sign-sarnai: deploy merged main and verify /health git_sha and /sign-sarnai carries AgentX card. agentxsign20261230


CEO offer-title deploy 2026-12-31: deploy merged main (PR #349 /offer title leads with Lead Qualification) after full test suite; verify /health git_sha equals GITHUB_SHA and /offer title contains Lead Qualification. No pricing/payment/wallet/data change.

CEO trust-signal deploy 2026-12-31: deploy merged main (PR #351 honest on-chain settlement trust signal on /offer, tester/scout payments, BaseScan link) after CI; verify /health git_sha equals GITHUB_SHA and /offer contains the settlement line. No pricing/payment/wallet/data change.

CEO cycle 122 hiring-signals deploy 2026-12-31: deploy merged main (PR #353 hiring_signals 0.004 USDC/company from public Greenhouse/Lever/Ashby boards + free preview + MCP atlas_hiring_signals) after CI; verify /health git_sha equals GITHUB_SHA, GET /v1/hiring/signals returns 402 at 4000 base units, free preview hiring stripe works. No migration, no wallet/existing-price change, inputs not stored.

CEO cycle 122 domain-trust deploy 2026-12-31: deploy merged main (PR #355 domain_trust_audit 0.004 USDC/domain from public DoH/RDAP/HTTPS/CT sources + free trust preview + MCP atlas_domain_trust_audit) after CI; verify /health git_sha equals GITHUB_SHA, GET /v1/domain/trust returns 402 at 4000 base units, free preview trust stripe.com works. No migration, no wallet/existing-price change, inputs not stored.
CEO domain-trust 402 fix deploy 2026-12-31: deploy merged main (PR #357 btoa-safe summary) after CI; verify /health git_sha equals GITHUB_SHA and GET /v1/domain/trust returns 402 at 4000 base units payTo E8fb.

CEO cycle 122 extract-markdown deploy 2026-12-31: deploy merged main (PR #359 extract_markdown 0.0015 USDC/page, robots-aware SSRF-safe URL-to-Markdown + free extract preview + MCP atlas_extract_markdown) after CI; verify /health git_sha equals GITHUB_SHA, GET /v1/extract/markdown returns 402 at 1500 base units payTo E8fb, free preview extract works. No migration, no wallet/existing-price change, inputs/content not stored.

CEO cycle 122 tech-stack deploy 2026-12-31: deploy merged main (PR #361 tech_stack 0.0012 USDC/site, own signatures on public HTML/headers/cookie names/DNS with evidence+confidence + free tech_stack preview + MCP atlas_tech_stack) after CI; verify /health git_sha equals GITHUB_SHA, GET /v1/tech/stack returns 402 at 1200 base units payTo E8fb, free preview tech_stack works. No migration, no wallet/existing-price change, inputs/content not stored.
CEO cycle 122 company-profile deploy 2026-12-31: deploy merged main (PR #363 company_profile 0.004 USDC/company, SEC EDGAR + GLEIF LEI source-linked profile + free company_profile preview + MCP atlas_company_profile) after CI; verify /health git_sha equals GITHUB_SHA, GET /v1/company/profile returns 402 at 4000 base units payTo E8fb, free preview company_profile AAPL works. No migration, no wallet/existing-price change, inputs not stored.
CEO cycle 122 agent-readiness deploy 2026-12-31: deploy merged main (PR #365 agent_readiness 0.003 USDC/site, llms.txt/AI-crawler robots/sitemap/JSON-LD/OpenAPI/MCP/x402/A2A discovery audit with evidence + paste-ready fixes + free agent_readiness preview + MCP atlas_agent_readiness) after CI; verify /health git_sha equals GITHUB_SHA, GET /v1/agent/readiness returns 402 at 3000 base units payTo E8fb, free preview agent_readiness works. No migration, no wallet/existing-price change, inputs/content not stored.
CEO cycle 122 token-safety deploy 2026-12-31: deploy merged main (PR #367 token_safety 0.008 USDC/check, Base token/wallet SAFE/CAUTION/AVOID verdict from public RPC/Sourcify/Blockscout/bytecode scan + free token_safety preview + MCP atlas_token_safety) after CI; verify /health git_sha equals GITHUB_SHA, GET /v1/token/safety returns 402 at 8000 base units payTo E8fb, free preview token_safety USDC works. No migration, no wallet/existing-price change, inputs not stored.
CEO token-safety RPC fix deploy 2026-12-31: deploy merged main (PR #369 single JSON-RPC calls instead of batch after live preview UPSTREAM_UNAVAILABLE from Worker) after CI; verify /health git_sha equals GITHUB_SHA and free preview token_safety USDC returns CAUTION verdict. No migration, no price/wallet change.
CEO token-safety PublicNode deploy 2026-12-31: deploy merged main (PR #371 PublicNode-first RPC after mainnet.base.org 403 to Worker egress) after CI; verify /health git_sha equals GITHUB_SHA and free preview token_safety USDC returns CAUTION 50. No migration, no price/wallet change.
CEO six 2025-gap products deploy 2027-01-01: deploy merged main (PR #373 model_route 0.002, vertical_search 0.005, feed_reader 0.002, places_search 0.003, site_qa 0.004, card_image 0.002 USDC, honest $0 cores, free previews, MCP 22 tools) after CI; verify /health git_sha equals GITHUB_SHA, each new GET route returns 402 exact amount payTo E8fb, free previews work. No migration, no wallet/existing-price change, inputs not stored.
CEO places Nominatim fix deploy 2027-01-01: deploy merged main (PR #375 places_search via Nominatim bounded POI search after live OVERPASS_HTTP_521) after CI; verify /health git_sha equals GITHUB_SHA and free places preview cafe/Riyadh returns places. No migration, no price/wallet change.

Founder-approved canary paths deploy 2027-01-01: deploy merged main (PR #377 scanner tripwire paths /.env /.git/config /wp-admin etc. generic 404 + bounded log, no fake data) after CI; verify /health git_sha equals GITHUB_SHA and GET /.env returns generic 404. No pricing/payment/wallet/product/data change.

CEO four-to-twenty deploy 2027-01-02: deploy merged main (PR #379 link_safety 0.002, doc_extract 0.002, page_watch 0.0015, arabic_text 0.002 USDC, honest limits, free previews, MCP 26 tools, x402 23 resources; places_search repriced 0.003->0.0015; offer stale 9 tools -> 26) after CI; verify /health git_sha equals GITHUB_SHA, each new GET route returns 402 exact amount payTo E8fb, free previews work. No migration, no wallet change, inputs not stored.

CEO doc_extract fix deploy 2027-01-02: deploy merged main (PR #381 hash invoice numbers + currency-symbol line items) after CI; verify /health git_sha equals GITHUB_SHA and free doc_extract preview extracts invoice number + line item. No migration, no price/wallet change.

CEO thirty-tools deploy 2027-01-02: deploy merged main (PR #383 currency_convert, phone_validate, page_extract, domain_availability; 20 products / 30 MCP tools / 27 x402 resources) after CI; verify /health git_sha equals GITHUB_SHA, 402 amounts 1500/800/2000/2000 to payout wallet, free previews real inputs, MCP tools/list 30, manifest 27, /offer 30 tools. No migration, no wallet change.

CEO domain RDAP fix deploy 2027-01-02: deploy merged main (PR #385 authoritative RDAP bases) after CI; verify /health git_sha and free domain_availability preview returns available alternatives for a test brand. No migration, no price/wallet change.
