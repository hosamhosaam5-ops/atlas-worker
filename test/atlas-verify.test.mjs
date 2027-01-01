// ATLAS Verify tests (2026-12-16): engine verdicts, batch dedupe,
// domain/enrichment provenance, SSRF guard, free preview, x402 payment
// amount mapping, malformed-input pre-settle rejection, discovery.
// All network is mocked — no live DNS, RDAP, homepage, facilitator,
// wallet, or funds.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import {
  parseEmail, normalizeDomain, typoSuggestion, verifyEmail,
  verifyEmailsBatch, verifyDomain, enrichCompany, validateVerifyInput,
  assertPublicHttpUrl, fetchPublic, VERIFY_LIMITS,
} from '../src/verify/engine.js';
import {
  VERIFY_PRODUCT_ID, VERIFY_OPERATIONS, VERIFY_DESCRIPTION, verifyOperationById,
  verifyRequirements, verifyPaymentInfo, verifyOpenApiPaths,
  verifyMcpPaymentInstructions, publicVerifySummary, verifyAgentSkill, withOpenApiResponseSchemas,
} from '../src/verify/catalog.js';
import { handleVerifyPreview, handleVerifyPaid, atlasVerifyIsActive } from '../src/verify/handler.js';
import { buildCatalog, ensureGrowthAssets } from '../src/autonomy/p2.js';
import { commerceManifest } from '../src/autonomy/p3.js';
import { agentCard } from '../src/autonomy/p1.js';
import { MCP_TOOLS, REQUIRED_SCOPE_BY_TOOL, FOUNDER_GATED_TOOLS } from '../src/mcp/tools-registry.js';

const WALLET = '0x1111111111111111111111111111111111111111';
const ORIGIN = 'http://localhost';

// ---- Mock network -------------------------------------------------------------

const DNS_FIXTURES = {
  'acme.com': {
    MX: [{ type: 15, data: '10 mail.acme.com.' }],
    TXT: [{ type: 16, data: '"v=spf1 include:_spf.google.com -all"' }],
    A: [{ type: 1, data: '93.184.216.34' }],
  },
  '_dmarc.acme.com': { TXT: [{ type: 16, data: '"v=DMARC1; p=reject; pct=100"' }] },
  'gmail.com': { MX: [{ type: 15, data: '5 gmail-smtp-in.l.google.com.' }], A: [{ type: 1, data: '142.250.0.1' }] },
  'nomx.com': { MX: [], A: [{ type: 1, data: '93.184.216.35' }] },
  'dead.com': { MX: [], A: [] },
  'nullmx.com': { MX: [{ type: 15, data: '0 .' }], A: [{ type: 1, data: '93.184.216.36' }] },
};

const HOMEPAGE_HTML = `<!doctype html><html lang="en"><head>
<title>Acme Inc — Widgets</title>
<meta property="og:site_name" content="Acme">
<meta name="description" content="Acme builds widgets for agents.">
<meta property="og:image" content="/logo.png">
<script type="application/ld+json">{"@type":"Organization","name":"Acme Inc","description":"Widget maker","logo":"https://acme.com/logo.png","sameAs":["https://www.linkedin.com/company/acme"],"email":"hello@acme.com","telephone":"+1-555-0100"}</script>
</head><body>
<a href="https://twitter.com/acme">Twitter</a>
<a href="mailto:sales@acme.com">Sales</a>
<a href="mailto:personal@gmail.com">Personal</a>
<a href="tel:+1-555-0199">Call</a>
</body></html>`;

function makeMockFetch(calls = { doh: [], facilitator: [], homepage: [], rdap: [] }) {
  return async (url, init = {}) => {
    const u = new URL(String(url));
    if (u.hostname === 'facilitator.test') {
      const body = JSON.parse(init.body);
      const nonce = body.paymentPayload.payload.authorization.nonce;
      calls.facilitator.push({ path: u.pathname, nonce, amount: body.paymentRequirements.amount });
      if (u.pathname === '/verify') {
        return Response.json(nonce.startsWith('invalid-')
          ? { isValid: false, invalidReason: 'synthetic_invalid' }
          : { isValid: true, invalidReason: null });
      }
      if (u.pathname === '/settle') {
        if (nonce.startsWith('uncertain-')) return Response.json({ success: false, errorReason: 'synthetic_unknown' }, { status: 503 });
        const tx = '0x' + Buffer.from(nonce.padEnd(32, '0')).toString('hex').slice(0, 64).padEnd(64, 'a');
        return Response.json({ success: true, transaction: tx });
      }
    }
    if (u.hostname === 'cloudflare-dns.com' || u.hostname === 'dns.google') {
      const name = u.searchParams.get('name');
      const type = u.searchParams.get('type');
      calls.doh.push({ name, type });
      if (name === 'flaky.com' || name.endsWith('.flaky.com')) throw new Error('synthetic DNS outage');
      if (name === 'nx.com' || name.endsWith('.nx.com')) {
        return Response.json({ Status: 3, AD: false, Answer: [] });
      }
      const fixture = DNS_FIXTURES[name] || {};
      return Response.json({ Status: 0, AD: true, Answer: fixture[type] || [] });
    }
    if (u.hostname === 'rdap.org') {
      calls.rdap.push(u.pathname);
      if (u.pathname === '/domain/acme.com') {
        return new Response(null, { status: 302, headers: { location: 'https://rdap.example-registry.test/domain/acme.com' } });
      }
      return Response.json({ errorCode: 404 }, { status: 404 });
    }
    if (u.hostname === 'rdap.example-registry.test') {
      return Response.json({
        ldhName: 'ACME.COM',
        status: ['client transfer prohibited'],
        events: [
          { eventAction: 'registration', eventDate: '2010-05-01T00:00:00Z' },
          { eventAction: 'expiration', eventDate: '2030-05-01T00:00:00Z' },
        ],
        entities: [{ roles: ['registrar'], vcardArray: ['vcard', [['version', {}, 'text', '4.0'], ['fn', {}, 'text', 'Example Registrar LLC']]] }],
        nameservers: [{ ldhName: 'NS1.ACME.COM' }],
      });
    }
    if (u.hostname === 'acme.com') {
      calls.homepage.push(u.toString());
      return new Response(HOMEPAGE_HTML, { status: 200, headers: { 'content-type': 'text/html' } });
    }
    if (u.hostname === 'www.wikidata.org') {
      return Response.json({ search: [] });
    }
    if (u.hostname === 'evil-redirect.com') {
      return new Response(null, { status: 302, headers: { location: 'https://169.254.169.254/latest/meta-data/' } });
    }
    if (u.hostname === 'loop.com') {
      return new Response(null, { status: 302, headers: { location: 'https://loop.com/' } });
    }
    throw new Error('unexpected mock fetch: ' + url);
  };
}

