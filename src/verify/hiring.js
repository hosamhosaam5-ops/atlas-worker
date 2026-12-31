// ATLAS Hiring Signals (cycle 122 product #1, founder-approved
// 2026-12-31): open-role signals from PUBLIC ATS job-board APIs only
// (Greenhouse boards API, Lever postings API, Ashby posting API).
// No scraping, no login, no personal data. Every fact carries its
// source URL; a company with no public board on these three ATS
// returns an honest not_found, never invented roles.

const ATS = Object.freeze(['greenhouse', 'lever', 'ashby']);
const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
const MAX_BYTES = 16 * 1024 * 1024;
const CACHE_TTL_MS = 60 * 60 * 1000;
const cache = new Map();

export function validateHiringInput(body) {
  const fail = (error, detail = {}) => ({ ok: false, error, ...detail });
  if (!body || typeof body !== 'object' || Array.isArray(body)) return fail('INVALID_JSON_BODY');
  const extra = Object.keys(body).filter((k) => !['company', 'domain', 'ats'].includes(k));
  if (extra.length) return fail('UNKNOWN_FIELDS', { fields: extra, message: 'Send {company:"board-slug"} or {domain:"acme.com"}, optional ats: greenhouse|lever|ashby. Not charged.' });
  if (body.ats !== undefined && !ATS.includes(body.ats)) {
    return fail('ATS_INVALID', { message: 'ats must be greenhouse, lever, or ashby. Not charged.' });
  }
  let slug = null;
  let derivedFrom = null;
  if (typeof body.company === 'string' && body.company.trim()) {
    slug = body.company.trim().toLowerCase();
    derivedFrom = 'company';
  } else if (typeof body.domain === 'string' && body.domain.trim()) {
    const domain = body.domain.trim().toLowerCase().replace(/^https?:\/\//, '').split('/')[0].replace(/^www\./, '');
    if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(domain)) {
      return fail('INVALID_DOMAIN_SYNTAX', { message: 'Not charged: domain is not a syntactically valid public domain name.' });
    }
    slug = domain.split('.')[0];
    derivedFrom = 'domain';
  }
  if (!slug) return fail('COMPANY_OR_DOMAIN_REQUIRED', { message: 'Send {company:"board-slug"} or {domain:"acme.com"}. Not charged.' });
  if (!SLUG_RE.test(slug)) {
    return fail('INVALID_BOARD_SLUG', { message: 'Not charged: board slug must be lowercase letters, digits, and hyphens (max 64 chars).' });
  }
  return { ok: true, input: { slug, ats: body.ats || null, derived_from: derivedFrom } };
}

function boardUrl(ats, slug) {
  if (ats === 'greenhouse') return 'https://boards-api.greenhouse.io/v1/boards/' + slug + '/jobs';
  if (ats === 'lever') return 'https://api.lever.co/v0/postings/' + slug + '?mode=json';
  return 'https://api.ashbyhq.com/posting-api/job-board/' + slug;
}
function boardPageUrl(ats, slug) {
  if (ats === 'greenhouse') return 'https://job-boards.greenhouse.io/' + slug;
  if (ats === 'lever') return 'https://jobs.lever.co/' + slug;
  return 'https://jobs.ashbyhq.com/' + slug;
}

const SENIORITY = [
  ['executive', /\b(chief|vp|vice president|head of|director)\b/i],
  ['senior', /\b(senior|sr\.?|staff|principal|lead|manager)\b/i],
  ['entry', /\b(intern|junior|jr\.?|associate|entry|graduate|trainee)\b/i],
];
function seniorityOf(title) {
  for (const [label, re] of SENIORITY) if (re.test(title)) return label;
  return 'mid_or_unspecified';
}
const FUNCTIONS = [
  ['engineering', /\b(engineer|developer|software|data|machine learning|ml|ai|infrastructure|security|devops|sre|qa|architect)\b/i],
  ['sales', /\b(sales|account executive|account manager|business development|revenue)\b/i],
  ['marketing', /\b(marketing|growth|brand|content|seo|demand gen)\b/i],
  ['product', /\b(product manager|product lead|program manager|project manager)\b/i],
  ['design', /\b(designer|design|ux|ui)\b/i],
  ['finance', /\b(finance|accounting|accountant|treasury|tax|audit|risk|compliance|legal|counsel)\b/i],
  ['people', /\b(recruit|people|human resources|hr|talent)\b/i],
  ['support', /\b(support|customer success|customer experience|operations|ops)\b/i],
];
function functionOf(title) {
  for (const [label, re] of FUNCTIONS) if (re.test(title)) return label;
  return 'other';
}
const isRemoteText = (s) => /\bremote\b/i.test(String(s || ''));

function normalize(ats, data) {
  const raw = ats === 'lever' ? (Array.isArray(data) ? data : null) : (Array.isArray(data?.jobs) ? data.jobs : null);
  if (!raw) return null;
  return raw.map((j) => {
    if (ats === 'greenhouse') {
      const location = j.location?.name || null;
      return {
        title: String(j.title || '').slice(0, 200),
        department: j.departments?.[0]?.name || null,
        location, remote: isRemoteText(location),
        url: j.absolute_url || null,
        posted_at: j.first_published || j.updated_at || null,
      };
    }
    if (ats === 'lever') {
      const location = j.categories?.location || null;
      return {
        title: String(j.text || '').slice(0, 200),
        department: j.categories?.department || j.categories?.team || null,
        location,
        remote: j.workplaceType === 'remote' || isRemoteText(location),
        url: j.hostedUrl || null,
        posted_at: j.createdAt ? new Date(j.createdAt).toISOString() : null,
      };
    }
    return {
      title: String(j.title || '').slice(0, 200),
      department: j.department || j.team || null,
      location: j.location || null,
      remote: j.isRemote === true || j.workplaceType === 'Remote' || isRemoteText(j.location),
      url: j.jobUrl || j.applyUrl || null,
      posted_at: j.publishedAt || null,
    };
  }).filter((r) => r.title);
}

