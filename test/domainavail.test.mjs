import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  validateDomainAvailInput,
  domainAvail,
  truncateDomainAvailResult,
} from '../src/verify/domainavail.js';

// Mock fetch: handler(domain, url, options) returns a response-like object
// (or throws). Records every call for assertions.
function mockFetch(handler) {
  const calls = [];
  const fetchFn = async (url, options) => {
    const domain = decodeURIComponent(url.split('/domain/')[1]);
    calls.push({ url, options, domain });
    return handler(domain, url, options);
  };
  fetchFn.calls = calls;
  return fetchFn;
}

const notFound = () => ({ status: 404, url: 'https://rdap.verisign.com/com/v1/domain/x' });

function registeredResponse() {
  return {
    status: 200,
    url: 'https://rdap.verisign.com/com/v1/domain/example.com',
    json: async () => ({
      ldhName: 'EXAMPLE.COM',
      status: ['client transfer prohibited', 'client update prohibited'],
      events: [
        { eventAction: 'registration', eventDate: '1995-08-14T04:00:00Z' },
        { eventAction: 'expiration', eventDate: '2027-08-13T04:00:00Z' },
        { eventAction: 'last changed', eventDate: '2024-08-14T07:01:34Z' },
      ],
      entities: [
        {
          roles: ['registrar'],
          vcardArray: [
            'vcard',
            [
              ['version', {}, 'text', '4.0'],
              ['fn', {}, 'text', 'RESERVED-Internet Assigned Numbers Authority'],
            ],
          ],
        },
      ],
      nameservers: [{ ldhName: 'A.IANA-SERVERS.NET' }, { ldhName: 'B.IANA-SERVERS.NET' }],
    }),
  };
}

test('404 -> likely_available, with RDAP request shape', async () => {
  const fetchFn = mockFetch(notFound);
  const result = await domainAvail(fetchFn, { domain: 'example.com' });

  assert.equal(result.ok, true);
  assert.deepEqual(result.query, {
    mode: 'domain',
    domain: 'example.com',
    tlds: ['com', 'net', 'org', 'ai', 'dev', 'app'],
  });
  assert.ok(result.available.includes('example.com'));
  assert.deepEqual(result.taken, []);
  assert.deepEqual(result.unknown, []);
  // Domain + same label across the other default TLDs; no variants,
  // because the domain itself is available.
  assert.deepEqual(
    result.checked.map((entry) => entry.domain),
    ['example.com', 'example.net', 'example.org', 'example.ai', 'example.dev', 'example.app'],
  );
  assert.ok(result.checked.every((entry) => entry.status === 'likely_available'));
  assert.ok(!result.alternatives.includes('example.com'));
  assert.ok(result.alternatives.includes('example.dev'));
  assert.match(result.limits, /not a registration guarantee/);
  assert.match(result.limits, /ATLAS is not a registrar/);

  assert.equal(fetchFn.calls[0].url, 'https://rdap.verisign.com/com/v1/domain/example.com');
  assert.equal(
    fetchFn.calls[0].options.headers.accept,
    'application/rdap+json, application/json',
  );
  assert.equal(fetchFn.calls[0].options.redirect, 'follow');
});

test('200 -> registered with expiry/registration/registrar/status parsed, variants added', async () => {
  const fetchFn = mockFetch((domain) =>
    domain === 'example.com' ? registeredResponse() : notFound(),
  );
  const result = await domainAvail(fetchFn, { domain: 'example.com' });

  assert.equal(result.ok, true);
  assert.deepEqual(result.taken, ['example.com']);
  assert.ok(!result.available.includes('example.com'));

  const primary = result.checked.find((entry) => entry.domain === 'example.com');
  assert.equal(primary.status, 'registered');
  assert.equal(primary.registered_at, '1995-08-14T04:00:00Z');
  assert.equal(primary.expires_at, '2027-08-13T04:00:00Z');
  assert.equal(primary.registrar, 'RESERVED-Internet Assigned Numbers Authority');
  assert.deepEqual(primary.epp_status, [
    'client transfer prohibited',
    'client update prohibited',
  ]);
  assert.equal(primary.nameservers_count, 2);

  // Taken primary triggers the variant candidates.
  const checkedDomains = result.checked.map((entry) => entry.domain);
  for (const variant of [
    'getexample.com',
    'tryexample.com',
    'examplehq.com',
    'exampleapp.com',
  ]) {
    assert.ok(checkedDomains.includes(variant), `missing variant ${variant}`);
    assert.ok(result.available.includes(variant));
    assert.ok(result.alternatives.includes(variant));
  }
  assert.ok(result.checked.length <= 12);
});

