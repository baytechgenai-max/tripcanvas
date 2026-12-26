// Check a planned trip (round 38): "does this plan actually work?" Plans the trip with the same
// engine plan_trip uses, then reads the plan and the dataset the planner already reads for the
// problems a traveller should know about before booking: a day too packed for the pace, a day
// that starts very early or ends very late, a sight usually closed on the day it is planned, a
// day with no sights, a day with too much travel, the same sight twice, a must-see that could not
// be placed, and a total over budgetUSD. Pure logic, no I/O, no new data and no new math.
import { allDestinations } from '../data.js';
import type { CheckCode, CheckCounts, CheckIssue, CheckTripResult, Destination, Pace, Poi, Trip } from '../types.js';
import { round } from './geo.js';
import { planTrip, type PlanInput } from './planner.js';
import { DISCLAIMER } from './provenance.js';

/** Sightseeing hours (the sum of a day's stop durations, more than which a day is too packed). */
export const TOO_PACKED_HOURS = 10;
/** A relaxed pace should not carry a 10-hour day: more than 8 h of sightseeing is too packed for it. */
export const RELAXED_TOO_PACKED_HOURS = 8;
/** The sightseeing limit for a pace: 8 h relaxed, 10 h balanced or packed. */
export const packedLimit = (pace: Pace): number => (pace === 'relaxed' ? RELAXED_TOO_PACKED_HOURS : TOO_PACKED_HOURS);
/** A day whose first stop starts before this hour has a very early start. */
export const EARLY_START = '07:00';
/** A day whose last stop ends after this hour has a very late finish. */
export const LATE_END = '22:00';
/** Inter-city travel hours on one day above which the day is a long travel day. */
export const TRAVEL_DAY_MAX_HOURS = 6;

const money = (n: number): string => `$${Math.round(n).toLocaleString('en-US')}`;
/** Hours as the plan writes them: 11, 10.5, 7.2. */
const hours = (n: number): string => String(round(n, 1));
const WEEKDAYS = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
/** The order issues on the same day (and the whole-trip issues) are listed in. */
const CODE_ORDER: Record<CheckCode, number> = {
  'closed-sight': 0,
  'too-packed': 1,
  'travel-heavy': 2,
  'early-start': 3,
  'late-end': 4,
  'empty-day': 5,
  'duplicate-sight': 6,
  'must-see-unplaced': 7,
  'over-budget': 8,
};

/** Weekday (0 = Sunday) of an ISO date YYYY-MM-DD, read in UTC as the planner dates days. */
function weekdayOf(date: string): number | undefined {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) return undefined;
  const year = Number(m[1]);
  if (year < 1) return undefined;
  const d = new Date(Date.UTC(year, Number(m[2]) - 1, Number(m[3])));
  const ok =
    d.getUTCFullYear() === year && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]);
  return ok ? d.getUTCDay() : undefined;
}

/**
 * Check a trip request. Takes the same arguments as plan_trip (destinations, days, startDate,
 * month, pace, travellers, interests, mustSee, avoid, and the rest, including budgetUSD) and plans
 * it with planTrip, so a PlanError or bad input comes back exactly as plan_trip's. Then every
 * check runs on that plan. Throws PlanError for a bad request, as plan_trip does.
 */
export function checkTrip(input: PlanInput, dests: Destination[] = allDestinations()): CheckTripResult {
  return checkPlannedTrip(planTrip(input, dests), dests);
}

/**
 * Check an already planned trip. Exported so a test (or another caller holding a Trip) can check
 * a hand-made or edited plan. `dests` supplies the sight data (closures); defaults to the dataset.
 */
