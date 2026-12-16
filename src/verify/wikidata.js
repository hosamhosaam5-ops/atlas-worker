// ATLAS Verify — Wikidata source-attribution layer.
//
// Merged 2026-12-16 from the founder's data-enrich-qa-agent repository
// (src/wikidata.js at 5b579e3) so ATLAS has one home. Only the
// deterministic Wikidata engine moved. Deliberately NOT moved:
//   * the Workers AI fallback profile (model output can hallucinate
//     CEO/industry facts; ATLAS never guesses),
//   * RapidAPI proxy-secret authentication and the open CORS policy
//     (ATLAS paid operations are x402-gated),
//   * CEO email (never sourced, never generated — the field does not
//     exist in this module's output),
//   * CEO LinkedIn URL (P6634): a personal-profile link is personal
//     data we do not need to sell; excluded on privacy grounds even
//     though Wikidata publishes it. CEO name + industry only.
//
// Honesty contract: this is source attribution, not verification. A
// block is returned only for ONE exact-label (NFKC, case-insensitive)
// organization match in English Wikidata search; every field carries
// its QID, property id, reference URLs (P854, max 5) and retrieval
// time, and the block is always marked
// verification_status: 'source_attributed_unverified',
// is_verified: false. match_confidence describes the exact-label
// name match only — it says nothing about whether the underlying
// Wikidata statements are true or current. No unique match => null.
// Upstream failure throws; the caller degrades to a null block and
// never fails a paid call over this optional layer.

const WIKIDATA_API = 'https://www.wikidata.org/w/api.php';
const USER_AGENT = 'ATLAS-Verify/1.0 (source attribution; https://github.com/hosamhosaam5-ops/atlas-worker)';
const ORGANIZATION_DESCRIPTION = /company|corporation|business|enterprise|organization|organisation|manufacturer|multinational|firm|retailer|airline|bank|brand|conglomerate|publisher|telecommunications|software house|research lab/i;
const WIKIDATA_TIMEOUT_MS = 5000;
const WIKIDATA_MAX_BYTES = 1_000_000;

export const WIKIDATA_MAX_COMPANY_NAME_LENGTH = 200;

function normalizeLabel(value) {
  return String(value || '').normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('en-US');
}

function statementValue(statement) {
  const snak = statement?.mainsnak;
  if (snak?.snaktype !== 'value') return null;
  return snak?.datavalue?.value ?? null;
}

function entityIdFromStatement(statement) {
  const value = statementValue(statement);
  return value && typeof value === 'object' && /^Q\d+$/.test(String(value.id || '')) ? value.id : null;
}

function firstUsableStatement(statements) {
  if (!Array.isArray(statements)) return null;
  const candidates = statements
    .filter((statement) => entityIdFromStatement(statement) || typeof statementValue(statement) === 'string')
    .filter((statement) => statement?.rank !== 'deprecated');
  return candidates.find((statement) => statement?.rank === 'preferred') || candidates[0] || null;
}

