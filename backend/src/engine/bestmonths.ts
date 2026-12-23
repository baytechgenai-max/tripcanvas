// Best months to go (round 34): "when should I go to Tokyo, or Tokyo and Kyoto?" Every month the
// caller allows is scored from the dataset's monthly climate (average high and rainy days) and the
// months come back ranked best first, each with the per-city figures behind the score. The score is
// deliberately simple and stated in every answer: start at 10, lose 0.5 per °C the average high is
// outside the comfortable 18-26°C band and 0.25 per rainy day; several cities are averaged. Pure
// data and logic, no I/O.
import { allDestinations } from '../data.js';
import type { Destination } from '../types.js';
import { clip, echoList, plain } from './echo.js';
import { MAX_DAYS, PlanError } from './planner.js';
import { DISCLAIMER } from './provenance.js';
import { monthName, resolveDestination } from './search.js';

/** Most cities `best_months` scores at once. */
export const BEST_MONTHS_MAX_CITIES = 6;
/** Trip length the text is framed for when the caller gives none. */
export const BEST_MONTHS_DEFAULT_DAYS = 7;
/** Average highs inside this band (inclusive) cost no points. */
export const COMFORT_LOW_C = 18;
export const COMFORT_HIGH_C = 26;
/** Points lost per °C the average high is below 18°C or above 26°C. */
export const TEMP_PENALTY_PER_C = 0.5;
/** Points lost per rainy day in the month. */
export const RAIN_PENALTY_PER_DAY = 0.25;

/** The scoring rule, said in the text so the numbers are never a black box. */
export const SCORE_RULE =
  'Score: 10 minus 0.5 per °C the average high is outside 18-26°C and 0.25 per rainy day, averaged across the cities, rounded to one decimal; higher is better.';

export interface BestMonthsCity {
  name: string;
  country: string;
}

/** One city's climate in one month: the figures that produced the score. */
export interface BestMonthsCityClimate {
  name: string;
  avgHighC: number;
  rainyDays: number;
}

export interface RankedMonth {
  /** 1 = January ... 12 = December. */
  month: number;
  name: string;
  /** 0 to 10, one decimal; the mean of the per-city scores. */
  score: number;
  /** One entry per city, in the order the caller listed them. */
  cities: BestMonthsCityClimate[];
}

export interface BestMonthsResult {
  cities: BestMonthsCity[];
  /** The months considered, best first (ties by calendar order). */
  months: RankedMonth[];
  notes?: string[];
}

export interface BestMonthsParams {
  /** 1 to 6 city names or ids, as a list or as text like "Tokyo and Kyoto". */
  cities: string | string[];
  /** Months to restrict the ranking to (1-12); omit for all twelve. */
  months?: number[];
  /** Trip length the answer is framed for; default 7. Does not change the climate figures. */
  days?: number;
}

const round1 = (x: number): number => Math.round((x + Number.EPSILON) * 10) / 10;

/**
 * The raw (unrounded) score of one city in one month: 10 minus the temperature penalty outside
 * 18-26°C and the rain penalty, never below 0. Exported so tests can hand-check the ranking.
 */
export function rawClimateScore(avgHighC: number, rainyDays: number): number {
  const below = Math.max(0, COMFORT_LOW_C - avgHighC);
  const above = Math.max(0, avgHighC - COMFORT_HIGH_C);
  return Math.max(0, 10 - (below + above) * TEMP_PENALTY_PER_C - rainyDays * RAIN_PENALTY_PER_DAY);
}

/** One city's score for one month, rounded to one decimal (0-10). */
export function climateScore(avgHighC: number, rainyDays: number): number {
  return round1(rawClimateScore(avgHighC, rainyDays));
}

/** Split free text on commas, semicolons, ampersands, plus signs and the word "and". */
const splitList = (s: string): string[] =>
  s
    .split(/\s*(?:,|;|&|\+|\band\b)\s*/i)
    .map((x) => x.trim())
    .filter(Boolean);

const joinNames = (names: string[]): string =>
  names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/**
 * Rank the months for one or more cities from the dataset's monthly climate.
 * An unknown city is a PlanError naming close matches; a month with no climate figures is a PlanError
 * naming the city and month.
 */