async function fetchBoard(fetchFn, ats, slug) {
  const url = boardUrl(ats, slug);
  let res;
  try {
    res = await fetchFn(url, {
      headers: { accept: 'application/json', 'user-agent': 'ATLAS-hiring-signals/1.0 (+https://atlas-worker.hosamhosaam5.workers.dev/offer)' },
      signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(8000) : undefined,
    });
  } catch {
    return { ats, status: 'upstream_error', source_url: url };
  }
  if (res.status === 404) return { ats, status: 'not_found', source_url: url };
  if (!res.ok) return { ats, status: 'upstream_error', http_status: res.status, source_url: url };
  let text;
  try { text = await res.text(); } catch { return { ats, status: 'upstream_error', source_url: url }; }
  if (text.length > MAX_BYTES) return { ats, status: 'too_large', source_url: url };
  let data;
  try { data = JSON.parse(text); } catch { return { ats, status: 'upstream_error', source_url: url }; }
  const roles = normalize(ats, data);
  if (!roles) return { ats, status: 'upstream_error', source_url: url };
  return { ats, status: 'found', roles, source_url: url };
}

function countBy(items, keyFn) {
  const counts = {};
  for (const item of items) {
    const key = keyFn(item);
    if (key) counts[key] = (counts[key] || 0) + 1;
  }
  return Object.fromEntries(Object.entries(counts).sort((a, b) => b[1] - a[1]));
}

export async function hiringSignals(fetchFn, input, { now = Date.now() } = {}) {
  const cacheKey = (input.ats || 'any') + ':' + input.slug;
  const hit = cache.get(cacheKey);
  if (hit && now - hit.at < CACHE_TTL_MS) return { ...hit.result, cached: true };

  const tried = [];
  let found = null;
  for (const ats of input.ats ? [input.ats] : ATS) {
    const board = await fetchBoard(fetchFn, ats, input.slug);
    tried.push({ ats, status: board.status, source_url: board.source_url });
    if (board.status === 'found') { found = board; break; }
  }
  const fetchedAt = new Date(now).toISOString();
  let result;
  if (!found) {
    result = {
      found: false,
      company_slug: input.slug,
      derived_from: input.derived_from,
      boards_checked: tried,
      fetched_at: fetchedAt,
      note: 'No public Greenhouse, Lever, or Ashby board found for this slug. That does not mean the company is not hiring — it may use another ATS or a different board slug. No data was invented.',
    };
  } else {
    const roles = found.roles;
    const dated = roles.filter((r) => r.posted_at && !Number.isNaN(Date.parse(r.posted_at)));
    const within = (days) => dated.filter((r) => now - Date.parse(r.posted_at) <= days * 86400000).length;
    const newest = [...roles]
      .sort((a, b) => Date.parse(b.posted_at || 0) - Date.parse(a.posted_at || 0))
      .slice(0, 20);
    const remoteCount = roles.filter((r) => r.remote).length;
    const last30 = within(30);
    result = {
      found: true,
      company_slug: input.slug,
      derived_from: input.derived_from,
      ats: found.ats,
      board_url: boardPageUrl(found.ats, input.slug),
      source_url: found.source_url,
      boards_checked: tried,
      fetched_at: fetchedAt,
      open_roles: roles.length,
      departments: countBy(roles, (r) => r.department),
      function_mix: countBy(roles, (r) => functionOf(r.title)),
      seniority_mix: countBy(roles, (r) => seniorityOf(r.title)),
      top_locations: Object.fromEntries(Object.entries(countBy(roles, (r) => r.location)).slice(0, 10)),
      remote_roles: remoteCount,
      remote_share: roles.length ? Math.round((remoteCount / roles.length) * 1000) / 1000 : 0,
      posted_last_30d: last30,
      posted_last_90d: within(90),
      hiring_velocity: roles.length === 0 ? 'no_open_roles'
        : last30 >= 10 ? 'high' : last30 >= 3 ? 'moderate' : last30 >= 1 ? 'low' : 'stale_or_undated',
      newest_roles: newest,
      note: 'Public ATS board data only (Greenhouse/Lever/Ashby). posted_at is the board timestamp (Greenhouse first_published, Lever createdAt, Ashby publishedAt). Coverage is limited to companies on these three ATS platforms. A slug can belong to a different company on another ATS; pass ats to pin the platform. function_mix is derived from role titles, departments only when the ATS publishes them.',
    };
  }
  cache.set(cacheKey, { at: now, result });
  return result;
}

export function truncateHiringResult(result) {
  if (!result.found) return result;
  return {
    found: true,
    company_slug: result.company_slug,
    ats: result.ats,
    board_url: result.board_url,
    source_url: result.source_url,
    fetched_at: result.fetched_at,
    open_roles: result.open_roles,
    departments: result.departments,
    function_mix: result.function_mix,
    hiring_velocity: result.hiring_velocity,
    newest_role_titles: result.newest_roles.slice(0, 3).map((r) => r.title),
    note: 'Free preview: counts, departments, velocity, and 3 newest titles. The paid hiring_signals operation (0.004 USDC/company) adds seniority mix, locations, remote share, 30/90-day posting counts, and up to 20 newest roles with URLs.',
  };
}
