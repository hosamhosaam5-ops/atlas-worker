// ATLAS Verify HTTP handler: free preview + paid x402 operations.
//
// Ordering contract (same as the data-QA x402 route):
//   1. Rate limit + body cap before anything expensive.
//   2. PAYMENT-SIGNATURE presence/format/amount checked before the body
//      is parsed (an unpaid caller cannot force work).
//   3. Input validated BEFORE nonce claim/verify/settle — malformed
//      input is refused with 400 and never charged.
//   4. Settlement via src/core/x402-settle.js (nonce claimed atomically,
//      ambiguous outcomes lock the nonce for reconciliation).
//   5. Execution after settlement; upstream lookup failures degrade to
//      review/unknown inside the result, never to a paid failure.
//   6. Settlement recorded in order_ledger (tx, operation, amount,
//      payer wallet, verdict counts). Customer inputs (emails/domains)
//      are NOT stored anywhere.
//
// Paid operations run only while the atlas_verify_v1 product row is
// ACTIVE at the canonical price and readiness gates pass. The free
// preview always works and has no DB access at all.

import { BODY_LIMITS, BodyTooLargeError, contentLengthPreReject, readBodyLimited, rateLimit } from '../core/http-limits.js';
import { isLocalX402TestMode } from '../core/runtimeFlags.js';
import { getPaidOfferReadinessError } from '../core/paidOfferReadiness.js';
import { parsePaymentSignatureHeader, paymentRequirementsMatch, settleX402Payment } from '../core/x402-settle.js';
import { ensureOrderSchema } from '../orders/schema.js';
import { ensureCommercialSchema, upsertProduct } from '../commercial/control.js';
import {
  VERIFY_PRODUCT_ID, VERIFY_NAME, VERIFY_DESCRIPTION, VERIFY_CANONICAL_PRICE_USDC,
  VERIFY_OPERATIONS, verifyRequirements, publicVerifySummary,
} from './catalog.js';
import {
  validateVerifyInput, verifyEmail, verifyEmailsBatch, verifyDomain,
  enrichCompany, truncateEmailResult, truncateDomainProfile,
} from './engine.js';
import { validateLeadsInput, qualifyLeads } from './leads.js';
import { validateHiringInput, hiringSignals, truncateHiringResult } from './hiring.js';
import { validateTrustInput, domainTrustAudit, truncateTrustResult } from './trust.js';
import { validateExtractInput, extractMarkdown, truncateExtractResult } from './extract.js';
import { validateTechStackInput, techStack, truncateTechStackResult } from './techstack.js';
import { validateCompanyProfileInput, companyProfile, truncateCompanyProfileResult } from './company.js';
import { validateAgentReadinessInput, agentReadiness, truncateAgentReadinessResult } from './readiness.js';
import { validateTokenSafetyInput, tokenSafety, truncateTokenSafetyResult } from './tokensafety.js';
import { validateModelRouteInput, modelRoute, truncateModelRouteResult } from './modelroute.js';
import { validateVerticalSearchInput, verticalSearch, truncateVerticalSearchResult } from './verticalsearch.js';
import { validateFeedInput, feedReader, truncateFeedResult } from './feeds.js';
import { validatePlacesInput, placesSearch, truncatePlacesResult } from './places.js';
import { validateSiteQaInput, siteQa, truncateSiteQaResult } from './siteqa.js';
import { validateCardImageInput, cardImage, truncateCardImageResult } from './cardimage.js';
import { validateLinkSafetyInput, linkSafety, truncateLinkSafetyResult } from './linksafety.js';
import { validateDocExtractInput, docExtract, truncateDocExtractResult } from './docextract.js';
import { validatePageWatchInput, pageWatch, truncatePageWatchResult } from './pagewatch.js';
import { validateArabicTextInput, arabicText, truncateArabicTextResult } from './arabictext.js';
import { validateCurrencyInput, currencyConvert, truncateCurrencyResult } from './currency.js';
import { validatePhoneInput, phoneValidate, truncatePhoneResult } from './phone.js';
import { validatePageExtractInput, pageExtract, truncatePageExtractResult } from './pageextract.js';
import { validateDomainAvailInput, domainAvail, truncateDomainAvailResult } from './domainavail.js';

