// ATLAS Verified Company Profile (cycle 122 product #5, founder batch
// order 2026-12-31): one company profile from PUBLIC registries only —
// SEC EDGAR (company tickers + submissions APIs) and GLEIF LEI records,
// plus the existing source-attributed, explicitly unverified Wikidata
// block when it exact-matches. No personal data: company-level fields
// only (no officers, no phone, no EIN). Every field carries its source,
// source URL, and fetched-at time; fields a source does not publish are
// honest nulls, never invented. A name that matches several registry
// entities returns ambiguous with candidates; no exact match returns
// not_found. Both run before settlement in the handler, so they are
// never charged. Coverage is strongest for US-listed and LEI-registered
// companies; a private company with neither will honestly not be found.

import { fetchPublicHtml } from './extract.js';
import { parseHomepage } from './engine.js';
import { fetchWikidataProfile } from './wikidata.js';

const SEC_TICKERS_URL = 'https://www.sec.gov/files/company_tickers.json';
const SEC_SUBMISSIONS_BASE = 'https://data.sec.gov/submissions/CIK';
const GLEIF_BASE = 'https://api.gleif.org/api/v1/lei-records';
// SEC fair-access policy: declared User-Agent with company + contact,
// max 10 requests/second. One profile makes at most a handful of calls.
const SEC_USER_AGENT = 'ATLAS Company Profile atlas.data.support@gmail.com';
const GLEIF_USER_AGENT = 'ATLAS-Company-Profile/1.0 (+https://atlas-worker.hosamhosaam5.workers.dev/offer)';
const MAX_BYTES = 4 * 1024 * 1024;
const TICKERS_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const RESULT_CACHE_TTL_MS = 60 * 60 * 1000;
let tickersCache = null;
const resultCache = new Map();

const LEI_RE = /^[A-Z0-9]{18}[0-9]{2}$/;
const TICKER_RE = /^[A-Z0-9][A-Z0-9.\-]{0,11}$/;
const DOMAIN_RE = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;

export function leiChecksumOk(lei) {
  // ISO 17442 MOD 97-10, same check as IBAN.
  let remainder = 0;
  for (const ch of lei) {
    const digits = ch >= '0' && ch <= '9' ? ch : String(ch.charCodeAt(0) - 55);
    for (const d of digits) remainder = (remainder * 10 + Number(d)) % 97;
  }
  return remainder === 1;
}

