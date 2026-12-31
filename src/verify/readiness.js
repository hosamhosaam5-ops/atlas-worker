// ATLAS Agent-Readiness / GEO Audit (cycle 122 product #7, founder
// batch order 2026-12-31): audit how discoverable and usable one
// PUBLIC site is for AI agents and AI crawlers, from public signals
// only: llms.txt, robots.txt AI-crawler rules, sitemap, structured
// data (JSON-LD/schema types), OpenAPI discovery, MCP discovery,
// x402 discovery, A2A agent card, meta/Open Graph, canonical, HTTPS.
//
// Honesty contract:
// - Every check carries evidence (URL fetched, HTTP status, and what
//   was actually observed). A check that could not be read (timeout,
//   5xx, blocked) is "unknown" and excluded from the score
//   denominator, never counted as absent and never invented.
// - The score measures published discovery signals only. It is not a
//   ranking, citation, traffic, or revenue prediction or promise.
// - Fixes are prioritized by points available and include paste-ready
//   snippets with clearly marked placeholders to replace.
// - Fetching reuses the extract safety contract: SSRF guard on the
//   input and every redirect hop (public http/https, ports 80/443, no
//   credentials, private/loopback/link-local/metadata blocked), size
//   and time caps, redirect cap, no login/paywall bypass, no
//   JavaScript rendering. robots.txt is read first; if it disallows
//   this auditor for the homepage, the homepage is not fetched and
//   homepage-dependent checks report unknown, while the agent-facing
//   discovery files (llms.txt, sitemap, well-known) are still read.
// - The audit runs BEFORE settlement in the paid handler: a site that
//   cannot be read at all returns ok:false and is never charged.
// - Inputs and page content are not stored.

import { assertPublicHttpUrl, normalizeDomain, isReservedDomain } from './engine.js';
import { robotsAllows, extractMetadata } from './extract.js';

export const AGENT_READINESS_LIMITS = Object.freeze({
  max_url_length: 2048,
  max_bytes: 512_000,
  timeout_ms: 5_000,
  max_redirects: 3,
  preview_fixes: 3,
});

const USER_AGENT = 'ATLAS-AgentReadiness/1.0 (+https://atlas-worker.hosamhosaam5.workers.dev/offer)';
const ROBOTS_AGENT = 'atlas-agentreadiness';

// AI crawlers / fetchers whose robots.txt treatment decides whether
// AI search and assistants can read the site at all.
export const AI_CRAWLERS = Object.freeze([
  'GPTBot', 'OAI-SearchBot', 'ChatGPT-User', 'ClaudeBot',
  'PerplexityBot', 'Google-Extended', 'CCBot', 'Applebot-Extended',
  'Meta-ExternalAgent', 'Amazonbot',
]);

export const READINESS_CHECKS = Object.freeze([
  { id: 'https', label: 'HTTPS', max_points: 8 },
  { id: 'llms_txt', label: 'llms.txt', max_points: 12 },
  { id: 'ai_crawlers', label: 'AI crawlers allowed in robots.txt', max_points: 12 },
  { id: 'sitemap', label: 'Sitemap', max_points: 8 },
  { id: 'structured_data', label: 'Structured data (JSON-LD/schema)', max_points: 12 },
  { id: 'meta_og', label: 'Meta description / Open Graph', max_points: 8 },
  { id: 'canonical', label: 'Canonical URL', max_points: 5 },
  { id: 'openapi', label: 'OpenAPI discovery', max_points: 10 },
  { id: 'mcp_discovery', label: 'MCP discovery', max_points: 10 },
  { id: 'x402_discovery', label: 'x402 discovery', max_points: 8 },
  { id: 'agent_card', label: 'A2A agent card', max_points: 7 },
]);

// example.com/.org/.net/.edu are reserved for documentation but are
// real public sites people legitimately test an audit against, so
// they are auditable here (unlike .example/.test suffixes, which have
// no public site).
const AUDITABLE_RESERVED = new Set(['example.com', 'example.org', 'example.net', 'example.edu']);
function isUnauditableDomain(domain) {
  return isReservedDomain(domain) && !AUDITABLE_RESERVED.has(domain);
}

