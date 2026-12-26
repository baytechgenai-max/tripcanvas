import { allDestinations } from '../data.js';
import type {
  BudgetTier,
  DayOrder,
  DayPlan,
  Destination,
  Leg,
  LegMode,
  LeftOutCity,
  LeftOutSight,
  Pace,
  PlanRequest,
  PlannedStop,
  Poi,
  Trip,
  TripBudget,
  TripCity,
} from '../types.js';
import { centroid, haversineKm, round } from './geo.js';
import { trainTrip } from './rail.js';
import { clip, echoList, head, plain } from './echo.js';
import { canonInterests, MAX_INTERESTS, monthName, readInterests, resolveDestination, resolveSight, splitPlaces, unmatchedInterests, weatherFor } from './search.js';

/** A problem the caller (usually the model) can fix by changing the request. */
export class PlanError extends Error {
  suggestions: string[];
  constructor(message: string, suggestions: string[] = []) {
    super(message);
    this.name = 'PlanError';
    this.suggestions = suggestions;
  }
}

export interface PlanInput {
  /** A list, or free text such as "Tokyo, Kyoto and Osaka". */
  destinations: string | Array<string | { query: string; days?: number }>;
  days?: number;
  /**
   * Party size the budget is priced for, 1-6: a room is shared by two, everything else is per
   * person, and the three tiers are totals for the group. `travelers` is the older spelling of the
   * same argument (1-12); when both are given this one wins.
   */
  travellers?: number;
  travelers?: number;
  style?: BudgetTier;
  budgetUSD?: number;
  pace?: Pace;
  /** A list, or free text such as "food, history". */
  interests?: string | string[];
  startDate?: string;
  month?: number;
  optimizeRoute?: boolean;
  excludePois?: string[];
  /** 'train' takes the train wherever a rail option exists; legs then carry the flight as an alternative. */
  travelMode?: 'auto' | 'train';
  /**
   * The traveller's own order of days and stops in some cities (the view's reorder controls): for
   * each city, its days in order, each listing sight ids in visiting order. See `arrangeDays`.
   */
  order?: DayOrder[];
  /**
   * Sights the traveller must see, up to MAX_MUST_SEE: names or sight ids, matched like city names
   * (accents and small typos tolerated). Every one is scheduled and flagged on its stop; a sight in
   * a city the request did not name adds that city at the end of the trip. An unknown sight is a
   * PlanError naming the text.
   */
  mustSee?: string[];
  /**
   * Things to leave out, up to MAX_AVOID: sight names or ids matched like mustSee, and/or city
   * names matched like destinations. Avoided sights never appear in a day; an avoided city is
   * left out of the trip and said so; a city whose every sight was avoided is dropped too. Unknown
   * text, or a sight that is both mustSee and avoid, is a PlanError naming it.
   */
  avoid?: string[];
  /**
   * Come back to where you started: after the last city, travel back to the first. The return leg
   * joins the inter-city travel (legs, budget, CO2 and distance) and the last day's `returnTravel`.
   * A single-city trip has nothing to return from and says so in a warning. Default false.
   */
  returnToStart?: boolean;
}

export const PACE: Record<Pace, { maxStops: number; hours: number }> = {
  relaxed: { maxStops: 3, hours: 5.5 },
  balanced: { maxStops: 4, hours: 7.5 },
  packed: { maxStops: 6, hours: 9.5 },
};
const TIERS: BudgetTier[] = ['budget', 'mid', 'luxury'];
export const MAX_DAYS = 60;
export const MAX_CITIES = 12;
/** `travellers`, the party size the budget is priced for: 1 to 6 (rooms of two, up to three). */
export const MAX_TRAVELLERS = 6;
/** `travelers`, the older spelling of the same party size, still takes up to 12 (six rooms). */
export const MAX_TRAVELERS = 12;
/** Sight ids one day of a custom order may list (a packed day plans at most 6, plus an evening). */
export const MAX_ORDER_DAY_STOPS = 24;
/** Sight ids a whole custom order may list: 12 cities of at most 14 sights is 168. */
export const MAX_ORDER_STOPS = 200;
/** Must-see sights one request may list. */
export const MAX_MUST_SEE = 12;
/** Sights or cities one request may ask to leave out. */
export const MAX_AVOID = 24;

const clampInt = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, Math.round(n)));
/** NaN reads as "not given", so a bad number never turns into NaN days or prices. */
const given = (n: number | undefined): number | undefined => (typeof n === 'number' && !Number.isNaN(n) ? n : undefined);
const sum = (xs: number[]): number => xs.reduce((a, b) => a + b, 0);
const usd = (n: number): string => `$${Math.round(n).toLocaleString('en-US')}`;

// ---------- dates ----------

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function parseDate(s?: string): Date | undefined {
  if (typeof s !== 'string' || !s) return undefined;
  const m = DATE_RE.exec(s.trim());
  if (!m) return undefined;
  const year = Number(m[1]);
  if (year < 1) return undefined;
  const d = new Date(Date.UTC(year, Number(m[2]) - 1, Number(m[3])));
  // Date.UTC reads years 0-99 as 1900-1999, so the year is checked as well as the month and day.
  const ok = d.getUTCFullYear() === year && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]);
  return ok ? d : undefined;
}
const iso = (d: Date): string => d.toISOString().slice(0, 10);
const addDays = (d: Date, n: number): Date => new Date(d.getTime() + n * 86_400_000);

export const hoursOf = (hhmm: string): number => {
  const [h, m] = hhmm.split(':').map(Number);
  return h + m / 60;
};

