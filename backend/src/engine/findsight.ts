// Find a sight anywhere in the dataset (round 33): "where is the Louvre?" searched over every
// sight's name and id in all cities. Case, accents and punctuation are ignored, small typos are
// tolerated with the same rules as resolveSight, and an optional city narrows the search. Exact
// names come first, then prefix and substring hits, then by city name. Pure data and logic, no I/O.
import { allDestinations } from '../data.js';
import type { Destination, Poi } from '../types.js';
import { clip, head, plain } from './echo.js';
import { PlanError } from './planner.js';
import { DISCLAIMER } from './provenance.js';
import { norm, resolveDestination, sightKeys, typoDistance } from './search.js';

/** Most matches `find_sight` returns. */
export const FIND_SIGHT_LIMIT = 20;
/** Longest query `find_sight` accepts, in characters. */
export const FIND_SIGHT_QUERY_MAX = 60;
/** Close suggestions given when nothing matches. */
export const FIND_SIGHT_SUGGESTIONS = 3;

/** One sight found: where it is and how to name it back to the planner (its id). */
export interface SightHit {
  id: string;
  name: string;
  city: string;
  country: string;
}

export interface FindSightParams {
  /** A sight name or id, or part of one. */
  query: string;
  /** Narrow the search to one city, as a name, id or alias. */
  city?: string;
}

export interface FindSightResult {
  /** The query as searched, cleaned and capped. */
  query: string;
  /** The city searched, by its dataset name; null when every city was searched. */
  city: string | null;
  /** Up to FIND_SIGHT_LIMIT matches, best first. */
  matches: SightHit[];
  /** How many sights matched before the limit cut the list. */
  total: number;
  /** Up to three close sights ("Name (City)") when nothing matched; absent otherwise. */
  suggestions?: string[];
}

/** Letters that Unicode decomposition leaves whole, folded to the plain spelling: 'Sacre-Cœur' -> 'sacre coeur'. */
const foldKey = (s: string): string => norm(s).replace(/œ/g, 'oe').replace(/æ/g, 'ae').replace(/ß/g, 'ss');

// A search reads every sight's keys once per call, and norm() is the costly part, so they are kept.
const findKeyCache = new WeakMap<Poi, string[]>();
function findKeys(p: Poi): string[] {
  let keys = findKeyCache.get(p);
  if (!keys) findKeyCache.set(p, (keys = [...new Set(sightKeys(p).map(foldKey))]));
  return keys;
}

/** How a sight matched: lower is closer to what was typed. */
const EXACT_NAME = 0;
const EXACT_PART = 1;
const PREFIX = 2;
const WORD_START = 3;
const SUBSTRING = 4;
const QUERY_MENTIONS = 5;
const TYPO = 6;

interface Ranked {
  dest: Destination;
  poi: Poi;
  tier: number;
  /** Edits from the query to the closest key; 0 unless the match is a typo. */
  dist: number;
  /** For a query that mentions a whole sight name: the length of the name it mentions. */
  keyLen: number;
}

/**
 * The exact, prefix and substring tiers for one sight, or undefined when none of its keys holds the
 * query. The first two keys are the sight's id and name; the rest are the parts of a combined name.
 */
function classify(q: string, keys: string[]): number | undefined {
  let partExact = false;
  let prefix = false;
  let word = false;
  let substring = false;
  const spaced = ` ${q}`;
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    if (k === q) {
      if (i < 2) return EXACT_NAME;
      partExact = true;
    } else if (k.startsWith(q)) prefix = true;
    else if (k.includes(spaced)) word = true;
    else if (k.includes(q)) substring = true;
  }
  if (partExact) return EXACT_PART;
  if (prefix) return PREFIX;
  if (word) return WORD_START;
  if (substring) return SUBSTRING;
  return undefined;
}

/** Edits from the query to the closest key that starts with the same letter (a slip rarely changes it). */
function typoOf(q: string, keys: string[], cap: number): number {
  let best = Infinity;
  for (const k of keys) {
    if (k[0] !== q[0]) continue;
    const d = typoDistance(q, k, cap);
    if (d < best) best = d;
  }
  return best;
}

/** Exact names first, then prefix and substring; a typo by edits; then by city name, sight name and id. */
function byRank(a: Ranked, b: Ranked): number {
  return (
    a.tier - b.tier ||
    a.dist - b.dist ||
    // A longer name the query mentions is the closer match: 'louvre museum' before 'museum'.
    (a.tier === QUERY_MENTIONS ? b.keyLen - a.keyLen : 0) ||
    a.dest.name.localeCompare(b.dest.name) ||
    a.poi.name.localeCompare(b.poi.name) ||
    a.poi.id.localeCompare(b.poi.id)
  );
}

/** Words too common to say a sight is close: every other name holds "the". */
const STOP_WORDS = new Set('the and for with from near of in at to on a an by'.split(' '));

/**
 * The closest sights for the no-match message, labelled "Name (City)": those sharing a word with
 * the query first (so "louvre pyramid" suggests the Louvre before an unrelated name a few edits
 * away), then those within the typo cap of the whole query, by edits and label.
 */
