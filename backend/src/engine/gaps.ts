// Plan gaps (round 47): "where is this plan thin?" Plans the trip with the same engine plan_trip
// uses (same arguments, same PlanError) and lays each day out with the same clock day_plan uses
// (timeDayDetailed: a 09:00 start or when free after the arrival journey, the planner's noon
// lunch hour, evening sights held to 18:00 and nightlife to 20:00, dinner before an evening
// sight or from 18:00 after the last). From those two results it reports the holes a traveller
// would notice and adds no estimates of its own: unplanned stretches of 30 minutes or more
// between a day's planned items, days with no sights or no meal slots, a missing lunch or dinner
// slot (the meal gap), days whose last sight ends well before the 18:00 evening hold, sights the
// planner could not place, and sights closed on their scheduled weekday. Pure logic and data,
// no I/O.
import { allDestinations } from '../data.js';
import type { DayPlan, Destination, GapCode, GapCounts, PlanGap, PlanGapsResult, Poi, Trip } from '../types.js';
import { checkPlannedTrip } from './checks.js';
import { DAY_EVENING_FROM, cityDayIndex, plannerTimeDrops, startHourOf, timeDayDetailed, type TimedDay } from './dayplan.js';
import { haversineKm, round } from './geo.js';
import { fmtTime, hoursOf, planTrip, type PlanInput } from './planner.js';
import { DISCLAIMER } from './provenance.js';

/** The shortest free stretch inside a day that counts as unplanned time: 30 minutes. */
export const GAP_MIN_MINUTES = 30;
/**
 * A day ends early when its last sight ends at least this many minutes before the planner's
 * 18:00 evening hold (the evening floor: dinner after the last sight starts at 18:00 at the
 * earliest, and evening sights start no earlier than then).
 */
export const EARLY_END_MARGIN_MINUTES = GAP_MIN_MINUTES;
/** Every gap code, in the order gaps on the same day are listed. */
export const GAP_CODES: readonly GapCode[] = [
  'no-sights',
  'no-meals',
  'no-lunch',
  'no-dinner',
  'closed-sight',
  'sight-unplaced',
  'unplanned-time',
  'ends-early',
  'must-see-unplaced',
];
const CODE_ORDER = Object.fromEntries(GAP_CODES.map((c, i) => [c, i])) as Record<GapCode, number>;

