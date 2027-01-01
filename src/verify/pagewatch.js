// ATLAS Page Watch (page_watch, 0.0015 USDC/check; competitors:
// page-change hash check 0.002, website_change_monitoring 0.005/URL,
// Watchtower check 0.005): fetch one PUBLIC page once, hash its
// normalized main-content text, extract visible prices, and compare
// against a CALLER-HELD baseline (previous_hash and/or previous_text).
//
// Honesty contract:
// - Polling model only: ATLAS stores nothing - no server-side watch
//   list, no scheduled checks, no push/webhook. The caller keeps the
//   baseline hash (returned as baseline.hash_to_send_next_time) and
//   calls again to detect change. With no baseline, changed is null
//   (baseline mode), never a guessed true/false.
// - Fetching reuses the extract fetcher: robots.txt honoured, SSRF
//   guard on input + every redirect hop, size/time/redirect caps, no
//   login/paywall bypass, no JavaScript rendering (JS-injected prices
//   can be missed). Robots/fetch/empty failures return
//   { ok:false, charged:false } and run BEFORE settlement in the paid
//   handler, so a failed check is never charged.
// - Prices are regex-extracted from visible text only ($/€/£/SAR
//   amounts); no structured-data or cart-price claim.
// - Inputs and page content are not stored.

import { assertPublicHttpUrl } from './engine.js';
import { fetchPublicHtml, htmlToMarkdown } from './extract.js';

const LIMITS = Object.freeze({
  max_url_length: 2048,
  max_previous_text_chars: 20_000,
  max_keyword_chars: 120,
  max_prices: 30,
  preview_prices: 5,
  diff_lines: 10,
  diff_line_chars: 200,
  title_chars: 200,
});

const NOTE = 'Caller-held baseline: ATLAS stores nothing - no server-side watch list, '
  + 'no scheduled checks, no push/webhook. Keep baseline.hash_to_send_next_time and call '
  + 'again with it as previous_hash to detect change (polling model). No JavaScript '
  + 'rendering, so JS-injected content/prices can be missed. Prices are regex-extracted '
  + 'from visible text. Inputs and page content are not stored.';

export function validatePageWatchInput(body) {
  const fail = (error, detail = {}) => ({ ok: false, error, ...detail });
  if (!body || typeof body !== 'object' || Array.isArray(body)) return fail('INVALID_JSON_BODY');
  const allowed = ['url', 'previous_hash', 'previous_text', 'keyword'];
  const extra = Object.keys(body).filter((k) => !allowed.includes(k));
  if (extra.length) {
    return fail('UNKNOWN_FIELDS', {
      fields: extra,
      message: 'Send {url:"https://example.com/product", previous_hash?:"<sha256 hex>", previous_text?:"...", keyword?:"..."}. Not charged.',
    });
  }
  if (typeof body.url !== 'string' || !body.url.trim()) {
    return fail('URL_REQUIRED', { message: 'Send {url:"https://..."} for one public page. Not charged.' });
  }
  const raw = body.url.trim();
  if (raw.length > LIMITS.max_url_length) return fail('URL_TOO_LONG', { message: 'URL exceeds 2048 characters. Not charged.' });
  let url;
  try {
    url = assertPublicHttpUrl(raw);
  } catch (e) {
    return fail(String(e?.message || 'INVALID_URL'), {
      message: 'Only public http/https URLs on ports 80/443, without credentials, are accepted. Private, loopback, link-local, and metadata hosts are blocked. Not charged.',
    });
  }
  url.hash = '';
  const input = { url: url.toString() };
  if (body.previous_hash !== undefined) {
    if (typeof body.previous_hash !== 'string' || !/^[0-9a-fA-F]{64}$/.test(body.previous_hash.trim())) {
      return fail('INVALID_PREVIOUS_HASH', { message: 'previous_hash must be a 64-character SHA-256 hex string (baseline.hash_to_send_next_time from an earlier check). Not charged.' });
    }
    input.previous_hash = body.previous_hash.trim().toLowerCase();
  }
  if (body.previous_text !== undefined) {
    if (typeof body.previous_text !== 'string') {
      return fail('INVALID_PREVIOUS_TEXT', { message: 'previous_text must be a string. Not charged.' });
    }
    if (body.previous_text.length > LIMITS.max_previous_text_chars) {
      return fail('PREVIOUS_TEXT_TOO_LONG', { message: 'previous_text exceeds ' + LIMITS.max_previous_text_chars + ' characters. Not charged.' });
    }
    input.previous_text = body.previous_text;
  }
  if (body.keyword !== undefined) {
    if (typeof body.keyword !== 'string' || !body.keyword.trim()) {
      return fail('INVALID_KEYWORD', { message: 'keyword must be a non-empty string. Not charged.' });
    }
    const keyword = body.keyword.trim();
    if (keyword.length > LIMITS.max_keyword_chars) {
      return fail('KEYWORD_TOO_LONG', { message: 'keyword exceeds ' + LIMITS.max_keyword_chars + ' characters. Not charged.' });
    }
    input.keyword = keyword;
  }
  return { ok: true, input };
}

// Whitespace-normalized text: one trimmed, space-collapsed line per
// non-empty source line. Hashing and diffing both use this form, so
// reflow-only changes do not count as content changes.
function normalizeText(text) {
  return String(text || '')
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');
}

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const CURRENCY_OF = { '$': 'USD', '€': 'EUR', '£': 'GBP', sar: 'SAR', 'ر.س': 'SAR', 'ر.س.': 'SAR', 'ريال': 'SAR' };
// Amount: grouped (1,299.99) or plain (49.99 / 250), Western or
// Arabic-Indic digits, optional 1-2 decimal places.
const AMOUNT = String.raw`(?:[0-9٠-٩]{1,3}(?:,[0-9٠-٩]{3})+(?:\.[0-9٠-٩]{1,2})?|[0-9٠-٩]+(?:\.[0-9٠-٩]{1,2})?)`;
const CUR = String.raw`(?:\$|€|£|SAR|ر\.س\.?|ريال)`;
const PRICE_RE = new RegExp(
  String.raw`(?<cur1>${CUR})\s*(?<amt1>${AMOUNT})|(?<amt2>${AMOUNT})\s*(?<cur2>${CUR})`,
  'gi',
);