export function checkPlannedTrip(trip: Trip, dests: Destination[] = allDestinations()): CheckTripResult {
  const issues: CheckIssue[] = [];
  const destById = new Map(dests.map((d) => [d.id, d]));
  const limitHours = packedLimit(trip.pace);

  // Sight ids already met, with the day they were first planned on: one sight, one visit.
  const firstDay = new Map<string, number>();

  for (const day of trip.days) {
    const where = `Day ${day.day} in ${day.city}`;
    const stops = day.stops;
    const dest = destById.get(day.destinationId);
    const poiById = new Map<string, Poi>((dest?.pois ?? []).map((p) => [p.id, p]));

    // A sight usually closed on the day it is planned (from the planner's closure data, when dates are known).
    const weekday = day.date ? weekdayOf(day.date) : undefined;
    if (weekday !== undefined) {
      const dateLabel = `${DAYS[weekday]} ${day.date}`;
      for (const s of stops) {
        const poi = poiById.get(s.poiId);
        if (!poi?.closedDays?.includes(weekday)) continue;
        issues.push({
          severity: 'warning',
          code: 'closed-sight',
          message: `${where}: ${s.name} is usually closed on ${WEEKDAYS[weekday]} (${dateLabel}).`,
          day: day.day,
          sight: s.name,
        });
      }
    }

    if (stops.length) {
      const first = stops[0];
      const last = stops[stops.length - 1];

      // A day too packed for the pace: sightseeing hours (stop durations) over the pace's limit.
      const sightseeing = round(stops.reduce((n, s) => n + s.durationHours, 0), 2);
      if (sightseeing > limitHours) {
        issues.push({
          severity: 'warning',
          code: 'too-packed',
          message: `${where} has ${hours(sightseeing)} h of sightseeing (${first.start}–${last.end}) — too packed for a ${trip.pace} pace.`,
          day: day.day,
        });
      }

      // A day that starts very early or ends very late.
      if (first.start < EARLY_START) {
        issues.push({
          severity: 'info',
          code: 'early-start',
          message: `${where} starts at ${first.start} — a very early start.`,
          day: day.day,
        });
      }
      if (last.end > LATE_END) {
        issues.push({
          severity: 'info',
          code: 'late-end',
          message: `${where} ends at ${last.end} — a very late finish.`,
          day: day.day,
        });
      }
    } else {
      // A day with no sights at all (a travel day, or an open day with nothing booked).
      issues.push({
        severity: 'info',
        code: 'empty-day',
        message: day.travel
          ? `${where} has no sights: travel day from ${day.travel.from}.`
          : `${where} has no sights booked.`,
        day: day.day,
      });
    }

    // More travel hours in one day than the threshold: the arrival leg and the return leg on this day.
    const legs = [day.travel, day.returnTravel].filter((l): l is NonNullable<typeof l> => l !== undefined);
    const travelHours = round(legs.reduce((n, l) => n + l.hours, 0), 1);
    if (travelHours > TRAVEL_DAY_MAX_HOURS) {
      issues.push({
        severity: 'warning',
        code: 'travel-heavy',
        message: `${where} has ${hours(travelHours)} h of travel (${legs.map((l) => `${l.from} to ${l.to}`).join(' and ')}) — a long travel day.`,
        day: day.day,
      });
    }

    // The same sight twice.
    for (const s of stops) {
      const seen = firstDay.get(s.poiId);
      if (seen === undefined) {
        firstDay.set(s.poiId, day.day);
        continue;
      }
      issues.push({
        severity: 'warning',
        code: 'duplicate-sight',
        message: seen === day.day
          ? `${where} lists ${s.name} twice.`
          : `${where} repeats ${s.name} (already on Day ${seen}).`,
        day: day.day,
        sight: s.name,
      });
    }
  }

  // A must-see that could not be placed: the planner resolved it (it is in the echoed request)
  // but no stop on any day carries it. The planner says so in its warnings; this is the same fact.
  const askedMust = trip.request.mustSee ?? [];
  if (askedMust.length) {
    const placed = new Set<string>();
    for (const d of trip.days) for (const s of d.stops) if (s.mustSee || askedMust.includes(s.poiId)) placed.add(s.poiId);
    for (const id of askedMust) {
      if (placed.has(id)) continue;
      let name = id;
      for (const d of dests) {
        const p = d.pois.find((x) => x.id === id);
        if (p) {
          name = p.name;
          break;
        }
      }
      issues.push({
        severity: 'warning',
        code: 'must-see-unplaced',
        message: `Must-see ${name} could not be placed on any day of the plan.`,
        sight: name,
      });
    }
  }

  // The total over budgetUSD, when the planner was given one and the plan is over it.
  const limit = trip.budget.limit;
  if (limit !== undefined && trip.budget.total > limit) {
    const over = round(trip.budget.total - limit);
    issues.push({
      severity: 'warning',
      code: 'over-budget',
      message: `Trip total ${money(trip.budget.total)} is ${money(over)} over your ${money(limit)} budget.`,
    });
  }

  // Day issues in day order, then the trip-level ones: the order the text prints them in.
  const dayKey = (i: CheckIssue): number => i.day ?? Number.MAX_SAFE_INTEGER;
  issues.sort((a, b) => dayKey(a) - dayKey(b) || CODE_ORDER[a.code] - CODE_ORDER[b.code]);
  const warnings = issues.filter((i) => i.severity === 'warning').length;
  const info = issues.length - warnings;
  const counts: CheckCounts = { warnings, info, total: issues.length };
  return { kind: 'check', ok: warnings === 0, counts, issues };
}

/** The one-line summary: counts, and whether the plan works (no warnings). */
export function checkSummaryLine(counts: CheckCounts): string {
  const w = `${counts.warnings} warning${counts.warnings === 1 ? '' : 's'}`;
  return `${w}, ${counts.info} info — ${counts.warnings ? 'fix these before booking.' : 'the plan works.'}`;
}

/**
 * Plain text: the one-line summary first, then the issues grouped by day (and a Trip group for
 * the ones about the whole trip), then the data note.
 */
export function checkTripSummary(r: CheckTripResult): string {
  const lines: string[] = [checkSummaryLine(r.counts)];
  if (!r.issues.length) {
    lines.push('', 'No problems found.');
  } else {
    const days = [...new Set(r.issues.filter((i) => i.day !== undefined).map((i) => i.day!))].sort((a, b) => a - b);
    for (const d of days) {
      lines.push('', `Day ${d}`);
      for (const i of r.issues.filter((x) => x.day === d)) lines.push(`  ${i.severity} (${i.code}): ${i.message}`);
    }
    const whole = r.issues.filter((i) => i.day === undefined);
    if (whole.length) {
      lines.push('', 'Trip');
      for (const i of whole) lines.push(`  ${i.severity} (${i.code}): ${i.message}`);
    }
  }
  lines.push('', DISCLAIMER);
  return lines.join('\n');
}

