// Pure matching logic for the OpenStreetMap pass (scripts/verify-osm.mjs): decides from Nominatim
// search results whether an OSM object is the sight. No network and no file access here, so
// scripts/test/verify-osm.test.mjs replays recorded Nominatim responses.
//
// An OSM object confirms a sight only when all of these hold:
//  1. one of its names (name, name:en, int_name, official_name, alt_name) names the sight under the
//     same rules as the Wikipedia pass (namesMatch in match.mjs: word overlap, kind words, namesakes);
//  2. its OSM kind (key=value) is one this category of sight can be (a beach is natural=beach, not
//     the suburb place=suburb of the same name; never a bus stop, a station or a car park);
//  3. it is not the city itself, nor a suburb or town standing in for a sight inside it (the
//     audit's settlementStandIn rule, fed with the OSM place type);
//  4. it lies within 90 km of the city centre (the dataset's own rule);
//  5. its point lies within the same class tolerance as the Wikipedia pass (400 m single site,
//     1 km area, 3 km large area), with the class set by the OSM kind only when the object is the
//     sight itself (samePlace), and mainland China points shifted east like GCJ-02 are flagged.
// Anything else stays "unconfirmed" with the reason. The record cites the OSM object URL.

import { distanceM, looksLikeGcj02, namesMatch, samePlace, settlementStandIn, toleranceClass, tokens, TOLERANCE_M } from './match.mjs';

// OSM kinds (key -> values, or '*' for any value) each dataset category can be.
const ANY = '*';
export const KINDS_FOR = Object.freeze({
  museum: { tourism: ['museum', 'gallery', 'attraction'], amenity: ['arts_centre'], building: ANY, historic: ANY },
  temple: { amenity: ['place_of_worship', 'monastery'], building: ANY, historic: ANY, tourism: ['attraction'], landuse: ['religious'] },
  landmark: { historic: ANY, tourism: ['attraction', 'viewpoint', 'artwork', 'museum'], building: ANY, man_made: ANY, amenity: ['place_of_worship', 'theatre', 'fountain'], leisure: ['park', 'garden'], place: ['square'], highway: ['pedestrian', 'footway'] },
  market: { amenity: ['marketplace'], building: ['retail', 'market', 'commercial', 'yes'], shop: ANY, landuse: ['retail', 'commercial'], place: ['square'], highway: ANY },
  beach: { natural: ['beach'], leisure: ['beach_resort'], highway: ['pedestrian', 'footway'] }, // a boardwalk
  nature: { natural: ANY, water: ANY, leisure: ['park', 'nature_reserve', 'garden'], boundary: ['national_park', 'protected_area'], landuse: ['forest', 'meadow', 'farmland', 'grass'], tourism: ['attraction', 'viewpoint'], place: ['island', 'islet'], highway: ['path', 'footway', 'track'], route: ['hiking'] },
  viewpoint: { tourism: ['viewpoint', 'attraction'], natural: ['peak', 'hill', 'ridge'], aerialway: ANY, highway: ['path', 'footway', 'track'], man_made: ['tower'], leisure: ['park'], route: ['hiking'] },
  neighborhood: { place: ['neighbourhood', 'quarter', 'suburb', 'locality', 'square', 'village', 'town', 'hamlet'], highway: ANY, historic: ['district', 'city_wall', 'citywalls'], boundary: ['administrative'], landuse: ['residential'] },
  food: { amenity: ['restaurant', 'cafe', 'bar', 'pub', 'fast_food', 'food_court', 'marketplace'], shop: ANY, craft: ['winery'], building: ANY, tourism: ['attraction'], highway: ANY }, // a food street
  nightlife: { amenity: ['bar', 'pub', 'nightclub', 'restaurant', 'cafe'], highway: ANY, tourism: ['attraction'] },
  experience: { tourism: ['attraction', 'theme_park', 'zoo', 'viewpoint'], amenity: ['theatre', 'arts_centre'], leisure: ANY, natural: ANY, water: ANY, place: ['island', 'islet'] },
});

