// domainavail.js — Atlas domain availability check + alternatives.
//
// Standalone ESM module, no dependencies. Runs on Cloudflare Workers and
// Node 22+. The caller injects fetch (fetchFn) so tests can mock RDAP and
// the Worker can pass the global fetch.
//
// Availability source: RDAP via https://rdap.org/domain/<domain>, which
// redirects to the authoritative RDAP server for the TLD.
//   404          -> likely_available (no RDAP record)
//   200          -> registered (registration/expiration events, EPP status,
//                   registrar and nameserver count parsed when present)
//   anything else / network error / timeout -> unknown
// If every check is unknown the call fails honestly with
// { ok:false, charged:false, error:'RDAP_UNAVAILABLE' } — the caller must
// not charge for a result that contains no information.
//
// .sa / .ae / .eg may have no RDAP service in the rdap.org bootstrap, in
// which case rdap.org itself answers 404. That 404 means "no RDAP service",
// not "domain free", so for those TLDs a 404 that was not redirected to an
// authoritative server is reported as unknown, never as available.

export const ALLOWED_TLDS = [
  'com', 'net', 'org', 'io', 'ai', 'co', 'dev', 'app',
  'xyz', 'me', 'store', 'online', 'tech', 'sa', 'ae', 'eg',
];
export const DEFAULT_TLDS = ['com', 'net', 'org', 'ai', 'dev', 'app'];
export const MAX_CHECKS = 12;
export const MAX_DOMAINS_INPUT = 10;
export const MAX_TLDS_INPUT = 8;
export const RDAP_TIMEOUT_MS = 8000;
export const CONCURRENCY = 4;

export const DOMAIN_AVAIL_LIMITS =
  'RDAP has no record = likely available; name may still be reserved, ' +
  'premium-priced or restricted by registry. Availability is not a ' +
  'registration guarantee and ATLAS is not a registrar.';

// TLDs with no RDAP service in the IANA bootstrap (checked 2027-01-02):
// a 404 for these never proves availability.
const NO_RDAP_TLDS = new Set(['sa', 'ae', 'eg', 'io', 'co', 'me']);

// Authoritative RDAP bases from the IANA bootstrap (data.iana.org/rdap/
// dns.json). rdap.org itself answers 403 to automated clients, so known
// TLDs go straight to the registry; others fall back to rdap.org.
const RDAP_BASES = {
  com: 'https://rdap.verisign.com/com/v1/',
  net: 'https://rdap.verisign.com/net/v1/',
  org: 'https://rdap.publicinterestregistry.org/rdap/',
  ai: 'https://rdap.identitydigital.services/rdap/',
  dev: 'https://pubapi.registry.google/rdap/',
  app: 'https://pubapi.registry.google/rdap/',
  xyz: 'https://rdap.centralnic.com/xyz/',
  store: 'https://rdap.radix.host/rdap/',
  online: 'https://rdap.radix.host/rdap/',
  tech: 'https://rdap.radix.host/rdap/',
};

// Second-level labels that form a registrable suffix under a ccTLD,
// e.g. example.com.sa, example.co.uk.
const SLD_LABELS = new Set([
  'com', 'net', 'org', 'co', 'ac', 'gov', 'edu', 'sch', 'mil',
  'info', 'biz', 'name', 'me',
]);

const LABEL_RE = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/;

function invalid(message) {
  return { ok: false, error: 'INVALID_INPUT', message };
}

function isValidLabel(label) {
  return (
    typeof label === 'string' &&
    label.length >= 1 &&
    label.length <= 63 &&
    LABEL_RE.test(label)
  );
}