function closeSuggestions(q: string, sights: Array<{ dest: Destination; poi: Poi }>, cap: number): string[] {
  const words = q.split(' ').filter((w) => w.length >= 3 && !STOP_WORDS.has(w));
  const shared: Array<{ label: string; hits: number; dist: number }> = [];
  const near: Array<{ label: string; dist: number }> = [];
  for (const x of sights) {
    const keys = findKeys(x.poi);
    let dist = Infinity;
    for (const k of keys) {
      const d = typoDistance(q, k, cap);
      if (d < dist) dist = d;
    }
    let hits = 0;
    for (const w of words) {
      const slack = w.length >= 10 ? 2 : w.length >= 6 ? 1 : 0;
      const hit = keys.some(
        (k) => k.includes(w) || (slack > 0 && k.split(' ').some((kw) => kw.length >= 3 && typoDistance(w, kw, slack) <= slack)),
      );
      if (hit) hits++;
    }
    const label = `${x.poi.name} (${x.dest.name})`;
    if (hits) shared.push({ label, hits, dist });
    else if (dist <= cap) near.push({ label, dist });
  }
  if (shared.length) {
    return shared
      .sort((a, b) => b.hits - a.hits || a.dist - b.dist || a.label.localeCompare(b.label))
      .slice(0, FIND_SIGHT_SUGGESTIONS)
      .map((x) => x.label);
  }
  return near
    .sort((a, b) => a.dist - b.dist || a.label.localeCompare(b.label))
    .slice(0, FIND_SIGHT_SUGGESTIONS)
    .map((x) => x.label);
}

/**
 * Find a sight by name or id across every city (or one city). Exact name or id hits rank first,
 * then the parts of a combined name, prefix and substring hits, then small typos; ties go by city
 * name. No match is an empty list with up to 3 close suggestions, not an error; an empty query or
 * an unknown city is a PlanError.
 */
export function findSight(params: FindSightParams, dests: Destination[] = allDestinations()): FindSightResult {
  const raw = typeof params.query === 'string' ? params.query : '';
  const query = head(plain(raw), FIND_SIGHT_QUERY_MAX);
  if (!query) throw new PlanError('Give a sight name or id to search for, for example Louvre.');
  const q = foldKey(query);
  // A query that normalizes to nothing ("%", "...", "—", an emoji) would be a substring of every
  // key and matched the whole dataset; ask for a name instead.
  if (!q) throw new PlanError('Give a sight name or id to search for, for example Louvre.');
  const cityText = typeof params.city === 'string' ? plain(params.city) : '';
  let city: Destination | undefined;
  if (cityText) {
    const resolved = resolveDestination(cityText, dests);
    if (!resolved.match) {
      const hint = resolved.suggestions.length ? ` Did you mean: ${resolved.suggestions.join(', ')}?` : '';
      throw new PlanError(`Not in the TripCanvas dataset yet: ${clip(cityText)}.${hint}`);
    }
    city = resolved.match;
  }
  const scope = city ? [city] : dests;
  const sights: Array<{ dest: Destination; poi: Poi }> = [];
  for (const dest of scope) for (const poi of dest.pois) sights.push({ dest, poi });

  // Typo rules as in resolveSight: one slip for ordinary names, two only for long ones.
  const cap = Math.max(3, q.length / 2);
  const allowed = q.length >= 10 ? 2 : q.length >= 5 ? 1 : 0;
  const words = ` ${q} `;
  const strong: Ranked[] = [];
  const fuzzy: Ranked[] = [];
  for (const x of sights) {
    const keys = findKeys(x.poi);
    const tier = classify(q, keys);
    if (tier !== undefined) {
      strong.push({ ...x, tier, dist: 0, keyLen: 0 });
      continue;
    }
    // The query mentions a whole sight name: 'the louvre museum on a rainy day'.
    const mentioned = Math.max(0, ...keys.filter((k) => k.length >= 4 && words.includes(` ${k} `)).map((k) => k.length));
    if (mentioned) {
      strong.push({ ...x, tier: QUERY_MENTIONS, dist: 0, keyLen: mentioned });
      continue;
    }
    const dist = typoOf(q, keys, cap);
    if (dist <= allowed) fuzzy.push({ ...x, tier: TYPO, dist, keyLen: 0 });
  }
  // A typo is offered only when nothing matches as typed: next to an exact hit it is only noise.
  const ranked = (strong.length ? strong : fuzzy).sort(byRank);
  const matches: SightHit[] = ranked.slice(0, FIND_SIGHT_LIMIT).map((x) => ({
    id: x.poi.id,
    name: x.poi.name,
    city: x.dest.name,
    country: x.dest.country,
  }));
  const result: FindSightResult = { query, city: city ? city.name : null, matches, total: ranked.length };
  if (!matches.length) {
    // Close suggestions from the city searched; when it has none, from the whole dataset, labelled with the city.
    let suggestions = closeSuggestions(q, sights, cap);
    if (!suggestions.length && city) {
      const everywhere: Array<{ dest: Destination; poi: Poi }> = [];
      for (const dest of dests) for (const poi of dest.pois) everywhere.push({ dest, poi });
      suggestions = closeSuggestions(q, everywhere, cap);
    }
    if (suggestions.length) result.suggestions = suggestions;
  }
  return result;
}

/** A numbered list for hosts that only show text; the same hits are in structuredContent. */
export function findSightSummary(r: FindSightResult): string {
  const where = r.city ? ` in ${r.city}` : '';
  if (!r.matches.length) {
    const hint = r.suggestions?.length
      ? ` Did you mean: ${r.suggestions.join(', ')}?`
      : ' Try a different spelling or a shorter word.';
    return `No sight matches "${r.query}"${where}.${hint}`;
  }
  const shown = r.total > r.matches.length ? `showing ${r.matches.length} of ${r.total}` : `${r.matches.length}`;
  const head = `Sights matching "${r.query}"${where} (${shown}):`;
  const rows = r.matches.map((m, i) => `${i + 1}. ${m.name} (${m.id}), ${m.city}, ${m.country}.`);
  return [head, ...rows, DISCLAIMER].join('\n');
}
