// ATLAS Vertical Search (2025 top-10 gap #2): ATLAS has no general
// web index and does not claim one. This searches PUBLIC vertical
// indexes only: SEC EDGAR full-text filing search, and Common Crawl
// capture lookup by URL/domain keyword. Failed upstream reads are
// refused before settlement and never charged.

const UA = 'ATLAS-VerticalSearch/1.0 (atlas.data.support@gmail.com)';

export function validateVerticalSearchInput(body) {
  const fail = (error, detail = {}) => ({ ok: false, error, ...detail });
  if (!body || typeof body !== 'object' || Array.isArray(body)) return fail('INVALID_JSON_BODY');
  const extra = Object.keys(body).filter((k) => !['query', 'source', 'limit', 'form'].includes(k));
  if (extra.length) return fail('UNKNOWN_FIELDS', { fields: extra, message: 'Send {query, source:"sec"|"commoncrawl", limit}. Not charged.' });
  if (typeof body.query !== 'string' || body.query.trim().length < 2 || body.query.length > 200) {
    return fail('QUERY_REQUIRED', { message: 'query must be 2-200 characters. Not charged.' });
  }
  const source = body.source ?? 'sec';
  if (!['sec', 'commoncrawl'].includes(source)) return fail('INVALID_SOURCE', { message: 'source must be sec or commoncrawl. ATLAS has no general web index. Not charged.' });
  const limit = body.limit === undefined ? 10 : body.limit;
  if (!Number.isInteger(limit) || limit < 1 || limit > 25) return fail('INVALID_LIMIT', { message: 'limit must be an integer 1-25. Not charged.' });
  if (body.form !== undefined && (typeof body.form !== 'string' || !/^[A-Za-z0-9\-\/]{1,12}$/.test(body.form))) return fail('INVALID_FORM', { message: 'form is an SEC form type like 10-K. Not charged.' });
  return { ok: true, input: { query: body.query.trim(), source, limit, form: body.form ?? null } };
}

async function searchSec(fetchFn, input) {
  const params = new URLSearchParams({ q: '"' + input.query.replace(/"/g, '') + '"' });
  if (input.form) params.set('forms', input.form);
  const url = 'https://efts.sec.gov/LATEST/search-index?' + params.toString();
  const res = await fetchFn(url, { headers: { 'user-agent': UA, accept: 'application/json' }, signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error('SEC_HTTP_' + res.status);
  const data = await res.json();
  const hits = data?.hits?.hits || [];
  return {
    total: data?.hits?.total?.value ?? hits.length,
    results: hits.slice(0, input.limit).map((h) => {
      const s = h._source || {};
      const adsh = String(s.adsh || '').replace(/-/g, '');
      const cik = String((s.ciks || [])[0] || '').replace(/^0+/, '');
      return {
        title: (s.display_names || [])[0] || null,
        form: s.form || null,
        filed_at: s.file_date || null,
        accession: s.adsh || null,
        url: adsh && cik ? 'https://www.sec.gov/Archives/edgar/data/' + cik + '/' + adsh + '/' : 'https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany',
        source: 'SEC EDGAR full-text search',
      };
    }),
  };
}

async function searchCommonCrawl(fetchFn, input) {
  const keyword = input.query.toLowerCase().replace(/[^a-z0-9.\-]/g, '');
  if (keyword.length < 3) return { total: 0, results: [] };
  const pattern = keyword.includes('.') ? keyword + '/*' : '*.' + keyword + '/*';
  const url = 'https://index.commoncrawl.org/CC-MAIN-2025-30-index?url=' + encodeURIComponent(pattern) + '&output=json&limit=' + input.limit;
  const res = await fetchFn(url, { headers: { 'user-agent': UA, accept: 'application/json' }, signal: AbortSignal.timeout(8000) });
  if (res.status === 404) return { total: 0, results: [] };
  if (!res.ok) throw new Error('CC_HTTP_' + res.status);
  const text = await res.text();
  const rows = text.trim().split('\n').filter(Boolean).slice(0, input.limit).map((line) => {
    try { return JSON.parse(line); } catch { return null; }
  }).filter(Boolean);
  return {
    total: rows.length,
    results: rows.map((r) => ({
      title: null, url: r.url || null, captured_at: r.timestamp || null,
      status: r.status ? Number(r.status) : null, mime: r.mime || null,
      source: 'Common Crawl index CC-MAIN-2025-30 (capture lookup, not full-text search)',
    })),
  };
}

export async function verticalSearch(fetchFn, input) {
  try {
    const out = input.source === 'sec' ? await searchSec(fetchFn, input) : await searchCommonCrawl(fetchFn, input);
    return {
      ok: true, query: input.query, source: input.source,
      total_reported: out.total, result_count: out.results.length, results: out.results,
      note: 'Vertical public-index search only: SEC EDGAR full-text filings or Common Crawl capture lookup. ATLAS has no general web index and this is not a Google/Bing/Tavily replacement. Inputs are not stored.',
    };
  } catch (e) {
    return { ok: false, error: 'UPSTREAM_UNAVAILABLE', charged: false, message: 'The public index did not answer (' + String(e?.message || e).slice(0, 80) + '). Nothing was charged.' };
  }
}

export function truncateVerticalSearchResult(result) {
  if (!result.ok) return result;
  return {
    ok: true, query: result.query, source: result.source,
    total_reported: result.total_reported,
    results: result.results.slice(0, 3),
    note: 'Free preview: first 3 results. The paid vertical_search operation (0.005 USDC/query) returns up to 25. Vertical public indexes only, not general web search.',
  };
}