const NEW_OPS = {
  model_route: { validate: validateModelRouteInput, run: modelRoute, truncate: truncateModelRouteResult, previewKey: 'model_route' },
  vertical_search: { validate: validateVerticalSearchInput, run: verticalSearch, truncate: truncateVerticalSearchResult, previewKey: 'vertical_search' },
  feed_reader: { validate: validateFeedInput, run: feedReader, truncate: truncateFeedResult, previewKey: 'feed_reader' },
  places_search: { validate: validatePlacesInput, run: placesSearch, truncate: truncatePlacesResult, previewKey: 'places_search' },
  site_qa: { validate: validateSiteQaInput, run: siteQa, truncate: truncateSiteQaResult, previewKey: 'site_qa' },
  card_image: { validate: validateCardImageInput, run: cardImage, truncate: truncateCardImageResult, previewKey: 'card_image' },
  link_safety: { validate: validateLinkSafetyInput, run: linkSafety, truncate: truncateLinkSafetyResult, previewKey: 'link_safety' },
  doc_extract: { validate: validateDocExtractInput, run: docExtract, truncate: truncateDocExtractResult, previewKey: 'doc_extract' },
  page_watch: { validate: validatePageWatchInput, run: pageWatch, truncate: truncatePageWatchResult, previewKey: 'page_watch' },
  arabic_text: { validate: validateArabicTextInput, run: arabicText, truncate: truncateArabicTextResult, previewKey: 'arabic_text' },
  currency_convert: { validate: validateCurrencyInput, run: currencyConvert, truncate: truncateCurrencyResult, previewKey: 'currency_convert' },
  phone_validate: { validate: validatePhoneInput, run: phoneValidate, truncate: truncatePhoneResult, previewKey: 'phone_validate' },
  page_extract: { validate: validatePageExtractInput, run: pageExtract, truncate: truncatePageExtractResult, previewKey: 'page_extract' },
  domain_availability: { validate: validateDomainAvailInput, run: domainAvail, truncate: truncateDomainAvailResult, previewKey: 'domain_availability' },
};

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers },
  });
}

export async function atlasVerifyIsActive(db, env, requestUrl) {
  if (!isLocalX402TestMode(env, requestUrl) && getPaidOfferReadinessError(env)) return false;
  try {
    const p = await db.prepare('SELECT status,price_usdc FROM products WHERE product_id=?')
      .bind(VERIFY_PRODUCT_ID).first();
    return !!p && String(p.status) === 'ACTIVE'
      && Number(p.price_usdc) === VERIFY_CANONICAL_PRICE_USDC;
  } catch {
    return false;
  }
}

async function readJsonBody(request) {
  const tooBig = contentLengthPreReject(request, BODY_LIMITS.verify);
  if (tooBig) return { errorResponse: tooBig };
  let bytes;
  try {
    bytes = await readBodyLimited(request, BODY_LIMITS.verify);
  } catch (e) {
    if (e instanceof BodyTooLargeError) {
      return { errorResponse: json({ ok: false, error: 'REQUEST_BODY_TOO_LARGE', max_bytes: e.max_bytes }, 413) };
    }
    throw e;
  }
  try {
    return { body: JSON.parse(new TextDecoder().decode(bytes)) };
  } catch {
    return { errorResponse: json({ ok: false, error: 'INVALID_JSON_BODY', message: 'Send a JSON body. Not charged.' }, 400) };
  }
}

