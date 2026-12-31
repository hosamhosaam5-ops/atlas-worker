// ATLAS Public Feed Reader (2025 top-10 gap #5): social/platform data
// via scraping would violate platform terms, so ATLAS does not scrape
// platforms. This reads a PUBLIC RSS/Atom feed the caller supplies
// (their own or a public syndication feed) and returns structured
// items. SSRF-guarded, size/time capped; failed reads never charged.

import { assertPublicHttpUrl } from './engine.js';
import { decodeEntities } from './extract.js';

const UA = 'ATLAS-FeedReader/1.0 (+https://atlas-worker.hosamhosaam5.workers.dev/offer)';

export function validateFeedInput(body) {
  const fail = (error, detail = {}) => ({ ok: false, error, ...detail });
  if (!body || typeof body !== 'object' || Array.isArray(body)) return fail('INVALID_JSON_BODY');
  const extra = Object.keys(body).filter((k) => !['feed_url', 'limit'].includes(k));
  if (extra.length) return fail('UNKNOWN_FIELDS', { fields: extra, message: 'Send {feed_url:"https://example.com/feed.xml", limit}. Not charged.' });
  if (typeof body.feed_url !== 'string' || !body.feed_url.trim() || body.feed_url.length > 2048) {
    return fail('FEED_URL_REQUIRED', { message: 'Send one public RSS/Atom feed_url. Not charged.' });
  }
  let url;
  try { url = assertPublicHttpUrl(body.feed_url.trim()); } catch (e) {
    return fail(String(e?.message || 'INVALID_URL'), { message: 'Only public http/https feed URLs on ports 80/443, without credentials. Private/metadata hosts blocked. Not charged.' });
  }
  const limit = body.limit === undefined ? 20 : body.limit;
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) return fail('INVALID_LIMIT', { message: 'limit must be an integer 1-50. Not charged.' });
  url.hash = '';
  return { ok: true, input: { feed_url: url.toString(), limit } };
}

function tag(block, name) {
  const m = block.match(new RegExp('<' + name + '(?:\\s[^>]*)?>([\\s\\S]*?)</' + name + '>', 'i'));
  if (!m) return null;
  return decodeEntities(m[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim() || null;
}

export function parseFeed(xml, limit) {
  const isAtom = /<feed[\s>]/i.test(xml) && /<entry[\s>]/i.test(xml);
  const head = xml.split(/<item[\s>]|<entry[\s>]/i)[0];
  const blocks = xml.split(isAtom ? /<entry[\s>]/i : /<item[\s>]/i).slice(1);
  const items = blocks.slice(0, limit).map((b) => {
    let link = tag(b, 'link');
    if (!link || !/^https?:/i.test(link)) {
      const m = b.match(/<link[^>]*href="([^"]+)"/i);
      link = m ? decodeEntities(m[1]) : null;
    }
    const summary = tag(b, 'description') || tag(b, 'summary') || tag(b, 'content');
    return {
      title: tag(b, 'title'),
      link,
      published_at: tag(b, 'pubDate') || tag(b, 'published') || tag(b, 'updated') || tag(b, 'dc:date'),
      author: tag(b, 'author') || tag(b, 'dc:creator'),
      summary: summary ? summary.slice(0, 500) : null,
    };
  }).filter((i) => i.title || i.link);
  return {
    format: isAtom ? 'atom' : 'rss',
    feed_title: tag(head, 'title'),
    feed_link: tag(head, 'link'),
    item_count: items.length,
    items,
  };
}

export async function feedReader(fetchFn, input) {
  let current = input.feed_url;
  for (let hop = 0; hop <= 3; hop++) {
    let res;
    try {
      res = await fetchFn(current, {
        method: 'GET', redirect: 'manual',
        headers: { accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml', 'user-agent': UA },
        signal: AbortSignal.timeout(8000),
      });
    } catch (e) {
      return { ok: false, error: 'FETCH_FAILED', charged: false, message: 'The feed could not be fetched (' + String(e?.name || 'error') + '). Nothing was charged.' };
    }
    if ([301, 302, 303, 307, 308].includes(res.status)) {
      const loc = res.headers.get('location');
      if (!loc || hop === 3) return { ok: false, error: 'TOO_MANY_REDIRECTS', charged: false, message: 'Too many redirects. Nothing was charged.' };
      try { current = assertPublicHttpUrl(new URL(loc, current).toString()).toString(); }
      catch { return { ok: false, error: 'REDIRECT_BLOCKED', charged: false, message: 'Redirect target failed the public-URL guard. Nothing was charged.' }; }
      continue;
    }
    if (!res.ok) return { ok: false, error: 'HTTP_' + res.status, charged: false, message: 'The feed returned HTTP ' + res.status + '. Nothing was charged.' };
    const text = (await res.text()).slice(0, 1_000_000);
    if (!/<(rss|feed|rdf)[\s>]/i.test(text)) {
      return { ok: false, error: 'NOT_A_FEED', charged: false, message: 'That URL did not return RSS/Atom XML. ATLAS reads public syndication feeds only; it does not scrape social platforms. Nothing was charged.' };
    }
    const parsed = parseFeed(text, input.limit);
    if (!parsed.item_count) return { ok: false, error: 'EMPTY_FEED', charged: false, message: 'The feed contained no items. Nothing was charged.' };
    return {
      ok: true, feed_url: input.feed_url, final_url: current, ...parsed,
      note: 'Public RSS/Atom syndication feed supplied by the caller. ATLAS does not scrape social platforms or bypass logins/paywalls. Inputs and content are not stored.',
    };
  }
  return { ok: false, error: 'TOO_MANY_REDIRECTS', charged: false, message: 'Too many redirects. Nothing was charged.' };
}

export function truncateFeedResult(result) {
  if (!result.ok) return result;
  return {
    ok: true, feed_url: result.feed_url, format: result.format,
    feed_title: result.feed_title, item_count: result.item_count,
    items: result.items.slice(0, 3),
    note: 'Free preview: first 3 items. The paid feed_reader operation (0.002 USDC/feed) returns up to 50 items with summaries. Public feeds only, no platform scraping.',
  };
}
