// Optimize the order of cities (round 38): "what is the best order to visit Lisbon, Porto, Madrid
// and Seville?" Every pair of the 2 to 8 cities is costed with the planner's own leg builder
// (`buildLeg` from planner.ts: the same train-or-flight choice, hours and mid-tier cost the planner
// uses), then every permutation is checked (8! = 40,320 at most; fewer when a start city is fixed)
// and the order with the least total travel time wins, ties broken alphabetically. The caller's
// order is compared with it: the saving in hours and in travel cost for the party. Pure data and
// logic, no I/O.
import { allDestinations } from '../data.js';
import type { BudgetTier, Destination, Leg, OptimizeOrderResult, Pace } from '../types.js';
import { clip, echoList, plain } from './echo.js';
import { round } from './geo.js';
import { MAX_DAYS, MAX_TRAVELLERS, PlanError, buildLeg } from './planner.js';
import { DISCLAIMER } from './provenance.js';
import { resolveDestination, splitPlaces } from './search.js';

/** Fewest cities whose order can be compared. */
export const ORDER_MIN_CITIES = 2;
/** Most cities searched exactly: 8! = 40,320 permutations. */
export const ORDER_MAX_CITIES = 8;
export const ORDER_DEFAULT_DAYS = 7;
export const ORDER_DEFAULT_TRAVELLERS = 2;
export const ORDER_DEFAULT_PACE: Pace = 'balanced';
/** The tier every leg's cost is quoted at: the planner's balanced (mid) default. */
export const ORDER_TIER: BudgetTier = 'mid';
/** Hard cap on the exact search: 8 cities with no fixed start is 40,320 orders. */
export const ORDER_MAX_PERMUTATIONS = 40320;

const PACES: readonly Pace[] = ['relaxed', 'balanced', 'packed'];

export interface OptimizeOrderParams {
  /** 2 to 8 city names or ids, as a list or as text like "Lisbon, Porto and Madrid". */
  cities: string | string[];
  /** Total trip length in days; framing only (default 7). Does not change travel hours. */
  days?: number;
  /** Party size the cost saving is priced for, 1 to 6 (default 2). */
  travellers?: number;
  /** A city from the list the best order must start at. */
  start?: string;
  /** Return to the first city after the last (default false). */
  roundTrip?: boolean;
  /** Trip pace; framing only (default balanced). */
  pace?: Pace;
}

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
const money = (n: number): string => `${n < 0 ? '-' : ''}$${Math.abs(Math.round(n)).toLocaleString('en-US')}`;
const hours = (h: number): string => `${h.toFixed(1)} h`;
const joinNames = (names: string[]): string => (names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);
const sameOrder = (a: string[], b: string[]): boolean => a.length === b.length && a.every((x, i) => x === b[i]);

/**
 * Read `cities` as a list of clean texts: free text is split into places (keeping 'Tokyo, Japan'
 * and 'Washington, D.C.' whole), while a list item is one city as given, never split on its comma.
 */
function readCityList(input: unknown, dests: Destination[]): string[] {
  if (typeof input === 'string') return splitPlaces(plain(input), dests);
  if (Array.isArray(input)) {
    return input.filter((x): x is string => typeof x === 'string').map((x) => plain(x)).filter(Boolean);
  }
  return [];
}

/** Read `start` as clean text; a non-string is a PlanError. */
function readStart(input: unknown): string | undefined {
  if (input === undefined) return undefined;
  if (typeof input !== 'string') throw new PlanError('start must be a city name or id from the list.');
  return plain(input);
}

/** All permutations of `rest` (indices into `cities`) appended after `first`, in a fixed order. */
function* permutations(rest: number[], prefix: number[]): Generator<number[]> {
  if (!rest.length) {
    yield prefix;
    return;
  }
  for (let i = 0; i < rest.length; i++) {
    const next = rest.slice(0, i).concat(rest.slice(i + 1));
    const nextPrefix = prefix.concat(rest[i]);
    yield* permutations(next, nextPrefix);
  }
}