export async function handleVerifyPreview(request, { fetchFn = fetch, origin = '', skipRateLimit = false } = {}) {
  if (request.method !== 'POST') {
    return json({
      ok: false, error: 'METHOD_NOT_ALLOWED',
      message: 'POST JSON {"emails":["a@b.com", ...up to 10]}, {"domain":"acme.com"}, {"leads":[{"email":"a@b.com"}, ...up to 10]}, {"hiring":{"company":"stripe"}}, {"trust":{"domain":"acme.com"}}, or {"extract":{"url":"https://example.org/article"}}, or {"tech_stack":{"domain":"acme.com"}}, or {"company_profile":{"ticker":"AAPL"}}, or {"agent_readiness":{"domain":"acme.com"}}, or {"token_safety":{"token_address":"0x..."}}, {"model_route":{"task":"extraction"}}, {"vertical_search":{"query":"...","source":"sec"}}, {"feed_reader":{"feed_url":"https://..."}}, {"places_search":{"category":"restaurant","area":"Riyadh"}}, {"site_qa":{"domain":"acme.com"}}, {"card_image":{"title":"..."}}, {"link_safety":{"url":"https://..."}}, {"doc_extract":{"text":"INVOICE ..."}}, {"page_watch":{"url":"https://..."}}, {"arabic_text":{"text":"..."}}, {"currency_convert":{"from":"USD","to":"SAR","amount":100}}, {"phone_validate":{"phone":"+9665..."}}, {"page_extract":{"url":"https://..."}}, or {"domain_availability":{"name":"mybrand"}} to /v1/preview. Free, truncated evidence, nothing stored.',
    }, 405, { Allow: 'POST' });
  }
  if (!skipRateLimit) {
    const limited = rateLimit(request, { bucket: 'verify-preview', limit: 10, windowMs: 60_000 });
    if (limited) return limited;
  }
  const { body, errorResponse } = await readJsonBody(request);
  if (errorResponse) return errorResponse;
  const paidHintOps = VERIFY_OPERATIONS.map((op) => ({
    id: op.id, price_usdc: op.price_usdc, endpoint: origin + op.path,
  }));
  if (body && typeof body === 'object' && !Array.isArray(body) && body.hiring !== undefined) {
    const hiringValidation = validateHiringInput(body.hiring);
    if (!hiringValidation.ok) return json({ ok: false, ...hiringValidation, charged: false }, 400);
    const signal = await hiringSignals(fetchFn, hiringValidation.input);
    return json({
      ok: true, preview: true, stored: false,
      hiring: truncateHiringResult(signal),
      paid_operations: paidHintOps,
    });
  }
  if (body && typeof body === 'object' && !Array.isArray(body) && body.trust !== undefined) {
    const trustValidation = validateTrustInput(body.trust);
    if (!trustValidation.ok) return json({ ok: false, ...trustValidation, charged: false }, 400);
    const audit = await domainTrustAudit(fetchFn, trustValidation.input);
    return json({
      ok: true, preview: true, stored: false,
      trust: truncateTrustResult(audit),
      paid_operations: paidHintOps,
    });
  }
  if (body && typeof body === 'object' && !Array.isArray(body) && body.extract !== undefined) {
    const extractValidation = validateExtractInput(body.extract);
    if (!extractValidation.ok) return json({ ok: false, ...extractValidation, charged: false }, 400);
    const extracted = await extractMarkdown(fetchFn, extractValidation.input);
    if (!extracted.ok) return json({ ok: false, preview: true, stored: false, extract: extracted, paid_operations: paidHintOps }, 422);
    return json({
      ok: true, preview: true, stored: false,
      extract: truncateExtractResult(extracted),
      paid_operations: paidHintOps,
    });
  }
  if (body && typeof body === 'object' && !Array.isArray(body) && body.tech_stack !== undefined) {
    const techValidation = validateTechStackInput(body.tech_stack);
    if (!techValidation.ok) return json({ ok: false, ...techValidation, charged: false }, 400);
    const stack = await techStack(fetchFn, techValidation.input);
    if (!stack.ok) return json({ ok: false, preview: true, stored: false, tech_stack: stack, paid_operations: paidHintOps }, 422);
    return json({
      ok: true, preview: true, stored: false,
      tech_stack: truncateTechStackResult(stack),
      paid_operations: paidHintOps,
    });
  }
  if (body && typeof body === 'object' && !Array.isArray(body) && body.company_profile !== undefined) {
    const profileValidation = validateCompanyProfileInput(body.company_profile);
    if (!profileValidation.ok) return json({ ok: false, ...profileValidation, charged: false }, 400);
    const profile = await companyProfile(fetchFn, profileValidation.input);
    return json({
      ok: true, preview: true, stored: false,
      company_profile: truncateCompanyProfileResult(profile),
      paid_operations: paidHintOps,
    });
  }
  if (body && typeof body === 'object' && !Array.isArray(body) && body.agent_readiness !== undefined) {
    const readinessValidation = validateAgentReadinessInput(body.agent_readiness);
    if (!readinessValidation.ok) return json({ ok: false, ...readinessValidation, charged: false }, 400);
    const audit = await agentReadiness(fetchFn, readinessValidation.input);
    if (!audit.ok) return json({ ok: false, preview: true, stored: false, agent_readiness: audit, paid_operations: paidHintOps }, 422);
    return json({
      ok: true, preview: true, stored: false,
      agent_readiness: truncateAgentReadinessResult(audit),
      paid_operations: paidHintOps,
    });
  }
  if (body && typeof body === 'object' && !Array.isArray(body) && body.token_safety !== undefined) {
    const tokenValidation = validateTokenSafetyInput(body.token_safety);
    if (!tokenValidation.ok) return json({ ok: false, ...tokenValidation, charged: false }, 400);
    const safety = await tokenSafety(fetchFn, tokenValidation.input);
    if (!safety.ok) return json({ ok: false, preview: true, stored: false, token_safety: safety, paid_operations: paidHintOps }, 422);
    return json({
      ok: true, preview: true, stored: false,
      token_safety: truncateTokenSafetyResult(safety),
      paid_operations: paidHintOps,
    });
  }
  for (const spec of Object.values(NEW_OPS)) {
    if (body && typeof body === 'object' && !Array.isArray(body) && body[spec.previewKey] !== undefined) {
      const v = spec.validate(body[spec.previewKey]);
      if (!v.ok) return json({ ok: false, ...v, charged: false }, 400);
      const out = await spec.run(fetchFn, v.input);
      if (!out.ok) return json({ ok: false, preview: true, stored: false, [spec.previewKey]: out, paid_operations: paidHintOps }, 422);
      return json({ ok: true, preview: true, stored: false, [spec.previewKey]: spec.truncate(out, v.input), paid_operations: paidHintOps });
    }
  }
  if (body && typeof body === 'object' && !Array.isArray(body) && body.leads !== undefined) {
    const leadValidation = validateLeadsInput(body, { preview: true });
    if (!leadValidation.ok) return json({ ok: false, ...leadValidation, charged: false }, 400);
    const qualified = await qualifyLeads(fetchFn, leadValidation.input.leads, { enrich: false });
    return json({
      ok: true, preview: true, stored: false,
      outcome: qualified.outcome, summary: qualified.summary,
      segments: qualified.segments, leads: qualified.leads,
      paid_operations: paidHintOps,
      note: 'Free lead preview: verdict/segment/score only. The paid qualify_leads operation (0.99 USDC, up to 100 leads) adds public company enrichment per domain and the ready-to-import CSV.',
    });
  }
  const validation = validateVerifyInput('preview', body);
  if (!validation.ok) return json({ ok: false, ...validation, charged: false }, 400);

  const paidHint = {
    paid_operations: paidHintOps,
    note: 'Preview evidence is truncated (verdict/score/reasons). Paid operations return full MX/SPF/DMARC/RDAP/homepage evidence.',
  };
  if (validation.input.emails) {
    const { results, summary } = await verifyEmailsBatch(fetchFn, validation.input.emails);
    return json({
      ok: true, preview: true, stored: false,
      results: results.map(truncateEmailResult),
      summary: { total: summary.total, accept: summary.accept, review: summary.review, reject: summary.reject },
      ...paidHint,
    });
  }
  const profile = await verifyDomain(fetchFn, validation.input.domain);
  return json({
    ok: true, preview: true, stored: false,
    profile: truncateDomainProfile(profile),
    ...paidHint,
  });
}

