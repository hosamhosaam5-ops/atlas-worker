// ATLAS URL-to-Markdown extraction (cycle 122 product #3, founder
// approved 2026-12-31): fetch one PUBLIC page and return its main
// content as clean Markdown for research/RAG agents.
//
// Safety contract:
// - SSRF guard on the input URL and on every redirect hop
//   (assertPublicHttpUrl: http/https only, no credentials, ports
//   80/443 only, no private/loopback/link-local/metadata hosts).
// - robots.txt is fetched and honoured for our user-agent before the
//   page is fetched; a disallowed path is refused, never fetched.
// - No login, cookie, or paywall bypass: 401/403/407 and login-wall
//   pages return an honest error, not content.
// - Size cap (1 MB read), time cap, redirect cap (3), content-type
//   allowlist (HTML / XHTML / plain text / Markdown).
// - Failed, blocked, robots-disallowed, or empty reads return
//   { ok:false, charged:false } shapes; the paid handler runs this
//   BEFORE settlement so a failed read is never charged.
// - Inputs and extracted content are not stored.

import { assertPublicHttpUrl } from './engine.js';

export const EXTRACT_LIMITS = Object.freeze({
  max_url_length: 2048,
  max_bytes: 1_000_000,
  max_markdown_chars: 60_000,
  preview_markdown_chars: 2_000,
  timeout_ms: 8_000,
  max_redirects: 3,
});

const USER_AGENT = 'ATLAS-Extract/1.0 (+https://atlas-worker.hosamhosaam5.workers.dev/offer)';
const ROBOTS_AGENT = 'atlas-extract';
const ALLOWED_TYPES = ['text/html', 'application/xhtml+xml', 'text/plain', 'text/markdown', 'text/x-markdown'];

export function validateExtractInput(body) {
  const fail = (error, detail = {}) => ({ ok: false, error, ...detail });
  if (!body || typeof body !== 'object' || Array.isArray(body)) return fail('INVALID_JSON_BODY');
  const extra = Object.keys(body).filter((k) => k !== 'url');
  if (extra.length) return fail('UNKNOWN_FIELDS', { fields: extra, message: 'Send {url:"https://example.org/article"}. Not charged.' });
  if (typeof body.url !== 'string' || !body.url.trim()) {
    return fail('URL_REQUIRED', { message: 'Send {url:"https://..."} for one public page. Not charged.' });
  }
  const raw = body.url.trim();
  if (raw.length > EXTRACT_LIMITS.max_url_length) return fail('URL_TOO_LONG', { message: 'URL exceeds 2048 characters. Not charged.' });
  let url;
  try {
    url = assertPublicHttpUrl(raw);
  } catch (e) {
    return fail(String(e?.message || 'INVALID_URL'), {
      message: 'Only public http/https URLs on ports 80/443, without credentials, are accepted. Private, loopback, link-local, and metadata hosts are blocked. Not charged.',
    });
  }
  url.hash = '';
  return { ok: true, input: { url: url.toString() } };
}

// ---- robots.txt -----------------------------------------------------------

// Minimal RFC 9309 evaluation for our agent: longest matching rule wins,
// Allow beats Disallow on equal length, * wildcard and $ anchor supported.
export function robotsAllows(robotsText, agent, pathWithQuery) {
  const groups = [];
  let current = null;
  for (const rawLine of String(robotsText || '').split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, '').trim();
    if (!line) continue;
    const idx = line.indexOf(':');
    if (idx < 0) continue;
    const field = line.slice(0, idx).trim().toLowerCase();
    const value = line.slice(idx + 1).trim();
    if (field === 'user-agent') {
      if (current && current.rules.length) { groups.push(current); current = null; }
      if (!current) current = { agents: [], rules: [] };
      current.agents.push(value.toLowerCase());
    } else if ((field === 'allow' || field === 'disallow') && current) {
      current.rules.push({ allow: field === 'allow', pattern: value });
    }
  }
  if (current) groups.push(current);
  const specific = groups.filter((g) => g.agents.includes(agent));
  const chosen = specific.length ? specific : groups.filter((g) => g.agents.includes('*'));
  let best = null;
  for (const group of chosen) {
    for (const rule of group.rules) {
      if (!rule.pattern) continue;
      if (!robotsPatternMatches(rule.pattern, pathWithQuery)) continue;
      const len = rule.pattern.length;
      if (!best || len > best.len || (len === best.len && rule.allow)) {
        best = { len, allow: rule.allow, pattern: rule.pattern };
      }
    }
  }
  return best ? { allowed: best.allow, matched_rule: (best.allow ? 'Allow: ' : 'Disallow: ') + best.pattern }
    : { allowed: true, matched_rule: null };
}

