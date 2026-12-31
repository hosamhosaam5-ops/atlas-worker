// Website tech-stack detection tests (cycle 122 product #6): own
// signature rules on HTML/headers/cookie names/DNS, evidence +
// confidence per detection, honest empty, failed reads never charged.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validateTechStackInput, detectTechnologies, techStack, truncateTechStackResult,
} from '../src/verify/techstack.js';
import { verifyOperationByPath, verifyRequirements } from '../src/verify/catalog.js';

const NOW = Date.parse('2026-12-31T00:00:00Z');

test('catalog carries tech_stack at 0.0012 USDC / 1200 base units', () => {
  const op = verifyOperationByPath('/v1/tech/stack');
  assert.equal(op.id, 'tech_stack');
  assert.equal(op.price_usdc, 0.0012);
  const req = verifyRequirements('https://atlas.example', op, '0x1111111111111111111111111111111111111111');
  assert.equal(req.accepts[0].amount, '1200');
  assert.equal(req.accepts[0].network, 'eip155:8453');
  // Challenge must stay btoa-safe (ASCII) like every other operation.
  assert.doesNotThrow(() => btoa(JSON.stringify(req)));
});

test('validation: url or domain, SSRF shapes refused', () => {
  assert.deepEqual(validateTechStackInput({ domain: 'acme.com' }).input,
    { url: 'https://acme.com/', domain: 'acme.com' });
  assert.equal(validateTechStackInput({ url: 'https://www.acme.com/shop#x' }).input.url,
    'https://www.acme.com/shop');
  assert.equal(validateTechStackInput({ url: 'https://acme.com', domain: 'acme.com' }).ok, false);
  assert.equal(validateTechStackInput({}).ok, false);
  assert.equal(validateTechStackInput({ domain: 'acme.com', extra: 1 }).ok, false);
  for (const bad of [
    { url: 'http://169.254.169.254/latest/meta-data/' },
    { url: 'http://127.0.0.1/admin' },
    { url: 'https://user:pass@acme.com/' },
    { url: 'https://acme.com:8443/' },
    { domain: 'localhost' },
    { domain: 'not a domain' },
  ]) {
    assert.equal(validateTechStackInput(bad).ok, false, JSON.stringify(bad));
  }
});

const SHOPIFY_HTML = `<html><head>
<script src="https://cdn.shopify.com/s/files/1/0001/theme.js"></script>
<script src="https://www.googletagmanager.com/gtag/js?id=G-ABC1234567"></script>
<script src="https://www.googletagmanager.com/gtm.js?id=GTM-XYZ99"></script>
<script>fbq('init', '123456789');</script>
<script src="https://connect.facebook.net/en_US/fbevents.js"></script>
<script src="https://js.stripe.com/v3"></script>
<script>var stripe = Stripe('pk_live_51H7examplekeyvalue1234567890');</script>
</head><body class="flex items-center justify-between px-4 py-2 bg-white text-sm font-bold rounded-lg shadow w-full mx-auto">
<div id="__next"><div data-reactroot=""></div></div>
<script src="/_next/static/chunks/main.js"></script>
<script src="https://widget.intercom.io/widget/abc"></script>
<script src="https://js.hs-scripts.com/12345.js"></script>
</body></html>`;

test('detect: shopify store stack with evidence and confidence', () => {
  const detections = detectTechnologies({
    html: SHOPIFY_HTML,
    headers: { 'cf-ray': '8abc123-FRA', server: 'cloudflare', 'set-cookie': '_shopify_y=secretvalue; Path=/, __cf_bm=anothersecret; Path=/' },
    dnsRecords: [
      { type: 'NS', data: 'ada.ns.cloudflare.com.' },
      { type: 'MX', data: '10 aspmx.l.google.com.' },
      { type: 'TXT', data: 'google-site-verification=abc123tokenvalue' },
    ],
  });
  const names = detections.map((d) => d.name);
  for (const expected of ['Shopify', 'Google Analytics', 'Google Tag Manager', 'Meta Pixel',
    'Stripe', 'Next.js', 'React', 'Intercom', 'HubSpot', 'Cloudflare', 'Google Workspace',
    'Tailwind CSS']) {
    assert.ok(names.includes(expected), expected + ' in ' + names.join(','));
  }
  for (const d of detections) {
    assert.ok(d.evidence.length >= 1, d.name + ' has evidence');
    assert.ok(['high', 'medium', 'low'].includes(d.confidence), d.name);
    assert.ok(d.confidence_score > 0 && d.confidence_score <= 0.99, d.name);
    for (const e of d.evidence) {
      assert.ok(e.snippet.length > 0 && e.snippet.length <= 130, d.name + ' snippet bounded');
      assert.doesNotMatch(e.snippet, /secretvalue|anothersecret|pk_live_51H7/, d.name + ' snippet redacted');
    }
  }
  const shopify = detections.find((d) => d.name === 'Shopify');
  assert.equal(shopify.confidence, 'high');
  assert.ok(shopify.evidence.some((e) => e.source === 'cookie'));
  const cloudflare = detections.find((d) => d.name === 'Cloudflare');
  assert.ok(cloudflare.evidence.some((e) => e.source === 'dns'));
  assert.ok(cloudflare.evidence.some((e) => e.source === 'header'));
});

const WP_HTML = `<html><head><meta name="generator" content="WordPress 6.7">
<link rel="stylesheet" href="https://acme.com/wp-content/plugins/woocommerce/assets/css/woocommerce.css">
<script src="https://acme.com/wp-includes/js/jquery/jquery.min.js"></script>
<script src="https://www.paypal.com/sdk/js?client-id=sb"></script>
<link href="https://fonts.googleapis.com/css2?family=Inter" rel="stylesheet">
</head><body><div data-v-app id="app"></div>
<script src="/js/vue.runtime.min.js"></script>
<link rel="stylesheet" href="/css/bootstrap.min.css">
</body></html>`;

