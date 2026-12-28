// CEO cycle 92 (2026-12-28): packaged lead-qualification outcome
// (founder decision: keep current products, add a ready-made human
// outcome beside them). All network mocked — no live DNS/homepage.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateLeadsInput, qualifyLeads, LEADS_LIMITS } from '../src/verify/leads.js';
import { VERIFY_OPERATIONS, verifyOperationById, verifyRequirements, verifyOpenApiPaths } from '../src/verify/catalog.js';
import { handleVerifyPreview } from '../src/verify/handler.js';
import { renderLandingPage } from '../src/human/pages.js';
import { isPublicCorsPath } from '../src/core/cors.js';

const DNS = {
  'acme.com': { MX: [{ type: 15, data: '10 mail.acme.com.' }], TXT: [{ type: 16, data: '"v=spf1 -all"' }], A: [{ type: 1, data: '93.184.216.34' }] },
  '_dmarc.acme.com': { TXT: [{ type: 16, data: '"v=DMARC1; p=reject"' }] },
  'gmail.com': { MX: [{ type: 15, data: '5 gmail-smtp-in.l.google.com.' }], A: [{ type: 1, data: '142.250.0.1' }] },
  'dead.com': { MX: [], A: [] },
};

function mockFetch() {
  return async (url) => {
    const u = new URL(String(url));
    if (u.hostname === 'cloudflare-dns.com' || u.hostname === 'dns.google') {
      const name = u.searchParams.get('name');
      const type = u.searchParams.get('type');
      const answers = DNS[name]?.[type] || [];
      return Response.json({ Status: DNS[name] ? 0 : 3, AD: true, Answer: answers });
    }
    if (u.hostname === 'acme.com') {
      return new Response('<html lang="en"><head><title>Acme Inc</title><meta property="og:site_name" content="Acme"></head><body></body></html>',
        { status: 200, headers: { 'content-type': 'text/html' } });
    }
    if (u.hostname.includes('rdap')) return Response.json({}, { status: 404 });
    throw new Error('unexpected fetch ' + u.hostname);
  };
}

test('qualify_leads is a catalog operation at 0.99 USDC with discovery shapes', () => {
  const op = verifyOperationById('qualify_leads');
  assert.ok(op);
  assert.equal(op.path, '/v1/leads/qualify');
  assert.equal(op.price_usdc, 0.99);
  assert.ok(VERIFY_OPERATIONS.includes(op));
  const req = verifyRequirements('https://example.test', op, '0x1111111111111111111111111111111111111111');
  assert.equal(req.accepts[0].amount, '990000');
  assert.ok(verifyOpenApiPaths('https://example.test', '0x1111111111111111111111111111111111111111')['/v1/leads/qualify']);
  assert.equal(isPublicCorsPath('/v1/leads/qualify'), true);
});

test('validateLeadsInput: structural errors pre-settle, bare strings accepted', () => {
  assert.equal(validateLeadsInput({}).error, 'LEADS_ARRAY_REQUIRED');
  assert.equal(validateLeadsInput({ leads: [] }).error, 'LEADS_EMPTY');
  assert.equal(validateLeadsInput({ leads: Array(101).fill('a@acme.com') }).error, 'LEADS_TOO_MANY');
  assert.equal(validateLeadsInput({ leads: [{ name: 'No email' }] }).error, 'LEAD_EMAIL_REQUIRED');
  assert.equal(validateLeadsInput({ leads: [{ email: 'a@acme.com', name: 'x'.repeat(201) }] }).error, 'LEAD_FIELD_INVALID');
  const ok = validateLeadsInput({ leads: ['jane@acme.com', { email: 'info@acme.com', company_name: ' Acme ' }] });
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.input.leads[0], { email: 'jane@acme.com', name: null, company_name: null });
  assert.equal(ok.input.leads[1].company_name, 'Acme');
  assert.equal(validateLeadsInput({ leads: Array(11).fill('a@acme.com') }, { preview: true }).max_leads, LEADS_LIMITS.preview_max_leads);
});

test('qualifyLeads segments, dedupes, enriches and renders a ready CSV', async () => {
  const leads = [
    { email: 'jane@acme.com', name: 'Jane', company_name: 'Acme' },
    { email: 'info@acme.com', name: null, company_name: null },
    { email: 'jane@acme.com', name: 'Jane again', company_name: null },
    { email: 'x@mailinator.com', name: null, company_name: null },
    { email: 'bob@dead.com', name: null, company_name: null },
    { email: 'not-an-email', name: null, company_name: null },
    { email: 'sam@gmail.com', name: '=SUM(A1:A2)', company_name: null },
  ];
  const out = await qualifyLeads(mockFetch(), leads, { enrich: true });
  assert.equal(out.outcome, 'qualified_lead_list');
  assert.equal(out.summary.total, 7);
  assert.equal(out.summary.duplicates, 1);
  const byEmail = out.leads.map((l) => [l.email, l.segment]);
  assert.deepEqual(byEmail[0], ['jane@acme.com', 'ready']);
  assert.equal(out.leads[1].segment, 'review'); // role account
  assert.equal(out.leads[2].segment, 'suppress'); // duplicate
  assert.equal(out.leads[2].duplicate, true);
  assert.equal(out.leads[3].segment, 'suppress'); // disposable
  assert.equal(out.leads[4].segment, 'suppress'); // no mail route
  assert.equal(out.leads[5].segment, 'suppress'); // syntax
  assert.ok(out.leads[0].company, 'company profile attached');
  assert.equal(out.leads[0].company.name.value, 'Acme');
  assert.equal(out.leads[6].company, null); // free provider: no company enrichment
  assert.ok(out.csv.startsWith('email,name,company_name,domain,segment,score'));
  assert.ok(out.csv.includes('jane@acme.com,Jane,Acme,acme.com,ready'));
  assert.ok(out.csv.includes("'=SUM(A1:A2)"), 'formula injection guarded');
  assert.equal(out.stored_inputs, false);
});

test('free lead preview via /v1/preview handler: segments, no enrichment, no CSV', async () => {
  const req = new Request('http://localhost/v1/preview', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ leads: [{ email: 'jane@acme.com' }, { email: 'x@mailinator.com' }] }),
  });
  const res = await handleVerifyPreview(req, { fetchFn: mockFetch(), origin: 'http://localhost', skipRateLimit: true });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.preview, true);
  assert.equal(body.leads[0].segment, 'ready');
  assert.equal(body.leads[1].segment, 'suppress');
  assert.equal(body.leads[0].company, undefined);
  assert.equal(body.csv, undefined);
  assert.ok(body.paid_operations.some((op) => op.id === 'qualify_leads' && op.price_usdc === 0.99));
});

test('landing page presents the packaged outcome honestly with free preview', () => {
  const html = renderLandingPage({ active: true, verifyActive: true, origin: 'https://example.test' });
  assert.ok(html.includes('Lead-list qualification package'));
  assert.ok(html.includes('0.99 USDC'));
  assert.ok(html.includes('/v1/leads/qualify'));
  assert.ok(html.includes('ready-to-import CSV'));
  assert.ok(html.includes('id="leads-run"'));
  assert.ok(html.includes('not guaranteed delivery'));
});