async function executeOperation(fetchFn, operation, input) {
  if (operation.id === 'verify_email') return verifyEmail(fetchFn, input.email, { auth: true });
  if (operation.id === 'verify_emails_batch') return verifyEmailsBatch(fetchFn, input.emails);
  if (operation.id === 'verify_domain') return verifyDomain(fetchFn, input.domain);
  if (operation.id === 'enrich_company') return enrichCompany(fetchFn, input.domain, { companyName: input.company_name });
  if (operation.id === 'qualify_leads') return qualifyLeads(fetchFn, input.leads, { enrich: true });
  if (operation.id === 'hiring_signals') return hiringSignals(fetchFn, input);
  if (operation.id === 'domain_trust_audit') return domainTrustAudit(fetchFn, input);
  if (operation.id === 'extract_markdown') return extractMarkdown(fetchFn, input);
  if (operation.id === 'tech_stack') return techStack(fetchFn, input);
  if (operation.id === 'company_profile') return companyProfile(fetchFn, input);
  if (operation.id === 'agent_readiness') return agentReadiness(fetchFn, input);
  if (operation.id === 'token_safety') return tokenSafety(fetchFn, input);
  if (NEW_OPS[operation.id]) return NEW_OPS[operation.id].run(fetchFn, input);
  throw new Error('UNKNOWN_OPERATION');
}

