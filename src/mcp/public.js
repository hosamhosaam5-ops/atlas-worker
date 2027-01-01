// Public, unauthenticated MCP endpoint: POST /mcp/public (CEO cycle
// 2026-12-16, Official MCP Registry discovery).
//
// This is deliberately separate from the founder MCP at /mcp, which stays
// OAuth-gated (Cloudflare Access) with read/write/execute tools. Nothing
// here can read or write ATLAS state: this module receives no DB handle,
// exposes only free/informational tools, and paid tools return x402
// payment instructions/challenge data only — they never execute paid
// work, settle payment, or store inputs.
//
// Transport: stateless streamable HTTP (JSON responses, no SSE stream,
// no session id). GET/DELETE return 405 per the MCP spec for servers
// that do not offer a server-initiated stream. Rate-limited and
// body-capped like the other unauthenticated routes (/preview).

import { BODY_LIMITS, BodyTooLargeError, contentLengthPreReject, readBodyLimited, rateLimit } from '../core/http-limits.js';
import { OFFER_PRODUCT_ID, PAID_TIERS, publicOfferSummary, tierById } from '../core/offer.js';
import { BASE_NETWORK, BASE_USDC_CONTRACT, usdcToBaseUnits } from '../core/money.js';
import { qaBazaarExtension } from '../core/bazaar.js';
import { buildPreview, PREVIEW_MAX_INPUT_ROWS, PREVIEW_MAX_ROWS_RETURNED } from '../human/preview.js';
import {
  VERIFY_OPERATIONS, VERIFY_PREVIEW, verifyOperationById,
  publicVerifySummary, verifyMcpPaymentInstructions,
} from '../verify/catalog.js';
import {
  validateVerifyInput, verifyEmailsBatch, verifyDomain,
  truncateEmailResult, truncateDomainProfile, VERIFY_LIMITS,
} from '../verify/engine.js';
import { validateLeadsInput, qualifyLeads } from '../verify/leads.js';
import { validateHiringInput, hiringSignals, truncateHiringResult } from '../verify/hiring.js';
import { validateTrustInput, domainTrustAudit, truncateTrustResult } from '../verify/trust.js';
import { validateExtractInput, extractMarkdown, truncateExtractResult } from '../verify/extract.js';
import { validateTechStackInput, techStack, truncateTechStackResult } from '../verify/techstack.js';
import { validateCompanyProfileInput, companyProfile, truncateCompanyProfileResult } from '../verify/company.js';
import { validateAgentReadinessInput, agentReadiness, truncateAgentReadinessResult } from '../verify/readiness.js';
import { validateTokenSafetyInput, tokenSafety, truncateTokenSafetyResult } from '../verify/tokensafety.js';
import { validateModelRouteInput, modelRoute, truncateModelRouteResult } from '../verify/modelroute.js';
import { validateVerticalSearchInput, verticalSearch, truncateVerticalSearchResult } from '../verify/verticalsearch.js';
import { validateFeedInput, feedReader, truncateFeedResult } from '../verify/feeds.js';
import { validatePlacesInput, placesSearch, truncatePlacesResult } from '../verify/places.js';
import { validateSiteQaInput, siteQa, truncateSiteQaResult } from '../verify/siteqa.js';
import { validateCardImageInput, cardImage, truncateCardImageResult } from '../verify/cardimage.js';
import { validateLinkSafetyInput, linkSafety, truncateLinkSafetyResult } from '../verify/linksafety.js';
import { validateDocExtractInput, docExtract, truncateDocExtractResult } from '../verify/docextract.js';
import { validatePageWatchInput, pageWatch, truncatePageWatchResult } from '../verify/pagewatch.js';
import { validateArabicTextInput, arabicText, truncateArabicTextResult } from '../verify/arabictext.js';
import { validateCurrencyInput, currencyConvert, truncateCurrencyResult } from '../verify/currency.js';
import { validatePhoneInput, phoneValidate, truncatePhoneResult } from '../verify/phone.js';
import { validatePageExtractInput, pageExtract, truncatePageExtractResult } from '../verify/pageextract.js';
import { validateDomainAvailInput, domainAvail, truncateDomainAvailResult } from '../verify/domainavail.js';

const NEW_PREVIEWS = {
  model_route: { validate: validateModelRouteInput, run: modelRoute, truncate: truncateModelRouteResult },
  vertical_search: { validate: validateVerticalSearchInput, run: verticalSearch, truncate: truncateVerticalSearchResult },
  feed_reader: { validate: validateFeedInput, run: feedReader, truncate: truncateFeedResult },
  places_search: { validate: validatePlacesInput, run: placesSearch, truncate: truncatePlacesResult },
  site_qa: { validate: validateSiteQaInput, run: siteQa, truncate: truncateSiteQaResult },
  card_image: { validate: validateCardImageInput, run: cardImage, truncate: truncateCardImageResult },
  link_safety: { validate: validateLinkSafetyInput, run: linkSafety, truncate: truncateLinkSafetyResult },
  doc_extract: { validate: validateDocExtractInput, run: docExtract, truncate: truncateDocExtractResult },
  page_watch: { validate: validatePageWatchInput, run: pageWatch, truncate: truncatePageWatchResult },
  arabic_text: { validate: validateArabicTextInput, run: arabicText, truncate: truncateArabicTextResult },
  currency_convert: { validate: validateCurrencyInput, run: currencyConvert, truncate: truncateCurrencyResult },
  phone_validate: { validate: validatePhoneInput, run: phoneValidate, truncate: truncatePhoneResult },
  page_extract: { validate: validatePageExtractInput, run: pageExtract, truncate: truncatePageExtractResult },
  domain_availability: { validate: validateDomainAvailInput, run: domainAvail, truncate: truncateDomainAvailResult },
};