// Reduce a pasted URL / host to its registrable domain, or return null.
// Strips scheme, userinfo, www./subdomains, port, path, query and hash.
function normalizeDomain(raw) {
  if (typeof raw !== 'string') return null;
  let s = raw.trim().toLowerCase();
  if (!s || s.length > 2048 || /\s/.test(s)) return null;

  s = s.replace(/^[a-z][a-z0-9+.-]*:\/\//, ''); // scheme://
  const at = s.lastIndexOf('@');
  const slash = s.indexOf('/');
  if (at !== -1 && (slash === -1 || at < slash)) s = s.slice(at + 1); // userinfo@
  s = s.split(/[/?#]/)[0]; // path / query / hash
  s = s.split(':')[0]; // port
  if (s.endsWith('.')) s = s.slice(0, -1); // FQDN root dot
  if (!s || s.length > 253) return null;

  const labels = s.split('.');
  if (labels.length < 2) return null;
  if (!labels.every(isValidLabel)) return null;

  // TLD must be alphabetic (>= 2 chars) or a punycode label; this also
  // rejects bare IP addresses.
  const tld = labels[labels.length - 1];
  if (!(/^[a-z]{2,63}$/.test(tld) || /^xn--[a-z0-9-]{2,59}$/.test(tld))) {
    return null;
  }

  // Keep only the registrable domain: last 3 labels for example.com.sa /
  // example.co.uk shapes, otherwise last 2. This drops www. and any other
  // subdomain, which RDAP cannot answer for.
  let keep = 2;
  if (
    labels.length >= 3 &&
    tld.length === 2 &&
    SLD_LABELS.has(labels[labels.length - 2])
  ) {
    keep = 3;
  }
  const domain = labels.slice(-keep).join('.');
  return domain.length <= 253 ? domain : null;
}

function normalizeName(raw) {
  if (typeof raw !== 'string') return null;
  const name = raw.trim().toLowerCase();
  return isValidLabel(name) ? name : null;
}

function validateTlds(raw) {
  if (raw === undefined) return { ok: true, tlds: null }; // caller defaults
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_TLDS_INPUT) {
    return invalid(`tlds must be an array of 1-${MAX_TLDS_INPUT} TLDs`);
  }
  const tlds = [];
  for (const item of raw) {
    if (typeof item !== 'string') return invalid('each tld must be a string');
    const tld = item.trim().toLowerCase().replace(/^\./, '');
    if (!ALLOWED_TLDS.includes(tld)) {
      return invalid(`tld not allowed: ${item} (allowed: ${ALLOWED_TLDS.join(', ')})`);
    }
    if (!tlds.includes(tld)) tlds.push(tld);
  }
  return { ok: true, tlds };
}

/**
 * Validate a request body. Exactly one of:
 *   { domain: 'example.com' }   (URL pastes are stripped to the domain)
 *   { name: 'mybrand' }         (candidates are generated)
 *   { domains: ['a.com', ...] } (up to 10, checked as given)
 * Optional: { tlds: ['com', 'io', ...] } (max 8, from ALLOWED_TLDS).
 *
 * Returns { ok:true, value:{ mode, domain?|name?|domains?, tlds } }
 * or      { ok:false, error:'INVALID_INPUT', message }.
 */
export function validateDomainAvailInput(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return invalid('body must be an object with domain, name, or domains');
  }

  const present = ['domain', 'name', 'domains'].filter(
    (key) => body[key] !== undefined && body[key] !== null && body[key] !== '',
  );
  if (present.length === 0) {
    return invalid('provide one of: domain, name, domains');
  }
  if (present.length > 1) {
    return invalid(`provide only one of domain, name, domains (got ${present.join(', ')})`);
  }

  const tldsCheck = validateTlds(body.tlds);
  if (!tldsCheck.ok) return tldsCheck;
  const tlds = tldsCheck.tlds; // null when not supplied

  const mode = present[0];

  if (mode === 'domain') {
    const domain = normalizeDomain(body.domain);
    if (!domain) {
      return invalid(
        'domain must be a registrable domain like example.com ' +
          '(labels: a-z, 0-9, hyphen; 1-63 chars; no leading/trailing hyphen)',
      );
    }
    return {
      ok: true,
      input: { mode, domain, tlds: tlds ?? [...DEFAULT_TLDS] },
    };
  }

  if (mode === 'name') {
    const name = normalizeName(body.name);
    if (!name) {
      return invalid(
        'name must be a single label (a-z, 0-9, hyphen; 1-63 chars; ' +
          'no leading/trailing hyphen, no dots or spaces)',
      );
    }
    return {
      ok: true,
      input: { mode, name, tlds: tlds ?? [...DEFAULT_TLDS] },
    };
  }

  // mode === 'domains'
  if (!Array.isArray(body.domains) || body.domains.length === 0) {
    return invalid('domains must be a non-empty array');
  }
  if (body.domains.length > MAX_DOMAINS_INPUT) {
    return invalid(`domains accepts at most ${MAX_DOMAINS_INPUT} domains`);
  }
  const domains = [];
  for (const item of body.domains) {
    const domain = normalizeDomain(item);
    if (!domain) return invalid(`invalid domain in domains: ${String(item)}`);
    if (!domains.includes(domain)) domains.push(domain);
  }
  // tlds do not expand an explicit domains list; they are validated above
  // and echoed only when supplied.
  return { ok: true, input: { mode, domains, tlds: tlds ?? [] } };
}

function variantDomains(label) {
  return [`get${label}`, `try${label}`, `${label}hq`, `${label}app`]
    .filter(isValidLabel)
    .map((variant) => `${variant}.com`);
}

function dedupeCap(candidates, cap = MAX_CHECKS) {
  const seen = new Set();
  const out = [];
  for (const candidate of candidates) {
    if (seen.has(candidate)) continue;
    seen.add(candidate);
    out.push(candidate);
    if (out.length >= cap) break;
  }
  return out;
}

// Bounded-concurrency map that preserves input order.
async function mapPool(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await fn(items[index]);
    }
  }
  const workers = Array.from(
    { length: Math.min(limit, items.length) },
    () => worker(),
  );
  await Promise.all(workers);
  return results;
}

