// Pure matching logic for the Wikipedia/Wikidata verification pass (scripts/verify-wikidata.mjs).
// No network and no file access here, so scripts/test/verify-match.test.mjs can replay recorded
// evidence. A sight is "confirmed" only when a Wikipedia/Wikidata page (1) names the same place
// and (2) puts it within the tolerance of the file's point; anything else stays "unconfirmed".

const STOP = new Set([
  'the', 'of', 'de', 'del', 'della', 'delle', 'dei', 'di', 'do', 'da', 'dos', 'das', 'la', 'le', 'les', 'el',
  'los', 'las', 'al', 'a', 'an', 'and', 'at', 'in', 'on', 'y', 'e', 'des', 'du', 'von', 'der', 'die', 'den', 'het',
  'to', 'for',
]);

// Words that say what kind of place it is but not which one. A name match resting only on
// these ("Central Market" vs "Central Market Hall") must be near-total to count.
const GENERIC = new Set([
  'museum', 'beach', 'market', 'park', 'church', 'cathedral', 'palace', 'castle', 'temple', 'tower', 'bridge',
  'garden', 'square', 'street', 'road', 'avenue', 'old', 'town', 'city', 'national', 'art', 'gallery', 'house',
  'hill', 'mount', 'mountain', 'island', 'bay', 'fort', 'fortress', 'lake', 'river', 'central', 'grand', 'great',
  'new', 'royal', 'st', 'saint', 'santa', 'san', 'hall', 'monastery', 'mosque', 'bazaar', 'quarter', 'district',
  'center', 'centre', 'plaza', 'place', 'view', 'viewpoint', 'walk', 'trail', 'tour', 'restaurant', 'cafe', 'bar',
  'food', 'fish', 'public', 'modern', 'history', 'historic', 'historical', 'archaeological', 'site', 'ancient',
  'main', 'little', 'big', 'upper', 'lower', 'north', 'south', 'east', 'west', 'harbour', 'harbor', 'port', 'pier',
  'gate', 'wall', 'baths', 'bath', 'spring', 'hot', 'pool', 'gardens', 'botanic', 'botanical', 'zoo', 'stadium',
  'theatre', 'theater', 'library', 'memorial', 'monument', 'statue', 'ruins', 'cemetery', 'chapel', 'basilica',
  'shrine', 'pagoda', 'mausoleum', 'tomb', 'tombs', 'lighthouse', 'promenade', 'boulevard', 'lane', 'alley', 'valley',
  // the same kinds in the local languages of the dataset's cities
  'mercado', 'mercato', 'markt', 'museo', 'museu', 'iglesia', 'igreja', 'chiesa', 'kirche', 'catedral', 'duomo', 'praca',
  'praia', 'playa', 'castillo', 'castello', 'schloss', 'burg', 'palacio', 'palazzo', 'parque', 'jardim', 'jardin',
  'garten', 'convento', 'teatro', 'torre', 'ponte', 'puente', 'porta', 'rua', 'calle', 'avenida', 'platz', 'strasse',
  'bahia', 'isla', 'ilha', 'monte', 'cerro', 'volcan', 'cami', 'camii', 'saray', 'sarayi', 'carsi', 'carsisi', 'kilise',
  'bazar', 'souk', 'medina', 'madrasa', 'masjid', 'mandir', 'mahal', 'qila', 'ghat', 'chowk', 'dargah', 'wat', 'chua',
  'ji', 'jinja', 'dera', 'tera', 'gu', 'dong', 'si', 'sa', 'playhouse', 'hotel', 'school', 'university', 'hospital',
]);

// Kinds of building or institution that make a page a different thing from a district, a hill or
// an island of the same name.
const STRONG_KINDS = new Set([
  'museum', 'club', 'playhouse', 'theatre', 'theater', 'school', 'university', 'hospital', 'station', 'hotel',
  'restaurant', 'church', 'cathedral', 'mosque', 'library', 'stadium', 'airport', 'prison', 'cinema',
]);