/**
 * Alphabetical tie-break between two orders of the same cities: compare the city names in turn
 * (lowercase code-unit order first, then the name as written, then the id), so the choice never
 * depends on the order the caller listed the cities in or on the platform's locale.
 */
function compareOrders(a: number[], b: number[], cities: Destination[]): number {
  for (let i = 0; i < a.length; i++) {
    const x = cities[a[i]];
    const y = cities[b[i]];
    const xl = x.name.toLowerCase();
    const yl = y.name.toLowerCase();
    if (xl !== yl) return xl < yl ? -1 : 1;
    if (x.name !== y.name) return x.name < y.name ? -1 : 1;
    if (x.id !== y.id) return x.id < y.id ? -1 : 1;
  }
  return 0;
}

interface Totals {
  hours: number;
  cost: number;
}

/**
 * Best order for 2 to 8 cities: exact search over every permutation with the planner's leg builder,
 * least total travel time first and alphabetical ties. The caller's order is compared with it.
 * Unknown cities, fewer than 2 or more than 8 cities, a start city outside the list and bad days,
 * travellers or pace are PlanError with a clear message.
 */
export function optimizeOrder(params: OptimizeOrderParams, dests: Destination[] = allDestinations()): OptimizeOrderResult {
  const tooMany = (n: number): PlanError =>
    new PlanError(
      `Too many cities: optimize_order checks every order up to ${ORDER_MAX_CITIES} cities (${ORDER_MAX_PERMUTATIONS.toLocaleString('en-US')} orders at most); got ${n}. Split the trip into groups of ${ORDER_MAX_CITIES} or fewer.`,
    );
  const raw = readCityList(params.cities, dests);
  if (raw.length < ORDER_MIN_CITIES) {
    throw new PlanError(
      raw.length === 0
        ? `Give 2 to ${ORDER_MAX_CITIES} cities to put in the best order, for example ["Lisbon", "Porto"].`
        : `At least ${ORDER_MIN_CITIES} cities are needed to compare orders (got 1: ${clip(raw[0])}). Give 2 to ${ORDER_MAX_CITIES} cities, for example ["Lisbon", "Porto"].`,
    );
  }
  // A guard on the raw list before resolving it (the 8-city limit itself is checked on different cities).
  if (raw.length > ORDER_MAX_CITIES * 8) throw tooMany(raw.length);

  const notes: string[] = [];
  // Resolve every city the way plan_trip resolves destinations; an unknown one fails with suggestions.
  const cities: Destination[] = [];
  const unknown: string[] = [];
  const suggestions: string[] = [];
  for (const text of raw) {
    const r = resolveDestination(text, dests);
    if (!r.match) {
      unknown.push(text);
      suggestions.push(...r.suggestions);
      continue;
    }
    if (r.via === 'fuzzy') notes.push(`Read "${clip(text)}" as ${r.match.name}.`);
    if (r.via === 'country') {
      notes.push(`${clip(text, 40)} is a country, so ${r.match.name} (its best-covered city) was used.`);
    }
    if (cities.some((c) => c.id === r.match!.id)) {
      notes.push(`${r.match.name} was listed twice; kept it once.`);
      continue;
    }
    cities.push(r.match);
  }
  // The limit counts different cities: a repeated name does not make the list too long.
  if (cities.length > ORDER_MAX_CITIES) throw tooMany(cities.length);
  if (unknown.length) {
    const hint = suggestions.length ? ` Did you mean: ${[...new Set(suggestions)].join(', ')}?` : '';
    throw new PlanError(`Not in the TripCanvas dataset yet: ${echoList(unknown, { quote: false })}.${hint}`);
  }
  if (cities.length < ORDER_MIN_CITIES) {
    throw new PlanError(
      `At least ${ORDER_MIN_CITIES} different cities are needed to compare orders; give 2 to ${ORDER_MAX_CITIES} different cities, for example ["Lisbon", "Porto"].`,
    );
  }

  const days = params.days === undefined ? ORDER_DEFAULT_DAYS : params.days;
  if (!Number.isInteger(days) || days < 1 || days > MAX_DAYS) {
    throw new PlanError(`days must be a whole number from 1 to ${MAX_DAYS}.`);
  }
  const travellers = params.travellers === undefined ? ORDER_DEFAULT_TRAVELLERS : params.travellers;
  if (!Number.isInteger(travellers) || travellers < 1 || travellers > MAX_TRAVELLERS) {
    throw new PlanError(`travellers must be a whole number from 1 to ${MAX_TRAVELLERS}.`);
  }
  const pace = params.pace === undefined ? ORDER_DEFAULT_PACE : params.pace;
  if (!PACES.includes(pace)) throw new PlanError(`pace must be one of ${PACES.join(', ')}.`);
  if (params.roundTrip !== undefined && typeof params.roundTrip !== 'boolean') {
    throw new PlanError('roundTrip must be true or false.');
  }
  const roundTrip = params.roundTrip === true;

  // The start city, when given, must be one of the resolved cities.
  const startText = readStart(params.start);
  let startIdx: number | undefined;
  if (startText !== undefined) {
    const r = startText ? resolveDestination(startText, dests) : { match: undefined };
    const at = r.match ? cities.findIndex((c) => c.id === r.match!.id) : -1;
    if (at < 0) {
      throw new PlanError(`start must be one of the cities in the list: ${joinNames(cities.map((c) => c.name))} (got "${clip(startText)}").`);
    }
    startIdx = at;
  }

  // Every ordered pair of cities, costed with the planner's own leg builder (train, flight or drive).
  const n = cities.length;
  const matrix: Leg[][] = cities.map((a) => cities.map((b) => buildLeg(a, b, ORDER_TIER)));

  const totalsFor = (order: number[]): Totals => {
    let h = 0;
    let c = 0;
    const steps = roundTrip ? n : n - 1;
    for (let i = 0; i < steps; i++) {
      const leg = matrix[order[i]][order[(i + 1) % n]];
      h += leg.hours;
      c += leg.costUSD;
    }
    return { hours: round(h, 1) || 0, cost: c };
  };

  // The caller's order, begun at the start city when one was named (a rotation; for a round trip
  // the same cycle). Comparing it with the best order then holds the start city fixed on both sides.
  let inputIdx = cities.map((_, i) => i);
  if (startIdx !== undefined && inputIdx[0] !== startIdx) {
    inputIdx = inputIdx.slice(startIdx).concat(inputIdx.slice(0, startIdx));
    notes.push(`Your order was started at ${cities[startIdx].name}: ${inputIdx.map((i) => cities[i].name).join(' → ')}.`);
  }
  const inputTotals = totalsFor(inputIdx);

  // Exact search: every permutation (every permutation of the rest when a start is fixed), with a
  // deterministic cap on how many are checked.
  let best: { order: number[]; totals: Totals } | undefined;
  let checked = 0;
  const first = startIdx !== undefined ? [startIdx] : [];
  const rest = cities.map((_, i) => i).filter((i) => i !== startIdx);
  for (const order of permutations(rest, first)) {
    checked++;
    if (checked > ORDER_MAX_PERMUTATIONS) {
      throw new PlanError(`optimize_order searched ${ORDER_MAX_PERMUTATIONS.toLocaleString('en-US')} orders without finishing; give ${ORDER_MAX_CITIES} or fewer cities.`);
    }
    const totals = totalsFor(order);
    if (!best || totals.hours < best.totals.hours || (totals.hours === best.totals.hours && compareOrders(order, best.order, cities) < 0)) {
      best = { order, totals };
    }
  }
  const found = best!;

  const savingHours = round(Math.max(0, inputTotals.hours - found.totals.hours), 1) || 0;
  const savingCostPerPersonUSD = inputTotals.cost - found.totals.cost;
  const savingCostUSD = savingCostPerPersonUSD * travellers || 0;

  const bestLegs: Leg[] = [];
  const steps = roundTrip ? n : n - 1;
  for (let i = 0; i < steps; i++) {
    const leg = matrix[found.order[i]][found.order[(i + 1) % n]];
    bestLegs.push(roundTrip && i === n - 1 ? { ...leg, return: true } : leg);
  }

  const bestNames = found.order.map((i) => cities[i].name);
  return {
    kind: 'order',
    inputOrder: inputIdx.map((i) => cities[i].name),
    bestOrder: bestNames,
    inputTravelHours: inputTotals.hours,
    bestTravelHours: found.totals.hours,
    savingHours,
    savingCostUSD,
    savingCostPerPersonUSD,
    inputCostUSD: inputTotals.cost * travellers,
    bestCostUSD: found.totals.cost * travellers,
    legs: bestLegs,
    roundTrip,
    travellers,
    days,
    pace,
    ...(startIdx !== undefined ? { start: cities[startIdx].name } : {}),
    ...(notes.length ? { notes } : {}),
  };
}

