// Day plan (round 40): "what does day 2 look like, hour by hour?" or "plan my Monday in Florence".
// One day from the planner's own engine (planTrip), re-timed with the planner's timing rules into
// an hour-by-hour timeline: each sight's arrival and departure time, its opening-hours note from
// the dataset (closed weekdays, fixed start times, best time of day), the walking or transit leg
// from the previous sight (the same rule timeDay uses: under 1.2 km on foot at 4.5 km/h, otherwise
// 0.17 h + km / 22 on transit), and the lunch and dinner slots the planner's rules leave (a lunch
// hour around noon, evening sights held to 18:00 and nightlife to 20:00). When the day is dated,
// sights usually closed on that weekday are dropped from the day and named with the reason, and
// the next open sights from the same city fill the gaps. Sights that cannot finish by midnight
// are dropped too and said so. Pure logic and data, no I/O.
import { allDestinations } from '../data.js';
import type {
  DayDroppedSight,
  DayLeg,
  DayMealSlot,
  DayPlanExcursion,
  DayPlanResult,
  DayPlanStop,
  Destination,
  Leg,
  Pace,
  Poi,
  Trip,
} from '../types.js';
import { clip } from './echo.js';
import { centroid, haversineKm, round } from './geo.js';
import {
  dayTitle,
  fmtTime,
  hopHours,
  hoursOf,
  orderDay,
  PACE,
  planTrip,
  PlanError,
  rankPois,
  WEEKDAYS,
  type PlanInput,
} from './planner.js';
import { DISCLAIMER } from './provenance.js';
import { keysOf, norm, resolveDestination, splitPlaces } from './search.js';

/** The rule notes, said once in every text answer. */
export const DAY_PLAN_NOTE =
  "Times follow the planner's rules: a day starts at 09:00 (or when you are free after an arrival journey), morning sights come first, an hour is left around noon for lunch, and evening sights start no earlier than 18:00 (nightlife 20:00). Legs are straight-line between the dataset's coordinates: under 1.2 km on foot at 4.5 km/h, otherwise 10 minutes plus 22 km/h for transit. The dataset has no opening hours beyond closed weekdays and fixed start times, so check current hours before you go.";

/** Legs shorter than this are walked; the rest take transit (the planner's hop rule). */
export const DAY_WALK_MAX_KM = 1.2;
export const DAY_WALK_SPEED_KMH = 4.5;
/** The planner's lunch gap: a non-food sight that would start at noon is pushed to 12:15 plus 1 h. */
export const DAY_LUNCH_FROM = 12.25;
export const DAY_LUNCH_HOURS = 1;
/** Evening sights start no earlier than 18:00; nightlife no earlier than 20:00. */
export const DAY_EVENING_FROM = 18;
export const DAY_NIGHTLIFE_FROM = 20;
/** A dinner slot must be at least this long before the evening stop to be shown there. */
export const DAY_DINNER_MIN_HOURS = 0.5;

export const LUNCH_BREAK_NOTE = "An hour left free around noon before the next sight (the planner's lunch gap).";
export const LUNCH_STOP_NOTE = 'A food or market stop around the noon gap counts as lunch.';
export const DINNER_BEFORE_NOTE =
  'The hour before the evening stop: the planner holds evening sights until 18:00 and nightlife until 20:00.';
export const DINNER_AFTER_NOTE = 'Dinner after the day\'s sights: from 18:00 when the day ends earlier, or right after the last stop.';

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export interface DayPlanParams extends Omit<PlanInput, 'destinations'> {
  /** Trip cities for a day of a planned trip (same as plan_trip); give with day. */
  destinations?: PlanInput['destinations'];
  /** One city for a single-day plan (a name, id or alias); give with optional date. */
  city?: string;
  /** The day's date, YYYY-MM-DD, for a city day (its weekday decides what is closed). */
  date?: string;
  /** Which day of the trip to detail, 1-based. Default 1. */
  day?: number;
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** A real calendar date from YYYY-MM-DD, read in UTC as the planner dates days. */
function isoDate(s: string): Date | undefined {
  const m = ISO_DATE.exec(s.trim());
  if (!m) return undefined;
  const year = Number(m[1]);
  const d = new Date(Date.UTC(year, Number(m[2]) - 1, Number(m[3])));
  const ok = d.getUTCFullYear() === year && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]);
  return ok ? d : undefined;
}