export const PUBLIC_MCP_PATH = '/mcp/public';
export const PUBLIC_MCP_SERVER_INFO = Object.freeze({
  name: 'io.github.hosamhosaam5-ops/atlas',
  title: 'ATLAS',
  version: '1.0.1',
});
const SUPPORTED_PROTOCOL_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'];
const LATEST_PROTOCOL_VERSION = SUPPORTED_PROTOCOL_VERSIONS[0];

const readOnly = (openWorldHint) => ({
  readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint,
});

// Directory-quality output schemas (CEO cycle 2026-12-19): every public
// tool declares the shape it returns so MCP clients/directories can grade
// and render results without calling the tool. Additional properties stay
// allowed because preview/challenge payloads carry evidence fields.
const outputSchema = (description) => ({
  type: 'object', additionalProperties: true, description,
  properties: { ok: { type: 'boolean', description: 'True when the free preview/instruction result was produced.' } },
});

export const PUBLIC_MCP_TOOLS = Object.freeze([
  {
    name: 'atlas_catalog',
    title: 'ATLAS catalog and pricing',
    description: 'ATLAS products, honest ACTIVE/PAUSED state, tier/per-call pricing in USDC on Base via x402, free-preview limits, and endpoint URLs. Free and informational; nothing is charged or stored.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: readOnly(false),
    outputSchema: outputSchema('ATLAS catalog: products with ACTIVE/PAUSED state, USDC prices, free-preview limits, and endpoint URLs. Nothing is charged or stored.'),
  },
  {
    name: 'atlas_preview_qa',
    title: 'Free CSV pre-import QA preview',
    description: 'Free deterministic pre-import QA preview over CSV text: audit report + change log for up to 100 rows, cleaned output truncated to the first 10 rows, nothing stored. Full cleaned file uses the paid x402 tiers (trial 0.01 USDC/200 rows once per customer, agent 1 USDC/1,000 rows, standard 15 USDC/5,000 rows).',
    inputSchema: {
      type: 'object', required: ['csv'], additionalProperties: false,
      properties: { csv: { type: 'string', minLength: 1, description: 'CSV text including a header row; at most 100 data rows.' } },
    },
    annotations: readOnly(false),
    outputSchema: outputSchema('Free QA preview result: audit report, change log, and cleaned output truncated to 10 rows. Nothing is stored.'),
  },
  {
    name: 'atlas_verify_preview',
    title: 'Free email/domain verification preview',
    description: 'Free ATLAS Verify preview: up to 10 emails, 1 domain, up to 10 leads (verdict/segment/score, no company enrichment), 1 company hiring signal (open-role count/departments/velocity from public Greenhouse/Lever/Ashby boards), 1 domain trust score (SPF/DMARC/DKIM/MX/TLS grade + top fixes), 1 public page Markdown extract (first 2000 chars + metadata, robots-aware), 1 site tech-stack detection (first 5 detections: Shopify/WordPress/Stripe/analytics/frameworks), 1 verified company profile (identity fields from SEC EDGAR/GLEIF), or 1 agent-readiness audit (llms.txt/AI crawlers/MCP/x402/OpenAPI/A2A discovery score, top 3 fix titles), or 1 Base token/wallet safety check (SAFE/CAUTION/AVOID verdict, score, top reasons; heuristic only, not financial advice), 1 model-route recommendation (routing intelligence, not inference), 1 vertical search (SEC/Common Crawl public indexes, not general web search), 1 public RSS/Atom feed read (no platform scraping), 1 OpenStreetMap places search, 1 fetch-based site QA audit (not a cloud browser), 1 programmatic card image SVG (not AI generation), 1 link-safety screen (heuristic, not a malware scan), 1 document-to-JSON extraction (deterministic, no OCR), 1 page/price change check (caller-held baseline), 1 Arabic summary/classification (extractive, rule-based), 1 currency conversion (daily reference rates), 1 phone validation (no HLR/owner data), 1 structured page extraction (products/prices/contacts), or 1 domain availability check (RDAP alternatives), truncated evidence, nothing stored. No SMTP probe; catch-all unknown; accept means low observed risk, not guaranteed delivery.',
    inputSchema: {
      type: 'object', additionalProperties: false,
      properties: {
        emails: { type: 'array', minItems: 1, maxItems: VERIFY_LIMITS.preview_max_emails, items: { type: 'string', maxLength: 254, description: 'One email address to verify.' }, description: 'Up to 10 email addresses to verify in the free preview. Provide either emails or domain, not both.' },
        domain: { type: 'string', maxLength: 253, description: 'One domain name (e.g. acme.com) for a free mail-auth profile preview. Provide either domain or emails, not both.' },
        hiring: { type: 'object', additionalProperties: false, properties: { company: { type: 'string', maxLength: 64, description: 'Public ATS board slug, e.g. stripe.' }, domain: { type: 'string', maxLength: 253, description: 'Company domain; slug derived from first label.' }, ats: { type: 'string', enum: ['greenhouse', 'lever', 'ashby'], description: 'Optional: check only this ATS.' } }, description: 'Free hiring-signal preview for 1 company. Provide exactly one of emails, domain, leads, hiring, or trust.' },
        trust: { type: 'object', additionalProperties: false, required: ['domain'], properties: { domain: { type: 'string', maxLength: 253, description: 'Domain to audit, e.g. acme.com.' } }, description: 'Free domain-trust preview for 1 domain: score, grade, per-check status, top 3 fixes. Provide exactly one of emails, domain, leads, hiring, trust, or extract.' },
        extract: { type: 'object', additionalProperties: false, required: ['url'], properties: { url: { type: 'string', maxLength: 2048, description: 'One public http/https URL to extract as Markdown.' } }, description: 'Free page-extract preview for 1 public URL: first 2000 Markdown chars + metadata. Provide exactly one of emails, domain, leads, hiring, trust, or extract.' },
        tech_stack: { type: 'object', additionalProperties: false, properties: { url: { type: 'string', maxLength: 2048, description: 'One public site URL.' }, domain: { type: 'string', maxLength: 253, description: 'Site domain, e.g. acme.com.' } }, description: 'Free tech-stack preview for 1 site: first 5 detections (name/category/confidence). Send url or domain. Provide exactly one of emails, domain, leads, hiring, trust, extract, tech_stack, or company_profile.' },
        company_profile: { type: 'object', additionalProperties: false, properties: { company_name: { type: 'string', maxLength: 200, description: 'Company name, exact registry match.' }, domain: { type: 'string', maxLength: 253, description: 'Company domain, e.g. apple.com.' }, ticker: { type: 'string', maxLength: 12, description: 'US ticker, e.g. AAPL.' }, lei: { type: 'string', maxLength: 20, description: '20-character LEI.' } }, description: 'Free verified company-profile preview for 1 company: identity fields from SEC EDGAR/GLEIF. Provide exactly one of emails, domain, leads, hiring, trust, extract, tech_stack, company_profile, or agent_readiness.' },
        agent_readiness: { type: 'object', additionalProperties: false, properties: { url: { type: 'string', maxLength: 2048, description: 'One public site URL.' }, domain: { type: 'string', maxLength: 253, description: 'Site domain, e.g. acme.com.' } }, description: 'Free agent-readiness preview for 1 site: score/grade, per-check status, top 3 fix titles. Send url or domain. Provide exactly one of emails, domain, leads, hiring, trust, extract, tech_stack, company_profile, agent_readiness, or token_safety.' },
        token_safety: { type: 'object', additionalProperties: false, properties: { token_address: { type: 'string', maxLength: 42, description: 'Base token contract address (0x + 40 hex).' }, wallet_address: { type: 'string', maxLength: 42, description: 'Base wallet address (0x + 40 hex).' }, address: { type: 'string', maxLength: 42, description: 'Alias address with kind.' }, kind: { type: 'string', enum: ['token', 'wallet'], description: 'With address: token (default) or wallet.' } }, description: 'Free Base token/wallet safety preview: verdict, score, top reasons, first check statuses. Send token_address and/or wallet_address. Provide exactly one of emails, domain, leads, hiring, trust, extract, tech_stack, company_profile, agent_readiness, or token_safety.' },

        model_route: { type: 'object', additionalProperties: false, properties: { task: { type: 'string', enum: ['reasoning', 'coding', 'chat', 'extraction', 'classification'] }, min_context_tokens: { type: 'number' }, input_tokens_per_call: { type: 'number' }, output_tokens_per_call: { type: 'number' }, calls_per_month: { type: 'number' }, max_cost_per_call_usd: { type: 'number' }, tier: { type: 'string', enum: ['budget', 'mid', 'frontier', 'reasoning'] } }, description: 'Free model-route preview: cheapest fit + 2 alternatives. Routing intelligence only, not inference.' },
        vertical_search: { type: 'object', additionalProperties: false, required: ['query'], properties: { query: { type: 'string', maxLength: 200 }, source: { type: 'string', enum: ['sec', 'commoncrawl'] }, form: { type: 'string', maxLength: 12 }, limit: { type: 'integer' } }, description: 'Free vertical-search preview: first 3 SEC/Common Crawl results. Not general web search.' },
        feed_reader: { type: 'object', additionalProperties: false, required: ['feed_url'], properties: { feed_url: { type: 'string', maxLength: 2048 }, limit: { type: 'integer' } }, description: 'Free feed preview: first 3 items from one public RSS/Atom feed. No platform scraping.' },
        places_search: { type: 'object', additionalProperties: false, required: ['category'], properties: { category: { type: 'string' }, area: { type: 'string', maxLength: 120 }, lat: { type: 'number' }, lon: { type: 'number' }, radius_m: { type: 'number' }, limit: { type: 'integer' } }, description: 'Free places preview: first 5 OpenStreetMap places.' },
        site_qa: { type: 'object', additionalProperties: false, properties: { url: { type: 'string', maxLength: 2048 }, domain: { type: 'string', maxLength: 253 } }, description: 'Free site-QA preview: score + check statuses. Fetch-based, not a cloud browser.' },
        card_image: { type: 'object', additionalProperties: false, required: ['title'], properties: { template: { type: 'string', enum: ['og', 'chart', 'quote'] }, title: { type: 'string', maxLength: 120 }, subtitle: { type: 'string', maxLength: 160 }, brand: { type: 'string', maxLength: 160 }, background: { type: 'string' }, foreground: { type: 'string' }, accent: { type: 'string' }, data: { type: 'array', description: 'Chart data points (chart template only).', items: { type: 'object', description: 'One chart data point.', properties: { label: { type: 'string', description: 'Bar label.' }, value: { type: 'number', description: 'Bar value.' } } } } }, description: 'Free card-image preview: 600x315 programmatic SVG. Not AI generation.' },
        link_safety: { type: 'object', additionalProperties: false, required: ['url'], properties: { url: { type: 'string', maxLength: 2048 } }, description: 'Free link-safety preview: verdict + risk score + top flags. Heuristic, not a malware scan.' },
        doc_extract: { type: 'object', additionalProperties: false, properties: { text: { type: 'string', maxLength: 20000 }, url: { type: 'string', maxLength: 2048 }, kind: { type: 'string', enum: ['invoice', 'receipt', 'statement', 'contract', 'auto'] } }, description: 'Free doc-extract preview: kind + total + line-item count. Deterministic, no OCR. Send text or url.' },
        page_watch: { type: 'object', additionalProperties: false, required: ['url'], properties: { url: { type: 'string', maxLength: 2048 }, previous_hash: { type: 'string', maxLength: 64 }, previous_text: { type: 'string', maxLength: 20000 }, keyword: { type: 'string', maxLength: 120 } }, description: 'Free page-watch preview: hash + first prices + changed flag. Caller-held baseline.' },
        arabic_text: { type: 'object', additionalProperties: false, required: ['text'], properties: { text: { type: 'string', maxLength: 20000 }, max_sentences: { type: 'integer' } }, description: 'Free Arabic-text preview: first summary sentence + category + sentiment. Extractive, rule-based.' },
        currency_convert: { type: 'object', additionalProperties: false, properties: { from: { type: 'string', maxLength: 3 }, to: { type: 'string', maxLength: 3 }, amount: { type: 'number' }, base: { type: 'string', maxLength: 3 }, symbols: { type: 'array', maxItems: 20, items: { type: 'string', maxLength: 3 } } }, description: 'Free currency preview: rate + converted amount. Daily reference rates, not trading quotes.' },
        phone_validate: { type: 'object', additionalProperties: false, properties: { phone: { type: 'string', maxLength: 32 }, phones: { type: 'array', maxItems: 20, items: { type: 'string', maxLength: 32 } }, default_country: { type: 'string', maxLength: 2 } }, description: 'Free phone preview: first number verdict/format/country/line type. No HLR, no owner data.' },
        page_extract: { type: 'object', additionalProperties: false, required: ['url'], properties: { url: { type: 'string', maxLength: 2048 } }, description: 'Free page-extract preview: title + first products/prices + contact counts.' },
        domain_availability: { type: 'object', additionalProperties: false, properties: { domain: { type: 'string', maxLength: 253 }, name: { type: 'string', maxLength: 63 }, domains: { type: 'array', maxItems: 10, items: { type: 'string', maxLength: 253 } }, tlds: { type: 'array', maxItems: 8, items: { type: 'string', maxLength: 16 } } }, description: 'Free domain preview: available alternatives + first checks. RDAP likely-available.' },
        leads: { type: 'array', minItems: 1, maxItems: 10, items: { type: 'object', required: ['email'], additionalProperties: false, description: 'One lead: email required, name and company_name optional.', properties: { email: { type: 'string', maxLength: 254, description: 'Lead email address.' }, name: { type: 'string', maxLength: 200, description: 'Optional lead name.' }, company_name: { type: 'string', maxLength: 200, description: 'Optional company name.' } } }, description: 'Up to 10 leads for a free qualification preview (verdict/segment/score only; the paid qualify_leads operation adds company enrichment and the ready-to-import CSV). Provide exactly one of emails, domain, or leads.' },
      },
    },
    annotations: readOnly(true),
    outputSchema: outputSchema('Free Verify preview result: truncated verdict/score/reasons per email, or a domain mail-auth profile. No SMTP probe; nothing is stored.'),
  },
  {
    name: 'atlas_data_qa_x402',
    title: 'Data QA paid-tier x402 instructions',
    description: 'Payment instructions and the exact x402 v2 challenge for the paid pre-import QA tiers (trial 0.01 USDC/200 rows once per customer, agent 1 USDC/1,000 rows, standard 15 USDC/5,000 rows). MCP does not settle payment or run the paid job; call the HTTP endpoint with PAYMENT-SIGNATURE. Returns do_not_pay while the offer is paused.',
    inputSchema: {
      type: 'object', additionalProperties: false,
      properties: { tier: { type: 'string', enum: ['trial', 'agent', 'standard'], description: 'Optional: narrow the challenge to one tier.' } },
    },
    annotations: readOnly(false),
    outputSchema: outputSchema('x402 payment instructions and the exact v2 challenge for the paid Data QA tiers, or do_not_pay while paused. MCP never settles payment.'),
  },
  ...VERIFY_OPERATIONS.map((op) => ({
    name: 'atlas_' + op.id,
    title: 'ATLAS Verify ' + op.id + ' x402 instructions',
    description: 'Payment instructions and the exact x402 v2 challenge for ' + op.id + ' (' + op.price_usdc + ' USDC per call, POST ' + op.path + '). ' + op.summary + '. MCP does not settle payment or execute the paid operation; call the HTTP endpoint with PAYMENT-SIGNATURE. Malformed input is refused before settlement and never charged. Returns do_not_pay while ATLAS Verify is paused.',
    inputSchema: op.input_schema,
    annotations: readOnly(false),
    outputSchema: outputSchema('x402 payment instructions and the exact v2 challenge for ' + op.id + ', or do_not_pay while paused. MCP never settles payment or executes the paid operation.'),
  })),
]);

