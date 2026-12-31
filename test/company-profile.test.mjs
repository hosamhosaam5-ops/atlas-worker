// Verified company profile tests (cycle 122 product #5): SEC EDGAR +
// GLEIF LEI public registries, every field source-linked, honest
// not_found/ambiguous, failed reads never charged. All network mocked
// with registry-shaped fixtures.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validateCompanyProfileInput, companyProfile, truncateCompanyProfileResult,
  leiChecksumOk, coreCompanyName,
} from '../src/verify/company.js';
import { verifyOperationByPath, verifyRequirements } from '../src/verify/catalog.js';

const NOW = Date.parse('2026-12-31T00:00:00Z');
const APPLE_LEI = 'HWUPKR0MPOU8FGXBT394';

test('catalog carries company_profile at 0.004 USDC / 4000 base units', () => {
  const op = verifyOperationByPath('/v1/company/profile');
  assert.equal(op.id, 'company_profile');
  assert.equal(op.price_usdc, 0.004);
  const req = verifyRequirements('https://atlas.example', op, '0x1111111111111111111111111111111111111111');
  assert.equal(req.accepts[0].amount, '4000');
  assert.equal(req.accepts[0].network, 'eip155:8453');
  assert.doesNotThrow(() => btoa(JSON.stringify(req)));
});

test('validation: at least one identifier, LEI checksum, ticker normalized', () => {
  assert.equal(validateCompanyProfileInput({}).ok, false);
  assert.equal(validateCompanyProfileInput({ company_name: 'Apple', extra: 1 }).ok, false);
  assert.equal(validateCompanyProfileInput({ domain: 'not a domain' }).ok, false);
  assert.equal(validateCompanyProfileInput({ ticker: 'bad ticker!' }).ok, false);
  assert.equal(validateCompanyProfileInput({ lei: 'SHORT' }).ok, false);
  assert.equal(validateCompanyProfileInput({ lei: 'HWUPKR0MPOU8FGXBT395' }).error, 'INVALID_LEI_CHECKSUM');
  assert.equal(leiChecksumOk(APPLE_LEI), true);
  assert.deepEqual(validateCompanyProfileInput({ ticker: 'brk.b' }).input,
    { company_name: null, domain: null, ticker: 'BRK-B', lei: null });
  assert.equal(validateCompanyProfileInput({ domain: 'https://www.apple.com/shop' }).input.domain, 'apple.com');
  assert.equal(coreCompanyName('Apple Inc.'), 'APPLE');
  assert.equal(coreCompanyName('MICROSOFT CORP'), 'MICROSOFT');
});

const TICKERS = {
  0: { cik_str: 320193, ticker: 'AAPL', title: 'Apple Inc.' },
  1: { cik_str: 789019, ticker: 'MSFT', title: 'MICROSOFT CORP' },
  2: { cik_str: 111111, ticker: 'ACME', title: 'Acme Corp' },
  3: { cik_str: 222222, ticker: 'ACMB', title: 'Acme Inc' },
};
const SUBMISSIONS = {
  '0000320193': {
    cik: '320193', name: 'Apple Inc.', tickers: ['AAPL'], exchanges: ['Nasdaq'],
    sic: '3571', sicDescription: 'Electronic Computers', category: 'Large accelerated filer',
    fiscalYearEnd: '0926', stateOfIncorporation: 'CA',
    stateOfIncorporationDescription: 'CA', lei: APPLE_LEI,
    website: 'https://www.apple.com', investorWebsite: 'https://investor.apple.com',
    formerNames: [{ name: 'APPLE COMPUTER INC' }],
    addresses: { business: { street1: 'ONE APPLE PARK WAY', city: 'CUPERTINO', stateOrCountry: 'CA', zipCode: '95014' } },
    filings: { recent: {
      form: ['8-K', '10-K', '10-Q'],
      filingDate: ['2026-12-01', '2026-10-31', '2026-07-31'],
      reportDate: ['2026-12-01', '2026-09-26', '2026-06-27'],
      accessionNumber: ['0000320193-26-000001', '0000320193-26-000002', '0000320193-26-000003'],
    } },
  },
  '0000111111': { cik: '111111', name: 'Acme Corp', tickers: ['ACME'], lei: '', website: 'https://acme.example', filings: { recent: { form: [], filingDate: [] } } },
  '0000222222': { cik: '222222', name: 'Acme Inc', tickers: ['ACMB'], lei: '', website: 'https://acme2.example', filings: { recent: { form: [], filingDate: [] } } },
};
function gleifRecord(lei, name, extra = {}) {
  return {
    id: lei, type: 'lei-records',
    attributes: {
      lei,
      entity: {
        legalName: { name, language: 'en' },
        legalAddress: { addressLines: ['One Apple Park Way'], city: 'Cupertino', region: 'US-CA', country: 'US', postalCode: '95014' },
        headquartersAddress: { addressLines: ['One Apple Park Way'], city: 'Cupertino', region: 'US-CA', country: 'US', postalCode: '95014' },
        jurisdiction: 'US-CA', category: 'GENERAL', status: 'ACTIVE',
        creationDate: '1977-01-03T00:00:00Z', ...extra,
      },
      registration: {
        status: 'ISSUED', initialRegistrationDate: '2012-06-06T00:00:00Z',
        lastUpdateDate: '2026-01-01T00:00:00Z', nextRenewalDate: '2027-06-06T00:00:00Z',
      },
    },
  };
}