export function validateCompanyProfileInput(body) {
  const fail = (error, detail = {}) => ({ ok: false, error, ...detail });
  if (!body || typeof body !== 'object' || Array.isArray(body)) return fail('INVALID_JSON_BODY');
  const allowed = ['company_name', 'domain', 'ticker', 'lei'];
  const extra = Object.keys(body).filter((k) => !allowed.includes(k));
  if (extra.length) {
    return fail('UNKNOWN_FIELDS', {
      fields: extra,
      message: 'Send any of {company_name, domain, ticker, lei} (at least one). Not charged.',
    });
  }
  const input = { company_name: null, domain: null, ticker: null, lei: null };
  if (body.company_name !== undefined) {
    if (typeof body.company_name !== 'string' || !body.company_name.trim()
      || body.company_name.trim().length > 200) {
      return fail('INVALID_COMPANY_NAME', { message: 'company_name must be a non-empty string of at most 200 characters. Not charged.' });
    }
    input.company_name = body.company_name.trim().replace(/\s+/g, ' ');
  }
  if (body.domain !== undefined) {
    if (typeof body.domain !== 'string' || !body.domain.trim()) {
      return fail('INVALID_DOMAIN_SYNTAX', { message: 'domain must be a domain name like acme.com. Not charged.' });
    }
    const domain = body.domain.trim().toLowerCase()
      .replace(/^https?:\/\//, '').split('/')[0].replace(/^www\./, '').replace(/\.$/, '');
    if (domain.length > 253 || !DOMAIN_RE.test(domain)) {
      return fail('INVALID_DOMAIN_SYNTAX', { message: 'Not charged: domain is not a syntactically valid public domain name.' });
    }
    input.domain = domain;
  }
  if (body.ticker !== undefined) {
    if (typeof body.ticker !== 'string' || !TICKER_RE.test(body.ticker.trim().toUpperCase())) {
      return fail('INVALID_TICKER', { message: 'ticker must be 1-12 letters/digits with optional dot or dash, e.g. AAPL or BRK-B. Not charged.' });
    }
    // SEC writes class shares with a dash (BRK-B, not BRK.B).
    input.ticker = body.ticker.trim().toUpperCase().replace(/\./g, '-');
  }
  if (body.lei !== undefined) {
    if (typeof body.lei !== 'string' || !LEI_RE.test(body.lei.trim().toUpperCase())) {
      return fail('INVALID_LEI', { message: 'lei must be a 20-character Legal Entity Identifier. Not charged.' });
    }
    input.lei = body.lei.trim().toUpperCase();
    if (!leiChecksumOk(input.lei)) {
      return fail('INVALID_LEI_CHECKSUM', { message: 'lei fails the ISO 17442 MOD 97-10 checksum; check for a typo. Not charged.' });
    }
  }
  if (!input.company_name && !input.domain && !input.ticker && !input.lei) {
    return fail('COMPANY_IDENTIFIER_REQUIRED', {
      message: 'Send at least one of company_name, domain, ticker, or lei. Not charged.',
    });
  }
  return { ok: true, input };
}

const SUFFIX_TOKENS = new Set([
  'INC', 'CORP', 'CORPORATION', 'COMPANY', 'CO', 'LTD', 'LIMITED', 'LLC',
  'LLP', 'LP', 'PLC', 'SA', 'AG', 'NV', 'BV', 'GMBH', 'SRL', 'SPA', 'AB',
  'OY', 'AS', 'KK', 'GK', 'PTY', 'SDN', 'BHD', 'THE',
]);

export function normalizeCompanyName(name) {
  return String(name || '')
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .toUpperCase().replace(/&/g, ' AND ')
    .replace(/[^A-Z0-9]+/g, ' ').trim().replace(/\s+/g, ' ');
}

export function coreCompanyName(name) {
  const tokens = normalizeCompanyName(name).split(' ').filter(Boolean);
  while (tokens.length > 1 && SUFFIX_TOKENS.has(tokens[tokens.length - 1])) tokens.pop();
  if (tokens.length > 1 && tokens[0] === 'THE') tokens.shift();
  return tokens.join(' ');
}

function namesMatch(a, b) {
  if (!a || !b) return false;
  return normalizeCompanyName(a) === normalizeCompanyName(b)
    || coreCompanyName(a) === coreCompanyName(b);
}

async function fetchJson(fetchFn, url, userAgent) {
  let res;
  try {
    res = await fetchFn(url, {
      headers: { accept: 'application/json', 'user-agent': userAgent },
      signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(8000) : undefined,
    });
  } catch {
    return { status: 'upstream_error', url };
  }
  if (res.status === 404) return { status: 'not_found', url, http_status: 404 };
  if (!res.ok) return { status: 'upstream_error', url, http_status: res.status };
  let text;
  try { text = await res.text(); } catch { return { status: 'upstream_error', url }; }
  if (text.length > MAX_BYTES) return { status: 'upstream_error', url, detail: 'response_too_large' };
  try {
    return { status: 'ok', url, data: JSON.parse(text) };
  } catch {
    return { status: 'upstream_error', url, detail: 'invalid_json' };
  }
}

async function secTickers(fetchFn, now) {
  if (tickersCache && now - tickersCache.at < TICKERS_CACHE_TTL_MS) {
    return { status: 'ok', url: SEC_TICKERS_URL, entries: tickersCache.entries, cached: true };
  }
  const got = await fetchJson(fetchFn, SEC_TICKERS_URL, SEC_USER_AGENT);
  if (got.status !== 'ok') return got;
  const entries = Object.values(got.data || {})
    .filter((e) => e && Number.isFinite(Number(e.cik_str)) && typeof e.ticker === 'string')
    .map((e) => ({
      cik: String(Number(e.cik_str)).padStart(10, '0'),
      ticker: e.ticker.toUpperCase(),
      title: String(e.title || ''),
    }));
  if (!entries.length) return { status: 'upstream_error', url: SEC_TICKERS_URL, detail: 'empty_ticker_file' };
  tickersCache = { at: now, entries };
  return { status: 'ok', url: SEC_TICKERS_URL, entries };
}

function secSubmissionsUrl(cik) {
  return SEC_SUBMISSIONS_BASE + cik + '.json';
}

async function secSubmissions(fetchFn, cik) {
  const got = await fetchJson(fetchFn, secSubmissionsUrl(cik), SEC_USER_AGENT);
  if (got.status !== 'ok' || !got.data || typeof got.data !== 'object') return got;
  return { ...got, submissions: got.data };
}

function gleifRecordUrl(lei) {
  return GLEIF_BASE + '/' + lei;
}

async function gleifByLei(fetchFn, lei) {
  const got = await fetchJson(fetchFn, gleifRecordUrl(lei), GLEIF_USER_AGENT);
  if (got.status !== 'ok') return got;
  const record = got.data?.data;
  if (!record?.attributes?.entity) return { status: 'upstream_error', url: got.url, detail: 'unexpected_shape' };
  return { ...got, record };
}

async function gleifByName(fetchFn, name) {
  const url = GLEIF_BASE + '?filter%5Bentity.legalName%5D=' + encodeURIComponent(name)
    + '&page%5Bsize%5D=10&page%5Bnumber%5D=1';
  const got = await fetchJson(fetchFn, url, GLEIF_USER_AGENT);
  if (got.status !== 'ok') return got;
  const records = (Array.isArray(got.data?.data) ? got.data.data : [])
    .filter((r) => r?.attributes?.entity?.legalName?.name);
  return { ...got, records };
}


// GLEIF legalName filter is a fuzzy prefix search: "Apple" returns
// Apple Tree etc. and "MICROSOFT CORP" returns nothing, while the full
// legal forms "Apple Inc." / "Microsoft Corporation" rank the entity
// first. Try the name as given, suffix-expanded, and core+Corporation,
// stopping at the first exact (suffix-insensitive) match.
function gleifSearchNames(name) {
  const expanded = String(name)
    .replace(/\bCORP\.?$/i, 'Corporation')
    .replace(/\bINC\.?$/i, 'Inc.')
    .replace(/\bCO\.?$/i, 'Company')
    .replace(/\bLTD\.?$/i, 'Limited');
  const core = coreCompanyName(name);
  const titleCore = core.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
  return [...new Set([name, expanded, titleCore + ' Corporation', titleCore + ' Inc.'])]
    .filter((n) => n && n.length <= 200).slice(0, 3);
}

async function gleifExactByName(fetchFn, name, note) {
  let near = [];
  let upstream = false;
  for (const variant of gleifSearchNames(name)) {
    const got = await gleifByName(fetchFn, variant);
    note('GLEIF', got.status, got.url);
    if (got.status === 'upstream_error') { upstream = true; continue; }
    if (got.status !== 'ok') continue;
    if (!near.length) near = got.records.slice(0, 5).map(gleifSummary);
    const exact = got.records.filter(
      (r) => namesMatch(r.attributes.entity.legalName.name, name)
        || namesMatch(r.attributes.entity.legalName.name, variant));
    if (exact.length) return { exact, near, upstream };
  }
  return { exact: [], near, upstream };
}

function gleifSummary(record) {
  const a = record.attributes || {};
  const e = a.entity || {};
  return {
    lei: record.id || a.lei || null,
    legal_name: e.legalName?.name || null,
    jurisdiction: e.jurisdiction || null,
    country: e.legalAddress?.country || null,
    entity_status: e.status || null,
    registration_status: a.registration?.status || null,
    source_url: record.id ? gleifRecordUrl(record.id) : GLEIF_BASE,
  };
}

function secSummary(entry) {
  return {
    legal_name: entry.title || null,
    ticker: entry.ticker || null,
    cik: entry.cik || null,
    source_url: entry.cik ? secSubmissionsUrl(entry.cik) : SEC_TICKERS_URL,
  };
}

function hostOf(url) {
  try {
    return new URL(/^https?:\/\//i.test(url) ? url : 'https://' + url).hostname
      .toLowerCase().replace(/^www\./, '');
  } catch {
    return null;
  }
}

function sourced(value, source, sourceUrl, fetchedAt) {
  if (value === null || value === undefined || value === ''
    || (Array.isArray(value) && !value.length)) return null;
  return { value, source, source_url: sourceUrl, fetched_at: fetchedAt };
}

function addressValue(addr) {
  if (!addr || typeof addr !== 'object') return null;
  const lines = Array.isArray(addr.addressLines) ? addr.addressLines : [addr.street1, addr.street2];
  const parts = [
    ...lines, addr.city,
    addr.region || addr.stateOrCountry, addr.postalCode || addr.zipCode, addr.country,
  ].filter((p) => typeof p === 'string' && p.trim()).map((p) => p.trim());
  return parts.length ? parts.join(', ') : null;
}

function buildProfile({ sec, gleif, domainEvidence, fetchedAt }) {
  const sub = sec?.submissions || null;
  const secUrl = sec ? secSubmissionsUrl(sec.cik) : null;
  const g = gleif?.attributes || null;
  const ge = g?.entity || null;
  const gleifUrl = gleif?.id ? gleifRecordUrl(gleif.id) : null;
  const leiValue = gleif?.id || g?.lei || sub?.lei || null;
  const website = sub?.website || sub?.investorWebsite || null;
  const fields = {
    legal_name: sourced(sub?.name || ge?.legalName?.name,
      sub?.name ? 'SEC EDGAR' : 'GLEIF', sub?.name ? secUrl : gleifUrl, fetchedAt),
    tickers: sourced(sub?.tickers?.length ? sub.tickers : (sec?.ticker ? [sec.ticker] : null),
      'SEC EDGAR', secUrl, fetchedAt),
    exchanges: sourced(sub?.exchanges, 'SEC EDGAR', secUrl, fetchedAt),
    cik: sourced(sec?.cik || (sub?.cik ? String(sub.cik).padStart(10, '0') : null),
      'SEC EDGAR', secUrl, fetchedAt),
    lei: sourced(leiValue, gleif ? 'GLEIF' : 'SEC EDGAR', gleif ? gleifUrl : secUrl, fetchedAt),
    lei_registration_status: sourced(g?.registration?.status, 'GLEIF', gleifUrl, fetchedAt),
    entity_status: sourced(ge?.status, 'GLEIF', gleifUrl, fetchedAt),
    jurisdiction: sourced(ge?.jurisdiction
      || sub?.stateOfIncorporationDescription || sub?.stateOfIncorporation,
    ge?.jurisdiction ? 'GLEIF' : 'SEC EDGAR', ge?.jurisdiction ? gleifUrl : secUrl, fetchedAt),
    state_of_incorporation: sourced(
      sub?.stateOfIncorporationDescription || sub?.stateOfIncorporation,
      'SEC EDGAR', secUrl, fetchedAt),
    headquarters_address: sourced(
      addressValue(ge?.headquartersAddress) || addressValue(sub?.addresses?.business),
      ge?.headquartersAddress ? 'GLEIF' : 'SEC EDGAR',
      ge?.headquartersAddress ? gleifUrl : secUrl, fetchedAt),
    legal_address: sourced(addressValue(ge?.legalAddress), 'GLEIF', gleifUrl, fetchedAt),
    sic: sourced(sub?.sic ? String(sub.sic) : null, 'SEC EDGAR', secUrl, fetchedAt),
    industry: sourced(sub?.sicDescription, 'SEC EDGAR', secUrl, fetchedAt),
    entity_category: sourced(sub?.category || ge?.category,
      sub?.category ? 'SEC EDGAR' : 'GLEIF', sub?.category ? secUrl : gleifUrl, fetchedAt),
    fiscal_year_end: sourced(sub?.fiscalYearEnd, 'SEC EDGAR', secUrl, fetchedAt),
    incorporation_date: sourced(ge?.creationDate, 'GLEIF', gleifUrl, fetchedAt),
    lei_initial_registration_date: sourced(g?.registration?.initialRegistrationDate, 'GLEIF', gleifUrl, fetchedAt),
    lei_last_update_date: sourced(g?.registration?.lastUpdateDate, 'GLEIF', gleifUrl, fetchedAt),
    lei_next_renewal_date: sourced(g?.registration?.nextRenewalDate, 'GLEIF', gleifUrl, fetchedAt),
    former_names: sourced(
      Array.isArray(sub?.formerNames) && sub.formerNames.length
        ? sub.formerNames.map((f) => f?.name).filter(Boolean) : null,
      'SEC EDGAR', secUrl, fetchedAt),
    website: website
      ? sourced(website, 'SEC EDGAR', secUrl, fetchedAt)
      : (domainEvidence
        ? sourced('https://' + domainEvidence.domain + '/', 'company homepage', domainEvidence.source_url, fetchedAt)
        : null),
  };
  const recent = sub?.filings?.recent || {};
  const forms = Array.isArray(recent.form) ? recent.form : [];
  const latestFilings = forms.slice(0, 5).map((form, i) => ({
    form,
    filing_date: recent.filingDate?.[i] || null,
    report_date: recent.reportDate?.[i] || null,
    accession_number: recent.accessionNumber?.[i] || null,
    source: 'SEC EDGAR',
    source_url: secUrl,
    fetched_at: fetchedAt,
  })).filter((f) => f.form && f.filing_date);
  const latestByForm = {};
  for (const wanted of ['10-K', '10-Q', '8-K', '20-F', '40-F', '6-K']) {
    const idx = forms.indexOf(wanted);
    if (idx >= 0 && recent.filingDate?.[idx]) {
      latestByForm[wanted] = {
        filing_date: recent.filingDate[idx],
        accession_number: recent.accessionNumber?.[idx] || null,
        source: 'SEC EDGAR', source_url: secUrl, fetched_at: fetchedAt,
      };
    }
  }
  return { fields, latest_filings: latestFilings, latest_filing_by_form: latestByForm };
}

export async function companyProfile(fetchFn, input, { now = Date.now() } = {}) {
  const cacheKey = JSON.stringify(input);
  const hit = resultCache.get(cacheKey);
  if (hit && now - hit.at < RESULT_CACHE_TTL_MS) return { ...hit.result, cached: true };
  const fetchedAt = new Date(now).toISOString();
  const sourcesChecked = [];
  const note = (source, status, url) => sourcesChecked.push({
    source, status, source_url: url, fetched_at: fetchedAt,
  });
  const basis = [];
  let domainEvidence = null;
  let queryName = input.company_name;

  // Domain-only (or domain as corroboration): read the public homepage
  // name (JSON-LD Organization / og:site_name) through the robots-aware,
  // SSRF-guarded fetcher. A blocked/failed homepage is evidence, not a
  // guess: without another identifier the lookup then honestly fails.
  if (input.domain && !queryName && !input.ticker && !input.lei) {
    const page = await fetchPublicHtml(fetchFn, 'https://' + input.domain + '/');
    if (page.ok) {
      const parsed = parseHomepage(page.html || '', page.final_url, input.domain);
      const homepageName = parsed.json_ld_organization?.name || parsed.site_name || null;
      note('company homepage', homepageName ? 'name_extracted' : 'no_name_found', page.final_url);
      if (homepageName) {
        queryName = homepageName;
        domainEvidence = { domain: input.domain, homepage_name: homepageName, source_url: page.final_url };
        basis.push('domain_homepage_name');
      }
    } else {
      note('company homepage', page.error || 'fetch_failed', 'https://' + input.domain + '/');
    }
  } else if (input.domain) {
    domainEvidence = { domain: input.domain, homepage_name: null, source_url: 'https://' + input.domain + '/' };
  }

  let secEntry = null;
  let secCandidates = [];
  let gleifRecord = null;
  let gleifCandidates = [];
  let gleifNear = [];
  let upstreamError = false;

  if (input.lei) {
    const got = await gleifByLei(fetchFn, input.lei);
    note('GLEIF', got.status, got.url);
    if (got.status === 'ok') { gleifRecord = got.record; basis.push('lei_exact'); }
    else if (got.status === 'upstream_error') upstreamError = true;
    if (!queryName && gleifRecord) queryName = gleifRecord.attributes.entity.legalName.name;
  }
  if (input.ticker || queryName) {
    const tickers = await secTickers(fetchFn, now);
    note('SEC EDGAR company tickers', tickers.status, tickers.url);
    if (tickers.status === 'ok') {
      if (input.ticker) {
        secEntry = tickers.entries.find((e) => e.ticker === input.ticker) || null;
        if (secEntry) basis.push('ticker_exact');
      }
      if (!secEntry && queryName) {
        const exact = tickers.entries.filter((e) => namesMatch(e.title, queryName));
        // Several tickers can share one CIK (share classes): dedupe by CIK.
        const byCik = new Map();
        for (const e of exact) if (!byCik.has(e.cik)) byCik.set(e.cik, e);
        secCandidates = [...byCik.values()];
        if (secCandidates.length === 1) { secEntry = secCandidates[0]; basis.push('sec_name_exact'); }
      }
    } else if (tickers.status === 'upstream_error') upstreamError = true;
  }
  if (!gleifRecord && queryName) {
    const found = await gleifExactByName(fetchFn, queryName, note);
    gleifNear = found.near;
    gleifCandidates = found.exact;
    if (found.upstream) upstreamError = true;
    if (gleifCandidates.length === 1) { gleifRecord = gleifCandidates[0]; basis.push('gleif_name_exact'); }
  }

  // Cross-link the registries through identifiers they publish about
  // each other, and use them to disambiguate same-name candidates.
  let sec = null;
  const loadSec = async (entry) => {
    const got = await secSubmissions(fetchFn, entry.cik);
    note('SEC EDGAR submissions', got.status, got.url);
    if (got.status === 'upstream_error') upstreamError = true;
    return got.status === 'ok' ? { ...entry, submissions: got.submissions } : null;
  };
  if (secEntry) sec = await loadSec(secEntry);
  if (!sec && secCandidates.length > 1) {
    const wantedLei = gleifRecord?.id || input.lei || null;
    const loaded = [];
    for (const candidate of secCandidates.slice(0, 5)) {
      const one = await loadSec(candidate);
      if (one) loaded.push(one);
    }
    const byLei = wantedLei
      ? loaded.filter((c) => (c.submissions.lei || '').toUpperCase() === wantedLei) : [];
    const byDomain = input.domain
      ? loaded.filter((c) => hostOf(c.submissions.website || '') === input.domain) : [];
    if (byLei.length === 1) { sec = byLei[0]; basis.push('lei_cross_match'); }
    else if (byDomain.length === 1) { sec = byDomain[0]; basis.push('domain_website_match'); }
    else if (loaded.length) secCandidates = loaded;
  }
  if (sec && !gleifRecord && sec.submissions.lei) {
    const got = await gleifByLei(fetchFn, String(sec.submissions.lei).toUpperCase());
    note('GLEIF', got.status, got.url);
    if (got.status === 'ok') { gleifRecord = got.record; basis.push('sec_published_lei'); }
    else if (got.status === 'upstream_error') upstreamError = true;
  }
  if (sec && !gleifRecord && !sec.submissions.lei) {
    // SEC submissions often publish no LEI; search GLEIF by the filer's
    // legal name (exact suffix-insensitive match only).
    const found = await gleifExactByName(fetchFn, sec.submissions.name || sec.title, note);
    if (found.upstream) upstreamError = true;
    if (found.exact.length === 1) { gleifRecord = found.exact[0]; basis.push('gleif_sec_legal_name_exact'); }
    else if (found.exact.length > 1) gleifCandidates = found.exact;
  }
  if (!sec && gleifRecord && !input.ticker) {
    // GLEIF-only so far: one more SEC attempt by the registry legal name.
    const legalName = gleifRecord.attributes.entity.legalName.name;
    if (!queryName || !namesMatch(legalName, queryName)) {
      const tickers = await secTickers(fetchFn, now);
      if (tickers.status === 'ok') {
        const exact = tickers.entries.filter((e) => namesMatch(e.title, legalName));
        const byCik = new Map();
        for (const e of exact) if (!byCik.has(e.cik)) byCik.set(e.cik, e);
        if (byCik.size === 1) {
          sec = await loadSec([...byCik.values()][0]);
          if (sec) basis.push('gleif_legal_name_sec_match');
        }
      }
    }
  }

  const finish = (result) => {
    if (result.ok) resultCache.set(cacheKey, { at: now, result });
    return result;
  };

  // Identifier conflicts are ambiguous, never silently merged.
  const secLei = (sec?.submissions?.lei || '').toUpperCase() || null;
  if (sec && gleifRecord && secLei && gleifRecord.id !== secLei
    && (input.lei || input.ticker)) {
    return finish({
      ok: false, found: false, status: 'ambiguous', error: 'COMPANY_AMBIGUOUS', charged: false,
      input, candidates: [secSummary(sec), gleifSummary(gleifRecord)],
      sources_checked: sourcesChecked, fetched_at: fetchedAt,
      message: 'The ticker/LEI identifiers resolve to different registry entities (SEC publishes LEI '
        + secLei + ' for this filer). Send one identifier, or the exact legal name. Nothing was charged.',
    });
  }
  if (sec && gleifRecord && secLei && gleifRecord.id !== secLei) {
    // Name-only match where the registries disagree on LEI: keep the SEC
    // filer and its published LEI, drop the unrelated GLEIF record.
    gleifRecord = null;
    basis.push('gleif_record_dropped_lei_mismatch');
    if (secLei) {
      const got = await gleifByLei(fetchFn, secLei);
      note('GLEIF', got.status, got.url);
      if (got.status === 'ok') { gleifRecord = got.record; basis.push('sec_published_lei'); }
    }
  }

  if (!sec && !gleifRecord) {
    const candidates = [
      ...secCandidates.slice(0, 5).map(secSummary),
      ...gleifCandidates.slice(0, 5).map(gleifSummary),
    ];
    if (candidates.length > 1 || (secCandidates.length > 1 || gleifCandidates.length > 1)) {
      return finish({
        ok: false, found: false, status: 'ambiguous', error: 'COMPANY_AMBIGUOUS', charged: false,
        input, candidates, sources_checked: sourcesChecked, fetched_at: fetchedAt,
        message: 'Several registry entities match this name exactly. Re-send with ticker, LEI, or domain to disambiguate. Nothing was charged.',
      });
    }
    if (upstreamError) {
      return finish({
        ok: false, found: false, status: 'upstream_error', error: 'UPSTREAM_UNAVAILABLE', charged: false,
        input, candidates: gleifNear, sources_checked: sourcesChecked, fetched_at: fetchedAt,
        message: 'A public registry could not be reached, so absence cannot be claimed honestly. Retry later; nothing was charged.',
      });
    }
    return finish({
      ok: false, found: false, status: 'not_found', error: 'COMPANY_NOT_FOUND', charged: false,
      input, candidates: gleifNear, sources_checked: sourcesChecked, fetched_at: fetchedAt,
      message: 'No exact SEC EDGAR or GLEIF LEI match. Coverage is strongest for US-listed and LEI-registered companies; private companies without an LEI are not in these registries. Near GLEIF names (not exact matches) are listed as candidates. Nothing was charged and no data was invented.',
    });
  }

  // Domain corroboration: a domain-only lookup whose registry website
  // points elsewhere is ambiguous, not a confident profile.
  if (input.domain && !input.company_name && !input.ticker && !input.lei
    && sec?.submissions?.website && hostOf(sec.submissions.website) !== input.domain) {
    return finish({
      ok: false, found: false, status: 'ambiguous', error: 'COMPANY_AMBIGUOUS', charged: false,
      input, candidates: [secSummary(sec)], sources_checked: sourcesChecked, fetched_at: fetchedAt,
      message: 'The homepage name matches an SEC filer whose published website is '
        + sec.submissions.website + ', not ' + input.domain
        + '. Re-send with company_name/ticker/LEI to confirm. Nothing was charged.',
    });
  }

  const profile = buildProfile({ sec, gleif: gleifRecord, domainEvidence, fetchedAt });
  let wikidata = null;
  const legalName = profile.fields.legal_name?.value || queryName;
  if (legalName) {
    try {
      wikidata = await fetchWikidataProfile(legalName, { fetchImpl: fetchFn });
      note('Wikidata', wikidata ? 'exact_label_match' : 'no_unique_match', 'https://www.wikidata.org/w/api.php');
    } catch {
      note('Wikidata', 'upstream_error', 'https://www.wikidata.org/w/api.php');
      wikidata = null;
    }
  }
  return finish({
    ok: true,
    found: true,
    status: 'found',
    input,
    match: {
      basis,
      confidence: basis.some((b) => b.endsWith('_exact') || b.includes('cross_match')
        || b.includes('published_lei') || b.includes('website_match'))
        ? 'exact_identifier_or_registry_name' : 'exact_registry_name',
      sec_matched: Boolean(sec),
      gleif_matched: Boolean(gleifRecord),
    },
    profile: profile.fields,
    latest_filings: profile.latest_filings,
    latest_filing_by_form: profile.latest_filing_by_form,
    wikidata,
    sources_checked: sourcesChecked,
    fetched_at: fetchedAt,
    note: 'Public registries only: SEC EDGAR submissions and GLEIF LEI records, each field source-linked with fetched_at; null fields are not published by the source, never invented. Headquarters/legal address is company-level registry data; no personal data. The Wikidata block, when present, is source-attributed and explicitly unverified. Coverage is strongest for US-listed and LEI-registered companies.',
  });
}

export function truncateCompanyProfileResult(result) {
  if (!result.found) {
    return {
      found: false,
      status: result.status,
      candidates: (result.candidates || []).slice(0, 3),
      fetched_at: result.fetched_at,
      note: 'Free preview: honest ' + result.status + ' with candidates. Nothing was charged. The paid company_profile operation (0.004 USDC/company) returns the full source-linked profile when a unique registry match exists; not-found and ambiguous reads are never charged.',
    };
  }
  const pick = (key) => result.profile[key]?.value ?? null;
  return {
    found: true,
    status: 'found',
    legal_name: pick('legal_name'),
    tickers: pick('tickers'),
    cik: pick('cik'),
    lei: pick('lei'),
    lei_registration_status: pick('lei_registration_status'),
    jurisdiction: pick('jurisdiction'),
    industry: pick('industry'),
    website: pick('website'),
    latest_filing: result.latest_filings[0] || null,
    sources_checked: result.sources_checked,
    fetched_at: result.fetched_at,
    note: 'Free preview: identity fields only. The paid company_profile operation (0.004 USDC/company) adds every field with source URL + fetched_at, headquarters/legal address, SIC, incorporation/registration dates, former names, latest filings by form, and the unverified Wikidata block.',
  };
}
