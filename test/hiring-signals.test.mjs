// Hiring signals tests (cycle 122 product #1): public ATS boards only,
// honest not_found, no invented roles.
import test from 'node:test';
import assert from 'node:assert/strict';
import { validateHiringInput, hiringSignals, truncateHiringResult } from '../src/verify/hiring.js';
import { VERIFY_OPERATIONS, verifyOperationByPath } from '../src/verify/catalog.js';

const jsonRes = (status, data) => ({
  status, ok: status >= 200 && status < 300,
  text: async () => JSON.stringify(data),
});
const NOW = Date.parse('2026-12-31T00:00:00Z');

test('catalog carries hiring_signals at 0.004 USDC', () => {
  const op = verifyOperationByPath('/v1/hiring/signals');
  assert.equal(op.id, 'hiring_signals');
  assert.equal(op.price_usdc, 0.004);
  assert.ok(VERIFY_OPERATIONS.length >= 6);
});

test('validation: slug, domain derivation, malformed refused', () => {
  assert.equal(validateHiringInput({ company: 'Stripe' }).input.slug, 'stripe');
  assert.equal(validateHiringInput({ domain: 'https://www.stripe.com/jobs' }).input.slug, 'stripe');
  assert.equal(validateHiringInput({}).ok, false);
  assert.equal(validateHiringInput({ company: 'bad slug!' }).ok, false);
  assert.equal(validateHiringInput({ company: 'acme', ats: 'workday' }).ok, false);
  assert.equal(validateHiringInput({ company: 'acme', extra: 1 }).ok, false);
});

test('greenhouse board normalized with velocity and sources', async () => {
  const fetchFn = async (url) => {
    assert.match(url, /boards-api\.greenhouse\.io\/v1\/boards\/acme\/jobs/);
    return jsonRes(200, { jobs: [
      { title: 'Senior Engineer', absolute_url: 'https://example.com/1', updated_at: '2026-12-20T00:00:00Z', location: { name: 'Remote - US' }, departments: [{ name: 'Engineering' }] },
      { title: 'Sales Director', absolute_url: 'https://example.com/2', updated_at: '2026-08-01T00:00:00Z', location: { name: 'New York, NY' }, departments: [{ name: 'Sales' }] },
    ] });
  };
  const r = await hiringSignals(fetchFn, { slug: 'acme', ats: 'greenhouse', derived_from: 'company' }, { now: NOW });
  assert.equal(r.found, true);
  assert.equal(r.open_roles, 2);
  assert.equal(r.departments.Engineering, 1);
  assert.equal(r.seniority_mix.senior, 1);
  assert.equal(r.seniority_mix.executive, 1);
  assert.equal(r.remote_roles, 1);
  assert.equal(r.posted_last_30d, 1);
  assert.equal(r.newest_roles[0].url, 'https://example.com/1');
  assert.match(r.source_url, /greenhouse/);
  const preview = truncateHiringResult(r);
  assert.equal(preview.newest_role_titles.length, 2);
  assert.equal(preview.seniority_mix, undefined);
});

test('lever and ashby shapes normalized', async () => {
  const lever = await hiringSignals(
    async () => jsonRes(200, [{ text: 'Account Executive', hostedUrl: 'https://jobs.lever.co/acme/1', createdAt: NOW - 86400000, workplaceType: 'remote', categories: { department: 'Sales', location: 'Remote' } }]),
    { slug: 'acme2', ats: 'lever', derived_from: 'company' }, { now: NOW });
  assert.equal(lever.open_roles, 1);
  assert.equal(lever.remote_share, 1);

  const ashby = await hiringSignals(
    async () => jsonRes(200, { jobs: [{ title: 'Intern Designer', department: 'Design', location: 'Berlin', isRemote: false, jobUrl: 'https://jobs.ashbyhq.com/acme/1', publishedAt: '2026-12-30T00:00:00Z' }] }),
    { slug: 'acme3', ats: 'ashby', derived_from: 'company' }, { now: NOW });
  assert.equal(ashby.seniority_mix.entry, 1);
  assert.equal(ashby.hiring_velocity, 'low');
});

test('no board anywhere is honest not_found, nothing invented', async () => {
  const r = await hiringSignals(async () => jsonRes(404, {}),
    { slug: 'no-such-company-xyz', ats: null, derived_from: 'company' }, { now: NOW });
  assert.equal(r.found, false);
  assert.equal(r.boards_checked.length, 3);
  assert.equal(r.open_roles, undefined);
  assert.match(r.note, /does not mean the company is not hiring/);
});