function mockFetch(calls = []) {
  return async (url, init = {}) => {
    const u = new URL(String(url));
    calls.push({ url: String(url), ua: init.headers?.['user-agent'] || '' });
    if (u.hostname === 'www.sec.gov') return Response.json(TICKERS);
    if (u.hostname === 'data.sec.gov') {
      const cik = /CIK(\d{10})\.json/.exec(u.pathname)?.[1];
      const sub = SUBMISSIONS[cik];
      return sub ? Response.json(sub) : Response.json({}, { status: 404 });
    }
    if (u.hostname === 'api.gleif.org') {
      if (u.pathname.endsWith('/' + APPLE_LEI)) {
        return Response.json({ data: gleifRecord(APPLE_LEI, 'Apple Inc.') });
      }
      const name = u.searchParams.get('filter[entity.legalName]') || '';
      if (/apple/i.test(name)) {
        return Response.json({ data: [
          gleifRecord(APPLE_LEI, 'Apple Inc.'),
          gleifRecord('254900KZR24L5GN8TE52', 'Apple Ford, Inc.'),
        ] });
      }
      if (/acme/i.test(name)) return Response.json({ data: [] });
      if (/siemens/i.test(name)) {
        return Response.json({ data: [gleifRecord('W38RGI023J3WT1HWRP32', 'Siemens Aktiengesellschaft', { jurisdiction: 'DE' })] });
      }
      return Response.json({ data: [] });
    }
    if (u.hostname === 'www.wikidata.org') {
      return Response.json({ search: [] });
    }
    if (u.pathname === '/robots.txt') return new Response('', { status: 404 });
    if (u.hostname === 'apple.com') {
      return new Response('<html><head><meta property="og:site_name" content="Apple"></head><body>Apple</body></html>',
        { headers: { 'content-type': 'text/html' } });
    }
    throw new Error('unexpected fetch ' + u.hostname + u.pathname);
  };
}