export function validateAgentReadinessInput(body) {
  const fail = (error, detail = {}) => ({ ok: false, error, ...detail });
  if (!body || typeof body !== 'object' || Array.isArray(body)) return fail('INVALID_JSON_BODY');
  const extra = Object.keys(body).filter((k) => !['url', 'domain'].includes(k));
  if (extra.length) return fail('UNKNOWN_FIELDS', { fields: extra, message: 'Send {url:"https://acme.com"} or {domain:"acme.com"}. Not charged.' });
  const hasUrl = typeof body.url === 'string' && body.url.trim() !== '';
  const hasDomain = typeof body.domain === 'string' && body.domain.trim() !== '';
  if (hasUrl === hasDomain) {
    return fail('URL_OR_DOMAIN_REQUIRED', { message: 'Send exactly one of {url:"https://acme.com"} or {domain:"acme.com"}. Not charged.' });
  }
  if (hasDomain) {
    const domain = normalizeDomain(body.domain);
    if (!domain) return fail('INVALID_DOMAIN_SYNTAX', { message: 'Not charged: domain is not a syntactically valid public domain name.' });
    if (isUnauditableDomain(domain)) return fail('RESERVED_DOMAIN', { message: 'Not charged: reserved/local domains have no public site to audit.' });
    return { ok: true, input: { url: 'https://' + domain + '/', domain } };
  }
  const raw = body.url.trim();
  if (raw.length > AGENT_READINESS_LIMITS.max_url_length) return fail('URL_TOO_LONG', { message: 'URL exceeds 2048 characters. Not charged.' });
  let url;
  try {
    url = assertPublicHttpUrl(raw);
  } catch (e) {
    return fail(String(e?.message || 'INVALID_URL'), {
      message: 'Only public http/https URLs on ports 80/443, without credentials, are accepted. Private, loopback, link-local, and metadata hosts are blocked. Not charged.',
    });
  }
  url.hash = '';
  if (isUnauditableDomain(url.hostname.replace(/^www\./, ''))) {
    return fail('RESERVED_DOMAIN', { message: 'Not charged: reserved/local domains have no public site to audit.' });
  }
  return { ok: true, input: { url: url.toString(), domain: url.hostname.replace(/^www\./, '') } };
}

// ---- fetching ---------------------------------------------------------------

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
  return { text: new TextDecoder().decode(bytes), truncated, bytes: size };
}