export const PUBLIC_MCP_TOOL_NAMES = Object.freeze(PUBLIC_MCP_TOOLS.map((t) => t.name));

function catalogResult({ origin, qaActive, verifyActive }) {
  return {
    ok: true,
    provider: 'ATLAS',
    public_mcp_endpoint: origin + PUBLIC_MCP_PATH,
    note: 'This public MCP endpoint is free and informational (previews + catalog + x402 payment instructions). Paid work runs on the x402 HTTP endpoints below; MCP never settles payment. The founder/operator MCP at ' + origin + '/mcp is OAuth-gated and is not a public tool surface.',
    offer: publicOfferSummary({ active: qaActive, origin }),
    verify: publicVerifySummary({ active: verifyActive, origin }),
    endpoints: {
      public_mcp: origin + PUBLIC_MCP_PATH,
      agent_card: origin + '/.well-known/agent-card.json',
      a2a: origin + '/a2a',
      catalog: origin + '/catalog.json',
      openapi: origin + '/openapi.json',
      x402_discovery: origin + '/.well-known/x402',
      llms_txt: origin + '/llms.txt',
      data_qa_preview: origin + '/preview',
      data_qa_x402: origin + '/x402/' + OFFER_PRODUCT_ID,
      verify_preview: origin + VERIFY_PREVIEW.path,
      demand_status: origin + '/demand/status',
    },
  };
}

