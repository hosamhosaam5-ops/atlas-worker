// Atlas pageextract — structured data extraction from a public page.
// Deterministic regex/string parsing of server-rendered HTML (no DOM, no JS
// rendering). Fetching goes through fetchPublicHtml (robots.txt respected,
// SSRF guard) from the sibling extract.js in production.
import { fetchPublicHtml } from './extract.js';

const LIMITS =
  'Deterministic extraction from server-rendered HTML and structured markup. ' +
  'No JavaScript rendering, no login/paywall bypass, robots.txt respected. ' +
  'Contacts are only those publicly published on the page.';

// ---------------------------------------------------------------- validation

function isPrivateIpv4(host) {
  const m = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  if ([a, b, Number(m[3]), Number(m[4])].some((n) => n > 255)) return true; // malformed literal
  return (
    a === 0 || a === 10 || a === 127 ||
    (a === 169 && b === 254) ||               // link-local / cloud metadata
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0) ||
    (a === 198 && (b === 18 || b === 19)) ||  // benchmarking
    (a === 100 && b >= 64 && b <= 127) ||     // CGNAT shared space
    a >= 224                                   // multicast / reserved / broadcast
  );
}

function isPrivateIpv6(host) {
  const h = host.toLowerCase().replace(/^\[|\]$/g, '');
  if (!h.includes(':')) return false;
  if (h === '::1' || h === '::') return true;
  if (/^fe[89ab]/.test(h)) return true;       // link-local fe80::/10
  if (/^f[cd]/.test(h)) return true;          // unique-local fc00::/7
  if (h.startsWith('ff')) return true;        // multicast
  const mapped = h.match(/::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return isPrivateIpv4(mapped[1]);
  return false;
}

export function validatePageExtractInput(body) {
  const fail = (message) => ({ ok: false, charged: false, error: 'invalid_input', message });
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return fail('Body must be an object like {"url":"https://example.com/page"}.');
  }
  if (typeof body.url !== 'string' || !body.url.trim()) {
    return fail('url is required and must be a string.');
  }
  const raw = body.url.trim();
  if (raw.length > 2048) return fail('url is too long (max 2048 characters).');
  let u;
  try {
    u = new URL(raw);
  } catch {
    return fail('url is not a valid URL.');
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') {
    return fail('Only public http/https URLs are supported.');
  }
  if (u.username || u.password) return fail('URLs with embedded credentials are not allowed.');
  const host = u.hostname.toLowerCase();
  if (
    !host || host === 'localhost' || host.endsWith('.localhost') ||
    host.endsWith('.local') || host.endsWith('.internal') ||
    isPrivateIpv4(host) || isPrivateIpv6(host)
  ) {
    return fail('Only public URLs are supported (no localhost or private/reserved IP literals).');
  }
  u.hash = '';
  return { ok: true, input: { url: u.toString() } };
}

// ------------------------------------------------------------------- helpers

const cap = (s, n) => (typeof s === 'string' && s.length > n ? s.slice(0, n) : s);

function decodeEntities(s) {
  if (typeof s !== 'string') return s;
  return s
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => safeCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => safeCodePoint(Number(d)))
    .replace(/&quot;/gi, '"').replace(/&apos;/gi, "'").replace(/&#39;/g, "'")
    .replace(/&lt;/gi, '<').replace(/&gt;/gi, '>')
    .replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&');
}
function safeCodePoint(n) {
  try { return Number.isFinite(n) ? String.fromCodePoint(n) : ''; } catch { return ''; }
}

const cleanText = (s, n = 500) =>
  s == null ? null : cap(decodeEntities(String(s)).replace(/\s+/g, ' ').trim(), n) || null;

function stripTags(html) {
  return decodeEntities(
    html
      .replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, ' ')
      .replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi, ' ')
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<[^>]+>/g, ' '),
  ).replace(/\s+/g, ' ').trim();
}

function parseAttrs(tag) {
  const attrs = {};
  const re = /([a-zA-Z_:][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;
  let m;
  while ((m = re.exec(tag))) attrs[m[1].toLowerCase()] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? '');
  return attrs;
}

function resolveUrl(href, base) {
  if (!href) return null;
  try { return new URL(href.trim(), base).toString(); } catch { return null; }
}

function toNumber(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v !== 'string') return null;
  const n = parseAmount(v.replace(/[^\d٠-٩۰-۹.,٬٫-]/g, ''));
  return n;
}

