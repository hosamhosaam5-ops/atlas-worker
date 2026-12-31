// URL-to-Markdown extraction tests (cycle 122 product #3): robots-aware,
// SSRF-safe, honest errors, failed reads never charged.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validateExtractInput, extractMarkdown, truncateExtractResult,
  htmlToMarkdown, robotsAllows,
} from '../src/verify/extract.js';
import { verifyOperationByPath, verifyRequirements } from '../src/verify/catalog.js';

const NOW = Date.parse('2026-12-31T00:00:00Z');

test('catalog carries extract_markdown at 0.0015 USDC / 1500 base units', () => {
  const op = verifyOperationByPath('/v1/extract/markdown');
  assert.equal(op.id, 'extract_markdown');
  assert.equal(op.price_usdc, 0.0015);
  const req = verifyRequirements('https://atlas.example', op, '0x1111111111111111111111111111111111111111');
  assert.equal(req.accepts[0].amount, '1500');
  // Challenge must stay btoa-safe (ASCII) like every other operation.
  assert.doesNotThrow(() => btoa(JSON.stringify(req)));
});

test('validation: public URL accepted, SSRF shapes refused', () => {
  assert.equal(validateExtractInput({ url: 'https://acme.com/a#frag' }).input.url, 'https://acme.com/a');
  for (const bad of [
    'http://169.254.169.254/latest/meta-data/',
    'http://127.0.0.1/admin',
    'http://10.0.0.5/',
    'http://192.168.1.1/',
    'http://[::1]/',
    'https://user:pass@acme.com/',
    'https://acme.com:8443/',
    'file:///etc/passwd',
    'not a url',
  ]) {
    assert.equal(validateExtractInput({ url: bad }).ok, false, bad);
  }
  assert.equal(validateExtractInput({}).ok, false);
  assert.equal(validateExtractInput({ url: 'https://acme.com/', extra: 1 }).ok, false);
});

test('robots: disallow, specific-agent allow, wildcard and anchor', () => {
  assert.equal(robotsAllows('User-agent: *\nDisallow: /private/', 'atlas-extract', '/private/x').allowed, false);
  assert.equal(robotsAllows('User-agent: *\nDisallow: /private/\n\nUser-agent: atlas-extract\nAllow: /private/ok', 'atlas-extract', '/private/ok').allowed, true);
  assert.equal(robotsAllows('User-agent: *\nDisallow: /*.pdf$', 'atlas-extract', '/a/b.pdf').allowed, false);
  assert.equal(robotsAllows('User-agent: *\nDisallow: /*.pdf$', 'atlas-extract', '/a/b.pdf?x=1').allowed, true);
  assert.equal(robotsAllows('', 'atlas-extract', '/anything').allowed, true);
});

const PAGE = `<html lang="en"><head><title>Doc &amp; Title</title>
<meta name="description" content="A test article">
<meta name="author" content="Jane Doe">
<meta property="article:published_time" content="2026-01-01T00:00:00Z">
<link rel="canonical" href="https://acme.com/blog/post"></head>
<body><nav><a href="/home">Home nav</a></nav>
<main><h1>Heading One</h1>
<p>First <strong>bold</strong> paragraph with <a href="/rel">a link</a> and enough words to pass the minimum readable content check easily.</p>
<h2>Section</h2><ul><li>Item one</li><li>Item two</li></ul>
<blockquote>Quoted words here</blockquote>
<table><tr><th>Name</th><th>Price</th></tr><tr><td>Widget</td><td>3</td></tr></table>
<script>alert(1)</script></main><footer>footer junk</footer></body></html>`;