function dataQaPaymentInstructions({ origin, qaActive, wallet, tierId }) {
  if (!qaActive) {
    return {
      ok: false, error: 'OFFER_NOT_ACTIVE', product_id: OFFER_PRODUCT_ID, do_not_pay: true,
      message: 'The ATLAS data-QA paid offer is paused; do not submit payment. The free preview (atlas_preview_qa tool or POST ' + origin + '/preview) still works.',
      preview_endpoint: origin + '/preview',
    };
  }
  const requested = tierId ? tierById(tierId) : null;
  if (tierId && (!requested || !requested.paid)) {
    return { ok: false, error: 'UNKNOWN_TIER', tiers: PAID_TIERS.map((t) => t.id), charged: false };
  }
  const tiers = requested ? [requested] : PAID_TIERS;
  const endpoint = origin + '/x402/' + OFFER_PRODUCT_ID;
  return {
    ok: true,
    payment_required: true,
    product_id: OFFER_PRODUCT_ID,
    endpoint,
    method: 'POST',
    tiers: tiers.map((t) => ({
      id: t.id, price_usdc: t.price_usdc, max_rows: t.max_rows, per_customer_limit: t.per_customer_limit,
    })),
    challenge: {
      x402Version: 2,
      error: 'PAYMENT-SIGNATURE header is required',
      resource: {
        url: endpoint,
        description: 'ATLAS deterministic pre-import QA: audit report + cleaned file + change log, delivered in the API/A2A response. Tiers: trial 0.01 USDC/200 rows once per customer, agent 1 USDC/1,000 rows, standard 15 USDC/5,000 rows.',
        mimeType: 'application/json',
        serviceName: 'ATLAS',
        tags: ['data', 'qa', 'pre-import', 'ai-agent'],
      },
      accepts: tiers.map((t) => ({
        scheme: 'exact', network: BASE_NETWORK,
        amount: String(usdcToBaseUnits(t.price_usdc)),
        asset: BASE_USDC_CONTRACT, payTo: wallet, maxTimeoutSeconds: 300,
        extra: { name: 'USD Coin', version: '2', tier_id: t.id, max_rows: t.max_rows, per_customer_limit: t.per_customer_limit },
      })),
      extensions: qaBazaarExtension(),
    },
    instructions: 'GET ' + endpoint + ' returns this 402 challenge. POST one CSV/XLSX file (multipart file_upload, or JSON {file_name, file_base64}; client_email required for the trial tier only) with header PAYMENT-SIGNATURE (base64 x402 v2 payment payload) for the exact tier amount. Delivery is the immediate API response plus order-status lookup; email delivery is not promised. MCP does not settle payment.',
  };
}