function makeD1() {
  const sqlite = new DatabaseSync(':memory:');
  const statement = (sql, params = []) => ({
    bind(...args) { return statement(sql, args); },
    async run() {
      const r = sqlite.prepare(sql).run(...params);
      return { success: true, meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } };
    },
    async first() { return sqlite.prepare(sql).get(...params) ?? null; },
    async all() { return { success: true, results: sqlite.prepare(sql).all(...params) }; },
  });
  return {
    _sqlite: sqlite,
    prepare(sql) { return statement(sql); },
    async exec(sql) { sqlite.exec(sql); return { count: 0, duration: 0 }; },
    async batch(statements) {
      const results = [];
      for (const stmt of statements) results.push(await stmt.run());
      return results;
    },
  };
}

function localEnv(db) {
  return {
    DB: db, DEV_MODE: '1', X402_TEST_MODE: '1',
    ATLAS_WALLET_ADDRESS: WALLET,
    X402_FACILITATOR_URL: 'https://facilitator.test',
    PAYMENT_PROVIDER: 'BASE_RPC', FILE_STORAGE: 'LOCAL', DELIVERY_PROVIDER: 'API',
  };
}

function signatureFor(operation, nonce, amountOverride = null) {
  const req = verifyRequirements(ORIGIN, operation, WALLET);
  const accepted = { ...req.accepts[0] };
  delete accepted.extra;
  delete accepted.maxTimeoutSeconds;
  if (amountOverride) accepted.amount = amountOverride;
  return Buffer.from(JSON.stringify({
    x402Version: 2, accepted,
    payload: { authorization: { nonce, from: '0x' + 'a'.repeat(40) } },
  })).toString('base64');
}

function paidRequest(operation, body, nonce, amountOverride = null) {
  return new Request(ORIGIN + operation.path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'PAYMENT-SIGNATURE': signatureFor(operation, nonce, amountOverride) },
    body: JSON.stringify(body),
  });
}

// ---- Catalog / pricing ----------------------------------------------------------

test('catalog: operation prices map to exact x402 base units', () => {
  assert.deepEqual(VERIFY_OPERATIONS.map((op) => [op.id, op.path, op.price_usdc]), [
    ['verify_email', '/v1/verify/email', 0.002],
    ['verify_emails_batch', '/v1/verify/emails', 0.04],
    ['verify_domain', '/v1/verify/domain', 0.002],
    ['enrich_company', '/v1/enrich/company', 0.008],
    ['qualify_leads', '/v1/leads/qualify', 0.99],
    ['hiring_signals', '/v1/hiring/signals', 0.004],
    ['domain_trust_audit', '/v1/domain/trust', 0.004],
    ['extract_markdown', '/v1/extract/markdown', 0.0015],
    ['tech_stack', '/v1/tech/stack', 0.0012],
    ['company_profile', '/v1/company/profile', 0.004],
    ['agent_readiness', '/v1/agent/readiness', 0.003],
    ['token_safety', '/v1/token/safety', 0.008],
    ['model_route', '/v1/model/route', 0.002],
    ['vertical_search', '/v1/search/vertical', 0.005],
    ['feed_reader', '/v1/feed/read', 0.002],
    ['places_search', '/v1/places/search', 0.0015],
    ['site_qa', '/v1/site/qa', 0.004],
    ['card_image', '/v1/image/card', 0.002],
    ['link_safety', '/v1/link/safety', 0.002],
    ['doc_extract', '/v1/doc/extract', 0.002],
    ['page_watch', '/v1/page/watch', 0.0015],
    ['arabic_text', '/v1/arabic/text', 0.002],
    ['currency_convert', '/v1/currency/convert', 0.0015],
    ['phone_validate', '/v1/phone/validate', 0.0008],
    ['page_extract', '/v1/page/extract', 0.002],
    ['domain_availability', '/v1/domain/availability', 0.002],
  ]);
  const amounts = Object.fromEntries(VERIFY_OPERATIONS.map((op) => [
    op.id, verifyRequirements(ORIGIN, op, WALLET).accepts[0].amount,
  ]));
  assert.deepEqual(amounts, {
    verify_email: '2000', verify_emails_batch: '40000',
    verify_domain: '2000', enrich_company: '8000', qualify_leads: '990000', hiring_signals: '4000', domain_trust_audit: '4000', extract_markdown: '1500', tech_stack: '1200', company_profile: '4000', agent_readiness: '3000', token_safety: '8000', model_route: '2000', vertical_search: '5000', feed_reader: '2000', places_search: '1500', site_qa: '4000', card_image: '2000', link_safety: '2000', doc_extract: '2000', page_watch: '1500', arabic_text: '2000', currency_convert: '1500', phone_validate: '800', page_extract: '2000', domain_availability: '2000',
  });
  for (const op of VERIFY_OPERATIONS) {
    const info = verifyPaymentInfo(ORIGIN, op, WALLET);
    assert.equal(info.protocol, 'x402');
    assert.equal(info.network, 'eip155:8453');
    assert.equal(info.payTo, WALLET);
    assert.equal(info.accepts[0].extra.operation_id, op.id);
  }
  const paths = verifyOpenApiPaths(ORIGIN, WALLET);
  assert.ok(paths['/v1/preview'].post);
  for (const op of VERIFY_OPERATIONS) {
    assert.equal(paths[op.path].post['x-payment-info'].price_usdc, op.price_usdc, op.id);
    assert.equal(paths[op.path].get['x-payment-info'].amount_base_units,
      verifyRequirements(ORIGIN, op, WALLET).accepts[0].amount);
  }
  const paused = publicVerifySummary({ active: false, origin: ORIGIN });
  assert.equal(paused.offer_status, 'PAUSED');
  assert.match(paused.message, /Do not submit payment/);
  assert.equal(paused.honesty.catch_all, 'unknown');
  assert.equal(paused.honesty.smtp_probe, 'not_performed');
});

