// The one gate between a tool result and the layouts. `structuredContent` arrives from whatever
// server or host is on the other end, and every layout reads it as a typed Trip, ExploreResult or
// SuggestTripResult:
// before round 3 (2026-12-12) a missing field or a null day threw inside the layout (all three,
// 36 of 39 malformed cases), a string where a number belongs printed "$NaN", and nothing bounded
// how many cards a result could ask for. `readModel` checks the shape the layouts read, with the
// server's own limits as bounds, and says what is wrong instead.
import type { CompareResult } from '../../../backend/src/types';
import type { ExploreResult, SuggestTripResult, Trip } from '../../../backend/src/types';
import type { ViewModel } from './types';

/** Returns a path to the first problem, or undefined when the value fits. */
type Check = (v: unknown, path: string) => string | undefined;

/** Longest text a single field may carry (the dataset's longest blurb is well under 1 000). */
const TEXT_MAX = 2000;

const str: Check = (v, p) => (typeof v === 'string' && v.length <= TEXT_MAX ? undefined : p);
const num: Check = (v, p) => (typeof v === 'number' && Number.isFinite(v) ? undefined : p);
/** A calendar month (1-12): `monthName()` formats the weather month, and blows up on a huge number. */
const monthOf: Check = (v, p) => (typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 12 ? undefined : p);
/** A real YYYY-MM-DD date: `fmtDate()` throws on any string that is not one, or not a real day. */
const dateStr: Check = (v, p) => {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return p;
  const d = new Date(`${v}T00:00:00Z`);
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === v ? undefined : p;
};
const bool: Check = (v, p) => (typeof v === 'boolean' ? undefined : p);
const oneOf = (...values: string[]): Check => (v, p) => (typeof v === 'string' && values.includes(v) ? undefined : p);
const opt = (c: Check): Check => (v, p) => (v === undefined ? undefined : c(v, p));
/** A value that may be null (a suggest result's `budgetFit` is null without a budget). */
const orNull = (c: Check): Check => (v, p) => (v === null ? undefined : c(v, p));
const arr = (c: Check, max: number): Check => (v, p) => {
  if (!Array.isArray(v) || v.length > max) return p;
  for (let i = 0; i < v.length; i++) {
    const bad = c(v[i], `${p}[${i}]`);
    if (bad) return bad;
  }
  return undefined;
};
const obj = (shape: Record<string, Check>): Check => (v, p) => {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return p;
  for (const [k, c] of Object.entries(shape)) {
    const bad = c((v as Record<string, unknown>)[k], `${p}.${k}`);
    if (bad) return bad;
  }
  return undefined;
};

// Bounds follow the planner: 60 days, 12 cities, 24 explore results.
const tier = oneOf('budget', 'mid', 'luxury');
const mode = oneOf('flight', 'train', 'drive');
const weather = opt(obj({ month: monthOf, avgHighC: num, rainyDays: num }));
const months = arr(num, 12);

const legFigures = { mode, hours: num, costUSD: num, co2Kg: num, via: opt(arr(str, 12)) };
const leg = obj({
  fromId: str,
  toId: str,
  from: str,
  to: str,
  distanceKm: num,
  ...legFigures,
  alternatives: opt(arr(obj(legFigures), 3)),
  return: opt(bool),
});

const stop = obj({
  poiId: str,
  name: str,
  category: str,
  slot: oneOf('morning', 'afternoon', 'evening'),
  start: str,
  end: str,
  durationHours: num,
  costUSD: num,
  neighborhood: opt(str),
  blurb: str,
  mustSee: opt(bool),
  lat: num,
  lon: num,
});

const trip = obj({
  kind: oneOf('trip'),
  id: str,
  title: str,
  totalDays: num,
  travelers: num,
  pace: oneOf('relaxed', 'balanced', 'packed'),
  startDate: opt(dateStr),
  endDate: opt(dateStr),
  cities: arr(
    obj({ id: str, name: str, country: str, countryCode: str, days: num, tagline: str, bestMonths: months, inSeason: opt(bool), weather, lat: num, lon: num }),
    12,
  ),
  legs: arr(leg, 12),
  days: arr(
    obj({
      day: num,
      date: opt(dateStr),
      destinationId: str,
      city: str,
      title: str,
      stops: arr(stop, 24),
      walkKm: num,
      costUSD: num,
      note: opt(str),
      travel: opt(leg),
      returnTravel: opt(leg),
    }),
    60,
  ),
  budget: obj({
    tier,
    travelers: num,
    total: num,
    perPerson: num,
    perPersonPerDay: num,
    breakdown: obj({ stay: num, food: num, localTransport: num, activities: num, intercity: num }),
    byCity: arr(obj({ id: str, name: str, total: num }), 12),
    alternatives: obj({ budget: num, mid: num, luxury: num }),
    limit: opt(num),
    fits: opt(bool),
    delta: opt(num),
  }),
  totals: obj({ distanceKm: num, co2Kg: num, stops: num, walkKm: num }),
  tips: arr(str, 100),
  warnings: arr(str, 100),
  // Sent back as is on a re-plan; the layouts read the switches from it.
  request: obj({
    destinations: arr(obj({ query: str, days: opt(num) }), 12),
    travelers: num,
    style: opt(tier),
    budgetUSD: opt(num),
    pace: oneOf('relaxed', 'balanced', 'packed'),
    interests: arr(str, 24),
    startDate: opt(str),
    month: opt(num),
    excludePois: arr(str, 1000),
    travelMode: opt(oneOf('auto', 'train')),
    returnToStart: opt(bool),
    // The traveller's order of days and stops (ui/reorder.ts reads it to build the next move).
    order: opt(arr(obj({ city: str, days: arr(arr(str, 24), 60) }), 12)),
    // Must-see sights the request lists (ui/mustsee.ts reads it to pin and unpin stops): at most
    // 12, the planner's limit, each a sight id or a name.
    mustSee: opt(arr(str, 12)),
  }),
});

