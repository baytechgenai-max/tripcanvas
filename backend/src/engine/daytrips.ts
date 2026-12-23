// Day trips by train (round 32): "what can I do as a day trip from Florence?" Every covered city
// the rail graph reaches from one city within a one-way time limit, fastest first, each with the
// time out and back (two one-way legs, a same-day return assumed), the change cities on the route
// and the city's top sights from the dataset so the traveller can pick one. The graph times
// typical services, not a timetable and no first or last train is modelled, so the text says to
// check the timetable. Pure data and logic, no I/O.
import { allDestinations } from '../data.js';
import type { Destination } from '../types.js';
import { clip } from './echo.js';
import { round } from './geo.js';
import { PlanError } from './planner.js';
import { DISCLAIMER } from './provenance.js';
import { railReach } from './rail.js';
import { resolveDestination } from './search.js';

/** One-way train time limit when the caller gives none. */
export const DAY_TRIP_DEFAULT_HOURS = 2;
/** Most a caller can ask for, one way. */
export const DAY_TRIP_MAX_HOURS = 6;
/** Sights listed per city: the first ones in the data, which are the most iconic. */
export const DAY_TRIP_SIGHTS = 5;

/** The same-day return assumption and the timetable caveat, said once in every text answer. */
export const DAY_TRIP_NOTE =
  'Round-trip hours are two one-way legs, assuming a same-day return; the rail graph holds typical durations, not a timetable, so check the timetable for departure times and the last train back.';

export interface DayTripSight {
  id: string;
  name: string;
}

export interface DayTrip {
  city: string;
  country: string;
  /** One-way time on the rails: services plus CHANGE_HOURS per change (no station access). */
  hours: number;
  /** Out and back: twice the one-way time, assuming a same-day return. */
  roundTripHours: number;
  /** Where the train changes, as display names (empty for a direct service). */
  route: string[];
  /** The city's top sights, most iconic first, from the dataset. */
  sights: DayTripSight[];
}

export interface DayTripsResult {
  kind: 'day-trips';
  /** The start city's name. */
  from: string;
  /** One-way hours limit that was applied. */
  maxHours: number;
  /** Cities reachable within the limit, fastest first. */
  trips: DayTrip[];
  notes?: string[];
}

export interface DayTripsParams {
  /** Start city, as a name, id or alias. */
  city: string;
  /** One-way train hours; default 2, capped at 6. */
  maxHours?: number;
}

/**
 * Day trips by train from one city. An unknown city is a PlanError naming close matches; a city
 * with no rail links, or nothing within the limit, is an empty list with a note, not an error.
 */
export function dayTrips(params: DayTripsParams, dests: Destination[] = allDestinations()): DayTripsResult {
  const text = typeof params.city === 'string' ? params.city.trim() : '';
  if (!text) throw new PlanError('Give a city to start from, for example Florence.');
  const resolved = resolveDestination(text, dests);
  if (!resolved.match) {
    const hint = resolved.suggestions.length ? ` Did you mean: ${resolved.suggestions.join(', ')}?` : '';
    throw new PlanError(`Not in the TripCanvas dataset yet: ${clip(text)}.${hint}`);
  }
  const from = resolved.match;
  const notes: string[] = [];
  const asked =
    typeof params.maxHours === 'number' && Number.isFinite(params.maxHours) && params.maxHours > 0 ? params.maxHours : undefined;
  if (asked !== undefined && asked > DAY_TRIP_MAX_HOURS) {
    notes.push(`maxHours is capped at ${DAY_TRIP_MAX_HOURS}; listing trips up to ${DAY_TRIP_MAX_HOURS} h one way.`);
  }
  const maxHours = Math.min(asked ?? DAY_TRIP_DEFAULT_HOURS, DAY_TRIP_MAX_HOURS);

  const reach = railReach(from.id);
  if (!reach.length) {
    notes.push(`${from.name} has no rail links in the dataset, so there are no day trips by train from it.`);
    return { kind: 'day-trips', from: from.name, maxHours, trips: [], notes };
  }

  const byId = new Map(dests.map((d) => [d.id, d]));
  const trips: DayTrip[] = [];
  for (const r of reach) {
    if (r.hours > maxHours) continue;
    const d = byId.get(r.id);
    // Hubs (Verona, Frankfurt, Hamburg ...) connect trains; they are not places to visit.
    if (!d) continue;
    trips.push({
      city: d.name,
      country: d.country,
      hours: r.hours,
      roundTripHours: round(r.hours * 2, 1),
      route: [...r.via],
      sights: d.pois.slice(0, DAY_TRIP_SIGHTS).map((p) => ({ id: p.id, name: p.name })),
    });
  }
  trips.sort((a, b) => a.hours - b.hours || a.city.localeCompare(b.city));

  if (!trips.length) {
    const near = reach.find((r) => byId.has(r.id));
    if (near) {
      const n = byId.get(near.id)!;
      notes.push(
        `Nothing is within ${maxHours} h one way by train of ${from.name}. The nearest day trip is ${n.name} at ${near.hours} h one way (${round(near.hours * 2, 1)} h round trip); check the timetable.`,
      );
    } else {
      notes.push(`${from.name} has no other city on the rail network in the dataset.`);
    }
  }
  return { kind: 'day-trips', from: from.name, maxHours, trips, ...(notes.length ? { notes } : {}) };
}

/** A numbered list for hosts that only show text; the same figures are in structuredContent. */
export function dayTripsSummary(r: DayTripsResult): string {
  if (!r.trips.length) {
    return [...(r.notes ?? [`No day trips by train from ${r.from} within ${r.maxHours} h one way.`]), DISCLAIMER].join('\n');
  }
  const head = `Day trips by train from ${r.from}, within ${r.maxHours} h one way, fastest first. ${DAY_TRIP_NOTE}`;
  const rows = r.trips.map((t, i) => {
    const route = t.route.length ? `via ${t.route.join(', ')}` : 'direct';
    const sights = t.sights.map((s) => `${s.name} (${s.id})`).join(', ');
    return `${i + 1}. ${t.city}, ${t.country}. ${t.hours} h by train one way, ${t.roundTripHours} h round trip, ${route}. Top sights: ${sights}.`;
  });
  return [head, ...rows, ...(r.notes ?? []), DISCLAIMER].join('\n');
}