// Never a sight, whatever its name: transport stops and stations, car parks, postcodes, offices, lodging.
const NEVER = [
  ['highway', 'bus_stop'], ['highway', 'platform'], ['public_transport', ANY], ['railway', ANY], ['amenity', 'parking'],
  ['amenity', 'bus_station'], ['amenity', 'ferry_terminal'], ['amenity', 'taxi'], ['boundary', 'postal_code'], ['place', 'house'],
  ['place', 'postcode'], ['office', ANY], ['tourism', 'hotel'], ['tourism', 'hostel'], ['tourism', 'guest_house'],
  ['tourism', 'apartment'], ['tourism', 'information'], ['aeroway', ANY],
];

const has = (table, key, value) => {
  const v = table[key];
  return v === ANY || (Array.isArray(v) && v.includes(value));
};

/** True when an OSM object of this kind (Nominatim's category = key, type = value) can be this category of sight. */
export function kindFits(category, key, value) {
  if (NEVER.some(([k, v]) => k === key && (v === ANY || v === value))) return false;
  return has(KINDS_FOR[category] || {}, key, value);
}

/** Every name an OSM object carries that could be the sight's (alt_name may hold several, split on ";"). */
export function osmNames(result) {
  const nd = result.namedetails || {};
  const names = [result.name, nd.name, nd['name:en'], nd.int_name, nd.official_name, nd['official_name:en'], nd['alt_name:en'], ...String(nd.alt_name || '').split(';')];
  return [...new Set(names.map((n) => String(n || '').trim()).filter(Boolean))];
}

/** The page-style label settlementStandIn and toleranceClass read: OSM place types are settlement kinds. */
export function osmKindLabel(key, value) {
  const v = String(value).replace(/_/g, ' ');
  if (key === 'place' && v === 'neighbourhood') return 'neighbourhood';
  if (key === 'place' || (key === 'natural' && ['bay', 'strait'].includes(v))) return v;
  if (key === 'boundary' && v === 'national park') return 'national park';
  return `${key.replace(/_/g, ' ')} ${v}`;
}

export const osmUrl = (r) => `https://www.openstreetmap.org/${r.osm_type}/${r.osm_id}`;

const round4 = (x) => Math.round(x * 1e4) / 1e4;
const fmtDist = (m) => (m < 1000 ? `${Math.round(m / 5) * 5} m` : `${(m / 1000).toFixed(1)} km`);

/**
 * Picks the OSM object that is the sight, if any.
 * evidence: { poi, dest: { name, lat, lon, countryCode }, retrieved: 'YYYY-MM-DD', results: [Nominatim jsonv2 results], queries?: [q],
 *             rejected?: ['node/123', ...] (OSM objects a person found are not the sight) }
 * Returns { status: 'confirmed' | 'review' | 'unconfirmed', reason, candidate?, distance?, tolerance?, entry }.
 */
