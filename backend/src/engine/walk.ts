// Walking tour (round 39): "give me a 3-hour walking tour of Rome". A greedy loop from the city
// centre over that city's own sights: from the current point take the nearest unvisited sight
// whose leg out, typical visit time and walk back to the centre still fit the hours budget, until
// no sight fits or the sight cap is reached. Distances are straight-line (haversine) from the
// shipped coordinates at 5 km/h; every leg, the return leg and the totals are reported, and the
// sights left out (no time, or over the cap) are named with the reason. Pure data and logic, no I/O.
import { allDestinations } from '../data.js';
import type {
  Destination,
  LatLon,
  Poi,
  WalkingTourLeftOut,
  WalkingTourResult,
  WalkingTourStop,
} from '../types.js';
import { clip } from './echo.js';
import { haversineKm, round } from './geo.js';
import { PlanError } from './planner.js';
import { DISCLAIMER } from './provenance.js';
import { resolveDestination } from './search.js';

/** Hours budget when the caller gives none. */
export const WALK_DEFAULT_HOURS = 3;
export const WALK_MIN_HOURS = 0.25;
export const WALK_MAX_HOURS = 12;
/** Walking speed the leg times assume. */
export const WALK_SPEED_KMH = 5;
/** Most sights one tour stops at, however large the hours budget. */
export const WALK_MAX_SIGHTS = 8;

/** How distances and the budget are read, said once in every text answer. */
export const WALK_NOTE =
  "Distances are straight-line between the dataset's shipped coordinates at 5 km/h, so real streets will be a little longer; visit time is each sight's typical duration from the dataset. The loop starts and ends at the city centre.";

export interface WalkingTourParams {
  /** City to walk around, as a name, id or alias. */
  city: string;
  /** Hours budget for the whole loop (walking plus visits), 0.25 to 12; default 3. */
  hours?: number;
}

/** Whole minutes to walk `km` at the walking speed; at least 1 for any non-zero leg. */
const minutesOf = (km: number): number => (km > 0 ? Math.max(1, Math.round((km / WALK_SPEED_KMH) * 60)) : 0);

/** A number of hours as it is printed: "3 h", "2.5 h", "0.72 h". */
const hoursText = (n: number): string => `${Number(n.toFixed(2))} h`;

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

const nameOrder = (a: Poi, b: Poi): number => a.name.localeCompare(b.name) || a.id.localeCompare(b.id);

const hasCoords = (p: Poi): boolean =>
  typeof p.lat === 'number' && typeof p.lon === 'number' && Number.isFinite(p.lat) && Number.isFinite(p.lon);

/** Typical visit time from the data; a sight with no usable duration is treated as a brief stop. */
const visitOf = (p: Poi): number =>
  typeof p.durationHours === 'number' && Number.isFinite(p.durationHours) && p.durationHours > 0 ? p.durationHours : 0;

/**
 * A walking loop over one city's sights within an hours budget, nearest fitting sight first.
 * An unknown city is a PlanError naming close matches; a city with no sights, or a budget too
 * small for any sight, is an empty tour with a note, not an error.
 */