/** Lower-case word tokens without accents, punctuation, stop words or a plural "s". */
export function tokens(text) {
  return String(text)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/['’ʻʼ`]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .split(' ')
    .filter((w) => w && !STOP.has(w))
    .map((w) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w));
}

/** A Wikipedia title without its "(qualifier)" and ", Place" suffix. */
export function bareTitle(title) {
  return String(title).replace(/\s*\([^)]*\)\s*$/, '').replace(/,\s*[^,]+$/, '').trim();
}

/**
 * How well a candidate title names the sight: the Dice overlap of their words, ignoring the
 * city's own words (unless that would leave the sight's name empty), and whether any shared
 * word is distinctive (not in GENERIC).
 */
export function nameScore(poiName, title, cityName = '') {
  const city = new Set(tokens(cityName));
  let a = tokens(poiName);
  let b = tokens(bareTitle(title));
  const a2 = a.filter((w) => !city.has(w));
  const b2 = b.filter((w) => !city.has(w));
  if (a2.length && b2.length) {
    a = a2;
    b = b2;
  }
  const setA = new Set(a);
  const setB = new Set(b);
  const shared = [...setA].filter((w) => setB.has(w));
  const dice = setA.size + setB.size ? (2 * shared.length) / (setA.size + setB.size) : 0;
  return { dice, shared, distinctive: shared.some((w) => !GENERIC.has(w)) };
}

/** True when the title names the sight: Dice >= 0.6 with a distinctive shared word, or a near-total generic match. */
export function namesMatch(poiName, title, cityName = '') {
  const s = nameScore(poiName, title, cityName);
  // "Mercado de Coyoacan" is not the borough "Coyoacan": when the sight's name says what kind of
  // place it is and the title names no kind at all, the page is about the place it is named after.
  const kindInName = tokens(poiName).some((w) => GENERIC.has(w));
  const kindInTitle = tokens(bareTitle(title)).some((w) => GENERIC.has(w));
  // And the other way round: "Coconut Grove" (a neighborhood) is not "Coconut Grove Playhouse".
  if (kindInName !== kindInTitle) return false;
  // A title that adds a kind of building the sight's name does not have is another place on the
  // same spot: "Buyukada (Princes' Islands)" is not "Museum of the Princes' Islands".
  const own = new Set(tokens(poiName));
  if (tokens(bareTitle(title)).some((w) => STRONG_KINDS.has(w) && !own.has(w))) return false;
  // Two or more distinctive words the sight's name lacks make it another place that carries the
  // name: "Coconut Grove" is not the "First Coconut Grove Schoolhouse".
  const city = new Set(tokens(cityName));
  if (tokens(bareTitle(title)).filter((w) => !own.has(w) && !city.has(w) && !GENERIC.has(w)).length >= 2) return false;
  return s.distinctive ? s.dice >= 0.6 : s.dice >= 0.85;
}