const explore = obj({
  kind: oneOf('explore'),
  query: obj({
    month: opt(num),
    interests: arr(str, 24),
    maxDailyUSD: opt(num),
    region: opt(str),
    style: tier,
    limit: num,
    fromCity: opt(str),
    maxHours: opt(num),
  }),
  total: num,
  results: arr(
    obj({
      id: str,
      name: str,
      country: str,
      countryCode: str,
      region: str,
      tagline: str,
      tags: arr(str, 40),
      bestMonths: months,
      inSeason: opt(bool),
      weather,
      dailyUSD: num,
      idealDays: num,
      score: num,
      reasons: arr(str, 20),
      highlights: arr(str, 10),
      lat: num,
      lon: num,
      railHours: opt(num),
      railVia: opt(arr(str, 12)),
      doorToDoorHours: opt(num),
    }),
    24,
  ),
  notes: opt(arr(str, 10)),
});

// Bounds follow suggest_trip: 5 destinations, 3 top sights, 2 suggested cities, 21 days, 6 travellers.
const suggest = obj({
  kind: oneOf('suggest'),
  query: obj({
    month: num,
    monthName: str,
    days: num,
    travellers: num,
    budget: opt(num),
    region: opt(str),
    interests: arr(str, 24),
  }),
  destinations: arr(
    obj({
      id: str,
      name: str,
      country: str,
      region: str,
      score: num,
      bestMonth: bool,
      bestMonths: months,
      estimatedCost: num,
      budgetFit: orNull(bool),
      sights: arr(str, 3),
      cities: arr(str, 2),
      reason: str,
      lat: num,
      lon: num,
    }),
    5,
  ),
  notes: opt(arr(str, 10)),
});

// Bounds follow compare_trips: two plan_trip sides (60 days, 12 cities), three tiers.
const winner = oneOf('a', 'b', 'tie');
const tierFigures = obj({ total: num, perPerson: num, perPersonPerDay: num });
const compareSide = obj({
  title: str,
  cities: arr(str, 12),
  days: num,
  budget: obj({
    tier,
    travelers: num,
    tiers: obj({ budget: tierFigures, mid: tierFigures, luxury: tierFigures }),
    chosen: tierFigures,
  }),
  travel: obj({
    legs: arr(obj({ from: str, to: str, mode, hours: num }), 12),
    totalHours: num,
    modes: arr(obj({ mode, hours: num }), 3),
    summary: str,
  }),
  sights: num,
  // Added in round 38; an older result without it still renders (the row reads "None requested").
  mustSee: opt(arr(str, 12)),
  firstCity: obj({
    id: str,
    name: str,
    country: str,
    bestMonths: months,
    bestMonthsText: str,
    avgHighC: arr(num, 12),
    rainyDays: arr(num, 12),
    travelMonth: opt(obj({ month: num, name: str, avgHighC: num, rainyDays: num })),
    note: str,
  }),
});
const comparison = obj({
  kind: oneOf('comparison'),
  a: compareSide,
  b: compareSide,
  differences: obj({
    days: num,
    sights: num,
    travelHours: num,
    budget: obj({ budget: tierFigures, mid: tierFigures, luxury: tierFigures }),
    cheaperPerDay: winner,
    cheaperTotal: winner,
    moreTravel: winner,
    moreSights: winner,
    longer: winner,
  }),
});

/**
 * What a tool result asks the view to show: a model the layouts can render, `undefined` for a
 * result that is not a trip, an explore list, a suggest list or a comparison (nothing to draw), or
 * `{ error }` naming the first field that does not fit, for a result that claims to be one but is
 * malformed.
 */
export function readModel(data: unknown): ViewModel | { error: string } | undefined {
  const kind = typeof data === 'object' && data !== null ? (data as { kind?: unknown }).kind : undefined;
  if (kind === 'trip') {
    const bad = trip(data, 'trip');
    return bad ? { error: bad } : { kind: 'trip', trip: data as Trip };
  }
  if (kind === 'explore') {
    const bad = explore(data, 'explore');
    return bad ? { error: bad } : { kind: 'explore', explore: data as ExploreResult };
  }
  if (kind === 'suggest') {
    const bad = suggest(data, 'suggest');
    return bad ? { error: bad } : { kind: 'suggest', suggest: data as SuggestTripResult };
  }
  if (kind === 'comparison') {
    const bad = comparison(data, 'comparison');
    return bad ? { error: bad } : { kind: 'comparison', comparison: data as CompareResult };
  }
  return undefined;
}