/** Plain-text order check: both orders with hours and cost, the saving, and every leg of the best order. */
export function optimizeOrderSummary(r: OptimizeOrderResult): string {
  const people = plural(r.travellers, 'traveller');
  const party = (whole: number): string => {
    if (r.travellers === 1) return `${money(whole)} (1 traveller)`;
    return `${money(whole)} for ${people} (${money(round(whole / r.travellers))} per person)`;
  };
  const per = (whole: number): string => (r.travellers > 1 ? ` (${money(round(whole / r.travellers))} per person)` : '');
  const tags = [`${plural(r.days, 'day')}`, people, `${r.pace} pace`, 'mid tier'];
  if (r.roundTrip) tags.push('round trip');
  if (r.start) tags.push(`starting at ${r.start}`);
  const arrow = (order: string[]): string => order.join(' → ');
  const lines: string[] = [
    `Best order for ${joinNames(r.bestOrder)} (${tags.join(', ')}):`,
    `Your order: ${arrow(r.inputOrder)} — ${hours(r.inputTravelHours)}, ${party(r.inputCostUSD)}.`,
    `Best order: ${arrow(r.bestOrder)} — ${hours(r.bestTravelHours)}, ${party(r.bestCostUSD)}.`,
  ];
  if (r.savingHours > 0) {
    if (r.savingCostUSD > 0) lines.push(`Saving: ${hours(r.savingHours)} and ${money(r.savingCostUSD)}${per(r.savingCostUSD)}.`);
    else if (r.savingCostUSD < 0) lines.push(`Saving: ${hours(r.savingHours)}, but the best order costs ${money(-r.savingCostUSD)} more${per(-r.savingCostUSD)}.`);
    else lines.push(`Saving: ${hours(r.savingHours)}, at the same travel cost.`);
  } else if (sameOrder(r.inputOrder, r.bestOrder)) {
    lines.push('Your order is already the best: no faster order visits these cities, so there is nothing to save.');
  } else {
    const cost =
      r.savingCostUSD > 0
        ? `saves ${money(r.savingCostUSD)}${per(r.savingCostUSD)}`
        : r.savingCostUSD < 0
          ? `costs ${money(-r.savingCostUSD)} more${per(-r.savingCostUSD)}`
          : 'costs the same';
    lines.push(`Your order is already as fast as the best: no order beats ${hours(r.bestTravelHours)}. The alphabetical pick ${arrow(r.bestOrder)} ties it and ${cost}.`);
  }
  lines.push('Legs of the best order (per person, mid tier):');
  r.legs.forEach((leg, i) => {
    lines.push(`${i + 1}. ${leg.from} → ${leg.to}${leg.return ? ' (return)' : ''}: ${leg.mode}, ${hours(leg.hours)}, ${money(leg.costUSD)}.`);
  });
  if (r.roundTrip) lines.push(`Round trip: the last leg travels back from ${r.bestOrder[r.bestOrder.length - 1]} to ${r.bestOrder[0]}.`);
  lines.push(
    `Travel hours and costs come from the same leg builder plan_trip uses (mid tier; leg costs per person, savings for the whole party). Every order of the cities is checked; ties go to the alphabetical order.`,
  );
  if (r.notes?.length) lines.push(...r.notes);
  lines.push(DISCLAIMER);
  return lines.join('\n');
}