test('MCP payment instructions: challenge when active, do-not-pay when paused, never executes', () => {
  const op = verifyOperationById('verify_emails_batch');
  const active = verifyMcpPaymentInstructions(ORIGIN, op, { active: true, wallet: WALLET });
  assert.equal(active.payment_required, true);
  assert.equal(active.price_usdc, 0.04);
  assert.equal(active.challenge.accepts[0].amount, '40000');
  assert.match(active.note, /MCP does not settle payment/);
  const paused = verifyMcpPaymentInstructions(ORIGIN, op, { active: false, wallet: WALLET });
  assert.equal(paused.ok, false);
  assert.equal(paused.do_not_pay, true);
  for (const name of ['verify_email', 'verify_emails_batch', 'verify_domain', 'enrich_company']) {
    assert.ok(MCP_TOOLS.some((t) => t.name === name), name);
    assert.equal(REQUIRED_SCOPE_BY_TOOL[name], 'mcp:read');
    assert.ok(!FOUNDER_GATED_TOOLS.has(name), name + ' is a read-scope instruction tool');
  }
});

// ---- Engine ---------------------------------------------------------------------

test('syntax, normalization, typo suggestion, reserved domains', () => {
  assert.equal(parseEmail('Jane.Doe+tag@ACME.com').ok, true);
  assert.equal(parseEmail('bad..dots@gmail.com').ok, false);
  assert.equal(parseEmail('no-at-sign.com').reasons[0], 'missing_at');
  assert.equal(parseEmail('a@[127.0.0.1]').reasons.includes('ip_literal_unsupported'), true);
  assert.equal(normalizeDomain('https://www.Acme.com/path'), 'acme.com');
  assert.equal(normalizeDomain('foo_bar.com'), null);
  assert.equal(normalizeDomain('localhost'), null);
  assert.equal(typoSuggestion('gmial.com'), 'gmail.com');
  assert.equal(typoSuggestion('gmail.com'), null);
  assert.equal(typoSuggestion('acme.com'), null);
});

test('verifyEmail verdicts: accept/review/reject with honest evidence', async () => {
  const fetchFn = makeMockFetch();
  const accept = await verifyEmail(fetchFn, 'jane@acme.com');
  assert.equal(accept.verdict, 'accept');
  assert.equal(accept.deliverability, 'low_observed_risk');
  assert.equal(accept.checks.mx.hosts[0].host, 'mail.acme.com');
  assert.equal(accept.checks.spf.policy, 'hardfail');
  assert.equal(accept.checks.dmarc.policy, 'reject');
  assert.equal(accept.checks.catch_all, 'unknown');
  assert.equal(accept.checks.smtp_probe, 'not_performed');
  assert.match(accept.verdict_meaning, /Not a delivery guarantee/);

  const role = await verifyEmail(fetchFn, 'info@acme.com');
  assert.equal(role.verdict, 'review');
  assert.ok(role.reasons.includes('role_account'));

  const disposable = await verifyEmail(fetchFn, 'x@mailinator.com');
  assert.equal(disposable.verdict, 'reject');
  assert.ok(disposable.reasons.includes('disposable_domain'));

  const reserved = await verifyEmail(fetchFn, 'x@example.com');
  assert.equal(reserved.verdict, 'reject');
  assert.ok(reserved.reasons.includes('reserved_domain'));

  const nx = await verifyEmail(fetchFn, 'x@nx.com');
  assert.equal(nx.verdict, 'reject');
  assert.ok(nx.reasons.includes('domain_nxdomain'));

  const nullMx = await verifyEmail(fetchFn, 'x@nullmx.com');
  assert.equal(nullMx.verdict, 'reject');
  assert.ok(nullMx.reasons.includes('null_mx_no_mail_accepted'));

  const noRoute = await verifyEmail(fetchFn, 'x@dead.com');
  assert.equal(noRoute.verdict, 'reject');
  assert.ok(noRoute.reasons.includes('no_mail_route_no_mx_no_a'));

  const implicit = await verifyEmail(fetchFn, 'x@nomx.com');
  assert.equal(implicit.verdict, 'review');
  assert.ok(implicit.reasons.includes('no_mx_implicit_a_fallback'));

  // Upstream DNS failure is review/unknown, never reject.
  const flaky = await verifyEmail(fetchFn, 'x@flaky.com');
  assert.equal(flaky.verdict, 'review');
  assert.ok(flaky.reasons.includes('dns_unknown_upstream'));

  const typo = await verifyEmail(fetchFn, 'jane@gmial.com');
  // gmial.com has no mail route in the fixture, so reject is truthful;
  // the typo suggestion still rides along as evidence. A typo domain
  // WITH a mail route would be review/possible_domain_typo.
  assert.equal(typo.verdict, 'reject');
  assert.equal(typo.checks.typo_suggestion, 'gmail.com');
  assert.ok(typo.reasons.includes('possible_domain_typo'));

  const free = await verifyEmail(fetchFn, 'jane@gmail.com');
  assert.equal(free.checks.free_provider, true);
  assert.equal(free.verdict, 'accept');
});