async function callPublicTool(name, args, ctx) {
  const { origin, qaActive, verifyActive, wallet, fetchFn } = ctx;
  if (name === 'atlas_catalog') return catalogResult(ctx);
  if (name === 'atlas_preview_qa') {
    if (typeof args?.csv !== 'string' || args.csv.length === 0) {
      return { ok: false, error: 'CSV_REQUIRED', message: 'Provide a non-empty "csv" string (header row + up to ' + PREVIEW_MAX_INPUT_ROWS + ' data rows).', charged: false };
    }
    let preview;
    try {
      preview = buildPreview(args.csv);
    } catch (e) {
      const code = String(e?.code || 'CSV_INVALID');
      return {
        ok: false, error: code, charged: false,
        message: code === 'ROW_LIMIT_EXCEEDED'
          ? 'Free preview QA accepts at most ' + PREVIEW_MAX_INPUT_ROWS + ' data rows; larger files use a paid tier (see atlas_data_qa_x402).'
          : 'The submitted CSV could not be parsed; check headers, quoting, and row widths.',
      };
    }
    return {
      ok: true, tier: 'preview', price_usdc: 0, stored: false,
      offer_status: qaActive ? 'ACTIVE' : 'PAUSED',
      message: 'Free preview: QA audit up to ' + PREVIEW_MAX_INPUT_ROWS + ' rows, first ' + PREVIEW_MAX_ROWS_RETURNED + ' cleaned rows only, nothing stored.'
        + (qaActive
          ? ' Full cleaned file + audit report + change log via the x402 tiers (atlas_data_qa_x402).'
          : ' Paid checkout is PAUSED — do not submit payment.'),
      ...preview,
      offer: publicOfferSummary({ active: qaActive, origin }),
    };
  }
  if (name === 'atlas_verify_preview') {
    if (args && typeof args === 'object' && args.hiring !== undefined) {
      const hiringValidation = validateHiringInput(args.hiring);
      if (!hiringValidation.ok) return { ok: false, ...hiringValidation, charged: false };
      const signal = await hiringSignals(fetchFn, hiringValidation.input);
      return {
        ok: true, preview: true, stored: false,
        hiring: truncateHiringResult(signal),
        paid_operations: VERIFY_OPERATIONS.map((op) => ({ id: op.id, price_usdc: op.price_usdc, endpoint: origin + op.path })),
      };
    }
    if (args && typeof args === 'object' && args.trust !== undefined) {
      const trustValidation = validateTrustInput(args.trust);
      if (!trustValidation.ok) return { ok: false, ...trustValidation, charged: false };
      const audit = await domainTrustAudit(fetchFn, trustValidation.input);
      return {
        ok: true, preview: true, stored: false,
        trust: truncateTrustResult(audit),
        paid_operations: VERIFY_OPERATIONS.map((op) => ({ id: op.id, price_usdc: op.price_usdc, endpoint: origin + op.path })),
      };
    }
    if (args && typeof args === 'object' && args.extract !== undefined) {
      const extractValidation = validateExtractInput(args.extract);
      if (!extractValidation.ok) return { ok: false, ...extractValidation, charged: false };
      const extracted = await extractMarkdown(fetchFn, extractValidation.input);
      if (!extracted.ok) return { ok: false, preview: true, stored: false, extract: extracted, charged: false };
      return {
        ok: true, preview: true, stored: false,
        extract: truncateExtractResult(extracted),
        paid_operations: VERIFY_OPERATIONS.map((op) => ({ id: op.id, price_usdc: op.price_usdc, endpoint: origin + op.path })),
      };
    }
    if (args && typeof args === 'object' && args.tech_stack !== undefined) {
      const techValidation = validateTechStackInput(args.tech_stack);
      if (!techValidation.ok) return { ok: false, ...techValidation, charged: false };
      const stack = await techStack(fetchFn, techValidation.input);
      if (!stack.ok) return { ok: false, preview: true, stored: false, tech_stack: stack, charged: false };
      return {
        ok: true, preview: true, stored: false,
        tech_stack: truncateTechStackResult(stack),
        paid_operations: VERIFY_OPERATIONS.map((op) => ({ id: op.id, price_usdc: op.price_usdc, endpoint: origin + op.path })),
      };
    }
    if (args && typeof args === 'object' && args.company_profile !== undefined) {
      const profileValidation = validateCompanyProfileInput(args.company_profile);
      if (!profileValidation.ok) return { ok: false, ...profileValidation, charged: false };
      const profile = await companyProfile(fetchFn, profileValidation.input);
      return {
        ok: true, preview: true, stored: false,
        company_profile: truncateCompanyProfileResult(profile),
        paid_operations: VERIFY_OPERATIONS.map((op) => ({ id: op.id, price_usdc: op.price_usdc, endpoint: origin + op.path })),
      };
    }
    if (args && typeof args === 'object' && args.agent_readiness !== undefined) {
      const readinessValidation = validateAgentReadinessInput(args.agent_readiness);
      if (!readinessValidation.ok) return { ok: false, ...readinessValidation, charged: false };
      const audit = await agentReadiness(fetchFn, readinessValidation.input);
      if (!audit.ok) return { ok: false, preview: true, stored: false, agent_readiness: audit, charged: false };
      return {
        ok: true, preview: true, stored: false,
        agent_readiness: truncateAgentReadinessResult(audit),
        paid_operations: VERIFY_OPERATIONS.map((op) => ({ id: op.id, price_usdc: op.price_usdc, endpoint: origin + op.path })),
      };
    }
    if (args && typeof args === 'object' && args.token_safety !== undefined) {
      const tokenValidation = validateTokenSafetyInput(args.token_safety);
      if (!tokenValidation.ok) return { ok: false, ...tokenValidation, charged: false };
      const safety = await tokenSafety(fetchFn, tokenValidation.input);
      if (!safety.ok) return { ok: false, preview: true, stored: false, token_safety: safety, charged: false };
      return {
        ok: true, preview: true, stored: false,
        token_safety: truncateTokenSafetyResult(safety),
        paid_operations: VERIFY_OPERATIONS.map((op) => ({ id: op.id, price_usdc: op.price_usdc, endpoint: origin + op.path })),
      };
    }
    for (const [key, spec] of Object.entries(NEW_PREVIEWS)) {
      if (args && typeof args === 'object' && args[key] !== undefined) {
        const v = spec.validate(args[key]);
        if (!v.ok) return { ok: false, ...v, charged: false };
        const out = await spec.run(fetchFn, v.input);
        if (!out.ok) return { ok: false, preview: true, stored: false, [key]: out, charged: false };
        return { ok: true, preview: true, stored: false, [key]: spec.truncate(out, v.input), paid_operations: VERIFY_OPERATIONS.map((op) => ({ id: op.id, price_usdc: op.price_usdc, endpoint: origin + op.path })) };
      }
    }
    if (args && typeof args === 'object' && args.leads !== undefined) {
      const leadValidation = validateLeadsInput(args, { preview: true });
      if (!leadValidation.ok) return { ok: false, ...leadValidation, charged: false };
      const qualified = await qualifyLeads(fetchFn, leadValidation.input.leads, { enrich: false });
      return {
        ok: true, preview: true, stored: false,
        outcome: qualified.outcome, summary: qualified.summary,
        segments: qualified.segments, leads: qualified.leads,
        paid_operations: VERIFY_OPERATIONS.map((op) => ({ id: op.id, price_usdc: op.price_usdc, endpoint: origin + op.path })),
        note: 'Free lead preview: verdict/segment/score only. The paid atlas_qualify_leads operation (0.99 USDC, up to 100 leads) adds public company enrichment per domain and the ready-to-import CSV.',
      };
    }
    const validation = validateVerifyInput('preview', args ?? {});
    if (!validation.ok) return { ok: false, ...validation, charged: false };
    const paidHint = {
      paid_operations: VERIFY_OPERATIONS.map((op) => ({ id: op.id, price_usdc: op.price_usdc, endpoint: origin + op.path })),
      note: 'Preview evidence is truncated (verdict/score/reasons). Paid operations return full MX/SPF/DMARC/RDAP/homepage evidence (enrich_company adds a source-attributed unverified Wikidata block); see the atlas_verify_* / atlas_enrich_company / atlas_qualify_leads tools for x402 instructions.',
    };
    if (validation.input.emails) {
      const { results, summary } = await verifyEmailsBatch(fetchFn, validation.input.emails);
      return {
        ok: true, preview: true, stored: false,
        results: results.map(truncateEmailResult),
        summary: { total: summary.total, accept: summary.accept, review: summary.review, reject: summary.reject },
        ...paidHint,
      };
    }
    const profile = await verifyDomain(fetchFn, validation.input.domain);
    return { ok: true, preview: true, stored: false, profile: truncateDomainProfile(profile), ...paidHint };
  }
  if (name === 'atlas_data_qa_x402') {
    return dataQaPaymentInstructions({ origin, qaActive, wallet, tierId: args?.tier });
  }
  const verifyOp = name.startsWith('atlas_') ? verifyOperationById(name.slice('atlas_'.length)) : null;
  if (verifyOp) {
    const validation = verifyOp.id === 'qualify_leads'
      ? validateLeadsInput(args ?? {})
      : verifyOp.id === 'hiring_signals'
        ? validateHiringInput(args ?? {})
        : verifyOp.id === 'domain_trust_audit'
          ? validateTrustInput(args ?? {})
          : verifyOp.id === 'extract_markdown'
            ? validateExtractInput(args ?? {})
            : verifyOp.id === 'tech_stack'
              ? validateTechStackInput(args ?? {})
              : verifyOp.id === 'company_profile'
                ? validateCompanyProfileInput(args ?? {})
                : verifyOp.id === 'agent_readiness'
                  ? validateAgentReadinessInput(args ?? {})
                  : verifyOp.id === 'token_safety'
                    ? validateTokenSafetyInput(args ?? {})
                    : NEW_PREVIEWS[verifyOp.id]
                      ? NEW_PREVIEWS[verifyOp.id].validate(args ?? {})
                      : validateVerifyInput(verifyOp.id, args ?? {});
    if (!validation.ok) return { ok: false, ...validation, charged: false };
    return verifyMcpPaymentInstructions(origin, verifyOp, { active: verifyActive, wallet });
  }
  return null; // unknown tool — caller maps to JSON-RPC -32602
}