function ledgerSummary(operation, result) {
  // Counts only — never customer emails/domains.
  if (operation.id === 'verify_emails_batch') return { operation: operation.id, ...result.summary };
  if (operation.id === 'verify_email') return { operation: operation.id, verdict: result.verdict };
  if (operation.id === 'verify_domain') return { operation: operation.id, mail_readiness: result.mail_readiness };
  if (operation.id === 'qualify_leads') return { operation: operation.id, ...result.summary };
  if (operation.id === 'hiring_signals') return { operation: operation.id, found: result.found, open_roles: result.open_roles ?? 0, ats: result.ats ?? null };
  if (operation.id === 'domain_trust_audit') return { operation: operation.id, found: result.found, score: result.score, grade: result.grade };
  if (operation.id === 'extract_markdown') return { operation: operation.id, word_count: result.word_count ?? 0, link_count: result.link_count ?? 0 };
  if (operation.id === 'tech_stack') return { operation: operation.id, detection_count: result.detection_count ?? 0 };
  if (operation.id === 'company_profile') return { operation: operation.id, found: result.found === true, sec_matched: result.match?.sec_matched === true, gleif_matched: result.match?.gleif_matched === true };
  if (operation.id === 'agent_readiness') return { operation: operation.id, score: result.score, grade: result.grade, checks_unknown: result.score_breakdown?.checks_unknown ?? 0 };
  if (operation.id === 'token_safety') return { operation: operation.id, verdict: result.verdict, score: result.score };
  if (operation.id === 'model_route') return { operation: operation.id, task: result.task, recommended: result.recommendation?.model ?? null };
  if (operation.id === 'vertical_search') return { operation: operation.id, source: result.source, result_count: result.result_count ?? 0 };
  if (operation.id === 'feed_reader') return { operation: operation.id, format: result.format, item_count: result.item_count ?? 0 };
  if (operation.id === 'places_search') return { operation: operation.id, category: result.category, result_count: result.result_count ?? 0 };
  if (operation.id === 'site_qa') return { operation: operation.id, score: result.score, grade: result.grade, broken_links: result.link_sample?.broken_count ?? 0 };
  if (operation.id === 'card_image') return { operation: operation.id, template: result.template, format: result.format };
  if (operation.id === 'link_safety') return { operation: operation.id, verdict: result.verdict, risk_score: result.risk_score };
  if (operation.id === 'doc_extract') return { operation: operation.id, kind: result.kind, line_items: result.line_items?.length ?? 0, warnings: result.warnings?.length ?? 0 };
  if (operation.id === 'page_watch') return { operation: operation.id, changed: result.changed, price_count: result.prices?.length ?? 0 };
  if (operation.id === 'arabic_text') return { operation: operation.id, category: result.category?.label ?? null, sentiment: result.sentiment?.label ?? null };
  if (operation.id === 'currency_convert') return { operation: operation.id, mode: result.mode ?? null };
  if (operation.id === 'phone_validate') return { operation: operation.id, count: result.count ?? 0, valid_count: result.valid_count ?? 0 };
  if (operation.id === 'page_extract') return { operation: operation.id, products: result.products?.length ?? 0, prices: result.prices?.length ?? 0 };
  if (operation.id === 'domain_availability') return { operation: operation.id, available: result.available?.length ?? 0, taken: result.taken?.length ?? 0 };
  return { operation: operation.id, mail_readiness: result.mail_readiness, homepage_fetched: result.homepage?.fetched === true, wikidata_matched: result.wikidata != null };
}

