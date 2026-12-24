// Suggest a trip (round 36): "where should I go?" from a month and a few constraints. Ranks up to
// five destinations from the dataset by how well the month fits (the dataset's best months and
// monthly climate, scored the same way as best_months), the interests and the region, and — when
// a total budget is given — by whether the trip fits it. Each suggestion carries the estimated
// mid-tier cost for the requested days and party, the suggested cities (one, or two joined by the
// fastest train when there is time), the top sights and a short reason. Pure data and logic, no I/O.
import { allDestinations } from '../data.js';
import type { BudgetTier, Destination, SuggestDestination, SuggestTripResult } from '../types.js';
import { rawClimateScore } from './bestmonths.js';
import { clip, echoList, plain } from './echo.js';
import { round } from './geo.js';
import { PlanError, planTrip } from './planner.js';
import { DISCLAIMER } from './provenance.js';
import { railReach } from './rail.js';
import {
  MAX_INTERESTS,
  canonInterest,
  canonInterests,
  knownTags,
  monthName,
  norm,
  readInterests,
  unmatchedInterests,
} from './search.js';

/** Days a suggested trip can run: 1 to 21. */
export const SUGGEST_MIN_DAYS = 1;
export const SUGGEST_MAX_DAYS = 21;
export const SUGGEST_DEFAULT_DAYS = 7;
/** Most destinations returned. */
export const SUGGEST_MAX_RESULTS = 5;
/** Party size the estimate is priced for: 1 to 6. */
export const SUGGEST_MAX_TRAVELLERS = 6;
export const SUGGEST_DEFAULT_TRAVELLERS = 2;
/** Tier every estimate is priced at: the balanced middle tier (`mid` in plan_trip). */
export const SUGGEST_TIER: BudgetTier = 'mid';
/** Points added when the month is one of the city's best months, or next to one. */
export const BEST_MONTH_BONUS = 5;
export const SHOULDER_BONUS = 2;
/** Most points an interest can add. */
export const INTEREST_TAG_BONUS = 3;
export const INTEREST_POI_BONUS = 1.5;
/** Most points fitting the budget can add. */
export const BUDGET_BONUS_MAX = 2;
/** A second city joins the suggestion when the trip is at least this long and a train links one. */
export const SECOND_CITY_MIN_DAYS = 4;

const REGION_KEYS = ['asia', 'europe', 'americas', 'africa', 'middle-east', 'oceania'] as const;
type RegionKey = (typeof REGION_KEYS)[number];

/** Everyday names for the dataset's regions and the countries people say differently. */
const REGION_ALIASES: Record<string, RegionKey> = {
  asia: 'asia',
  asian: 'asia',
  'east asia': 'asia',
  'southeast asia': 'asia',
  'south asia': 'asia',
  europe: 'europe',
  european: 'europe',
  eu: 'europe',
  'european union': 'europe',
  scandinavia: 'europe',
  americas: 'americas',
  america: 'americas',
  'north america': 'americas',
  'south america': 'americas',
  'central america': 'americas',
  'latin america': 'americas',
  caribbean: 'americas',
  africa: 'africa',
  african: 'africa',
  'middle east': 'middle-east',
  'middle-east': 'middle-east',
  mideast: 'middle-east',
  oceania: 'oceania',
  australia: 'oceania',
  pacific: 'oceania',
};

const COUNTRY_ALIASES: Record<string, string> = {
  usa: 'United States',
  us: 'United States',
  'united states of america': 'United States',
  uk: 'United Kingdom',
  'great britain': 'United Kingdom',
  britain: 'United Kingdom',
  uae: 'United Arab Emirates',
  emirates: 'United Arab Emirates',
  holland: 'Netherlands',
  korea: 'South Korea',
  'south korea': 'South Korea',
  'north korea': 'North Korea',
  czechia: 'Czechia',
  'czech republic': 'Czechia',
  vietnam: 'Vietnam',
  'viet nam': 'Vietnam',
  russia: 'Russia',
  'ivory coast': 'Ivory Coast',
  'cote d ivoire': 'Ivory Coast',
  'timor leste': 'Timor-Leste',
  'east timor': 'Timor-Leste',
};