export function walkingTour(params: WalkingTourParams, dests: Destination[] = allDestinations()): WalkingTourResult {
  const text = typeof params.city === 'string' ? params.city.trim() : '';
  if (!text) throw new PlanError('Give a city to walk around, for example Kyoto.');
  const resolved = resolveDestination(text, dests);
  if (!resolved.match) {
    const hint = resolved.suggestions.length ? ` Did you mean: ${resolved.suggestions.join(', ')}?` : '';
    throw new PlanError(`Not in the TripCanvas dataset yet: ${clip(text)}.${hint}`);
  }
  const d = resolved.match;

  const hours = params.hours === undefined ? WALK_DEFAULT_HOURS : params.hours;
  if (typeof hours !== 'number' || !Number.isFinite(hours) || hours < WALK_MIN_HOURS || hours > WALK_MAX_HOURS) {
    throw new PlanError(`hours must be a number from ${WALK_MIN_HOURS} to ${WALK_MAX_HOURS}.`);
  }

  const start = { name: `${d.name} centre`, lat: d.lat, lon: d.lon };
  const startPoint: LatLon = { lat: d.lat, lon: d.lon };
  const notes: string[] = [];
  const leftOut: WalkingTourLeftOut[] = [];
  const empties: WalkingTourResult = {
    city: { id: d.id, name: d.name, country: d.country },
    hours,
    speedKmh: WALK_SPEED_KMH,
    start,
    end: { ...start },
    stops: [],
    totals: { sights: 0, distanceKm: 0, walkHours: 0, visitHours: 0, totalHours: 0 },
    leftOut,
  };

  if (!d.pois.length) {
    notes.push(`${d.name} has no sights in the dataset, so there is no walking tour to build.`);
    return { ...empties, notes };
  }

  const routable = d.pois.filter(hasCoords);
  for (const p of d.pois) {
    if (!hasCoords(p)) leftOut.push({ id: p.id, name: p.name, reason: 'no-coordinates' });
  }
  if (!routable.length) {
    notes.push(`No sight in ${d.name} has usable coordinates in the dataset, so there is no walking tour to build.`);
    return { ...empties, notes };
  }

  let current: LatLon = startPoint;
  const remaining = [...routable];
  const stops: WalkingTourStop[] = [];
  let totalKm = 0;
  let visitTotal = 0;
  let capped = false;

  while (remaining.length) {
    if (stops.length >= WALK_MAX_SIGHTS) {
      capped = true;
      break;
    }
    // Nearest unvisited sight first (ties by name, then id) that still leaves time to walk back.
    const ordered = [...remaining].sort((a, b) => haversineKm(current, a) - haversineKm(current, b) || nameOrder(a, b));
    let chosen: { p: Poi; legKm: number; visit: number } | undefined;
    for (const p of ordered) {
      const legKm = round(haversineKm(current, p), 2);
      const returnKm = round(haversineKm(p, startPoint), 2);
      const visit = visitOf(p);
      // Fit the loop the way the totals are reported: distance and visit hours are each rounded to
      // 0.01, so checking only the unrounded sum could report a totalHours just over the budget
      // (a budget with more than two decimals: 2.8875 h came out as 2.89 h).
      const fits =
        round(round(round(totalKm + legKm + returnKm, 2) / WALK_SPEED_KMH, 2) + round(visitTotal + visit, 2), 2) <= hours + 1e-9;
      if (fits) {
        chosen = { p, legKm, visit };
        break;
      }
    }
    if (!chosen) break;
    remaining.splice(remaining.indexOf(chosen.p), 1);
    stops.push({
      id: chosen.p.id,
      name: chosen.p.name,
      category: chosen.p.category,
      visitHours: chosen.visit,
      walkKm: chosen.legKm,
      walkMinutes: minutesOf(chosen.legKm),
    });
    totalKm = round(totalKm + chosen.legKm, 2);
    visitTotal = round(visitTotal + chosen.visit, 2);
    current = chosen.p;
  }

  // What is left: nearest to the final point first; over the cap, or out of time.
  const rest = [...remaining].sort(
    (a, b) => haversineKm(current, a) - haversineKm(current, b) || nameOrder(a, b),
  );
  for (const p of rest) leftOut.push({ id: p.id, name: p.name, reason: capped ? 'limit' : 'time' });

  if (!stops.length) {
    // Tiny budget: name the quickest round trip so the caller knows the smallest budget that works.
    let quick: { p: Poi; legKm: number; visit: number; need: number } | undefined;
    for (const p of routable) {
      const legKm = round(haversineKm(startPoint, p), 2);
      const visit = visitOf(p);
      const need = (2 * legKm) / WALK_SPEED_KMH + visit;
      if (!quick || need < quick.need - 1e-9 || (Math.abs(need - quick.need) <= 1e-9 && nameOrder(p, quick.p) < 0)) {
        quick = { p, legKm, visit, need };
      }
    }
    if (quick) {
      const atLeast = Math.ceil(quick.need * 10 - 1e-9) / 10;
      const walk = round((2 * quick.legKm) / WALK_SPEED_KMH, 2);
      notes.push(
        `No sight fits in the ${hoursText(hours)} budget for a loop from ${start.name}. The quickest round trip is ${quick.p.name} (${quick.p.id}): ${quick.legKm} km each way (${hoursText(walk)} walking) plus ${hoursText(quick.visit)} at the sight, about ${hoursText(round(quick.need, 2))} in all. Try at least ${atLeast} h.`,
      );
    }
    return { ...empties, leftOut, notes };
  }

  const returnKm = round(haversineKm(current, startPoint), 2);
  totalKm = round(totalKm + returnKm, 2);
  const walkHours = round(totalKm / WALK_SPEED_KMH, 2);
  const visitHours = round(visitTotal, 2);
  const totalHours = round(walkHours + visitHours, 2);

  return {
    city: { id: d.id, name: d.name, country: d.country },
    hours,
    speedKmh: WALK_SPEED_KMH,
    start,
    end: { ...start },
    stops,
    returnLeg: { walkKm: returnKm, walkMinutes: minutesOf(returnKm) },
    totals: { sights: stops.length, distanceKm: totalKm, walkHours, visitHours, totalHours },
    leftOut,
    ...(notes.length ? { notes } : {}),
  };
}

