import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  validatePageExtractInput, pageExtract, truncatePageExtractResult,
} from '../src/verify/pageextract.js';

const fakeFetch = async () => { throw new Error('fetchFn must not be called directly'); };
const run = (html, url = 'https://shop.example-store.com/item') =>
  pageExtract(fakeFetch, { url }, {
    fetchPublicHtml: async (fetchFn, u) => (typeof html === 'object' ? html : {
      ok: true, url: u, final_url: u, status: 200,
      content_type: 'text/html; charset=utf-8', html,
    }),
  });

const PRODUCT_HTML = `<!doctype html><html lang="en"><head>
<title>Blue Widget — Store</title>
<meta name="description" content="A sturdy blue widget.">
<link rel="canonical" href="/item/blue-widget">
<meta property="og:title" content="Blue Widget">
<meta property="og:type" content="product">
<meta property="og:image" content="/img/widget.jpg">
<meta property="product:price:amount" content="49.99">
<meta property="product:price:currency" content="USD">
<meta name="twitter:card" content="summary_large_image">
<script type="application/ld+json">
{"@context":"https://schema.org","@type":"Product","name":"Blue Widget",
 "brand":{"@type":"Brand","name":"Acme"},"sku":"BW-100",
 "offers":{"@type":"Offer","price":"49.99","priceCurrency":"USD",
           "availability":"https://schema.org/InStock"}}
</script>
<script type="application/ld+json">
{"@context":"https://schema.org","@type":"BreadcrumbList","itemListElement":[
 {"@type":"ListItem","position":2,"name":"Widgets"},
 {"@type":"ListItem","position":1,"name":"Home"}]}
</script>
</head><body>
<h1>Blue Widget</h1><h2>Details</h2>
<p>Only $49.99 today, was $79.99. Also €45 in EU.</p>
<img src="/a.jpg"><img src="/b.jpg">
<a href="/about">About</a> <a href="https://instagram.com/acmestore">IG</a>
</body></html>`;

test('product JSON-LD page: product, OG, breadcrumbs, prices, counts', async () => {
  const r = await run(PRODUCT_HTML);
  assert.equal(r.ok, true);
  assert.equal(r.title, 'Blue Widget — Store');
  assert.equal(r.lang, 'en');
  assert.equal(r.canonical, 'https://shop.example-store.com/item/blue-widget');
  assert.equal(r.opengraph.image, 'https://shop.example-store.com/img/widget.jpg');
  assert.equal(r.twitter.card, 'summary_large_image');
  assert.ok(r.jsonld_types.includes('Product'));
  assert.ok(r.jsonld_types.includes('BreadcrumbList'));
  // JSON-LD product only — OG duplicate (same name+price) is not re-added.
  assert.equal(r.products.length, 1);
  assert.deepEqual(r.products[0], {
    name: 'Blue Widget', price: 49.99, currency: 'USD',
    availability: 'InStock', brand: 'Acme', sku: 'BW-100', source: 'json-ld',
  });
  assert.deepEqual(r.breadcrumbs.map((b) => b.name), ['Home', 'Widgets']);
  assert.ok(r.prices.some((p) => p.amount === 49.99 && p.currency === 'USD'));
  assert.ok(r.prices.some((p) => p.amount === 45 && p.currency === 'EUR'));
  assert.ok(r.prices.every((p) => p.context.length <= 80));
  assert.deepEqual(r.headings, [
    { level: 1, text: 'Blue Widget' }, { level: 2, text: 'Details' },
  ]);
  assert.equal(r.counts.images, 2);
  assert.equal(r.counts.links, 2);
  assert.ok(r.counts.words > 5);
  assert.deepEqual(r.contacts.social, [
    { platform: 'instagram', url: 'https://instagram.com/acmestore' },
  ]);
  assert.deepEqual(r.contacts.contact_pages, ['https://shop.example-store.com/about']);
  assert.match(r.limits, /robots\.txt respected/);
});

const ORG_HTML = `<!doctype html><html lang="ar"><head><title>مطعم النور</title>
<script type="application/ld+json">
{"@context":"https://schema.org","@graph":[
 {"@type":"LocalBusiness","name":"مطعم النور","email":"hello@alnoor.example.org",
  "telephone":"+966 11 234 5678",
  "address":{"@type":"PostalAddress","addressLocality":"الرياض","addressCountry":"SA"}},
 {"@type":"FAQPage","mainEntity":[
   {"@type":"Question","name":"هل يوجد توصيل؟"},
   {"@type":"Question","name":"ما ساعات العمل؟"}]},
 {"@type":"Article","headline":"افتتاح الفرع الجديد",
  "author":{"@type":"Person","name":"سارة"},"datePublished":"2026-12-01"}
]}
</script></head><body>
<h1>مطعم النور</h1>
<p>تواصل: <a href="mailto:info@alnoor-restaurant.sa">info@alnoor-restaurant.sa</a>
 أو <a href="tel:+966112345678">اتصل</a> أو +966 55 123 4567</p>
<p>placeholder: name@example.com و your@email.com لا تُحتسب</p>
<a href="https://x.com/alnoor">X</a>
<a href="https://www.youtube.com/@alnoor">YT</a>
<a href="/contact-us">تواصل معنا</a>
<a href="https://other-site.com/contact">خارجي</a>
</body></html>`;

