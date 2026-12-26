// Sight collection (round 38): a themed shortlist of sights across cities. Filter every sight in
// the chosen cities (up to six, or all cities) by category (the dataset's poiCategories), interest
// (the dataset's tags) and free entry (an entry cost of $0), rank them deterministically — must-see
// first (one of the first three sights listed for its city, the same top-three rule suggest_trip
// uses), then by city name and sight name — and cut to a limit (default 20, at most 50). Each sight
// carries its id, name, city, country, category, one-line description (its blurb, or its tags when
// there is no blurb), entry price when the data has one and whether it is must-see. Pure data and
// logic, no I/O, no new data: the vocabulary is the one in data/vocabulary.json (kept in step by a
// test).
import { allDestinations } from '../data.js';
import type { CollectionResult, CollectionSight, Destination, Poi } from '../types.js';
import { clip, echoList, plain } from './echo.js';
import { PlanError } from './planner.js';
import { DISCLAIMER } from './provenance.js';
import { norm, resolveDestination } from './search.js';

/** Most cities one collection searches. */
export const COLLECTION_MAX_CITIES = 6;
/** Sights listed when the caller gives no limit. */
export const COLLECTION_DEFAULT_LIMIT = 20;
export const COLLECTION_MAX_LIMIT = 50;
/** The first this many sights listed for a city in the dataset are its must-sees (most iconic first). */
export const COLLECTION_MUST_SEE = 3;

/** Sight categories, in the order data/vocabulary.json lists them (poiCategories). */
export const COLLECTION_CATEGORIES = Object.freeze([
  'landmark',
  'museum',
  'food',
  'nature',
  'viewpoint',
  'neighborhood',
  'market',
  'experience',
  'nightlife',
  'beach',
  'temple',
] as const);

/** Sight interests (tags), in the order data/vocabulary.json lists them (tags). */
export const COLLECTION_INTERESTS = Object.freeze([
  'food',
  'culture',
  'history',
  'nature',
  'beach',
  'adventure',
  'nightlife',
  'art',
  'architecture',
  'shopping',
  'family',
  'romance',
  'wellness',
  'hiking',
  'wildlife',
  'city',
  'budget',
  'luxury',
  'photography',
  'music',
] as const);

/** How must-see and price are read, said once in every text answer that lists sights. */
export const COLLECTION_NOTE =
  'Must-see means one of the first three sights listed for its city in the dataset (the most iconic; the top-three rule suggest_trip uses). Prices are per-person entry costs; free means an entry cost of $0.';

export interface CollectionParams {
  /** 1 to 6 cities as names or ids, a list or text like "Tokyo and Kyoto"; omit for all cities. */
  cities?: string | string[];
  /** Only sights in this category (one of COLLECTION_CATEGORIES). */
  category?: string;
  /** Only sights tagged with this interest (one of COLLECTION_INTERESTS). */
  interest?: string;
  /** Only free sights: true keeps sights with an entry cost of $0 (where the data has a price). */
  free?: boolean;
  /** Most sights to list, 1 to 50; default 20. */
  limit?: number;
}

const CATEGORY_SET: ReadonlySet<string> = new Set(COLLECTION_CATEGORIES);
const INTEREST_SET: ReadonlySet<string> = new Set(COLLECTION_INTERESTS);

/** Split free text on commas, semicolons, ampersands, plus signs and the word "and". */
const splitList = (s: string): string[] =>
  s
    .split(/\s*(?:,|;|&|\+|\band\b)\s*/i)
    .map((x) => x.trim())
    .filter(Boolean);

const joinNames = (names: string[]): string =>
  names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

const priceText = (n: number): string => `$${Number.isInteger(n) ? n.toLocaleString('en-US') : n.toFixed(2)}`;

/**
 * A vocabulary word: lower-cased, accents and punctuation folded, and a simple plural accepted
 * ('Museums' -> museum, 'beaches' -> beach). Returns undefined when it is not in `accepted`.
 */
export function vocabWord(raw: string, accepted: readonly string[]): string | undefined {
  const s = norm(raw);
  if (!s) return undefined;
  if (accepted.includes(s)) return s;
  for (const c of [s.replace(/[\s-]+/g, ''), s.replace(/ies$/, 'y'), s.replace(/es$/, ''), s.replace(/s$/, '')]) {
    if (c && accepted.includes(c)) return c;
  }
  return undefined;
}

