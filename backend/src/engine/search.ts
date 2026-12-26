import type { BudgetTier, Destination, ExploreItem, ExploreResult, Poi } from '../types.js';
import { clip, echoList, head, plain } from './echo.js';
import { round } from './geo.js';
import { railReach, STATION_HOURS, type RailReach } from './rail.js';

/** Lower-case, strip accents and punctuation: 'São Paulo, Brazil' -> 'sao paulo brazil'. */
export function norm(s: string): string {
  return s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

/**
 * Edit distance where swapping two neighbouring letters counts once: 'Prauge' is one slip from 'Prague'.
 * Every edit changes the length by at most one, so the length gap is a lower bound. When that bound
 * is already past `cap`, the exact value cannot matter to the caller: the bound is returned and the
 * |a| x |b| table is skipped (a 90 kB destination string held the server for 5.6 s).
 */
export function typoDistance(a: string, b: string, cap = Infinity): number {
  const gap = Math.abs(a.length - b.length);
  if (gap > cap) return gap;
  // Three rolling rows (two back for a swap) instead of the whole table.
  let back = new Uint32Array(b.length + 1);
  let prev = Uint32Array.from({ length: b.length + 1 }, (_, j) => j);
  let cur = new Uint32Array(b.length + 1);
  for (let i = 1; i <= a.length; i++) {
    cur[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, back[j - 2] + 1);
      cur[j] = v;
    }
    [back, prev, cur] = [prev, cur, back];
  }
  return prev[b.length];
}

/**
 * Real places that a city-name rule would claim: one slip away ('Paros'), a short prefix ('Kobe'),
 * or a covered name plus another word ('Venice Beach', 'Paris Texas'). They are never read as that city.
 */
const KNOWN_ELSEWHERE = new Set(['paros', 'vence', 'kobe', 'xian', 'venice beach', 'paris texas']);

// A resolve asks for every city's keys up to six times, and norm() is the costly part of that
// (Unicode decomposition plus two regular expressions), so each destination's keys are kept.
const keyCache = new WeakMap<Destination, string[]>();
export function keysOf(d: Destination): string[] {
  let keys = keyCache.get(d);
  if (!keys) keyCache.set(d, (keys = [d.id.replace(/-/g, ' '), d.name, ...(d.aliases ?? [])].map(norm).filter(Boolean)));
  return keys;
}

/** Common ways to name a country (normalised) -> country code(s), or a city id where one city is meant. */
const COUNTRY_ALIASES: Record<string, string> = {
  usa: 'US',
  us: 'US',
  'u s a': 'US',
  'u s': 'US',
  'united states of america': 'US',
  america: 'US',
  'the states': 'US',
  uk: 'GB|UK',
  'u k': 'GB|UK',
  britain: 'GB|UK',
  'great britain': 'GB|UK',
  england: 'london',
  scotland: 'edinburgh',
  uae: 'AE',
  'u a e': 'AE',
  emirates: 'AE',
  holland: 'NL',
  korea: 'KR',
  turkiye: 'TR',
  'viet nam': 'VN',
  'czech republic': 'CZ',
};

const suffixCache = new WeakMap<Destination, string[]>();
/**
 * Ways to write a destination's country after the city name: the country code and the common
 * aliases that mean it ('uk', 'usa', 'uae', 'holland', 'england' for London). 'Kyoto, Japan' and
 * 'New York, USA' both read as one city.
 */
function countrySuffixes(d: Destination): string[] {
  let out = suffixCache.get(d);
  if (!out) {
    const code = d.countryCode.toUpperCase();
    const set = new Set<string>([d.countryCode.toLowerCase(), norm(d.country)]);
    for (const [alias, target] of Object.entries(COUNTRY_ALIASES)) {
      if (target.split('|').includes(code) || target === d.id) set.add(alias);
    }
    suffixCache.set(d, (out = [...set].filter(Boolean)));
  }
  return out;
}

/**
 * Cities for a query that names a country ('Japan', 'USA', 'two weeks in Italy'),
 * best-covered city first so the country is represented by its fullest entry.
 */