test('org contacts page: organization, article, FAQ, published contacts only', async () => {
  const r = await run(ORG_HTML, 'https://alnoor-restaurant.sa/');
  assert.equal(r.ok, true);
  assert.equal(r.lang, 'ar');
  assert.equal(r.organizations.length, 1);
  assert.equal(r.organizations[0].name, 'مطعم النور');
  assert.deepEqual(r.organizations[0].address, { locality: 'الرياض', country: 'SA' });
  assert.equal(r.faq_question_count, 2);
  assert.deepEqual(r.articles, [{
    headline: 'افتتاح الفرع الجديد', author: 'سارة', date_published: '2026-12-01',
  }]);
  assert.ok(r.contacts.emails.includes('info@alnoor-restaurant.sa'));
  assert.ok(!r.contacts.emails.some((e) => e.includes('example')));
  assert.ok(r.contacts.phones.includes('+966112345678'));
  assert.ok(r.contacts.phones.includes('+966551234567'));
  // tel: + org telephone dedupe to one entry.
  assert.equal(r.contacts.phones.filter((p) => p === '+966112345678').length, 1);
  assert.deepEqual(r.contacts.social.map((s) => s.platform), ['twitter', 'youtube']);
  assert.deepEqual(r.contacts.contact_pages, ['https://alnoor-restaurant.sa/contact-us']);
});

test('prices: SAR forms and Arabic-Indic digits, deduped', async () => {
  const html = `<html><head><title>أسعار</title></head><body>
    <p>الاشتراك ١٢٩٫٥٠ ر.س شهريًا، والإعداد SAR 1,299 مرة واحدة.</p>
    <p>خصم: 99 ريال بدل 129.50 ر.س — و 250 AED للخليج و £30.</p>
    <p>تكرار 99 ريال مرة أخرى لا يتكرر في النتيجة.</p>
  </body></html>`;
  const r = await run(html, 'https://pricing.example-store.com/');
  const byKey = Object.fromEntries(r.prices.map((p) => [`${p.amount}|${p.currency}`, p]));
  assert.ok(byKey['129.5|SAR'], JSON.stringify(r.prices));
  assert.ok(byKey['1299|SAR']);
  assert.ok(byKey['99|SAR']);
  assert.ok(byKey['250|AED']);
  assert.ok(byKey['30|GBP']);
  assert.equal(r.prices.filter((p) => p.amount === 99 && p.currency === 'SAR').length, 1);
});

test('OG-only page: product synthesized from OpenGraph', async () => {
  const html = `<html><head><title>حقيبة جلد</title>
    <meta property="og:title" content="حقيبة جلد طبيعي">
    <meta property="og:type" content="product">
    <meta property="og:price:amount" content="349">
    <meta property="og:price:currency" content="sar">
    <meta name="twitter:title" content="حقيبة جلد">
    </head><body><h1>حقيبة جلد طبيعي</h1><p>349 ر.س</p></body></html>`;
  const r = await run(html, 'https://bags.example-store.com/p/1');
  assert.equal(r.products.length, 1);
  assert.deepEqual(r.products[0], {
    name: 'حقيبة جلد طبيعي', price: 349, currency: 'SAR',
    availability: null, brand: null, sku: null, source: 'opengraph',
  });
  assert.deepEqual(r.jsonld_types, []);
});

test('fetch failure passthrough with charged:false', async () => {
  const r = await run({
    ok: false, charged: false, error: 'robots_disallowed',
    message: 'robots.txt disallows fetching this URL.',
  }, 'https://blocked.example-store.com/');
  assert.deepEqual(r, {
    ok: false, charged: false, error: 'robots_disallowed',
    message: 'robots.txt disallows fetching this URL.',
  });
  assert.equal(truncatePageExtractResult(r), r);
});

test('validation rejects private IP, localhost, credentials, bad scheme', async () => {
  for (const url of [
    'http://127.0.0.1/admin', 'http://10.0.0.5/', 'http://192.168.1.1/',
    'http://172.16.0.1/', 'http://169.254.169.254/latest/meta-data/',
    'http://[::1]/', 'http://[fe80::1]/', 'http://localhost:8080/',
    'https://user:pass@shop.example-store.com/', 'ftp://files.example-store.com/',
    'not-a-url', '',
  ]) {
    const v = validatePageExtractInput({ url });
    assert.equal(v.ok, false, url);
    assert.equal(v.charged, false, url);
    const r = await pageExtract(fakeFetch, { url });
    assert.equal(r.ok, false, url);
    assert.equal(r.charged, false, url);
  }
  assert.equal(validatePageExtractInput(null).ok, false);
  assert.equal(validatePageExtractInput({}).ok, false);
  const ok = validatePageExtractInput({ url: 'https://shop.example-store.com/p#frag' });
  assert.equal(ok.ok, true);
  assert.equal(ok.input.url, 'https://shop.example-store.com/p');
});

test('truncate: 2 products, 5 prices, contact counts only', async () => {
  const r = await run(PRODUCT_HTML);
  const t = truncatePageExtractResult(r);
  assert.equal(t.preview, true);
  assert.equal(t.title, r.title);
  assert.ok(t.products.length <= 2);
  assert.ok(t.prices.length <= 5);
  assert.deepEqual(t.contacts, {
    emails: 0, phones: 0, social: 1, contact_pages: 1,
  });
  assert.match(t.preview_note, /Preview only/);
  // No raw contact values leak into the preview.
  assert.ok(!JSON.stringify(t.contacts).includes('instagram.com'));
});

test('deps injection overrides fetchPublicHtml', async () => {
  const r = await pageExtract(fakeFetch, { url: 'https://a.example-store.com/' }, {
    fetchPublicHtml: async (fetchFn, url) => ({
      ok: true, url, final_url: url, status: 200,
      content_type: 'text/html', html: '<html><head><title>Injected</title></head><body>x</body></html>',
    }),
  });
  assert.equal(r.title, 'Injected');
});