test('ticker profile: SEC + GLEIF cross-linked, every field source-linked', async () => {
  const calls = [];
  const result = await companyProfile(mockFetch(calls),
    validateCompanyProfileInput({ ticker: 'AAPL' }).input, { now: NOW });
  assert.equal(result.ok, true);
  assert.equal(result.match.sec_matched, true);
  assert.equal(result.match.gleif_matched, true);
  assert.ok(result.match.basis.includes('ticker_exact'));
  assert.ok(result.match.basis.includes('sec_published_lei'));
  const p = result.profile;
  assert.equal(p.legal_name.value, 'Apple Inc.');
  assert.deepEqual(p.tickers.value, ['AAPL']);
  assert.equal(p.cik.value, '0000320193');
  assert.equal(p.lei.value, APPLE_LEI);
  assert.equal(p.lei_registration_status.value, 'ISSUED');
  assert.equal(p.entity_status.value, 'ACTIVE');
  assert.equal(p.jurisdiction.value, 'US-CA');
  assert.match(p.headquarters_address.value, /Cupertino/);
  assert.equal(p.sic.value, '3571');
  assert.equal(p.industry.value, 'Electronic Computers');
  assert.equal(p.incorporation_date.value, '1977-01-03T00:00:00Z');
  assert.deepEqual(p.former_names.value, ['APPLE COMPUTER INC']);
  assert.equal(p.website.value, 'https://www.apple.com');
  for (const [key, field] of Object.entries(p)) {
    if (field === null) continue;
    assert.ok(field.source, key + ' source');
    assert.match(field.source_url, /^https:\/\//, key + ' source_url');
    assert.equal(field.fetched_at, '2026-12-31T00:00:00.000Z', key + ' fetched_at');
  }
  assert.equal(result.latest_filings[0].form, '8-K');
  assert.equal(result.latest_filing_by_form['10-K'].filing_date, '2026-10-31');
  assert.equal(result.wikidata, null);
  // SEC fair-access declared User-Agent with contact on every SEC call.
  for (const call of calls.filter((c) => c.url.includes('sec.gov'))) {
    assert.match(call.ua, /ATLAS Company Profile \S+@\S+/);
  }
  const preview = truncateCompanyProfileResult(result);
  assert.equal(preview.legal_name, 'Apple Inc.');
  assert.equal(preview.lei, APPLE_LEI);
  assert.equal(preview.headquarters_address, undefined);
});

test('name profile: exact registry name, suffix-insensitive', async () => {
  const result = await companyProfile(mockFetch(),
    validateCompanyProfileInput({ company_name: 'Apple' }).input, { now: NOW + 1000 });
  assert.equal(result.ok, true);
  assert.equal(result.profile.legal_name.value, 'Apple Inc.');
  assert.equal(result.profile.lei.value, APPLE_LEI);
});

test('LEI-only GLEIF profile: no SEC filer needed, honest nulls', async () => {
  const result = await companyProfile(mockFetch(),
    validateCompanyProfileInput({ company_name: 'Siemens Aktiengesellschaft' }).input, { now: NOW + 2000 });
  assert.equal(result.ok, true);
  assert.equal(result.match.gleif_matched, true);
  assert.equal(result.match.sec_matched, false);
  assert.equal(result.profile.jurisdiction.value, 'DE');
  assert.equal(result.profile.tickers, null);
  assert.equal(result.profile.sic, null);
  assert.deepEqual(result.latest_filings, []);
});

test('domain-only profile via homepage name + SEC website match', async () => {
  const result = await companyProfile(mockFetch(),
    validateCompanyProfileInput({ domain: 'apple.com' }).input, { now: NOW + 3000 });
  assert.equal(result.ok, true);
  assert.ok(result.match.basis.includes('domain_homepage_name'));
  assert.equal(result.profile.legal_name.value, 'Apple Inc.');
});

test('ambiguous same-name filers: candidates, not charged', async () => {
  const result = await companyProfile(mockFetch(),
    validateCompanyProfileInput({ company_name: 'Acme' }).input, { now: NOW + 4000 });
  assert.equal(result.ok, false);
  assert.equal(result.status, 'ambiguous');
  assert.equal(result.charged, false);
  assert.equal(result.candidates.length, 2);
});

test('unknown company: honest not_found, not charged, no invented fields', async () => {
  const result = await companyProfile(mockFetch(),
    validateCompanyProfileInput({ company_name: 'Zqxwv Nonexistent Holdings' }).input, { now: NOW + 5000 });
  assert.equal(result.ok, false);
  assert.equal(result.status, 'not_found');
  assert.equal(result.charged, false);
  assert.equal(result.profile, undefined);
  const preview = truncateCompanyProfileResult(result);
  assert.equal(preview.found, false);
  assert.equal(preview.status, 'not_found');
});

test('registry upstream failure: never claims not_found', async () => {
  const failing = async (url) => {
    const u = new URL(String(url));
    if (u.hostname === 'www.wikidata.org') return Response.json({ search: [] });
    return Response.json({}, { status: 503 });
  };
  const result = await companyProfile(failing,
    validateCompanyProfileInput({ lei: APPLE_LEI }).input, { now: NOW + 6000 });
  assert.equal(result.ok, false);
  assert.equal(result.status, 'upstream_error');
  assert.equal(result.charged, false);
});