function robotsPatternMatches(pattern, path) {
  let p = pattern;
  const anchored = p.endsWith('$');
  if (anchored) p = p.slice(0, -1);
  const parts = p.split('*').map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const re = new RegExp('^' + parts.join('.*') + (anchored ? '$' : ''));
  return re.test(path);
}

async function checkRobots(fetchFn, url) {
  const robotsUrl = url.origin + '/robots.txt';
  try {
    const res = await fetchFn(robotsUrl, {
      method: 'GET', redirect: 'manual',
      headers: { accept: 'text/plain', 'user-agent': USER_AGENT },
      signal: AbortSignal.timeout(4_000),
    });
    if (res.status === 401 || res.status === 403) {
      return { allowed: false, status: 'robots_forbidden', matched_rule: null, source: robotsUrl };
    }
    if (!res.ok) {
      // 404/5xx/unreachable robots: RFC 9309 treats as no restrictions
      // (5xx is "unavailable"; we proceed but say so in the result).
      return { allowed: true, status: res.status === 404 ? 'no_robots_file' : 'robots_unavailable_http_' + res.status, matched_rule: null, source: robotsUrl };
    }
    const text = (await readBodyCapped(res, 256_000)).text;
    const verdict = robotsAllows(text, ROBOTS_AGENT, url.pathname + url.search);
    return { ...verdict, status: verdict.allowed ? 'allowed' : 'disallowed', source: robotsUrl };
  } catch {
    return { allowed: true, status: 'robots_unreachable', matched_rule: null, source: robotsUrl };
  }
}

// ---- fetching -------------------------------------------------------------

async function readBodyCapped(res, maxBytes) {
  if (!res.body || typeof res.body.getReader !== 'function') {
    const text = await res.text();
    return { text: text.slice(0, maxBytes), truncated: text.length > maxBytes, bytes: text.length };
  }
  const reader = res.body.getReader();
  const chunks = [];
  let size = 0;
  let truncated = false;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        truncated = true;
        chunks.push(value.subarray(0, value.byteLength - (size - maxBytes)));
        try { await reader.cancel(); } catch { /* noop */ }
        break;
      }
      chunks.push(value);
    }
  } finally {
    try { reader.releaseLock(); } catch { /* noop */ }
  }
  const total = chunks.reduce((s, c) => s + c.byteLength, 0);
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  const charset = charsetOf(res.headers.get('content-type'));
  let text;
  try { text = new TextDecoder(charset).decode(bytes); }
  catch { text = new TextDecoder().decode(bytes); }
  return { text, truncated, bytes: size };
}

function charsetOf(contentType) {
  const m = /charset=([\w-]+)/i.exec(String(contentType || ''));
  return m ? m[1].toLowerCase() : 'utf-8';
}