const CORS_HEADERS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'POST, OPTIONS',
  'access-control-allow-headers': 'content-type, mcp-protocol-version, mcp-session-id',
  'access-control-expose-headers': 'MCP-Protocol-Version',
};

// Stateless public MCP handler. `qaActive`/`verifyActive` must come from
// the existing product/readiness gates; `wallet` is the public x402 payTo
// address (already published in every 402 challenge). No DB, no secrets.
export async function handlePublicMcp(request, {
  origin = '', qaActive = false, verifyActive = false, wallet = '',
  fetchFn = fetch, skipRateLimit = false,
} = {}) {
  const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...CORS_HEADERS, ...headers },
  });
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS_HEADERS });
  if (request.method !== 'POST') {
    // No server-initiated SSE stream on this stateless endpoint.
    return json({
      jsonrpc: '2.0', id: null,
      error: { code: -32000, message: 'Method Not Allowed: POST JSON-RPC to this stateless streamable-HTTP MCP endpoint.' },
      server: PUBLIC_MCP_SERVER_INFO, endpoint: origin + PUBLIC_MCP_PATH,
      transport: 'streamable-http', stateless: true, auth: 'none (public free tools only)',
      tools: PUBLIC_MCP_TOOL_NAMES,
    }, 405, { Allow: 'POST, OPTIONS' });
  }
  if (!skipRateLimit) {
    const limited = rateLimit(request, { bucket: 'public-mcp', limit: 30, windowMs: 60_000 });
    if (limited) return limited;
  }
  const tooBig = contentLengthPreReject(request, BODY_LIMITS.preview);
  if (tooBig) return tooBig;
  let msg;
  try {
    const bytes = await readBodyLimited(request, BODY_LIMITS.preview);
    msg = JSON.parse(new TextDecoder().decode(bytes));
  } catch (e) {
    if (e instanceof BodyTooLargeError) {
      return json({ jsonrpc: '2.0', id: null, error: { code: -32000, message: 'REQUEST_BODY_TOO_LARGE', data: { max_bytes: e.max_bytes } } }, 413);
    }
    return json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }, 400);
  }
  const headerVersion = request.headers.get('mcp-protocol-version');
  const protocolVersion = SUPPORTED_PROTOCOL_VERSIONS.includes(headerVersion)
    ? headerVersion : LATEST_PROTOCOL_VERSION;
  const versionHeader = { 'MCP-Protocol-Version': protocolVersion };
  if (!msg || typeof msg !== 'object' || Array.isArray(msg) || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') {
    return json({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request' } }, 400, versionHeader);
  }
  const isNotification = !Object.prototype.hasOwnProperty.call(msg, 'id');
  if (isNotification) {
    // notifications/initialized and any other client notification: accept.
    return new Response(null, { status: 202, headers: { ...CORS_HEADERS, ...versionHeader } });
  }
  const id = msg.id;
  const result = (payload) => json({ jsonrpc: '2.0', id, result: payload }, 200, versionHeader);
  const rpcError = (code, message) => json({ jsonrpc: '2.0', id, error: { code, message } }, 200, versionHeader);

  if (msg.method === 'initialize') {
    const requested = msg.params?.protocolVersion;
    const negotiated = SUPPORTED_PROTOCOL_VERSIONS.includes(requested) ? requested : LATEST_PROTOCOL_VERSION;
    return json({
      jsonrpc: '2.0', id,
      result: {
        protocolVersion: negotiated,
        capabilities: { tools: { listChanged: false } },
        serverInfo: PUBLIC_MCP_SERVER_INFO,
        instructions: 'ATLAS public MCP: free CSV pre-import QA preview (atlas_preview_qa), free email/domain verification preview (atlas_verify_preview), catalog/pricing (atlas_catalog), and x402 payment instructions for paid tiers. Paid work runs on the x402 HTTP endpoints; this endpoint never charges, settles payment, or stores inputs.',
      },
    }, 200, { 'MCP-Protocol-Version': negotiated });
  }
  if (msg.method === 'ping') return result({});
  if (msg.method === 'tools/list') return result({ tools: PUBLIC_MCP_TOOLS });
  if (msg.method !== 'tools/call') return rpcError(-32601, 'Method not found');

  const name = msg.params?.name;
  const args = (msg.params?.arguments && typeof msg.params.arguments === 'object' && !Array.isArray(msg.params.arguments))
    ? msg.params.arguments : {};
  if (typeof name !== 'string' || !PUBLIC_MCP_TOOL_NAMES.includes(name)) {
    return rpcError(-32602, 'Unknown tool');
  }
  // Preview tools do real (bounded) work: same 10/min budget as the HTTP
  // free-preview routes, on top of the endpoint-wide limiter.
  if (!skipRateLimit && (name === 'atlas_preview_qa' || name === 'atlas_verify_preview')) {
    const limited = rateLimit(request, { bucket: 'public-mcp-preview', limit: 10, windowMs: 60_000 });
    if (limited) return limited;
  }
  let out;
  try {
    out = await callPublicTool(name, args, { origin, qaActive, verifyActive, wallet, fetchFn });
  } catch {
    // Never leak internals to unauthenticated callers.
    return result({ isError: true, content: [{ type: 'text', text: 'TOOL_EXECUTION_FAILED' }] });
  }
  if (out === null) return rpcError(-32602, 'Unknown tool');
  const isError = out.ok === false;
  return result({
    content: [{ type: 'text', text: JSON.stringify(out) }],
    structuredContent: out,
    ...(isError ? { isError: true } : {}),
  });
}