// One public GET with the shared SSRF/redirect/size/time contract.
// Never throws: failures come back as { ok:false, error, status }.
export async function fetchDiscoveryFile(fetchFn, urlString) {
  let current;
  try {
    current = assertPublicHttpUrl(urlString).toString();
  } catch {
    return { ok: false, error: 'BLOCKED_URL', status: null, url: urlString, final_url: urlString, chain: [] };
  }
  const chain = [];
  for (let hop = 0; hop <= AGENT_READINESS_LIMITS.max_redirects; hop++) {
    let res;
    try {
      res = await fetchFn(current, {
        method: 'GET', redirect: 'manual',
        headers: { accept: 'text/html,application/json,text/plain,application/xml,text/xml,*/*;q=0.5', 'user-agent': USER_AGENT },
        signal: AbortSignal.timeout(AGENT_READINESS_LIMITS.timeout_ms),
      });
    } catch (e) {
      return { ok: false, error: 'FETCH_FAILED', detail: String(e?.name || 'FETCH_FAILED'), status: null, url: urlString, final_url: current, chain };
    }
    chain.push({ url: current, status: res.status });
    if ([301, 302, 303, 307, 308].includes(res.status)) {
      const location = res.headers.get('location');
      if (!location || hop === AGENT_READINESS_LIMITS.max_redirects) {
        return { ok: false, error: 'TOO_MANY_REDIRECTS', status: res.status, url: urlString, final_url: current, chain };
      }
      try { current = assertPublicHttpUrl(new URL(location, current).toString()).toString(); }
      catch { return { ok: false, error: 'REDIRECT_BLOCKED', status: res.status, url: urlString, final_url: current, chain }; }
      continue;
    }
    const contentType = String(res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    let body = { text: '', truncated: false, bytes: 0 };
    try { body = await readBodyCapped(res, AGENT_READINESS_LIMITS.max_bytes); } catch { /* status still counts */ }
    return {
      ok: res.ok, status: res.status, url: urlString, final_url: current,
      content_type: contentType, text: body.text, truncated: body.truncated,
      bytes: body.bytes, chain,
      error: res.ok ? null : 'HTTP_' + res.status,
    };
  }
  return { ok: false, error: 'TOO_MANY_REDIRECTS', status: null, url: urlString, final_url: current, chain };
}

function parseJson(text) {
  try { return JSON.parse(String(text || '').trim()); } catch { return null; }
}

function looksLikeHtml(text) {
  return /<!doctype html|<html[\s>]/i.test(String(text || '').slice(0, 2000));
}

// A discovery file counts as present only on HTTP 200 with content
// that is not an HTML fallback page (SPA catch-alls answer 200 HTML
// for every path; that is absence, not presence).
function presentFile(res) {
  return res && res.ok && res.text && res.text.trim().length > 0 && !looksLikeHtml(res.text);
}

function unknownOrAbsent(res) {
  if (!res) return 'unknown';
  if (res.status === 404 || res.status === 410) return 'absent';
  if (res.ok && looksLikeHtml(res.text)) return 'absent';
  if (res.ok) return 'absent';
  return 'unknown';
}

// ---- individual checks ------------------------------------------------------
// Each returns { id, label, max_points, points, status, evidence, fix? }
// status: pass | partial | fail | unknown (unknown => points null,
// excluded from the score denominator).

function check(id, points, status, evidence) {
  const meta = READINESS_CHECKS.find((c) => c.id === id);
  return {
    id, label: meta.label, max_points: meta.max_points,
    points: status === 'unknown' ? null : Math.round(points * 10) / 10,
    status, evidence,
  };
}

export function evaluateLlmsTxt(res) {
  if (!presentFile(res)) {
    const kind = unknownOrAbsent(res);
    if (kind === 'unknown') {
      return check('llms_txt', 0, 'unknown', { url: res?.url, http_status: res?.status ?? null, note: 'llms.txt could not be read (timeout/5xx/blocked); not counted as absent.' });
    }
    return check('llms_txt', 0, 'fail', { url: res.url, http_status: res.status, note: res.ok ? 'Answered 200 with an HTML page, not an llms.txt file (SPA fallback).' : 'No /llms.txt (HTTP ' + res.status + ').' });
  }
  const text = res.text;
  const hasTitle = /^#\s+\S/m.test(text);
  const linkCount = (text.match(/\[[^\]]+\]\([^)]+\)/g) || []).length;
  const sectionCount = (text.match(/^##\s+\S/gm) || []).length;
  const evidence = {
    url: res.final_url, http_status: res.status, bytes: res.bytes,
    has_h1_title: hasTitle, markdown_links: linkCount, sections: sectionCount,
    first_line: text.trim().split(/\r?\n/)[0].slice(0, 120),
  };
  if (hasTitle && linkCount >= 3) return check('llms_txt', 12, 'pass', evidence);
  if (hasTitle || linkCount >= 1) {
    return check('llms_txt', 7, 'partial', { ...evidence, note: 'llms.txt exists but is thin: a valid file starts with an H1 title, a summary blockquote, and sections of Markdown links.' });
  }
  return check('llms_txt', 3, 'partial', { ...evidence, note: 'A file answers at /llms.txt but has no H1 title and no Markdown links, so agents cannot use it as an index.' });
}

export function evaluateAiCrawlers(robotsRes) {
  if (!robotsRes || (!robotsRes.ok && robotsRes.status !== 404 && robotsRes.status !== 410)) {
    return check('ai_crawlers', 0, 'unknown', {
      url: robotsRes?.url, http_status: robotsRes?.status ?? null,
      note: 'robots.txt could not be read; AI-crawler treatment is unknown, not assumed.',
    });
  }
  if (!robotsRes.ok) {
    return check('ai_crawlers', 12, 'pass', {
      url: robotsRes.url, http_status: robotsRes.status, robots_file: false,
      note: 'No robots.txt: no AI crawler is blocked by robots rules.',
      crawlers: AI_CRAWLERS.map((name) => ({ name, status: 'allowed', matched_rule: null })),
    });
  }
  const crawlers = AI_CRAWLERS.map((name) => {
    const verdict = robotsAllows(robotsRes.text, name.toLowerCase(), '/');
    return { name, status: verdict.allowed ? 'allowed' : 'blocked', matched_rule: verdict.matched_rule };
  });
  const blocked = crawlers.filter((c) => c.status === 'blocked');
  const points = 12 * (crawlers.length - blocked.length) / crawlers.length;
  const evidence = {
    url: robotsRes.final_url, http_status: robotsRes.status, robots_file: true,
    allowed: crawlers.length - blocked.length, blocked: blocked.map((c) => c.name),
    crawlers,
    note: blocked.length
      ? 'Blocked AI crawlers cannot read the site for AI search/answers. Blocking can be a deliberate policy choice; the score only records the discovery effect.'
      : 'All checked AI crawlers may read the homepage under robots.txt.',
  };
  return check('ai_crawlers', points, blocked.length === 0 ? 'pass' : blocked.length === crawlers.length ? 'fail' : 'partial', evidence);
}

export function evaluateSitemap(robotsText, sitemapRes, declaredUrls) {
  const declared = declaredUrls || [];
  if (presentFile(sitemapRes) && /<(urlset|sitemapindex)[\s>]/i.test(sitemapRes.text)) {
    const urlCount = (sitemapRes.text.match(/<loc>/gi) || []).length;
    const evidence = {
      url: sitemapRes.final_url, http_status: sitemapRes.status,
      kind: /<sitemapindex[\s>]/i.test(sitemapRes.text) ? 'sitemap_index' : 'urlset',
      loc_entries: urlCount, declared_in_robots: declared,
    };
    if (declared.length) return check('sitemap', 8, 'pass', evidence);
    return check('sitemap', 6, 'partial', { ...evidence, note: 'Sitemap exists but robots.txt does not declare it with a Sitemap: line, so crawlers must guess the path.' });
  }
  if (declared.length) {
    return check('sitemap', 4, 'partial', {
      declared_in_robots: declared, checked_url: sitemapRes?.url, http_status: sitemapRes?.status ?? null,
      note: 'robots.txt declares a sitemap but the checked sitemap URL did not return a valid urlset/sitemapindex.',
    });
  }
  if (unknownOrAbsent(sitemapRes) === 'unknown') {
    return check('sitemap', 0, 'unknown', { url: sitemapRes?.url, http_status: sitemapRes?.status ?? null, note: 'Sitemap could not be read and none is declared in robots.txt.' });
  }
  return check('sitemap', 0, 'fail', { url: sitemapRes.url, http_status: sitemapRes.status, note: 'No sitemap at /sitemap.xml and none declared in robots.txt.' });
}

export function schemaTypesFromHtml(html) {
  const types = [];
  let blocks = 0;
  let invalid = 0;
  const re = /<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    blocks++;
    const parsed = parseJson(m[1]);
    if (!parsed) { invalid++; continue; }
    const walk = (node) => {
      if (!node || typeof node !== 'object') return;
      if (Array.isArray(node)) { node.forEach(walk); return; }
      const t = node['@type'];
      if (typeof t === 'string') types.push(t);
      else if (Array.isArray(t)) t.filter((x) => typeof x === 'string').forEach((x) => types.push(x));
      if (Array.isArray(node['@graph'])) node['@graph'].forEach(walk);
    };
    walk(parsed);
  }
  return {
    json_ld_blocks: blocks,
    invalid_json_ld_blocks: invalid,
    schema_types: [...new Set(types)].slice(0, 30),
    microdata: /\bitemscope\b/i.test(html),
    rdfa: /\btypeof\s*=/i.test(html),
  };
}