/** Great-circle distance in metres. */
export function distanceM(lat1, lon1, lat2, lon2) {
  const R = 6371008.8;
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLon = (lon2 - lon1) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

// Tolerances. A point sight (a building, a monument) gets 400 m: Wikipedia puts the point on the
// building or its grounds, large complexes span a few hundred metres, and earlier passes accepted
// up to about 300 m; 400 m still rejects the ~500 m GCJ-02 shift that the Shanghai and Beijing
// checks found. An area (district, street, park, beach, market quarter, hill) gets 1 km, the
// tolerance earlier passes used for areas. A large area (town, village, island, national park,
// mountain, lake, river delta, wine valley) gets 3 km: its Wikipedia point is a centroid or a
// summit and the file point is often the town centre, the pier or the trailhead.
export const TOLERANCE_M = Object.freeze({ point: 400, area: 1000, large: 3000 });

const LARGE_WORDS = /\b(national park|island|islands|isla|ilha|mountains|volcano|lake|delta|valley|wineries|wine|dead sea|lagoon|forest|canyon|reserve)\b/i;
const AREA_WORDS =
  /\b(old town|old city|old quarter|quarter|district|neighbou?rhood|street|road|avenue|boulevard|lane|promenade|walk|seawall|boardwalk|malecon|trail|ridge|hill|mount|mountain|park|gardens?|beach|bay|square|plaza|piazza|market|bazaar|souks?|medina|walls?|murallas|harbou?r|marina|waterfront|village|terraces|steps|cemetery|campus|complex|zoo|islet|lokrum)\b/i;

// What Wikidata says the place is (P31 labels) also sets the class: a town or an island is large
// whatever the dataset calls it.
const LARGE_KINDS = /(?<!old )\b(town|village|suburb|human settlement|locality|island|archipelago|national park|mountain|mountain range|lake|river|valley|wine region|protected area|nature reserve|desert|salt evaporation pond)\b/i;
const AREA_KINDS = /\b(neighbou?rhood|district|quarter|street|road|pedestrian zone|square|plaza|park|garden|beach|market|historic district|old town|medina|promenade|cemetery|zoo|hill|ancient city|walled city|city walls?|campus)\b/i;

/**
 * True when a page title is the sight's own name (same words, ignoring the city, a "(qualifier)" and
 * ", Place"), or with parts: true the name of one part of an "A and B" / "A (B)" sight (paren: false
 * leaves out the bracketed name).
 */
export function samePlace(poiName, title, cityName = '', { paren = true, parts = true } = {}) {
  const city = new Set(tokens(cityName));
  const key = (t) => {
    const all = tokens(t);
    const own = all.filter((w) => !city.has(w));
    return [...new Set(own.length ? own : all)].sort().join(' ');
  };
  const page = key(bareTitle(title));
  const names = parts ? [poiName, ...nameParts(poiName, { paren })] : [poiName, String(poiName).replace(/\s*\([^)]*\)\s*$/, '')];
  return names.some((n) => key(n) === page);
}

/**
 * The parts of a compound sight name: "Plaza de Mayo and Casa Rosada" -> both; "Maungawhau (Mount Eden)"
 * -> both, or only "Maungawhau" with paren: false (the bracket is another name for it, which can also be
 * the name of the suburb around it).
 */
export function nameParts(poiName, { paren = true } = {}) {
  const name = String(poiName);
  const m = name.match(/^(.*?)\s*\(([^)]*)\)\s*$/);
  const parts = m ? (paren ? [m[1], m[2]] : [m[1]]) : [name];
  return parts.flatMap((p) => p.split(/\s+(?:and|&)\s+(?:the\s+)?/i)).map((p) => p.trim()).filter(Boolean);
}

// Wikidata kinds of a populated place or an administrative area (matched on the whole label).
const SETTLEMENT_KIND = /^(?:.*\b)?(suburb|neighbou?rhood(?: of [a-z ]+)?|district|quarter|town|village|city|locality|human settlement|settlement(?: in [a-z ]+)?|ward(?: of [a-z ]+)?|commune(?: of [a-z ]+)?|quarter\/commune of [a-z ]+|kelurahan|municipality|census-designated place|barrio)$/i;
// Wikidata kinds of a body of water.
const WATER_KIND = /^(bay|gulf|sound|strait|sea|inlet|cove|fjord|lagoon)$/i;
// Words in a sight's name that say it is itself a settlement or a part of town.
const SETTLEMENT_WORDS = /\b(town|village|quarter|district|neighbou?rhood|suburb|barrio|old city|medina|bazaar|souk)\b/i;

/**
 * A page about a suburb, neighbourhood or town is not a sight that is something more specific
 * (audit 2026-12-15):
 *  - "Mount Eden" is the Auckland suburb, not the volcano "Maungawhau (Mount Eden)": a settlement page
 *    stands only for a neighbourhood-type sight or one whose name (or one part of it) is the page's name;
 *  - "Palermo, Buenos Aires" is the whole barrio, not its corner "Palermo Soho": a settlement page whose
 *    name is the sight's name minus a distinctive word is the larger place the sight is in.
 */