export function decideOsm(evidence) {
  const { poi, dest, retrieved } = evidence;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(retrieved))) throw new Error(`decideOsm: retrieved date missing for ${poi.id}`);
  const seen = new Map();
  for (const r of evidence.results || []) if (r?.osm_type && !seen.has(`${r.osm_type}/${r.osm_id}`)) seen.set(`${r.osm_type}/${r.osm_id}`, r);
  const named = [];
  const turnedDown = [];
  for (const r of seen.values()) {
    const key = r.category;
    const value = r.type;
    const lat = Number(r.lat);
    const lon = Number(r.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    if ((evidence.rejected || []).includes(`${r.osm_type}/${r.osm_id}`)) continue; // a person found this object is not the sight
    const name = osmNames(r).find((n) => namesMatch(poi.name, n, dest.name));
    if (!name) continue;
    const label = `'${name}' (${key}=${value})`;
    if (!kindFits(poi.category, key, value)) {
      turnedDown.push(`${label}: not a kind of ${poi.category}`);
      continue;
    }
    if (tokens(name).join(' ') === tokens(dest.name).join(' ')) {
      turnedDown.push(`${label}: the city itself`);
      continue;
    }
    const kind = osmKindLabel(key, value);
    if (settlementStandIn(poi, { title: name, wikidata: { p31: [kind] } }, dest.name)) {
      turnedDown.push(`${label}: the ${kind} around the sight, not the sight`);
      continue;
    }
    const fromCentre = distanceM(dest.lat, dest.lon, lat, lon);
    if (fromCentre > 90000) {
      turnedDown.push(`${label}: ${fmtDist(fromCentre)} from the city centre`);
      continue;
    }
    const same = samePlace(poi.name, name, dest.name, { parts: false });
    const cls = toleranceClass(poi, same ? name : '', same ? [kind] : []);
    const distance = distanceM(poi.lat, poi.lon, lat, lon);
    named.push({ r, name, key, value, lat, lon, distance, cls, tolerance: TOLERANCE_M[cls] });
  }
  const inside = (x) => (x.distance <= x.tolerance ? 0 : 1);
  named.sort((x, y) => inside(x) - inside(y) || x.distance / x.tolerance - y.distance / y.tolerance);
  const q = (evidence.queries || []).map((s) => `"${s}"`).join(', ');
  const best = named[0];
  if (!best) {
    const why = turnedDown.length ? `; turned down: ${turnedDown.slice(0, 3).join('; ')}` : '';
    return {
      status: 'unconfirmed',
      reason: 'no-name-match',
      entry: { id: poi.id, checked: retrieved, status: 'unconfirmed', source: '', note: `OpenStreetMap (Nominatim search ${q || 'by name and city'}) found no object that names this sight with a matching kind${why}.` },
    };
  }
  const { r, name, key, value, lat, lon, distance, cls, tolerance } = best;
  const url = osmUrl(r);
  const wd = r.extratags?.wikidata ? `; OSM wikidata tag ${r.extratags.wikidata}` : '';
  const primary = r.namedetails?.name || r.name || name;
  const says = `OpenStreetMap ${r.osm_type} ${r.osm_id} '${primary}'${primary === name ? '' : ` (also named '${name}')`} (${key}=${value}) gives ${round4(lat)}, ${round4(lon)}, about ${fmtDist(distance)} from the file point${wd}`;
  if (looksLikeGcj02(dest.countryCode, poi, { lat, lon })) {
    return { status: 'review', reason: 'gcj02', candidate: r, distance, tolerance, entry: { id: poi.id, checked: retrieved, status: 'unconfirmed', source: '', note: `${says}; the file point sits east of the OSM point by an offset that matches the GCJ-02 shift. Value left unchanged; needs review.` } };
  }
  if (distance <= tolerance) {
    return {
      status: 'confirmed', reason: 'within-tolerance', candidate: r, distance, tolerance,
      entry: { id: poi.id, checked: retrieved, status: 'confirmed', source: url, note: `${says}; within the ${fmtDist(tolerance)} tolerance for ${cls === 'point' ? 'a single site' : cls === 'area' ? 'an area' : 'a large area (town, island, park, mountain)'}. Data (c) OpenStreetMap contributors, ODbL.` },
    };
  }
  return { status: 'review', reason: 'outside-tolerance', candidate: r, distance, tolerance, entry: { id: poi.id, checked: retrieved, status: 'unconfirmed', source: '', note: `${says}; outside the ${fmtDist(tolerance)} tolerance. Value left unchanged; needs review.` } };
}

/** The Nominatim queries for a sight: its name with the city, then each part of a compound or bracketed name. */
export function osmQueries(poi, dest, extra = []) {
  const name = String(poi.name);
  const m = name.match(/^(.*?)\s*\(([^)]*)\)\s*$/);
  const parts = m ? [m[1], m[2]] : [];
  return [...new Set([...extra, name, ...parts].map((n) => `${n}, ${dest.name}`))].slice(0, 3);
}