async function fetchWithTimeout(fetchFn, url, options) {
  const controller =
    typeof AbortController !== 'undefined' ? new AbortController() : null;
  let timedOut = false;
  let timer = null;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      timedOut = true;
      if (controller) controller.abort();
      const err = new Error(`RDAP request timed out after ${RDAP_TIMEOUT_MS}ms`);
      err.name = 'TimeoutError';
      reject(err);
    }, RDAP_TIMEOUT_MS);
  });
  try {
    return await Promise.race([
      Promise.resolve().then(() =>
        fetchFn(url, {
          ...options,
          ...(controller ? { signal: controller.signal } : {}),
        }),
      ),
      timeout,
    ]);
  } catch (err) {
    if (timedOut && err && err.name !== 'TimeoutError') {
      const timeoutErr = new Error(
        `RDAP request timed out after ${RDAP_TIMEOUT_MS}ms`,
      );
      timeoutErr.name = 'TimeoutError';
      throw timeoutErr;
    }
    throw err;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function findRegistrarName(entities, depth = 0) {
  if (!Array.isArray(entities) || depth > 4) return undefined;
  for (const entity of entities) {
    if (!entity || typeof entity !== 'object') continue;
    const roles = Array.isArray(entity.roles) ? entity.roles : [];
    if (roles.includes('registrar') && Array.isArray(entity.vcardArray)) {
      const fields = entity.vcardArray[1];
      if (Array.isArray(fields)) {
        for (const field of fields) {
          if (
            Array.isArray(field) &&
            field[0] === 'fn' &&
            typeof field[3] === 'string' &&
            field[3].trim()
          ) {
            return field[3].trim();
          }
        }
      }
    }
    const nested = findRegistrarName(entity.entities, depth + 1);
    if (nested) return nested;
  }
  return undefined;
}

async function parseRegistered(domain, response) {
  const entry = { domain, status: 'registered' };
  let data = null;
  try {
    if (response && typeof response.json === 'function') {
      data = await response.json();
    }
  } catch {
    data = null; // 200 still means registered; details are best-effort.
  }
  if (!data || typeof data !== 'object') return entry;

  if (Array.isArray(data.events)) {
    for (const event of data.events) {
      if (!event || typeof event.eventDate !== 'string') continue;
      if (event.eventAction === 'registration' && !entry.registered_at) {
        entry.registered_at = event.eventDate;
      } else if (event.eventAction === 'expiration' && !entry.expires_at) {
        entry.expires_at = event.eventDate;
      }
    }
  }
  if (Array.isArray(data.status)) {
    const epp = data.status.filter((s) => typeof s === 'string');
    if (epp.length) entry.epp_status = epp;
  }
  const registrar = findRegistrarName(data.entities);
  if (registrar) entry.registrar = registrar;
  if (Array.isArray(data.nameservers)) {
    entry.nameservers_count = data.nameservers.length;
  }
  return entry;
}

async function checkDomain(fetchFn, domain) {
  const tld = domain.split('.').pop();
  const base = RDAP_BASES[tld];
  const url = base
    ? `${base}domain/${encodeURIComponent(domain)}`
    : `https://rdap.org/domain/${encodeURIComponent(domain)}`;
  let response;
  try {
    response = await fetchWithTimeout(fetchFn, url, {
      headers: { accept: 'application/rdap+json, application/json', 'user-agent': 'ATLAS-Verify/1.0 (+https://atlas-worker.hosamhosaam5.workers.dev/llms.txt)' },
      redirect: 'follow',
    });
  } catch (err) {
    const isTimeout =
      err && (err.name === 'TimeoutError' || err.name === 'AbortError');
    return {
      domain,
      status: 'unknown',
      error: isTimeout ? 'RDAP_TIMEOUT' : 'RDAP_FETCH_FAILED',
    };
  }

  const status = response && typeof response.status === 'number'
    ? response.status
    : null;

  if (status === 200) return parseRegistered(domain, response);

  if (status === 404) {
    if (NO_RDAP_TLDS.has(tld)) {
      // A 404 served by rdap.org itself (no redirect to an authoritative
      // server) means the TLD may have no RDAP service — not that the
      // domain is free. Only a 404 from an authoritative host counts.
      let finalHost = null;
      try {
        if (response.url) finalHost = new URL(response.url).hostname;
      } catch {
        finalHost = null;
      }
      if (!finalHost || finalHost === 'rdap.org') {
        return { domain, status: 'unknown', error: 'RDAP_NOT_AVAILABLE_FOR_TLD' };
      }
    }
    return { domain, status: 'likely_available' };
  }

  return {
    domain,
    status: 'unknown',
    error: status === null ? 'RDAP_FETCH_FAILED' : `RDAP_HTTP_${status}`,
  };
}

function buildResult(query, checked, primaryDomain) {
  const available = checked
    .filter((entry) => entry.status === 'likely_available')
    .map((entry) => entry.domain);
  const taken = checked
    .filter((entry) => entry.status === 'registered')
    .map((entry) => entry.domain);
  const unknown = checked
    .filter((entry) => entry.status === 'unknown')
    .map((entry) => entry.domain);
  // Alternatives are the likely-available candidates other than the exact
  // domain the user asked about (in name/domains mode, all of them).
  const alternatives = primaryDomain
    ? available.filter((domain) => domain !== primaryDomain)
    : [...available];

  if (checked.length > 0 && unknown.length === checked.length) {
    return {
      ok: false,
      charged: false,
      error: 'RDAP_UNAVAILABLE',
      query,
      checked,
      available,
      alternatives,
      taken,
      unknown,
      limits: DOMAIN_AVAIL_LIMITS,
    };
  }
  return {
    ok: true,
    query,
    checked,
    available,
    alternatives,
    taken,
    unknown,
    limits: DOMAIN_AVAIL_LIMITS,
  };
}

/**
 * Run the availability check.
 *
 * fetchFn: fetch-compatible function (injected for tests / Worker fetch).
 * input:   raw request body, the { ok, value } from
 *          validateDomainAvailInput, or its value directly.
 *
 * Candidate generation (total checks capped at MAX_CHECKS, concurrency 4):
 *   name mode:    name across tlds + get/try/<name>hq/<name>app .com variants
 *   domain mode:  the domain + same label across the other tlds; variants
 *                 are added only when the domain itself is registered
 *   domains mode: exactly the listed domains
 *
 * Resolves to the result object described in buildResult, or
 * { ok:false, charged:false, error:'INVALID_INPUT'|'RDAP_UNAVAILABLE', ... }.
 * Never throws for RDAP/network failures.
 */
export async function domainAvail(fetchFn, input) {
  let value;
  if (input && typeof input === 'object' && input.ok === true && input.input) {
    value = input.input;
  } else if (input && typeof input === 'object' && typeof input.mode === 'string') {
    // A bare validated value: re-validate through the raw-body path.
    const body =
      input.mode === 'domain'
        ? { domain: input.domain, tlds: input.tlds?.length ? input.tlds : undefined }
        : input.mode === 'name'
          ? { name: input.name, tlds: input.tlds?.length ? input.tlds : undefined }
          : { domains: input.domains, tlds: input.tlds?.length ? input.tlds : undefined };
    const check = validateDomainAvailInput(body);
    if (!check.ok) return { ...check, charged: false };
    value = check.input;
  } else {
    const check = validateDomainAvailInput(input);
    if (!check.ok) return { ...check, charged: false };
    value = check.input;
  }

  const query =
    value.mode === 'domain'
      ? { mode: 'domain', domain: value.domain, tlds: [...value.tlds] }
      : value.mode === 'name'
        ? { mode: 'name', name: value.name, tlds: [...value.tlds] }
        : { mode: 'domains', domains: [...value.domains] };

  if (typeof fetchFn !== 'function') {
    const candidates =
      value.mode === 'domains' ? value.domains : [value.domain ?? `${value.name}.com`];
    return buildResult(
      query,
      candidates.map((domain) => ({
        domain,
        status: 'unknown',
        error: 'RDAP_FETCH_FAILED',
      })),
      value.mode === 'domain' ? value.domain : null,
    );
  }

  if (value.mode === 'domains') {
    const checked = await mapPool(value.domains, CONCURRENCY, (domain) =>
      checkDomain(fetchFn, domain),
    );
    return buildResult(query, checked, null);
  }

  if (value.mode === 'name') {
    const candidates = dedupeCap([
      ...value.tlds.map((tld) => `${value.name}.${tld}`),
      ...variantDomains(value.name),
    ]);
    const checked = await mapPool(candidates, CONCURRENCY, (domain) =>
      checkDomain(fetchFn, domain),
    );
    return buildResult(query, checked, null);
  }

  // domain mode
  const label = value.domain.split('.')[0];
  const ownSuffix = value.domain.slice(label.length + 1);
  const firstBatch = dedupeCap([
    value.domain,
    ...value.tlds
      .filter((tld) => tld !== ownSuffix)
      .map((tld) => `${label}.${tld}`),
  ]);
  let checked = await mapPool(firstBatch, CONCURRENCY, (domain) =>
    checkDomain(fetchFn, domain),
  );

  const primary = checked.find((entry) => entry.domain === value.domain);
  if (primary && primary.status === 'registered' && checked.length < MAX_CHECKS) {
    const already = new Set(checked.map((entry) => entry.domain));
    const variants = variantDomains(label)
      .filter((domain) => !already.has(domain))
      .slice(0, MAX_CHECKS - checked.length);
    if (variants.length) {
      const variantResults = await mapPool(variants, CONCURRENCY, (domain) =>
        checkDomain(fetchFn, domain),
      );
      checked = [...checked, ...variantResults];
    }
  }
  return buildResult(query, checked, value.domain);
}

/**
 * Free-preview truncation: query, the full likely-available list, the
 * first 4 checked entries, and a preview note carrying the RDAP limits.
 */
export function truncateDomainAvailResult(result) {
  if (!result || typeof result !== 'object' || result.ok !== true) {
    return {
      ok: false,
      charged: false,
      error: (result && result.error) || 'RDAP_UNAVAILABLE',
      query: (result && result.query) ?? null,
      available: [],
      checked: [],
      preview_note:
        'Preview unavailable: the availability check did not complete, ' +
        'so nothing was charged.',
    };
  }
  const checked = Array.isArray(result.checked) ? result.checked : [];
  const shown = checked.slice(0, 4).map((entry) => ({ ...entry }));
  return {
    ok: true,
    query: result.query,
    available: Array.isArray(result.available) ? [...result.available] : [],
    checked: shown,
    preview_note:
      `Preview: showing ${shown.length} of ${checked.length} checked ` +
      'domains and all likely-available names. Full result includes ' +
      'registration details for every checked domain. ' +
      DOMAIN_AVAIL_LIMITS,
  };
}