/** Weekday (0 = Sunday) of an ISO date YYYY-MM-DD, read in UTC as the planner dates days. */
function weekdayOf(date: string): number | undefined {
  return isoDate(date)?.getUTCDay();
}

/** Opening-hours note for a sight from the dataset: closed weekdays, fixed start, best time. */
function hoursNoteFor(p: Poi, weekday: number | undefined): string | undefined {
  const parts: string[] = [];
  if (p.startTime) parts.push(`fixed start ${p.startTime}`);
  if (p.closedDays?.length) {
    const days = p.closedDays.map((d) => WEEKDAYS[d]).join(', ');
    parts.push(weekday === undefined ? `usually closed on ${days}` : `usually closed on ${days}; open on this date`);
  }
  if (p.bestTime === 'morning' || p.bestTime === 'afternoon' || p.bestTime === 'evening') parts.push(`best in the ${p.bestTime}`);
  return parts.length ? parts.join('; ') : undefined;
}

/** One entry of the day's timeline, in the order it happens. */
export type DayEvent =
  | { kind: 'leg'; leg: DayLeg }
  | { kind: 'meal'; meal: DayMealSlot }
  | { kind: 'stop'; index: number };

export interface TimedDay {
  stops: DayPlanStop[];
  meals: DayMealSlot[];
  events: DayEvent[];
  dropped: DayDroppedSight[];
  walkKm: number;
  endsAt?: string;
}

/**
 * Put clock times, legs and meal slots on an ordered day. The clock is exactly `timeDay`'s (same
 * snapping, lunch rule, evening floor, fixed starts and midnight cut), extended with the detail
 * the day plan shows: the leg before each stop, the lunch gap, a dinner hour before the evening
 * stop (or after the last stop), and each stop's opening-hours note.
 */