test('batch: domain dedupe, summary counts, unique-domain cap degrades to review', async () => {
  const calls = { doh: [], facilitator: [], homepage: [], rdap: [] };
  const fetchFn = makeMockFetch(calls);
  const { results, summary } = await verifyEmailsBatch(fetchFn, [
    'a@acme.com', 'b@acme.com', 'info@acme.com', 'x@mailinator.com', 'not-an-email',
  ]);
  assert.deepEqual(
    { total: summary.total, accept: summary.accept, review: summary.review, reject: summary.reject },
    { total: 5, accept: 2, review: 1, reject: 2 },
  );
  assert.equal(summary.unique_domains, 1);
  assert.equal(calls.doh.filter((c) => c.name === 'acme.com' && c.type === 'MX').length, 1, 'domain resolved once');

  const many = Array.from({ length: 45 }, (_, i) => 'u@domain' + i + '.com');
  const capped = await verifyEmailsBatch(makeMockFetch(), many);
  assert.equal(capped.summary.domains_resolved, VERIFY_LIMITS.batch_max_unique_domains);
  assert.equal(capped.summary.domains_over_limit, 5);
  assert.ok(capped.results.slice(40).every(
    (r) => r.verdict === 'review' && r.reasons.includes('domain_resolution_limit'),
  ));
});

test('domain profile + enrichment: provenance, honest nulls, same-domain contacts only', async () => {
  const fetchFn = makeMockFetch();
  const profile = await verifyDomain(fetchFn, 'acme.com');
  assert.equal(profile.mail_readiness, 'accept');
  assert.equal(profile.dns.spf.policy, 'hardfail');
  assert.equal(profile.dns.dmarc.policy, 'reject');
  assert.equal(profile.rdap.registrar, 'Example Registrar LLC');
  assert.ok(profile.rdap.age_days > 5000);

  const enriched = await enrichCompany(fetchFn, 'acme.com');
  assert.equal(enriched.company.name.value, 'Acme Inc');
  assert.equal(enriched.company.name.source, 'homepage_json_ld');
  assert.equal(enriched.company.description.value, 'Widget maker');
  assert.equal(enriched.company.socials.value.linkedin, 'https://www.linkedin.com/company/acme');
  assert.equal(enriched.company.socials.value.twitter, 'https://twitter.com/acme');
  assert.ok(enriched.company.contact_emails.value.includes('sales@acme.com'));
  assert.ok(enriched.company.contact_emails.value.includes('hello@acme.com'));
  assert.ok(!enriched.company.contact_emails.value.includes('personal@gmail.com'),
    'third-party personal addresses are not harvested');
  assert.equal(enriched.company.registrar.source, 'rdap');
  assert.equal(enriched.homepage.fetched, true);
  assert.equal(enriched.wikidata, null, 'no exact-label Wikidata match => explicit null block');

  // Unreachable homepage + unregistered RDAP: nulls, not guesses, no throw.
  const bare = await enrichCompany(fetchFn, 'dead.com');
  assert.equal(bare.company.name.value, null);
  assert.equal(bare.company.name.source, null);
  assert.equal(bare.homepage.fetched, false);
  assert.match(bare.provenance_note, /never guessed/);
});

test('SSRF guard: private/metadata/port/credential blocked, redirect hops re-checked', async () => {
  for (const url of [
    'https://169.254.169.254/latest/meta-data/', 'https://127.0.0.1/', 'https://10.0.0.5/',
    'https://192.168.1.1/', 'https://[::1]/', 'https://metadata.google.internal/',
    'https://user:pass@acme.com/', 'https://acme.com:8443/', 'ftp://acme.com/',
    'https://foo.internal/', 'https://localhost/',
  ]) {
    assert.throws(() => assertPublicHttpUrl(url), /SSRF_/, url);
  }
  assert.equal(assertPublicHttpUrl('https://acme.com/').hostname, 'acme.com');
  const fetchFn = makeMockFetch();
  await assert.rejects(fetchPublic(fetchFn, 'https://evil-redirect.com/'), /SSRF_PRIVATE_HOST_BLOCKED/);
  const loop = await fetchPublic(fetchFn, 'https://loop.com/');
  assert.equal(loop.ok, false);
  assert.equal(loop.error, 'TOO_MANY_REDIRECTS');
});

test('input validation: malformed shapes refused, batch invalids are verdicts', () => {
  assert.equal(validateVerifyInput('verify_email', { email: 'not-an-email' }).ok, false);
  assert.equal(validateVerifyInput('verify_email', { email: 'jane@acme.com' }).ok, true);
  assert.equal(validateVerifyInput('verify_emails_batch', { emails: 'x' }).ok, false);
  assert.equal(validateVerifyInput('verify_emails_batch', { emails: [] }).ok, false);
  assert.equal(validateVerifyInput('verify_emails_batch',
    { emails: Array.from({ length: 101 }, () => 'a@b.com') }).error, 'BATCH_TOO_LARGE');
  assert.equal(validateVerifyInput('verify_emails_batch',
    { emails: ['ok@acme.com', 'garbage'] }).ok, true);
  assert.equal(validateVerifyInput('verify_domain', { domain: 'not a domain' }).ok, false);
  assert.equal(validateVerifyInput('enrich_company', { domain: 'acme.com' }).ok, true);
  assert.equal(validateVerifyInput('preview', { emails: Array.from({ length: 11 }, () => 'a@b.com') }).ok, false);
  assert.equal(validateVerifyInput('preview', { emails: ['a@b.com'], domain: 'acme.com' }).ok, false);
});

// ---- Handler --------------------------------------------------------------------