function citiesForCountry(q: string, dests: Destination[]): { cities: Destination[]; whole: boolean } {
  const words = ` ${q} `;
  const rank = (list: Destination[]): Destination[] =>
    [...list].sort((a, b) => b.pois.length - a.pois.length || b.idealDays - a.idealDays);
  // True when the query is the country plus filler ('two weeks in italy'), false for 'naples italy'.
  const fillerOnly = (name: string): boolean =>
    words
      .replace(` ${name} `, ' ')
      .split(' ')
      .filter(Boolean)
      .every((w) => FILLER.has(w) || /^\d+$/.test(w));
  const forAlias = (alias: string): Destination[] => {
    const codes = alias.split('|');
    return dests.filter((d) => d.id === alias || codes.includes(d.countryCode.toUpperCase()));
  };
  // The query is exactly a country name or a known alias.
  const exact = dests.filter((d) => norm(d.country) === q);
  if (exact.length) return { cities: rank(exact), whole: true };
  // Own keys only: 'constructor' is not a country (it reached Object.prototype and threw).
  if (Object.hasOwn(COUNTRY_ALIASES, q)) {
    const hit = forAlias(COUNTRY_ALIASES[q]);
    if (hit.length) return { cities: rank(hit), whole: true };
  }
  // A country inside a phrase: the longest name or alias wins ('south korea' before 'korea').
  const names = new Map<string, Destination[]>();
  for (const d of dests) {
    const c = norm(d.country);
    names.set(c, [...(names.get(c) ?? []), d]);
  }
  for (const [k, alias] of Object.entries(COUNTRY_ALIASES)) {
    if (names.has(k)) continue;
    const hit = forAlias(alias);
    if (hit.length) names.set(k, hit);
  }
  const found = [...names.keys()]
    // Two-letter forms ('us', 'uk') are ordinary words too, so they only count beside filler.
    .filter((k) => words.includes(` ${k} `) && (k.length >= 3 || fillerOnly(k)))
    .sort((x, y) => y.length - x.length)[0];
  if (!found) return { cities: [], whole: false };
  return { cities: rank(names.get(found)!), whole: fillerOnly(found) };
}

/** Words that can surround a country name without naming another place: 'two weeks in Italy', 'Japan trip'. */
const FILLER = new Set(
  'a an the in to of for on at around across through road trip tour holiday holidays vacation visit visiting travel travelling traveling go going somewhere anywhere week weeks day days month months night nights one two three four five six seven eight nine ten couple few long short weekend my our i we want would like plan planning see explore exploring summer winter spring autumn fall next this year'.split(
    ' ',
  ),
);

export interface Resolution {
  match?: Destination;
  /** How the match was made; 'country' means we picked the top city of a country. */
  via?: 'exact' | 'prefix' | 'contains' | 'fuzzy' | 'country';
  suggestions: string[];
}