export function timeDayDetailed(
  ordered: Poi[],
  startHour: number,
  must: ReadonlySet<string> = new Set(),
  weekday?: number,
): TimedDay {
  let t = startHour;
  let lunchDone = startHour >= 13.5;
  let walkKm = 0;
  let prev: Poi | undefined;
  let dinnerPlaced = false;
  let lastEnd = startHour;
  const stops: DayPlanStop[] = [];
  const meals: DayMealSlot[] = [];
  const events: DayEvent[] = [];
  const dropped: DayDroppedSight[] = [];
  const snapUp = (h: number): number => Math.ceil(h * 12 - 1e-9) / 12;

  ordered.forEach((p) => {
    let ready = t;
    let hopKm = 0;
    let lunch = lunchDone;
    if (prev) {
      hopKm = haversineKm(prev, p);
      ready += hopHours(hopKm);
    }
    // The planner's lunch rule: a food or market stop at noon is lunch; any other sight is pushed
    // past a one-hour lunch gap.
    let lunchBreak: { start: number; end: number } | undefined;
    let lunchAtStop = false;
    if (!lunch && ready >= 12) {
      if (p.category !== 'food' && p.category !== 'market') {
        // Snap the gap up to the clock's 5-minute marks, as the stop times are: a gap rounded down
        // would start before the traveller arrives. The stop after it still starts at the same
        // time (snapUp(m + 1 h) = snapUp(m) + 1 h), so the planner's clock does not move.
        const start = snapUp(Math.max(ready, DAY_LUNCH_FROM));
        lunchBreak = { start, end: start + DAY_LUNCH_HOURS };
        ready = start + DAY_LUNCH_HOURS;
      } else {
        lunchAtStop = true;
      }
      lunch = true;
    }
    let at = ready;
    if (p.bestTime === 'evening') at = Math.max(at, p.category === 'nightlife' ? DAY_NIGHTLIFE_FROM : DAY_EVENING_FROM);
    if (p.startTime) {
      const fixed = hoursOf(p.startTime);
      if (!prev || fixed > at) at = fixed;
    }
    at = snapUp(at);
    // A meal slot is not lunch at dinner time: a food or market stop that the evening hold moves
    // to 18:00 or later (after a long morning, or an evening stop reached after noon) is not
    // lunch, and the planner's noon gap is not shown as lunch when it falls at or after 18:00
    // (the stop keeps the planner's time; only the meal label is left out). A lunch that really
    // is before 18:00 is still shown, even before an evening stop.
    const lunchShown = at < DAY_EVENING_FROM;
    if (at + p.durationHours > 23.95) {
      // A long evening stop would run past midnight; the planner starts it early enough to finish.
      const latest = Math.floor((23.95 - p.durationHours) * 12 + 1e-9) / 12;
      at = Math.max(snapUp(ready), latest);
      if (at + p.durationHours > 23.95 + 1e-9) {
        const isMust = must.has(p.id);
        dropped.push({
          poiId: p.id,
          name: p.name,
          reason: 'time',
          message: `${p.name}${isMust ? ' (must-see)' : ''} did not fit on this day: it would run past midnight after the day's other stops, so it was left out. A slower pace or an extra day makes room.`,
          ...(isMust ? { mustSee: true } : {}),
        });
        return;
      }
    }

    // The stop is kept: commit the leg, the lunch gap and the dinner hour before it, in time order.
    let leg: DayLeg | undefined;
    if (prev) {
      leg = {
        from: prev.name,
        to: p.name,
        fromId: prev.id,
        toId: p.id,
        km: round(hopKm, 2),
        mode: hopKm < DAY_WALK_MAX_KM ? 'walk' : 'transit',
        minutes: Math.max(1, Math.round(hopHours(hopKm) * 60)),
      };
      events.push({ kind: 'leg', leg });
    }
    if (lunchBreak && lunchBreak.start < DAY_EVENING_FROM) {
      const meal: DayMealSlot = {
        meal: 'lunch',
        start: fmtTime(lunchBreak.start),
        end: fmtTime(lunchBreak.end),
        kind: 'break',
        minutes: Math.round((lunchBreak.end - lunchBreak.start) * 60),
        note: LUNCH_BREAK_NOTE,
      };
      meals.push(meal);
      events.push({ kind: 'meal', meal });
    }
    if (!dinnerPlaced && p.bestTime === 'evening') {
      // On the clock's 5-minute marks and no earlier than arriving; if that leaves under the
      // minimum, the evening's dinner is placed after the day's sights below instead.
      const startH = snapUp(Math.max(ready, at - 1));
      if (at - startH >= DAY_DINNER_MIN_HOURS - 1e-9) {
        const meal: DayMealSlot = {
          meal: 'dinner',
          start: fmtTime(startH),
          end: fmtTime(at),
          kind: 'break',
          minutes: Math.round((at - startH) * 60),
          note: DINNER_BEFORE_NOTE,
        };
        meals.push(meal);
        events.push({ kind: 'meal', meal });
        dinnerPlaced = true;
      }
    }
    if (prev && hopKm < 2.5) walkKm += hopKm;
    lunchDone = lunch;
    prev = p;
    const end = at + p.durationHours;
    t = end;
    const stop: DayPlanStop = {
      poiId: p.id,
      name: p.name,
      category: p.category,
      arrive: fmtTime(at),
      depart: fmtTime(end),
      durationHours: p.durationHours,
      costUSD: p.costUSD,
      slot: at < 12 ? 'morning' : at < 17.5 ? 'afternoon' : 'evening',
      ...(p.neighborhood !== undefined ? { neighborhood: p.neighborhood } : {}),
      blurb: p.blurb,
      ...(must.has(p.id) ? { mustSee: true } : {}),
      ...(leg ? { leg } : {}),
      ...(hoursNoteFor(p, weekday) ? { hoursNote: hoursNoteFor(p, weekday) } : {}),
      ...(lunchAtStop && lunchShown ? { meal: 'lunch' as const } : {}),
    };
    stops.push(stop);
    events.push({ kind: 'stop', index: stops.length - 1 });
    if (lunchAtStop && lunchShown) {
      const meal: DayMealSlot = {
        meal: 'lunch',
        start: stop.arrive,
        end: stop.depart,
        kind: 'stop',
        stopId: p.id,
        minutes: Math.round(p.durationHours * 60),
        note: LUNCH_STOP_NOTE,
      };
      meals.push(meal);
      events.push({ kind: 'meal', meal });
    }
    lastEnd = end;
  });

  // No evening stop held a dinner hour: dinner is after the day's sights, from 18:00 if the day
  // ended earlier, or right after the last stop.
  if (!dinnerPlaced && stops.length) {
    const startH = Math.max(t, DAY_EVENING_FROM);
    if (startH + 1 <= 23.95 + 1e-9) {
      const meal: DayMealSlot = {
        meal: 'dinner',
        start: fmtTime(startH),
        end: fmtTime(startH + 1),
        kind: 'break',
        minutes: 60,
        note: DINNER_AFTER_NOTE,
      };
      meals.push(meal);
      events.push({ kind: 'meal', meal });
      lastEnd = Math.max(lastEnd, startH + 1);
    }
  }

  // Meals in time order (a lunch stop shares its stop's start time and follows it).
  meals.sort((a, b) => hoursOf(a.start) - hoursOf(b.start) || (a.kind === b.kind ? 0 : a.kind === 'break' ? -1 : 1));

  return {
    stops,
    meals,
    events,
    dropped,
    walkKm: round(walkKm, 1),
    ...(stops.length || meals.length ? { endsAt: fmtTime(lastEnd) } : {}),
  };
}