const minutesOf = (hhmm: string): number => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};
/** Minutes since midnight as HH:MM, on the 24-hour clock. */
const clockOf = (min: number): string => {
  const m = ((Math.round(min) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};
const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
/** A length of time as 45 m, 2 h or 1 h 55 m. */
export const durationText = (minutes: number): string => {
  const m = Math.round(minutes);
  const h = Math.floor(m / 60);
  const rest = m % 60;
  if (h && rest) return `${h} h ${rest} m`;
  if (h) return `${h} h`;
  return `${rest} m`;
};

/** A stretch of the day taken by something planned: a sight, a meal slot, a leg or a day trip's drive. */
interface Busy {
  kind: 'stop' | 'meal' | 'leg' | 'drive';
  /** What a gap after it is "after" (a sight's name), or before it "before" (a sight's name, lunch, dinner). */
  label: string;
  start: number;
  end: number;
}
/** On an equal end, the label of the more concrete item wins (a sight over the leg from it, a meal break over a leg). */
const BUSY_PRIORITY: Record<Busy['kind'], number> = { stop: 3, drive: 2, meal: 1, leg: 0 };

/** A merged stretch of planned time: what it starts with, what it ends with, and when. */
interface Block {
  /** The first planned item's label (what a gap before the block is "before"). */
  first: string;
  firstKind: Busy['kind'];
  /** The last planned item's label (what a gap after the block is "after"). */
  last: string;
  lastKind: Busy['kind'];
  start: number;
  end: number;
}

/**
 * Merge touching or overlapping planned stretches (a meal hour and the stop it leads to, a leg
 * and the stop it arrives at) into blocks: a gap reads "after" the item that ends the block
 * before it and "before" the item that starts the block after it.
 */
function mergeBusy(items: Busy[]): Block[] {
  const sorted = [...items].sort((a, b) => a.start - b.start || b.end - a.end || BUSY_PRIORITY[b.kind] - BUSY_PRIORITY[a.kind]);
  const out: Block[] = [];
  for (const it of sorted) {
    const blk = out[out.length - 1];
    if (blk && it.start <= blk.end) {
      const laterEnd = it.end > blk.end || (it.end === blk.end && BUSY_PRIORITY[it.kind] > BUSY_PRIORITY[blk.lastKind]);
      if (laterEnd) {
        blk.last = it.label;
        blk.lastKind = it.kind;
      }
      if (it.start === blk.start && BUSY_PRIORITY[it.kind] > BUSY_PRIORITY[blk.firstKind]) {
        blk.first = it.label;
        blk.firstKind = it.kind;
      }
      blk.end = Math.max(blk.end, it.end);
    } else {
      out.push({ first: it.label, firstKind: it.kind, last: it.label, lastKind: it.kind, start: it.start, end: it.end });
    }
  }
  return out;
}

/** The day's clock as day_plan lays it out: start hour, day-trip offset, timed stops and meals. */
interface DayLayout {
  dest: Destination;
  /** The arrival-based start in hours (what day_plan shows as startsAt). */
  startHour: number;
  /** startHour plus the day-trip drive out, the clock value timeDayDetailed was given. */
  timeStart: number;
  timed: TimedDay;
  /** Out-and-back drive of a day trip, from day_plan's dayTrip fields, in hours; absent otherwise. */
  dayTrip?: { leaveBy: number; hoursEachWay: number };
}

/** Lay out one day of the plan with day_plan's own rules (no closed-sight drops: these are plan_trip's stops). */
function layOutDay(trip: Trip, dests: Destination[], day: DayPlan): DayLayout | undefined {
  const dest = dests.find((d) => d.id === day.destinationId);
  if (!dest) return undefined;
  const pois = new Map<string, Poi>(dest.pois.map((p) => [p.id, p]));
  const ordered = day.stops.map((s) => pois.get(s.poiId)).filter((p): p is Poi => p !== undefined);
  const arriving = cityDayIndex(trip, day.day) === 0 && day.travel !== undefined;
  const startHour = startHourOf(day, arriving);
  const outKm = ordered.length ? haversineKm(dest, ordered[0]) : 0;
  const excursion = outKm > 15;
  const timeStart = startHour + (excursion ? outKm / 50 : 0);
  const timed = timeDayDetailed(ordered, timeStart, new Set(trip.request.mustSee ?? []));
  const dayTrip =
    excursion && timed.stops.length
      ? { leaveBy: Math.max(0, hoursOf(timed.stops[0].arrive) - outKm / 50 - 0.25), hoursEachWay: round(outKm / 50, 1) }
      : undefined;
  return { dest, startHour, timeStart, timed, ...(dayTrip ? { dayTrip } : {}) };
}

/** The planned stretches of a laid-out day, in minutes since midnight. */
function busyOf(layout: DayLayout): Busy[] {
  const { timed, dayTrip } = layout;
  const items: Busy[] = [];
  for (const s of timed.stops) {
    items.push({ kind: 'stop', label: s.name, start: minutesOf(s.arrive), end: minutesOf(s.depart) });
  }
  for (const m of timed.meals) {
    // A food or market stop at noon is already the stop's own stretch; only a free meal hour is added.
    if (m.kind !== 'break') continue;
    items.push({ kind: 'meal', label: m.meal, start: minutesOf(m.start), end: minutesOf(m.end) });
  }
  timed.stops.forEach((s, i) => {
    if (!s.leg || i === 0) return;
    const from = minutesOf(timed.stops[i - 1].depart);
    const to = Math.min(from + s.leg.minutes, minutesOf(s.arrive));
    if (to > from) items.push({ kind: 'leg', label: timed.stops[i - 1].name, start: from, end: to });
  });
  if (dayTrip && timed.stops.length) {
    const first = timed.stops[0];
    const last = timed.stops[timed.stops.length - 1];
    const leaveBy = minutesOf(fmtTime(dayTrip.leaveBy));
    if (minutesOf(first.arrive) > leaveBy) {
      items.push({ kind: 'drive', label: first.name, start: leaveBy, end: minutesOf(first.arrive) });
    }
    const back = minutesOf(last.depart) + Math.round(dayTrip.hoursEachWay * 60);
    if (back > minutesOf(last.depart)) {
      items.push({ kind: 'drive', label: last.name, start: minutesOf(last.depart), end: back });
    }
  }
  return items;
}

interface FreeStretch {
  start: number;
  end: number;
  prev?: string;
  next?: string;
}

/** Free stretches of 30 minutes or more between the day's start and the end of its last planned stretch. */
function unplannedStretches(layout: DayLayout): FreeStretch[] {
  const { timed, startHour } = layout;
  if (!timed.stops.length) return [];
  const startMin = minutesOf(fmtTime(startHour));
  const blocks = mergeBusy(busyOf(layout));
  const out: FreeStretch[] = [];
  let cursor = startMin;
  let prev: string | undefined;
  for (const b of blocks) {
    if (b.start > cursor) {
      const from = Math.max(cursor, startMin);
      if (b.start - from >= GAP_MIN_MINUTES) out.push({ start: from, end: b.start, ...(prev ? { prev } : {}), next: b.first });
    }
    if (b.end > cursor) {
      cursor = b.end;
      prev = b.last;
    }
  }
  return out;
}

/** One day's gaps, in the order the text prints them. */
function dayGaps(trip: Trip, day: DayPlan, layout: DayLayout): PlanGap[] {
  const where = `Day ${day.day} in ${day.city}`;
  const { timed, timeStart } = layout;
  const out: PlanGap[] = [];
  const stops = timed.stops;
  const last = stops[stops.length - 1];
  const lunch = timed.meals.find((m) => m.meal === 'lunch');
  const dinner = timed.meals.find((m) => m.meal === 'dinner');

  if (!stops.length) {
    out.push({
      code: 'no-sights',
      day: day.day,
      message: day.travel ? `${where} has no sights: travel day from ${day.travel.from}.` : `${where} has no sights booked.`,
    });
  }
  if (!timed.meals.length) {
    out.push({
      code: 'no-meals',
      day: day.day,
      message: `${where} has no meals planned (no lunch or dinner slot).`,
    });
  } else if (stops.length) {
    if (!lunch && timeStart < 13.5) {
      const lastDepart = last.depart;
      const why =
        minutesOf(lastDepart) <= 12 * 60
          ? `the last sight ends at ${lastDepart}, before the planner's noon lunch hour`
          : `the sights run ${stops[0].arrive}–${lastDepart} with no lunch planned${dinner ? ` (the next meal is dinner at ${dinner.start})` : ''}`;
      out.push({ code: 'no-lunch', day: day.day, message: `${where} has no lunch slot: ${why}.` });
    }
    if (!dinner) {
      out.push({
        code: 'no-dinner',
        day: day.day,
        message: `${where} has no dinner slot: the last sight ends at ${last.depart}, too late for the planner's 1 h dinner before midnight.`,
      });
    }
  }

  // Sights the planner dropped from this day (would run past midnight), as day_plan reports them.
  const seen = new Set<string>();
  const drops = [...plannerTimeDrops(trip, day.day, layout.dest), ...timed.dropped.filter((d) => d.reason === 'time')];
  for (const d of drops) {
    if (seen.has(d.poiId)) continue;
    seen.add(d.poiId);
    out.push({
      code: 'sight-unplaced',
      day: day.day,
      sight: d.name,
      message: `${where}: ${d.name}${d.mustSee ? ' (must-see)' : ''} could not be placed — it would run past midnight after the day's other stops.`,
    });
  }

  // Unplanned time: free stretches of at least 30 minutes.
  for (const g of unplannedStretches(layout)) {
    const mins = g.end - g.start;
    const sides = g.prev && g.next ? ` (after ${g.prev}, before ${g.next})` : g.prev ? ` (after ${g.prev})` : g.next ? ` (before ${g.next})` : '';
    out.push({
      code: 'unplanned-time',
      day: day.day,
      start: clockOf(g.start),
      end: clockOf(g.end),
      minutes: mins,
      message: `${where} has ${durationText(mins)} unplanned, ${clockOf(g.start)}–${clockOf(g.end)}${sides}.`,
    });
  }

  // Days that end early: the last sight ends well before the planner's 18:00 evening hold.
  if (last) {
    const depart = minutesOf(last.depart);
    const evening = Math.round(DAY_EVENING_FROM * 60);
    const before = evening - depart;
    if (before >= EARLY_END_MARGIN_MINUTES) {
      out.push({
        code: 'ends-early',
        day: day.day,
        end: last.depart,
        minutes: before,
        message: `${where}: the last sight, ${last.name}, ends at ${last.depart}, ${durationText(before)} before the 18:00 evening hold.`,
      });
    }
  }
  return out;
}

/**
 * Where a trip request leaves gaps. Takes the same arguments as plan_trip and plans it with
 * planTrip, so a PlanError or bad input comes back exactly as plan_trip's. Each day is laid out
 * with day_plan's clock (timeDayDetailed) on the plan's own stops; then the gaps are read off
 * that layout and checkPlannedTrip's closed-sight and must-see-unplaced findings.
 */
export function planGaps(input: PlanInput, dests: Destination[] = allDestinations()): PlanGapsResult {
  const trip = planTrip(input, dests);
  return planGapsForTrip(trip, dests);
}

/** Gaps of an already planned trip (exported so a test can pass a hand-made or edited plan). */
export function planGapsForTrip(trip: Trip, dests: Destination[] = allDestinations()): PlanGapsResult {
  const gaps: PlanGap[] = [];

  for (const day of trip.days) {
    const layout = layOutDay(trip, dests, day);
    if (!layout) continue;
    gaps.push(...dayGaps(trip, day, layout));
  }

  // The checks check_trip already makes that are holes in the plan: a sight closed on its
  // scheduled weekday and a must-see that could not be placed on any day.
  for (const issue of checkPlannedTrip(trip, dests).issues) {
    if (issue.code === 'closed-sight') {
      gaps.push({
        code: 'closed-sight',
        ...(issue.day !== undefined ? { day: issue.day } : {}),
        ...(issue.sight ? { sight: issue.sight } : {}),
        message: issue.message,
      });
    } else if (issue.code === 'must-see-unplaced') {
      gaps.push({ code: 'must-see-unplaced', ...(issue.sight ? { sight: issue.sight } : {}), message: issue.message });
    }
  }

  // By day, then the whole-trip gaps; within a day the fixed code order and time order.
  const dayKey = (g: PlanGap): number => g.day ?? Number.MAX_SAFE_INTEGER;
  const startKey = (g: PlanGap): number => (g.start ? minutesOf(g.start) : -1);
  gaps.sort((a, b) => dayKey(a) - dayKey(b) || CODE_ORDER[a.code] - CODE_ORDER[b.code] || startKey(a) - startKey(b));

  const byCode = Object.fromEntries(GAP_CODES.map((c) => [c, 0])) as Record<GapCode, number>;
  for (const g of gaps) byCode[g.code]++;
  const counts: GapCounts = { total: gaps.length, byCode };
  const daysWithGaps = new Set(gaps.filter((g) => g.day !== undefined).map((g) => g.day)).size;
  const unplannedMinutes = gaps.reduce((n, g) => (g.code === 'unplanned-time' ? n + (g.minutes ?? 0) : n), 0);
  return { kind: 'plan-gaps', days: trip.days.length, daysWithGaps, unplannedMinutes, counts, gaps };
}

/** The one-line summary: the counts by code, with the unplanned time next to unplanned-time. */
export function planGapsSummaryLine(r: PlanGapsResult): string {
  if (!r.counts.total) return `0 gaps in ${plural(r.days, 'day')} — the plan has no holes to fill.`;
  const parts = GAP_CODES.filter((c) => r.counts.byCode[c] > 0).map((c) =>
    c === 'unplanned-time' ? `${r.counts.byCode[c]} unplanned-time (${durationText(r.unplannedMinutes)})` : `${r.counts.byCode[c]} ${c}`,
  );
  return `${r.counts.total} gap${r.counts.total === 1 ? '' : 's'} in ${plural(r.days, 'day')} — ${plural(r.daysWithGaps, 'day')} with gaps: ${parts.join(', ')}.`;
}

/**
 * Plain text: the summary line first, then the gaps grouped under each day (day number, in day
 * order) and a Trip heading for the whole-trip ones, then the data note.
 */
export function planGapsSummary(r: PlanGapsResult): string {
  const lines: string[] = [planGapsSummaryLine(r)];
  if (!r.gaps.length) {
    lines.push('', 'No gaps found.');
  } else {
    const days = [...new Set(r.gaps.filter((g) => g.day !== undefined).map((g) => g.day!))].sort((a, b) => a - b);
    for (const d of days) {
      lines.push('', `Day ${d}`);
      for (const g of r.gaps.filter((x) => x.day === d)) lines.push(`  ${g.code}: ${g.message}`);
    }
    const whole = r.gaps.filter((g) => g.day === undefined);
    if (whole.length) {
      lines.push('', 'Trip');
      for (const g of whole) lines.push(`  ${g.code}: ${g.message}`);
    }
  }
  lines.push('', DISCLAIMER);
  return lines.join('\n');
}