/** Resolve free text ('tokyo', 'NYC', 'Kyoto, Japan', 'Lisboa', 'Barcelna') to a destination. */
export function resolveDestination(query: string, dests: Destination[]): Resolution {
  const q = norm(query);
  if (!q) return { suggestions: [] };

  for (const d of dests) if (keysOf(d).includes(q)) return { match: d, via: 'exact', suggestions: [] };

  // 'kyoto japan' / 'paris france' / 'london uk' / 'new york usa' (country name, code or alias)
  for (const d of dests) {
    const suffixes = countrySuffixes(d);
    if (keysOf(d).some((k) => suffixes.some((s) => q === `${k} ${s}`))) {
      return { match: d, via: 'exact', suggestions: [] };
    }
  }

  // A city with a small typo and its country: 'Barcelna, Spain' -> Barcelona. The trailing word
  // must be the city's own country (name, code or alias), so 'Sapporo, Japan' stays unknown.
  if (q.length >= 5) {
    const hits: Array<{ d: Destination; dist: number; allowed: number }> = [];
    for (const d of dests) {
      for (const suffix of countrySuffixes(d)) {
        if (!q.endsWith(` ${suffix}`)) continue;
        const stem = q.slice(0, q.length - suffix.length - 1).trim();
        if (stem.length < 4 || stem.includes(' ')) continue;
        const cap = Math.max(3, stem.length / 2);
        const dist = Math.min(Infinity, ...keysOf(d).filter((k) => k[0] === stem[0]).map((k) => typoDistance(stem, k, cap)));
        const allowed = stem.length >= 10 ? 2 : stem.length >= 5 ? 1 : 0;
        if (dist <= allowed) hits.push({ d, dist, allowed });
      }
    }
    hits.sort((a, b) => a.dist - b.dist);
    const first = hits[0];
    const next = hits.find((h) => h.d.id !== first?.d.id);
    if (first && (!next || next.dist > first.dist)) return { match: first.d, via: 'fuzzy', suggestions: [] };
  }

  const elsewhere = KNOWN_ELSEWHERE.has(q);

  if (q.length >= 3) {
    const prefix = elsewhere ? [] : dests.filter((d) => keysOf(d).some((k) => k.startsWith(q)));
    // A unique prefix is a match only when it covers at least half the name: 'Singapor', not 'Kobe' for København.
    if (prefix.length === 1 && keysOf(prefix[0]).some((k) => k.startsWith(q) && q.length * 2 >= k.length)) {
      return { match: prefix[0], via: 'prefix', suggestions: [] };
    }
    // The query mentions a known city as a whole word: 'a week in tokyo'.
    const words = ` ${q} `;
    const contained = elsewhere ? [] : dests
      .map((d) => ({ d, len: Math.max(0, ...keysOf(d).filter((k) => k.length >= 3 && words.includes(` ${k} `)).map((k) => k.length)) }))
      .filter((x) => x.len > 0)
      .sort((a, b) => b.len - a.len);
    if (contained.length) return { match: contained[0].d, via: 'contains', suggestions: [] };
    if (prefix.length >= 1) return { suggestions: prefix.slice(0, 4).map((d) => d.name) };
  }

  // A country name beats a near-miss city name: 'Vietnam' is not a typo for Vienna.
  const country = citiesForCountry(q, dests);
  if (country.cities.length) {
    const names = country.cities.slice(0, 4).map((d) => d.name);
    // 'Bologna, Italy' names a place the dataset lacks: offer the country's cities, do not swap one in.
    if (!country.whole) return { suggestions: names };
    return { match: country.cities[0], via: 'country', suggestions: names };
  }

  // Distances past this decide nothing below (suggestions stop at it, a typo match at 2), so they
  // need not be exact; typoDistance then answers from the lengths alone.
  const cap = Math.max(3, q.length / 2);
  const ranked = dests
    .map((d) => {
      const keys = keysOf(d);
      return {
        d,
        dist: Math.min(...keys.map((k) => typoDistance(q, k, cap))),
        // A slip rarely changes the first letter: 'Zurich' is not Munich and 'Sofia' is not Oia.
        typo: Math.min(Infinity, ...keys.filter((k) => k[0] === q[0]).map((k) => typoDistance(q, k, cap))),
      };
    })
    .sort((a, b) => a.dist - b.dist);
  const byTypo = [...ranked].sort((a, b) => a.typo - b.typo);
  const best = byTypo[0];
  // One slip for ordinary names, two only for long ones: 'Dublin' is not a typo for Dubai.
  const allowed = q.length >= 10 ? 2 : q.length >= 5 ? 1 : 0;
  if (!elsewhere && best && best.typo <= allowed && (byTypo.length < 2 || byTypo[1].typo > best.typo)) {
    return { match: best.d, via: 'fuzzy', suggestions: [] };
  }
  if (elsewhere) return { suggestions: [] };

  return { suggestions: ranked.slice(0, 3).filter((r) => r.dist <= cap).map((r) => r.d.name) };
}

/** Whether a piece of text names exactly one place: a city (with its country allowed) or a country. */
function namesOnePlace(text: string, dests: Destination[]): boolean {
  const r = resolveDestination(text, dests);
  return r.match !== undefined && (r.via === 'exact' || r.via === 'country' || r.via === 'fuzzy');
}

const PLACE_SEPARATOR = /\s*(?:;|&|\+|\band\b)\s*/i;

interface PlaceIndex {
  /** Every country name, code and alias a 'City, Country' can end with (normalised). */
  suffixes: Set<string>;
  /** What follows the comma in a comma-bearing city name or alias: 'Washington, D.C.', 'Chicago, Illinois'. */
  commaTails: Set<string>;
  /** Countries whose name contains 'and' ('Trinidad and Tobago'), as their other words in order. */
  andCountries: string[][];
}

const placeIndexCache = new WeakMap<Destination[], PlaceIndex>();

/** Cheap checks so `splitPlaces` never runs the full resolver on text that cannot name one city. */
function placeIndex(dests: Destination[]): PlaceIndex {
  let idx = placeIndexCache.get(dests);
  if (!idx) {
    const suffixes = new Set<string>();
    const commaTails = new Set<string>();
    const andCountries: string[][] = [];
    for (const d of dests) {
      for (const s of countrySuffixes(d)) suffixes.add(s);
      for (const text of [d.name, ...(d.aliases ?? [])]) {
        const at = text.indexOf(',');
        if (at >= 0) commaTails.add(norm(text.slice(at + 1)));
      }
      const country = norm(d.country);
      if (country.includes(' and ')) {
        const words = country.split(' ').filter((w) => w !== 'and');
        if (!andCountries.some((w) => w.join(' ') === words.join(' '))) andCountries.push(words);
      }
    }
    placeIndexCache.set(dests, (idx = { suffixes, commaTails, andCountries }));
  }
  return idx;
}