/** Plain-text loop for hosts that only show text; the same figures are in structuredContent. */
export function walkingTourSummary(r: WalkingTourResult): string {
  if (!r.stops.length) {
    return [...(r.notes ?? [`No walking tour for ${r.city.name} was built.`]), WALK_NOTE, DISCLAIMER].join('\n');
  }
  const t = r.totals;
  const lines = [
    `Walking tour of ${r.city.name}, ${r.city.country}: ${plural(t.sights, 'sight')}, ${t.distanceKm} km on foot, ${hoursText(t.walkHours)} walking + ${hoursText(t.visitHours)} at sights = ${hoursText(t.totalHours)} of a ${hoursText(r.hours)} budget.`,
    `Start and end: ${r.start.name} (${r.start.lat}, ${r.start.lon}).`,
  ];
  let prev = r.start.name;
  r.stops.forEach((s, i) => {
    lines.push(
      `${i + 1}. ${s.name} (${s.id}), ${s.category}, ${hoursText(s.visitHours)} visit. ${s.walkKm} km, ${s.walkMinutes} min walk from ${prev}.`,
    );
    prev = s.name;
  });
  if (r.returnLeg) {
    lines.push(`Return: ${r.returnLeg.walkKm} km, ${r.returnLeg.walkMinutes} min walk back to ${r.start.name}.`);
  }
  const timed = r.leftOut.filter((x) => x.reason === 'time');
  const over = r.leftOut.filter((x) => x.reason === 'limit');
  const noCoords = r.leftOut.filter((x) => x.reason === 'no-coordinates');
  const parts: string[] = [];
  if (timed.length) {
    parts.push(`${plural(timed.length, 'sight')} not within the ${hoursText(r.hours)} budget (${timed.map((x) => x.name).join(', ')})`);
  }
  if (over.length) {
    parts.push(`${plural(over.length, 'sight')} over the ${WALK_MAX_SIGHTS}-sight cap (${over.map((x) => x.name).join(', ')})`);
  }
  if (noCoords.length) {
    parts.push(`${plural(noCoords.length, 'sight')} without usable coordinates (${noCoords.map((x) => x.name).join(', ')})`);
  }
  if (parts.length) lines.push(`Left out: ${parts.join('; ')}.`);
  lines.push(...(r.notes ?? []), WALK_NOTE, DISCLAIMER);
  return lines.join('\n');
}