async function fetchPage(fetchFn, startUrl) {
  let current = startUrl;
  const chain = [];
  for (let hop = 0; hop <= EXTRACT_LIMITS.max_redirects; hop++) {
    let res;
    try {
      res = await fetchFn(current, {
        method: 'GET', redirect: 'manual',
        headers: {
          accept: 'text/html,application/xhtml+xml,text/plain,text/markdown;q=0.9,*/*;q=0.1',
          'user-agent': USER_AGENT,
        },
        signal: AbortSignal.timeout(EXTRACT_LIMITS.timeout_ms),
      });
    } catch (e) {
      return { ok: false, error: 'FETCH_FAILED', detail: String(e?.name || 'FETCH_FAILED'), final_url: current, chain };
    }
    chain.push({ url: current, status: res.status });
    if ([301, 302, 303, 307, 308].includes(res.status)) {
      const location = res.headers.get('location');
      if (!location || hop === EXTRACT_LIMITS.max_redirects) {
        return { ok: false, error: 'TOO_MANY_REDIRECTS', final_url: current, chain };
      }
      try { current = assertPublicHttpUrl(new URL(location, current).toString()).toString(); }
      catch { return { ok: false, error: 'REDIRECT_BLOCKED', detail: 'Redirect target failed the public-URL guard.', final_url: current, chain }; }
      continue;
    }
    if (!res.ok) {
      const blocked = [401, 403, 407, 429].includes(res.status);
      return {
        ok: false, error: blocked ? 'PAGE_BLOCKED' : 'HTTP_' + res.status,
        detail: blocked
          ? 'The site refused unauthenticated access (HTTP ' + res.status + '). ATLAS does not bypass logins, paywalls, or bot walls.'
          : 'The page returned HTTP ' + res.status + '.',
        status: res.status, final_url: current, chain,
      };
    }
    const contentType = String(res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (contentType && !ALLOWED_TYPES.includes(contentType)) {
      try { await res.body?.cancel?.(); } catch { /* noop */ }
      return { ok: false, error: 'UNSUPPORTED_CONTENT_TYPE', detail: 'Content-Type ' + contentType + ' is not HTML or text.', status: res.status, final_url: current, chain };
    }
    const { text, truncated, bytes } = await readBodyCapped(res, EXTRACT_LIMITS.max_bytes);
    const headers = {};
    try {
      for (const [k, v] of res.headers.entries()) headers[String(k).toLowerCase()] = String(v);
    } catch { /* headers unavailable in some test doubles */ }
    return { ok: true, status: res.status, final_url: current, chain, content_type: contentType || 'text/html', html: text, truncated, bytes, headers };
  }
  return { ok: false, error: 'TOO_MANY_REDIRECTS', final_url: current, chain };
}

// ---- HTML to Markdown -----------------------------------------------------

const NAMED_ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', copy: '(c)', reg: '(r)',
  trade: '(tm)', hellip: '...', mdash: '--', ndash: '-', lsquo: "'", rsquo: "'",
  ldquo: '"', rdquo: '"', laquo: '<<', raquo: '>>', middot: '.', bull: '.', deg: 'deg',
};

export function decodeEntities(s) {
  return String(s || '')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => safeCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => safeCodePoint(Number(d)))
    .replace(/&([a-z]+);/gi, (m, name) => NAMED_ENTITIES[name.toLowerCase()] ?? m);
}

function safeCodePoint(n) {
  try { return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : ''; }
  catch { return ''; }
}

function attr(tag, name) {
  const m = new RegExp(name + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\'|([^\\s>]+))', 'i').exec(tag);
  return m ? decodeEntities(m[1] ?? m[2] ?? m[3] ?? '') : null;
}

function metaContent(html, key) {
  const re = /<meta\b[^>]*>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    const tag = m[0];
    const name = (attr(tag, 'name') || attr(tag, 'property') || attr(tag, 'itemprop') || '').toLowerCase();
    if (name === key) {
      const content = attr(tag, 'content');
      if (content) return content.trim();
    }
  }
  return null;
}