/** The days a city has in a trip, in order, so an arrival day is recognised. */
export function cityDayIndex(trip: Trip, day: number): number {
  const picked = trip.days.find((d) => d.day === day);
  if (!picked) return 0;
  return trip.days.filter((d) => d.destinationId === picked.destinationId).findIndex((d) => d.day === day);
}

/** The planner's start hour for a day: 09:00, or when you are free after the arrival journey. */
export function startHourOf(day: { travel?: Leg }, arriving: boolean): number {
  if (!arriving || !day.travel) return 9;
  return Math.min(day.travel.mode === 'train' ? 21 : 16, Math.max(9, 8 + day.travel.hours + 1));
}

/**
 * Open sights from the same city that can take the place of sights dropped as closed: the city's
 * ranked sights not already scheduled anywhere in the trip, open on the weekday, in the same part
 * of town, respecting the pace's hours and one evening sight a day.
 */
function replacementPois(
  dest: Destination,
  trip: Trip,
  kept: Poi[],
  count: number,
  weekday: number,
  skip: ReadonlySet<string> = new Set(),
): Poi[] {
  const excluded = new Set<string>([...(trip.request.excludePois ?? []), ...(trip.request.avoid ?? [])]);
  for (const d of trip.days) {
    if (d.destinationId !== dest.id) continue;
    for (const s of d.stops) excluded.add(s.poiId);
  }
  const pace: Pace = trip.pace;
  const pool = rankPois(dest, trip.request.interests, excluded);
  const hasEvening = (list: Poi[]): boolean => list.some((x) => x.bestTime === 'evening');
  let hours = kept.reduce((n, p) => n + p.durationHours, 0);
  const out: Poi[] = [];
  for (const p of pool) {
    if (out.length >= count) break;
    if (skip.has(p.id) || p.closedDays?.includes(weekday)) continue;
    if (p.bestTime === 'evening' && (hasEvening(kept) || hasEvening(out))) continue;
    if (kept.length) {
      // Keep a day trip a day trip and a city day in town, as groupDays does.
      const away = haversineKm(dest, kept[0]) > 15;
      const km = haversineKm(centroid(kept), p);
      if (away ? haversineKm(dest, p) < 10 || km > 25 : km > 12) continue;
    }
    if (hours + p.durationHours > PACE[pace].hours + 1e-9) continue;
    out.push(p);
    hours += p.durationHours;
  }
  return out;
}

/**
 * Sights planTrip dropped for running past midnight on the chosen day. The trip's day holds only
 * the stops that fit, and the planner names each drop in its warnings ("<name>[ (must-see)] did not
 * fit on day N in <city>: <reason>"), so the day plan reads them back to report them under
 * `dropped` (reason "time") exactly as it reports its own midnight drops.
 */
