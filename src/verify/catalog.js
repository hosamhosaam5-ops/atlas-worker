// ATLAS Verify product definition (CEO decision 2026-12-16): batch
// email + domain verification and public company enrichment, priced
// below market per call, paid per call in USDC on Base via x402 v2.
//
// This module is the single source of truth for the product id,
// operation prices, and discovery shapes (OpenAPI x-payment-info,
// /.well-known/x402 resources, agent-card skill, catalog/commerce
// entries, MCP payment instructions). The HTTP handler and every
// discovery surface read from here.
//
// Launch gate: defining the product here does NOT launch it. Paid
// operations run only while the products row for VERIFY_PRODUCT_ID is
// ACTIVE at the canonical price AND the paid-offer readiness gates
// pass (same pattern as the data-QA offer). The free preview works
// regardless and stores nothing.

import { BASE_USDC_CONTRACT, BASE_NETWORK, usdcToBaseUnits } from '../core/money.js';
import { VERIFY_LIMITS, VERDICT_MEANING } from './engine.js';
import { bazaarExtension } from '../core/bazaar.js';

export const VERIFY_PRODUCT_ID = 'atlas_verify_v1';
export const VERIFY_NAME = 'ATLAS Verify';
export const VERIFY_DESCRIPTION =
  'Email and domain verification plus public company enrichment for AI agents and humans: syntax, disposable/free/role classification, typo suggestions, live MX/SPF/DMARC DNS evidence, RDAP, and homepage public-source company profile with per-field provenance, plus a source-attributed unverified Wikidata block (exact-label organization match only, CEO/industry with QID/property/reference provenance; null when no unique match). No SMTP probe; catch-all is reported unknown; accept means low observed risk, not guaranteed delivery. Pay per call in USDC on Base via x402.';
// Canonical products-row price (the single-email price). The row must be
// ACTIVE at exactly this price for paid operations to run.
export const VERIFY_CANONICAL_PRICE_USDC = 0.002;