/**
 * The country with 'and' in its name that starts at `chunks[i]`, re-joined, or null. The words
 * around the 'and' can be spread over several chunks ('Saint Vincent' + 'the Grenadines') and the
 * first chunk can carry a comma prefix ('Port of Spain, Trinidad' + 'Tobago').
 */
function andCountryPhrase(
  chunks: readonly string[],
  i: number,
  andCountries: readonly string[][],
): { phrase: string; take: number } | null {
  const first = chunks[i];
  const comma = first.lastIndexOf(',');
  const head = comma >= 0 ? first.slice(0, comma).trim() : '';
  const tail = (comma >= 0 ? first.slice(comma + 1) : first).trim();
  for (const words of andCountries) {
    const want = words.join(' ');
    let joined = norm(tail);
    for (let take = 1; take <= words.length && i + take <= chunks.length; take++) {
      if (take > 1) joined += ` ${norm(chunks[i + take - 1])}`;
      if (joined === want) {
        const groups = [tail, ...chunks.slice(i + 1, i + take)];
        return { phrase: `${head ? `${head}, ` : ''}${groups.join(' and ')}`, take };
      }
      if (joined.length >= want.length) break;
    }
  }
  return null;
}

/**
 * Split free text that names places into its places. Commas, 'and', '&', ';' and '+' separate
 * places, but a comma or 'and' that belongs to a place name does not: 'Tokyo, Japan' and
 * 'Washington, D.C.' stay one place each, 'Trinidad and Tobago' stays a country, and
 * 'Kyoto, Japan and Osaka, Japan' is two. List input (items already separate) is not passed here.
 */
export function splitPlaces(text: string, dests: Destination[]): string[] {
  const raw = text.trim();
  if (!raw) return [];
  if (namesOnePlace(raw, dests)) return [raw];
  const idx = placeIndex(dests);
  const chunks = raw.split(PLACE_SEPARATOR).map((x) => x.trim()).filter(Boolean);
  const out: string[] = [];
  for (let i = 0; i < chunks.length; ) {
    // A country name can contain 'and' ('Trinidad and Tobago', 'Saint Vincent and the Grenadines',
    // 'Port of Spain, Trinidad and Tobago'): join the chunks that spell it back into one place.
    const country = andCountryPhrase(chunks, i, idx.andCountries);
    const phrase = country ? country.phrase : chunks[i];
    i += country ? country.take : 1;
    if (!phrase.includes(',') || namesOnePlace(phrase, dests)) {
      out.push(phrase);
      continue;
    }
    // A comma-separated 'City, Country' or 'City, Region' run stays together when it names one city.
    const parts = phrase.split(',').map((x) => x.trim()).filter(Boolean);
    for (let a = 0; a < parts.length; ) {
      let n = 1;
      for (let b = Math.min(parts.length, a + 4); b > a + 1; b--) {
        const tail = norm(parts[b - 1]);
        if (!idx.suffixes.has(tail) && !idx.commaTails.has(tail)) continue;
        const r = resolveDestination(parts.slice(a, b).join(', '), dests);
        if (r.match && (r.via === 'exact' || r.via === 'fuzzy')) {
          n = b - a;
          break;
        }
      }
      out.push(parts.slice(a, a + n).join(', '));
      a += n;
    }
  }
  return out;
}

// ---------- sights (must-see) ----------

const sightKeyCache = new WeakMap<Poi, string[]>();
/**
 * A sight's keys for matching: its id (spaces for hyphens, so "rome colosseum" works), its name,
 * and the parts of a combined name, so "Colosseum" finds "Colosseum and Roman Forum" and
 * "Golden Pavilion" finds "Kinkaku-ji (Golden Pavilion)". Also used by find_sight (findsight.ts).
 */