/** The why line: the sight's one-line blurb, or its tags when the data has no blurb. */
function whyOf(p: Poi): string | undefined {
  const blurb = typeof p.blurb === 'string' ? plain(p.blurb) : '';
  if (blurb) return blurb;
  const tags = Array.isArray(p.tags) ? p.tags.filter((t) => typeof t === 'string' && t.trim()) : [];
  return tags.length ? `Tagged ${tags.join(', ')}.` : undefined;
}

/**
 * A themed shortlist of sights across the chosen cities, ranked must-see first, then by city name
 * and sight name. An unknown city, category or interest is a PlanError naming what was accepted;
 * nothing matching is an empty list with a message, not an error.
 */
export function collection(params: CollectionParams, dests: Destination[] = allDestinations()): CollectionResult {
  const notes: string[] = [];

  // Cities: omitted means every covered city; otherwise the first six resolved like destinations.
  const rawCities: string[] | undefined =
    params.cities === undefined
      ? undefined
      : typeof params.cities === 'string'
        ? splitList(plain(params.cities))
        : Array.isArray(params.cities)
          ? params.cities.filter((x): x is string => typeof x === 'string').map((x) => plain(x)).filter(Boolean)
          : [];
  let cities: Destination[];
  let cityNames: string[] | undefined;
  if (rawCities === undefined) {
    cities = dests;
  } else {
    if (!rawCities.length) throw new PlanError(`Give at least one city (1 to ${COLLECTION_MAX_CITIES}), or omit cities to search all cities.`);
    if (rawCities.length > COLLECTION_MAX_CITIES) {
      notes.push(`Only the first ${COLLECTION_MAX_CITIES} cities were searched; ${rawCities.length - COLLECTION_MAX_CITIES} more were left out.`);
    }
    cities = [];
    const unknown: string[] = [];
    const suggestions: string[] = [];
    for (const text of rawCities.slice(0, COLLECTION_MAX_CITIES)) {
      const r = resolveDestination(text, dests);
      if (!r.match) {
        unknown.push(text);
        suggestions.push(...r.suggestions);
        continue;
      }
      if (r.via === 'fuzzy') notes.push(`Read "${clip(text)}" as ${r.match.name}.`);
      if (r.via === 'country') notes.push(`${clip(text, 40)} is a country, so ${r.match.name} (its best-covered city) was searched.`);
      if (cities.some((c) => c.id === r.match!.id)) {
        notes.push(`${r.match.name} was listed twice; kept it once.`);
        continue;
      }
      cities.push(r.match);
    }
    if (unknown.length) {
      const hint = suggestions.length ? ` Did you mean: ${[...new Set(suggestions)].join(', ')}?` : '';
      throw new PlanError(`Not in the TripCanvas dataset yet: ${echoList(unknown, { quote: false })}.${hint}`);
    }
    cityNames = cities.map((d) => d.name);
  }

  // Category: the dataset's poiCategories.
  let category: string | undefined;
  if (params.category !== undefined) {
    const raw = typeof params.category === 'string' ? plain(params.category) : '';
    category = raw ? vocabWord(raw, COLLECTION_CATEGORIES) : undefined;
    if (!category) {
      throw new PlanError(
        raw
          ? `Unknown category "${clip(raw)}". Use one of: ${COLLECTION_CATEGORIES.join(', ')}.`
          : `Give a category from: ${COLLECTION_CATEGORIES.join(', ')}.`,
      );
    }
  }

  // Interest: the dataset's tags.
  let interest: string | undefined;
  if (params.interest !== undefined) {
    const raw = typeof params.interest === 'string' ? plain(params.interest) : '';
    interest = raw ? vocabWord(raw, COLLECTION_INTERESTS) : undefined;
    if (!interest) {
      throw new PlanError(
        raw
          ? `Unknown interest "${clip(raw)}". Use one of: ${COLLECTION_INTERESTS.join(', ')}.`
          : `Give an interest from: ${COLLECTION_INTERESTS.join(', ')}.`,
      );
    }
  }

  if (params.free !== undefined && typeof params.free !== 'boolean') {
    throw new PlanError('free must be true or false.');
  }
  const free = params.free === true;

  const limit = params.limit === undefined ? COLLECTION_DEFAULT_LIMIT : params.limit;
  if (!Number.isInteger(limit) || limit < 1 || limit > COLLECTION_MAX_LIMIT) {
    throw new PlanError(`limit must be a whole number from 1 to ${COLLECTION_MAX_LIMIT}.`);
  }

  // Match every sight in the chosen cities; must-see is the city's first three sights in the data.
  const found: CollectionSight[] = [];
  for (const d of cities) {
    const mustSee = new Set(d.pois.slice(0, COLLECTION_MUST_SEE).map((p) => p.id));
    for (const p of d.pois) {
      if (category !== undefined && p.category !== category) continue;
      if (interest !== undefined && !p.tags.includes(interest)) continue;
      if (free && !(typeof p.costUSD === 'number' && Number.isFinite(p.costUSD) && p.costUSD === 0)) continue;
      const description = whyOf(p);
      const hasPrice = typeof p.costUSD === 'number' && Number.isFinite(p.costUSD);
      found.push({
        id: p.id,
        name: p.name,
        city: d.name,
        country: d.country,
        category: p.category,
        ...(description ? { description } : {}),
        ...(hasPrice ? { price: p.costUSD } : {}),
        mustSee: mustSee.has(p.id),
      });
    }
  }
  // Deterministic: must-see first, then city name, sight name and id.
  found.sort(
    (a, b) =>
      Number(b.mustSee) - Number(a.mustSee) ||
      a.city.localeCompare(b.city) ||
      a.name.localeCompare(b.name) ||
      a.id.localeCompare(b.id),
  );
  const total = found.length;
  const sights = found.slice(0, limit);
  return {
    query: {
      ...(cityNames ? { cities: cityNames } : {}),
      ...(category ? { category } : {}),
      ...(interest ? { interest } : {}),
      free,
      limit,
    },
    total,
    count: sights.length,
    sights,
    ...(notes.length ? { notes } : {}),
  };
}