export function plannerTimeDrops(trip: Trip, dayNo: number, dest: Destination): DayDroppedSight[] {
  const lead = `did not fit on day ${dayNo} in ${dest.name}: `;
  const out: DayDroppedSight[] = [];
  for (const w of trip.warnings) {
    const at = w.indexOf(lead);
    if (at <= 0) continue;
    const label = w.slice(0, at).trimEnd();
    const mustSee = label.endsWith(' (must-see)');
    const name = mustSee ? label.slice(0, -' (must-see)'.length) : label;
    const p = dest.pois.find((x) => x.name === name);
    if (!p || out.some((d) => d.poiId === p.id)) continue;
    out.push({
      poiId: p.id,
      name: p.name,
      reason: 'time',
      message: `${p.name}${mustSee ? ' (must-see)' : ''} did not fit on this day: it would run past midnight after the day's other stops, so it was left out. A slower pace or an extra day makes room.`,
      ...(mustSee ? { mustSee: true } : {}),
    });
  }
  return out;
}

/**
 * Destinations a `city` text names. splitPlaces reads the places in it, and when the whole text
 * only matched a city mentioned inside it ('Rome/Florence', 'Rome Italy Florence') every city
 * whose own name, id or alias appears as a whole word is added too. Two or more means the caller
 * named a trip, not one city.
 */
function namedCities(city: string, dests: Destination[]): Destination[] {
  const out: Destination[] = [];
  const add = (d: Destination | undefined): void => {
    if (d && !out.some((x) => x.id === d.id)) out.push(d);
  };
  for (const place of splitPlaces(city, dests)) add(resolveDestination(place, dests).match);
  const whole = resolveDestination(city, dests);
  if (whole.via === 'contains' || whole.via === 'prefix') {
    const words = ` ${norm(city)} `;
    for (const d of dests) if (keysOf(d).some((k) => k.length >= 3 && words.includes(` ${k} `))) add(d);
  }
  return out;
}

/**
 * An hour-by-hour plan for one day: day `day` of a trip planned from `destinations`, or one day
 * in a `city` (with an optional `date`). Unknown cities, a city that names several places, a day
 * outside the trip, both or neither of city and destinations are PlanErrors with a message the
 * caller can act on.
 */