export function bestMonths(params: BestMonthsParams, dests: Destination[] = allDestinations()): BestMonthsResult {
  const rawCities: string[] =
    typeof params.cities === 'string'
      ? splitList(plain(params.cities))
      : Array.isArray(params.cities)
        ? params.cities.filter((x): x is string => typeof x === 'string').map((x) => plain(x)).filter(Boolean)
        : [];
  if (!rawCities.length) throw new PlanError('Give at least one city to rank the months for, for example Tokyo.');
  const days = params.days === undefined ? BEST_MONTHS_DEFAULT_DAYS : params.days;
  if (!Number.isInteger(days) || days < 1 || days > MAX_DAYS) {
    throw new PlanError(`days must be a whole number from 1 to ${MAX_DAYS}.`);
  }
  const notes: string[] = [];
  if (rawCities.length > BEST_MONTHS_MAX_CITIES) {
    notes.push(`Only the first ${BEST_MONTHS_MAX_CITIES} cities were scored; ${rawCities.length - BEST_MONTHS_MAX_CITIES} more were left out.`);
  }

  // Resolve every city the way plan_trip resolves destinations; an unknown one fails with suggestions.
  const cities: Destination[] = [];
  const unknown: string[] = [];
  const suggestions: string[] = [];
  for (const text of rawCities.slice(0, BEST_MONTHS_MAX_CITIES)) {
    const r = resolveDestination(text, dests);
    if (!r.match) {
      unknown.push(text);
      suggestions.push(...r.suggestions);
      continue;
    }
    if (r.via === 'fuzzy') notes.push(`Read "${clip(text)}" as ${r.match.name}.`);
    if (r.via === 'country') {
      notes.push(`${clip(text, 40)} is a country, so ${r.match.name} (its best-covered city) was scored.`);
    }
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

  // Months to consider: 1-12, or the caller's subset, deduplicated and in calendar order.
  let months = Array.from({ length: 12 }, (_, i) => i + 1);
  if (params.months !== undefined) {
    if (!Array.isArray(params.months)) throw new PlanError('months must be a list of whole numbers from 1 to 12.');
    const bad = params.months.filter((m) => !Number.isInteger(m) || m < 1 || m > 12);
    if (bad.length) throw new PlanError('months must be whole numbers from 1 to 12 (1 = January, 12 = December).');
    const picked = [...new Set(params.months)].sort((a, b) => a - b);
    if (!picked.length) throw new PlanError('months cannot be empty; give one or more months from 1 to 12, or omit it for all twelve.');
    months = picked;
  }

  const ranked: RankedMonth[] = months.map((month) => {
    const entries = cities.map((d) => {
      const avgHighC = d.climate?.avgHighC?.[month - 1];
      const rainyDays = d.climate?.rainyDays?.[month - 1];
      if (typeof avgHighC !== 'number' || !Number.isFinite(avgHighC) || typeof rainyDays !== 'number' || !Number.isFinite(rainyDays)) {
        throw new PlanError(`No climate data for ${d.name} in ${monthName(month)}; the months cannot be scored for that month.`);
      }
      return { name: d.name, avgHighC, rainyDays, raw: rawClimateScore(avgHighC, rainyDays) };
    });
    const score = round1(entries.reduce((sum, e) => sum + e.raw, 0) / entries.length);
    return {
      month,
      name: monthName(month),
      score,
      cities: entries.map(({ name, avgHighC, rainyDays }) => ({ name, avgHighC, rainyDays })),
    };
  });
  // Best first; equal scores stay in calendar order so the ranking is deterministic.
  ranked.sort((a, b) => b.score - a.score || a.month - b.month);

  return {
    cities: cities.map((d) => ({ name: d.name, country: d.country })),
    months: ranked,
    ...(notes.length ? { notes } : {}),
  };
}

/** Plain-text ranking: one line per month with the figures, then the best month and the rule. */
export function bestMonthsSummary(r: BestMonthsResult, days: number = BEST_MONTHS_DEFAULT_DAYS): string {
  const names = joinNames(r.cities.map((c) => c.name));
  const head = `Best months for ${names}, for a ${days}-day trip, best first:`;
  const rows = r.months.map((m, i) => {
    const figures = m.cities.map((c) => `${c.name} ${c.avgHighC}°C, ${plural(c.rainyDays, 'rainy day')}`).join('; ');
    return `${i + 1}. ${m.name} — ${figures}; score ${m.score.toFixed(1)}/10`;
  });
  const best = r.months[0];
  return [
    head,
    ...rows,
    `Best month: ${best.name}, score ${best.score.toFixed(1)}/10.`,
    SCORE_RULE,
    ...(r.notes ?? []),
    'Climate figures are monthly averages from the offline dataset, not a forecast.',
    DISCLAIMER,
  ].join('\n');
}