// Arabic-Indic (٠-٩), Eastern Arabic (۰-۹) digits + ٬ thousands / ٫ decimal.
function normalizeDigits(s) {
  return String(s)
    .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x06f0))
    .replace(/٬/g, ',').replace(/٫/g, '.');
}

function parseAmount(raw) {
  if (raw == null) return null;
  let s = normalizeDigits(String(raw)).trim();
  if (!/\d/.test(s)) return null;
  if (s.includes('.') && s.includes(',')) {
    // Last separator is the decimal one (1,299.00 vs 1.299,00).
    if (s.lastIndexOf(',') > s.lastIndexOf('.')) s = s.replace(/\./g, '').replace(',', '.');
    else s = s.replace(/,/g, '');
  } else if (s.includes(',')) {
    // 129,50 = decimal comma; 1,299 / 1,299,000 = thousands.
    s = /^\d+,\d{1,2}$/.test(s) ? s.replace(',', '.') : s.replace(/,/g, '');
  }
  const n = Number(s);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}

// ------------------------------------------------------------------ JSON-LD

const ORG_TYPES = new Set([
  'Organization', 'LocalBusiness', 'Store', 'Restaurant', 'CafeOrCoffeeShop',
  'Bakery', 'Pharmacy', 'Dentist', 'MedicalClinic', 'Hotel', 'Corporation',
  'NGO', 'EducationalOrganization', 'GovernmentOrganization', 'SportsOrganization',
]);

function typesOf(node) {
  const t = node?.['@type'];
  if (typeof t === 'string') return [t.split('/').pop()];
  if (Array.isArray(t)) return t.filter((x) => typeof x === 'string').map((x) => x.split('/').pop());
  return [];
}

function nameOf(v) {
  if (typeof v === 'string') return cleanText(v, 200);
  if (Array.isArray(v)) return nameOf(v[0]);
  if (v && typeof v === 'object') return cleanText(v.name, 200);
  return null;
}

function addressOf(addr) {
  if (!addr || typeof addr !== 'object') return null;
  const a = Array.isArray(addr) ? addr[0] : addr;
  if (!a || typeof a !== 'object') return cleanText(addr, 200);
  const locality = cleanText(a.addressLocality, 120);
  const country = typeof a.addressCountry === 'object'
    ? cleanText(a.addressCountry?.name, 120) : cleanText(a.addressCountry, 120);
  if (!locality && !country) return null;
  return { locality, country };
}

function extractJsonLd(html) {
  const out = {
    types: [], products: [], organizations: [], articles: [],
    faq_question_count: 0, breadcrumbs: [],
  };
  const seenType = new Set();
  const blocks = [];
  const re = /<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script\s*>/gi;
  let m;
  while ((m = re.exec(html)) && blocks.length < 20) blocks.push(m[1]);

  const visit = (node, depth) => {
    if (!node || typeof node !== 'object' || depth > 6) return;
    if (Array.isArray(node)) { node.slice(0, 50).forEach((n) => visit(n, depth + 1)); return; }
    const types = typesOf(node);
    for (const t of types) {
      if (!seenType.has(t) && out.types.length < 20) { seenType.add(t); out.types.push(t); }
    }
    if (types.includes('Product') && out.products.length < 20) {
      const offersRaw = Array.isArray(node.offers) ? node.offers[0] : node.offers;
      const offers = offersRaw && typeof offersRaw === 'object' ? offersRaw : {};
      const price = toNumber(offers.price ?? offers.lowPrice ?? node.price);
      out.products.push({
        name: cleanText(node.name, 300),
        price,
        currency: cleanText(offers.priceCurrency ?? node.priceCurrency, 10)?.toUpperCase() ?? null,
        availability: cleanText(
          typeof offers.availability === 'string' ? offers.availability.split('/').pop() : null, 60),
        brand: nameOf(node.brand),
        sku: cleanText(node.sku ?? node.mpn, 100),
        source: 'json-ld',
      });
    }
    if (types.some((t) => ORG_TYPES.has(t)) && out.organizations.length < 10) {
      out.organizations.push({
        name: cleanText(node.name, 300),
        email: cleanText(node.email, 200),
        telephone: cleanText(node.telephone, 60),
        address: addressOf(node.address),
      });
    }
    if (types.some((t) => ['Article', 'NewsArticle', 'BlogPosting'].includes(t)) && out.articles.length < 10) {
      out.articles.push({
        headline: cleanText(node.headline ?? node.name, 300),
        author: nameOf(node.author),
        date_published: cleanText(node.datePublished, 60),
      });
    }
    if (types.includes('FAQPage')) {
      const main = Array.isArray(node.mainEntity) ? node.mainEntity : [node.mainEntity].filter(Boolean);
      out.faq_question_count += main.filter(
        (q) => q && (typesOf(q).includes('Question') || q.name)).length;
    }
    if (types.includes('BreadcrumbList') && Array.isArray(node.itemListElement)) {
      out.breadcrumbs = node.itemListElement.slice(0, 20)
        .map((it) => ({
          position: typeof it?.position === 'number' ? it.position : null,
          name: cleanText(it?.name ?? it?.item?.name, 200),
        }))
        .filter((b) => b.name)
        .sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
    }
    // Recurse into graph/nesting, but not into offers/author/address leaves
    // already consumed above (avoids phantom entities).
    for (const [k, v] of Object.entries(node)) {
      if (['offers', 'author', 'address', 'brand'].includes(k)) continue;
      if (v && typeof v === 'object') visit(v, depth + 1);
    }
  };

  for (const raw of blocks) {
    try { visit(JSON.parse(raw.trim()), 0); } catch { /* malformed block: skip */ }
  }
  return out;
}