export function settlementStandIn(poi, c, cityName = '') {
  const kinds = c.wikidata?.p31 || [];
  // A bay or a sound is the water, not the beach on its shore ("English Bay, Vancouver" for "English Bay
  // Beach" put the point 860 m out in the bay): it stands only for a sight that is the water itself.
  if (kinds.length && kinds.every((k) => WATER_KIND.test(String(k))) && !samePlace(poi.name, c.title, cityName, { parts: false })) return true;
  if (!kinds.length || !kinds.every((k) => SETTLEMENT_KIND.test(String(k).toLowerCase()) || /gay village/i.test(k))) return false;
  const same = samePlace(poi.name, c.title, cityName, { paren: false });
  const placeLike = poi.category === 'neighborhood' || SETTLEMENT_WORDS.test(poi.name);
  if (!placeLike && !same) return true;
  if (same || nameParts(poi.name, { paren: false }).length > 1 || /\(/.test(poi.name) || SETTLEMENT_WORDS.test(poi.name)) return false;
  const city = new Set(tokens(cityName));
  const page = new Set(tokens(bareTitle(c.title)));
  const missing = tokens(poi.name).filter((w) => !page.has(w) && !city.has(w));
  return [...page].every((w) => tokens(poi.name).includes(w) || city.has(w)) && missing.some((w) => !GENERIC.has(w));
}

/** Which tolerance a sight gets, from its category, the words in its name and the matched title, and the page's Wikidata kinds. */
export function toleranceClass(poi, title = '', kinds = []) {
  const text = `${poi.name} ${title}`;
  const kind = kinds.join('; ');
  if (LARGE_WORDS.test(text) || LARGE_KINDS.test(kind) || (poi.category === 'nature' && /\b(park|hill|mount|island)\b/i.test(text))) return 'large';
  if (['neighborhood', 'beach', 'nature', 'market'].includes(poi.category) || AREA_WORDS.test(text) || AREA_KINDS.test(kind)) return 'area';
  return 'point';
}

/**
 * Mainland China maps publish GCJ-02, about 500 m east of WGS-84. A point that sits 350-750 m from
 * the source and mostly east of it is a datum error, not a tolerance question.
 */
export function looksLikeGcj02(countryCode, file, source) {
  if (countryCode !== 'CN') return false;
  const d = distanceM(file.lat, file.lon, source.lat, source.lon);
  const east = distanceM(source.lat, source.lon, source.lat, file.lon) * Math.sign(file.lon - source.lon);
  return d >= 350 && d <= 750 && east > 0.6 * d;
}

const round4 = (x) => Math.round(x * 1e4) / 1e4;
const fmtDist = (m) => (m < 1000 ? `${Math.round(m / 5) * 5} m` : `${(m / 1000).toFixed(1)} km`);

/** The page URL a record cites: the Wikipedia article, or the Wikidata item when the point came from Wikidata. */
export function sourceUrl(candidate, point = candidatePoint(candidate)) {
  if (point?.from?.startsWith('Wikidata') && candidate.qid) return `https://www.wikidata.org/wiki/${candidate.qid}`;
  if (candidate.title) return `https://en.wikipedia.org/wiki/${encodeURIComponent(candidate.title.replace(/ /g, '_')).replace(/%2C/g, ',').replace(/%3A/g, ':').replace(/%2F/g, '/')}`;
  return `https://www.wikidata.org/wiki/${candidate.qid}`;
}

/** A Wikidata P625 precision at or above this (about 550 m) is too coarse to confirm a point. */
export const COARSE_DEG = 0.005;

/** Decimal places a coordinate was published with (31.21 -> 2). */
export function decimals(x) {
  const m = String(x).match(/\.(\d+)$/);
  return m ? m[1].length : 0;
}

/** True for a point given to whole arc-minutes (22.2, 114.1167 is 22°12', 114°07'): about +-1 km. */
export function arcMinutePoint(p) {
  const whole = (x) => Math.abs(x * 60 - Math.round(x * 60)) < 0.02;
  return whole(p.lat) && whole(p.lon);
}

/**
 * The point a candidate gives: Wikipedia's primary coordinate, else Wikidata's P625. A Wikipedia
 * point published to 2 decimals or fewer (about +-550 m) gives way to a finer Wikidata point; if
 * there is none, the point is marked lowPrecision and cannot confirm or correct anything.
 */
export function candidatePoint(c) {
  const wd = c.wikidata && Number.isFinite(c.wikidata.lat) && Number.isFinite(c.wikidata.lon) ? c.wikidata : null;
  // 31.2, 35.3625 is 31.2000 with the zeros dropped, so one fine figure is enough; a whole-minute point is coarse.
  // Wikidata also states the precision of P625 in degrees: -36.8412, 174.756 stated to 0.0112 deg (Wynyard
  // Quarter) is a +-1 km point whatever its digits say (audit 2026-12-15).
  const fine = (p) => Math.max(decimals(p.lat), decimals(p.lon)) >= 3 && !arcMinutePoint(p) && !(p.precision >= COARSE_DEG);
  if (Number.isFinite(c.lat) && Number.isFinite(c.lon)) {
    if (fine(c)) return { lat: c.lat, lon: c.lon, from: 'Wikipedia' };
    if (wd && fine(wd)) return { lat: wd.lat, lon: wd.lon, from: 'Wikidata P625' };
    return { lat: c.lat, lon: c.lon, from: 'Wikipedia', lowPrecision: true };
  }
  if (wd) return { lat: wd.lat, lon: wd.lon, from: 'Wikidata P625', lowPrecision: !fine(wd) };
  return null;
}

// Pages about something else that happens to share the name: a metro station called "Palermo",
// a film, a band. They never stand for a sight unless a reviewed alias says so or the sight's own
// name carries the same word.
// Matched on the last word of each Wikidata P31 label ("metro station" -> station), so "human
// settlement" or "prisoner-of-war camp" do not count, and only when every label is such a kind
// (Yad Vashem is a museum as well as a "production team").
const WRONG_KIND = new Set([
  'station', 'album', 'song', 'film', 'novel', 'book', 'band', 'club', 'team', 'human', 'series', 'airline', 'newspaper',
  'magazine', 'game', 'class', 'attack', 'bombing', 'battle', 'incident', 'massacre', 'riot', 'siege', 'shooting',
  'protest', 'election', 'treaty', 'war', 'earthquake', 'fire',
]);
// Descriptions are free text ("held prisoners of war"), so only a few unambiguous words count there.
const WRONG_DESCRIPTION = /\b(metro station|railway station|train station|underground station|album|song|novel|bombing|terrorist attack|massacre)\b/i;

/** True when the page is of a kind that cannot be the sight (by Wikidata P31, or a telling description). */
export function wrongKind(poi, c) {
  const last = (c.wikidata?.p31 || []).map((l) => String(l).toLowerCase().split(/[\s-]+/).pop());
  const kind = last.length && last.every((w) => WRONG_KIND.has(w)) ? last[0] : undefined;
  const word = kind || String(c.description || '').match(WRONG_DESCRIPTION)?.[1].split(' ').pop();
  return Boolean(word) && !new RegExp(`\\b${word}`, 'i').test(poi.name);
}

/**
 * Picks the best candidate for a sight and says what to record.
 * evidence: { poi, dest: { name, lat, lon, countryCode }, retrieved: 'YYYY-MM-DD', alias?: string, rejected?: [titles],
 *             candidates: [{ title, qid, lat, lon, description, disambiguation, via, wikidata?: { lat, lon, p31: [labels] } }] }
 * Returns { status: 'confirmed' | 'review' | 'unconfirmed', candidate?, distance?, tolerance?, reason, entry }.
 * 'review' means a page names the sight but puts it outside the tolerance (or shows a GCJ-02
 * shift): it is recorded as unconfirmed unless a person reviews it into a correction.
 */
export function decide(evidence) {
  const { poi, dest, retrieved, alias } = evidence;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(retrieved))) throw new Error(`decide: retrieved date missing for ${poi.id}`);
  const named = [];
  const far = [];
  for (const c of evidence.candidates || []) {
    if (c.disambiguation) continue;
    const point = candidatePoint(c);
    if (!point) continue;
    const byAlias = alias && c.title && c.title === alias;
    if (alias && !byAlias) continue; // a reviewed alias says which page is the sight; no other page stands in
    if (c.title && (evidence.rejected || []).includes(c.title)) continue; // a person found this page is not the sight
    const byName = c.title && namesMatch(poi.name, c.title, dest.name) && !wrongKind(poi, c);
    const byRedirect = c.via === 'title' && c.redirectFrom && namesMatch(poi.name, c.redirectFrom, dest.name) && !wrongKind(poi, c);
    if (!byAlias && !byName && !byRedirect) continue;
    if (!byAlias && c.title && tokens(bareTitle(c.title)).join(' ') === tokens(dest.name).join(' ')) continue; // the city's own article
    if (!byAlias && settlementStandIn(poi, c, dest.name)) continue; // the suburb or barrio the sight is in, not the sight
    const distance = distanceM(poi.lat, poi.lon, point.lat, point.lon);
    // The page's own words and kinds set the class only when the page is the sight itself: a containing
    // island, village or suburb, or one part of an "A and B" sight, must not lend its 3 km to a building
    // ("Palm Jumeirah" for "Palm Jumeirah and The View at The Palm", "Nagarkot" for the Nagarkot
    // viewpoint; audit 2026-12-15).
    const same = c.title && samePlace(poi.name, c.title, dest.name, { parts: false });
    const cls = toleranceClass(poi, same ? c.title : '', same ? c.wikidata?.p31 || [] : []);
    const item = { c, point, distance, cls, tolerance: TOLERANCE_M[cls], how: byAlias ? 'alias' : byName ? 'name' : 'redirect' };
    // A same-named page more than 90 km from the city (the dataset's own rule) is another place.
    (distanceM(dest.lat, dest.lon, point.lat, point.lon) > 90000 ? far : named).push(item);
  }
  // Pages within their tolerance first, then the nearest one: "St Kilda Pier" 650 m away beats the
  // suburb "St Kilda" 1.2 km away, though the suburb's tolerance is wider.
  const inside = (x) => (x.distance <= x.tolerance ? 0 : 1);
  named.sort((x, y) => inside(x) - inside(y) || (inside(x) ? x.distance / x.tolerance - y.distance / y.tolerance : x.distance - y.distance));
  const best = named[0] || far[0];
  if (!best) {
    const seen = (evidence.candidates || []).filter((c) => c.title).slice(0, 4).map((c) => `'${c.title}'`);
    return {
      status: 'unconfirmed',
      reason: 'no-name-match',
      entry: {
        id: poi.id,
        checked: retrieved,
        status: 'unconfirmed',
        source: '',
        note: `Wikipedia/Wikidata search (title lookup, "${poi.name} ${dest.name}" full-text search and pages near the file point) found no page that names this sight with coordinates${seen.length ? `; nearest titles seen: ${seen.join(', ')}` : ''}. Value left unchanged.`,
      },
    };
  }
  const { c, point, distance, cls, tolerance, how } = best;
  const url = sourceUrl(c, point);
  const p31 = c.wikidata?.p31?.length ? `; Wikidata ${c.qid}: ${c.wikidata.p31.slice(0, 3).join(', ')}` : c.qid && point.from === 'Wikipedia' ? `; Wikidata ${c.qid}` : '';
  const wdGap =
    c.wikidata && Number.isFinite(c.wikidata.lat) && point.from === 'Wikipedia'
      ? distanceM(point.lat, point.lon, c.wikidata.lat, c.wikidata.lon)
      : null;
  const wdNote = wdGap === null ? '' : wdGap <= 100 ? '; Wikidata P625 agrees' : `; Wikidata P625 is ${fmtDist(wdGap)} from the Wikipedia point`;
  const fromCentre = distanceM(dest.lat, dest.lon, point.lat, point.lon);
  const matched = how === 'alias' ? ` (matched by a reviewed alias: '${c.title}')` : how === 'redirect' ? ` (Wikipedia redirects '${c.redirectFrom}' here)` : '';
  const who = point.from === 'Wikipedia' ? `Wikipedia '${c.title}'` : `Wikidata ${c.qid} (P625, for Wikipedia '${c.title}')`;
  const says = `${who}${matched} gives ${round4(point.lat)}, ${round4(point.lon)}, about ${fmtDist(distance)} from the file point${p31}${wdNote}`;
  if (fromCentre > 90000) {
    return {
      status: 'review', candidate: c, distance, tolerance, reason: 'far-from-city',
      entry: { id: poi.id, checked: retrieved, status: 'unconfirmed', source: '', note: `${says}; that point is ${fmtDist(fromCentre)} from the ${dest.name} centre, outside the dataset's 90 km rule, so it is a different place with the same name. Value left unchanged.` },
    };
  }
  if (point.lowPrecision) {
    return {
      status: 'review', candidate: c, distance, tolerance, reason: 'low-precision',
      entry: { id: poi.id, checked: retrieved, status: 'unconfirmed', source: '', note: `${says}; the source point is published to 2 decimals or whole arc-minutes (about +-500 m to 1 km), too coarse to confirm or correct this point. Value left unchanged.` },
    };
  }
  if (looksLikeGcj02(dest.countryCode, poi, point)) {
    return {
      status: 'review', candidate: c, distance, tolerance, reason: 'gcj02',
      entry: { id: poi.id, checked: retrieved, status: 'unconfirmed', source: '', note: `${says}; the file point sits east of the source by an offset that matches the GCJ-02 shift. Value left unchanged; needs review.` },
    };
  }
  if (distance <= tolerance) {
    if (!url) throw new Error(`decide: no source URL for ${poi.id}`);
    return {
      status: 'confirmed', candidate: c, distance, tolerance, reason: 'within-tolerance',
      entry: { id: poi.id, checked: retrieved, status: 'confirmed', source: url, note: `${says}; within the ${fmtDist(tolerance)} tolerance for ${cls === 'point' ? 'a single site' : cls === 'area' ? 'an area' : 'a large area (town, island, park, mountain)'}.` },
    };
  }
  return {
    status: 'review', candidate: c, distance, tolerance, reason: 'outside-tolerance',
    entry: { id: poi.id, checked: retrieved, status: 'unconfirmed', source: '', note: `${says}; outside the ${fmtDist(tolerance)} tolerance. Value left unchanged; needs review.` },
  };
}

/**
 * Builds the "corrected" record for a reviewed correction: moves the sight to the source point.
 * Refuses without a source URL and a retrieved date, like every verified record.
 */
export function correction(result, poi, retrieved, why) {
  const c = result.candidate;
  const point = c && candidatePoint(c);
  if (!point) throw new Error(`correction: no source point for ${poi.id}`);
  if (point.lowPrecision) throw new Error(`correction: the source point for ${poi.id} is too coarse to move a sight to`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(retrieved))) throw new Error(`correction: retrieved date missing for ${poi.id}`);
  const lat = round4(point.lat);
  const lon = round4(point.lon);
  return {
    lat,
    lon,
    entry: {
      id: poi.id,
      checked: retrieved,
      status: 'corrected',
      source: sourceUrl(c, point),
      note: `lat/lon ${poi.lat}, ${poi.lon} -> ${lat}, ${lon}. ${point.from === 'Wikipedia' ? `Wikipedia '${c.title}'${c.qid ? ` (Wikidata ${c.qid})` : ''}` : `Wikidata ${c.qid} (P625, for Wikipedia '${c.title}')`} gives ${lat}, ${lon}; the old point was about ${fmtDist(result.distance)} away. ${why}`.trim(),
    },
  };
}