test('preview: free, truncated evidence, no storage, caps enforced', async () => {
  const fetchFn = makeMockFetch();
  const res = await handleVerifyPreview(new Request(ORIGIN + '/v1/preview', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ emails: ['jane@acme.com', 'info@acme.com', 'x@mailinator.com'] }),
  }), { fetchFn, origin: ORIGIN, skipRateLimit: true });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.preview, true);
  assert.equal(body.stored, false);
  assert.deepEqual(body.results.map((r) => r.verdict), ['accept', 'review', 'reject']);
  assert.equal(body.results[0].evidence, 'truncated_preview');
  assert.equal(body.results[0].checks, undefined, 'evidence detail is the paid part');
  assert.ok(body.paid_operations.some((op) => op.id === 'verify_emails_batch' && op.price_usdc === 0.04));

  const domainRes = await handleVerifyPreview(new Request(ORIGIN + '/v1/preview', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ domain: 'acme.com' }),
  }), { fetchFn, origin: ORIGIN, skipRateLimit: true });
  const domainBody = await domainRes.json();
  assert.equal(domainBody.profile.mail_readiness, 'accept');
  assert.equal(domainBody.profile.mx_present, true);
  assert.equal(domainBody.profile.dns, undefined);

  const tooMany = await handleVerifyPreview(new Request(ORIGIN + '/v1/preview', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ emails: Array.from({ length: 11 }, () => 'a@acme.com') }),
  }), { fetchFn, origin: ORIGIN, skipRateLimit: true });
  assert.equal(tooMany.status, 400);
});

test('paid flow: challenge, exact-amount settle, ledger without stored inputs, nonce replay refused', async () => {
  const db = makeD1();
  const env = localEnv(db);
  const calls = { doh: [], facilitator: [], homepage: [], rdap: [] };
  const fetchFn = makeMockFetch(calls);
  const op = verifyOperationById('verify_email');

  const challenge = await handleVerifyPaid(
    new Request(ORIGIN + op.path), env, op, { fetchFn, origin: ORIGIN, skipRateLimit: true });
  assert.equal(challenge.status, 402);
  const challengeBody = await challenge.json();
  assert.equal(challengeBody.accepts[0].amount, '2000');
  assert.equal(challengeBody.accepts[0].payTo, WALLET);
  assert.ok(challenge.headers.get('PAYMENT-REQUIRED'));

  const noSig = await handleVerifyPaid(new Request(ORIGIN + op.path, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'jane@acme.com' }),
  }), env, op, { fetchFn, origin: ORIGIN, skipRateLimit: true });
  assert.equal(noSig.status, 402);
  assert.equal(calls.facilitator.length, 0);

  const wrongAmount = await handleVerifyPaid(
    paidRequest(op, { email: 'jane@acme.com' }, 'nonce-wrong-amount', '40000'),
    env, op, { fetchFn, origin: ORIGIN, skipRateLimit: true });
  assert.equal(wrongAmount.status, 402);
  assert.equal((await wrongAmount.json()).error, 'PAYMENT_REQUIREMENTS_MISMATCH');
  assert.equal(calls.facilitator.length, 0, 'mismatched amount never reaches facilitator');

  const ok = await handleVerifyPaid(
    paidRequest(op, { email: 'jane@acme.com' }, 'nonce-verify-1'),
    env, op, { fetchFn, origin: ORIGIN, skipRateLimit: true });
  assert.equal(ok.status, 200);
  const okBody = await ok.json();
  assert.equal(okBody.result.verdict, 'accept');
  assert.equal(okBody.price_usdc, 0.002);
  assert.equal(okBody.stored_inputs, false);
  assert.ok(ok.headers.get('PAYMENT-RESPONSE'));
  assert.deepEqual(calls.facilitator.map((c) => [c.path, c.amount]),
    [['/verify', '2000'], ['/settle', '2000']]);

  const ledger = db._sqlite.prepare(
    'SELECT status,price_source,expected_amount,product_id,qa_report,client_email FROM order_ledger').all();
  assert.equal(ledger.length, 1);
  assert.equal(ledger[0].status, 'DELIVERED');
  assert.equal(ledger[0].price_source, 'X402_VERIFY_EMAIL');
  assert.equal(ledger[0].product_id, VERIFY_PRODUCT_ID);
  assert.ok(!JSON.stringify(ledger).includes('jane@acme.com'), 'customer input not stored');
  const nonceRow = db._sqlite.prepare(
    "SELECT status,payload_json FROM execution_state WHERE record_kind='x402_nonce'").get();
  assert.equal(nonceRow.status, 'SETTLED');
  assert.ok(!nonceRow.payload_json.includes('jane@acme.com'));

  const replay = await handleVerifyPaid(
    paidRequest(op, { email: 'jane@acme.com' }, 'nonce-verify-1'),
    env, op, { fetchFn, origin: ORIGIN, skipRateLimit: true });
  assert.equal(replay.status, 409);
  assert.equal(calls.facilitator.length, 2, 'replay never reaches facilitator');
});

test('malformed input is refused BEFORE settlement and never charged', async () => {
  const db = makeD1();
  const env = localEnv(db);
  const calls = { doh: [], facilitator: [], homepage: [], rdap: [] };
  const fetchFn = makeMockFetch(calls);

  const cases = [
    ['verify_email', { email: 'not-an-email' }],
    ['verify_email', {}],
    ['verify_emails_batch', { emails: [] }],
    ['verify_emails_batch', { emails: Array.from({ length: 101 }, () => 'a@b.com') }],
    ['verify_domain', { domain: 'not a domain' }],
    ['enrich_company', { domain: 42 }],
  ];
  for (const [id, body] of cases) {
    const op = verifyOperationById(id);
    const res = await handleVerifyPaid(
      paidRequest(op, body, 'nonce-malformed-' + id), env, op,
      { fetchFn, origin: ORIGIN, skipRateLimit: true });
    assert.equal(res.status, 400, id + ' ' + JSON.stringify(body).slice(0, 40));
    assert.equal((await res.json()).charged, false);
  }
  assert.equal(calls.facilitator.length, 0, 'facilitator never called for malformed input');
  const nonces = db._sqlite.prepare(
    "SELECT COUNT(*) AS c FROM execution_state WHERE record_kind='x402_nonce'").get();
  assert.equal(nonces.c, 0, 'no nonce claimed for malformed input');
});