export function fmtTime(hours: number): string {
  const mins = Math.round((hours * 60) / 5) * 5;
  const h = Math.floor(mins / 60) % 24;
  const m = mins % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

// ---------- request ----------

/** Split free text on commas, semicolons, ampersands, plus signs and the word "and". */
const splitList = (s: string): string[] =>
  s
    .split(/\s*(?:,|;|&|\+|\band\b)\s*/i)
    .map((x) => x.trim())
    .filter(Boolean);

type RawStop = { query: string; days?: number };

/** Read `destinations`: a list (each item one stop; blank or malformed items are dropped) or free text. */
function readDestinations(input: unknown, dests: Destination[]): RawStop[] {
  if (typeof input === 'string') return splitPlaces(plain(input), dests).map((query) => ({ query }));
  if (!Array.isArray(input)) return [];
  const out: RawStop[] = [];
  for (const d of input) {
    if (typeof d === 'string') {
      const query = plain(d);
      if (query) out.push({ query });
    } else if (d && typeof d === 'object') {
      const { query, days } = d as { query?: unknown; days?: unknown };
      if (typeof query === 'string' && plain(query)) out.push({ query: plain(query), days: given(days as number | undefined) });
    }
  }
  return out;
}

function normalize(input: PlanInput, dests: Destination[]): PlanRequest {
  if (input.pace !== undefined && !Object.hasOwn(PACE, input.pace)) {
    throw new PlanError(`pace must be one of ${Object.keys(PACE).join(', ')}.`);
  }
  if (input.style !== undefined && !TIERS.includes(input.style)) {
    throw new PlanError(`style must be one of ${TIERS.join(', ')}.`);
  }
  const start = parseDate(input.startDate);
  const month = start ? start.getUTCMonth() + 1 : input.month;
  const rawDests = readDestinations(input.destinations, dests);
  const interests = typeof input.interests === 'string'
    ? splitList(input.interests)
    : Array.isArray(input.interests)
      ? input.interests.filter((t): t is string => typeof t === 'string')
      : [];
  // Must-see sights: plain text, cut to the name limit; resolution against the dataset happens later.
  const mustSee = (Array.isArray(input.mustSee) ? input.mustSee : [])
    .filter((x): x is string => typeof x === 'string')
    .map((x) => plain(head(x, 200)))
    .filter(Boolean)
    .slice(0, MAX_MUST_SEE);
  // Things to leave out: sight names/ids and/or city names, resolved against the dataset later.
  const avoid = (Array.isArray(input.avoid) ? input.avoid : [])
    .filter((x): x is string => typeof x === 'string')
    .map((x) => plain(head(x, 200)))
    .filter(Boolean)
    .slice(0, MAX_AVOID);
  // `travellers` is the party-size spelling (1-6); `travelers` the older one (1-12) still works for
  // callers that predate it. Both default to a party of two, which is what the plan always costed.
  const party = given(input.travellers);
  const partyLegacy = given(input.travelers);
  return {
    destinations: rawDests.map((d) => ({ query: d.query, days: d.days })),
    days: given(input.days) === undefined ? undefined : clampInt(input.days!, 1, MAX_DAYS),
    travelers: clampInt(party ?? partyLegacy ?? 2, 1, party !== undefined ? MAX_TRAVELLERS : MAX_TRAVELERS),
    style: input.style,
    // At least $1: a budget under 50 cents rounded to 0, which the echoed request cannot send again.
    budgetUSD: input.budgetUSD !== undefined && input.budgetUSD > 0 ? Math.max(1, Math.round(input.budgetUSD)) : undefined,
    pace: input.pace ?? 'balanced',
    interests: [...new Set(interests.map((t) => t.toLowerCase().trim()).filter(Boolean))],
    startDate: start ? iso(start) : undefined,
    month: month !== undefined && month >= 1 && month <= 12 ? Math.round(month) : undefined,
    optimizeRoute: input.optimizeRoute ?? true,
    excludePois: [...new Set(input.excludePois ?? [])],
    ...(input.travelMode === 'train' ? { travelMode: 'train' as const } : {}),
    ...(mustSee.length ? { mustSee } : {}),
    ...(avoid.length ? { avoid } : {}),
    ...(input.returnToStart === true ? { returnToStart: true as const } : {}),
    ...readOrder(input.order),
  };
}

/**
 * The custom order, bounded and stripped of anything that is not a city id with a list of days of
 * sight ids. Ids are checked against the plan later (`arrangeDays`); here only the shape counts.
 */
function readOrder(raw: unknown): { order?: DayOrder[] } {
  if (!Array.isArray(raw)) return {};
  const out: DayOrder[] = [];
  const cities = new Set<string>();
  let budget = MAX_ORDER_STOPS;
  for (const e of raw.slice(0, MAX_CITIES)) {
    if (typeof e !== 'object' || e === null) continue;
    const { city, days } = e as { city?: unknown; days?: unknown };
    if (typeof city !== 'string' || !Array.isArray(days) || cities.has(city)) continue;
    cities.add(city);
    const list = days.slice(0, MAX_DAYS).map((d) => {
      const ids = Array.isArray(d) ? d.filter((x): x is string => typeof x === 'string').slice(0, MAX_ORDER_DAY_STOPS) : [];
      const kept = ids.slice(0, Math.max(0, budget));
      budget -= kept.length;
      return kept;
    });
    out.push({ city, days: list });
  }
  return out.length ? { order: out } : {};
}

// ---------- route ----------

interface CityStop {
  dest: Destination;
  days?: number;
}

function routeKm(route: CityStop[]): number {
  let km = 0;
  for (let i = 1; i < route.length; i++) km += haversineKm(route[i - 1].dest, route[i].dest);
  return km;
}

/** Keep the first stop fixed, then nearest-neighbour + 2-opt on the open path. */
function orderRoute(stops: CityStop[]): CityStop[] {
  if (stops.length < 3) return stops;
  const rest = stops.slice(1);
  let route: CityStop[] = [stops[0]];
  while (rest.length) {
    const last = route[route.length - 1].dest;
    let bi = 0;
    let bd = Infinity;
    rest.forEach((s, i) => {
      const d = haversineKm(last, s.dest);
      if (d < bd) {
        bd = d;
        bi = i;
      }
    });
    route.push(rest.splice(bi, 1)[0]);
  }
  let improved = true;
  while (improved) {
    improved = false;
    for (let i = 1; i < route.length - 1; i++) {
      for (let k = i + 1; k < route.length; k++) {
        const cand = [...route.slice(0, i), ...route.slice(i, k + 1).reverse(), ...route.slice(k + 1)];
        if (routeKm(cand) + 1e-6 < routeKm(route)) {
          route = cand;
          improved = true;
        }
      }
    }
  }
  return route;
}

function allocateDays(stops: CityStop[], total: number | undefined, warnings: string[]): number[] {
  // A city may take the whole trip: the request a plan echoes (and the view re-sends) carries each
  // city's days, and a cap below MAX_DAYS cut a 45-day stay to 30 on the first re-plan.
  const explicit = stops.map((s) => (s.days !== undefined ? clampInt(s.days, 1, MAX_DAYS) : undefined));
  if (total === undefined) return stops.map((s, i) => explicit[i] ?? s.dest.idealDays);

  const fixed = sum(explicit.map((d) => d ?? 0));
  const flex = stops.map((_, i) => i).filter((i) => explicit[i] === undefined);
  if (!flex.length) {
    if (fixed !== total) warnings.push(`Per-city days add up to ${fixed}, so the trip is ${fixed} days rather than ${total}.`);
    return explicit as number[];
  }
  let remaining = total - fixed;
  if (remaining < flex.length) {
    warnings.push(`${total} days is tight for ${stops.length} stops, so each city got at least one day.`);
    remaining = flex.length;
  }
  const weights = flex.map((i) => stops[i].dest.idealDays);
  const extra = remaining - flex.length;
  const raw = weights.map((w) => (extra * w) / sum(weights));
  const alloc = raw.map(Math.floor);
  let left = extra - sum(alloc);
  const byFraction = raw.map((r, i) => ({ i, frac: r - Math.floor(r) })).sort((a, b) => b.frac - a.frac);
  for (const o of byFraction) {
    if (left <= 0) break;
    alloc[o.i]++;
    left--;
  }
  const out = explicit.slice();
  flex.forEach((idx, k) => {
    out[idx] = 1 + alloc[k];
  });
  return out as number[];
}

// ---------- legs between cities ----------

const FLIGHT_MULT: Record<BudgetTier, number> = { budget: 0.8, mid: 1, luxury: 2.8 };
const TRAIN_MULT: Record<BudgetTier, number> = { budget: 0.8, mid: 1, luxury: 1.9 };
const DRIVE_MULT: Record<BudgetTier, number> = { budget: 1, mid: 1.4, luxury: 3 };

/** Past this many hours door to door the flight leads and the train becomes the alternative. */
export const TRAIN_DEFAULT_MAX_HOURS = 7;
/** A train is an option at all only when it can be done in a day. */
export const TRAIN_MAX_HOURS = 12;
/**
 * Below this straight-line distance a flight makes no sense and the leg is a short hop by road or
 * rail. Without a sourced train it is a drive, as it always was; with one, see `legMode`.
 */
export const SHORT_LEG_KM = 150;

type Train = NonNullable<ReturnType<typeof trainTrip>>;

/** Door-to-door hours by road, the figure a drive leg quotes. */
const driveHours = (km: number): number => km / 60 + 0.25;

/**
 * Whether the train is a real option for this leg. From SHORT_LEG_KM up, any train in the same
 * network that can be done in a day (as before). Below it, only a route over the sourced timetable
 * graph (rail.ts): a straight-line guess is no evidence that a train runs, so those legs stay drives.
 */
function railOption(km: number, train: Train | undefined): train is Train {
  if (!train || train.hours > TRAIN_MAX_HOURS) return false;
  return km >= SHORT_LEG_KM || (train.timetabled && train.verified);
}

function legMode(a: Destination, b: Destination, km: number, train: Train | undefined): LegMode {
  if (km < SHORT_LEG_KM) {
    // A short hop takes whichever is quicker door to door, compared at the tenth of an hour the
    // leg shows; a tie goes to the train, as rail leads within a network on longer legs too.
    return railOption(km, train) && train.hours <= round(driveHours(km), 1) ? 'train' : 'drive';
  }
  if (train && train.hours <= TRAIN_DEFAULT_MAX_HOURS) {
    if (a.countryCode === b.countryCode && km <= 1300) return 'train';
    if (a.region === 'europe' && b.region === 'europe' && km <= 700) return 'train';
  }
  return 'flight';
}

function legFigures(mode: LegMode, km: number, tier: BudgetTier, train?: Train): { hours: number; costUSD: number; co2Kg: number; via?: string[] } {
  let hours: number;
  let cost: number;
  let co2: number;
  if (mode === 'flight') {
    hours = km / 800 + 2.5; // door to door: airport time included
    cost = (50 + km * 0.08) * FLIGHT_MULT[tier];
    co2 = km * (km < 1500 ? 0.18 : 0.15);
  } else if (mode === 'train') {
    // Timed over the rail graph (see rail.ts), so a detour through a hub costs what it really takes;
    // fares and emissions follow the route's length, not the straight line.
    const t = train ?? { hours: km / 170 + 0.5, km };
    hours = t.hours;
    cost = (12 + t.km * 0.11) * TRAIN_MULT[tier];
    co2 = t.km * 0.035;
  } else {
    hours = driveHours(km);
    cost = (5 + km * 0.08) * DRIVE_MULT[tier];
    co2 = km * 0.1;
  }
  const figures = { hours: round(hours, 1), costUSD: round(cost), co2Kg: round(co2) };
  return mode === 'train' && train?.via.length ? { ...figures, via: train.via } : figures;
}

/**
 * The leg between two cities at a budget tier, with the mode the planner picks by default (train where
 * one runs and leads, otherwise flight, or a drive on a short hop) and the figures behind it. Exported
 * so `optimize_order` uses the planner's own leg builder.
 */
export function buildLeg(a: Destination, b: Destination, tier: BudgetTier): Leg {
  const km = haversineKm(a, b);
  const train = trainTrip(a, b, km);
  const mode = legMode(a, b, km, train);
  const leg: Leg = { fromId: a.id, toId: b.id, from: a.name, to: b.name, distanceKm: round(km), mode, ...legFigures(mode, km, tier, train) };
  // Where the train is an option, the leg carries the other way to go: the flight, or on a short hop the drive.
  if (railOption(km, train)) {
    const other: LegMode = mode !== 'train' ? 'train' : km < SHORT_LEG_KM ? 'drive' : 'flight';
    leg.alternatives = [{ mode: other, ...legFigures(other, km, tier, train) }];
  }
  return leg;
}

/**
 * A trip that prefers the train: each leg with a rail option takes it, whatever the distance, and the
 * flight (or on a short hop the drive) stays as the alternative. A leg with no sourced or practical
 * train keeps its mode.
 */
function preferTrain(leg: Leg): Leg {
  const alt = leg.alternatives?.find((x) => x.mode === 'train');
  if (!alt || leg.mode === 'train') return leg;
  const { mode, hours, costUSD, co2Kg } = leg;
  const train: Leg = { ...leg, mode: 'train', hours: alt.hours, costUSD: alt.costUSD, co2Kg: alt.co2Kg, alternatives: [{ mode, hours, costUSD, co2Kg }] };
  if (alt.via) train.via = alt.via;
  return train;
}

// ---------- day building ----------

/** Time to get between two stops inside a city: walk if close, otherwise transit. */
export function hopHours(km: number): number {
  return km < 1.2 ? km / 4.5 : 0.17 + km / 22;
}

export function rankPois(dest: Destination, interests: string[], exclude: Set<string>): Poi[] {
  const n = dest.pois.length;
  return dest.pois
    .map((p, idx) => ({
      p,
      // Data files list POIs most-iconic first; interests can promote anything above that.
      score: (n - idx) / n + interests.filter((t) => p.tags.includes(t) || p.category === t).length * 1.5,
    }))
    .filter((x) => !exclude.has(x.p.id))
    .sort((a, b) => b.score - a.score)
    .map((x) => x.p);
}

/** Split the best POIs into days so each day stays in one part of town. */
function groupDays(
  ranked: Poi[],
  days: number,
  pace: Pace,
  arrivalHours: number,
  centre: { lat: number; lon: number },
): Poi[][] {
  const cfg = PACE[pace];
  const picked = ranked.slice(0, days * cfg.maxStops);
  // Evening sights are attached afterwards, one per day, so they never end up as a day of their own.
  const pool = picked.filter((p) => p.bestTime !== 'evening');
  const nights = picked.filter((p) => p.bestTime === 'evening');
  const groups: Poi[][] = [];
  for (let d = 0; d < days; d++) {
    const cut = d === 0 ? arrivalHours : 0;
    // After more than a working day on a train there is no daytime left: at most an evening sight.
    if (cut > 8) {
      groups.push([]);
      continue;
    }
    const cap = Math.max(2.5, cfg.hours - cut);
    // Spread sights over the remaining days instead of front-loading the first ones.
    const fair = Math.ceil(pool.length / (days - d));
    // Keep one slot free for the evening sight this day is likely to get.
    const room = cfg.maxStops - Math.ceil(cut / 3) - (nights.length > d ? 1 : 0);
    const maxStops = Math.max(1, Math.min(room, fair));
    // A sight next door may join even past the fair share, so neighbours are not split across days.
    const hardMax = Math.max(1, Math.min(room, fair + 1));
    const group: Poi[] = [];
    let hours = 0;
    let evenings = 0;
    while (pool.length && group.length < hardMax) {
      let pick = -1;
      if (!group.length) {
        pick = pool.findIndex((p) => p.durationHours <= cap);
        // A full-day sight on a normal day still deserves its day.
        if (pick < 0 && cut === 0) pick = 0;
      } else {
        const c = centroid(group);
        let best = Infinity;
        // Day trips stay day trips: an excursion only pairs with sights out the same way,
        // and a day in town never picks up a sight far outside it.
        const away = haversineKm(centre, group[0]) > 15;
        const reach = away ? 25 : 12;
        pool.forEach((p, i) => {
          if (p.bestTime === 'evening' && evenings >= 1) return;
          const km = haversineKm(c, p);
          if (group.length >= maxStops && km > 1.5) return;
          if (km > reach || (away && haversineKm(centre, p) < 10)) return;
          if (hours + p.durationHours + hopHours(km) > cap) return;
          if (km < best) {
            best = km;
            pick = i;
          }
        });
      }
      if (pick < 0) break;
      const p = pool.splice(pick, 1)[0];
      // The first sight of a day trip also costs the drive out and back.
      const outKm = group.length ? 0 : haversineKm(centre, p);
      const hop = group.length ? hopHours(haversineKm(centroid(group), p)) : outKm > 15 ? (2 * outKm) / 50 : 0;
      hours += p.durationHours + hop;
      if (p.bestTime === 'evening') evenings++;
      group.push(p);
    }
    groups.push(group);
  }
  // A day left with one short sight in town borrows the nearest stop from a fuller day close by.
  groups.forEach((g, gi) => {
    if (g.length !== 1 || (gi === 0 && arrivalHours > 0)) return;
    const lone = g[0];
    if (lone.durationHours >= 4 || haversineKm(centre, lone) > 15) return;
    let from = -1;
    let take = -1;
    let best = 6;
    groups.forEach((donor, di) => {
      if (di === gi || donor.length < 3) return;
      donor.forEach((p, pi) => {
        if (p.startTime) return;
        const km = haversineKm(lone, p);
        if (km < best && lone.durationHours + p.durationHours + hopHours(km) <= cfg.hours) {
          best = km;
          from = di;
          take = pi;
        }
      });
    });
    if (from >= 0) g.push(groups[from].splice(take, 1)[0]);
  });
  // Give each evening sight to the day whose daytime stops are closest to it.
  for (const p of nights) {
    let bi = -1;
    let bd = Infinity;
    groups.forEach((g, i) => {
      if (g.some((x) => x.bestTime === 'evening')) return;
      const km = g.length ? haversineKm(centroid(g), p) : 50;
      if (km < bd) {
        bd = km;
        bi = i;
      }
    });
    if (bi >= 0) groups[bi].push(p);
  }
  return groups;
}

export const WEEKDAYS = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'];

/**
 * Reorder a city's days so sights do not land on a weekday they are closed. The arrival day stays
 * first (it was sized for a late start). Whatever cannot be avoided becomes a warning.
 */
function avoidClosedDays(groups: Poi[][], firstWeekday: number, keepFirst: boolean, warnings: string[], must: ReadonlySet<string> = new Set()): Poi[][] {
  const order = groups.map((_, i) => i);
  const closedOn = (pos: number): Poi[] =>
    groups[order[pos]].filter((p) => p.closedDays?.includes((firstWeekday + pos) % 7));
  const conflicts = (): number => order.reduce((n, _, pos) => n + closedOn(pos).length, 0);

  let current = conflicts();
  let improved = current > 0;
  while (improved && current > 0) {
    improved = false;
    for (let a = keepFirst ? 1 : 0; a < order.length && current > 0; a++) {
      for (let b = a + 1; b < order.length && current > 0; b++) {
        [order[a], order[b]] = [order[b], order[a]];
        const next = conflicts();
        if (next < current) {
          current = next;
          improved = true;
        } else {
          [order[a], order[b]] = [order[b], order[a]];
        }
      }
    }
  }
  const out = order.map((i) => groups[i].slice());
  const weekdayOf = (pos: number): number => (firstWeekday + pos) % 7;
  for (let pos = 0; pos < out.length; pos++) {
    for (const p of out[pos].filter((x) => x.closedDays?.includes(weekdayOf(pos)))) {
      // Swapping whole days did not clear it: move just this sight to the nearest day it is open.
      // A must-see moves even when it is alone on its day, and may go a little further out.
      const isMust = must.has(p.id);
      let to = -1;
      let bestKm = Infinity;
      if (out[pos].length > 1 || isMust) {
        out.forEach((g, b) => {
          if (b === pos || (keepFirst && b === 0) || !g.length) return;
          if (p.closedDays!.includes(weekdayOf(b))) return;
          if (sum(g.map((x) => x.durationHours)) + p.durationHours > (isMust ? 11 : 9)) return;
          if (p.bestTime === 'evening' && g.some((x) => x.bestTime === 'evening')) return;
          const km = haversineKm(centroid(g), p);
          if (km < bestKm) {
            bestKm = km;
            to = b;
          }
        });
      }
      // Only into a day in the same part of town, so day trips and city days stay separate.
      if (to >= 0 && (bestKm <= 8 || isMust)) {
        out[pos].splice(out[pos].indexOf(p), 1);
        out[to].push(p);
      } else {
        warnings.push(`${p.name}${isMust ? ' (must-see)' : ''} is usually closed on ${WEEKDAYS[weekdayOf(pos)]}, the day it is planned: swap it or check ahead.`);
      }
    }
  }
  return out;
}

/**
 * A city's days in the traveller's order. The plan decides which sights the city gets (`auto`, its
 * usual grouping); the order decides on which of the city's days, and in what sequence, each one
 * is visited. A sight the order lists that the plan no longer has (a removed stop, a slower pace)
 * is left out; a planned sight the order does not list (a faster pace) joins the end of the day
 * the plan put it on. Each id is used once.
 */
export function arrangeDays(days: string[][], auto: Poi[][]): Poi[][] {
  const planned = new Map<string, Poi>();
  for (const p of auto.flat()) planned.set(p.id, p);
  const used = new Set<string>();
  const out = days.map((ids) =>
    ids.flatMap((id) => {
      const p = planned.get(id);
      if (!p || used.has(id)) return [];
      used.add(id);
      return [p];
    }),
  );
  auto.forEach((g, gi) =>
    g.forEach((p) => {
      if (used.has(p.id)) return;
      used.add(p.id);
      out[Math.min(gi, out.length - 1)].push(p);
    }),
  );
  return out;
}

/** The closing-day conflicts of days kept in the traveller's order: they are said, not fixed. */
function closedWarnings(groups: Poi[][], firstWeekday: number, warnings: string[], must: ReadonlySet<string> = new Set()): void {
  groups.forEach((g, pos) => {
    const weekday = (firstWeekday + pos) % 7;
    for (const p of g.filter((x) => x.closedDays?.includes(weekday))) {
      warnings.push(`${p.name}${must.has(p.id) ? ' (must-see)' : ''} is usually closed on ${WEEKDAYS[weekday]}, the day it is planned: swap it or check ahead.`);
    }
  });
}

/**
 * Make sure every must-see sight has a day in its city. The usual grouping picks the best-ranked
 * sights; one that did not make it joins a day where it fits: an empty day (not the arrival day
 * when there is another), a day trip with the other excursions if it lies outside town, otherwise
 * the day whose stops are nearest and lightest.
 */
function includeRequired(groups: Poi[][], required: Poi[], centre: Destination, firstIsArrival: boolean): void {
  for (const p of required) {
    if (groups.some((g) => g.some((x) => x.id === p.id))) continue;
    const away = haversineKm(centre, p) > 15;
    const usable = (i: number): boolean => !(firstIsArrival && i === 0) || groups.length === 1;
    let pick = groups.findIndex((g, i) => !g.length && usable(i));
    if (pick < 0 && away) pick = groups.findIndex((g, i) => g.length > 0 && usable(i) && g.every((x) => haversineKm(centre, x) > 10));
    if (pick < 0) {
      let best = Infinity;
      groups.forEach((g, i) => {
        if (!usable(i)) return;
        if (p.bestTime === 'evening' && g.some((x) => x.bestTime === 'evening')) return;
        const km = g.length ? haversineKm(centroid(g), p) : 0;
        const score = sum(g.map((x) => x.durationHours)) * 2 + km;
        if (score < best) {
          best = score;
          pick = i;
        }
      });
    }
    if (pick < 0) pick = groups.length - 1;
    groups[pick].push(p);
  }
}

/**
 * A day with a must-see keeps it: ordinary stops are dropped from the end of the day when the
 * sights would otherwise run past what the day can hold (a late arrival or an already full day).
 */
function trimForMustSee(seq: Poi[], startHour: number, must: ReadonlySet<string>, maxHours: number): Poi[] {
  if (!seq.some((p) => must.has(p.id))) return seq;
  const cap = Math.min(maxHours, 24 - startHour - 0.5);
  let total = sum(seq.map((p) => p.durationHours));
  if (total <= cap) return seq;
  const out = seq.slice();
  for (let i = out.length - 1; i >= 0 && total > cap; i--) {
    if (must.has(out[i].id)) continue;
    total -= out[i].durationHours;
    out.splice(i, 1);
  }
  return out;
}

const TIME_RANK = { morning: 0, any: 1, afternoon: 2, evening: 3 } as const;

/** Morning sights first, evening last, nearest-neighbour inside each band. */
export function orderDay(group: Poi[]): Poi[] {
  // Sights with a fixed pre-dawn start (sunrise treks) open the day.
  const early = group.filter((p) => p.startTime !== undefined && p.startTime < '09:00');
  const out: Poi[] = [...early];
  for (const band of [0, 1, 2, 3]) {
    const bucket = group.filter((p) => TIME_RANK[p.bestTime] === band && !early.includes(p));
    while (bucket.length) {
      const last = out[out.length - 1];
      let bi = 0;
      if (last) {
        let bd = Infinity;
        bucket.forEach((p, i) => {
          const d = haversineKm(last, p);
          if (d < bd) {
            bd = d;
            bi = i;
          }
        });
      }
      out.push(bucket.splice(bi, 1)[0]);
    }
  }
  return out;
}

/**
 * Put clock times on an ordered day. A stop that cannot finish by midnight without overlapping the
 * one before it is left out and returned in `dropped`, so the caller can say so.
 */
export function timeDay(ordered: Poi[], startHour: number, must: ReadonlySet<string> = new Set()): { stops: PlannedStop[]; walkKm: number; dropped: Poi[] } {
  let t = startHour;
  let lunchDone = startHour >= 13.5;
  let walkKm = 0;
  let prev: Poi | undefined;
  const stops: PlannedStop[] = [];
  const dropped: Poi[] = [];
  const snapUp = (h: number): number => Math.ceil(h * 12 - 1e-9) / 12; // up to 5 minutes
  ordered.forEach((p) => {
    let ready = t;
    let hopKm = 0;
    let lunch = lunchDone;
    if (prev) {
      hopKm = haversineKm(prev, p);
      ready += hopHours(hopKm);
    }
    if (!lunch && ready >= 12) {
      // A food stop around noon is lunch; otherwise leave an hour for it.
      if (p.category !== 'food' && p.category !== 'market') ready = Math.max(ready, 12.25) + 1;
      lunch = true;
    }
    let at = ready;
    if (p.bestTime === 'evening') at = Math.max(at, p.category === 'nightlife' ? 20 : 18);
    if (p.startTime) {
      // A fixed hour wins when it opens the day or lies ahead; a missed one is kept in order.
      const fixed = hoursOf(p.startTime);
      if (!prev || fixed > at) at = fixed;
    }
    at = snapUp(at);
    // A long evening stop would run past midnight; start it early enough to finish the day,
    // but never before the previous stop is over.
    if (at + p.durationHours > 23.95) {
      const latest = Math.floor((23.95 - p.durationHours) * 12 + 1e-9) / 12;
      // Never before the day starts (an arrival, a drive out) or the previous stop is over.
      at = Math.max(snapUp(ready), latest);
      if (at + p.durationHours > 23.95 + 1e-9) {
        dropped.push(p);
        return;
      }
    }
    if (prev && hopKm < 2.5) walkKm += hopKm;
    lunchDone = lunch;
    prev = p;
    const start = at;
    const end = at + p.durationHours;
    t = end;
    stops.push({
      poiId: p.id,
      name: p.name,
      category: p.category,
      lat: p.lat,
      lon: p.lon,
      slot: start < 12 ? 'morning' : start < 17.5 ? 'afternoon' : 'evening',
      start: fmtTime(start),
      end: fmtTime(end),
      durationHours: p.durationHours,
      costUSD: p.costUSD,
      neighborhood: p.neighborhood,
      blurb: p.blurb,
      ...(must.has(p.id) ? { mustSee: true } : {}),
    });
  });
  return { stops, walkKm: round(walkKm, 1), dropped };
}

export function dayTitle(stops: Array<Pick<PlannedStop, 'name' | 'neighborhood'>>, city: string): string {
  if (!stops.length) return `Open day in ${city}`;
  const hoods = [...new Set(stops.map((s) => s.neighborhood).filter((h): h is string => Boolean(h)))];
  if (hoods.length === 1) return hoods[0];
  if (hoods.length === 2) return `${hoods[0]} & ${hoods[1]}`;
  if (hoods.length > 2) return `${hoods[0]}, ${hoods[1]} & more`;
  return stops[0].name;
}

// ---------- budget ----------

interface Costed {
  total: number;
  breakdown: TripBudget['breakdown'];
  byCity: TripBudget['byCity'];
}

function costTrip(
  tier: BudgetTier,
  cities: Array<{ dest: Destination; days: number }>,
  activityPerPerson: number[],
  travelers: number,
  train = false,
  returnToStart = false,
): Costed {
  const rooms = Math.ceil(travelers / 2);
  const breakdown = { stay: 0, food: 0, localTransport: 0, activities: 0, intercity: 0 };
  const byCity: TripBudget['byCity'] = [];
  cities.forEach((c, i) => {
    const cost = c.dest.dailyCostUSD[tier];
    // You sleep one night fewer than you spend days in the last city.
    const nights = i === cities.length - 1 ? Math.max(0, c.days - 1) : c.days;
    // A fee charged per visitor per night (Bhutan's) is part of the stay.
    const stay = cost.stay * nights * rooms + (c.dest.nightlyFeeUSD ?? 0) * nights * travelers;
    const food = cost.food * c.days * travelers;
    const local = cost.transport * c.days * travelers;
    const activities = activityPerPerson[i] * travelers;
    const leg = i > 0 ? buildLeg(cities[i - 1].dest, c.dest, tier) : undefined;
    // A round trip's last leg goes back to the first city and is charged to the last city, like the journey in.
    const back = returnToStart && cities.length > 1 && i === cities.length - 1 ? buildLeg(c.dest, cities[0].dest, tier) : undefined;
    const intercity =
      (((leg && train ? preferTrain(leg) : leg)?.costUSD ?? 0) + ((back && train ? preferTrain(back) : back)?.costUSD ?? 0)) * travelers;
    breakdown.stay += stay;
    breakdown.food += food;
    breakdown.localTransport += local;
    breakdown.activities += activities;
    breakdown.intercity += intercity;
    byCity.push({ id: c.dest.id, name: c.dest.name, total: round(stay + food + local + activities + intercity) });
  });
  for (const k of Object.keys(breakdown) as Array<keyof typeof breakdown>) breakdown[k] = round(breakdown[k]);
  return { total: sum(Object.values(breakdown)), breakdown, byCity };
}

// ---------- main ----------

function hashId(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

function tripTitle(cities: TripCity[], totalDays: number): string {
  const d = `${totalDays} day${totalDays === 1 ? '' : 's'}`;
  if (cities.length === 1) return `${d} in ${cities[0].name}`;
  if (cities.length === 2) return `${d} in ${cities[0].name} & ${cities[1].name}`;
  if (cities.length === 3) return `${d}: ${cities.map((c) => c.name).join(' → ')}`;
  const shown = cities.slice(0, 3).map((c) => c.name).join(', ');
  return `${d}: ${shown} and ${cities.length - 3} more`;
}

// ---------- avoid ----------

/** One `avoid` item, read as a sight (like mustSee) or as a city (like destinations). */
type AvoidMatch =
  | { kind: 'sight'; dest: Destination; poi: Poi; via: 'exact' | 'prefix' | 'contains' | 'fuzzy' }
  | { kind: 'city'; dest: Destination; via: 'exact' | 'prefix' | 'contains' | 'fuzzy' };

const AVOID_RANK = { exact: 0, prefix: 1, contains: 2, fuzzy: 3 } as const;

/**
 * Resolve an `avoid` item to a sight or a city. Both resolvers are tried; an exact hit beats a
 * looser one, and at the same strength a sight name (the more specific reading) wins, except on a
 * typo where a city name is the safer reading. A country name is not a city and matches neither.
 */
function resolveAvoidItem(
  text: string,
  dests: Destination[],
  prefer: ReadonlySet<string>,
): { match?: AvoidMatch; suggestions: string[] } {
  const sight = resolveSight(text, dests, prefer);
  const city = resolveDestination(text, dests);
  const s: AvoidMatch | undefined = sight.match && sight.via ? { kind: 'sight', ...sight.match, via: sight.via } : undefined;
  const c: AvoidMatch | undefined =
    city.match && city.via && city.via !== 'country' && city.via !== undefined
      ? { kind: 'city', dest: city.match, via: city.via as 'exact' | 'prefix' | 'contains' | 'fuzzy' }
      : undefined;
  const suggestions = [...new Set([...sight.suggestions, ...(c ? [] : city.suggestions)])].slice(0, 4);
  if (s && c) {
    if (AVOID_RANK[s.via] < AVOID_RANK[c.via]) return { match: s, suggestions: [] };
    if (AVOID_RANK[c.via] < AVOID_RANK[s.via]) return { match: c, suggestions: [] };
    return { match: s.via === 'fuzzy' ? c : s, suggestions: [] };
  }
  if (s) return { match: s, suggestions: [] };
  if (c) return { match: c, suggestions: [] };
  return { suggestions };
}

export function planTrip(input: PlanInput, dests: Destination[] = allDestinations()): Trip {
  const req = normalize(input, dests);
  // 'temples', 'night life' and 'kids' mean the tags the data actually uses.
  const typed = readInterests(req.interests);
  req.interests = canonInterests(typed.list, dests);
  // Ids the dataset does not have exclude nothing; dropping them keeps the echoed request bounded.
  if (req.excludePois.length) {
    const known = new Set(dests.flatMap((d) => d.pois.map((p) => p.id)));
    req.excludePois = req.excludePois.filter((id) => known.has(id));
  }
  const warnings: string[] = [];
  if (typed.dropped) warnings.push(`Only the first ${MAX_INTERESTS} interests were read; ${typed.dropped} more were left out.`);
  const askedMust = Array.isArray(input.mustSee) ? input.mustSee.filter((x) => typeof x === 'string' && x.trim()).length : 0;
  if (askedMust > MAX_MUST_SEE) warnings.push(`Only the first ${MAX_MUST_SEE} must-see sights were read; ${askedMust - MAX_MUST_SEE} more were left out.`);
  const askedAvoid = Array.isArray(input.avoid) ? input.avoid.filter((x) => typeof x === 'string' && x.trim()).length : 0;
  if (askedAvoid > MAX_AVOID) warnings.push(`Only the first ${MAX_AVOID} avoided items were read; ${askedAvoid - MAX_AVOID} more were left out.`);
  const unmatched = unmatchedInterests(req.interests, dests);
  if (unmatched.length) {
    const names = echoList(unmatched);
    warnings.push(
      `No sights are tagged ${names}, so ${unmatched.length === 1 ? 'that interest was' : 'those interests were'} not used. Tags that work include food, history, art, nature, nightlife, hiking, beach and family.`,
    );
  }

  if (!req.destinations.length) throw new PlanError('Give at least one destination.');
  if (req.destinations.length > MAX_CITIES) throw new PlanError(`Too many stops: the limit is ${MAX_CITIES} per trip.`);

  // Resolve free-text destinations.
  const stopsRaw: CityStop[] = [];
  const unknown: string[] = [];
  const suggestions: string[] = [];
  const resolved = req.destinations.map((d) => ({ d, r: resolveDestination(d.query, dests) }));
  // Cities named outright: a country listed beside them should add a different city, not repeat one.
  const named = new Set(resolved.filter((x) => x.r.match && x.r.via !== 'country').map((x) => x.r.match!.id));
  for (const { d, r } of resolved) {
    if (!r.match) {
      unknown.push(d.query);
      suggestions.push(...r.suggestions);
      continue;
    }
    if (r.via === 'fuzzy') warnings.push(`Read "${clip(d.query)}" as ${r.match.name}.`);
    if (r.via === 'country') {
      const inCountry = r.suggestions.map((n) => dests.find((x) => x.name === n)).filter((x): x is Destination => x !== undefined);
      const free = inCountry.filter((x) => !named.has(x.id) && !stopsRaw.some((s) => s.dest.id === x.id));
      // 'two weeks in Italy' reads better as 'Italy'; a short query is quoted as typed.
      const label = d.query.trim().split(/\s+/).length > 2 ? r.match.country : `"${clip(d.query)}"`;
      if (!free.length) {
        warnings.push(`${label} is a country; the plan already includes ${inCountry.map((x) => x.name).join(', ')}.`);
        continue;
      }
      const picks = [free[0]];
      // A country on its own with days to spare becomes a tour of its cities rather than one long stay.
      if (resolved.length === 1 && d.days === undefined && req.days !== undefined) {
        let used = free[0].idealDays;
        for (const next of free.slice(1)) {
          if (used + next.idealDays > req.days || picks.length >= MAX_CITIES) break;
          picks.push(next);
          used += next.idealDays;
        }
      }
      const names = picks.map((x) => x.name);
      const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0];
      const others = inCountry.filter((x) => !picks.includes(x) && !named.has(x.id)).map((x) => x.name);
      warnings.push(
        `${label} is a country, so the plan ${picks.length > 1 ? 'covers' : 'uses'} ${list}.${others.length ? ` Also available: ${others.join(', ')}.` : ''}`,
      );
      for (const p of picks) stopsRaw.push({ dest: p, days: d.days });
      continue;
    }
    if (stopsRaw.some((s) => s.dest.id === r.match!.id)) {
      warnings.push(`${r.match.name} was listed twice; kept it once.`);
      continue;
    }
    stopsRaw.push({ dest: r.match, days: d.days });
  }
  if (unknown.length) {
    const hint = suggestions.length ? ` Did you mean: ${[...new Set(suggestions)].join(', ')}?` : '';
    throw new PlanError(
      `Not in the TripCanvas dataset yet: ${echoList(unknown, { quote: false })}.${hint} Use explore_destinations to see what is covered.`,
      [...new Set(suggestions)],
    );
  }

  // Avoid: sights never appear in a day, an avoided city is left out, and a city with every sight
  // avoided goes too. Resolved before route ordering so the remaining cities are ordered afresh.
  const avoidIds: string[] = [];
  const avoidedSights = new Map<string, { dest: Destination; poi: Poi }>();
  const avoidedCityIds = new Set<string>();
  const leftOutCities: LeftOutCity[] = [];
  if (req.avoid?.length) {
    const avoidPrefer = new Set(stopsRaw.map((s) => s.dest.id));
    const badAvoid: string[] = [];
    const avoidSuggestions: string[] = [];
    for (const text of req.avoid) {
      const r = resolveAvoidItem(text, dests, avoidPrefer);
      if (!r.match) {
        badAvoid.push(text);
        avoidSuggestions.push(...r.suggestions);
        continue;
      }
      const m = r.match;
      if (m.kind === 'city') {
        if (avoidedCityIds.has(m.dest.id)) continue;
        if (m.via === 'fuzzy') warnings.push(`Read "${clip(text)}" as ${m.dest.name}.`);
        avoidedCityIds.add(m.dest.id);
        avoidIds.push(m.dest.id);
        continue;
      }
      if (avoidedSights.has(m.poi.id)) continue;
      if (m.via === 'fuzzy') warnings.push(`Read "${clip(text)}" as ${m.poi.name} (${m.dest.name}).`);
      avoidedSights.set(m.poi.id, { dest: m.dest, poi: m.poi });
      avoidIds.push(m.poi.id);
    }
    if (badAvoid.length) {
      const hint = avoidSuggestions.length ? ` Did you mean: ${[...new Set(avoidSuggestions)].slice(0, 4).join(', ')}?` : '';
      throw new PlanError(`Avoid not in the TripCanvas dataset: ${echoList(badAvoid, { quote: false })}.${hint}`, [...new Set(avoidSuggestions)]);
    }
    req.avoid = avoidIds;
    for (const id of avoidedCityIds) {
      const at = stopsRaw.findIndex((s) => s.dest.id === id);
      if (at < 0) continue;
      const [gone] = stopsRaw.splice(at, 1);
      warnings.push(`Left out ${gone.dest.name}: it was in avoid.`);
      leftOutCities.push({ id: gone.dest.id, name: gone.dest.name, reason: 'avoided' });
    }
  }

  const stops = req.optimizeRoute ? orderRoute(stopsRaw) : stopsRaw;
  if (req.optimizeRoute && stops.some((s, i) => s !== stopsRaw[i])) {
    warnings.push(`Reordered stops to cut backtracking: ${stops.map((s) => s.dest.name).join(' → ')}.`);
  }

  // Must-see sights: matched against every sight in the dataset, preferring the cities already in
  // the trip. A sight whose city the request did not name adds that city at the end.
  const requiredByCity = new Map<string, Poi[]>();
  if (req.mustSee?.length) {
    const inTrip = new Set(stopsRaw.map((s) => s.dest.id));
    const resolvedMust: Array<{ dest: Destination; poi: Poi }> = [];
    const badMust: string[] = [];
    const mustSuggestions: string[] = [];
    const seenPoi = new Set<string>();
    for (const text of req.mustSee) {
      const r = resolveSight(text, dests, inTrip);
      if (!r.match) {
        badMust.push(text);
        mustSuggestions.push(...r.suggestions);
        continue;
      }
      if (r.via === 'fuzzy') warnings.push(`Read "${clip(text)}" as ${r.match.poi.name} (${r.match.dest.name}).`);
      if (seenPoi.has(r.match.poi.id)) continue;
      seenPoi.add(r.match.poi.id);
      resolvedMust.push(r.match);
    }
    if (badMust.length) {
      const hint = mustSuggestions.length ? ` Did you mean: ${[...new Set(mustSuggestions)].slice(0, 4).join(', ')}?` : '';
      throw new PlanError(
        `Must-see not in the TripCanvas dataset: ${echoList(badMust, { quote: false })}.${hint} Use get_destination to see the sights covered.`,
        [...new Set(mustSuggestions)],
      );
    }
    // A must-see that is also avoided, or lies in an avoided city, cannot be both: name it.
    for (const { dest, poi } of resolvedMust) {
      if (avoidedSights.has(poi.id)) {
        throw new PlanError(`Both must-see and avoided: ${poi.name} (${dest.name}). Remove it from mustSee or from avoid.`);
      }
      if (avoidedCityIds.has(dest.id)) {
        throw new PlanError(`Both must-see and avoided: ${poi.name} (${dest.name}) is a must-see, but its city ${dest.name} is avoided. Remove one of them.`);
      }
    }
    const added = new Map<string, { dest: Destination; names: string[] }>();
    for (const { dest, poi } of resolvedMust) {
      if (stops.some((s) => s.dest.id === dest.id)) continue;
      const entry = added.get(dest.id);
      if (entry) {
        entry.names.push(poi.name);
        continue;
      }
      if (stops.length + added.size >= MAX_CITIES) {
        throw new PlanError(
          `Too many stops: adding ${dest.name} for the must-see ${poi.name} would make ${stops.length + added.size + 1} cities; the limit is ${MAX_CITIES} per trip.`,
        );
      }
      added.set(dest.id, { dest, names: [poi.name] });
    }
    for (const { dest, names } of added.values()) {
      stops.push({ dest, days: undefined });
      warnings.push(`Added ${dest.name} to the end of the trip for the must-see ${names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`}.`);
    }
    // The echo carries the resolved ids, so a re-plan from the view keeps the same sights.
    req.mustSee = resolvedMust.map((x) => x.poi.id);
    for (const stop of stops) {
      const pois = resolvedMust.filter((x) => x.dest.id === stop.dest.id).map((x) => x.poi);
      if (pois.length) requiredByCity.set(stop.dest.id, pois);
    }
  }

  // A city whose every sight was avoided has nothing left to see: drop it and say so.
  const emptied = stops.filter((s) => s.dest.pois.length > 0 && s.dest.pois.every((p) => avoidedSights.has(p.id)));
  for (const gone of emptied) {
    stops.splice(stops.indexOf(gone), 1);
    warnings.push(`Left out ${gone.dest.name}: every sight there was avoided.`);
    leftOutCities.push({ id: gone.dest.id, name: gone.dest.name, reason: 'no-sights' });
  }
  if (!stops.length) {
    throw new PlanError('Every city was left out by avoid; nothing is left to plan. Remove something from avoid or add another destination.');
  }

  const askedParty = given(input.travellers);
  const askedTravelers = given(input.travelers);
  if (askedParty !== undefined && askedParty !== req.travelers) {
    warnings.push(`Travellers must be a whole number from 1 to ${MAX_TRAVELLERS}, so the plan uses ${req.travelers}.`);
  }
  if (askedParty !== undefined && askedTravelers !== undefined && askedTravelers !== askedParty) {
    warnings.push(`Both travellers (${askedParty}) and travelers (${askedTravelers}) were given; the plan uses ${req.travelers}.`);
  }
  if (askedParty === undefined && askedTravelers !== undefined && askedTravelers !== req.travelers) {
    warnings.push(`Travelers must be a whole number from 1 to ${MAX_TRAVELERS}, so the plan uses ${req.travelers}.`);
  }
  if (input.days !== undefined && input.days !== req.days) {
    const used = req.days === undefined ? 'the recommended stay per city' : String(req.days);
    warnings.push(`Days must be a whole number from 1 to ${MAX_DAYS}, so the plan uses ${used}.`);
  }
  const dayCounts = allocateDays(stops, req.days, warnings);
  const cities = stops.map((s, i) => ({ dest: s.dest, days: dayCounts[i] }));
  let totalDays = sum(dayCounts);
  if (totalDays > MAX_DAYS) throw new PlanError(`That is ${totalDays} days; TripCanvas plans up to ${MAX_DAYS}.`);
  // A round trip travels back to the first city at the end; one city starts and ends in one place.
  const returning = req.returnToStart === true && cities.length > 1;
  if (req.returnToStart === true && cities.length === 1) {
    warnings.push('A single-city trip has nothing to return from, so returnToStart was not applied.');
  }

  // Schedule every day. The schedule does not depend on the budget tier.
  // Arrival days are timed with the leg the traveller actually takes: by rail in train mode.
  const midLegs = cities.slice(1).map((c, i) => {
    const leg = buildLeg(cities[i].dest, c.dest, 'mid');
    return req.travelMode === 'train' ? preferTrain(leg) : leg;
  });
  const exclude = new Set([...req.excludePois, ...avoidedSights.keys()]);
  // A start date whose trip would run past 9999-12-31 cannot be written as YYYY-MM-DD dates, so
  // the trip is planned undated (as for any other unusable start date) and the echo says the same.
  let start = parseDate(req.startDate);
  if (start && addDays(start, totalDays - 1).getUTCFullYear() > 9999) {
    start = undefined;
    req.startDate = undefined;
  }
  const ordered = new Map((req.order ?? []).map((o) => [o.city, o.days]));
  /** The custom order actually applied, per city, echoed so a re-plan keeps it. */
  const applied: DayOrder[] = [];
  const days: DayPlan[] = [];
  const activityPerPerson: number[] = [];
  const listNames = (names: string[]): string =>
    names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

  interface CityBuild {
    list: DayPlan[];
    applied?: DayOrder;
    spent: number;
    notes: string[];
    /** Must-see sights that could not be timed on any of the city's days. */
    droppedMust: Poi[];
  }

  /** Plan one city's days starting at day `dayNoStart`, for `daysForCity` days. */
  const buildCity = (c: (typeof cities)[number], ci: number, daysForCity: number, dayNoStart: number): CityBuild => {
    const leg = ci > 0 ? midLegs[ci - 1] : undefined;
    // A flight's hours are capped (long hauls cross time zones and often fly overnight); a train
    // leaves in the morning and its arrival time is real.
    const arrival = !leg ? 0 : leg.mode === 'train' ? leg.hours : Math.min(leg.hours, 8);
    // A must-see stays in even if the same id was also in excludePois: the must-see wins.
    const required = requiredByCity.get(c.dest.id) ?? [];
    const mustIds = new Set(required.map((p) => p.id));
    const cityExclude = new Set(exclude);
    for (const id of mustIds) cityExclude.delete(id);
    const grouped = groupDays(rankPois(c.dest, req.interests, cityExclude), daysForCity, req.pace, arrival, c.dest);
    if (required.length) includeRequired(grouped, required, c.dest, leg !== undefined);
    const own = ordered.get(c.dest.id);
    const custom = own !== undefined && own.length === daysForCity;
    const notes: string[] = [];
    const droppedMust: Poi[] = [];
    if (own && !custom) {
      notes.push(
        `Your own order of days and stops in ${c.dest.name} was reset: the city has ${daysForCity} day${daysForCity === 1 ? '' : 's'} now, not ${own.length}.`,
      );
    }
    let groups: Poi[][];
    let appliedOrder: DayOrder | undefined;
    if (custom) {
      // The traveller's order is kept as given; closing days are only pointed out.
      groups = arrangeDays(own, grouped);
      if (start) closedWarnings(groups, addDays(start, dayNoStart).getUTCDay(), notes, mustIds);
      appliedOrder = { city: c.dest.id, days: groups.map((g) => g.map((p) => p.id)) };
    } else {
      // With real dates, keep sights off the weekdays they are closed.
      groups = start ? avoidClosedDays(grouped, addDays(start, dayNoStart).getUTCDay(), leg !== undefined, notes, mustIds) : grouped;
    }
    const list: DayPlan[] = [];
    let spent = 0;
    groups.forEach((group, di) => {
      const dayNum = dayNoStart + di + 1;
      const arriving = di === 0 && leg !== undefined;
      // The journey leaves at 08:00 and the day resumes an hour after arrival.
      const startHour = arriving ? Math.min(leg!.mode === 'train' ? 21 : 16, Math.max(9, 8 + leg!.hours + 1)) : 9;
      const sequence = trimForMustSee(custom ? group : orderDay(group), startHour, mustIds, PACE[req.pace].hours + 2);
      const outKm = sequence.length ? haversineKm(c.dest, sequence[0]) : 0;
      // A day trip starts when you get there, not when you leave the hotel.
      const excursion = outKm > 15;
      const { stops: planned, walkKm, dropped } = timeDay(sequence, startHour + (excursion ? outKm / 50 : 0), mustIds);
      for (const p of dropped) {
        if (mustIds.has(p.id)) droppedMust.push(p);
        notes.push(
          `${p.name}${mustIds.has(p.id) ? ' (must-see)' : ''} did not fit on day ${dayNum} in ${c.dest.name}: it would run past midnight after the day's other stops, so it was left out. A slower pace or an extra day makes room.`,
        );
      }
      const cost = sum(planned.map((s) => s.costUSD));
      spent += cost;
      let note: string | undefined;
      if (excursion) {
        const leaveBy = planned.length ? Math.max(0, hoursOf(planned[0].start) - outKm / 50 - 0.25) : 8;
        note = `Day trip: leave ${c.dest.name} by about ${fmtTime(leaveBy)} (about ${round(outKm / 50, 1)} h each way).`;
      }
      if (!planned.length) {
        note = arriving
          ? `Travel day: arrive from ${leg!.from} and settle in.`
          : 'Nothing booked: wander, rest, or take a day trip.';
      }
      list.push({
        day: dayNum,
        date: start ? iso(addDays(start, dayNum - 1)) : undefined,
        destinationId: c.dest.id,
        city: c.dest.name,
        title: dayTitle(planned, c.dest.name),
        stops: planned,
        walkKm,
        costUSD: round(cost),
        note,
      });
    });
    return { list, applied: appliedOrder, spent, notes, droppedMust };
  };

  let dayNo = 0;
  cities.forEach((c, ci) => {
    const required = requiredByCity.get(c.dest.id) ?? [];
    let cityDays = c.days;
    let built = buildCity(c, ci, cityDays, dayNo);
    // A must-see that cannot fit even on a day of its own (a long train arriving into a one-day
    // stay, or two full-day sights on one day) adds a day in its city, up to the trip limit.
    while (built.droppedMust.length && totalDays < MAX_DAYS && cityDays < c.days + Math.max(1, required.length)) {
      cityDays++;
      totalDays++;
      warnings.push(`Added a day in ${c.dest.name} to fit the must-see ${listNames(built.droppedMust.map((p) => p.name))}.`);
      built = buildCity(c, ci, cityDays, dayNo);
    }
    c.days = cityDays;
    warnings.push(...built.notes);
    days.push(...built.list);
    if (built.applied) applied.push(built.applied);
    activityPerPerson.push(built.spent);
    dayNo += built.list.length;
  });

  // Cost the trip in every tier, then pick one.
  const costed = {} as Record<BudgetTier, Costed>;
  for (const t of TIERS) costed[t] = costTrip(t, cities, activityPerPerson, req.travelers, req.travelMode === 'train', returning);
  let tier: BudgetTier;
  if (req.style) tier = req.style;
  else if (req.budgetUSD !== undefined) tier = [...TIERS].reverse().find((t) => costed[t].total <= req.budgetUSD!) ?? 'budget';
  else tier = 'mid';

  const legs = cities.slice(1).map((c, i) => {
    const leg = buildLeg(cities[i].dest, c.dest, tier);
    return req.travelMode === 'train' ? preferTrain(leg) : leg;
  });
  let cursor = 0;
  cities.forEach((c, ci) => {
    if (ci > 0) days[cursor].travel = legs[ci - 1];
    cursor += c.days;
  });
  if (returning) {
    // The final leg: from the last city back to the first, shown on the trip's last day.
    const leg = buildLeg(cities[cities.length - 1].dest, cities[0].dest, tier);
    const back: Leg = { ...(req.travelMode === 'train' ? preferTrain(leg) : leg), return: true };
    legs.push(back);
    days[days.length - 1].returnTravel = back;
  }

  const chosen = costed[tier];
  const budget: TripBudget = {
    tier,
    currency: 'USD',
    travelers: req.travelers,
    total: chosen.total,
    perPerson: round(chosen.total / req.travelers),
    perPersonPerDay: round(chosen.total / req.travelers / totalDays),
    breakdown: chosen.breakdown,
    byCity: chosen.byCity,
    alternatives: { budget: costed.budget.total, mid: costed.mid.total, luxury: costed.luxury.total },
  };
  if (req.budgetUSD !== undefined) {
    budget.limit = req.budgetUSD;
    budget.delta = req.budgetUSD - chosen.total;
    budget.fits = budget.delta >= 0;
    if (!budget.fits) {
      // Suggest the best tier that still fits, not merely the cheapest one.
      const cheaper = [...TIERS].reverse().find((t) => costed[t].total <= req.budgetUSD!);
      warnings.push(
        cheaper
          ? `About ${usd(-budget.delta)} over budget at ${tier} level; the ${cheaper} tier fits at ${usd(costed[cheaper].total)}.`
          : `About ${usd(-budget.delta)} over budget even at ${tier} level. Fewer days, fewer flights or cheaper cities would close the gap.`,
      );
    }
  }

  const tripCities: TripCity[] = cities.map((c) => ({
    id: c.dest.id,
    name: c.dest.name,
    country: c.dest.country,
    countryCode: c.dest.countryCode,
    lat: c.dest.lat,
    lon: c.dest.lon,
    days: c.days,
    tagline: c.dest.tagline,
    bestMonths: c.dest.bestMonths,
    inSeason: req.month ? c.dest.bestMonths.includes(req.month) : undefined,
    weather: weatherFor(c.dest, req.month),
  }));

  if (req.month) {
    const off = tripCities.filter((c) => c.inSeason === false);
    for (const c of off) {
      const w = c.weather!;
      warnings.push(`${c.name} is outside its best season in ${monthName(req.month)} (about ${w.avgHighC}C, ${w.rainyDays} rainy days).`);
    }
  }
  const rushed = cities.filter((c) => c.days < c.dest.minDays);
  if (rushed.length) warnings.push(`Short on time in ${rushed.map((c) => c.dest.name).join(', ')}: expect highlights only.`);
  for (const l of legs) {
    if (l.hours >= 10) warnings.push(`${l.from} to ${l.to} is a long haul (about ${l.hours} h door to door).`);
  }
  if (req.travelMode === 'train') {
    // Say which legs could not go by rail, so a train trip never flies silently.
    const flown = legs.filter((l) => l.mode === 'flight').map((l) => `${l.from} to ${l.to}`);
    if (flown.length) {
      warnings.push(`No practical train for ${flown.join(', ')} (no rail link, or too far for a day), so ${flown.length === 1 ? 'that leg flies' : 'those legs fly'}.`);
    }
  }
  const thin = days.filter((d) => !d.stops.length && !d.note?.startsWith('Travel day')).length;
  if (thin > 1) warnings.push(`${thin} days have nothing booked: the dataset has fewer sights than days for some stops.`);

  // One city gets all its tips; short routes two per city; long routes one each, for every city.
  const perCity = cities.length === 1 ? 4 : cities.length <= 3 ? 2 : 1;
  const tips = cities.flatMap((c) =>
    c.dest.tips.slice(0, perCity).map((tip) => (cities.length === 1 ? tip : `${c.dest.name}: ${tip}`)),
  );

  // What avoid left out of the trip, for the caller and the text summary.
  const finalCityIds = new Set(cities.map((c) => c.dest.id));
  const leftOutSights: LeftOutSight[] = [...avoidedSights.values()]
    .filter(({ dest }) => finalCityIds.has(dest.id))
    .map(({ dest, poi }) => ({ id: poi.id, name: poi.name, city: dest.name, cityId: dest.id }));
  for (const s of leftOutSights) warnings.push(`Left out ${s.name} (${s.city}): it was in avoid.`);

  // The order as given is replaced by the order applied (or none) in the echo.
  const { order: _given, ...kept } = req;
  const echoed: PlanRequest = { ...kept, ...(applied.length ? { order: applied } : {}) };
  return {
    kind: 'trip',
    id: hashId(JSON.stringify(echoed)),
    title: tripTitle(tripCities, totalDays),
    totalDays,
    travelers: req.travelers,
    pace: req.pace,
    startDate: req.startDate,
    endDate: start ? iso(addDays(start, totalDays - 1)) : undefined,
    cities: tripCities,
    legs,
    days,
    budget,
    totals: {
      distanceKm: sum(legs.map((l) => l.distanceKm)),
      co2Kg: sum(legs.map((l) => l.co2Kg)),
      stops: sum(days.map((d) => d.stops.length)),
      walkKm: round(sum(days.map((d) => d.walkKm)), 1),
    },
    tips,
    warnings,
    ...(req.avoid?.length ? { avoid: req.avoid, leftOut: { cities: leftOutCities, sights: leftOutSights } } : {}),
    // Echo the resolved route so a re-plan from the UI keeps the same order and days.
    request: {
      ...echoed,
      destinations: cities.map((c) => ({ query: c.dest.id, days: c.days })),
      days: undefined,
      optimizeRoute: false,
    },
  };
}