async function recordVerifyLedger(db, { orderId, txHash, operation, payerWallet, status, summary }) {
  const insert = () => db.prepare(
    `INSERT INTO order_ledger (order_id, client_email, tx_hash, status, payment_status,
       amount_paid, price_source, expected_amount, rows_in, rows_out, product_id,
       delivery_channel, delivery_status, qa_report, settlement_mode, chain_id,
       payer_wallet, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,datetime('now'))
     ON CONFLICT(order_id) DO NOTHING`,
  ).bind(
    orderId, '', txHash, status, 'PAID',
    operation.price_usdc, operation.price_source, operation.price_usdc,
    summary.total ?? 1, summary.total ?? 1, VERIFY_PRODUCT_ID,
    'api', status === 'DELIVERED' ? 'DELIVERED' : 'REVIEW_REQUIRED',
    JSON.stringify(summary), 'REAL', 'eip155:8453', payerWallet || null,
  ).run();
  try {
    await insert();
  } catch {
    // Local/test schema may not exist yet; production tables come from
    // migrations. Ensure once and retry — a paid delivery must still be
    // recorded for reconciliation and revenue accounting.
    await db.prepare(`CREATE TABLE IF NOT EXISTS order_ledger (
      order_id TEXT PRIMARY KEY, client_email TEXT, tx_hash TEXT, quote_ref TEXT,
      status TEXT, created_at TEXT DEFAULT (datetime('now')), updated_at TEXT, error TEXT)`).run();
    await ensureOrderSchema(db);
    await insert();
  }
}