// --------------------------------------------------------------------- prices

const CURRENCY_MAP = {
  $: 'USD', '€': 'EUR', '£': 'GBP', SAR: 'SAR', AED: 'AED', USD: 'USD',
  EUR: 'EUR', GBP: 'GBP', 'ر.س': 'SAR', 'ر.س.': 'SAR', 'ريال': 'SAR',
  'د.إ': 'AED', 'درهم': 'AED',
};
const AMOUNT = String.raw`[0-9٠-٩۰-۹]+(?:[.,٬٫][0-9٠-٩۰-۹]+)*`;
const CUR = String.raw`(?:\$|€|£|SAR|AED|USD|EUR|GBP|ر\.س\.?|ريال(?:ًا|ات)?|د\.إ|درهم)`;

function extractPrices(text) {
  const prices = [];
  const seen = new Set();
  const push = (amountRaw, curRaw, index, matchLen) => {
    const amount = parseAmount(amountRaw);
    const currency = CURRENCY_MAP[curRaw.replace(/ًا$|ات$/, '')] ?? CURRENCY_MAP[curRaw];
    if (amount == null || amount <= 0 || !currency) return;
    const key = `${amount}|${currency}`;
    if (seen.has(key) || prices.length >= 30) return;
    seen.add(key);
    const start = Math.max(0, index - 35);
    const context = cap(text.slice(start, index + matchLen + 35).replace(/\s+/g, ' ').trim(), 80);
    prices.push({ amount, currency, context });
  };
  let m;
  const before = new RegExp(`(${CUR})\\s*(${AMOUNT})`, 'g');
  while ((m = before.exec(text))) push(m[2], m[1], m.index, m[0].length);
  const after = new RegExp(`(${AMOUNT})\\s*(${CUR})(?![\\p{L}])`, 'gu');
  while ((m = after.exec(text))) push(m[1], m[2], m.index, m[0].length);
  return prices;
}

// ------------------------------------------------------------------- contacts

const SOCIAL_HOSTS = [
  ['twitter', /(^|\.)(twitter\.com|x\.com)$/],
  ['instagram', /(^|\.)instagram\.com$/],
  ['facebook', /(^|\.)facebook\.com$/],
  ['linkedin', /(^|\.)linkedin\.com$/],
  ['youtube', /(^|\.)(youtube\.com|youtu\.be)$/],
  ['tiktok', /(^|\.)tiktok\.com$/],
  ['github', /(^|\.)github\.com$/],
];