/** The themed selection, e.g. "Temple sights", "Free sights tagged history", "Sights". */
function selectionLabel(q: CollectionResult['query']): string {
  let label: string;
  if (q.category && q.interest) label = `${q.category} sights tagged ${q.interest}`;
  else if (q.category) label = `${q.category} sights`;
  else if (q.interest) label = `sights tagged ${q.interest}`;
  else label = 'sights';
  label = `${label[0].toUpperCase()}${label.slice(1)}`;
  return q.free ? `Free ${label[0].toLowerCase()}${label.slice(1)}` : label;
}

const placesLabel = (q: CollectionResult['query'], lower = false): string => {
  if (q.cities?.length) return `${lower ? 'in' : 'In'} ${joinNames(q.cities)}`;
  return lower ? 'across all cities' : 'Across all cities';
};

/** Plain-text list grouped by city: a heading per city and one line per sight, with the why line. */
export function collectionSummary(r: CollectionResult): string {
  const q = r.query;
  if (!r.sights.length) {
    const filters = [
      q.category ? `category ${q.category}` : null,
      q.interest ? `interest ${q.interest}` : null,
      q.free ? 'free only' : null,
      q.cities?.length ? `in ${joinNames(q.cities)}` : 'across all cities',
    ].filter(Boolean);
    return [
      `No sights match: ${filters.join(', ')}. Try another category, interest or city${q.free ? ', or omit free' : ''}.`,
      ...(r.notes ?? []),
      DISCLAIMER,
    ].join('\n');
  }
  const count = r.total > r.count ? `showing ${r.count} of ${r.total}` : `${r.total}`;
  const head = `${selectionLabel(q)} ${placesLabel(q, true)}, grouped by city, must-see first (${count}):`;
  // Group in order of first appearance (cities with a must-see sight come first, by name), keeping
  // the ranked order within each city.
  const groups = new Map<string, CollectionSight[]>();
  for (const s of r.sights) {
    const key = `${s.city}\u0000${s.country}`;
    const list = groups.get(key);
    if (list) list.push(s);
    else groups.set(key, [s]);
  }
  const lines: string[] = [head];
  for (const rows of groups.values()) {
    lines.push(`${rows[0].city}, ${rows[0].country}`);
    for (const s of rows) {
      const facts = [s.category];
      if (s.mustSee) facts.push('must-see');
      if (s.price !== undefined) facts.push(s.price === 0 ? 'free' : `${priceText(s.price)} entry`);
      lines.push(`- ${s.name} (${s.id}), ${facts.join(', ')}${s.description ? ` — ${s.description}` : ''}`);
    }
  }
  lines.push(...(r.notes ?? []), COLLECTION_NOTE, DISCLAIMER);
  return lines.join('\n');
}