export interface SuggestTripParams {
  /** 1 (January) to 12 (December), or a month name such as October or Oct. Required. */
  month: number | string;
  /** Trip length in days, 1 to 21; default 7. */
  days?: number;
  /** Total budget for the whole trip in US dollars; optional. */
  budget?: number;
  /** Party size, 1 to 6; default 2. */
  travellers?: number;
  /** A continent or area (Europe, Asia, ...) or a country (Japan, Italy, ...); optional. */
  region?: string;
  /** Interests as a list or as text like "beach, food"; optional. */
  interests?: string | string[];
}

/** Read the month argument: a whole number 1-12 or a month name (at least three letters). */
export function parseMonth(input: unknown): number {
  if (typeof input === 'number') {
    if (Number.isInteger(input) && input >= 1 && input <= 12) return input;
    throw new PlanError('month must be a whole number from 1 to 12 (1 = January, 12 = December), or a month name such as October.');
  }
  if (typeof input === 'string') {
    const raw = plain(input);
    if (!raw) throw new PlanError('Give a month to suggest a trip for: a number from 1 to 12 or a name such as October.');
    const q = norm(raw);
    if (/^\d+$/.test(q)) {
      const n = Number(q);
      if (n >= 1 && n <= 12) return n;
    }
    for (let m = 1; m <= 12; m++) if (norm(monthName(m)) === q) return m;
    if (q.length >= 3) {
      const hits: number[] = [];
      for (let m = 1; m <= 12; m++) if (norm(monthName(m)).startsWith(q)) hits.push(m);
      if (hits.length === 1) return hits[0];
    }
    throw new PlanError(
      `Unknown month "${clip(raw)}". Give a month as a number from 1 to 12 or a name such as October (January to December).`,
    );
  }
  throw new PlanError('Give a month to suggest a trip for: a number from 1 to 12 or a name such as October.');
}

interface RegionFilter {
  /** The text the caller typed, cleaned and capped for echoing. */
  text: string;
  region?: RegionKey;
  country?: string;
}

/**
 * Read the region text: a continent/area, a country name or alias, or (for convenience) an
 * interest such as "beach" or "food", which is handed back as an interest instead.
 */
function readRegion(text: string, dests: Destination[], known: Set<string>): RegionFilter | { interest: string } {
  const raw = plain(text);
  if (!raw) throw new PlanError('region cannot be empty; give a continent or area such as Europe, or a country such as Japan.');
  const q = norm(raw);
  if (Object.hasOwn(REGION_ALIASES, q)) return { text: clip(raw), region: REGION_ALIASES[q] };
  const countryAlias = Object.hasOwn(COUNTRY_ALIASES, q) ? norm(COUNTRY_ALIASES[q]) : q;
  const country = dests.find((d) => norm(d.country) === countryAlias || norm(d.country) === q);
  if (country) return { text: clip(raw), country: country.country };
  const asInterest = canonInterest(raw, known);
  if (known.has(asInterest)) return { interest: raw };
  throw new PlanError(
    `Unknown region "${clip(raw)}". Use a continent or area (Europe, Asia, Americas, Africa, Middle East, Oceania) or a country such as Japan.`,
  );
}

/** Split free text on commas, semicolons, ampersands, plus signs and the word "and". */
const splitList = (s: string): string[] =>
  s
    .split(/\s*(?:,|;|&|\+|\band\b)\s*/i)
    .map((x) => x.trim())
    .filter(Boolean);

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
const money = (n: number): string => `$${Math.round(n).toLocaleString('en-US')}`;
const showScore = (n: number): string => String(Number(n.toFixed(2)));