test('htmlToMarkdown: headings, emphasis, links, lists, tables; chrome dropped', () => {
  const md = htmlToMarkdown(PAGE, 'https://acme.com/blog/post');
  assert.match(md, /# Heading One/);
  assert.match(md, /## Section/);
  assert.match(md, /\*\*bold\*\*/);
  assert.match(md, /\[a link\]\(https:\/\/acme\.com\/rel\)/);
  assert.match(md, /- Item one\n- Item two/);
  assert.match(md, /> Quoted words here/);
  assert.match(md, /\| Name \| Price \|\n\| --- \| --- \|\n\| Widget \| 3 \|/);
  assert.doesNotMatch(md, /Home nav|footer junk|alert/);
});

function mockFetch({ robots = 'User-agent: *\nAllow: /', pageStatus = 200, pageBody = PAGE, contentType = 'text/html; charset=utf-8', redirectTo = null } = {}) {
  return async (url) => {
    const u = String(url);
    if (u.endsWith('/robots.txt')) {
      return new Response(robots, { status: 200, headers: { 'content-type': 'text/plain' } });
    }
    if (redirectTo) {
      return new Response('', { status: 302, headers: { location: redirectTo } });
    }
    return new Response(pageBody, { status: pageStatus, headers: { 'content-type': contentType } });
  };
}

test('extract: full result with metadata, counts, robots verdict', async () => {
  const r = await extractMarkdown(mockFetch(), { url: 'https://acme.com/blog/post' }, { now: NOW });
  assert.equal(r.ok, true);
  assert.equal(r.title, 'Doc & Title');
  assert.equal(r.author, 'Jane Doe');
  assert.equal(r.published_at, '2026-01-01T00:00:00Z');
  assert.equal(r.language, 'en');
  assert.equal(r.canonical_url, 'https://acme.com/blog/post');
  assert.ok(r.word_count > 20);
  assert.deepEqual(r.links, ['https://acme.com/rel']);
  assert.equal(r.robots.status, 'allowed');
  const preview = truncateExtractResult(r);
  assert.ok(preview.markdown_preview.length <= 2000);
  assert.equal(preview.markdown_chars_total, r.markdown.length);
});

test('extract: robots-disallowed path is refused before fetching the page', async () => {
  let pageFetched = false;
  const fetchFn = async (url) => {
    if (String(url).endsWith('/robots.txt')) {
      return new Response('User-agent: *\nDisallow: /blog/', { status: 200, headers: { 'content-type': 'text/plain' } });
    }
    pageFetched = true;
    return new Response(PAGE, { status: 200, headers: { 'content-type': 'text/html' } });
  };
  const r = await extractMarkdown(fetchFn, { url: 'https://acme.com/blog/post' }, { now: NOW });
  assert.equal(r.ok, false);
  assert.equal(r.error, 'ROBOTS_DISALLOWED');
  assert.equal(r.charged, false);
  assert.equal(pageFetched, false);
});

test('extract: blocked, empty, login-wall, and bad-type reads are honest errors', async () => {
  const blocked = await extractMarkdown(mockFetch({ pageStatus: 403, pageBody: 'no' }), { url: 'https://acme.com/x' }, { now: NOW });
  assert.equal(blocked.error, 'PAGE_BLOCKED');
  assert.equal(blocked.charged, false);

  const empty = await extractMarkdown(
    mockFetch({ pageBody: '<html><body><div id="app"></div><script>render()</script></body></html>' }),
    { url: 'https://acme.com/app' }, { now: NOW });
  assert.equal(empty.error, 'EMPTY_EXTRACTION');

  const wall = await extractMarkdown(
    mockFetch({ pageBody: '<html><body><main><p>Sign in to continue reading this story about markets and other things today.</p></main></body></html>' }),
    { url: 'https://acme.com/story' }, { now: NOW });
  assert.equal(wall.error, 'LOGIN_WALL');

  const pdf = await extractMarkdown(
    mockFetch({ pageBody: '%PDF-1.4 binary', contentType: 'application/pdf' }),
    { url: 'https://acme.com/file.pdf' }, { now: NOW });
  assert.equal(pdf.error, 'UNSUPPORTED_CONTENT_TYPE');
});

test('extract: redirect to a private host is blocked', async () => {
  const r = await extractMarkdown(
    mockFetch({ redirectTo: 'http://169.254.169.254/latest/meta-data/' }),
    { url: 'https://acme.com/redir' }, { now: NOW });
  assert.equal(r.ok, false);
  assert.equal(r.error, 'REDIRECT_BLOCKED');
  assert.equal(r.charged, false);
});