test('name mode generates tld candidates + variants, capped at 12 checks', async () => {
  const fetchFn = mockFetch(notFound);
  const result = await domainAvail(fetchFn, {
    name: 'mybrand',
    tlds: ['com', 'net', 'io', 'ai', 'co', 'dev', 'app', 'xyz'],
  });

  assert.equal(result.ok, true);
  assert.equal(fetchFn.calls.length, 12);
  assert.deepEqual(
    result.checked.map((entry) => entry.domain),
    [
      'mybrand.com', 'mybrand.net', 'mybrand.io', 'mybrand.ai',
      'mybrand.co', 'mybrand.dev', 'mybrand.app', 'mybrand.xyz',
      'getmybrand.com', 'trymybrand.com', 'mybrandhq.com', 'mybrandapp.com',
    ],
  );
  assert.equal(result.available.length, 12);
  assert.deepEqual(result.alternatives, result.available);
});

test('name mode defaults to com/net/org/ai/dev/app plus variants', async () => {
  const fetchFn = mockFetch(notFound);
  const result = await domainAvail(fetchFn, { name: 'MyBrand' });
  assert.deepEqual(
    result.checked.map((entry) => entry.domain),
    [
      'mybrand.com', 'mybrand.net', 'mybrand.org', 'mybrand.ai',
      'mybrand.dev', 'mybrand.app',
      'getmybrand.com', 'trymybrand.com', 'mybrandhq.com', 'mybrandapp.com',
    ],
  );
});

test('domains mode checks exactly the listed domains', async () => {
  const fetchFn = mockFetch((domain) =>
    domain === 'taken.com' ? registeredResponse() : notFound(),
  );
  const result = await domainAvail(fetchFn, {
    domains: ['taken.com', 'free-name.io', 'taken.com'],
  });
  assert.equal(result.ok, true);
  assert.equal(fetchFn.calls.length, 2); // duplicate removed, no expansion
  assert.deepEqual(result.taken, ['taken.com']);
  assert.deepEqual(result.available, ['free-name.io']);
});

test('all checks failing -> ok:false, charged:false, RDAP_UNAVAILABLE', async () => {
  const httpFail = mockFetch(() => ({ status: 503 }));
  const result = await domainAvail(httpFail, { domain: 'example.com' });
  assert.equal(result.ok, false);
  assert.equal(result.charged, false);
  assert.equal(result.error, 'RDAP_UNAVAILABLE');
  assert.equal(result.unknown.length, result.checked.length);
  assert.deepEqual(result.available, []);

  const networkFail = mockFetch(() => {
    throw new Error('socket hang up');
  });
  const result2 = await domainAvail(networkFail, { domains: ['example.com'] });
  assert.equal(result2.ok, false);
  assert.equal(result2.charged, false);
  assert.equal(result2.error, 'RDAP_UNAVAILABLE');
  assert.equal(result2.checked[0].error, 'RDAP_FETCH_FAILED');
});

test('partial unknown is not a failure of the whole call', async () => {
  const fetchFn = mockFetch((domain) =>
    domain === 'flaky.com' ? { status: 500 } : notFound(),
  );
  const result = await domainAvail(fetchFn, {
    domains: ['flaky.com', 'free-name.com'],
  });
  assert.equal(result.ok, true);
  assert.deepEqual(result.unknown, ['flaky.com']);
  assert.deepEqual(result.available, ['free-name.com']);
  assert.equal(
    result.checked.find((entry) => entry.domain === 'flaky.com').error,
    'RDAP_HTTP_500',
  );
});

test('.sa 404 from rdap.org itself -> unknown, never claimed available', async () => {
  // No redirect to an authoritative server: rdap.org may simply have no
  // RDAP service for the TLD.
  const noService = mockFetch(() => ({ status: 404, url: 'https://rdap.org/domain/example.sa' }));
  const result = await domainAvail(noService, { domains: ['example.sa'] });
  assert.equal(result.ok, false);
  assert.equal(result.charged, false);
  assert.deepEqual(result.unknown, ['example.sa']);
  assert.deepEqual(result.available, []);
  assert.equal(result.checked[0].error, 'RDAP_NOT_AVAILABLE_FOR_TLD');

  // A 404 from an authoritative RDAP host does mean likely available.
  const authoritative = mockFetch(() => ({
    status: 404,
    url: 'https://rdap.nic.sa/domain/example.sa',
  }));
  const result2 = await domainAvail(authoritative, { domains: ['example.sa'] });
  assert.equal(result2.ok, true);
  assert.deepEqual(result2.available, ['example.sa']);
});