export function dayPlan(params: DayPlanParams, dests: Destination[] = allDestinations()): DayPlanResult {
  const hasCity = typeof params.city === 'string' && params.city.trim().length > 0;
  const hasDestinations = params.destinations !== undefined;
  if (params.city !== undefined && !hasCity) {
    throw new PlanError('Give a city for the one-day plan, for example Florence, or use destinations with day for a day of a planned trip.');
  }
  if (hasCity && hasDestinations) {
    throw new PlanError('Give either city (a one-day plan in that city) or destinations with day (a day of a planned trip), not both.');
  }
  if (!hasCity && !hasDestinations) {
    throw new PlanError('Give destinations with day for a day of a trip, or city (and optional date) for one day in a city, for example {"destinations":["Rome"],"days":3,"day":2} or {"city":"Florence","date":"2027-05-03"}.');
  }

  const base: PlanInput = {
    destinations: params.destinations as PlanInput['destinations'],
    days: params.days,
    startDate: params.startDate,
    month: params.month,
    pace: params.pace,
    interests: params.interests,
    mustSee: params.mustSee,
    avoid: params.avoid,
    excludePois: params.excludePois,
    travelMode: params.travelMode,
    optimizeRoute: params.optimizeRoute,
    returnToStart: params.returnToStart,
    order: params.order,
    travellers: params.travellers,
    travelers: params.travelers,
    style: params.style,
    budgetUSD: params.budgetUSD,
  };

  const notes: string[] = [];
  let trip: Trip;
  let picked: Trip['days'][number];
  let mode: DayPlanResult['mode'];
  /** A real date the caller asked to apply; set only when it was a valid YYYY-MM-DD. */
  let givenDate: string | undefined;

  if (hasCity) {
    const city = params.city!.trim();
    if (params.days !== undefined) {
      throw new PlanError('city plans a single day; omit days, or give destinations with days and day for a day of a planned trip.');
    }
    if (params.day !== undefined && params.day !== 1) {
      throw new PlanError(`city plans one day; omit day or give day: 1. To see day ${params.day} of a trip, give destinations with days instead.`);
    }
    const several = namedCities(city, dests);
    if (several.length > 1) {
      throw new PlanError(
        `city plans one city, but that names ${several.length}: ${several.map((d) => d.name).join(', ')}. Give one city, or use destinations with days and day for a day of a planned trip.`,
      );
    }
    let dateStr: string | undefined;
    if (params.date !== undefined) {
      if (typeof params.date !== 'string' || !isoDate(params.date)) {
        throw new PlanError('date must be a real date as YYYY-MM-DD, for example 2027-05-03.');
      }
      dateStr = params.date.trim();
    }
    if (dateStr && params.startDate !== undefined && String(params.startDate).trim() !== dateStr) {
      throw new PlanError(`Give date or startDate, not both: they differ (${dateStr} and ${clip(String(params.startDate))}).`);
    }
    dateStr = dateStr ?? (params.startDate !== undefined && isoDate(String(params.startDate)) ? String(params.startDate).trim() : undefined);
    givenDate = dateStr;
    // An unknown city is plan_trip's PlanError with close matches.
    const cityInput: PlanInput = { ...base, destinations: [{ query: city, days: 1 }], days: 1, startDate: dateStr };
    trip = planTrip(cityInput, dests);
    picked = trip.days[0];
    mode = 'city-day';
  } else {
    if (params.date !== undefined) {
      throw new PlanError('date is for the city day; with destinations, give startDate (the trip\'s first day) and day.');
    }
    if (params.day !== undefined && (!Number.isInteger(params.day) || params.day < 1)) {
      throw new PlanError('day must be a whole number from 1 to the trip\'s length.');
    }
    const dayNo = params.day ?? 1;
    if (params.startDate !== undefined && isoDate(String(params.startDate)) !== undefined) givenDate = String(params.startDate).trim();
    trip = planTrip(base, dests);
    if (dayNo > trip.days.length) {
      throw new PlanError(`day ${dayNo} is not in this trip: it has ${trip.days.length} day${trip.days.length === 1 ? '' : 's'} (day must be 1 to ${trip.days.length}).`);
    }
    picked = trip.days[dayNo - 1];
    mode = 'trip-day';
  }

  const dest = dests.find((d) => d.id === picked.destinationId);
  if (!dest) throw new PlanError(`The day's city ${clip(picked.city)} is not in the dataset.`);
  const poisById = new Map(dest.pois.map((p) => [p.id, p]));
  const date = picked.date;
  const weekday = date ? weekdayOf(date) : undefined;
  const mustIds = new Set(trip.request.mustSee ?? []);
  // Sights the planner itself left off this day past midnight (not in picked.stops): reported too.
  const plannedTimeDrops = plannerTimeDrops(trip, picked.day, dest);

  // The day's sights in the planner's order, then anything closed on this weekday.
  const plannedPois: Poi[] = [];
  for (const s of picked.stops) {
    const p = poisById.get(s.poiId);
    if (p) plannedPois.push(p);
  }
  const closedStops = weekday === undefined ? [] : picked.stops.filter((s) => poisById.get(s.poiId)?.closedDays?.includes(weekday));
  const closedIds = new Set(closedStops.map((s) => s.poiId));
  const kept = plannedPois.filter((p) => !closedIds.has(p.id));

  const dropped: DayDroppedSight[] = [];
  if (weekday !== undefined) {
    for (const s of closedStops) {
      const isMust = mustIds.has(s.poiId);
      dropped.push({
        poiId: s.poiId,
        name: s.name,
        reason: 'closed',
        message: `${s.name}${isMust ? ' (must-see)' : ''} is usually closed on ${WEEKDAYS[weekday]} (${DAY_SHORT[weekday]} ${date}); dropped from this day.`,
        ...(isMust ? { mustSee: true } : {}),
      });
    }
  }

  let added: Poi[] = [];
  if (closedStops.length && weekday !== undefined) {
    added = replacementPois(dest, trip, kept, closedStops.length, weekday, new Set(plannedTimeDrops.map((d) => d.poiId)));
    added.forEach((p, i) => {
      notes.push(`Replaced ${closedStops[i].name} (closed on ${WEEKDAYS[weekday]}) with ${p.name}.`);
    });
  }
  const ordered = added.length ? orderDay([...kept, ...added]) : kept;

  const leg = picked.travel;
  const arriving = cityDayIndex(trip, picked.day) === 0 && leg !== undefined;
  const startHour = startHourOf(picked, arriving);
  // A day trip starts when you get there, not when you leave the hotel (the planner's rule).
  const outKm = ordered.length ? haversineKm(dest, ordered[0]) : 0;
  const excursion = outKm > 15;
  const timeStart = startHour + (excursion ? outKm / 50 : 0);

  const timed = timeDayDetailed(ordered, timeStart, mustIds, weekday);
  dropped.push(...plannedTimeDrops, ...timed.dropped);

  const stops = timed.stops;
  const sightseeingHours = round(stops.reduce((n, s) => n + s.durationHours, 0), 2);
  const costUSD = round(stops.reduce((n, s) => n + s.costUSD, 0));

  // Notes: the planner's own day note for a day it booked no stops on (a travel day, an open day),
  // then what this tool adds. The planner's leave-by note is re-derived above from the day laid
  // out here, so a closed day-trip sight replaced by a sight in town does not keep it.
  let dayTrip: DayPlanExcursion | undefined;
  if (excursion && stops.length) {
    const leaveBy = Math.max(0, hoursOf(stops[0].arrive) - outKm / 50 - 0.25);
    const hoursEachWay = round(outKm / 50, 1);
    const note = `Day trip: leave ${dest.name} by about ${fmtTime(leaveBy)} (about ${hoursEachWay} h each way).`;
    dayTrip = { leaveBy: fmtTime(leaveBy), hoursEachWay, note };
    notes.unshift(note);
  } else if (picked.note && picked.stops.length === 0) {
    notes.unshift(picked.note);
  }
  if (!stops.length && picked.stops.length) {
    notes.push(`Every sight planned for this day is closed on ${WEEKDAYS[weekday!]} (${DAY_SHORT[weekday!]} ${date}); nothing is left to visit.`);
  }
  if (weekday === undefined) {
    if (givenDate !== undefined) {
      // The planner leaves the trip undated only when its dates would run past 9999-12-31.
      notes.push(`No date could be applied: a ${trip.days.length}-day trip from ${givenDate} would run past 31 December 9999, so closing days were not checked.`);
    } else {
      notes.push(
        params.startDate !== undefined || params.date !== undefined
          ? 'No date could be applied (startDate must be a real date as YYYY-MM-DD), so closing days were not checked.'
          : 'No date given, so closing days were not checked; add startDate (or date with city) to check them.',
      );
    }
  }
  if (stops.length && startHour >= 13.5) {
    notes.push(`The day starts at ${fmtTime(startHour)}, after lunchtime, so no lunch break is planned.`);
  }

  return {
    kind: 'day-plan',
    mode,
    city: { id: dest.id, name: dest.name, country: dest.country },
    day: picked.day,
    totalDays: trip.days.length,
    ...(date ? { date } : {}),
    ...(weekday !== undefined ? { weekday: DAY_NAMES[weekday] } : {}),
    pace: trip.pace,
    title: dayTitle(stops, dest.name),
    startsAt: fmtTime(startHour),
    ...(timed.endsAt ? { endsAt: timed.endsAt } : {}),
    stops,
    meals: timed.meals,
    walkKm: timed.walkKm,
    sightseeingHours,
    costUSD,
    ...(picked.travel ? { travel: picked.travel } : {}),
    ...(picked.returnTravel ? { returnTravel: picked.returnTravel } : {}),
    ...(dayTrip ? { dayTrip } : {}),
    dropped,
    notes,
  };
}

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
const hoursText = (n: number): string => (Number.isInteger(n) ? String(n) : String(Number(n.toFixed(2))));

