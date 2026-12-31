import test from 'node:test';
import assert from 'node:assert/strict';
import { validateModelRouteInput, modelRoute } from '../src/verify/modelroute.js';
import { validateVerticalSearchInput, verticalSearch } from '../src/verify/verticalsearch.js';
import { validateFeedInput, feedReader, parseFeed } from '../src/verify/feeds.js';
import { validatePlacesInput, placesSearch } from '../src/verify/places.js';
import { validateSiteQaInput, siteQa } from '../src/verify/siteqa.js';
import { validateCardImageInput, cardImage, renderCardSvg } from '../src/verify/cardimage.js';

const jsonRes = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json' } });

test('model_route: cheapest fit, honest not-inference', async () => {
  const v = validateModelRouteInput({ task: 'classification', input_tokens_per_call: 1000, output_tokens_per_call: 100, calls_per_month: 1000 });
  assert.equal(v.ok, true);
  const out = await modelRoute(null, v.input);
  assert.equal(out.ok, true);
  assert.ok(out.recommendation.est_cost_per_call_usd > 0);
  assert.match(out.note, /does not run inference/);
  assert.equal(validateModelRouteInput({ task: 'nope' }).ok, false);
  const none = await modelRoute(null, validateModelRouteInput({ task: 'chat', min_context_tokens: 2000000 }).input);
  assert.equal(none.ok, false); assert.equal(none.charged, false);
});

test('vertical_search: SEC parse + upstream free failure', async () => {
  const fetchFn = async () => jsonRes({ hits: { total: { value: 42 }, hits: [{ _source: { display_names: ['ACME CORP'], form: '10-K', file_date: '2026-01-01', adsh: '0001234567-26-000001', ciks: ['0001234567'] } }] } });
  const out = await verticalSearch(fetchFn, validateVerticalSearchInput({ query: 'artificial intelligence', source: 'sec' }).input);
  assert.equal(out.ok, true); assert.equal(out.results[0].form, '10-K');
  assert.match(out.results[0].url, /sec\.gov\/Archives/);
  const bad = await verticalSearch(async () => jsonRes({}, 500), validateVerticalSearchInput({ query: 'x y' }).input);
  assert.equal(bad.ok, false); assert.equal(bad.charged, false);
});

test('feed_reader: RSS parse, non-feed refused free', async () => {
  const xml = '<?xml version="1.0"?><rss version="2.0"><channel><title>Blog</title><link>https://example.com</link><item><title>Post &amp; One</title><link>https://example.com/1</link><pubDate>Wed, 31 Dec 2026</pubDate><description>Hello</description></item></channel></rss>';
  const parsed = parseFeed(xml, 20);
  assert.equal(parsed.item_count, 1); assert.equal(parsed.items[0].title, 'Post & One');
  const fetchFn = async () => new Response(xml, { status: 200, headers: { 'content-type': 'application/rss+xml' } });
  const out = await feedReader(fetchFn, validateFeedInput({ feed_url: 'https://example.com/feed.xml' }).input);
  assert.equal(out.ok, true);
  const notFeed = await feedReader(async () => new Response('<html></html>', { status: 200 }), validateFeedInput({ feed_url: 'https://example.com/' }).input);
  assert.equal(notFeed.ok, false); assert.equal(notFeed.error, 'NOT_A_FEED');
  assert.equal(validateFeedInput({ feed_url: 'http://127.0.0.1/feed' }).ok, false);
});

test('places_search: OSM parse + area not found free', async () => {
  const fetchFn = async (url) => String(url).includes('nominatim')
    ? jsonRes([{ lat: '24.7', lon: '46.6', display_name: 'Riyadh' }])
    : jsonRes({ elements: [{ type: 'node', id: 1, lat: 24.71, lon: 46.67, tags: { name: 'Cafe One', opening_hours: 'Mo-Su 08:00-22:00', 'addr:street': 'King Fahd Rd' } }] });
  const out = await placesSearch(fetchFn, validatePlacesInput({ category: 'cafe', area: 'Riyadh' }).input);
  assert.equal(out.ok, true); assert.equal(out.places[0].name, 'Cafe One');
  assert.match(out.attribution, /OpenStreetMap/);
  const missing = await placesSearch(async () => jsonRes([]), validatePlacesInput({ category: 'cafe', area: 'Nowhere' }).input);
  assert.equal(missing.ok, false); assert.equal(missing.charged, false);
});

test('site_qa: scored checks, broken link sample', async () => {
  const html = '<html lang="en"><head><title>Acme Widgets Home</title><meta name="description" content="Widgets"><meta name="viewport" content="width=device-width"></head><body><h1>Acme</h1><img src="/a.png" alt="A"><a href="/ok">ok</a><a href="/gone">gone</a></body></html>';
  const fetchFn = async (url) => {
    const u = String(url);
    if (u.endsWith('/robots.txt')) return new Response('', { status: 404 });
    if (u.endsWith('/gone')) return new Response('no', { status: 404 });
    if (u.endsWith('/ok')) return new Response('ok', { status: 200, headers: { 'content-type': 'text/html' } });
    return new Response(html, { status: 200, headers: { 'content-type': 'text/html', 'strict-transport-security': 'max-age=1', 'content-encoding': 'gzip' } });
  };
  const out = await siteQa(fetchFn, validateSiteQaInput({ domain: 'acme.example.com' }).input);
  assert.equal(out.ok, true);
  assert.ok(out.score > 50);
  assert.equal(out.link_sample.broken_count, 1);
  assert.match(out.note, /no JavaScript rendering/);
});

test('card_image: og + chart svg, escaping, validation', async () => {
  const v = validateCardImageInput({ template: 'og', title: 'Hello <World>', brand: 'ATLAS' });
  assert.equal(v.ok, true);
  const out = await cardImage(null, v.input);
  assert.equal(out.ok, true);
  assert.match(out.svg, /Hello &lt;World&gt;/);
  assert.match(out.data_uri, /^data:image\/svg\+xml;base64,/);
  const chart = renderCardSvg(validateCardImageInput({ template: 'chart', title: 'Growth', data: [{ label: 'Jan', value: 3 }, { label: 'Feb', value: 9 }] }).input);
  assert.match(chart, /Feb/);
  assert.equal(validateCardImageInput({ title: 'x', background: 'red' }).ok, false);
  assert.equal(validateCardImageInput({ template: 'chart', title: 'x', data: [{ label: 'a', value: 1 }] }).ok, false);
});