test('detect: wordpress/woocommerce/paypal/vue/bootstrap stack', () => {
  const names = detectTechnologies({
    html: WP_HTML,
    headers: { server: 'nginx', 'x-powered-by': 'PHP/8.2.1' },
    dnsRecords: [{ type: 'MX', data: '10 acme-com.mail.protection.outlook.com.' }],
  }).map((d) => d.name);
  for (const expected of ['WordPress', 'WooCommerce', 'PayPal', 'Vue.js', 'Bootstrap',
    'jQuery', 'Google Fonts', 'Nginx', 'PHP', 'Microsoft 365']) {
    assert.ok(names.includes(expected), expected + ' in ' + names.join(','));
  }
  assert.ok(!names.includes('Shopify'));
  assert.ok(!names.includes('Stripe'));
});

test('detect: honest empty on a plain page, no guessing', () => {
  const detections = detectTechnologies({
    html: '<html><body><h1>Hello</h1><p>Plain static page about our bakery.</p></body></html>',
    headers: { 'content-type': 'text/html' },
    dnsRecords: [],
  });
  assert.deepEqual(detections, []);
});

function mockFetch({ robots = 'User-agent: *\nAllow: /', pageStatus = 200, pageBody = SHOPIFY_HTML, headers = {} } = {}) {
  return async (url) => {
    const u = String(url);
    if (u.endsWith('/robots.txt')) {
      return new Response(robots, { status: 200, headers: { 'content-type': 'text/plain' } });
    }
    if (u.includes('cloudflare-dns.com') || u.includes('dns.google')) {
      const parsed = new URL(u);
      const type = parsed.searchParams.get('type');
      const answers = {
        NS: [{ type: 2, data: 'ada.ns.cloudflare.com.' }],
        MX: [{ type: 15, data: '10 aspmx.l.google.com.' }],
        TXT: [{ type: 16, data: '"v=spf1 include:_spf.google.com ~all"' }],
      }[type] || [];
      return Response.json({ Status: 0, Answer: answers });
    }
    return new Response(pageBody, {
      status: pageStatus,
      headers: { 'content-type': 'text/html; charset=utf-8', 'cf-ray': '8abc-FRA', ...headers },
    });
  };
}

test('techStack: full result grouped by category; preview truncates to 5', async () => {
  const r = await techStack(mockFetch(), { url: 'https://acme.com/', domain: 'acme.com' }, { now: NOW });
  assert.equal(r.ok, true);
  assert.ok(r.detection_count >= 8, 'count ' + r.detection_count);
  assert.ok(r.detected_names.includes('Shopify'));
  assert.ok(r.by_category.ecommerce.includes('Shopify'));
  assert.ok(r.by_category.analytics.includes('Google Analytics'));
  assert.equal(r.sources_checked.dns.NS, 'ok');
  assert.equal(r.sources_checked.robots.status, 'allowed');
  const preview = truncateTechStackResult(r);
  assert.equal(preview.detections.length, 5);
  assert.equal(preview.detection_count, r.detection_count);
  assert.ok(!('evidence' in preview.detections[0]));
});

test('techStack: robots-disallowed and blocked reads are free errors', async () => {
  let pageFetched = false;
  const robotsFetch = async (url) => {
    if (String(url).endsWith('/robots.txt')) {
      return new Response('User-agent: *\nDisallow: /', { status: 200, headers: { 'content-type': 'text/plain' } });
    }
    pageFetched = true;
    return new Response(SHOPIFY_HTML, { status: 200, headers: { 'content-type': 'text/html' } });
  };
  const disallowed = await techStack(robotsFetch, { url: 'https://acme.com/', domain: 'acme.com' }, { now: NOW });
  assert.equal(disallowed.ok, false);
  assert.equal(disallowed.error, 'ROBOTS_DISALLOWED');
  assert.equal(disallowed.charged, false);
  assert.equal(pageFetched, false);

  const blocked = await techStack(mockFetch({ pageStatus: 403, pageBody: 'no' }),
    { url: 'https://acme.com/', domain: 'acme.com' }, { now: NOW });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.error, 'PAGE_BLOCKED');
  assert.equal(blocked.charged, false);
});

test('techStack: successful read with no signatures is honest empty', async () => {
  const r = await techStack(
    mockFetch({ pageBody: '<html><body><h1>Bakery</h1><p>Fresh bread daily.</p></body></html>' }),
    { url: 'https://bakery.example/', domain: 'bakery.example' }, { now: NOW });
  // cf-ray header in the mock still detects Cloudflare; strip it via a
  // dedicated fetch to prove the empty path.
  assert.equal(r.ok, true);
  const emptyFetch = async (url) => {
    const u = String(url);
    if (u.endsWith('/robots.txt')) return new Response('User-agent: *\nAllow: /', { status: 200 });
    if (u.includes('cloudflare-dns.com') || u.includes('dns.google')) {
      return Response.json({ Status: 0, Answer: [] });
    }
    return new Response('<html><body><h1>Bakery</h1><p>Fresh bread daily.</p></body></html>',
      { status: 200, headers: { 'content-type': 'text/html' } });
  };
  const empty = await techStack(emptyFetch, { url: 'https://bakery.example/', domain: 'bakery.example' }, { now: NOW });
  assert.equal(empty.ok, true);
  assert.equal(empty.detection_count, 0);
  assert.deepEqual(empty.detections, []);
  assert.match(empty.note, /Honest empty/);
});