export function sightKeys(p: Poi): string[] {
  let keys = sightKeyCache.get(p);
  if (!keys) {
    const full = [p.id.replace(/-/g, ' '), p.name].map(norm).filter(Boolean);
    const parts = p.name
      .split(/\s+(?:and|&)\s+|\s*[:(]\s*|\s+[\u2013\u2014-]\s+/)
      .map(norm)
      .filter((x) => x.length >= 3 && !full.includes(x));
    sightKeyCache.set(p, (keys = [...new Set([...full, ...parts])]));
  }
  return keys;
}

export interface SightMatch {
  dest: Destination;
  poi: Poi;
}

export interface SightResolution {
  match?: SightMatch;
  /** How the match was made: exact name or id, a prefix of the name, words inside the query, or a typo. */
  via?: 'exact' | 'prefix' | 'contains' | 'fuzzy';
  suggestions: string[];
}

const sightLabel = (x: SightMatch): string => `${x.poi.name} (${x.dest.name})`;

/**
 * Resolve a sight name or id ('Colosseum', 'rome-colosseum', 'Sagrada Familia', 'Coloseum') to a
 * sight in the dataset. Accents and punctuation are ignored; a small typo (one slip, two on long
 * names, adjacent letters swapped counting once) is tolerated like city names. `prefer` holds the
 * cities already in the trip: when a name exists in more than one, or a typo ties, they win.
 */
export function resolveSight(query: string, dests: Destination[], prefer: ReadonlySet<string> = new Set()): SightResolution {
  const q = norm(query);
  if (!q) return { suggestions: [] };
  const all: SightMatch[] = [];
  for (const dest of dests) for (const poi of dest.pois) all.push({ dest, poi });
  // Requested cities first, then the dataset order (its most-iconic sights are listed first).
  const rank = (list: SightMatch[]): SightMatch[] => [
    ...list.filter((x) => prefer.has(x.dest.id)),
    ...list.filter((x) => !prefer.has(x.dest.id)),
  ];

  const exact = all.filter((x) => sightKeys(x.poi).includes(q));
  if (exact.length) return { match: rank(exact)[0], via: 'exact', suggestions: [] };

  if (q.length >= 3) {
    // The query starts the name or id at a word boundary: 'Louvre' -> 'Louvre Museum', 'rome colosseum' -> 'rome colosseum and roman forum'.
    const prefix = rank(all.filter((x) => sightKeys(x.poi).some((k) => k.startsWith(`${q} `))));
    if (prefix.length) {
      // Among several, the shortest name is the closest to what was typed ('Louvre Museum' before 'Louvre Museum Shop').
      prefix.sort((a, b) => Math.min(...sightKeys(a.poi).map((k) => k.length)) - Math.min(...sightKeys(b.poi).map((k) => k.length)));
      return { match: prefix[0], via: 'prefix', suggestions: [] };
    }
    // The query mentions a sight by its whole name: 'the Colosseum and Roman Forum'.
    const words = ` ${q} `;
    const contained = rank(
      all
        .map((x) => ({ x, len: Math.max(0, ...sightKeys(x.poi).filter((k) => k.length >= 4 && words.includes(` ${k} `)).map((k) => k.length)) }))
        .filter((y) => y.len > 0)
        .sort((a, b) => b.len - a.len)
        .map((y) => y.x),
    );
    if (contained.length) return { match: contained[0], via: 'contains', suggestions: [] };
  }

  // Typo match, bounded like city names: past half the query's length no distance can matter.
  const cap = Math.max(3, q.length / 2);
  const scored = all
    .map((x, idx) => {
      const keys = sightKeys(x.poi);
      return {
        x,
        idx,
        dist: Math.min(...keys.map((k) => typoDistance(q, k, cap))),
        // A slip rarely changes the first letter: 'Louvre' is not 'L'viv'.
        typo: Math.min(Infinity, ...keys.filter((k) => k[0] === q[0]).map((k) => typoDistance(q, k, cap))),
      };
    })
    .filter((y) => y.typo <= cap)
    .sort((a, b) => a.typo - b.typo || a.idx - b.idx);
  const allowed = q.length >= 10 ? 2 : q.length >= 5 ? 1 : 0;
  const best = scored[0];
  if (best && best.typo <= allowed) {
    const ties = scored.filter((y) => y.typo === best.typo);
    if (ties.length === 1) return { match: best.x, via: 'fuzzy', suggestions: [] };
    const preferred = ties.filter((y) => prefer.has(y.x.dest.id));
    if (preferred.length === 1) return { match: preferred[0].x, via: 'fuzzy', suggestions: [] };
    return { suggestions: ties.slice(0, 4).map((y) => sightLabel(y.x)) };
  }
  return { suggestions: scored.slice(0, 3).map((y) => sightLabel(y.x)) };
}

/** Per person per day, splitting the room between two, plus any fee each visitor pays per night. */
export function dailyPerPerson(d: Destination, tier: BudgetTier): number {
  const c = d.dailyCostUSD[tier];
  return c.stay / 2 + c.food + c.transport + c.activities + (d.nightlyFeeUSD ?? 0);
}

export function weatherFor(d: Destination, month?: number): { month: number; avgHighC: number; rainyDays: number } | undefined {
  if (!month) return undefined;
  return { month, avgHighC: d.climate.avgHighC[month - 1], rainyDays: d.climate.rainyDays[month - 1] };
}

export interface ExploreParams {
  month?: number;
  /** A list, or free text such as "food, history". */
  interests?: string | string[];
  maxDailyUSD?: number;
  region?: string;
  style?: BudgetTier;
  limit?: number;
  /**
   * Reach mode: start city (resolved like any city name). Results are then the cities a train
   * reaches from it, fastest first; the usual filters still apply and still explain each result.
   */
  fromCity?: string;
  /** Reach mode: door-to-door hours limit (rail time plus the station allowance). Omit for no limit. */
  maxHours?: number;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const monthName = (m: number): string => MONTHS[m - 1] ?? '';

/** Everyday words for the tags the dataset uses. */
const INTEREST_SYNONYMS: Record<string, string> = {
  kids: 'family',
  children: 'family',
  museum: 'culture',
  museums: 'culture',
  temple: 'history',
  temples: 'history',
  ruins: 'history',
  wine: 'food',
  cuisine: 'food',
  eating: 'food',
  restaurants: 'food',
  'street food': 'food',
  bars: 'nightlife',
  clubs: 'nightlife',
  party: 'nightlife',
  trekking: 'hiking',
  trek: 'hiking',
  walking: 'hiking',
  outdoors: 'nature',
  scenery: 'nature',
  animals: 'wildlife',
  safari: 'wildlife',
  spa: 'wellness',
  relaxation: 'wellness',
  romantic: 'romance',
  honeymoon: 'romance',
  cheap: 'budget',
  backpacking: 'budget',
  photos: 'photography',
  buildings: 'architecture',
  galleries: 'art',
  concerts: 'music',
};

/** Map a typed interest onto a tag the data knows: 'Beaches' -> 'beach', 'night life' -> 'nightlife', 'kids' -> 'family'. */
export function canonInterest(text: string, known: Set<string>): string {
  const s = text.toLowerCase().trim().replace(/\s+/g, ' ');
  if (!s || known.has(s)) return s;
  const candidates = [s.replace(/[\s-]+/g, ''), s.replace(/ies$/, 'y'), s.replace(/es$/, ''), s.replace(/s$/, '')];
  for (const c of candidates) if (c && known.has(c)) return c;
  // Own keys only: 'constructor' or '__proto__' would read Object.prototype and echo "function Object()".
  return Object.hasOwn(INTEREST_SYNONYMS, s) ? INTEREST_SYNONYMS[s] : s;
}

/** Every tag and category the dataset uses. */
export function knownTags(dests: Destination[]): Set<string> {
  const known = new Set<string>();
  for (const d of dests) {
    for (const t of d.tags) known.add(t);
    for (const p of d.pois) {
      known.add(p.category);
      for (const t of p.tags) known.add(t);
    }
  }
  return known;
}

/** Interests read per call; no request needs more, and each one is quoted back when it matches nothing. */
export const MAX_INTERESTS = 24;

/**
 * The typed interests a call reads: the first MAX_INTERESTS, each cut to 64 characters (longer than
 * any tag or synonym) and kept to plain text, so thousands of long strings, NUL or a right-to-left
 * override cannot blow up the work or ride along in the echoed request.
 */
export function readInterests(list: readonly string[]): { list: string[]; dropped: number } {
  return { list: list.slice(0, MAX_INTERESTS).map((t) => plain(head(t, 64))).filter(Boolean), dropped: Math.max(0, list.length - MAX_INTERESTS) };
}

/** Normalise a list of typed interests against the tags and categories the dataset uses. */
export function canonInterests(list: string[], dests: Destination[]): string[] {
  const known = knownTags(dests);
  return [...new Set(list.map((t) => canonInterest(t, known)).filter(Boolean))];
}

/** Interests (already normalised) that match no tag or category anywhere in the dataset. */
export function unmatchedInterests(list: string[], dests: Destination[]): string[] {
  const known = knownTags(dests);
  return list.filter((t) => !known.has(t));
}

/** Rank destinations for 'where should I go?' questions. */
export function exploreDestinations(params: ExploreParams, dests: Destination[]): ExploreResult {
  const style: BudgetTier = params.style ?? 'mid';
  const raw = typeof params.interests === 'string' ? params.interests.split(/\s*(?:,|;|&|\+|\band\b)\s*/i) : (params.interests ?? []);
  const typed = readInterests([...new Set(raw.map((t) => t.toLowerCase().trim()).filter(Boolean))]);
  const interests = canonInterests(typed.list, dests);
  const unmatched = unmatchedInterests(interests, dests);
  const notes = typed.dropped ? [`Only the first ${MAX_INTERESTS} interests were read; ${typed.dropped} more were left out.`] : [];
  if (unmatched.length) {
    notes.push(
      `Nothing is tagged ${echoList(unmatched)}, so ${unmatched.length === 1 ? 'that interest' : 'those interests'} did not affect the ranking. Tags that work include food, history, art, nature, nightlife, hiking, beach and family.`,
    );
  }
  const month = params.month && params.month >= 1 && params.month <= 12 ? Math.round(params.month) : undefined;
  const region = params.region?.toLowerCase().trim() || undefined;
  // Reach mode: resolve the start city and keep the graph's view of what it can reach. `maxHours`
  // is door to door (rail time plus the station allowance), the same figure the planner compares
  // with its 12-hour train limit; the rail time reported to the caller is the time on the rails.
  const fromText = params.fromCity?.trim() || undefined;
  const maxHours =
    typeof params.maxHours === 'number' && Number.isFinite(params.maxHours) && params.maxHours > 0 ? params.maxHours : undefined;
  // "What can I reach?" wants the whole list, so reach mode defaults to the 24 the schema allows,
  // not the ranking's 8; an explicit `limit` still cuts it.
  const limit = Math.min(Math.max(params.limit ?? (fromText ? 24 : 8), 1), 24);
  if (!fromText && maxHours !== undefined) notes.push('maxHours only limits rail reach; add fromCity to use it.');
  const query: ExploreResult['query'] = { month, interests, maxDailyUSD: params.maxDailyUSD, region, style, limit };
  if (fromText) {
    query.fromCity = clip(fromText);
    if (maxHours !== undefined) query.maxHours = maxHours;
  }
  let from: Destination | undefined;
  let reach: Map<string, RailReach> | undefined;
  if (fromText) {
    const resolved = resolveDestination(fromText, dests);
    if (!resolved.match) {
      const hint = resolved.suggestions.length ? ` Did you mean: ${resolved.suggestions.join(', ')}?` : '';
      notes.push(`Not in the TripCanvas dataset: ${clip(fromText)}.${hint}`);
      return { kind: 'explore', query, total: 0, results: [], notes };
    }
    from = resolved.match;
    query.fromCity = from.name;
    reach = new Map(railReach(from.id).map((r) => [r.id, r]));
    if (!reach.size) {
      notes.push(`${from.name} has no rail links in the dataset, so nothing is reachable from it by train.`);
      return { kind: 'explore', query, total: 0, results: [], notes };
    }
  }

  const items: ExploreItem[] = [];
  let withinHours = 0;
  for (const d of dests) {
    // The rail filters run first: they are cheap and decide whether the city is a candidate at all.
    let rail: RailReach | undefined;
    let doorToDoorHours: number | undefined;
    if (reach) {
      rail = reach.get(d.id);
      if (!rail) continue;
      doorToDoorHours = round(rail.hours + STATION_HOURS, 1);
      if (maxHours !== undefined && doorToDoorHours > maxHours) continue;
      withinHours++;
    }
    if (region && d.region !== region) continue;
    const daily = round(dailyPerPerson(d, style));
    if (params.maxDailyUSD !== undefined && daily > params.maxDailyUSD) continue;

    const reasons: string[] = [];
    let score = 0;

    const matched = interests.filter((t) => d.tags.includes(t));
    const poiMatches = interests.filter((t) => !matched.includes(t) && d.pois.some((p) => p.tags.includes(t) || p.category === t));
    score += matched.length * 3 + poiMatches.length * 1.5;
    if (matched.length) reasons.push(`Strong for ${matched.join(', ')}`);
    else if (poiMatches.length) reasons.push(`Has ${poiMatches.join(', ')} options`);

    let inSeason: boolean | undefined;
    if (month) {
      inSeason = d.bestMonths.includes(month);
      if (inSeason) {
        score += 2.5;
        reasons.push(`${monthName(month)} is prime season`);
      } else {
        const near = d.bestMonths.some((m) => Math.min(Math.abs(m - month), 12 - Math.abs(m - month)) === 1);
        if (near) {
          score += 1;
          reasons.push(`${monthName(month)} is shoulder season: fewer crowds`);
        }
        // Out of season, bad weather is a reason to go elsewhere rather than just a missing bonus.
        const w = weatherFor(d, month)!;
        if (w.rainyDays >= 15) {
          score -= 1.5;
          reasons.push(`${monthName(month)} is its wet season (about ${w.rainyDays} rainy days)`);
        }
        if (w.avgHighC >= 36) {
          score -= 1;
          reasons.push(`Very hot in ${monthName(month)} (about ${w.avgHighC}°C)`);
        }
        if (w.avgHighC <= 3) {
          score -= 1;
          reasons.push(`Cold in ${monthName(month)} (about ${w.avgHighC}°C)`);
        }
      }
    }

    if (params.maxDailyUSD !== undefined) {
      const headroom = (params.maxDailyUSD - daily) / params.maxDailyUSD;
      score += Math.min(1.5, headroom * 2);
      reasons.push(`About $${daily}/day per person, under your $${params.maxDailyUSD} cap`);
    } else {
      reasons.push(`About $${daily}/day per person (${style})`);
    }

    const highlights = [...d.pois]
      .sort((a, b) => {
        const am = interests.filter((t) => a.tags.includes(t) || a.category === t).length;
        const bm = interests.filter((t) => b.tags.includes(t) || b.category === t).length;
        return bm - am;
      })
      .slice(0, 3)
      .map((p) => p.name);

    items.push({
      id: d.id,
      name: d.name,
      country: d.country,
      countryCode: d.countryCode,
      region: d.region,
      lat: d.lat,
      lon: d.lon,
      tagline: d.tagline,
      tags: d.tags,
      bestMonths: d.bestMonths,
      inSeason,
      weather: weatherFor(d, month),
      dailyUSD: daily,
      idealDays: d.idealDays,
      score: round(score, 2),
      reasons,
      highlights,
      ...(rail ? { railHours: rail.hours, railVia: rail.via, doorToDoorHours } : {}),
    });
  }

  if (reach) {
    // Reach mode ranks by the train, not by the holiday score: the question is what is near enough.
    items.sort((a, b) => (a.railHours ?? 0) - (b.railHours ?? 0) || a.name.localeCompare(b.name));
  } else {
    items.sort((a, b) => b.score - a.score || a.dailyUSD - b.dailyUSD || a.name.localeCompare(b.name));
  }
  if (reach && !items.length) {
    const hoursText = maxHours !== undefined ? ` within ${maxHours} h door to door` : '';
    if (withinHours) {
      notes.push(`No city reachable from ${from!.name} by train${hoursText} matches those filters.`);
    } else if (maxHours !== undefined) {
      const near = nearestReachable(reach, dests);
      notes.push(
        near
          ? `Nothing is within ${maxHours} h door to door of ${from!.name} by train. The nearest city is ${near.name} at ${near.doorToDoorHours} h door to door (${near.railHours} h on the rails).`
          : `Nothing is reachable from ${from!.name} by train within ${maxHours} h door to door.`,
      );
    } else {
      notes.push(`${from!.name} has no other city on the rail network in the dataset.`);
    }
  }
  return {
    kind: 'explore',
    query,
    total: items.length,
    results: items.slice(0, limit),
    ...(notes.length ? { notes } : {}),
  };
}

/** The closest city by train from a reach set, for the message when a time limit leaves nothing. */
function nearestReachable(
  reach: Map<string, RailReach>,
  dests: Destination[],
): { name: string; railHours: number; doorToDoorHours: number } | undefined {
  let best: { name: string; railHours: number; doorToDoorHours: number } | undefined;
  for (const d of dests) {
    const r = reach.get(d.id);
    if (!r) continue;
    const doorToDoorHours = round(r.hours + STATION_HOURS, 1);
    if (!best || doorToDoorHours < best.doorToDoorHours || (doorToDoorHours === best.doorToDoorHours && d.name < best.name)) {
      best = { name: d.name, railHours: r.hours, doorToDoorHours };
    }
  }
  return best;
}