function extractPrices(text) {
  const seen = new Map();
  for (const m of text.matchAll(PRICE_RE)) {
    const curRaw = (m.groups.cur1 || m.groups.cur2 || '').trim();
    const currency = CURRENCY_OF[curRaw] || CURRENCY_OF[curRaw.toLowerCase()];
    if (!currency) continue;
    const digits = (m.groups.amt1 || m.groups.amt2 || '')
      .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660))
      .replace(/,/g, '');
    const amount = Math.round(Number(digits) * 100) / 100;
    if (!Number.isFinite(amount)) continue;
    const key = currency + ':' + amount;
    if (!seen.has(key)) {
      seen.set(key, { amount, currency, raw: m[0].replace(/\s+/g, ' ').trim() });
    }
  }
  return [...seen.values()]
    .sort((a, b) => a.amount - b.amount || a.currency.localeCompare(b.currency))
    .slice(0, LIMITS.max_prices);
}

function extractTitle(markdown, html) {
  const heading = /^#{1,6}\s+(.+)$/m.exec(markdown);
  let title = heading ? heading[1].replace(/[*_`[\]()]/g, '').trim() : null;
  if (!title) {
    const tag = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(String(html || ''));
    if (tag) {
      title = tag[1].replace(/<[^>]+>/g, ' ')
        .replace(/&amp;/gi, '&').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>')
        .replace(/&quot;/gi, '"').replace(/&#0?39;|&apos;/gi, "'").replace(/&nbsp;/gi, ' ')
        .replace(/\s+/g, ' ').trim();
    }
  }
  return title ? title.slice(0, LIMITS.title_chars) : null;
}

function lineDiff(previousText, currentText) {
  const prevLines = [...new Set(normalizeText(previousText).split('\n').filter(Boolean))];
  const currLines = [...new Set(currentText.split('\n').filter(Boolean))];
  const prevSet = new Set(prevLines);
  const currSet = new Set(currLines);
  const added = currLines.filter((l) => !prevSet.has(l));
  const removed = prevLines.filter((l) => !currSet.has(l));
  const clip = (lines) => lines.slice(0, LIMITS.diff_lines).map((l) => l.slice(0, LIMITS.diff_line_chars));
  return {
    added_lines: clip(added),
    removed_lines: clip(removed),
    added_count: added.length,
    removed_count: removed.length,
  };
}

export async function pageWatch(fetchFn, input) {
  const page = await fetchPublicHtml(fetchFn, input.url);
  if (!page.ok) return { ...page, charged: false };

  const isText = String(page.content_type || '').startsWith('text/plain')
    || String(page.content_type || '').includes('markdown');
  const markdown = isText ? String(page.html || '').trim() : htmlToMarkdown(page.html, page.final_url);
  const text = normalizeText(markdown);
  if (!text) {
    return {
      ok: false, error: 'EMPTY_EXTRACTION', charged: false,
      url: input.url, final_url: page.final_url, status: page.status, robots: page.robots,
      message: 'No readable main content was found (the page may require JavaScript rendering, which ATLAS does not do). Nothing was charged.',
    };
  }

  const contentHash = await sha256Hex(text);
  const hasHashBaseline = typeof input.previous_hash === 'string' && input.previous_hash !== '';
  const hasTextBaseline = typeof input.previous_text === 'string';
  let changed = null; // baseline mode: no baseline given
  if (hasHashBaseline) changed = contentHash !== input.previous_hash.toLowerCase();
  else if (hasTextBaseline) changed = text !== normalizeText(input.previous_text);

  const result = {
    ok: true,
    url: input.url,
    final_url: page.final_url,
    status: page.status,
    title: extractTitle(markdown, page.html),
    content_hash: contentHash,
    text_length: text.length,
    prices: extractPrices(text),
    keyword_present: input.keyword
      ? text.toLowerCase().includes(String(input.keyword).toLowerCase())
      : null,
    changed,
    baseline: { hash_to_send_next_time: contentHash },
    checked_at: new Date().toISOString(),
    robots_status: page.robots?.status ?? null,
    inputs_stored: false,
    note: NOTE,
  };
  if (hasTextBaseline) result.diff_summary = lineDiff(input.previous_text, text);
  return result;
}

export function truncatePageWatchResult(result) {
  if (!result.ok) return result;
  return {
    ok: true,
    url: result.url,
    final_url: result.final_url,
    status: result.status,
    title: result.title,
    changed: result.changed,
    content_hash: result.content_hash,
    text_length: result.text_length,
    prices: result.prices.slice(0, LIMITS.preview_prices),
    keyword_present: result.keyword_present,
    checked_at: result.checked_at,
    note: 'Free preview: changed verdict, content hash, title, and first '
      + LIMITS.preview_prices + ' prices. The paid page_watch operation (0.0015 USDC/check) '
      + 'returns up to ' + LIMITS.max_prices + ' prices, the baseline hash to send next time, '
      + 'and a line diff when previous_text is given. Caller-held baseline: ATLAS stores '
      + 'nothing, no server-side watch list, no push/webhook - call again to detect change. '
      + 'Failed, blocked, or robots-disallowed checks are never charged.',
  };
}