function extractContacts(html, text, base, organizations) {
  const emails = [];
  const seenEmail = new Set();
  const addEmail = (raw) => {
    if (!raw) return;
    const e = decodeEntities(String(raw)).trim().toLowerCase().replace(/^mailto:/, '').split('?')[0];
    if (!/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(e)) return;
    const [local, domain] = e.split('@');
    if (['example', 'placeholder', 'yourdomain', 'domain'].some(
      (p) => domain.split('.').includes(p))) return;
    if (/^(your[-_.]?|name|test|email|placeholder)/.test(local)) return;
    if (/\.(png|jpg|jpeg|gif|svg|webp)$/.test(e)) return;
    if (!seenEmail.has(e) && emails.length < 10) { seenEmail.add(e); emails.push(e); }
  };
  for (const m of html.matchAll(/href\s*=\s*["']mailto:([^"'?]+)/gi)) addEmail(m[1]);
  for (const m of text.matchAll(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g)) addEmail(m[0]);
  organizations.forEach((o) => addEmail(o.email));

  const phones = [];
  const seenPhone = new Set();
  const addPhone = (raw) => {
    if (!raw) return;
    const cleaned = decodeEntities(String(raw)).trim().replace(/[^\d+]/g, '');
    const digits = cleaned.replace(/\D/g, '');
    if (digits.length < 8 || digits.length > 15) return;
    const value = cleaned.startsWith('+') ? `+${digits}` : digits;
    if (!seenPhone.has(digits) && phones.length < 10) { seenPhone.add(digits); phones.push(value); }
  };
  for (const m of html.matchAll(/href\s*=\s*["']tel:([^"']+)/gi)) addPhone(m[1]);
  organizations.forEach((o) => addPhone(o.telephone));
  for (const m of text.matchAll(/\+\d[\d\s().-]{7,}\d/g)) addPhone(m[0]);

  const social = [];
  const seenSocial = new Set();
  const contactPages = [];
  const seenContact = new Set();
  for (const m of html.matchAll(/<a\b[^>]*href\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) {
    const href = decodeEntities(m[1] ?? m[2] ?? '');
    const abs = resolveUrl(href, base);
    if (!abs) continue;
    let host = '';
    try { host = new URL(abs).hostname.toLowerCase(); } catch { continue; }
    for (const [platform, re] of SOCIAL_HOSTS) {
      if (re.test(host) && !seenSocial.has(abs) && social.length < 10) {
        seenSocial.add(abs);
        social.push({ platform, url: cap(abs, 500) });
      }
    }
    if (/(contact|about)/i.test(href) && !seenContact.has(abs) && contactPages.length < 5) {
      // Same-site contact/about pages only.
      try {
        if (new URL(abs).hostname === new URL(base).hostname) {
          seenContact.add(abs);
          contactPages.push(cap(abs, 500));
        }
      } catch { /* ignore */ }
    }
  }
  return { emails, phones, social, contact_pages: contactPages };
}

// ---------------------------------------------------------------------- main

export async function pageExtract(fetchFn, input, deps = {}) {
  const validated = validatePageExtractInput(input);
  if (!validated.ok) return validated;
  const { url } = validated.input;
  const doFetch = deps.fetchPublicHtml ?? fetchPublicHtml;

  const fetched = await doFetch(fetchFn, url);
  if (!fetched?.ok) return fetched; // passthrough, charged:false from helper

  const html = typeof fetched.html === 'string' ? fetched.html : '';
  const finalUrl = fetched.final_url ?? url;
  const text = stripTags(html);

  // Head metadata
  const title = cleanText(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1], 300);
  const lang = cleanText(html.match(/<html\b[^>]*\blang\s*=\s*["']([^"']+)["']/i)?.[1], 20);

  const meta = {};
  for (const m of html.matchAll(/<meta\b[^>]*>/gi)) {
    const a = parseAttrs(m[0]);
    const key = (a.property || a.name || a.itemprop || '').toLowerCase();
    if (key && a.content != null && !(key in meta)) meta[key] = a.content;
  }
  let canonical = null;
  for (const m of html.matchAll(/<link\b[^>]*>/gi)) {
    const a = parseAttrs(m[0]);
    if ((a.rel || '').toLowerCase().split(/\s+/).includes('canonical') && a.href) {
      canonical = resolveUrl(a.href, finalUrl);
      break;
    }
  }

  const opengraph = {
    title: cleanText(meta['og:title'], 300),
    description: cleanText(meta['og:description'], 500),
    image: resolveUrl(meta['og:image'], finalUrl),
    type: cleanText(meta['og:type'], 60),
    url: resolveUrl(meta['og:url'], finalUrl),
    site_name: cleanText(meta['og:site_name'], 200),
    price_amount: toNumber(meta['product:price:amount'] ?? meta['og:price:amount']),
    price_currency: cleanText(
      meta['product:price:currency'] ?? meta['og:price:currency'], 10)?.toUpperCase() ?? null,
  };
  const twitter = {
    card: cleanText(meta['twitter:card'], 60),
    title: cleanText(meta['twitter:title'], 300),
    description: cleanText(meta['twitter:description'], 500),
    image: resolveUrl(meta['twitter:image'], finalUrl),
    site: cleanText(meta['twitter:site'], 100),
  };
  const description = cleanText(meta.description, 500) ?? opengraph.description;

  // Structured data
  const ld = extractJsonLd(html);
  const products = [...ld.products];
  if (
    (opengraph.type === 'product' || opengraph.price_amount != null) &&
    (opengraph.title || title) && products.length < 20
  ) {
    const name = opengraph.title ?? title;
    if (!products.some((p) => p.name === name && p.price === opengraph.price_amount)) {
      products.push({
        name, price: opengraph.price_amount, currency: opengraph.price_currency,
        availability: cleanText(meta['product:availability'], 60),
        brand: cleanText(meta['product:brand'], 200), sku: null, source: 'opengraph',
      });
    }
  }

  // Microdata-ish (itemprop name/price), reported separately — products stay
  // JSON-LD/OpenGraph only per spec.
  let microName = cleanText(meta.name && html.includes('itemprop') ? meta.name : null, 300);
  let microPrice = toNumber(meta.price);
  if (!microName) {
    const mm = html.match(/itemprop\s*=\s*["']name["'][^>]*>([^<]{1,300})</i);
    if (mm) microName = cleanText(mm[1], 300);
  }
  if (microPrice == null) {
    const mp = html.match(/itemprop\s*=\s*["']price["'][^>]*(?:content\s*=\s*["']([\d.,]+)["'])?[^>]*>([^<]{0,60})</i);
    if (mp) microPrice = toNumber(mp[1] ?? mp[2]);
  }
  const microdata = microName || microPrice != null
    ? { name: microName, price: microPrice } : null;

  const headings = [];
  for (const m of html.matchAll(/<(h[12])\b[^>]*>([\s\S]*?)<\/\1\s*>/gi)) {
    const t = cleanText(stripTags(m[2]), 300);
    if (t && headings.length < 20) headings.push({ level: Number(m[1][1]), text: t });
  }

  return {
    ok: true,
    url,
    final_url: finalUrl,
    title,
    description,
    canonical,
    lang,
    opengraph,
    twitter,
    jsonld_types: ld.types,
    products: products.slice(0, 20),
    organizations: ld.organizations,
    articles: ld.articles,
    faq_question_count: ld.faq_question_count,
    breadcrumbs: ld.breadcrumbs,
    microdata,
    prices: extractPrices(text),
    contacts: extractContacts(html, text, finalUrl, ld.organizations),
    headings,
    counts: {
      links: (html.match(/<a\b[^>]*\bhref\s*=/gi) || []).length,
      images: (html.match(/<img\b/gi) || []).length,
      words: text ? text.split(/\s+/).filter(Boolean).length : 0,
    },
    limits: LIMITS,
  };
}

export function truncatePageExtractResult(result) {
  if (!result?.ok) return result;
  const c = result.contacts ?? {};
  return {
    ok: true,
    preview: true,
    url: result.url,
    final_url: result.final_url,
    title: result.title,
    description: cap(result.description, 200),
    jsonld_types: (result.jsonld_types ?? []).slice(0, 20),
    products: (result.products ?? []).slice(0, 2),
    prices: (result.prices ?? []).slice(0, 5),
    contacts: {
      emails: (c.emails ?? []).length,
      phones: (c.phones ?? []).length,
      social: (c.social ?? []).length,
      contact_pages: (c.contact_pages ?? []).length,
    },
    counts: result.counts,
    preview_note:
      'Preview only: first 2 products, first 5 prices, contact counts only. ' +
      'Full extraction returns all products, prices and publicly published contacts.',
    limits: result.limits ?? LIMITS,
  };
}