function stripTags(fragment) {
  return decodeEntities(String(fragment || '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}

// Inline conversion: links, images (alt only), emphasis, code.
function inlineMarkdown(fragment, baseUrl) {
  let s = String(fragment || '');
  s = s.replace(/<br\s*\/?>/gi, '\n');
  s = s.replace(/<img\b[^>]*>/gi, (tag) => {
    const alt = attr(tag, 'alt');
    return alt ? '[image: ' + alt.trim() + ']' : '';
  });
  s = s.replace(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi, (_, attrs, inner) => {
    const text = stripTags(inner);
    const href = attr('<a' + attrs + '>', 'href');
    if (!text) return '';
    if (!href || /^(javascript:|mailto:|tel:|#)/i.test(href)) return text;
    try {
      const abs = new URL(href, baseUrl).toString();
      return '[' + text + '](' + abs + ')';
    } catch { return text; }
  });
  s = s.replace(/<(strong|b)\b[^>]*>([\s\S]*?)<\/\1>/gi, (_, _t, inner) => {
    const text = stripTags(inner);
    return text ? '**' + text + '**' : '';
  });
  s = s.replace(/<(em|i)\b[^>]*>([\s\S]*?)<\/\1>/gi, (_, _t, inner) => {
    const text = stripTags(inner);
    return text ? '*' + text + '*' : '';
  });
  s = s.replace(/<code\b[^>]*>([\s\S]*?)<\/code>/gi, (_, inner) => {
    const text = stripTags(inner);
    return text ? '`' + text + '`' : '';
  });
  s = stripTagsKeepLinks(s);
  return s.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
}

// stripTags would eat the markdown link syntax brackets' inner text is
// fine, but it must not remove [text](url): those contain no < >, so a
// plain tag strip is safe after the replacements above.
function stripTagsKeepLinks(s) {
  return decodeEntities(String(s || '').replace(/<[^>]+>/g, ' '));
}

function tableMarkdown(tableHtml, baseUrl) {
  const rows = [];
  const rowRe = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
  let m;
  while ((m = rowRe.exec(tableHtml)) !== null) {
    const cells = [];
    const cellRe = /<(th|td)\b[^>]*>([\s\S]*?)<\/\1>/gi;
    let c;
    while ((c = cellRe.exec(m[1])) !== null) {
      cells.push(inlineMarkdown(c[2], baseUrl).replace(/\|/g, '\\|').replace(/\n/g, ' '));
    }
    if (cells.length) rows.push(cells);
  }
  if (!rows.length) return '';
  const width = Math.max(...rows.map((r) => r.length));
  const pad = (r) => '| ' + Array.from({ length: width }, (_, i) => r[i] ?? '').join(' | ') + ' |';
  const lines = [pad(rows[0]), '| ' + Array.from({ length: width }, () => '---').join(' | ') + ' |'];
  for (const row of rows.slice(1)) lines.push(pad(row));
  return lines.join('\n');
}

export function htmlToMarkdown(html, baseUrl) {
  let s = String(html || '');
  // Drop non-content regions wholesale.
  s = s.replace(/<!--[\s\S]*?-->/g, ' ');
  s = s.replace(/<(script|style|noscript|svg|iframe|form|button|select|textarea|input|nav|header|footer|aside)\b[\s\S]*?<\/\1>/gi, ' ');
  s = s.replace(/<(script|style|noscript|svg|iframe|input|link|meta)\b[^>]*\/?>/gi, ' ');
  // Prefer <main>/<article> when present and substantial.
  const main = /<main\b[^>]*>([\s\S]*?)<\/main>/i.exec(s);
  const article = /<article\b[^>]*>([\s\S]*?)<\/article>/i.exec(s);
  const body = /<body\b[^>]*>([\s\S]*?)<\/body>/i.exec(s);
  let region = s;
  if (main && stripTags(main[1]).length >= 200) region = main[1];
  else if (article && stripTags(article[1]).length >= 200) region = article[1];
  else if (body) region = body[1];

  const blocks = [];
  // Tokenize block-level elements in document order.
  const blockRe = /<(h[1-6]|p|li|blockquote|pre|table|hr)\b[^>]*>([\s\S]*?)<\/\1>|<hr\b[^>]*\/?>/gi;
  let m;
  let matched = false;
  while ((m = blockRe.exec(region)) !== null) {
    matched = true;
    const tag = (m[1] || 'hr').toLowerCase();
    const inner = m[2] || '';
    if (tag === 'hr') { blocks.push('---'); continue; }
    if (tag === 'table') {
      const t = tableMarkdown(inner, baseUrl);
      if (t) blocks.push(t);
      continue;
    }
    if (tag === 'pre') {
      const code = decodeEntities(inner.replace(/<[^>]+>/g, '')).replace(/\n{3,}/g, '\n\n').trim();
      if (code) blocks.push('```\n' + code.slice(0, 4000) + '\n```');
      continue;
    }
    const text = inlineMarkdown(inner, baseUrl);
    if (!text) continue;
    if (tag.startsWith('h')) blocks.push('#'.repeat(Number(tag[1])) + ' ' + text.replace(/\n/g, ' '));
    else if (tag === 'li') blocks.push('- ' + text.replace(/\n/g, ' '));
    else if (tag === 'blockquote') blocks.push(text.split('\n').map((l) => '> ' + l).join('\n'));
    else blocks.push(text);
  }
  if (!matched || !blocks.length) {
    const text = inlineMarkdown(region, baseUrl);
    if (text) blocks.push(text);
  }
  // Collapse consecutive list items into one block.
  const merged = [];
  for (const block of blocks) {
    const last = merged[merged.length - 1];
    if (last && last.startsWith('- ') && block.startsWith('- ')) merged[merged.length - 1] = last + '\n' + block;
    else merged.push(block);
  }
  // Drop exact duplicate consecutive blocks (common in templated pages).
  const deduped = merged.filter((b, i) => i === 0 || b !== merged[i - 1]);
  return deduped.join('\n\n').replace(/\n{3,}/g, '\n\n').trim();
}

export function extractMetadata(html) {
  const titleTag = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  return {
    title: metaContent(html, 'og:title') || (titleTag ? stripTags(titleTag[1]) : null) || null,
    description: metaContent(html, 'description') || metaContent(html, 'og:description'),
    author: metaContent(html, 'author') || metaContent(html, 'article:author'),
    published_at: metaContent(html, 'article:published_time') || metaContent(html, 'date') || metaContent(html, 'pubdate'),
    language: (() => {
      const m = /<html\b[^>]*\blang\s*=\s*["']([^"']+)["']/i.exec(html);
      return m ? m[1] : null;
    })(),
    canonical_url: (() => {
      const re = /<link\b[^>]*>/gi;
      let m;
      while ((m = re.exec(html)) !== null) {
        if ((attr(m[0], 'rel') || '').toLowerCase() === 'canonical') return attr(m[0], 'href');
      }
      return null;
    })(),
  };
}

// Shared public-page fetcher for sibling products (tech-stack detection,
// agent-readiness): same robots + SSRF + redirect + size/time contract as
// extraction. Returns { ok:false, error, charged:false, robots, ... } on
// any failed/blocked/robots-disallowed read so callers can refuse before
// settlement; on success the raw HTML plus response headers.
export async function fetchPublicHtml(fetchFn, urlString) {
  const url = new URL(urlString);
  const robots = await checkRobots(fetchFn, url);
  if (!robots.allowed) {
    return {
      ok: false, error: 'ROBOTS_DISALLOWED', charged: false, url: urlString, robots,
      message: 'robots.txt disallows ATLAS-Extract for this path (' + (robots.matched_rule || robots.status) + '). The page was not fetched and nothing was charged.',
    };
  }
  const page = await fetchPage(fetchFn, urlString);
  if (!page.ok) {
    return {
      ok: false, error: page.error, charged: false, url: urlString,
      final_url: page.final_url, status: page.status ?? null,
      redirect_chain: page.chain, robots,
      message: (page.detail || 'The page could not be fetched.') + ' Nothing was charged.',
    };
  }
  return { ...page, url: urlString, robots };
}

const LOGIN_WALL_RE = /(sign in to continue|log in to continue|please log in|please sign in|subscribe to continue|subscribe to read|create an account to continue|you must be logged in)/i;

export async function extractMarkdown(fetchFn, input, { now = Date.now() } = {}) {
  const url = new URL(input.url);
  const robots = await checkRobots(fetchFn, url);
  if (!robots.allowed) {
    return {
      ok: false, error: 'ROBOTS_DISALLOWED', charged: false,
      url: input.url, robots,
      message: 'robots.txt disallows ATLAS-Extract for this path (' + (robots.matched_rule || robots.status) + '). The page was not fetched and nothing was charged.',
    };
  }
  const page = await fetchPage(fetchFn, input.url);
  if (!page.ok) {
    return {
      ok: false, error: page.error, charged: false,
      url: input.url, final_url: page.final_url, status: page.status ?? null,
      redirect_chain: page.chain, robots,
      message: (page.detail || 'The page could not be fetched.') + ' Nothing was charged.',
    };
  }
  const isText = page.content_type.startsWith('text/plain') || page.content_type.includes('markdown');
  const metadata = isText
    ? { title: null, description: null, author: null, published_at: null, language: null, canonical_url: null }
    : extractMetadata(page.html);
  let markdown = isText ? page.html.trim() : htmlToMarkdown(page.html, page.final_url);
  const wordCount = markdown ? markdown.split(/\s+/).filter(Boolean).length : 0;
  if (!markdown || wordCount < 10) {
    return {
      ok: false, error: 'EMPTY_EXTRACTION', charged: false,
      url: input.url, final_url: page.final_url, status: page.status, robots,
      message: 'No readable main content was found (the page may require JavaScript rendering, which ATLAS does not do). Nothing was charged.',
    };
  }
  if (!isText && wordCount < 120 && LOGIN_WALL_RE.test(markdown)) {
    return {
      ok: false, error: 'LOGIN_WALL', charged: false,
      url: input.url, final_url: page.final_url, status: page.status, robots,
      message: 'The page appears to be behind a login/subscription wall. ATLAS does not bypass paywalls. Nothing was charged.',
    };
  }
  const truncatedMarkdown = markdown.length > EXTRACT_LIMITS.max_markdown_chars;
  if (truncatedMarkdown) markdown = markdown.slice(0, EXTRACT_LIMITS.max_markdown_chars);
  const links = [...markdown.matchAll(/\]\((https?:[^)\s]+)\)/g)].map((m) => m[1]);
  return {
    ok: true,
    url: input.url,
    final_url: page.final_url,
    status: page.status,
    content_type: page.content_type,
    fetched_at: new Date(now).toISOString(),
    title: metadata.title,
    description: metadata.description,
    author: metadata.author,
    published_at: metadata.published_at,
    language: metadata.language,
    canonical_url: metadata.canonical_url,
    markdown,
    word_count: wordCount,
    link_count: links.length,
    links: [...new Set(links)].slice(0, 100),
    source_bytes_read: page.bytes,
    truncated: page.truncated || truncatedMarkdown,
    redirect_chain: page.chain,
    robots,
    note: 'Main content extracted from the public HTML without JavaScript rendering; navigation, scripts, and forms removed. Links resolved absolute. robots.txt honoured for ATLAS-Extract; no login/paywall bypass. Inputs and content are not stored.',
  };
}

export function truncateExtractResult(result) {
  if (!result.ok) return result;
  const preview = result.markdown.slice(0, EXTRACT_LIMITS.preview_markdown_chars);
  return {
    ok: true,
    url: result.url,
    final_url: result.final_url,
    fetched_at: result.fetched_at,
    title: result.title,
    description: result.description,
    author: result.author,
    published_at: result.published_at,
    language: result.language,
    markdown_preview: preview,
    markdown_chars_total: result.markdown.length,
    word_count: result.word_count,
    link_count: result.link_count,
    robots_status: result.robots?.status ?? null,
    note: 'Free preview: first ' + EXTRACT_LIMITS.preview_markdown_chars + ' characters of Markdown plus metadata. The paid extract_markdown operation (0.0015 USDC/page) returns the full Markdown (up to ' + EXTRACT_LIMITS.max_markdown_chars + ' chars) and the extracted link list. Failed, blocked, robots-disallowed, or empty reads are never charged.',
  };
}