export async function handleVerifyPaid(request, env, operation, { fetchFn = fetch, origin = '', skipRateLimit = false } = {}) {
  if (!['GET', 'HEAD', 'POST'].includes(request.method)) {
    return json({ ok: false, error: 'METHOD_NOT_ALLOWED', message: 'GET for the x402 challenge, POST with PAYMENT-SIGNATURE to run ' + operation.id + '.' }, 405, { Allow: 'GET, HEAD, POST' });
  }
  if (request.method === 'POST' && !skipRateLimit) {
    const limited = rateLimit(request, { bucket: 'verify-' + operation.id, limit: 30, windowMs: 60_000 });
    if (limited) return limited;
  }
  const localTestMode = isLocalX402TestMode(env, request.url);
  if (localTestMode) {
    // Test-only bootstrap, mirroring the data-QA route: never overwrites
    // an existing (possibly paused) production product row.
    await ensureCommercialSchema(env.DB);
    await env.DB.prepare(`CREATE TABLE IF NOT EXISTS order_ledger (
      order_id TEXT PRIMARY KEY, client_email TEXT, tx_hash TEXT, quote_ref TEXT,
      status TEXT, created_at TEXT DEFAULT (datetime('now')), updated_at TEXT, error TEXT)`).run();
    await ensureOrderSchema(env.DB);
    await env.DB.prepare(`CREATE TABLE IF NOT EXISTS execution_state (
      idempotency_key TEXT PRIMARY KEY, record_kind TEXT, status TEXT,
      payload_json TEXT DEFAULT '{}', error_code TEXT, updated_at TEXT)`).run();
    const existing = await env.DB.prepare('SELECT product_id FROM products WHERE product_id=?')
      .bind(VERIFY_PRODUCT_ID).first();
    if (!existing) {
      await upsertProduct(env.DB, {
        product_id: VERIFY_PRODUCT_ID, name: VERIFY_NAME, description: VERIFY_DESCRIPTION,
        unit: 'call', price_usdc: VERIFY_CANONICAL_PRICE_USDC,
        pricing_mode: 'FIXED_TIERS', status: 'ACTIVE',
      });
    }
  }
  if (!localTestMode) {
    const readinessError = getPaidOfferReadinessError(env);
    if (readinessError) {
      return json({ ok: false, error: 'VERIFY_NOT_READY', detail: readinessError, do_not_pay: true }, 503);
    }
  }
  const wallet = String(env.ATLAS_WALLET_ADDRESS || '').trim();
  if (!wallet) return json({ ok: false, error: 'X402_WALLET_NOT_CONFIGURED', do_not_pay: true }, 503);
  if (!await atlasVerifyIsActive(env.DB, env, request.url)) {
    return json({
      ok: false, error: 'VERIFY_NOT_ACTIVE', do_not_pay: true,
      message: 'ATLAS Verify paid operations are paused. Do not submit payment. The free preview at /v1/preview still works.',
      verify: publicVerifySummary({ active: false, origin }),
    }, 503);
  }

  const requirements = verifyRequirements(origin, operation, wallet);
  const paymentRequiredHeader = btoa(JSON.stringify(requirements));
  const challenge = (body, status = 402) => json(body, status, { 'PAYMENT-REQUIRED': paymentRequiredHeader });
  if (request.method === 'GET' || request.method === 'HEAD') {
    return new Response(request.method === 'HEAD' ? null : JSON.stringify(requirements), {
      status: 402,
      headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'PAYMENT-REQUIRED': paymentRequiredHeader },
    });
  }

  // Signature presence/format/amount before body parsing.
  const parsedSignature = parsePaymentSignatureHeader(request.headers.get('PAYMENT-SIGNATURE'));
  // x402 v2: the 402 BODY must carry the full PaymentRequired object
  // (resource + accepts), not only the PAYMENT-REQUIRED header — directory
  // readers that POST the declared method parse the body for payment terms.
  if (!parsedSignature.ok) return challenge({ ...requirements, ok: false, error: parsedSignature.error });
  const paymentPayload = parsedSignature.payload;
  if (!paymentRequirementsMatch(paymentPayload.accepted, requirements)) {
    return challenge({
      ...requirements,
      ok: false, error: 'PAYMENT_REQUIREMENTS_MISMATCH',
      message: 'Amount must exactly match ' + operation.id + ': '
        + requirements.accepts[0].amount + ' base units (' + operation.price_usdc
        + ' USDC) to the ATLAS wallet on Base. Not charged.',
    });
  }

  // Input validation BEFORE settlement: malformed input is never charged.
  const { body, errorResponse } = await readJsonBody(request);
  if (errorResponse) return errorResponse;
  const validation = operation.id === 'qualify_leads'
    ? validateLeadsInput(body)
    : operation.id === 'hiring_signals'
      ? validateHiringInput(body)
      : operation.id === 'domain_trust_audit'
        ? validateTrustInput(body)
        : operation.id === 'extract_markdown'
          ? validateExtractInput(body)
          : operation.id === 'tech_stack'
            ? validateTechStackInput(body)
            : operation.id === 'company_profile'
              ? validateCompanyProfileInput(body)
              : operation.id === 'agent_readiness'
                ? validateAgentReadinessInput(body)
                : operation.id === 'token_safety'
                  ? validateTokenSafetyInput(body)
                  : NEW_OPS[operation.id]
                    ? NEW_OPS[operation.id].validate(body)
                    : validateVerifyInput(operation.id, body);
  if (!validation.ok) {
    return json({ ok: false, ...validation, charged: false, operation_id: operation.id }, 400);
  }

  // extract_markdown / tech_stack / company_profile / agent_readiness / token_safety: run the read BEFORE settlement so a failed,
  // blocked, robots-disallowed, or empty read is never charged (cycle
  // 122 product #3 contract). The payment signature was already checked
  // above, so unpaid callers cannot force fetch work; the result is
  // delivered after settlement without refetching.
  let preflightResult = null;
  if (operation.id === 'extract_markdown' || operation.id === 'tech_stack' || operation.id === 'company_profile' || operation.id === 'agent_readiness' || operation.id === 'token_safety' || NEW_OPS[operation.id]) {
    preflightResult = operation.id === 'extract_markdown'
      ? await extractMarkdown(fetchFn, validation.input)
      : operation.id === 'tech_stack'
        ? await techStack(fetchFn, validation.input)
        : operation.id === 'company_profile'
          ? await companyProfile(fetchFn, validation.input)
          : operation.id === 'token_safety'
            ? await tokenSafety(fetchFn, validation.input)
            : NEW_OPS[operation.id]
              ? await NEW_OPS[operation.id].run(fetchFn, validation.input)
              : await agentReadiness(fetchFn, validation.input);
    if (!preflightResult.ok) {
      return json({ ok: false, ...preflightResult, charged: false, operation_id: operation.id }, 422);
    }
  }

  const settlement = await settleX402Payment({
    db: env.DB, env, fetchFn, paymentPayload,
    paymentRequirements: requirements.accepts[0],
    discovery: { resource: requirements.resource, extensions: requirements.extensions },
    productId: VERIFY_PRODUCT_ID,
    priceSource: operation.price_source,
    operationId: operation.id,
  });
  if (!settlement.ok) {
    return settlement.paymentRequired
      ? challenge({ ...requirements, ...settlement.body }, settlement.status)
      : json(settlement.body, settlement.status);
  }

  const orderId = 'X402-' + settlement.txHash.slice(2, 18);
  const paymentHeaders = { 'PAYMENT-RESPONSE': btoa(JSON.stringify(settlement.settleData)) };
  let result;
  try {
    result = preflightResult ?? await executeOperation(fetchFn, operation, validation.input);
  } catch (e) {
    // Settlement already succeeded; preserve the paid transaction for
    // reconciliation and tell the customer not to pay again.
    const summary = { operation: operation.id, error: String(e?.message || e).slice(0, 200) };
    try {
      await recordVerifyLedger(env.DB, {
        orderId, txHash: settlement.txHash, operation,
        payerWallet: settlement.payerWallet, status: 'REVIEW_REQUIRED', summary,
      });
    } catch { /* nonce record still proves settlement for reconciliation */ }
    return json({
      ok: false, pending: true, operation_id: operation.id, order_id: orderId,
      payment: settlement.settleData,
      message: 'Payment settled and recorded; delivery needs reconciliation. Do not pay again.',
    }, 202, paymentHeaders);
  }

  const summary = ledgerSummary(operation, result);
  try {
    await recordVerifyLedger(env.DB, {
      orderId, txHash: settlement.txHash, operation,
      payerWallet: settlement.payerWallet, status: 'DELIVERED', summary,
    });
  } catch { /* delivery still happens; nonce SETTLED record remains for reconciliation */ }

  return json({
    ok: true,
    product_id: VERIFY_PRODUCT_ID,
    operation_id: operation.id,
    price_usdc: operation.price_usdc,
    order_id: orderId,
    payment: settlement.settleData,
    stored_inputs: false,
    result,
  }, 200, paymentHeaders);
}