export const VERIFY_OPERATIONS = Object.freeze([
  Object.freeze({
    id: 'verify_email',
    openapi_get_summary: 'Email Verification API by ATLAS — verify one email address (0.002 USDC, x402 Base; DNS-level, no SMTP probe)',
    service_name: 'ATLAS Email Verify',
    tags: ['email-verification', 'verify-email', 'deliverability', 'mx-check', 'spf-dmarc'],
    path: '/v1/verify/email',
    method: 'POST',
    price_usdc: 0.002,
    price_source: 'X402_VERIFY_EMAIL',
    paid: true,
    summary: 'Verify one email: verdict (accept/review/reject), score, reasons, MX/SPF/DMARC evidence',
    request_example: { email: 'jane@acme.com' },
    input_schema: {
      type: 'object', required: ['email'], additionalProperties: false,
      properties: { email: { type: 'string', format: 'email', maxLength: 254, description: 'The single email address to verify (syntax, classification, MX/SPF/DMARC evidence).' } },
    },
  }),
  Object.freeze({
    id: 'verify_emails_batch',
    openapi_get_summary: 'Batch Email Verification API by ATLAS — verify up to 100 emails (0.04 USDC, x402 Base; DNS-level, no SMTP probe)',
    service_name: 'ATLAS Batch Email Verify',
    tags: ['email-verification', 'batch-email-verification', 'deliverability', 'mx-check', 'lead-verification'],
    path: '/v1/verify/emails',
    method: 'POST',
    price_usdc: 0.04,
    price_source: 'X402_VERIFY_EMAILS_BATCH',
    paid: true,
    summary: 'Verify up to 100 emails in one call (domains deduplicated; summary counts included)',
    request_example: { emails: ['jane@acme.com', 'info@acme.com', 'x@mailinator.com'] },
    input_schema: {
      type: 'object', required: ['emails'], additionalProperties: false,
      properties: {
        emails: {
          type: 'array', minItems: 1, maxItems: VERIFY_LIMITS.batch_max_emails,
          items: { type: 'string', maxLength: 254, description: 'One email address to verify.' },
          description: 'Up to 100 email addresses to verify in one call; domains are deduplicated.',
        },
      },
    },
  }),
  Object.freeze({
    id: 'verify_domain',
    openapi_get_summary: 'Domain Verification API by ATLAS — MX/SPF/DMARC/RDAP mail-auth profile (0.002 USDC, x402 Base)',
    service_name: 'ATLAS Domain Verify',
    tags: ['domain-verification', 'dns', 'mx-check', 'spf-dmarc', 'rdap'],
    path: '/v1/verify/domain',
    method: 'POST',
    price_usdc: 0.002,
    price_source: 'X402_VERIFY_DOMAIN',
    paid: true,
    summary: 'Domain mail-auth profile: MX, SPF, DMARC, A/AAAA, RDAP registration age/registrar, risk flags',
    request_example: { domain: 'acme.com' },
    input_schema: {
      type: 'object', required: ['domain'], additionalProperties: false,
      properties: { domain: { type: 'string', maxLength: 253, examples: ['acme.com'], description: 'Domain name to profile (e.g. acme.com), without scheme or path.' } },
    },
  }),
  Object.freeze({
    id: 'enrich_company',
    openapi_get_summary: 'Company Enrichment API by ATLAS — enrich company data by domain (0.008 USDC, x402 Base; public sources, unverified Wikidata block)',
    service_name: 'ATLAS Company Enrichment',
    tags: ['company-enrichment', 'lead-enrichment', 'company-research', 'domain-enrichment', 'firmographics'],
    path: '/v1/enrich/company',
    method: 'POST',
    price_usdc: 0.008,
    price_source: 'X402_ENRICH_COMPANY',
    paid: true,
    summary: 'Public-source company profile for a domain (homepage + DNS + RDAP) with per-field provenance and honest nulls, plus source-attributed unverified Wikidata block (exact-label match only; optional company_name)',
    request_example: { domain: 'acme.com' },
    input_schema: {
      type: 'object', required: ['domain'], additionalProperties: false,
      properties: {
        domain: { type: 'string', maxLength: 253, examples: ['acme.com'], description: 'Company domain to enrich from public sources (e.g. acme.com), without scheme or path.' },
        company_name: { type: 'string', maxLength: 200, examples: ['Acme Inc'], description: 'Optional company name (max 200 chars) for the source-attributed unverified Wikidata exact-label lookup; when omitted, the homepage-extracted company name is used. Malformed values are refused before settlement.' },
      },
    },
  }),
  Object.freeze({
    id: 'qualify_leads',
    openapi_get_summary: 'Lead List Qualification API by ATLAS — qualified, enriched, segmented lead list with ready-to-import CSV, up to 100 leads (0.99 USDC, x402 Base)',
    service_name: 'ATLAS Lead Qualification',
    tags: ['lead-qualification', 'lead-list-cleaning', 'email-list-cleaning', 'lead-enrichment', 'list-segmentation'],
    path: '/v1/leads/qualify',
    method: 'POST',
    price_usdc: 0.99,
    price_source: 'X402_QUALIFY_LEADS',
    paid: true,
    summary: 'Packaged outcome for humans and agents: up to 100 leads verified, deduplicated, segmented ready/review/suppress, enriched with the public company profile per domain (up to 20 domains), returned as structured rows plus a ready-to-import CSV. No SMTP probe; accept = low observed risk, not guaranteed delivery',
    request_example: { leads: [{ email: 'jane@acme.com', name: 'Jane', company_name: 'Acme' }, { email: 'info@acme.com' }] },
    input_schema: {
      type: 'object', required: ['leads'], additionalProperties: false,
      properties: {
        leads: {
          type: 'array', minItems: 1, maxItems: 100,
          items: {
            type: 'object', required: ['email'], additionalProperties: false,
            description: 'One lead: email required, name and company_name optional.',
            properties: {
              email: { type: 'string', maxLength: 254, description: 'Lead email address (only required field).' },
              name: { type: 'string', maxLength: 200, description: 'Optional lead name, carried into the qualified CSV.' },
              company_name: { type: 'string', maxLength: 200, description: 'Optional company name for the source-attributed unverified Wikidata exact-label lookup.' },
            },
          },
          description: 'Up to 100 leads. A bare email string is also accepted per item. Invalid addresses inside the list are verdicts (suppress segment), not errors.',
        },
      },
    },
  }),
  Object.freeze({
    id: 'hiring_signals',
    openapi_get_summary: 'Company Hiring Signals API by ATLAS — open roles from public Greenhouse/Lever/Ashby boards (0.004 USDC, x402 Base)',
    service_name: 'ATLAS Hiring Signals',
    tags: ['hiring-signals', 'job-board', 'intent-data', 'lead-generation', 'ats'],
    path: '/v1/hiring/signals',
    method: 'POST',
    price_usdc: 0.004,
    price_source: 'X402_HIRING_SIGNALS',
    paid: true,
    summary: 'Hiring signal for one company from its public Greenhouse/Lever/Ashby board: open-role count, departments, seniority mix, top locations, remote share, 30/90-day posting velocity, and up to 20 newest roles with source URLs. Honest not_found when no public board exists on those three ATS; no scraping, no personal data',
    request_example: { company: 'stripe' },
    input_schema: {
      type: 'object', additionalProperties: false,
      properties: {
        company: { type: 'string', maxLength: 64, examples: ['stripe'], description: 'Public ATS board slug (e.g. stripe for boards.greenhouse.io/stripe). Send company or domain.' },
        domain: { type: 'string', maxLength: 253, examples: ['stripe.com'], description: 'Company domain; the board slug is derived from its first label. Send company or domain.' },
        ats: { type: 'string', enum: ['greenhouse', 'lever', 'ashby'], description: 'Optional: check only this ATS instead of all three.' },
      },
    },
  }),
  Object.freeze({
    id: 'domain_trust_audit',
    openapi_get_summary: 'Domain Trust Audit API by ATLAS — SPF/DMARC/DKIM/MX/TLS/headers/RDAP posture score with fixes (0.004 USDC, x402 Base)',
    service_name: 'ATLAS Domain Trust Audit',
    tags: ['domain-trust', 'email-authentication', 'spf-dmarc-dkim', 'dns-audit', 'tls-check'],
    path: '/v1/domain/trust',
    method: 'POST',
    price_usdc: 0.004,
    price_source: 'X402_DOMAIN_TRUST_AUDIT',
    paid: true,
    summary: 'One-call domain/email-auth trust audit from public sources: MX, SPF policy, DMARC policy, DKIM common selectors, HTTPS + HTTP redirect, security headers, CT-log certificate expiry, RDAP age/registrar - 0-100 score with per-check evidence and plain fix recommendations. Unknown lookups excluded from score, never invented; posture check, not a deliverability guarantee',
    request_example: { domain: 'acme.com' },
    input_schema: {
      type: 'object', required: ['domain'], additionalProperties: false,
      properties: { domain: { type: 'string', maxLength: 253, examples: ['acme.com'], description: 'Domain to audit (e.g. acme.com), without scheme or path.' } },
    },
  }),
  Object.freeze({
    id: 'extract_markdown',
    openapi_get_summary: 'URL to Markdown API by ATLAS - extract clean Markdown from one public page (0.0015 USDC, x402 Base; robots-aware, SSRF-safe, failed reads free)',
    service_name: 'ATLAS Page Extract',
    tags: ['url-to-markdown', 'web-extraction', 'page-reader', 'rag', 'markdown'],
    path: '/v1/extract/markdown',
    method: 'POST',
    price_usdc: 0.0015,
    price_source: 'X402_EXTRACT_MARKDOWN',
    paid: true,
    summary: 'Extract the main content of one public URL as clean Markdown: title, headings, paragraphs, lists, links (absolute), basic tables, metadata (author/date/language/canonical when present), word and link counts, source and final URL. robots.txt honoured, SSRF-guarded redirects, no login/paywall bypass, no JavaScript rendering; failed, blocked, robots-disallowed, or empty reads are refused before settlement and never charged',
    request_example: { url: 'https://example.org/article' },
    input_schema: {
      type: 'object', required: ['url'], additionalProperties: false,
      properties: { url: { type: 'string', format: 'uri', maxLength: 2048, examples: ['https://example.org/article'], description: 'One public http/https URL (ports 80/443, no credentials). Private/loopback/metadata hosts are blocked; robots.txt is honoured.' } },
    },
  }),
  Object.freeze({
    id: 'tech_stack',
    openapi_get_summary: 'Website Tech Stack Detection API by ATLAS - detect Shopify/WordPress/Stripe/analytics/frameworks with evidence (0.0012 USDC, x402 Base; failed reads free)',
    service_name: 'ATLAS Tech Stack',
    tags: ['tech-stack-detection', 'website-technology', 'shopify-detection', 'wordpress-detection', 'lead-qualification'],
    path: '/v1/tech/stack',
    method: 'POST',
    price_usdc: 0.0012,
    price_source: 'X402_TECH_STACK',
    paid: true,
    summary: 'Detect the technologies one public site visibly uses from its public HTML, response headers, cookie names, and public DNS: ecommerce/CMS (Shopify, WordPress, WooCommerce, Webflow, Wix), payments (Stripe, PayPal), analytics/marketing (Google Analytics, GTM, Meta Pixel, HubSpot, Intercom), frameworks (Next.js, React, Vue, Angular), Tailwind/Bootstrap, CDN/hosting (Cloudflare, Vercel, Netlify), and email/DNS providers. Own signature rules; every detection carries evidence snippets and a confidence score, never guessed; a successful read with zero matches is an honest empty result. robots.txt honoured, SSRF-guarded, no JavaScript rendering; failed, blocked, or robots-disallowed reads are refused before settlement and never charged',
    request_example: { domain: 'acme.com' },
    input_schema: {
      type: 'object', additionalProperties: false,
      properties: {
        url: { type: 'string', format: 'uri', maxLength: 2048, examples: ['https://acme.com'], description: 'One public http/https site URL (ports 80/443, no credentials). Send url or domain, not both. Private/loopback/metadata hosts are blocked; robots.txt is honoured.' },
        domain: { type: 'string', maxLength: 253, examples: ['acme.com'], description: 'Site domain (e.g. acme.com); https://<domain>/ is inspected. Send url or domain, not both.' },
      },
    },
  }),
  Object.freeze({
    id: 'company_profile',
    openapi_get_summary: 'Verified Company Profile API by ATLAS - SEC EDGAR + GLEIF LEI registry profile, every field source-linked (0.004 USDC, x402 Base; not-found/ambiguous free)',
    service_name: 'ATLAS Company Profile',
    tags: ['company-profile', 'company-enrichment', 'sec-edgar', 'lei', 'firmographics'],
    path: '/v1/company/profile',
    method: 'POST',
    price_usdc: 0.004,
    price_source: 'X402_COMPANY_PROFILE',
    paid: true,
    summary: 'Verified company profile for one company from public registries only (SEC EDGAR submissions + GLEIF LEI records): legal name, tickers/exchanges, CIK, LEI + registration/entity status, jurisdiction and state of incorporation, headquarters and legal address (company-level only, no personal data), SIC/industry, incorporation and LEI registration dates, former names, website when the source publishes it, and latest filing dates/types - every field with source, source URL, and fetched_at, honest nulls, plus a source-attributed unverified Wikidata block on exact-label match. Send company_name and/or domain, ticker, or LEI. Honest not_found/ambiguous with candidates when no unique registry match exists; those reads run before settlement and are never charged. Coverage strongest for US-listed and LEI-registered companies',
    request_example: { ticker: 'AAPL' },
    input_schema: {
      type: 'object', additionalProperties: false,
      properties: {
        company_name: { type: 'string', maxLength: 200, examples: ['Apple Inc.'], description: 'Company legal or common name; exact registry-name match only (legal suffixes ignored). Send at least one of company_name, domain, ticker, lei.' },
        domain: { type: 'string', maxLength: 253, examples: ['apple.com'], description: 'Company domain; alone, the public homepage name is matched against the registries, and an SEC website mismatch returns ambiguous.' },
        ticker: { type: 'string', maxLength: 12, examples: ['AAPL'], description: 'US-listed ticker symbol (class shares with dot or dash, e.g. BRK-B).' },
        lei: { type: 'string', maxLength: 20, examples: ['HWUPKR0MPOU8FGXBT394'], description: '20-character Legal Entity Identifier (ISO 17442 checksum validated).' },
      },
    },
  }),
  Object.freeze({
    id: 'agent_readiness',
    openapi_get_summary: 'Agent Readiness Audit API by ATLAS - llms.txt, AI crawlers, MCP/x402/OpenAPI/A2A discovery, schema score with paste-ready fixes (0.003 USDC, x402 Base; unreadable sites free)',
    service_name: 'ATLAS Agent Readiness',
    tags: ['agent-readiness', 'geo-audit', 'llms-txt', 'ai-crawlers', 'mcp-discovery'],
    path: '/v1/agent/readiness',
    method: 'POST',
    price_usdc: 0.003,
    price_source: 'X402_AGENT_READINESS',
    paid: true,
    summary: 'Agent-readiness / GEO audit of one public site from public signals only: llms.txt presence and validity, robots.txt rules for 10 AI crawlers (GPTBot, OAI-SearchBot, ChatGPT-User, ClaudeBot, PerplexityBot, Google-Extended, CCBot, Applebot-Extended, Meta-ExternalAgent, Amazonbot), sitemap, structured data JSON-LD/schema types, OpenAPI discovery, MCP discovery (.well-known/mcp), x402 discovery (.well-known/x402), A2A agent card (.well-known/agent-card.json), meta description/Open Graph, canonical, and HTTPS - 0-100 score with per-check evidence and prioritized paste-ready fixes. Unreadable checks are unknown and excluded from the score, never invented; a site that cannot be read at all runs before settlement and is never charged. Measures published discovery signals only: no ranking, citation, traffic, or revenue promise. Send url or domain',
    request_example: { domain: 'acme.com' },
    input_schema: {
      type: 'object', additionalProperties: false,
      properties: {
        url: { type: 'string', format: 'uri', maxLength: 2048, examples: ['https://acme.com'], description: 'One public http/https site URL (ports 80/443, no credentials). Send url or domain, not both. Private/loopback/metadata hosts are blocked; robots.txt is honoured for the homepage fetch.' },
        domain: { type: 'string', maxLength: 253, examples: ['acme.com'], description: 'Site domain (e.g. acme.com); https://<domain>/ is audited. Send url or domain, not both.' },
      },
    },
  }),
  Object.freeze({
    id: 'token_safety',
    openapi_get_summary: 'Token Safety Check API by ATLAS - Base token and wallet pre-trade verdict SAFE/CAUTION/AVOID with evidence (0.008 USDC, x402 Base; invalid reads free)',
    service_name: 'ATLAS Token Safety',
    tags: ['token-safety', 'wallet-check', 'base', 'defi-risk', 'contract-audit'],
    path: '/v1/token/safety',
    method: 'POST',
    price_usdc: 0.008,
    price_source: 'X402_TOKEN_SAFETY',
    paid: true,
    summary: 'Pre-trade safety check for one Base token contract and/or wallet address from public data only: ERC-20 name/symbol/decimals/totalSupply, owner and renounce state, EIP-1967 and custom proxy detection with implementation address, bytecode selector scan for mint, pause, blacklist, fee/limit setters, proxy upgrade and withdraw/rescue functions, paused state, source verification via Sourcify and Blockscout, and holder concentration when a public no-key API answers (otherwise honest unknown; liquidity not measured). Wallet mode reports EOA vs contract, transaction count, and ETH/USDC balances. Returns SAFE/CAUTION/AVOID heuristic verdict with score, reasons, and per-check evidence. Not financial advice and never a safety guarantee; a centrally controlled token scores CAUTION even when well known. Invalid addresses, non-contract token addresses, and failed upstream reads run before settlement and are never charged',
    request_example: { token_address: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913' },
    input_schema: {
      type: 'object', additionalProperties: false,
      properties: {
        token_address: { type: 'string', maxLength: 42, examples: ['0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913'], description: 'Base token contract address (0x + 40 hex). Send token_address and/or wallet_address.' },
        wallet_address: { type: 'string', maxLength: 42, description: 'Base wallet address (0x + 40 hex) for EOA/contract, tx count, ETH/USDC balance, and token balance when token_address is also sent.' },
        address: { type: 'string', maxLength: 42, description: 'Alias for token_address (default) or wallet_address with kind. Do not combine with token_address/wallet_address.' },
        kind: { type: 'string', enum: ['token', 'wallet'], description: 'With address only: treat address as token (default) or wallet.' },
      },
    },
  }),

  Object.freeze({
    id: 'model_route',
    openapi_get_summary: 'LLM Model Routing API by ATLAS - cheapest-fit model by task, context, and token volume from public list prices (0.002 USDC, x402 Base; routing intelligence, not inference)',
    service_name: 'ATLAS Model Route',
    tags: ['llm-routing', 'model-pricing', 'ai-cost', 'model-selection', 'token-cost'],
    path: '/v1/model/route',
    method: 'POST',
    price_usdc: 0.002,
    price_source: 'X402_MODEL_ROUTE',
    paid: true,
    summary: 'Cheapest-fit LLM recommendation from a curated public list-price table: send task (reasoning/coding/chat/extraction/classification), context need, tokens per call and calls per month; returns ranked models with estimated per-call and monthly cost and provider source URLs. Routing intelligence only: ATLAS does not run inference, proxy requests, or hold provider keys. Prices indicative as of the returned as_of date; verify before committing spend',
    request_example: { task: 'extraction', input_tokens_per_call: 4000, output_tokens_per_call: 500, calls_per_month: 10000 },
    input_schema: {
      type: 'object', additionalProperties: false,
      properties: {
        task: { type: 'string', enum: ['reasoning', 'coding', 'chat', 'extraction', 'classification'], description: 'Workload type. Default chat.' },
        min_context_tokens: { type: 'number', description: 'Minimum context window required.' },
        input_tokens_per_call: { type: 'number', description: 'Average input tokens per call. Default 2000.' },
        output_tokens_per_call: { type: 'number', description: 'Average output tokens per call. Default 500.' },
        calls_per_month: { type: 'number', description: 'Calls per month for the monthly estimate. Default 1000.' },
        max_cost_per_call_usd: { type: 'number', description: 'Optional per-call budget ceiling in USD.' },
        tier: { type: 'string', enum: ['budget', 'mid', 'frontier', 'reasoning'], description: 'Optional tier filter.' },
      },
    },
  }),
  Object.freeze({
    id: 'vertical_search',
    openapi_get_summary: 'Vertical Search API by ATLAS - SEC EDGAR full-text filings and Common Crawl capture lookup (0.005 USDC, x402 Base; public indexes, not general web search)',
    service_name: 'ATLAS Vertical Search',
    tags: ['sec-search', 'edgar', 'common-crawl', 'filing-search', 'vertical-search'],
    path: '/v1/search/vertical',
    method: 'POST',
    price_usdc: 0.005,
    price_source: 'X402_VERTICAL_SEARCH',
    paid: true,
    summary: 'Search public vertical indexes only: SEC EDGAR full-text filing search (query, optional form type like 10-K, up to 25 results with filing URLs) or Common Crawl capture lookup by domain/keyword. ATLAS has no general web index; this is not a Google/Bing/Tavily replacement. Failed upstream reads run before settlement and are never charged',
    request_example: { query: 'artificial intelligence', source: 'sec', form: '10-K', limit: 10 },
    input_schema: {
      type: 'object', required: ['query'], additionalProperties: false,
      properties: {
        query: { type: 'string', maxLength: 200, description: 'Search phrase (SEC) or domain/keyword (Common Crawl).' },
        source: { type: 'string', enum: ['sec', 'commoncrawl'], description: 'Public index to search. Default sec.' },
        form: { type: 'string', maxLength: 12, examples: ['10-K'], description: 'Optional SEC form type filter.' },
        limit: { type: 'integer', minimum: 1, maximum: 25, description: 'Max results. Default 10.' },
      },
    },
  }),
  Object.freeze({
    id: 'feed_reader',
    openapi_get_summary: 'RSS Atom Feed Reader API by ATLAS - structured items from one public syndication feed (0.002 USDC, x402 Base; no platform scraping)',
    service_name: 'ATLAS Feed Reader',
    tags: ['rss-reader', 'atom-feed', 'feed-parser', 'syndication', 'news-feed'],
    path: '/v1/feed/read',
    method: 'POST',
    price_usdc: 0.002,
    price_source: 'X402_FEED_READER',
    paid: true,
    summary: 'Read one public RSS/Atom feed the caller supplies and return structured items (title, link, published date, author, summary) up to 50. SSRF-guarded redirects, size/time caps. ATLAS does not scrape social platforms or bypass logins/paywalls; a non-feed, empty, or unreachable URL runs before settlement and is never charged',
    request_example: { feed_url: 'https://example.com/feed.xml', limit: 20 },
    input_schema: {
      type: 'object', required: ['feed_url'], additionalProperties: false,
      properties: {
        feed_url: { type: 'string', format: 'uri', maxLength: 2048, description: 'One public RSS/Atom feed URL (ports 80/443, no credentials).' },
        limit: { type: 'integer', minimum: 1, maximum: 50, description: 'Max items. Default 20.' },
      },
    },
  }),
  Object.freeze({
    id: 'places_search',
    openapi_get_summary: 'Local Places Search API by ATLAS - restaurants, cafes, pharmacies and more from public OpenStreetMap data (0.0015 USDC, x402 Base)',
    service_name: 'ATLAS Places',
    tags: ['places-search', 'local-business', 'openstreetmap', 'poi', 'maps-data'],
    path: '/v1/places/search',
    method: 'POST',
    price_usdc: 0.0015,
    price_source: 'X402_PLACES_SEARCH',
    paid: true,
    summary: 'Local places by category and area (or lat/lon + radius) from public OpenStreetMap data via Nominatim: name, coordinates, address, opening hours, website, cuisine where mapped, with OSM attribution. Coverage depends on local mapping; missing data is unknown, never invented. Failed upstream reads run before settlement and are never charged',
    request_example: { category: 'restaurant', area: 'Riyadh', radius_m: 3000, limit: 20 },
    input_schema: {
      type: 'object', required: ['category'], additionalProperties: false,
      properties: {
        category: { type: 'string', enum: ['restaurant', 'cafe', 'fast_food', 'pharmacy', 'hospital', 'school', 'hotel', 'supermarket', 'bakery', 'gym', 'bank', 'fuel'], description: 'Place category.' },
        area: { type: 'string', maxLength: 120, examples: ['Riyadh'], description: 'Area name to geocode via OpenStreetMap. Send area or lat/lon.' },
        lat: { type: 'number', description: 'Center latitude. Send with lon.' },
        lon: { type: 'number', description: 'Center longitude. Send with lat.' },
        radius_m: { type: 'number', minimum: 100, maximum: 20000, description: 'Search radius in meters. Default 3000.' },
        limit: { type: 'integer', minimum: 1, maximum: 50, description: 'Max places. Default 20.' },
      },
    },
  }),
  Object.freeze({
    id: 'site_qa',
    openapi_get_summary: 'Website QA Audit API by ATLAS - headers, meta, headings, alt text, broken-link sample, page weight score (0.004 USDC, x402 Base; fetch-based, not a cloud browser)',
    service_name: 'ATLAS Site QA',
    tags: ['website-qa', 'site-audit', 'broken-links', 'accessibility-check', 'seo-audit'],
    path: '/v1/site/qa',
    method: 'POST',
    price_usdc: 0.004,
    price_source: 'X402_SITE_QA',
    paid: true,
    summary: 'Fetch-based QA audit of one public page: HTTPS/redirects, security headers, title/meta description, html lang, viewport, single-h1 structure, image alt coverage, page weight, compression, plus a same-origin link sample (up to 10) checked for broken status - 0-100 score with per-check evidence and fixes. No browser, no JavaScript rendering, no code execution; unreadable or robots-disallowed sites run before settlement and are never charged. Send url or domain',
    request_example: { domain: 'acme.com' },
    input_schema: {
      type: 'object', additionalProperties: false,
      properties: {
        url: { type: 'string', format: 'uri', maxLength: 2048, description: 'One public http/https page URL. Send url or domain, not both.' },
        domain: { type: 'string', maxLength: 253, examples: ['acme.com'], description: 'Site domain; https://<domain>/ is audited. Send url or domain, not both.' },
      },
    },
  }),
  Object.freeze({
    id: 'card_image',
    openapi_get_summary: 'OG Card and Chart Image API by ATLAS - programmatic SVG social cards and bar charts from parameters (0.002 USDC, x402 Base; template image, not AI generation)',
    service_name: 'ATLAS Card Image',
    tags: ['og-image', 'social-card', 'chart-image', 'svg-generator', 'share-image'],
    path: '/v1/image/card',
    method: 'POST',
    price_usdc: 0.002,
    price_source: 'X402_CARD_IMAGE',
    paid: true,
    summary: 'Deterministic programmatic template image as 1200x630 SVG plus base64 data URI: OG/social card, quote card, or bar chart from 2-12 data points, with caller title/subtitle/brand and hex colors. ATLAS does not run AI image/video/voice generation models and includes no stock imagery; text is XML-escaped, system font stack only',
    request_example: { template: 'og', title: 'Ship faster with ATLAS', subtitle: 'Pay-per-call APIs for agents', brand: 'ATLAS' },
    input_schema: {
      type: 'object', required: ['title'], additionalProperties: false,
      properties: {
        template: { type: 'string', enum: ['og', 'chart', 'quote'], description: 'Template. Default og. Chart requires data.' },
        title: { type: 'string', maxLength: 120, description: 'Card title (wrapped automatically).' },
        subtitle: { type: 'string', maxLength: 160, description: 'Optional subtitle (og/quote).' },
        brand: { type: 'string', maxLength: 160, description: 'Optional brand line at top.' },
        background: { type: 'string', pattern: '^#[0-9a-fA-F]{6}$', description: 'Background hex color. Default #0f172a.' },
        foreground: { type: 'string', pattern: '^#[0-9a-fA-F]{6}$', description: 'Text hex color. Default #f8fafc.' },
        accent: { type: 'string', pattern: '^#[0-9a-fA-F]{6}$', description: 'Accent hex color. Default #38bdf8.' },
        data: { type: 'array', minItems: 2, maxItems: 12, items: { type: 'object', required: ['label', 'value'], additionalProperties: false, description: 'One chart data point: label and non-negative value.', properties: { label: { type: 'string', maxLength: 24, description: 'Bar label.' }, value: { type: 'number', minimum: 0, description: 'Bar value.' } } }, description: 'Chart data points (chart template only).' },
      },
    },
  }),
  Object.freeze({
    id: 'link_safety',
    openapi_get_summary: 'Link Safety Check API by ATLAS - phishing heuristics, redirect trace, domain age and download-type verdict before opening a URL (0.002 USDC, x402 Base; heuristic, not a malware scan)',
    service_name: 'ATLAS Link Safety',
    tags: ['url-safety', 'phishing-check', 'link-checker', 'scam-detection', 'security'],
    path: '/v1/link/safety',
    method: 'POST',
    price_usdc: 0.002,
    price_source: 'X402_LINK_SAFETY',
    paid: true,
    summary: 'Screen one public URL before your agent or user opens it: safe/caution/avoid verdict with 0-100 risk score and named evidence - HTTPS, IP-literal host, punycode, shortener, deep subdomains, suspicious TLD, brand lookalike, embedded credentials, download file type, RDAP domain age, and a manual redirect trace (up to 5 hops, cross-host flagged, body never downloaded). Heuristic signals only: no malware scan and no blocklist guarantee; a safe verdict is low observed risk, not a guarantee. Inputs are not stored',
    request_example: { url: 'https://example.com/login' },
    input_schema: {
      type: 'object', required: ['url'], additionalProperties: false,
      properties: {
        url: { type: 'string', format: 'uri', maxLength: 2048, description: 'One public http/https URL to screen before opening.' },
      },
    },
  }),
  Object.freeze({
    id: 'doc_extract',
    openapi_get_summary: 'Document to Structured JSON API by ATLAS - invoice, receipt and statement text to fields, line items and totals with confidence (0.002 USDC, x402 Base; deterministic text parsing, no OCR)',
    service_name: 'ATLAS Doc Extract',
    tags: ['invoice-extraction', 'document-parsing', 'structured-data', 'receipt-parser', 'statement'],
    path: '/v1/doc/extract',
    method: 'POST',
    price_usdc: 0.002,
    price_source: 'X402_DOC_EXTRACT',
    paid: true,
    summary: 'Turn invoice, receipt, or statement TEXT (English or Arabic labels, up to 20,000 chars) or one public text/HTML URL into structured JSON: vendor, document number, dates, currency, subtotal, tax/VAT, discount, total, IBAN (mod-97 validated), email, phone, and up to 50 line items - every field with confidence and matched evidence, plus a totals consistency check and ambiguity warnings. Deterministic parsing: no OCR for scanned images and no LLM; verify amounts before paying. Unreadable URLs run before settlement and are never charged. Inputs are not stored',
    request_example: { text: 'INVOICE #1042\nAcme Corp\nWidget 2 x $5.00 = $10.00\nVAT 15% $1.50\nTotal due $11.50', kind: 'invoice' },
    input_schema: {
      type: 'object', additionalProperties: false,
      properties: {
        text: { type: 'string', maxLength: 20000, description: 'Document text (invoice/receipt/statement). Send text or url, not both.' },
        url: { type: 'string', format: 'uri', maxLength: 2048, description: 'One public http/https text or HTML page URL. Send text or url, not both.' },
        kind: { type: 'string', enum: ['invoice', 'receipt', 'statement', 'contract', 'auto'], description: 'Document kind hint. Default auto.' },
      },
    },
  }),
  Object.freeze({
    id: 'page_watch',
    openapi_get_summary: 'Page and Price Change Check API by ATLAS - content hash, extracted prices and line diff against your baseline (0.0015 USDC, x402 Base; caller-held baseline, no push)',
    service_name: 'ATLAS Page Watch',
    tags: ['change-monitoring', 'price-watch', 'page-diff', 'competitor-monitoring', 'hash-check'],
    path: '/v1/page/watch',
    method: 'POST',
    price_usdc: 0.0015,
    price_source: 'X402_PAGE_WATCH',
    paid: true,
    summary: 'Check whether one public page changed since your last call: returns title, SHA-256 content hash of the normalized text, extracted prices (up to 30), optional keyword presence, and - when you send previous_hash or previous_text - changed true/false with an added/removed line diff summary. Caller-held baseline: ATLAS stores nothing, keeps no watch list, and sends no push/webhook alerts; poll by calling again. Robots respected, no JavaScript rendering; unreadable pages run before settlement and are never charged',
    request_example: { url: 'https://example.com/pricing', previous_hash: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855' },
    input_schema: {
      type: 'object', required: ['url'], additionalProperties: false,
      properties: {
        url: { type: 'string', format: 'uri', maxLength: 2048, description: 'One public http/https page URL to check.' },
        previous_hash: { type: 'string', pattern: '^[0-9a-fA-F]{64}$', description: 'SHA-256 content_hash from your previous call; omit for baseline mode.' },
        previous_text: { type: 'string', maxLength: 20000, description: 'Previous normalized text for a line-level diff summary.' },
        keyword: { type: 'string', maxLength: 120, description: 'Optional keyword to test presence for (e.g. in stock).' },
      },
    },
  }),
  Object.freeze({
    id: 'arabic_text',
    openapi_get_summary: 'Arabic Text Summary and Classification API by ATLAS - extractive summary, category, sentiment and keywords for Arabic text (0.002 USDC, x402 Base; rule-based, not LLM generation)',
    service_name: 'ATLAS Arabic Text',
    tags: ['arabic-nlp', 'arabic-summary', 'text-classification', 'sentiment', 'arabic'],
    path: '/v1/arabic/text',
    method: 'POST',
    price_usdc: 0.002,
    price_source: 'X402_ARABIC_TEXT',
    paid: true,
    summary: 'Analyze Arabic text (50-20,000 chars) in one call: extractive summary of verbatim source sentences ranked by term frequency and position, top keywords, category classification (technology, business, sports, health, education, politics, culture, religion, weather, real estate) with scores, and lexicon sentiment with matched words, plus reading stats. Extractive and rule-based: sentences are copied unchanged, no LLM generation or translation. Non-Arabic text is refused before settlement and never charged. Inputs are not stored',
    request_example: { text: '<Arabic text, 50-20000 chars>', max_sentences: 2 },
    input_schema: {
      type: 'object', required: ['text'], additionalProperties: false,
      properties: {
        text: { type: 'string', minLength: 50, maxLength: 20000, description: 'Arabic text to summarize and classify.' },
        max_sentences: { type: 'integer', minimum: 1, maximum: 10, description: 'Summary sentences to return. Default 3.' },
      },
    },
  }),
  Object.freeze({
    id: 'currency_convert',
    openapi_get_summary: 'Currency Conversion and Exchange Rates API by ATLAS - convert an amount or get a rates table incl SAR/AED/KWD at daily reference rates (0.0015 USDC, x402 Base; reference rates, not trading quotes)',
    service_name: 'ATLAS Currency Convert',
    tags: ['currency', 'exchange-rate', 'fx', 'money', 'conversion'],
    path: '/v1/currency/convert',
    method: 'POST',
    price_usdc: 0.0015,
    price_source: 'X402_CURRENCY_CONVERT',
    paid: true,
    summary: 'Convert an amount between two currencies (USD, EUR, GBP, SAR, AED, KWD, QAR, EGP, TRY, INR and 30+ more) or fetch a rates table for one base currency, from free daily reference-rate sources with the as-of timestamp and source named in every answer. Daily reference rates, not live trading quotes: spreads and fees are not included. A failed rate read runs before settlement and is never charged. Inputs are not stored',
    request_example: { from: 'USD', to: 'SAR', amount: 100 },
    input_schema: {
      type: 'object', additionalProperties: false,
      properties: {
        from: { type: 'string', pattern: '^[A-Za-z]{3}$', description: 'Source currency code for convert mode, e.g. USD.' },
        to: { type: 'string', pattern: '^[A-Za-z]{3}$', description: 'Target currency code for convert mode, e.g. SAR.' },
        amount: { type: 'number', exclusiveMinimum: 0, maximum: 1000000000000, description: 'Amount to convert. Default 1.' },
        base: { type: 'string', pattern: '^[A-Za-z]{3}$', description: 'Base currency for rates-table mode instead of from/to.' },
        symbols: { type: 'array', maxItems: 20, items: { type: 'string', pattern: '^[A-Za-z]{3}$', description: 'One currency code, e.g. EUR.' }, description: 'Currencies to include in rates-table mode.' },
      },
    },
  }),
  Object.freeze({
    id: 'phone_validate',
    openapi_get_summary: 'International Phone Number Validation API by ATLAS - valid/format/country/line type/original carrier prefix for up to 20 numbers (0.0008 USDC, x402 Base; numbering-plan check, no HLR, no owner data)',
    service_name: 'ATLAS Phone Validate',
    tags: ['phone-validation', 'phone-number', 'e164', 'carrier', 'line-type'],
    path: '/v1/phone/validate',
    method: 'POST',
    price_usdc: 0.0008,
    price_source: 'X402_PHONE_VALIDATE',
    paid: true,
    summary: 'Validate one international phone number or a batch of up to 20 in one call: valid/possible, E.164 and national/international formats, country, line type (mobile/fixed/toll-free/unknown) and original carrier prefix allocation where public numbering data supports it (Saudi, UAE, Egypt, Jordan and more). Numbering-plan validation only: no live HLR or reachability check, no owner identity, and carrier does not reflect number porting. Numbers are masked in the answer and never stored',
    request_example: { phone: '+966501234567' },
    input_schema: {
      type: 'object', additionalProperties: false,
      properties: {
        phone: { type: 'string', maxLength: 32, description: 'One phone number, international format preferred, e.g. +966501234567.' },
        phones: { type: 'array', maxItems: 20, items: { type: 'string', maxLength: 32, description: 'One phone number, international format preferred.' }, description: 'Batch of up to 20 phone numbers in one call.' },
        default_country: { type: 'string', pattern: '^[A-Za-z]{2}$', description: 'ISO country for national-format numbers, e.g. SA.' },
      },
    },
  }),
  Object.freeze({
    id: 'page_extract',
    openapi_get_summary: 'Structured Page Extraction API by ATLAS - products, prices and publicly published contacts from one public page to JSON (0.002 USDC, x402 Base; deterministic, robots respected, no JS rendering)',
    service_name: 'ATLAS Structured Extract',
    tags: ['structured-extraction', 'product-data', 'price-extraction', 'contacts', 'json-ld'],
    path: '/v1/page/extract',
    method: 'POST',
    price_usdc: 0.002,
    price_source: 'X402_PAGE_EXTRACT',
    paid: true,
    summary: 'Extract structured JSON from one public page: title/description/canonical/OpenGraph, JSON-LD types with Product (name, brand, SKU, price, currency, availability), Organization and Article fields, visible prices with currency and context (incl SAR), and contacts publicly published on the page (emails, phones, social and contact-page links), plus headings and counts. Deterministic parsing of server-rendered HTML: no JavaScript rendering, no login or paywall bypass, robots.txt respected. A failed fetch runs before settlement and is never charged. Inputs are not stored',
    request_example: { url: 'https://example.com/product' },
    input_schema: {
      type: 'object', required: ['url'], additionalProperties: false,
      properties: {
        url: { type: 'string', format: 'uri', maxLength: 2048, description: 'One public http/https page URL to extract structured data from.' },
      },
    },
  }),
  Object.freeze({
    id: 'domain_availability',
    openapi_get_summary: 'Domain Availability Check API by ATLAS - RDAP availability for a domain or brand name across TLDs with available alternatives (0.002 USDC, x402 Base; likely-available is not a registration guarantee)',
    service_name: 'ATLAS Domain Availability',
    tags: ['domain-availability', 'domain-check', 'rdap', 'startup-name', 'alternatives'],
    path: '/v1/domain/availability',
    method: 'POST',
    price_usdc: 0.002,
    price_source: 'X402_DOMAIN_AVAILABILITY',
    paid: true,
    summary: 'Check domain availability over live RDAP: one domain, up to 10 domains, or one brand name expanded across TLDs (com/net/org/ai/dev/app and more, authoritative registry RDAP) plus get/try/hq/app variants, up to 12 registry checks in one call, returning registered/likely-available/unknown per name with expiry and registrar where registered, and the available alternatives list. No RDAP record means likely available: the name may still be reserved, premium-priced or registry-restricted, and ATLAS is not a registrar. If every registry read fails the call runs before settlement and is never charged. Inputs are not stored',
    request_example: { name: 'mybrand' },
    input_schema: {
      type: 'object', additionalProperties: false,
      properties: {
        domain: { type: 'string', maxLength: 253, description: 'One domain to check, e.g. mybrand.com. Alternatives across TLDs are included.' },
        name: { type: 'string', maxLength: 63, description: 'Brand label to expand across TLDs and variants, e.g. mybrand.' },
        domains: { type: 'array', maxItems: 10, items: { type: 'string', maxLength: 253, description: 'One domain, e.g. mybrand.com.' }, description: 'Up to 10 domains to check in one call.' },
        tlds: { type: 'array', maxItems: 8, items: { type: 'string', maxLength: 16, description: 'One TLD without dot, e.g. com.' }, description: 'TLDs to check for name mode, e.g. com, io, ai, sa.' },
      },
    },
  }),
]);

export const VERIFY_PREVIEW = Object.freeze({
  id: 'preview',
  path: '/v1/preview',
  method: 'POST',
  price_usdc: 0,
  paid: false,
  summary: 'Free preview: up to 10 emails, 1 domain, up to 10 leads (verdict/segment/score, no enrichment), 1 company hiring signal (counts/departments/velocity), 1 domain trust score (grade + check status + top fixes), 1 public page Markdown extract (first 2000 chars + metadata), or 1 site tech-stack detection (first 5 detections), 1 verified company profile (identity fields from SEC EDGAR/GLEIF), or 1 agent-readiness audit (score/grade, per-check status, top 3 fix titles), or 1 Base token/wallet safety check (verdict, score, top reasons), 1 model-route recommendation (cheapest fit + 2 alternatives, routing intelligence not inference), 1 vertical search (3 results from SEC EDGAR/Common Crawl public indexes), 1 public RSS/Atom feed read (first 3 items, no platform scraping), 1 places search (first 5 OpenStreetMap places), 1 site QA audit (score + check statuses, fetch-based not a browser), 1 programmatic card image (600x315 SVG template, not AI generation), 1 link-safety screen (verdict + risk score + top flags, heuristic not a malware scan), 1 document extraction (kind + total + line-item count, deterministic text parsing, no OCR), 1 page/price change check (hash + prices + changed flag, caller-held baseline), 1 Arabic text analysis (first summary sentence + category + sentiment, extractive rule-based), 1 currency conversion or rates table (daily reference rates, not trading quotes), 1 phone validation (format/country/line type, no HLR or owner data), 1 structured page extraction (first products/prices, contacts counts), or 1 domain availability check (available alternatives, RDAP), truncated evidence, nothing stored, rate-limited',
  request_example: { emails: ['jane@acme.com', 'info@acme.com'] },
});

export function verifyOperationById(id) {
  return VERIFY_OPERATIONS.find((op) => op.id === String(id || '')) || null;
}
export function verifyOperationByPath(pathname) {
  return VERIFY_OPERATIONS.find((op) => op.path === pathname) || null;
}
export function verifyAccepts(origin, operation, wallet) {
  return [{
    scheme: 'exact',
    network: BASE_NETWORK,
    amount: String(usdcToBaseUnits(operation.price_usdc)),
    asset: BASE_USDC_CONTRACT,
    payTo: wallet,
    maxTimeoutSeconds: 300,
    extra: {
      name: 'USD Coin', version: '2',
      product_id: VERIFY_PRODUCT_ID,
      operation_id: operation.id,
      price_usdc: operation.price_usdc,
    },
  }];
}

// x402 v2 challenge for one operation, same shape as the data-QA
// resource challenge (src/autonomy/p1.js x402Requirements).
export function verifyRequirements(origin, operation, wallet) {
  return {
    x402Version: 2,
    error: 'PAYMENT-SIGNATURE header is required',
    resource: {
      url: origin + operation.path,
      description: 'ATLAS Verify ' + operation.id + ': ' + operation.summary
        + '. Price ' + operation.price_usdc + ' USDC per call on Base. '
        + 'POST JSON ' + JSON.stringify(operation.request_example)
        + ' with a PAYMENT-SIGNATURE for the exact amount. Malformed input is refused before settlement and never charged.',
      mimeType: 'application/json',
      serviceName: operation.service_name,
      tags: operation.tags,
    },
    accepts: verifyAccepts(origin, operation, wallet),
    extensions: bazaarExtension({ body: operation.request_example, bodySchema: operation.input_schema }),
  };
}

export function verifyPaymentInfo(origin, operation, wallet) {
  return {
    protocol: 'x402',
    version: 2,
    network: BASE_NETWORK,
    asset: BASE_USDC_CONTRACT,
    payTo: wallet,
    currency: 'USDC',
    product_id: VERIFY_PRODUCT_ID,
    operation_id: operation.id,
    price_usdc: operation.price_usdc,
    amount_base_units: String(usdcToBaseUnits(operation.price_usdc)),
    accepts: verifyAccepts(origin, operation, wallet),
    instructions: 'POST ' + origin + operation.path + ' with JSON body '
      + JSON.stringify(operation.request_example)
      + ' and header PAYMENT-SIGNATURE (base64 x402 v2 payment payload) for exactly '
      + operation.price_usdc + ' USDC. GET the same URL returns the 402 challenge. '
      + 'Malformed input is refused before settlement; you are never charged for it.',
  };
}

export function publicVerifySummary({ active = false, origin = '' } = {}) {
  return {
    product_id: VERIFY_PRODUCT_ID,
    name: VERIFY_NAME,
    description: VERIFY_DESCRIPTION,
    offer_status: active ? 'ACTIVE' : 'PAUSED',
    payment_mode: active ? 'X402_LIVE' : 'PAUSED',
    currency: 'USDC',
    network: BASE_NETWORK,
    preview: {
      path: VERIFY_PREVIEW.path,
      price_usdc: 0,
      max_emails: VERIFY_LIMITS.preview_max_emails,
      note: 'Truncated evidence, nothing stored, rate-limited. Works while paid operations are paused.',
      ...(origin ? { endpoint: origin + VERIFY_PREVIEW.path } : {}),
    },
    operations: VERIFY_OPERATIONS.map((op) => ({
      id: op.id,
      method: op.method,
      path: op.path,
      price_usdc: op.price_usdc,
      summary: op.summary,
      request_example: op.request_example,
      ...(origin ? { endpoint: origin + op.path } : {}),
    })),
    limits: {
      batch_max_emails: VERIFY_LIMITS.batch_max_emails,
      batch_max_unique_domains_resolved: VERIFY_LIMITS.batch_max_unique_domains,
      note: 'Batch addresses beyond the unique-domain resolution cap return review/domain_resolution_limit rather than a guessed verdict.',
    },
    honesty: {
      smtp_probe: 'not_performed',
      catch_all: 'unknown',
      verdict_meaning: VERDICT_MEANING,
      upstream_failure: 'review/unknown, never reject',
      malformed_input: 'refused before settlement, never charged',
      storage: 'Inputs are not stored. Only the settlement (tx hash, operation, amount, payer wallet) is recorded in the order ledger.',
    },
    ...(active
      ? { message: 'ATLAS Verify is live. Pay the exact per-operation amount via x402; delivery is the immediate API response.' }
      : { message: 'ATLAS Verify paid operations are paused. Do not submit payment. The free preview still works.' }),
  };
}

// MCP paid tools cannot settle x402 inside MCP, so — consistent with the
// commerce_manifest pattern — they return payment instructions and the
// exact challenge an agent needs to call the HTTP endpoint. They never
// execute the paid operation for free.
export function verifyMcpPaymentInstructions(origin, operation, { active = false, wallet = '' } = {}) {
  if (!active) {
    return {
      ok: false,
      error: 'VERIFY_NOT_ACTIVE',
      product_id: VERIFY_PRODUCT_ID,
      operation_id: operation.id,
      do_not_pay: true,
      message: 'ATLAS Verify paid operations are paused; do not submit payment. The free preview at '
        + origin + VERIFY_PREVIEW.path + ' (up to ' + VERIFY_LIMITS.preview_max_emails
        + ' emails or 1 domain, truncated evidence) still works.',
      preview_endpoint: origin + VERIFY_PREVIEW.path,
    };
  }
  return {
    ok: true,
    payment_required: true,
    product_id: VERIFY_PRODUCT_ID,
    operation_id: operation.id,
    price_usdc: operation.price_usdc,
    endpoint: origin + operation.path,
    method: 'POST',
    request_example: operation.request_example,
    payment: verifyPaymentInfo(origin, operation, wallet),
    challenge: verifyRequirements(origin, operation, wallet),
    note: 'MCP does not settle payment. Call the HTTP endpoint with a PAYMENT-SIGNATURE for the exact amount; the result is delivered in that API response. Malformed input is refused before settlement and never charged.',
  };
}

export function verifyAgentSkill(origin) {
  return {
    id: 'verify_enrich',
    name: 'ATLAS Verify: email/domain verification + company enrichment',
    description: 'Verify emails/domains and enrich companies from public sources. '
      + 'Free preview POST ' + origin + VERIFY_PREVIEW.path + ' (up to '
      + VERIFY_LIMITS.preview_max_emails + ' emails or 1 domain, truncated evidence, nothing stored). '
      + VERIFY_OPERATIONS.map((op) => op.id + ' ' + op.price_usdc + ' USDC POST ' + origin + op.path).join('; ')
      + '. Pay per call in USDC on Base via x402. No SMTP probe; catch-all unknown; accept = low observed risk, not guaranteed delivery.',
    tags: ['email-verification', 'domain-verification', 'company-enrichment', 'email-list-cleaning', 'lead-list', 'x402', 'mcp', 'data-quality', 'ai-agents', 'machine-readable'],
    examples: [
      'Preview-verify these 5 emails free and show verdicts.',
      'Batch-verify 100 emails via x402 (0.04 USDC) and return accept/review/reject counts.',
      'Enrich acme.com: public company profile with provenance plus unverified Wikidata block (0.008 USDC).',
      'Qualify this 80-lead list: verify, dedupe, segment ready/review/suppress, enrich companies, return the ready-to-import CSV (0.99 USDC).',
      'Hiring signal for stripe: open roles, departments, and posting velocity from its public ATS board (0.004 USDC).',
      'Domain trust audit for acme.com: SPF/DMARC/DKIM/MX/TLS posture score with fixes (0.004 USDC).',
      'Tech stack for acme.com: Shopify/Stripe/analytics/framework detections with evidence and confidence (0.0012 USDC).',
      'Verified company profile for AAPL: legal name, CIK, LEI status, jurisdiction, SIC, latest filings, every field source-linked (0.004 USDC).',
      'Agent-readiness audit for acme.com: llms.txt, AI crawlers, MCP/x402/OpenAPI/A2A discovery, schema score with paste-ready fixes (0.003 USDC).',
      'Token safety check for a Base token contract: SAFE/CAUTION/AVOID verdict with owner/proxy/mint/blacklist evidence (0.008 USDC).',
      'Cheapest LLM for extraction at 10k calls/month from public list prices (0.002 USDC).',
      'Search SEC filings for artificial intelligence in 10-K reports (0.005 USDC).',
      'Read this public RSS feed and return structured items (0.002 USDC).',
      'Restaurants near Riyadh from OpenStreetMap with opening hours where mapped (0.0015 USDC).',
      'QA audit acme.com: headers, meta, alt text, broken-link sample, score (0.004 USDC).',
      'Generate a 1200x630 OG card SVG from this title and brand (0.002 USDC).',
      'Is this link safe to open? Phishing heuristics, redirect trace, domain age, download type (0.002 USDC).',
      'Extract this invoice text to structured JSON with line items, VAT, total and IBAN check (0.002 USDC).',
      'Did this pricing page change since my last hash? Prices and line diff (0.0015 USDC).',
      'Summarize and classify this Arabic text with sentiment and keywords (0.002 USDC).',
      'Convert 100 USD to SAR at the daily reference rate (0.0015 USDC).',
      'Validate these phone numbers: format, country, line type, carrier prefix (0.0008 USDC).',
      'Extract products, prices and published contacts from this page as JSON (0.002 USDC).',
      'Is mybrand.com available? Check alternatives across TLDs (0.002 USDC).',
    ],
    inputModes: ['application/json'],
    outputModes: ['application/json'],
  };
}

// OpenAPI path items for the verify surface (preview + paid operations).
export function verifyOpenApiPaths(origin, wallet) {
  const paths = {};
  paths[VERIFY_PREVIEW.path] = {
    post: {
      summary: VERIFY_PREVIEW.summary,
      operationId: 'atlas_verify_preview',
      requestBody: {
        required: true,
        content: {
          'application/json': {
            schema: {
              type: 'object',
              properties: {
                emails: { type: 'array', maxItems: VERIFY_LIMITS.preview_max_emails, items: { type: 'string' } },
                domain: { type: 'string' },
                hiring: { type: 'object', additionalProperties: false, properties: { company: { type: 'string' }, domain: { type: 'string' }, ats: { type: 'string', enum: ['greenhouse', 'lever', 'ashby'] } }, description: 'Free hiring-signal preview for 1 company: open-role count, departments, velocity, 3 newest titles.' },
                trust: { type: 'object', additionalProperties: false, required: ['domain'], properties: { domain: { type: 'string' } }, description: 'Free domain-trust preview for 1 domain: score, grade, per-check status, top 3 fixes.' },
                extract: { type: 'object', additionalProperties: false, required: ['url'], properties: { url: { type: 'string' } }, description: 'Free page-extract preview for 1 public URL: first 2000 Markdown chars + metadata.' },
                tech_stack: { type: 'object', additionalProperties: false, properties: { url: { type: 'string' }, domain: { type: 'string' } }, description: 'Free tech-stack preview for 1 site: first 5 detections (name/category/confidence). Send url or domain.' },
                company_profile: { type: 'object', additionalProperties: false, properties: { company_name: { type: 'string' }, domain: { type: 'string' }, ticker: { type: 'string' }, lei: { type: 'string' } }, description: 'Free verified company-profile preview for 1 company: identity fields from SEC EDGAR/GLEIF. Send at least one of company_name, domain, ticker, lei.' },
                agent_readiness: { type: 'object', additionalProperties: false, properties: { url: { type: 'string' }, domain: { type: 'string' } }, description: 'Free agent-readiness preview for 1 site: score/grade, per-check status, top 3 fix titles. Send url or domain.' },
                token_safety: { type: 'object', additionalProperties: false, properties: { token_address: { type: 'string' }, wallet_address: { type: 'string' }, address: { type: 'string' }, kind: { type: 'string', enum: ['token', 'wallet'] } }, description: 'Free Base token/wallet safety preview: verdict, score, top reasons, first check statuses. Send token_address and/or wallet_address. Heuristic only, not financial advice.' },

                model_route: { type: 'object', additionalProperties: false, properties: { task: { type: 'string', enum: ['reasoning', 'coding', 'chat', 'extraction', 'classification'] }, min_context_tokens: { type: 'number' }, input_tokens_per_call: { type: 'number' }, output_tokens_per_call: { type: 'number' }, calls_per_month: { type: 'number' }, max_cost_per_call_usd: { type: 'number' }, tier: { type: 'string', enum: ['budget', 'mid', 'frontier', 'reasoning'] } }, description: 'Free model-route preview: cheapest fit + 2 alternatives from public list prices. Routing intelligence only, not inference.' },
                vertical_search: { type: 'object', additionalProperties: false, required: ['query'], properties: { query: { type: 'string' }, source: { type: 'string', enum: ['sec', 'commoncrawl'] }, form: { type: 'string' }, limit: { type: 'integer' } }, description: 'Free vertical-search preview: first 3 results from SEC EDGAR or Common Crawl public indexes. Not general web search.' },
                feed_reader: { type: 'object', additionalProperties: false, required: ['feed_url'], properties: { feed_url: { type: 'string' }, limit: { type: 'integer' } }, description: 'Free feed preview: first 3 items from one public RSS/Atom feed. No platform scraping.' },
                places_search: { type: 'object', additionalProperties: false, required: ['category'], properties: { category: { type: 'string' }, area: { type: 'string' }, lat: { type: 'number' }, lon: { type: 'number' }, radius_m: { type: 'number' }, limit: { type: 'integer' } }, description: 'Free places preview: first 5 OpenStreetMap places for a category + area.' },
                site_qa: { type: 'object', additionalProperties: false, properties: { url: { type: 'string' }, domain: { type: 'string' } }, description: 'Free site-QA preview: score/grade + check statuses. Fetch-based, not a cloud browser. Send url or domain.' },
                card_image: { type: 'object', additionalProperties: false, required: ['title'], properties: { template: { type: 'string', enum: ['og', 'chart', 'quote'] }, title: { type: 'string' }, subtitle: { type: 'string' }, brand: { type: 'string' }, background: { type: 'string' }, foreground: { type: 'string' }, accent: { type: 'string' }, data: { type: 'array', description: 'Chart data points (chart template only).', items: { type: 'object', description: 'One chart data point.', properties: { label: { type: 'string', description: 'Bar label.' }, value: { type: 'number', description: 'Bar value.' } } } } }, description: 'Free card-image preview: 600x315 programmatic SVG template. Not AI generation.' },
                link_safety: { type: 'object', additionalProperties: false, required: ['url'], properties: { url: { type: 'string' } }, description: 'Free link-safety preview: verdict + risk score + top flags. Heuristic, not a malware scan.' },
                doc_extract: { type: 'object', additionalProperties: false, properties: { text: { type: 'string' }, url: { type: 'string' }, kind: { type: 'string', enum: ['invoice', 'receipt', 'statement', 'contract', 'auto'] } }, description: 'Free doc-extract preview: kind + total + line-item count. Deterministic text parsing, no OCR. Send text or url.' },
                page_watch: { type: 'object', additionalProperties: false, required: ['url'], properties: { url: { type: 'string' }, previous_hash: { type: 'string' }, previous_text: { type: 'string' }, keyword: { type: 'string' } }, description: 'Free page-watch preview: content hash + first prices + changed flag. Caller-held baseline, no push.' },
                arabic_text: { type: 'object', additionalProperties: false, required: ['text'], properties: { text: { type: 'string' }, max_sentences: { type: 'integer' } }, description: 'Free Arabic-text preview: first summary sentence + category + sentiment. Extractive, rule-based, not LLM generation.' },
                currency_convert: { type: 'object', additionalProperties: false, properties: { from: { type: 'string' }, to: { type: 'string' }, amount: { type: 'number' }, base: { type: 'string' }, symbols: { type: 'array', items: { type: 'string' } } }, description: 'Free currency preview: rate + converted amount or first rates. Daily reference rates, not trading quotes.' },
                phone_validate: { type: 'object', additionalProperties: false, properties: { phone: { type: 'string' }, phones: { type: 'array', items: { type: 'string' } }, default_country: { type: 'string' } }, description: 'Free phone preview: first number verdict/format/country/line type. No HLR, no owner data.' },
                page_extract: { type: 'object', additionalProperties: false, required: ['url'], properties: { url: { type: 'string' } }, description: 'Free page-extract preview: title + first products/prices + contact counts. Deterministic, no JS rendering.' },
                domain_availability: { type: 'object', additionalProperties: false, properties: { domain: { type: 'string' }, name: { type: 'string' }, domains: { type: 'array', items: { type: 'string' } }, tlds: { type: 'array', items: { type: 'string' } } }, description: 'Free domain preview: available alternatives + first checks. RDAP likely-available, not a guarantee.' },
                leads: { type: 'array', maxItems: 10, items: { type: 'object', required: ['email'], properties: { email: { type: 'string' }, name: { type: 'string' }, company_name: { type: 'string' } } }, description: 'Free lead-qualification preview: verdict/segment/score per lead, no company enrichment, no CSV.' },
              },
            },
            example: VERIFY_PREVIEW.request_example,
          },
        },
      },
      responses: {
        200: { description: 'Truncated verdicts (verdict/score/reasons); nothing stored' },
        400: { description: 'Malformed preview input' },
        429: { description: 'Rate limited' },
      },
    },
  };
  for (const op of VERIFY_OPERATIONS) {
    paths[op.path] = {
      get: {
        summary: op.openapi_get_summary,
        operationId: 'atlas_' + op.id + '_challenge',
        'x-payment-info': verifyPaymentInfo(origin, op, wallet),
        responses: { 402: { description: 'Payment Required: accepts lists the exact amount' } },
      },
      post: {
        summary: op.summary + ' — ' + op.price_usdc + ' USDC per call via x402',
        operationId: 'atlas_' + op.id,
        'x-payment-info': verifyPaymentInfo(origin, op, wallet),
        parameters: [
          { name: 'PAYMENT-SIGNATURE', in: 'header', required: true, schema: { type: 'string' }, description: 'Base64 x402 v2 payment payload for exactly ' + op.price_usdc + ' USDC' },
        ],
        requestBody: {
          required: true,
          content: {
            'application/json': { schema: op.input_schema, example: op.request_example },
          },
        },
        responses: {
          200: { description: 'Delivered in this response (verdict/profile + evidence). Inputs are not stored.' },
          202: { description: 'Payment settled but delivery needs reconciliation; do not pay again' },
          400: { description: 'Malformed input, refused before settlement — never charged' },
          402: { description: 'Payment Required / not verified / amount mismatch' },
          409: { description: 'Payment nonce already used' },
          429: { description: 'Rate limited' },
        },
      },
    };
  }
  return paths;
}


// OpenAPI response content schemas (x402scan/directory quality): every
// documented response carries a JSON output schema. 402 = x402 challenge,
// 2xx = delivered result envelope, others = error envelope. Schemas are
// permissive (additionalProperties) because result payloads vary per op.
export function withOpenApiResponseSchemas(doc) {
  const result = { type: 'object', additionalProperties: true, description: 'Delivered ATLAS result (audit report / verdict / profile + evidence, per operation summary).', properties: { ok: { type: 'boolean' } } };
  const payment = { type: 'object', additionalProperties: true, description: 'x402 v2 payment challenge: accepts lists exact USDC-on-Base amounts; retry with PAYMENT-SIGNATURE header.', properties: { x402Version: { type: 'integer' }, accepts: { type: 'array', items: { type: 'object', additionalProperties: true } }, error: { type: 'string' } } };
  const error = { type: 'object', additionalProperties: true, description: 'Error envelope; malformed input is refused before settlement and never charged.', properties: { ok: { type: 'boolean' }, error: { type: 'string' } } };
  for (const pathItem of Object.values(doc.paths || {})) {
    for (const op of Object.values(pathItem || {})) {
      for (const [status, response] of Object.entries(op.responses || {})) {
        if (response && !response.content) {
          const schema = status === '402' ? payment : status.startsWith('2') ? result : error;
          response.content = { 'application/json': { schema } };
        }
      }
    }
  }
  return doc;
}