/** Plain-text hour-by-hour plan for hosts that only show text; the same figures are in structuredContent. */
export function dayPlanSummary(r: DayPlanResult): string {
  const datePart = r.date && r.weekday ? `, ${DAY_SHORT[new Date(`${r.date}T00:00:00Z`).getUTCDay()]} ${r.date}` : '';
  const head =
    r.mode === 'trip-day'
      ? `Day ${r.day} of ${r.totalDays} in ${r.city.name}, ${r.city.country}${datePart}: ${r.title}`
      : `Day plan for ${r.city.name}, ${r.city.country}${datePart}: ${r.title}`;
  const stats = [
    `Starts ${r.startsAt}${r.endsAt ? `, ends ${r.endsAt}` : ''}.`,
    r.stops.length
      ? `${plural(r.stops.length, 'sight')}, ${hoursText(r.sightseeingHours)} h sightseeing, ${r.walkKm} km walked${r.costUSD > 0 ? `, $${r.costUSD} in entry fees` : ''}.`
      : 'No sights planned.',
  ];
  const lines = [head, stats.join(' ')];

  if (r.travel) {
    const via = r.travel.via?.length ? ` via ${r.travel.via.join(', ')}` : '';
    lines.push(`Arrival: ${r.travel.from} to ${r.travel.to} by ${r.travel.mode}${via}, about ${r.travel.hours} h; the day starts at ${r.startsAt}.`);
  }
  if (r.returnTravel) {
    const via = r.returnTravel.via?.length ? ` via ${r.returnTravel.via.join(', ')}` : '';
    lines.push(`Return: ${r.returnTravel.mode} to ${r.returnTravel.to} from ${r.returnTravel.from}${via}, about ${r.returnTravel.hours} h.`);
  }
  if (r.dayTrip) lines.push(r.dayTrip.note);

  // The timeline in clock order: a leg leaves when the previous stop ends, then any meal break,
  // then the stop.
  type Row = { at: number; order: number; line: string };
  const rows: Row[] = [];
  r.stops.forEach((s, i) => {
    if (s.leg) {
      const leaves = i > 0 ? r.stops[i - 1].depart : s.arrive;
      rows.push({ at: hoursOf(leaves), order: 0, line: `   -> ${s.leg.km} km, ${s.leg.minutes} min ${s.leg.mode} from ${s.leg.from}` });
    }
    const stopLine = `${s.arrive}-${s.depart} ${s.name} (${s.poiId}, ${s.category}${s.mustSee ? ', must-see' : ''}${s.meal ? ', lunch' : ''}${s.hoursNote ? `; ${s.hoursNote}` : ''})`;
    rows.push({ at: hoursOf(s.arrive), order: 2, line: stopLine });
  });
  for (const m of r.meals) {
    if (m.kind === 'stop') continue;
    rows.push({
      at: hoursOf(m.start),
      order: 1,
      line: `   ${m.meal === 'lunch' ? 'Lunch' : 'Dinner'} ${m.start}-${m.end}: ${m.note}`,
    });
  }
  rows.sort((a, b) => a.at - b.at || a.order - b.order);
  for (const row of rows) lines.push(row.line);

  const closed = r.dropped.filter((d) => d.reason === 'closed');
  const late = r.dropped.filter((d) => d.reason === 'time');
  if (closed.length) {
    const wd = r.date ? weekdayOf(r.date) : undefined;
    const day = wd !== undefined ? WEEKDAYS[wd] : 'that day';
    lines.push(`Dropped because closed: ${closed.map((d) => `${d.name}${d.mustSee ? ' (must-see)' : ''}, usually closed on ${day}`).join('; ')}.`);
  }
  if (late.length) lines.push(`Dropped (would run past midnight): ${late.map((d) => `${d.name}${d.mustSee ? ' (must-see)' : ''}`).join(', ')}.`);
  // The day-trip note is printed above the timeline; notes still carries it for structuredContent.
  const tailNotes = r.dayTrip ? r.notes.filter((n) => n !== r.dayTrip!.note) : r.notes;
  lines.push(...tailNotes, DAY_PLAN_NOTE, DISCLAIMER);
  return lines.join('\n');
}
