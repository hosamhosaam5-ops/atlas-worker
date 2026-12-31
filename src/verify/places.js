// ATLAS Places Search (2025 top-10 gap #7): local places from public
// OpenStreetMap data via Nominatim (area geocode) + Overpass (POI
// query), both public no-key APIs with declared User-Agent. Coverage
// is whatever OSM mappers recorded; absence is not proof a place does
// not exist. Failed upstream reads never charged.

const UA = 'ATLAS-Places/1.0 (atlas.data.support@gmail.com)';

export const PLACE_CATEGORIES = Object.freeze({
  restaurant: '["amenity"="restaurant"]',
  cafe: '["amenity"="cafe"]',
  fast_food: '["amenity"="fast_food"]',
  pharmacy: '["amenity"="pharmacy"]',
  hospital: '["amenity"="hospital"]',
  school: '["amenity"="school"]',
  hotel: '["tourism"="hotel"]',
  supermarket: '["shop"="supermarket"]',
  bakery: '["shop"="bakery"]',
  gym: '["leisure"="fitness_centre"]',
  bank: '["amenity"="bank"]',
  fuel: '["amenity"="fuel"]',
});

export function validatePlacesInput(body) {
  const fail = (error, detail = {}) => ({ ok: false, error, ...detail });
  if (!body || typeof body !== 'object' || Array.isArray(body)) return fail('INVALID_JSON_BODY');
  const extra = Object.keys(body).filter((k) => !['category', 'area', 'lat', 'lon', 'radius_m', 'limit'].includes(k));
  if (extra.length) return fail('UNKNOWN_FIELDS', { fields: extra, message: 'Send {category, area} or {category, lat, lon, radius_m}. Not charged.' });
  if (!PLACE_CATEGORIES[body.category]) {
    return fail('INVALID_CATEGORY', { message: 'category must be one of ' + Object.keys(PLACE_CATEGORIES).join(', ') + '. Not charged.' });
  }
  const hasArea = typeof body.area === 'string' && body.area.trim().length >= 2 && body.area.length <= 120;
  const hasCoords = Number.isFinite(body.lat) && Number.isFinite(body.lon)
    && Math.abs(body.lat) <= 90 && Math.abs(body.lon) <= 180;
  if (!hasArea && !hasCoords) return fail('AREA_OR_COORDS_REQUIRED', { message: 'Send area (e.g. "Riyadh") or lat/lon. Not charged.' });
  const radius = body.radius_m === undefined ? 3000 : body.radius_m;
  if (!Number.isFinite(radius) || radius < 100 || radius > 20000) return fail('INVALID_RADIUS', { message: 'radius_m must be 100-20000. Not charged.' });
  const limit = body.limit === undefined ? 20 : body.limit;
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) return fail('INVALID_LIMIT', { message: 'limit must be an integer 1-50. Not charged.' });
  return { ok: true, input: { category: body.category, area: hasArea ? body.area.trim() : null, lat: hasCoords ? body.lat : null, lon: hasCoords ? body.lon : null, radius_m: radius, limit } };
}

export async function placesSearch(fetchFn, input) {
  try {
    let { lat, lon } = input;
    let areaLabel = input.area;
    if (lat === null) {
      const geoUrl = 'https://nominatim.openstreetmap.org/search?format=json&limit=1&q=' + encodeURIComponent(input.area);
      const geoRes = await fetchFn(geoUrl, { headers: { 'user-agent': UA, accept: 'application/json' }, signal: AbortSignal.timeout(8000) });
      if (!geoRes.ok) throw new Error('NOMINATIM_HTTP_' + geoRes.status);
      const geo = await geoRes.json();
      if (!Array.isArray(geo) || !geo.length) {
        return { ok: false, error: 'AREA_NOT_FOUND', charged: false, message: 'OpenStreetMap could not geocode that area. Nothing was charged.' };
      }
      lat = Number(geo[0].lat); lon = Number(geo[0].lon);
      areaLabel = geo[0].display_name || input.area;
    }
    const filter = PLACE_CATEGORIES[input.category];
    const query = '[out:json][timeout:20];(node' + filter + '(around:' + input.radius_m + ',' + lat + ',' + lon + ');way' + filter + '(around:' + input.radius_m + ',' + lat + ',' + lon + '););out center ' + input.limit + ';';
    const res = await fetchFn('https://overpass-api.de/api/interpreter', {
      method: 'POST',
      headers: { 'user-agent': UA, 'content-type': 'application/x-www-form-urlencoded' },
      body: 'data=' + encodeURIComponent(query),
      signal: AbortSignal.timeout(25000),
    });
    if (!res.ok) throw new Error('OVERPASS_HTTP_' + res.status);
    const data = await res.json();
    const places = (data.elements || []).slice(0, input.limit).map((el) => {
      const t = el.tags || {};
      const address = [t['addr:street'], t['addr:housenumber'], t['addr:city']].filter(Boolean).join(' ') || null;
      return {
        name: t.name || t['name:en'] || null,
        category: input.category,
        lat: el.lat ?? el.center?.lat ?? null,
        lon: el.lon ?? el.center?.lon ?? null,
        address,
        opening_hours: t.opening_hours || null,
        website: t.website || t['contact:website'] || null,
        cuisine: t.cuisine || null,
        osm_url: 'https://www.openstreetmap.org/' + el.type + '/' + el.id,
      };
    });
    return {
      ok: true, category: input.category, area: areaLabel,
      center: { lat, lon }, radius_m: input.radius_m,
      result_count: places.length, places,
      attribution: 'Data (c) OpenStreetMap contributors, ODbL',
      note: 'Public OpenStreetMap data only. Coverage depends on local mapping; missing places/hours are unknown, never invented. Inputs are not stored.',
    };
  } catch (e) {
    return { ok: false, error: 'UPSTREAM_UNAVAILABLE', charged: false, message: 'OpenStreetMap services did not answer (' + String(e?.message || e).slice(0, 80) + '). Nothing was charged.' };
  }
}

export function truncatePlacesResult(result) {
  if (!result.ok) return result;
  return {
    ok: true, category: result.category, area: result.area,
    result_count: result.result_count, places: result.places.slice(0, 5),
    attribution: result.attribution,
    note: 'Free preview: first 5 places. The paid places_search operation (0.003 USDC/query) returns up to 50 with address/hours/website where mapped.',
  };
}
