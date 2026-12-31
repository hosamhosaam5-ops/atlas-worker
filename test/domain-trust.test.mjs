// Domain trust audit tests (cycle 122 product #4): public sources only,
// honest unknown, score excludes unknown checks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { validateTrustInput, domainTrustAudit, truncateTrustResult } from '../src/verify/trust.js';
import { verifyOperationByPath, VERIFY_OPERATIONS, verifyRequirements } from '../src/verify/catalog.js';

const NOW = Date.parse('2026-12-31T00:00:00Z');

test('catalog carries domain_trust_audit at 0.004 USDC', () => {
  const op = verifyOperationByPath('/v1/domain/trust');
  assert.equal(op.id, 'domain_trust_audit');
  assert.equal(op.price_usdc, 0.004);
});

test('validation: domain normalized, malformed/reserved refused', () => {
  assert.equal(validateTrustInput({ domain: 'https://www.Acme.com/path' }).input.domain, 'acme.com');
  assert.equal(validateTrustInput({}).ok, false);
  assert.equal(validateTrustInput({ domain: 'not a domain' }).ok, false);
  assert.equal(validateTrustInput({ domain: 'example.com' }).ok, false);
  assert.equal(validateTrustInput({ domain: 'acme.com', extra: 1 }).ok, false);
});

function mockFetch({ strong = true } = {}) {
  return async (url) => {
    const u = String(url);
    const json = (data, status = 200) => ({
      status, ok: status >= 200 && status < 300,
      headers: new Headers({ 'content-type': 'application/json' }),
      json: async () => data, text: async () => JSON.stringify(data),
    });
    if (u.includes('dns-query') || u.includes('dns.google')) {
      const name = decodeURIComponent(new URL(u).searchParams.get('name') || '');
      const type = new URL(u).searchParams.get('type');
      const ans = (t, data) => ({ type: t, data });
      if (type === 'MX') return json({ Status: 0, AD: true, Answer: strong ? [ans(15, '10 mail.acme.com.')] : [] });
      if (name.startsWith('_dmarc.')) return json({ Status: 0, Answer: strong ? [ans(16, '"v=DMARC1; p=reject; rua=mailto:dmarc@acme.com"')] : [] });
      if (name.includes('._domainkey.')) {
        return json({ Status: 0, Answer: strong && name.startsWith('google.') ? [ans(16, '"v=DKIM1; k=rsa; p=MIGfMA0GCSqGSIb3DQEBAQUAA4GNADCBiQKBgQC7"')] : [] });
      }
      if (type === 'TXT') return json({ Status: 0, Answer: strong ? [ans(16, '"v=spf1 include:_spf.google.com -all"')] : [ans(16, '"v=spf1 +all"')] });
      if (type === 'A') return json({ Status: 0, Answer: [ans(1, '203.0.113.10')] });
      if (type === 'AAAA') return json({ Status: 0, Answer: [] });
      return json({ Status: 0, Answer: [] });
    }
    if (u.startsWith('https://rdap.org/')) {
      return json({
        events: [{ eventAction: 'registration', eventDate: '2015-01-01T00:00:00Z' }, { eventAction: 'expiration', eventDate: '2027-01-01T00:00:00Z' }],
        status: ['client transfer prohibited'],
        nameservers: [{ ldhName: 'ns1.acme.com' }],
        entities: [{ roles: ['registrar'], vcardArray: ['vcard', [['fn', {}, 'text', 'Acme Registrar']]] }],
      });
    }
    if (u.startsWith('https://crt.sh/')) {
      return json([{ issuer_name: 'C=US, O=Let\'s Encrypt', name_value: 'acme.com\nwww.acme.com', not_before: '2026-11-01T00:00:00Z', not_after: '2027-01-30T00:00:00Z' }]);
    }
    if (u.startsWith('http://')) {
      return { status: 301, ok: false, headers: new Headers({ location: 'https://acme.com/' }), text: async () => '', body: null };
    }
    if (u.startsWith('https://')) {
      return {
        status: 200, ok: true,
        headers: new Headers(strong ? {
          'strict-transport-security': 'max-age=31536000',
          'content-security-policy': "default-src 'self'; frame-ancestors 'none'",
          'x-content-type-options': 'nosniff',
          'referrer-policy': 'strict-origin',
        } : {}),
        text: async () => '<html></html>', body: null,
      };
    }
    throw new Error('unexpected url ' + u);
  };
}

test('strong domain scores high with evidence and no fixes needed', async () => {
  const r = await domainTrustAudit(mockFetch(), { domain: 'acme.com' }, { now: NOW });
  assert.equal(r.found, true);
  assert.ok(r.score >= 95, 'score ' + r.score);
  assert.equal(r.grade, 'strong');
  assert.equal(r.evidence.dkim.selectors_found[0], 'google');
  assert.equal(r.evidence.certificate.status, 'ct_record_found');
  assert.ok(r.evidence.certificate.days_until_expiry > 0);
  assert.equal(r.evidence.rdap.registrar, 'Acme Registrar');
  const preview = truncateTrustResult(r);
  assert.equal(preview.evidence, undefined);
  assert.equal(preview.checks.length, 7);
});

test('weak domain scores low with plain fixes', async () => {
  const r = await domainTrustAudit(mockFetch({ strong: false }), { domain: 'weak-example.org' }, { now: NOW });
  assert.ok(r.score < 40, 'score ' + r.score);
  const fixIds = r.fixes.map((f) => f.check);
  assert.ok(fixIds.includes('spf'));
  assert.ok(fixIds.includes('dmarc'));
  assert.ok(fixIds.includes('dkim'));
});

test('upstream failure is unknown and excluded, never invented', async () => {
  const r = await domainTrustAudit(async () => { throw new Error('down'); }, { domain: 'down-example.net' }, { now: NOW });
  assert.equal(r.score, null);
  assert.equal(r.grade, 'unknown');
  assert.ok(r.breakdown.every((p) => p.status === 'unknown'));
  assert.match(r.coverage, /0\/100/);
});

test('every operation 402 challenge is btoa-safe (Latin-1 only)', () => {
  for (const op of VERIFY_OPERATIONS) {
    assert.doesNotThrow(() => btoa(JSON.stringify(verifyRequirements('https://example.com', op, '0x8c2Afa56FC7474C9902f7bBf43eABe642C06E8fb'))), op.id);
  }
});