test('paid batch/domain/enrich amounts and delivery; paused product refuses payment', async () => {
  const db = makeD1();
  const env = localEnv(db);
  const calls = { doh: [], facilitator: [], homepage: [], rdap: [] };
  const fetchFn = makeMockFetch(calls);

  const batch = verifyOperationById('verify_emails_batch');
  const batchRes = await handleVerifyPaid(
    paidRequest(batch, { emails: ['a@acme.com', 'info@acme.com', 'x@mailinator.com'] }, 'nonce-batch-1'),
    env, batch, { fetchFn, origin: ORIGIN, skipRateLimit: true });
  assert.equal(batchRes.status, 200);
  const batchBody = await batchRes.json();
  assert.deepEqual(
    [batchBody.result.summary.accept, batchBody.result.summary.review, batchBody.result.summary.reject],
    [1, 1, 1],
  );

  const domain = verifyOperationById('verify_domain');
  const domainRes = await handleVerifyPaid(
    paidRequest(domain, { domain: 'acme.com' }, 'nonce-domain-1'),
    env, domain, { fetchFn, origin: ORIGIN, skipRateLimit: true });
  assert.equal((await domainRes.json()).result.mail_readiness, 'accept');

  const enrich = verifyOperationById('enrich_company');
  const enrichRes = await handleVerifyPaid(
    paidRequest(enrich, { domain: 'acme.com' }, 'nonce-enrich-1'),
    env, enrich, { fetchFn, origin: ORIGIN, skipRateLimit: true });
  assert.equal((await enrichRes.json()).result.company.name.value, 'Acme Inc');

  assert.deepEqual(calls.facilitator.filter((c) => c.path === '/settle').map((c) => c.amount),
    ['40000', '2000', '8000']);

  // Pause: paid endpoints refuse with do-not-pay, preview unaffected.
  db._sqlite.prepare("UPDATE products SET status='PAUSED' WHERE product_id=?").run(VERIFY_PRODUCT_ID);
  assert.equal(await atlasVerifyIsActive(db, env, ORIGIN + '/v1/verify/email'), false);
  const paused = await handleVerifyPaid(
    paidRequest(domain, { domain: 'acme.com' }, 'nonce-paused-1'),
    env, domain, { fetchFn, origin: ORIGIN, skipRateLimit: true });
  assert.equal(paused.status, 503);
  assert.equal((await paused.json()).do_not_pay, true);
});

// ---- Discovery builders -----------------------------------------------------------