function referenceUrls(statement) {
  const urls = [];
  for (const reference of statement?.references || []) {
    for (const snak of reference?.snaks?.P854 || []) {
      const value = snak?.datavalue?.value;
      if (typeof value === 'string' && /^https:\/\//i.test(value)) urls.push(value);
    }
  }
  return [...new Set(urls)].slice(0, 5);
}

function entityLabel(entity) {
  const label = entity?.labels?.en?.value;
  return typeof label === 'string' && label.trim() ? label.trim() : null;
}

async function requestWikidata(params, fetchImpl) {
  const url = new URL(WIKIDATA_API);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  const response = await fetchImpl(url.toString(), {
    method: 'GET',
    headers: {
      accept: 'application/json',
      'user-agent': USER_AGENT,
    },
    signal: AbortSignal.timeout(WIKIDATA_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error('Wikidata HTTP ' + response.status);
  const contentType = response.headers?.get?.('content-type') || '';
  if (contentType && !contentType.toLowerCase().includes('json')) {
    throw new Error('Wikidata returned a non-JSON response');
  }
  const text = await response.text();
  if (text.length > WIKIDATA_MAX_BYTES) throw new Error('Wikidata response exceeded the size limit');
  const data = JSON.parse(text);
  if (data?.error) throw new Error('Wikidata reported an API error');
  return data;
}

function sourcedField({ value, entityId, propertyId = null, valueEntityId = null, statement = null, retrievedAt }) {
  return {
    value,
    source: 'Wikidata',
    source_url: 'https://www.wikidata.org/wiki/' + entityId,
    entity_id: entityId,
    property_id: propertyId,
    value_entity_id: valueEntityId,
    reference_urls: referenceUrls(statement),
    retrieved_at: retrievedAt,
  };
}

/**
 * Return a source-attributed profile only for one exact-label
 * organization match, or null when no unique match exists. Throws on
 * upstream failure (timeout, HTTP error, oversized/non-JSON body) so
 * the caller can degrade to a null block. All returned facts remain
 * explicitly unverified; the caller must preserve that marking and
 * must never let this block override homepage/RDAP fields.
 */
export async function fetchWikidataProfile(companyName, {
  fetchImpl = globalThis.fetch,
  now = () => new Date().toISOString(),
} = {}) {
  if (typeof companyName !== 'string' || !companyName.trim()
    || companyName.trim().length > WIKIDATA_MAX_COMPANY_NAME_LENGTH) {
    throw new TypeError('companyName must be a non-empty string of at most 200 characters');
  }
  if (typeof fetchImpl !== 'function') throw new TypeError('fetch implementation is unavailable');

  const queriedName = companyName.trim();
  const retrievedAt = now();
  const searched = await requestWikidata({
    action: 'wbsearchentities',
    search: queriedName,
    language: 'en',
    format: 'json',
    limit: '5',
    type: 'item',
  }, fetchImpl);

  const exactOrganizations = (Array.isArray(searched?.search) ? searched.search : [])
    .filter((item) => normalizeLabel(item?.label) === normalizeLabel(queriedName))
    .filter((item) => /^Q\d+$/.test(String(item?.id || '')))
    .filter((item) => ORGANIZATION_DESCRIPTION.test(String(item?.description || '')));

  if (exactOrganizations.length !== 1) return null;

  const match = exactOrganizations[0];
  const entityId = match.id;
  const entityData = await requestWikidata({
    action: 'wbgetentities',
    ids: entityId,
    props: 'labels|descriptions|claims',
    languages: 'en',
    format: 'json',
  }, fetchImpl);
  const companyEntity = entityData?.entities?.[entityId];
  if (!companyEntity || companyEntity?.missing !== undefined) return null;

  const ceoStatement = firstUsableStatement(companyEntity.claims?.P169);
  const industryStatement = firstUsableStatement(companyEntity.claims?.P452);
  const ceoId = entityIdFromStatement(ceoStatement);
  const industryId = entityIdFromStatement(industryStatement);
  const relatedIds = [...new Set([ceoId, industryId].filter(Boolean))];
  let relatedEntities = {};
  if (relatedIds.length) {
    const relatedData = await requestWikidata({
      action: 'wbgetentities',
      ids: relatedIds.join('|'),
      props: 'labels',
      languages: 'en',
      format: 'json',
    }, fetchImpl);
    relatedEntities = relatedData?.entities || {};
  }

  const ceoName = ceoId ? entityLabel(relatedEntities[ceoId]) : null;
  const industry = industryId ? entityLabel(relatedEntities[industryId]) : null;
  const matchedLabel = entityLabel(companyEntity) || match.label;

  const fields = {
    ceo_name: ceoName ? sourcedField({
      value: ceoName, entityId, propertyId: 'P169', valueEntityId: ceoId,
      statement: ceoStatement, retrievedAt,
    }) : null,
    industry: industry ? sourcedField({
      value: industry, entityId, propertyId: 'P452', valueEntityId: industryId,
      statement: industryStatement, retrievedAt,
    }) : null,
  };

  const sources = [{
    field: 'company_match',
    ...sourcedField({ value: matchedLabel, entityId, retrievedAt }),
  }];
  if (fields.ceo_name) sources.push({ field: 'ceo_name', ...fields.ceo_name });
  if (fields.industry) sources.push({ field: 'industry', ...fields.industry });

  return {
    queried_name: queriedName,
    matched_entity: {
      id: entityId,
      label: matchedLabel,
      description: companyEntity?.descriptions?.en?.value || match.description || null,
      url: 'https://www.wikidata.org/wiki/' + entityId,
    },
    verification_status: 'source_attributed_unverified',
    is_verified: false,
    // Exact-label name match only — not a truth/accuracy confidence.
    match_confidence: 'exact_label_match_only',
    fields,
    sources,
    retrieved_at: retrievedAt,
  };
}