test('validation rejects bad labels and bad shapes', () => {
  const bad = [
    {},
    null,
    'example.com',
    { domain: '-example.com' },
    { domain: 'example-.com' },
    { domain: 'exa_mple.com' },
    { domain: 'exa mple.com' },
    { domain: 'example' },
    { domain: 'example.123' },
    { domain: '192.168.0.1' },
    { domain: `${'a'.repeat(64)}.com` },
    { name: '-mybrand' },
    { name: 'mybrand-' },
    { name: 'my brand' },
    { name: 'mybrand.com' },
    { name: 'a'.repeat(64) },
    { name: '' },
    { domains: [] },
    { domains: Array.from({ length: 11 }, (_, i) => `d${i}.com`) },
    { domains: ['ok.com', 'bad_domain.com'] },
    { domain: 'example.com', name: 'example' },
    { name: 'mybrand', tlds: ['museum'] },
    { name: 'mybrand', tlds: [] },
    { name: 'mybrand', tlds: ['com', 'net', 'org', 'io', 'ai', 'co', 'dev', 'app', 'xyz'] },
    { name: 'mybrand', tlds: 'com' },
  ];
  for (const body of bad) {
    const check = validateDomainAvailInput(body);
    assert.equal(check.ok, false, `should reject ${JSON.stringify(body)}`);
    assert.equal(check.error, 'INVALID_INPUT');
    assert.equal(typeof check.message, 'string');
  }
});

test('validation accepts allowlisted tlds with leading dot and dedupes', () => {
  const check = validateDomainAvailInput({
    name: 'mybrand',
    tlds: ['.COM', 'io', 'com', 'sa'],
  });
  assert.equal(check.ok, true);
  assert.deepEqual(check.input, {
    mode: 'name',
    name: 'mybrand',
    tlds: ['com', 'io', 'sa'],
  });
});

test('URL paste is stripped to the registrable domain', () => {
  const cases = [
    ['https://www.Example.COM/some/path?q=1#frag', 'example.com'],
    ['http://example.com:8080/login', 'example.com'],
    ['www.example.com/pricing', 'example.com'],
    ['https://blog.example.com/post/1', 'example.com'],
    ['example.com.', 'example.com'],
    ['https://www.example.com.sa/about', 'example.com.sa'],
    ['example.co.uk', 'example.co.uk'],
  ];
  for (const [input, expected] of cases) {
    const check = validateDomainAvailInput({ domain: input });
    assert.equal(check.ok, true, `should accept ${input}`);
    assert.equal(check.input.domain, expected, `normalize ${input}`);
  }
});

test('domainAvail accepts validated value and reports invalid input uncharged', async () => {
  const fetchFn = mockFetch(notFound);
  const validated = validateDomainAvailInput({ name: 'mybrand', tlds: ['com'] });
  const result = await domainAvail(fetchFn, validated);
  assert.equal(result.ok, true);
  assert.ok(result.available.includes('mybrand.com'));

  const bad = await domainAvail(fetchFn, { name: 'bad name' });
  assert.equal(bad.ok, false);
  assert.equal(bad.charged, false);
  assert.equal(bad.error, 'INVALID_INPUT');
});

test('truncate keeps query, available list and first 4 checked', async () => {
  const fetchFn = mockFetch((domain) =>
    domain === 'example.com' ? registeredResponse() : notFound(),
  );
  const result = await domainAvail(fetchFn, { domain: 'example.com' });
  assert.ok(result.checked.length > 4);

  const preview = truncateDomainAvailResult(result);
  assert.equal(preview.ok, true);
  assert.deepEqual(preview.query, result.query);
  assert.deepEqual(preview.available, result.available);
  assert.equal(preview.checked.length, 4);
  assert.deepEqual(preview.checked, result.checked.slice(0, 4));
  assert.match(preview.preview_note, /Preview: showing 4 of \d+ checked/);
  assert.match(preview.preview_note, /not a registration guarantee/);

  const failed = truncateDomainAvailResult({
    ok: false,
    charged: false,
    error: 'RDAP_UNAVAILABLE',
    query: { mode: 'domain', domain: 'example.com' },
  });
  assert.equal(failed.ok, false);
  assert.equal(failed.charged, false);
  assert.equal(failed.error, 'RDAP_UNAVAILABLE');
  assert.deepEqual(failed.available, []);
  assert.deepEqual(failed.checked, []);
});