test('discovery: catalog/commerce/agent-card/llms carry verify only when active', async () => {
  const db = makeD1();
  db._sqlite.exec(`CREATE TABLE products (product_id TEXT PRIMARY KEY, name TEXT, description TEXT,
    unit TEXT, price_usdc REAL, pricing_mode TEXT, status TEXT, version INTEGER,
    created_at TEXT, updated_at TEXT)`);
  const insert = db._sqlite.prepare(
    'INSERT INTO products (product_id,name,description,unit,price_usdc,pricing_mode,status,version) VALUES (?,?,?,?,?,?,?,1)');
  insert.run('atlas_ai_data_qa_v1', 'ATLAS Pre-Import Data QA', 'qa', 'order', 15, 'FIXED_TIERS', 'ACTIVE');
  insert.run(VERIFY_PRODUCT_ID, 'ATLAS Verify', 'verify', 'call', 0.002, 'FIXED_PER_OPERATION', 'ACTIVE');

  const catalog = await buildCatalog(db, ORIGIN);
  const verifyProduct = catalog.products.find((p) => p.id === VERIFY_PRODUCT_ID);
  assert.equal(verifyProduct.pricing_mode, 'FIXED_PER_OPERATION');
  assert.deepEqual(verifyProduct.operations.map((op) => [op.id, op.price_usdc]), [
    ['verify_email', 0.002], ['verify_emails_batch', 0.04],
    ['verify_domain', 0.002], ['enrich_company', 0.008], ['qualify_leads', 0.99], ['hiring_signals', 0.004], ['domain_trust_audit', 0.004], ['extract_markdown', 0.0015], ['tech_stack', 0.0012], ['company_profile', 0.004], ['agent_readiness', 0.003], ['token_safety', 0.008], ['model_route', 0.002], ['vertical_search', 0.005], ['feed_reader', 0.002], ['places_search', 0.0015], ['site_qa', 0.004], ['card_image', 0.002], ['link_safety', 0.002], ['doc_extract', 0.002], ['page_watch', 0.0015], ['arabic_text', 0.002], ['currency_convert', 0.0015], ['phone_validate', 0.0008], ['page_extract', 0.002], ['domain_availability', 0.002],
  ]);
  assert.equal(catalog.verify.offer_status, 'ACTIVE');
  assert.equal(catalog.discovery.verify_operations.verify_email, ORIGIN + '/v1/verify/email');

  await ensureGrowthAssets(db, ORIGIN);
  // Read the persisted asset straight from DB: getGrowthAsset was removed in
  // cycle 44 when GET routes stopped reading growth_assets (dead export).
  const llmsRow = db._sqlite.prepare(
    "SELECT content FROM growth_assets WHERE slug=? AND status='PUBLISHED'").get('llms.txt');
  assert.ok(llmsRow, 'llms.txt growth asset persisted as PUBLISHED');
  const llms = llmsRow.content;
  assert.match(llms, /ATLAS Verify verify_emails_batch \(0\.04 USDC\/call/);
  assert.match(llms, /Malformed input is refused before settlement/);

  const manifest = commerceManifest(ORIGIN, { wallet: WALLET, qaActive: true, verifyActive: true });
  assert.equal(manifest.verify.offer_status, 'ACTIVE');
  assert.equal(manifest.verify.pricing.mode, 'FIXED_PER_OPERATION');
  const manifestPaused = commerceManifest(ORIGIN, { wallet: WALLET, qaActive: false, verifyActive: true });
  assert.equal(manifestPaused.offer.offer_status, 'PAUSED');
  assert.equal(manifestPaused.pricing, null);
  assert.equal(manifestPaused.verify.offer_status, 'ACTIVE');

  const card = agentCard(ORIGIN, { verifyActive: true });
  assert.ok(card.skills.some((s) => s.id === 'verify_enrich'));
  assert.equal(card.verify.offer_status, 'ACTIVE');
  assert.equal(verifyAgentSkill(ORIGIN).id, 'verify_enrich');
  const cardNoVerify = agentCard(ORIGIN);
  assert.ok(!cardNoVerify.skills.some((s) => s.id === 'verify_enrich'));
});

test('migration 0012 inserts DRAFT product idempotently; index wires routes + discovery', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE products (product_id TEXT PRIMARY KEY, name TEXT NOT NULL,
    description TEXT NOT NULL, unit TEXT NOT NULL DEFAULT 'order', price_usdc REAL,
    pricing_mode TEXT NOT NULL DEFAULT 'FOUNDER_QUOTE', status TEXT NOT NULL DEFAULT 'DRAFT',
    version INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')))`);
  const sql = readFileSync(new URL('../migrations/0012_atlas_verify_product.sql', import.meta.url), 'utf8');
  db.exec(sql);
  db.exec(sql); // idempotent
  const row = db.prepare('SELECT status,price_usdc,pricing_mode FROM products WHERE product_id=?')
    .get(VERIFY_PRODUCT_ID);
  assert.deepEqual([row.status, row.price_usdc, row.pricing_mode], ['DRAFT', 0.002, 'FIXED_PER_OPERATION']);

  const index = readFileSync(new URL('../src/index.ts', import.meta.url), 'utf8');
  assert.match(index, /handleVerifyPreview\(request, \{ origin \}\)/);
  assert.match(index, /handleVerifyPaid\(request, env as any, verifyOperation/);
  assert.match(index, /verifyOpenApiPaths\(origin, wallet\)/);
  assert.match(index, /VERIFY_OPERATIONS\.map\(\(op:any\) => origin \+ op\.path\)/);
  assert.match(index, /name==="verify_email"/);
});


// ---- Wikidata merge (data-enrich-qa-agent → enrich_company, 2026-12-16) ------

function wikidataStatement(valueId, referenceUrl) {
  return {
    rank: 'normal',
    mainsnak: { snaktype: 'value', datavalue: { value: { id: valueId } } },
    references: [{ snaks: { P854: [{ datavalue: { value: referenceUrl } }] } }],
  };
}

function makeWikidataFetch(mode, calls = { doh: [], facilitator: [], homepage: [], rdap: [] }) {
  const base = makeMockFetch(calls);
  return async (url, init = {}) => {
    const u = new URL(String(url));
    if (u.hostname !== 'www.wikidata.org') return base(url, init);
    if (mode === 'fail') return Response.json({ error: 'synthetic' }, { status: 500 });
    const action = u.searchParams.get('action');
    if (action === 'wbsearchentities') {
      if (mode === 'nomatch') return Response.json({ search: [] });
      if (mode === 'ambiguous') {
        return Response.json({ search: [
          { id: 'Q100', label: 'Acme Inc', description: 'American widget company' },
          { id: 'Q101', label: 'Acme Inc', description: 'British widget corporation' },
        ] });
      }
      return Response.json({ search: [
        { id: 'Q100', label: 'Acme Inc', description: 'American widget company' },
        { id: 'Q999', label: 'Acme', description: 'village' },
      ] });
    }
    const ids = u.searchParams.get('ids');
    if (ids === 'Q100') {
      return Response.json({ entities: { Q100: {
        labels: { en: { value: 'Acme Inc' } },
        descriptions: { en: { value: 'American widget company' } },
        claims: {
          P169: [wikidataStatement('Q200', 'https://example.com/ceo-announcement')],
          P452: [wikidataStatement('Q300', 'https://example.com/industry-profile')],
        },
      } } });
    }
    return Response.json({ entities: {
      Q200: { labels: { en: { value: 'Jane Chief' } } },
      Q300: { labels: { en: { value: 'widget manufacturing' } } },
    } });
  };
}

test('wikidata merge: exact-label match block is source-attributed and unverified', async () => {
  const enriched = await enrichCompany(makeWikidataFetch('match'), 'acme.com', { companyName: 'Acme Inc' });
  const wd = enriched.wikidata;
  assert.ok(wd, 'wikidata block present on unique exact-label match');
  assert.equal(wd.matched_entity.id, 'Q100');
  assert.equal(wd.matched_entity.url, 'https://www.wikidata.org/wiki/Q100');
  assert.equal(wd.verification_status, 'source_attributed_unverified');
  assert.equal(wd.is_verified, false);
  assert.equal(wd.match_confidence, 'exact_label_match_only');
  assert.equal(wd.queried_name, 'Acme Inc');
  assert.equal(wd.queried_name_source, 'request_company_name');
  assert.equal(wd.fields.ceo_name.value, 'Jane Chief');
  assert.equal(wd.fields.ceo_name.source, 'Wikidata');
  assert.equal(wd.fields.ceo_name.entity_id, 'Q100');
  assert.equal(wd.fields.ceo_name.property_id, 'P169');
  assert.equal(wd.fields.ceo_name.value_entity_id, 'Q200');
  assert.deepEqual(wd.fields.ceo_name.reference_urls, ['https://example.com/ceo-announcement']);
  assert.ok(wd.fields.ceo_name.retrieved_at);
  assert.equal(wd.fields.industry.value, 'widget manufacturing');
  assert.equal(wd.fields.industry.property_id, 'P452');
  assert.deepEqual(wd.sources.map((s) => s.field), ['company_match', 'ceo_name', 'industry']);
  assert.ok(wd.sources.every((s) => s.source === 'Wikidata' && s.entity_id === 'Q100' && s.retrieved_at));
  // No generated/sourced CEO email, no CEO LinkedIn (privacy exclusion).
  assert.equal('ceo_email' in wd, false);
  assert.ok(!JSON.stringify(wd).includes('linkedin'));
  // Homepage/RDAP fields are never overridden by the Wikidata block.
  assert.equal(enriched.company.name.value, 'Acme Inc');
  assert.equal(enriched.company.name.source, 'homepage_json_ld');
  assert.equal(enriched.company.description.value, 'Widget maker');
  assert.equal(enriched.company.registrar.source, 'rdap');
});

test('wikidata merge: homepage-extracted name used when company_name omitted', async () => {
  const enriched = await enrichCompany(makeWikidataFetch('match'), 'acme.com');
  assert.equal(enriched.wikidata.matched_entity.id, 'Q100');
  assert.equal(enriched.wikidata.queried_name, 'Acme Inc');
  assert.equal(enriched.wikidata.queried_name_source, 'homepage_json_ld');
});

test('wikidata merge: no match / ambiguous / upstream failure => null block, paid result intact', async () => {
  for (const mode of ['nomatch', 'ambiguous', 'fail']) {
    const enriched = await enrichCompany(makeWikidataFetch(mode), 'acme.com', { companyName: 'Acme Inc' });
    assert.equal(enriched.wikidata, null, mode);
    assert.equal(enriched.company.name.value, 'Acme Inc', mode + ': homepage fields still delivered');
    assert.equal(enriched.homepage.fetched, true, mode);
  }
});

test('wikidata merge: company_name validation runs before settlement', async () => {
  assert.deepEqual(validateVerifyInput('enrich_company', { domain: 'acme.com' }).input,
    { domain: 'acme.com', company_name: null });
  assert.deepEqual(
    validateVerifyInput('enrich_company', { domain: 'acme.com', company_name: '  Acme Inc ' }).input,
    { domain: 'acme.com', company_name: 'Acme Inc' });
  assert.equal(validateVerifyInput('enrich_company',
    { domain: 'acme.com', company_name: 'x'.repeat(201) }).error, 'COMPANY_NAME_TOO_LONG');
  assert.equal(validateVerifyInput('enrich_company',
    { domain: 'acme.com', company_name: 42 }).ok, false);
  assert.equal(validateVerifyInput('enrich_company',
    { domain: 'acme.com', company_name: '   ' }).ok, false);

  const db = makeD1();
  const env = localEnv(db);
  const calls = { doh: [], facilitator: [], homepage: [], rdap: [] };
  const op = verifyOperationById('enrich_company');
  const res = await handleVerifyPaid(
    paidRequest(op, { domain: 'acme.com', company_name: 'x'.repeat(201) }, 'nonce-wikidata-toolong'),
    env, op, { fetchFn: makeWikidataFetch('match', calls), origin: ORIGIN, skipRateLimit: true });
  assert.equal(res.status, 400);
  assert.equal((await res.json()).charged, false);
  assert.equal(calls.facilitator.length, 0, 'facilitator never called for malformed company_name');

  // Paid delivery with company_name at the below-market 0.008 price.
  const okRes = await handleVerifyPaid(
    paidRequest(op, { domain: 'acme.com', company_name: 'Acme Inc' }, 'nonce-wikidata-ok'),
    env, op, { fetchFn: makeWikidataFetch('match', calls), origin: ORIGIN, skipRateLimit: true });
  assert.equal(okRes.status, 200);
  const okBody = await okRes.json();
  assert.equal(okBody.price_usdc, 0.008);
  assert.equal(okBody.result.wikidata.matched_entity.id, 'Q100');
  assert.equal(okBody.result.wikidata.is_verified, false);
  assert.deepEqual(calls.facilitator.filter((c) => c.path === '/settle').map((c) => c.amount), ['8000']);
});

test('wikidata merge: discovery surfaces describe the unverified block at the below-market price', () => {
  const op = verifyOperationById('enrich_company');
  assert.equal(op.price_usdc, 0.008);
  assert.match(op.summary, /Wikidata/);
  assert.match(op.summary, /unverified/);
  assert.match(VERIFY_DESCRIPTION, /Wikidata/);
  assert.deepEqual(op.input_schema.required, ['domain']);
  assert.equal(op.input_schema.properties.company_name.maxLength, 200);
  assert.ok(op.input_schema.properties.company_name.description);
  const tool = MCP_TOOLS.find((entry) => entry.name === 'enrich_company');
  assert.match(tool.description, /Wikidata/);
  assert.equal(tool.inputSchema.properties.company_name.maxLength, 200);
});

test('openapi response schemas: every verify operation response carries a JSON schema', () => {
  const doc = withOpenApiResponseSchemas({ paths: verifyOpenApiPaths(ORIGIN, WALLET) });
  let saw402 = false;
  for (const pathItem of Object.values(doc.paths)) {
    for (const op of Object.values(pathItem)) {
      for (const [status, response] of Object.entries(op.responses)) {
        assert.ok(response.content?.['application/json']?.schema, `missing schema for ${status}`);
        if (status === '402') {
          saw402 = true;
          assert.ok(response.content['application/json'].schema.properties.accepts, '402 schema has accepts');
        }
      }
    }
  }
  assert.equal(saw402, true);
});