function homepageUnknown(id, reason) {
  return check(id, 0, 'unknown', { note: reason });
}

export function evaluateStructuredData(html) {
  const found = schemaTypesFromHtml(html);
  if (found.schema_types.length >= 2) return check('structured_data', 12, 'pass', found);
  if (found.schema_types.length === 1) {
    return check('structured_data', 8, 'partial', { ...found, note: 'One schema type present; adding WebSite/Organization plus page-type schema (Product, FAQPage, Article, Service) helps agents classify the site.' });
  }
  if (found.json_ld_blocks > 0 && found.invalid_json_ld_blocks === found.json_ld_blocks) {
    return check('structured_data', 2, 'partial', { ...found, note: 'JSON-LD is present but does not parse, so agents cannot use it.' });
  }
  if (found.microdata || found.rdfa) {
    return check('structured_data', 5, 'partial', { ...found, note: 'Microdata/RDFa present but no JSON-LD; JSON-LD is the format AI crawlers parse most reliably.' });
  }
  return check('structured_data', 0, 'fail', { ...found, note: 'No JSON-LD, microdata, or RDFa on the homepage.' });
}

export function evaluateMetaOg(html) {
  const meta = extractMetadata(html);
  const has = (re) => re.test(html);
  const fields = {
    title: !!meta.title,
    meta_description: !!meta.description,
    og_title: has(/property\s*=\s*["']og:title["']/i),
    og_description: has(/property\s*=\s*["']og:description["']/i),
    og_type: has(/property\s*=\s*["']og:type["']/i),
    og_image: has(/property\s*=\s*["']og:image["']/i),
    twitter_card: has(/name\s*=\s*["']twitter:card["']/i),
  };
  const present = Object.values(fields).filter(Boolean).length;
  const evidence = { fields, title: meta.title ? meta.title.slice(0, 120) : null, description: meta.description ? meta.description.slice(0, 200) : null };
  if (fields.title && fields.meta_description && fields.og_title && fields.og_description && fields.og_type) {
    return check('meta_og', 8, 'pass', evidence);
  }
  if (present === 0) return check('meta_og', 0, 'fail', { ...evidence, note: 'No title/meta description/Open Graph tags found.' });
  return check('meta_og', Math.max(1, Math.round(8 * present / 7)), 'partial', { ...evidence, note: 'Some meta/Open Graph fields are missing; agents and link unfurlers fall back to guessing.' });
}

export function evaluateCanonical(html, finalUrl) {
  const meta = extractMetadata(html);
  if (!meta.canonical_url) {
    return check('canonical', 0, 'fail', { note: 'No <link rel="canonical"> on the homepage; duplicate URL variants can split agent indexing.' });
  }
  let resolved = null;
  try { resolved = new URL(meta.canonical_url, finalUrl).toString(); } catch { /* keep null */ }
  if (!resolved) return check('canonical', 2, 'partial', { canonical_url: meta.canonical_url, note: 'Canonical link present but not a resolvable URL.' });
  const sameHost = (() => {
    try { return new URL(resolved).hostname === new URL(finalUrl).hostname; } catch { return false; }
  })();
  if (!sameHost) return check('canonical', 3, 'partial', { canonical_url: resolved, note: 'Canonical points to a different host than the page served; verify this is intentional.' });
  return check('canonical', 5, 'pass', { canonical_url: resolved });
}

function firstPresent(results) {
  return results.find((r) => presentFile(r)) || null;
}

function discoveryUnknownOrFail(id, results, absentNote) {
  const kinds = results.map(unknownOrAbsent);
  if (kinds.every((k) => k === 'unknown')) {
    return check(id, 0, 'unknown', {
      checked: results.map((r) => ({ url: r.url, http_status: r.status })),
      note: 'Discovery endpoints could not be read (timeout/5xx/blocked); presence is unknown, not assumed absent.',
    });
  }
  return check(id, 0, 'fail', {
    checked: results.map((r) => ({ url: r.url, http_status: r.status })),
    note: absentNote,
  });
}

export function evaluateOpenApi(results) {
  let partial = null;
  for (const res of results) {
    if (!presentFile(res)) continue;
    const doc = parseJson(res.text);
    if (doc && (doc.openapi || doc.swagger) && doc.paths && typeof doc.paths === 'object') {
      const pathCount = Object.keys(doc.paths).length;
      const evidence = {
        url: res.final_url, http_status: res.status,
        spec_version: String(doc.openapi || doc.swagger),
        title: doc.info?.title ? String(doc.info.title).slice(0, 120) : null,
        paths: pathCount,
      };
      if (pathCount > 0) return check('openapi', 10, 'pass', evidence);
      partial = partial || check('openapi', 5, 'partial', { ...evidence, note: 'OpenAPI document found but declares no paths.' });
    }
    if (/^\s*(openapi|swagger)\s*:/m.test(res.text) && /^\s*paths\s*:/m.test(res.text)) {
      partial = partial || check('openapi', 8, 'partial', {
        url: res.final_url, http_status: res.status, format: 'yaml',
        note: 'YAML OpenAPI document found at a discovery path (not parsed further).',
      });
    }
  }
  if (partial) return partial;
  return discoveryUnknownOrFail('openapi', results,
    'No OpenAPI document at /openapi.json, /.well-known/openapi.json, or /openapi.yaml; agents cannot discover an API contract.');
}

export function evaluateMcpDiscovery(results) {
  let partial = null;
  for (const res of results) {
    if (!presentFile(res)) continue;
    const doc = parseJson(res.text);
    if (!doc || typeof doc !== 'object') continue;
    const servers = Array.isArray(doc.servers) ? doc.servers : null;
    const endpoint = doc.endpoint || doc.url || doc.mcp_endpoint
      || (servers && servers[0] && (servers[0].url || servers[0].endpoint)) || null;
    const tools = Array.isArray(doc.tools) ? doc.tools.length : null;
    if (endpoint || servers || tools !== null || doc.name || doc.serverInfo) {
      const evidence = {
        url: res.final_url, http_status: res.status,
        endpoint: endpoint ? String(endpoint).slice(0, 200) : null,
        servers: servers ? servers.length : null,
        tools_declared: tools,
        name: doc.name ? String(doc.name).slice(0, 120) : null,
      };
      if (endpoint) return check('mcp_discovery', 10, 'pass', evidence);
      partial = partial || check('mcp_discovery', 6, 'partial', { ...evidence, note: 'MCP discovery document found but it declares no reachable endpoint URL.' });
    }
  }
  if (partial) return partial;
  return discoveryUnknownOrFail('mcp_discovery', results,
    'No MCP discovery document at /.well-known/mcp, /.well-known/mcp.json, /.well-known/mcp/server-card.json, or /mcp.json.');
}

export function evaluateX402Discovery(results) {
  let partial = null;
  for (const res of results) {
    if (!presentFile(res)) continue;
    const doc = parseJson(res.text);
    if (!doc || typeof doc !== 'object') continue;
    const resources = Array.isArray(doc.resources) ? doc.resources : null;
    if (resources && resources.length) {
      const withAccepts = resources.filter((r) => r && Array.isArray(r.accepts) && r.accepts.length).length;
      const evidence = {
        url: res.final_url, http_status: res.status,
        x402_version: doc.x402Version ?? null,
        resources: resources.length, resources_with_accepts: withAccepts,
      };
      if (withAccepts > 0) return check('x402_discovery', 8, 'pass', evidence);
      partial = partial || check('x402_discovery', 5, 'partial', { ...evidence, note: 'x402 manifest lists resources but none carries accepts[] payment terms.' });
    }
    if (doc.x402Version !== undefined || doc.accepts) {
      partial = partial || check('x402_discovery', 4, 'partial', {
        url: res.final_url, http_status: res.status, x402_version: doc.x402Version ?? null,
        note: 'An x402 document answers but lists no resources.',
      });
    }
  }
  if (partial) return partial;
  return discoveryUnknownOrFail('x402_discovery', results,
    'No x402 manifest at /.well-known/x402 or /.well-known/x402.json; paying agents cannot discover priced endpoints.');
}

export function evaluateAgentCard(results) {
  let partial = null;
  for (const res of results) {
    if (!presentFile(res)) continue;
    const doc = parseJson(res.text);
    if (!doc || typeof doc !== 'object' || !doc.name) continue;
    const skills = Array.isArray(doc.skills) ? doc.skills.length : 0;
    const evidence = {
      url: res.final_url, http_status: res.status,
      name: String(doc.name).slice(0, 120),
      url_declared: doc.url ? String(doc.url).slice(0, 200) : null,
      skills,
      protocol_version: doc.protocolVersion ? String(doc.protocolVersion) : null,
    };
    if (doc.url && skills > 0) return check('agent_card', 7, 'pass', evidence);
    partial = partial || check('agent_card', 4, 'partial', { ...evidence, note: 'Agent card found but missing ' + (!doc.url ? 'a url' : 'skills') + '; A2A clients need both.' });
  }
  if (partial) return partial;
  return discoveryUnknownOrFail('agent_card', results,
    'No A2A agent card at /.well-known/agent-card.json (or legacy /.well-known/agent.json).');
}

export function evaluateHttps(inputUrl, homepageRes) {
  const finalUrl = homepageRes?.final_url || inputUrl;
  let protocol = null;
  try { protocol = new URL(finalUrl).protocol; } catch { /* keep null */ }
  const chain = homepageRes?.chain || [];
  if (protocol === 'https:') {
    const upgraded = chain.length > 1 && String(chain[0].url).startsWith('http:');
    return check('https', 8, 'pass', { final_url: finalUrl, http_redirects_to_https: upgraded || null, redirect_chain: chain });
  }
  if (protocol === 'http:') {
    return check('https', 0, 'fail', { final_url: finalUrl, redirect_chain: chain, note: 'Site serves over plain HTTP; many agent fetchers refuse or downgrade non-HTTPS sources.' });
  }
  return check('https', 0, 'unknown', { final_url: finalUrl, note: 'Final protocol could not be determined.' });
}

// ---- fixes ------------------------------------------------------------------

export function buildFixes(checks, domain) {
  const origin = 'https://' + domain;
  const snippets = {
    https: 'Serve the site over HTTPS and 301-redirect http://' + domain + '/* to ' + origin + '/* (free certificates: Let\'s Encrypt / your host\'s automatic TLS).',
    llms_txt: '# ' + domain + '\n\n> One-sentence summary of what ' + domain + ' offers and who it is for.\n\n## Docs\n- [Overview](' + origin + '/): what the product/site does\n- [API](' + origin + '/openapi.json): machine-readable API contract\n\n## Optional\n- [Pricing](' + origin + '/pricing): plans and limits',
    ai_crawlers: '# Add to robots.txt (remove any Disallow: / for these agents):\nUser-agent: GPTBot\nAllow: /\n\nUser-agent: OAI-SearchBot\nAllow: /\n\nUser-agent: ClaudeBot\nAllow: /\n\nUser-agent: PerplexityBot\nAllow: /\n\nUser-agent: Google-Extended\nAllow: /',
    sitemap: '# Add to robots.txt, and publish the sitemap itself:\nSitemap: ' + origin + '/sitemap.xml',
    structured_data: '<script type="application/ld+json">\n{"@context":"https://schema.org","@graph":[\n{"@type":"Organization","name":"YOUR NAME","url":"' + origin + '"},\n{"@type":"WebSite","name":"YOUR NAME","url":"' + origin + '"}\n]}\n</script>',
    meta_og: '<title>YOUR TITLE</title>\n<meta name="description" content="One clear sentence describing the page.">\n<meta property="og:title" content="YOUR TITLE">\n<meta property="og:description" content="One clear sentence describing the page.">\n<meta property="og:type" content="website">\n<meta property="og:url" content="' + origin + '/">\n<meta property="og:image" content="' + origin + '/og.png">',
    canonical: '<link rel="canonical" href="' + origin + '/">',
    openapi: 'Publish your OpenAPI 3.x document at ' + origin + '/openapi.json (or link it from llms.txt). Minimal shape:\n{"openapi":"3.1.0","info":{"title":"YOUR API","version":"1.0.0"},"paths":{"/your/endpoint":{"post":{"summary":"What it does","responses":{"200":{"description":"OK"}}}}}}',
    mcp_discovery: 'Publish ' + origin + '/.well-known/mcp.json:\n{"name":"YOUR SERVER","endpoint":"' + origin + '/mcp","transport":"streamable-http","tools":[]}',
    x402_discovery: 'Publish ' + origin + '/.well-known/x402.json:\n{"x402Version":2,"resources":[{"url":"' + origin + '/your/paid/endpoint","description":"What it returns","accepts":[{"scheme":"exact","network":"eip155:8453","amount":"3000","asset":"USDC_CONTRACT","payTo":"YOUR_WALLET"}]}]}',
    agent_card: 'Publish ' + origin + '/.well-known/agent-card.json:\n{"name":"YOUR AGENT","description":"What it does","url":"' + origin + '/a2a","version":"1.0.0","capabilities":{},"skills":[{"id":"main","name":"Main skill","description":"What callers can ask for","tags":[]}]}',
  };
  const titles = {
    https: 'Serve HTTPS with an HTTP redirect',
    llms_txt: 'Publish /llms.txt (H1 title, summary, linked sections)',
    ai_crawlers: 'Allow AI crawlers in robots.txt (or document the block as policy)',
    sitemap: 'Publish a sitemap and declare it in robots.txt',
    structured_data: 'Add JSON-LD structured data (Organization + WebSite minimum)',
    meta_og: 'Complete title, meta description, and Open Graph tags',
    canonical: 'Add a canonical link to the homepage',
    openapi: 'Publish an OpenAPI document at a discovery path',
    mcp_discovery: 'Publish MCP discovery (/.well-known/mcp.json)',
    x402_discovery: 'Publish an x402 manifest (/.well-known/x402.json)',
    agent_card: 'Publish an A2A agent card (/.well-known/agent-card.json)',
  };
  return checks
    .filter((c) => c.status === 'fail' || c.status === 'partial')
    .map((c) => ({
      check: c.id,
      title: titles[c.id],
      points_available: Math.round((c.max_points - c.points) * 10) / 10,
      status: c.status,
      action: snippets[c.id],
    }))
    .sort((a, b) => b.points_available - a.points_available)
    .map((fix, i) => ({ priority: i + 1, ...fix }));
}

// ---- main entry ---------------------------------------------------------------

export async function agentReadiness(fetchFn, input, { now = Date.now() } = {}) {
  const start = new URL(input.url);
  const origin = start.origin;
  const robotsRes = await fetchDiscoveryFile(fetchFn, origin + '/robots.txt');
  const robotsText = robotsRes.ok ? robotsRes.text : '';
  const declaredSitemaps = [...robotsText.matchAll(/^\s*sitemap\s*:\s*(\S+)/gim)]
    .map((m) => m[1]).slice(0, 5);

  // Honour robots for our own homepage fetch.
  let homepageRes = null;
  let homepageNote = null;
  const ourVerdict = robotsRes.ok
    ? robotsAllows(robotsText, ROBOTS_AGENT, start.pathname + start.search)
    : { allowed: true, matched_rule: null };
  if (!ourVerdict.allowed) {
    homepageNote = 'robots.txt disallows ATLAS-AgentReadiness for this path (' + (ourVerdict.matched_rule || 'disallowed')
      + '); the homepage was not fetched and homepage-dependent checks are unknown.';
  } else {
    homepageRes = await fetchDiscoveryFile(fetchFn, input.url);
    if (!homepageRes.ok) {
      homepageNote = 'Homepage could not be read ('
        + (homepageRes.status ? 'HTTP ' + homepageRes.status : homepageRes.error)
        + '); homepage-dependent checks are unknown.';
    }
  }
  const homepageHtml = homepageRes?.ok && looksLikeHtml(homepageRes.text) ? homepageRes.text : null;
  if (homepageRes?.ok && !homepageHtml) {
    homepageNote = 'Homepage answered 200 but not with HTML; homepage-dependent checks are unknown.';
  }

  const sitemapUrl = declaredSitemaps[0] || origin + '/sitemap.xml';
  const [llmsRes, sitemapRes, openapiResults, mcpResults, x402Results, cardResults] = await Promise.all([
    fetchDiscoveryFile(fetchFn, origin + '/llms.txt'),
    fetchDiscoveryFile(fetchFn, sitemapUrl),
    Promise.all(['/openapi.json', '/.well-known/openapi.json', '/openapi.yaml']
      .map((p) => fetchDiscoveryFile(fetchFn, origin + p))),
    Promise.all(['/.well-known/mcp', '/.well-known/mcp.json', '/.well-known/mcp/server-card.json', '/mcp.json']
      .map((p) => fetchDiscoveryFile(fetchFn, origin + p))),
    Promise.all(['/.well-known/x402', '/.well-known/x402.json']
      .map((p) => fetchDiscoveryFile(fetchFn, origin + p))),
    Promise.all(['/.well-known/agent-card.json', '/.well-known/agent.json']
      .map((p) => fetchDiscoveryFile(fetchFn, origin + p))),
  ]);

  // Nothing readable at all: honest failure, never charged.
  const anyDiscovery = [llmsRes, sitemapRes, ...openapiResults, ...mcpResults, ...x402Results, ...cardResults]
    .some((r) => r.status !== null);
  if (!homepageRes?.ok && !robotsRes.ok && robotsRes.status === null && !anyDiscovery) {
    return {
      ok: false, error: 'SITE_UNREACHABLE', charged: false,
      url: input.url, domain: input.domain,
      message: 'The site could not be reached at all (homepage, robots.txt, and discovery files all failed). Nothing was charged.',
    };
  }

  const checks = [
    evaluateHttps(input.url, homepageRes),
    evaluateLlmsTxt(llmsRes),
    evaluateAiCrawlers(robotsRes),
    evaluateSitemap(robotsText, sitemapRes, declaredSitemaps),
    homepageHtml ? evaluateStructuredData(homepageHtml) : homepageUnknown('structured_data', homepageNote),
    homepageHtml ? evaluateMetaOg(homepageHtml) : homepageUnknown('meta_og', homepageNote),
    homepageHtml ? evaluateCanonical(homepageHtml, homepageRes.final_url) : homepageUnknown('canonical', homepageNote),
    evaluateOpenApi(openapiResults),
    evaluateMcpDiscovery(mcpResults),
    evaluateX402Discovery(x402Results),
    evaluateAgentCard(cardResults),
  ];

  const scored = checks.filter((c) => c.status !== 'unknown');
  const earned = scored.reduce((s, c) => s + c.points, 0);
  const possible = scored.reduce((s, c) => s + c.max_points, 0);
  const score = possible > 0 ? Math.round(100 * earned / possible) : 0;
  const grade = score >= 85 ? 'strong' : score >= 65 ? 'good' : score >= 40 ? 'partial' : 'poor';
  const finalHost = (() => {
    try { return new URL(homepageRes?.final_url || input.url).hostname.replace(/^www\./, ''); }
    catch { return input.domain; }
  })();

  return {
    ok: true,
    url: input.url,
    final_url: homepageRes?.final_url || input.url,
    domain: finalHost,
    fetched_at: new Date(now).toISOString(),
    score,
    grade,
    score_breakdown: {
      points_earned: Math.round(earned * 10) / 10,
      points_possible: possible,
      checks_scored: scored.length,
      checks_unknown: checks.length - scored.length,
      checks_total: checks.length,
    },
    checks,
    fixes: buildFixes(checks, finalHost),
    homepage: {
      fetched: !!homepageHtml,
      http_status: homepageRes?.status ?? null,
      note: homepageNote,
      robots_for_auditor: robotsRes.ok
        ? (ourVerdict.allowed ? 'allowed' : 'disallowed')
        : (robotsRes.status === 404 ? 'no_robots_file' : 'robots_unreadable'),
    },
    note: 'Score measures published agent-discovery signals only (llms.txt, robots AI-crawler rules, sitemap, structured data, meta/Open Graph, canonical, HTTPS, OpenAPI/MCP/x402/A2A discovery). Unknown checks are excluded from the denominator. This is not a ranking, citation, traffic, or revenue prediction or promise. Public pages only, no JavaScript rendering, no login/paywall bypass. Inputs and page content are not stored.',
  };
}

export function truncateAgentReadinessResult(result) {
  if (!result.ok) return result;
  return {
    ok: true,
    url: result.url,
    final_url: result.final_url,
    domain: result.domain,
    fetched_at: result.fetched_at,
    score: result.score,
    grade: result.grade,
    score_breakdown: result.score_breakdown,
    checks: result.checks.map((c) => ({
      id: c.id, status: c.status, points: c.points, max_points: c.max_points,
    })),
    top_fixes: result.fixes.slice(0, AGENT_READINESS_LIMITS.preview_fixes)
      .map((f) => ({ priority: f.priority, check: f.check, title: f.title, points_available: f.points_available })),
    note: 'Free preview: score, grade, per-check status/points, and top ' + AGENT_READINESS_LIMITS.preview_fixes
      + ' fix titles. The paid agent_readiness operation (0.003 USDC/site) returns full evidence per check and prioritized paste-ready fix snippets. Unreadable sites are never charged.',
  };
}