const matchesInterest = (d: Destination, t: string): boolean =>
  d.tags.includes(t) || d.pois.some((p) => p.tags.includes(t) || p.category === t);

/** The fastest rail neighbour of a city, preferring one whose best months include the trip month. */
function secondCity(d: Destination, month: number, dests: Destination[]): Destination | undefined {
  const byId = new Map(dests.map((x) => [x.id, x]));
  const options = railReach(d.id)
    .map((r) => ({ r, dest: byId.get(r.id) }))
    .filter((x): x is { r: (typeof x)['r']; dest: Destination } => Boolean(x.dest) && x.dest!.id !== d.id);
  if (!options.length) return undefined;
  options.sort(
    (a, b) =>
      Number(b.dest.bestMonths.includes(month)) - Number(a.dest.bestMonths.includes(month)) ||
      a.r.hours - b.r.hours ||
      a.dest.name.localeCompare(b.dest.name),
  );
  return options[0].dest;
}

/** Estimated cost of the suggested cities for the whole party, at the balanced (mid) tier. */
function estimateCost(cities: Destination[], days: number, travellers: number, dests: Destination[]): number {
  const trip = planTrip(
    { destinations: cities.map((c) => ({ query: c.name })), days, travellers, style: SUGGEST_TIER },
    dests,
  );
  return trip.budget.total;
}

/**
 * Rank up to five destinations for a month and optional constraints. Deterministic: higher score
 * first, then name. Bad input (an unknown month, days outside 1-21, a non-positive budget, an
 * unknown region) is a PlanError with a clear message.
 */
export function suggestTrip(params: SuggestTripParams, dests: Destination[] = allDestinations()): SuggestTripResult {
  const month = parseMonth(params.month);
  const days = params.days === undefined ? SUGGEST_DEFAULT_DAYS : params.days;
  if (!Number.isInteger(days) || days < SUGGEST_MIN_DAYS || days > SUGGEST_MAX_DAYS) {
    throw new PlanError(`days must be a whole number from ${SUGGEST_MIN_DAYS} to ${SUGGEST_MAX_DAYS}.`);
  }
  const travellers = params.travellers === undefined ? SUGGEST_DEFAULT_TRAVELLERS : params.travellers;
  if (!Number.isInteger(travellers) || travellers < 1 || travellers > SUGGEST_MAX_TRAVELLERS) {
    throw new PlanError(`travellers must be a whole number from 1 to ${SUGGEST_MAX_TRAVELLERS}.`);
  }
  let budget: number | undefined;
  if (params.budget !== undefined) {
    if (typeof params.budget !== 'number' || !Number.isFinite(params.budget) || params.budget <= 0) {
      throw new PlanError('budget must be a positive number of US dollars for the whole trip.');
    }
    budget = Math.round(params.budget);
  }

  const notes: string[] = [];
  const known = knownTags(dests);

  // Interests: a list or text, mapped onto the dataset's tags the way explore_destinations does.
  const rawInterests: string[] =
    typeof params.interests === 'string'
      ? splitList(plain(params.interests))
      : Array.isArray(params.interests)
        ? params.interests.filter((x): x is string => typeof x === 'string').flatMap((x) => splitList(plain(x)))
        : [];
  const typed = readInterests([...new Set(rawInterests.map((t) => t.toLowerCase().trim()).filter(Boolean))]);
  if (typed.dropped) notes.push(`Only the first ${MAX_INTERESTS} interests were read; ${typed.dropped} more were left out.`);

  // Region: a continent, a country, or a word that is really an interest ("beach").
  let filter: RegionFilter | undefined;
  if (params.region !== undefined) {
    if (typeof params.region !== 'string') throw new PlanError('region must be text: a continent or area such as Europe, or a country such as Japan.');
    const parsed = readRegion(params.region, dests, known);
    if ('interest' in parsed) typed.list.push(parsed.interest);
    else filter = parsed;
  }
  const interests = canonInterests(typed.list, dests);
  const unmatched = unmatchedInterests(interests, dests);
  if (unmatched.length) {
    notes.push(
      `Nothing is tagged ${echoList(unmatched)}, so ${unmatched.length === 1 ? 'that interest' : 'those interests'} did not affect the ranking. Tags that work include food, history, art, nature, nightlife, hiking, beach and family.`,
    );
  }

  // Only interests the dataset knows narrow the pool; unknown words were already reported and ignored.
  const activeInterests = interests.filter((t) => !unmatched.includes(t));
  // Candidates: the region/country and interest filters narrow the pool before scoring.
  const pool = dests.filter((d) => {
    if (filter?.region && d.region !== filter.region) return false;
    if (filter?.country && d.country !== filter.country) return false;
    if (activeInterests.length && !activeInterests.some((t) => matchesInterest(d, t))) return false;
    return true;
  });
  if (!pool.length) {
    notes.push('No destination matches those filters; try a wider region or fewer interests.');
  }

  interface Scored {
    dest: Destination;
    score: number;
    bestMonth: boolean;
    cities: Destination[];
    estimatedCost: number;
    budgetFit: boolean | null;
    sights: string[];
    reason: string;
  }

  const scored: Scored[] = pool.map((d) => {
    const avgHighC = d.climate?.avgHighC?.[month - 1];
    const rainyDays = d.climate?.rainyDays?.[month - 1];
    const climate =
      typeof avgHighC === 'number' && Number.isFinite(avgHighC) && typeof rainyDays === 'number' && Number.isFinite(rainyDays)
        ? rawClimateScore(avgHighC, rainyDays)
        : 0;

    const bestMonth = d.bestMonths.includes(month);
    const shoulder = !bestMonth && d.bestMonths.some((m) => Math.min(Math.abs(m - month), 12 - Math.abs(m - month)) === 1);
    let score = climate + (bestMonth ? BEST_MONTH_BONUS : shoulder ? SHOULDER_BONUS : 0);

    const matchedTags = activeInterests.filter((t) => d.tags.includes(t));
    const matchedPois = activeInterests.filter((t) => !matchedTags.includes(t) && d.pois.some((p) => p.tags.includes(t) || p.category === t));
    score += matchedTags.length * INTEREST_TAG_BONUS + matchedPois.length * INTEREST_POI_BONUS;

    const partner = days >= SECOND_CITY_MIN_DAYS ? secondCity(d, month, dests) : undefined;
    const cities = partner ? [d, partner] : [d];
    const estimatedCost = estimateCost(cities, days, travellers, dests);
    const budgetFit = budget === undefined ? null : estimatedCost <= budget;

    const monthText = bestMonth
      ? `${monthName(month)} is among its best months`
      : shoulder
        ? `${monthName(month)} is shoulder season (best months: ${d.bestMonths.map((m) => monthName(m)).join(', ')})`
        : `${monthName(month)} is not among its best months (best: ${d.bestMonths.map((m) => monthName(m)).join(', ')})`;
    const parts: string[] = [`${monthText}.`];
    if (matchedTags.length) parts.push(`Strong for ${matchedTags.join(', ')}.`);
    else if (matchedPois.length) parts.push(`Has ${matchedPois.join(', ')} options.`);
    const costText = `Estimated ${money(estimatedCost)} for ${plural(days, 'day')} for ${plural(travellers, 'traveller')} at mid tier`;
    if (budget === undefined) parts.push(`${costText}.`);
    else if (budgetFit) parts.push(`${costText}, within your ${money(budget)} budget.`);
    else parts.push(`${costText}, ${money(estimatedCost - budget)} over your ${money(budget)} budget.`);

    const sights = [...d.pois]
      .sort((a, b) => {
        const am = activeInterests.filter((t) => a.tags.includes(t) || a.category === t).length;
        const bm = activeInterests.filter((t) => b.tags.includes(t) || b.category === t).length;
        return bm - am;
      })
      .slice(0, 3)
      .map((p) => p.name);
    const cityNames = cities.map((c) => c.name);
    parts.push(`Suggested ${cityNames.length === 1 ? 'city' : 'cities'}: ${cityNames.join(' and ')}.`);
    if (sights.length) parts.push(`Top sights: ${sights.join(', ')}.`);

    return {
      dest: d,
      score: round(score, 2),
      bestMonth,
      cities,
      estimatedCost,
      budgetFit,
      sights,
      reason: parts.join(' '),
    };
  });

  // A budget filters out what does not fit; if nothing fits, the closest options come back annotated.
  let ranked = scored;
  let overOnly = false;
  if (budget !== undefined) {
    const within = scored.filter((s) => s.budgetFit);
    if (within.length) {
      // Within budget, more headroom scores a little higher.
      ranked = within.map((s) => ({
        ...s,
        score: round(s.score + Math.min(BUDGET_BONUS_MAX, ((budget! - s.estimatedCost) / budget!) * 2), 2),
      }));
    } else if (scored.length) {
      overOnly = true;
      notes.push(
        `Nothing fits a ${money(budget)} budget for ${plural(days, 'day')} for ${plural(travellers, 'traveller')}; showing the options closest to it, all over budget.`,
      );
      ranked = [...scored].sort((a, b) => a.estimatedCost - b.estimatedCost || a.dest.name.localeCompare(b.dest.name));
    }
  }
  if (!overOnly) ranked = [...ranked].sort((a, b) => b.score - a.score || a.dest.name.localeCompare(b.dest.name));
  const top = ranked.slice(0, SUGGEST_MAX_RESULTS);

  const destinations: SuggestDestination[] = top.map((s) => ({
    id: s.dest.id,
    name: s.dest.name,
    country: s.dest.country,
    region: s.dest.region,
    score: s.score,
    bestMonth: s.bestMonth,
    bestMonths: s.dest.bestMonths,
    estimatedCost: s.estimatedCost,
    budgetFit: s.budgetFit,
    sights: s.sights,
    cities: s.cities.map((c) => c.name),
    reason: s.reason,
    lat: s.dest.lat,
    lon: s.dest.lon,
  }));

  return {
    kind: 'suggest',
    query: {
      month,
      monthName: monthName(month),
      days,
      travellers,
      ...(budget !== undefined ? { budget } : {}),
      ...(filter ? { region: filter.text } : {}),
      interests,
    },
    destinations,
    ...(notes.length ? { notes } : {}),
  };
}

/** Plain-text suggestions for hosts that only show text; the same figures are in structuredContent. */
export function suggestTripSummary(r: SuggestTripResult): string {
  const q = r.query;
  const details = [
    plural(q.travellers, 'traveller'),
    'mid tier',
    ...(q.budget !== undefined ? [`budget ${money(q.budget)}`] : []),
    ...(q.region ? [`region ${q.region}`] : []),
    ...(q.interests.length ? [`interests ${q.interests.join(', ')}`] : []),
  ];
  const head = `Where to go in ${q.monthName} for ${plural(q.days, 'day')} (${details.join(', ')}):`;
  if (!r.destinations.length) {
    return [
      head,
      `No destinations match those filters. Try a different month, a wider region or fewer interests.`,
      ...(r.notes ?? []),
      DISCLAIMER,
    ].join('\n');
  }
  const rows = r.destinations.map((d, i) => `${i + 1}. ${d.name}, ${d.country} — score ${showScore(d.score)}. ${d.reason}`);
  return [
    head,
    ...rows,
    'Costs are mid-tier planning estimates for the suggested cities for the whole party, including stay, food, local transport, activities and travel between the cities.',
    ...(r.notes ?? []),
    DISCLAIMER,
  ].join('\n');
}
