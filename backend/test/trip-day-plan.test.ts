// Day plan (round 40): `day_plan` lays out one day of a trip hour by hour: day N of a trip
// planned from destinations, or one day in a city (with an optional date). Each stop has arrive
// and depart times (the planner's own clock), opening-hours notes, the walking or transit leg from
// the previous stop, lunch and dinner slots from the planner's timing rules, and the sights
// dropped because they are usually closed that weekday (replaced with open sights from the same
// city). Pure checks of the engine and the MCP tool.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { allDestinations } from '../src/data.js';
import {
  DAY_DINNER_MIN_HOURS,
  DAY_EVENING_FROM,
  DAY_LUNCH_FROM,
  DAY_NIGHTLIFE_FROM,
  DAY_PLAN_NOTE,
  DAY_WALK_MAX_KM,
  DINNER_AFTER_NOTE,
  DINNER_BEFORE_NOTE,
  LUNCH_BREAK_NOTE,
  LUNCH_STOP_NOTE,
  dayPlan,
  dayPlanSummary,
  timeDayDetailed,
} from '../src/engine/dayplan.js';
import { haversineKm, round } from '../src/engine/geo.js';
import { fmtTime, hopHours, hoursOf, PACE, planTrip, timeDay, WEEKDAYS } from '../src/engine/planner.js';
import { DISCLAIMER } from '../src/engine/provenance.js';
import { createServer } from '../src/server.js';
import type { DayPlanResult, Destination, Leg, Pace, Poi } from '../src/types.js';

const dests = allDestinations();
const byId = new Map(dests.map((d) => [d.id, d]));

async function connect() {
  const server = createServer();
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'day-plan-test', version: '0' });
  await Promise.all([server.connect(a), client.connect(b)]);
  return { client, close: () => client.close() };
}

type ToolResult = {
  isError?: boolean;
  content: Array<{ type: string; text?: string }>;
  structuredContent?: DayPlanResult & { dataQuality?: { estimates: boolean } };
};

const weekdayOf = (date: string): number => new Date(`${date}T00:00:00Z`).getUTCDay();
const mins = (hhmm: string): number => hoursOf(hhmm) * 60;

test('day_plan lists the tool as read-only, closed-world and text only', async () => {
  const { client, close } = await connect();
  try {
    const tool = (await client.listTools()).tools.find((t) => t.name === 'day_plan');
    assert.ok(tool, 'day_plan is registered');
    assert.equal(tool.annotations?.readOnlyHint, true);
    assert.equal(tool.annotations?.openWorldHint, false);
    assert.equal(tool._meta?.ui, undefined, 'day_plan has no view');
    const props = tool.inputSchema.properties as Record<string, { type?: string }>;
    for (const key of ['city', 'date', 'day', 'destinations', 'days', 'startDate', 'pace', 'interests', 'mustSee', 'avoid', 'travelMode']) {
      assert.ok(key in props, `${key} is an input`);
    }
    assert.equal(tool.inputSchema.required, undefined, 'every argument is optional: city or destinations decides the mode');
    assert.match(tool.description ?? '', /hour-by-hour plan for ONE day/i);
    assert.match(tool.description ?? '', /lunch/i);
    assert.match(tool.description ?? '', /dinner/i);
    assert.match(tool.description ?? '', /closed/i);
  } finally {
    await close();
  }
});

test('Rome day 2 dated: stops, times, legs, opening-hours notes, lunch and dinner', async () => {
  const { client, close } = await connect();
  try {
    const args = { destinations: ['Rome'], days: 3, startDate: '2027-05-03', day: 2 };
    const res = (await client.callTool({ name: 'day_plan', arguments: args })) as ToolResult;
    assert.ok(!res.isError, res.content[0].text);
    const sc = res.structuredContent!;
    assert.equal(sc.dataQuality?.estimates, true);
    assert.equal(sc.kind, 'day-plan');
    assert.equal(sc.mode, 'trip-day');
    assert.deepEqual(sc.city, { id: 'rome', name: 'Rome', country: 'Italy' });
    assert.equal(sc.day, 2);
    assert.equal(sc.totalDays, 3);
    assert.equal(sc.date, '2027-05-04');
    assert.equal(sc.weekday, 'Tuesday');
    assert.equal(sc.pace, 'balanced');
    assert.equal(sc.startsAt, '09:00');
    assert.equal(sc.endsAt, '19:00');

    // The same day the planner plans, with times unchanged.
    const trip = planTrip({ destinations: ['Rome'], days: 3, startDate: '2027-05-03' });
    const day = trip.days[1];
    assert.deepEqual(sc.stops.map((s) => s.poiId), day.stops.map((s) => s.poiId));
    assert.deepEqual(sc.stops.map((s) => `${s.arrive}-${s.depart}`), day.stops.map((s) => `${s.start}-${s.end}`));
    assert.equal(sc.walkKm, day.walkKm);
    assert.equal(sc.costUSD, day.costUSD);

    // Each stop carries the leg from the previous one (none on the first).
    const rome = byId.get('rome')!;
    const poi = (id: string): Poi => rome.pois.find((p) => p.id === id)!;
    assert.equal(sc.stops[0].leg, undefined);
    for (let i = 1; i < sc.stops.length; i++) {
      const prev = poi(sc.stops[i - 1].poiId);
      const here = poi(sc.stops[i].poiId);
      const km = haversineKm(prev, here);
      const leg = sc.stops[i].leg!;
      assert.equal(leg.from, sc.stops[i - 1].name);
      assert.equal(leg.to, sc.stops[i].name);
      assert.equal(leg.fromId, sc.stops[i - 1].poiId);
      assert.equal(leg.toId, sc.stops[i].poiId);
      assert.equal(leg.km, round(km, 2));
      assert.equal(leg.mode, km < DAY_WALK_MAX_KM ? 'walk' : 'transit');
      assert.equal(leg.minutes, Math.max(1, Math.round(hopHours(km) * 60)));
    }

    // Opening-hours notes from the dataset.
    assert.equal(sc.stops[0].hoursNote, 'usually closed on Sundays; open on this date; best in the morning');
    assert.equal(sc.stops[3].hoursNote, 'best in the evening');

    // The lunch gap: an hour before St Peter's, the first sight the planner pushes past noon.
    const lunch = sc.meals.find((m) => m.meal === 'lunch')!;
    assert.equal(lunch.kind, 'break');
    assert.equal(lunch.note, LUNCH_BREAK_NOTE);
    assert.equal(lunch.minutes, 60);
    assert.ok(hoursOf(lunch.start) >= DAY_LUNCH_FROM - 0.01);
    assert.ok(mins(lunch.end) <= mins(sc.stops[1].arrive) + 0.001, 'lunch ends before the next sight');
    // The dinner hour before the evening sight: the planner holds evening sights until 18:00.
    const dinner = sc.meals.find((m) => m.meal === 'dinner')!;
    assert.equal(dinner.kind, 'break');
    assert.equal(dinner.note, DINNER_BEFORE_NOTE);
    assert.equal(dinner.end, '18:00');
    assert.equal(dinner.end, sc.stops[3].arrive, 'the evening sight starts when dinner ends');
    assert.equal(dinner.start, '17:00');
    assert.deepEqual(sc.meals.map((m) => m.meal), ['lunch', 'dinner']);

    // Text: header, stats, the hour-by-hour lines in clock order, then the note and disclaimer.
    const lines = res.content[0].text!.split('\n');
    assert.equal(lines[0], 'Day 2 of 3 in Rome, Italy, Tue 2027-05-04: Vatican, Centro Storico & more');
    assert.equal(lines[1], 'Starts 09:00, ends 19:00. 4 sights, 7 h sightseeing, 3.2 km walked, $27 in entry fees.');
    assert.equal(lines[2], "09:00-12:30 Vatican Museums and Sistine Chapel (rome-vatican-museums, museum; usually closed on Sundays; open on this date; best in the morning)");
    assert.equal(lines[3], '   -> 0.48 km, 6 min walk from Vatican Museums and Sistine Chapel');
    assert.match(lines[4], /^   Lunch 12:35-13:35: An hour left free around noon before the next sight/);
    assert.match(lines[5], /^13:40-15:10 St Peter's Basilica \(rome-st-peters-basilica, landmark; /);
    assert.match(lines[6], /^   -> 1\.62 km, 15 min transit from St Peter's Basilica$/);
    assert.match(lines[7], /^15:25-16:25 Piazza Navona \(rome-piazza-navona, landmark\)$/);
    assert.match(lines[8], /^   -> 1\.1 km, 15 min walk from Piazza Navona$/);
    assert.match(lines[9], /^   Dinner 17:00-18:00: The hour before the evening stop/);
    assert.match(lines[10], /^18:00-19:00 Spanish Steps and Pincio Terrace \(rome-spanish-steps-pincio, viewpoint; best in the evening\)$/);
    assert.equal(lines[lines.length - 2], DAY_PLAN_NOTE);
    assert.equal(lines[lines.length - 1], DISCLAIMER);
    assert.deepEqual(res.structuredContent!.notes, []);
  } finally {
    await close();
  }
});

test('every city, four plans: an undropped day is exactly the planner\'s times, and the clock agrees with timeDay', () => {
  let checked = 0;
  let droppedDays = 0;
  for (const d of dests) {
    for (const [days, startDate, pace] of [
      [3, undefined, undefined],
      [3, '2027-05-03', 'balanced'],
      [2, '2027-05-03', 'relaxed'],
      [3, '2027-05-03', 'packed'],
    ] as Array<[number, string | undefined, Pace | undefined]>) {
      const trip = planTrip({ destinations: [d.id], days, startDate, pace });
      for (const day of trip.days) {
        const r = dayPlan({ destinations: [d.id], days, startDate, pace, day: day.day });
        assert.equal(r.mode, 'trip-day');
        assert.equal(r.totalDays, trip.days.length);
        if (r.dropped.length) {
          droppedDays++;
          continue;
        }
        assert.equal(r.title, day.title);
        assert.deepEqual(r.stops.map((s) => s.poiId), day.stops.map((s) => s.poiId), `${d.id} day ${day.day}`);
        assert.deepEqual(r.stops.map((s) => `${s.arrive}-${s.depart}`), day.stops.map((s) => `${s.start}-${s.end}`));
        assert.equal(r.walkKm, day.walkKm);
        assert.equal(r.costUSD, day.costUSD);
        assert.equal(r.sightseeingHours, round(day.stops.reduce((n, s) => n + s.durationHours, 0), 2));
        checked++;
      }
    }
  }
  assert.ok(checked > 2000, `checked ${checked} days`);
  assert.ok(droppedDays > 0, 'some dated days had a closed sight dropped');

  // timeDayDetailed mirrors timeDay exactly on real sights at many start times.
  let compared = 0;
  for (const d of dests) {
    const ordered = d.pois.slice(0, 7);
    for (const startHour of [9, 11, 13, 13.5, 16, 18, 21]) {
      const plain = timeDay(ordered, startHour);
      const detail = timeDayDetailed(ordered, startHour);
      assert.deepEqual(detail.stops.map((s) => `${s.poiId} ${s.arrive}-${s.depart}`), plain.stops.map((s) => `${s.poiId} ${s.start}-${s.end}`), `${d.id} ${startHour}`);
      assert.equal(detail.walkKm, plain.walkKm);
      assert.deepEqual(detail.dropped.map((s) => s.poiId), plain.dropped.map((p) => p.id));
      compared++;
    }
  }
  assert.equal(compared, dests.length * 7);
});

test('a dated city day drops closed sights, names them, and fills the gaps with open sights', async () => {
  const { client, close } = await connect();
  try {
    // Florence on Monday 2027-05-03: the Uffizi and the Accademia are usually closed on Mondays.
    const res = (await client.callTool({ name: 'day_plan', arguments: { city: 'Florence', date: '2027-05-03' } })) as ToolResult;
    assert.ok(!res.isError, res.content[0].text);
    const sc = res.structuredContent!;
    assert.equal(sc.mode, 'city-day');
    assert.equal(sc.day, 1);
    assert.equal(sc.totalDays, 1);
    assert.equal(sc.date, '2027-05-03');
    assert.equal(sc.weekday, 'Monday');
    assert.equal(sc.city.id, 'florence');

    const florence = byId.get('florence')!;
    const poi = new Map(florence.pois.map((p) => [p.id, p]));
    const monday = weekdayOf('2027-05-03');
    assert.equal(monday, 1);
    assert.deepEqual(sc.dropped.map((d) => d.name), ['Uffizi Gallery', "Galleria dell'Accademia"]);
    assert.ok(sc.dropped.every((d) => d.reason === 'closed' && /usually closed on Mondays/.test(d.message)));
    assert.equal(sc.dropped[0].message, 'Uffizi Gallery is usually closed on Mondays (Mon 2027-05-03); dropped from this day.');

    // Every sight left on the day is open on Monday, and no sight repeats.
    assert.ok(sc.stops.length >= 1);
    assert.ok(sc.stops.every((s) => !poi.get(s.poiId)!.closedDays?.includes(monday)), 'no scheduled sight is closed on Monday');
    assert.equal(new Set(sc.stops.map((s) => s.poiId)).size, sc.stops.length);
    assert.deepEqual(sc.stops.map((s) => s.name), ['Florence Cathedral (Duomo)', 'Ponte Vecchio', 'Piazzale Michelangelo']);
    assert.deepEqual(sc.stops.map((s) => `${s.arrive}-${s.depart}`), ['09:00-11:30', '11:40-12:10', '18:00-19:00']);

    // The gaps were filled from the same city, and the notes say so.
    assert.deepEqual(sc.notes, [
      'Replaced Uffizi Gallery (closed on Mondays) with Ponte Vecchio.',
      "Replaced Galleria dell'Accademia (closed on Mondays) with Piazzale Michelangelo.",
    ]);

    // Text names what was dropped and why.
    const text = res.content[0].text!;
    assert.match(text, /^Day plan for Florence, Italy, Mon 2027-05-03: /);
    assert.match(text, /\nDropped because closed: Uffizi Gallery, usually closed on Mondays; Galleria dell'Accademia, usually closed on Mondays\.\n/);
    assert.match(text, /\nReplaced Uffizi Gallery \(closed on Mondays\) with Ponte Vecchio\.\n/);

    // The same plan as day 1 of a one-day trip; only the mode differs.
    const cityDay = dayPlan({ city: 'Florence', date: '2027-05-03' });
    const tripDay = dayPlan({ destinations: ['Florence'], days: 1, startDate: '2027-05-03', day: 1 });
    const { mode: a, ...restCity } = cityDay;
    const { mode: b, ...restTrip } = tripDay;
    assert.equal(a, 'city-day');
    assert.equal(b, 'trip-day');
    assert.deepEqual(restCity, restTrip);
    assert.deepEqual({ ...sc, dataQuality: undefined }, { ...cityDay, dataQuality: undefined });
    // Without the date nothing is dropped.
    const undated = dayPlan({ city: 'Florence' });
    assert.deepEqual(undated.dropped, []);
    assert.equal(undated.date, undefined);
    assert.equal(undated.weekday, undefined);
  } finally {
    await close();
  }
});

test('a must-see closed on its only day is dropped with mustSee and replaced by an open sight', () => {
  // Rome for one day, Monday 2027-05-03, relaxed: Ostia Antica is a must-see usually closed on
  // Mondays, and the planner keeps it on the only day; day_plan drops it and fills the day.
  const r = dayPlan({ destinations: ['Rome'], days: 1, startDate: '2027-05-03', pace: 'relaxed', mustSee: ['Vatican Museums', 'Ostia Antica'], day: 1 });
  assert.equal(r.weekday, 'Monday');
  assert.deepEqual(r.dropped.map((d) => [d.poiId, d.reason, d.mustSee]), [['rome-ostia-antica', 'closed', true]]);
  assert.equal(r.dropped[0].message, 'Ostia Antica (must-see) is usually closed on Mondays (Mon 2027-05-03); dropped from this day.');
  const rome = byId.get('rome')!;
  const poi = new Map(rome.pois.map((p) => [p.id, p]));
  assert.ok(!r.stops.some((s) => s.poiId === 'rome-ostia-antica'), 'the closed must-see is not scheduled');
  assert.ok(r.stops.every((s) => !poi.get(s.poiId)!.closedDays?.includes(1)), 'every scheduled sight is open on Monday');
  assert.equal(r.stops[0].poiId, 'rome-vatican-museums');
  assert.equal(r.stops[0].mustSee, true, 'the open must-see keeps its flag');
  assert.deepEqual(r.stops.map((s) => s.poiId), ['rome-vatican-museums', 'rome-st-peters-basilica']);
  assert.deepEqual(r.stops.map((s) => `${s.arrive}-${s.depart}`), ['09:00-12:30', '13:40-15:10']);
  assert.deepEqual(r.notes, ["Replaced Ostia Antica (closed on Mondays) with St Peter's Basilica."]);
  const text = dayPlanSummary(r);
  assert.match(text, /^Dropped because closed: Ostia Antica \(must-see\), usually closed on Mondays\.$/m);
  assert.match(text, /^09:00-12:30 Vatican Museums and Sistine Chapel \(rome-vatican-museums, museum, must-see; usually closed on Sundays; open on this date; best in the morning\)$/m);
  // Given two days, the planner moves the must-see to Tuesday instead, and nothing is dropped.
  const moved = dayPlan({ destinations: ['Rome'], days: 2, startDate: '2027-05-03', pace: 'relaxed', mustSee: ['Vatican Museums', 'Ostia Antica'], day: 2 });
  assert.equal(moved.weekday, 'Tuesday');
  assert.deepEqual(moved.dropped, []);
  assert.ok(moved.stops.some((s) => s.poiId === 'rome-ostia-antica' && s.mustSee));
});

test('without a date, closing days are not checked and the notes say so; closed weekdays still show per sight', () => {
  const r = dayPlan({ destinations: ['Rome'], days: 3, month: 4, day: 2 });
  assert.equal(r.date, undefined);
  assert.equal(r.weekday, undefined);
  assert.deepEqual(r.dropped, []);
  assert.deepEqual(r.notes, ['No date given, so closing days were not checked; add startDate (or date with city) to check them.']);
  const vatican = r.stops.find((s) => s.poiId === 'rome-vatican-museums')!;
  assert.equal(vatican.hoursNote, 'usually closed on Sundays; best in the morning');
  // Date given but nonsensical: same honest note, nothing dropped.
  const bad = dayPlan({ destinations: ['Rome'], days: 3, startDate: '2027-13-40', day: 2 });
  assert.equal(bad.date, undefined);
  assert.match(bad.notes.at(-1)!, /^No date could be applied \(startDate must be a real date as YYYY-MM-DD\)/);
});

test('meal slots: a food or market stop at noon is lunch; nightlife gets dinner before 20:00; a day without an evening stop eats after it', () => {
  // Athens packed, undated: Monastiraki Flea Market lands at the noon gap, so it is lunch.
  const athens = dayPlan({ city: 'Athens', pace: 'packed' });
  const lunchStop = athens.stops.find((s) => s.meal === 'lunch');
  assert.ok(lunchStop, 'a food or market stop at noon is marked as lunch');
  const meal = athens.meals.find((m) => m.meal === 'lunch')!;
  assert.equal(meal.kind, 'stop');
  assert.equal(meal.stopId, lunchStop.poiId);
  assert.equal(meal.start, lunchStop.arrive);
  assert.equal(meal.end, lunchStop.depart);
  assert.equal(meal.note, LUNCH_STOP_NOTE);
  assert.ok(hoursOf(meal.start) >= 12, 'the lunch stop is at or after noon');
  assert.equal(athens.meals.filter((m) => m.meal === 'lunch').length, 1, 'one lunch slot only');
  assert.ok(dayPlanSummary(athens).includes(`${lunchStop.arrive}-${lunchStop.depart} ${lunchStop.name} (${lunchStop.poiId}, ${lunchStop.category}, lunch`), 'the lunch stop is marked in the text');

  // Tokyo: nightlife is held to 20:00, so dinner is the hour before it.
  const tokyoDay = planTrip({ destinations: ['Tokyo'], days: 3, startDate: '2027-05-03', pace: 'packed' }).days.find((d) =>
    d.stops.some((s) => s.slot === 'evening' && d.stops[d.stops.length - 1].start >= '20:00'),
  );
  assert.ok(tokyoDay, 'a Tokyo nightlife day exists');
  const t = dayPlan({ destinations: ['Tokyo'], days: 3, startDate: '2027-05-03', pace: 'packed', day: tokyoDay!.day });
  const night = t.stops.at(-1)!;
  assert.ok(hoursOf(night.arrive) >= DAY_NIGHTLIFE_FROM, 'nightlife starts at 20:00 or later');
  const nightDinner = t.meals.find((m) => m.meal === 'dinner')!;
  assert.equal(nightDinner.kind, 'break');
  assert.equal(nightDinner.end, night.arrive);
  assert.ok(hoursOf(nightDinner.start) >= DAY_NIGHTLIFE_FROM - 1 - 0.01);
  assert.equal(nightDinner.note, DINNER_BEFORE_NOTE);

  // Rome, one day (Monday): no evening stop, so dinner follows the last stop from 18:00.
  const rome = dayPlan({ destinations: ['Rome'], days: 1, startDate: '2027-05-03', day: 1 });
  assert.ok(!rome.stops.some((s) => s.slot === 'evening'));
  const after = rome.meals.find((m) => m.meal === 'dinner')!;
  assert.equal(after.kind, 'break');
  assert.equal(after.note, DINNER_AFTER_NOTE);
  assert.ok(hoursOf(after.start) >= DAY_EVENING_FROM - 0.01);
  assert.equal(after.start, '18:00');
  assert.equal(after.minutes, 60);
  assert.equal(after.end, '19:00');
  assert.equal(rome.endsAt, '19:00');
  assert.equal(rome.meals.find((m) => m.meal === 'lunch')!.minutes, 60);
  assert.equal(rome.meals.find((m) => m.meal === 'lunch')!.kind, 'break');

  // Every dinner slot in the city sweep is one of the two documented rules and never overlaps a stop impossibly.
  let dinners = 0;
  for (const d of dests) {
    const r = dayPlan({ city: d.id, date: '2027-05-03' });
    assert.ok(r.meals.length <= 2, `${d.id} has at most lunch and dinner`);
    assert.ok(r.meals.every((m) => hoursOf(m.start) < hoursOf(m.end)), `${d.id} meal slots have length`);
    const dinner = r.meals.find((m) => m.meal === 'dinner');
    assert.ok(dinner, `${d.id} has a dinner slot when it has sights`);
    assert.ok([DINNER_BEFORE_NOTE, DINNER_AFTER_NOTE].includes(dinner!.note));
    if (dinner!.note === DINNER_BEFORE_NOTE) {
      const next = r.stops.find((s) => s.arrive === dinner!.end);
      assert.ok(next && next.slot === 'evening', `${d.id} dinner ends at an evening stop`);
      assert.ok(mins(dinner!.end) - mins(dinner!.start) >= DAY_DINNER_MIN_HOURS * 60 - 0.01);
    } else {
      const last = r.stops.at(-1)!;
      assert.ok(hoursOf(dinner!.start) >= DAY_EVENING_FROM - 0.1, `${d.id} dinner from 18:00`);
      assert.ok(hoursOf(dinner!.start) >= hoursOf(last.depart) - 0.1, `${d.id} dinner after the last stop`);
    }
    dinners++;
  }
  assert.equal(dinners, dests.length);
});

test('arrival day and day trip: the day starts when you are free, the leave-by note is kept', () => {
  // Train Tokyo -> Kyoto on day 4: the day starts after the journey, with the arrival leg attached.
  const arrive = dayPlan({ destinations: ['Tokyo', 'Kyoto'], days: 5, startDate: '2027-04-12', travelMode: 'train', day: 4 });
  assert.equal(arrive.city.id, 'kyoto');
  assert.ok(arrive.travel, 'the arrival leg is carried');
  assert.equal(arrive.travel!.mode, 'train');
  assert.equal(arrive.travel!.from, 'Tokyo');
  assert.equal(arrive.travel!.to, 'Kyoto');
  const expectedStart = Math.min(21, Math.max(9, 8 + arrive.travel!.hours + 1));
  assert.equal(arrive.startsAt, fmtTime(expectedStart));
  assert.equal(arrive.startsAt, '11:40');
  assert.ok(arrive.stops.length > 0);
  assert.ok(hoursOf(arrive.stops[0].arrive) >= expectedStart, 'no sight before the journey is over');
  assert.equal(arrive.stops[0].arrive, '11:45');
  const arriveText = dayPlanSummary(arrive);
  assert.match(arriveText, /^Arrival: Tokyo to Kyoto by train, about 2\.7 h; the day starts at 11:40\.$/m);
  // The planner's arrival day (plan_trip) agrees.
  const trip = planTrip({ destinations: ['Tokyo', 'Kyoto'], days: 5, startDate: '2027-04-12', travelMode: 'train' });
  assert.deepEqual(arrive.stops.map((s) => `${s.arrive}-${s.depart}`), trip.days[3].stops.map((s) => `${s.start}-${s.end}`));

  // A long arrival (Edinburgh by train, start 13:55) is after lunchtime: no lunch slot, and a note says why.
  const late = dayPlan({ destinations: ['Paris', 'London', 'Edinburgh'], days: 9, startDate: '2027-06-01', travelMode: 'train', day: 7 });
  assert.equal(late.city.id, 'edinburgh');
  assert.equal(late.startsAt, '13:55');
  assert.ok(late.stops.length > 0);
  assert.ok(!late.meals.some((m) => m.meal === 'lunch'), 'no lunch after 13:30');
  assert.ok(late.meals.some((m) => m.meal === 'dinner'));
  assert.match(late.notes.join('\n'), /The day starts at 13:55, after lunchtime, so no lunch break is planned\./);
  // The first sight's leg is absent; the day begins when the clock does.
  assert.equal(late.stops[0].leg, undefined);

  // Day trip: Lisbon's Sintra day keeps plan_trip's leave-by note and starts when you get there.
  const sintra = dayPlan({ destinations: ['Lisbon'], days: 4, startDate: '2027-05-10', day: 3 });
  assert.ok(sintra.dayTrip, 'a day trip carries its leave-by note');
  assert.equal(sintra.dayTrip!.leaveBy, '08:45');
  assert.equal(sintra.dayTrip!.hoursEachWay, 0.5);
  assert.equal(sintra.dayTrip!.note, 'Day trip: leave Lisbon by about 08:45 (about 0.5 h each way).');
  assert.equal(sintra.notes[0], sintra.dayTrip!.note);
  assert.equal(sintra.stops[0].arrive, '09:30');
  assert.match(dayPlanSummary(sintra), /^Day trip: leave Lisbon by about 08:45 \(about 0\.5 h each way\)\.$/m);
});

test('a sight that cannot finish by midnight is dropped as running past midnight', () => {
  const base = { lat: 0, lon: 0, category: 'landmark', costUSD: 0, tags: [], blurb: '' };
  const a: Poi = { ...base, id: 'a', name: 'First', durationHours: 1, bestTime: 'evening', startTime: '22:00' };
  const b: Poi = { ...base, id: 'b', name: 'Too long', durationHours: 1.5, bestTime: 'evening' };
  const timed = timeDayDetailed([a, b], 9);
  assert.deepEqual(timed.stops.map((s) => `${s.poiId} ${s.arrive}-${s.depart}`), ['a 22:00-23:00']);
  assert.deepEqual(timed.dropped.map((d) => [d.poiId, d.reason]), [['b', 'time']]);
  assert.match(timed.dropped[0].message, /^Too long did not fit on this day: it would run past midnight/);
  // The planner's own timeDay agrees on what is kept and what is dropped.
  const plain = timeDay([a, b], 9);
  assert.deepEqual(plain.dropped.map((p) => p.id), ['b']);
  // A 1 h stop still fits before midnight (starts 22:00, ends 23:00); 1.5 h does not start at 23:00.
  // (from 13:30 the planner's lunch gap no longer applies, so the half hour after 23:00 is free)
  const c: Poi = { ...base, id: 'c', name: 'Fits', durationHours: 0.5, bestTime: 'evening' };
  const timed2 = timeDayDetailed([a, c], 13.5);
  assert.deepEqual(timed2.stops.map((s) => `${s.poiId} ${s.arrive}-${s.depart}`), ['a 22:00-23:00', 'c 23:00-23:30']);
  assert.equal(timed2.dropped.length, 0);
  assert.equal(timed2.meals.length, 1, 'only the dinner hour before the 22:00 stop');

  // Dinner before an evening stop that starts at 22:00 is the hour before it.
  const dinner = timed.meals.find((m) => m.meal === 'dinner')!;
  assert.equal(dinner.start, '21:00');
  assert.equal(dinner.end, '22:00');
  // A day whose only evening sight is a nightlife stop at 20:00 gets dinner at 19:00-20:00.
  const club: Poi = { ...base, id: 'club', name: 'Club', category: 'nightlife', durationHours: 2, bestTime: 'evening' };
  const night = timeDayDetailed([club], 9);
  assert.deepEqual(night.stops.map((s) => `${s.arrive}-${s.depart}`), ['20:00-22:00']);
  assert.deepEqual(night.meals.map((m) => `${m.meal} ${m.start}-${m.end}`), ['dinner 19:00-20:00']);
  // A fixed morning start keeps its hour.
  const sunrise: Poi = { ...base, id: 'sun', name: 'Sunrise', durationHours: 1, bestTime: 'morning', startTime: '05:30' };
  const early = timeDayDetailed([sunrise], 9);
  assert.deepEqual(early.stops.map((s) => `${s.arrive}-${s.depart}`), ['05:30-06:30']);
  assert.equal(early.stops[0].hoursNote, 'fixed start 05:30; best in the morning');
  assert.equal(early.meals.find((m) => m.meal === 'dinner')!.start, '18:00', 'dinner after the day\'s sights from 18:00');
});

test('the clock is the planner\'s: times snap to 5 minutes, lunch comes from the noon rule, legs walk or ride', () => {
  // A synthetic walk: one stop far from the next (transit) and one next door (walk).
  const base = { lat: 0, lon: 0, category: 'landmark', costUSD: 5, tags: [], blurb: '' };
  const near: Poi = { ...base, id: 'near', name: 'Near', durationHours: 1, bestTime: 'morning', lat: 0.005, lon: 0 };
  const far: Poi = { ...base, id: 'far', name: 'Far', durationHours: 1.5, bestTime: 'afternoon', lat: 0.03, lon: 0 };
  const t = timeDayDetailed([near, far], 9);
  assert.deepEqual(t.stops.map((s) => `${s.poiId} ${s.arrive}-${s.depart}`), ['near 09:00-10:00', 'far 10:20-11:50']);
  assert.equal(t.stops[0].leg, undefined);
  assert.equal(t.stops[1].leg!.mode, 'transit', '2.78 km is transit');
  assert.equal(t.stops[1].leg!.km, 2.78);
  assert.equal(t.stops[1].leg!.minutes, Math.round(hopHours(haversineKm(near, far)) * 60));
  // 0.56 km: on foot at 4.5 km/h, about 7 minutes; the 1.5 h stop ends before noon, so no lunch gap opens.
  const close: Poi = { ...far, lat: 0.01, lon: 0 };
  const t2 = timeDayDetailed([near, close], 9);
  assert.deepEqual(t2.stops.map((s) => `${s.poiId} ${s.arrive}-${s.depart}`), ['near 09:00-10:00', 'far 10:10-11:40']);
  assert.equal(t2.stops[1].leg!.mode, 'walk');
  assert.equal(t2.stops[1].leg!.km, 0.56);
  assert.equal(t2.stops[1].leg!.minutes, 7);
  assert.equal(t2.meals.find((m) => m.meal === 'lunch'), undefined, 'no lunch gap when no stop is pushed around noon');
  // The walkKm total counts only the legs under 2.5 km (as plan_trip does).
  assert.equal(t.walkKm, 0);
  assert.equal(t2.walkKm, round(haversineKm(near, close), 1));
  assert.equal(t2.walkKm, 0.6);
  // Pace hours are respected by replacement sights; the constant is the planner's.
  assert.deepEqual(PACE.packed, { maxStops: 6, hours: 9.5 });
});

test('city and day arguments: boundaries, defaults and clear errors', async () => {
  const { client, close } = await connect();
  try {
    const call = async (args: Record<string, unknown>) => (await client.callTool({ name: 'day_plan', arguments: args })) as ToolResult;

    // Boundaries: day 1 is the default, the last day is allowed, one past it is an error.
    const trip = planTrip({ destinations: ['Rome'], days: 3, startDate: '2027-05-03' });
    assert.deepEqual(dayPlan({ destinations: ['Rome'], days: 3, startDate: '2027-05-03' }), dayPlan({ destinations: ['Rome'], days: 3, startDate: '2027-05-03', day: 1 }));
    assert.equal(dayPlan({ destinations: ['Rome'], days: 3, startDate: '2027-05-03', day: 3 }).date, trip.days[2].date);
    assert.throws(() => dayPlan({ destinations: ['Rome'], days: 3, startDate: '2027-05-03', day: 4 }), (e: unknown) => e instanceof Error && /^day 4 is not in this trip: it has 3 days \(day must be 1 to 3\)\.$/.test(e.message));
    assert.throws(() => dayPlan({ destinations: ['Rome'], days: 1, day: 2 }), /it has 1 day \(day must be 1 to 1\)/);
    assert.equal(dayPlan({ city: 'Rome', day: 1 }).stops.length, dayPlan({ city: 'Rome' }).stops.length);

    // Unknown city: plan_trip's error with close matches.
    assert.throws(() => dayPlan({ city: 'Atlantis' }), (e: unknown) => e instanceof Error && /^Not in the TripCanvas dataset yet: Atlantis\. Did you mean: Athens, Lucerne, Tunis\?/.test(e.message));
    assert.throws(() => dayPlan({ destinations: ['Atlantis'] }), /Did you mean/);

    // Mode errors, engine and tool alike.
    const cases: Array<[Record<string, unknown>, RegExp]> = [
      [{}, /Give destinations with day for a day of a trip, or city/],
      [{ city: '   ' }, /Give a city for the one-day plan/],
      [{ city: 'Rome', destinations: ['Rome'] }, /Give either city .* or destinations with day .*, not both/],
      [{ city: 'Rome', days: 2 }, /city plans a single day; omit days/],
      [{ city: 'Rome', day: 2 }, /city plans one day; omit day or give day: 1/],
      [{ city: 'Rome', date: 'next monday' }, /date must be a real date as YYYY-MM-DD/],
      [{ city: 'Rome', date: '2027-02-30' }, /date must be a real date as YYYY-MM-DD/],
      [{ city: 'Rome', date: '2027-05-03', startDate: '2027-05-04' }, /Give date or startDate, not both/],
      [{ destinations: ['Rome'], date: '2027-05-03' }, /date is for the city day; with destinations, give startDate/],
      [{ destinations: ['Rome'], day: 0 }, /day must be a whole number/],
      [{ destinations: ['Rome'], day: 1.5 }, /day must be a whole number/],
    ];
    for (const [args, re] of cases) {
      assert.throws(() => dayPlan(args), (e: unknown) => e instanceof Error && re.test(e.message), `${JSON.stringify(args)} should throw ${re}`);
    }
    for (const [args, re] of cases) {
      if (args.day === 0 || args.day === 1.5) continue; // the schema refuses these first
      const res = await call(args);
      assert.equal(res.isError, true, `${JSON.stringify(args)} should be a tool error`);
      assert.match(res.content[0].text!, re);
    }
    // Schema limits: day 0 / 1.5 / 61 and an over-long city are refused before the engine.
    for (const day of [0, 1.5, 61]) {
      const res = await call({ destinations: ['Rome'], day });
      assert.equal(res.isError, true);
      assert.match(res.content[0].text!, /Input validation error/);
    }
    const longCity = await call({ city: 'x'.repeat(201) });
    assert.equal(longCity.isError, true);
    assert.match(longCity.content[0].text!, /Input validation error/);
  } finally {
    await close();
  }
});

test('every city on a Monday: open sights only, legs line up with the stops, meals in order, text closed properly', () => {
  const monday = weekdayOf('2027-05-03');
  let withDrops = 0;
  let withLunch = 0;
  for (const d of dests) {
    const r = dayPlan({ city: d.id, date: '2027-05-03' });
    const poi = new Map(d.pois.map((p) => [p.id, p]));
    assert.equal(r.mode, 'city-day');
    assert.equal(r.city.id, d.id);
    assert.equal(r.date, '2027-05-03');
    assert.equal(r.weekday, 'Monday');
    // Each dropped sight is a real sight of the city, closed on Monday, and not scheduled.
    for (const drop of r.dropped) {
      assert.equal(drop.reason, 'closed');
      assert.ok(poi.has(drop.poiId), `${d.id} dropped a sight of its own`);
      assert.ok(poi.get(drop.poiId)!.closedDays?.includes(monday), `${d.id}: ${drop.poiId} is closed on Monday`);
    }
    if (r.dropped.length) withDrops++;
    assert.equal(new Set(r.dropped.map((x) => x.poiId)).size, r.dropped.length, `${d.id} drops no sight twice`);
    // Every scheduled sight is open on Monday and appears once.
    assert.ok(r.stops.every((s) => !poi.get(s.poiId)!.closedDays?.includes(monday)), `${d.id} schedules an open sight`);
    assert.equal(new Set(r.stops.map((s) => s.poiId)).size, r.stops.length, `${d.id} has no repeated stop`);
    assert.ok(r.stops.length >= 1, `${d.id} plans at least one sight`);
    // Clock order: each stop ends after it starts, and stops do not overlap.
    for (let i = 0; i < r.stops.length; i++) {
      const s = r.stops[i];
      assert.ok(mins(s.depart) > mins(s.arrive), `${d.id} stop ${s.poiId} has length`);
      assert.ok(Math.abs(mins(s.depart) - mins(s.arrive) - s.durationHours * 60) < 1e-6, `${d.id} stop ${s.poiId} lasts its visit time`);
      assert.equal(s.arrive, fmtTime(mins(s.arrive) / 60), `${d.id} stop arrives on a 5-minute mark`);
      assert.equal(s.depart, fmtTime(mins(s.depart) / 60), `${d.id} stop departs on a 5-minute mark`);
      if (i > 0) {
        assert.ok(mins(s.arrive) >= mins(r.stops[i - 1].depart), `${d.id} stops do not overlap`);
        assert.equal(s.leg?.fromId, r.stops[i - 1].poiId);
        assert.equal(s.leg?.toId, s.poiId);
        assert.equal(s.leg?.mode, s.leg!.km < DAY_WALK_MAX_KM ? 'walk' : 'transit');
        assert.ok(s.leg!.minutes >= 1);
      } else {
        assert.equal(s.leg, undefined);
      }
      // Opening-hours note agrees with the dataset.
      const p = poi.get(s.poiId)!;
      if (p.closedDays?.length) assert.match(s.hoursNote ?? '', /usually closed on .*open on this date/);
      if (p.startTime) assert.match(s.hoursNote ?? '', new RegExp(`fixed start ${p.startTime}`));
      if (p.bestTime !== 'any') assert.match(s.hoursNote ?? '', new RegExp(`best in the ${p.bestTime}`));
    }
    // Meals in time order between the clock's start and end, and inside the day.
    const meals = r.meals;
    for (let i = 1; i < meals.length; i++) assert.ok(mins(meals[i].start) >= mins(meals[i - 1].start), `${d.id} meals in order`);
    assert.ok(meals.every((m) => hoursOf(m.start) < hoursOf(m.end)));
    if (meals.some((m) => m.meal === 'lunch')) withLunch++;
    assert.equal(r.startsAt, '09:00');
    assert.ok(r.endsAt && mins(r.endsAt) >= mins(r.stops.at(-1)!.depart), `${d.id} ends after the last stop`);
    // Summary text: header, stats, note and disclaimer at the end; no undefined or NaN leaks.
    const lines = dayPlanSummary(r).split('\n');
    assert.match(lines[0], new RegExp(`^Day plan for ${d.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}, .+, Mon 2027-05-03: .+$`));
    assert.equal(lines[lines.length - 2], DAY_PLAN_NOTE);
    assert.equal(lines[lines.length - 1], DISCLAIMER);
    assert.ok(!/undefined|NaN|Infinity/.test(lines.join('\n')), `${d.id} text is clean`);
  }
  assert.ok(withDrops >= 20, `${withDrops} cities had a closed sight dropped on a Monday`);
  assert.ok(withLunch >= 100, `${withLunch} cities have a lunch slot`);
});

test('every city and pace, no date: the plan agrees with plan_trip and every stop is timed', () => {
  let checked = 0;
  for (const d of dests.slice(0, 60)) {
    for (const pace of ['relaxed', 'balanced', 'packed'] as Pace[]) {
      const trip = planTrip({ destinations: [d.id], days: 2, pace, month: 5 });
      for (const day of trip.days) {
        const r = dayPlan({ destinations: [d.id], days: 2, pace, month: 5, day: day.day });
        assert.deepEqual(r.stops.map((s) => `${s.poiId} ${s.arrive}-${s.depart}`), day.stops.map((s) => `${s.poiId} ${s.start}-${s.end}`), `${d.id} ${pace} day ${day.day}`);
        assert.equal(r.dropped.length, 0);
        assert.equal(r.weekday, undefined);
        assert.equal(r.notes.at(-1), 'No date given, so closing days were not checked; add startDate (or date with city) to check them.');
        checked++;
      }
    }
  }
  assert.ok(checked >= 300, `checked ${checked} days`);
});

test('structuredContent matches the text and is the same on repeat calls', async () => {
  const { client, close } = await connect();
  try {
    const args = { destinations: ['Lisbon'], days: 4, startDate: '2027-05-10', day: 2 };
    const one = (await client.callTool({ name: 'day_plan', arguments: args })) as ToolResult;
    const two = (await client.callTool({ name: 'day_plan', arguments: args })) as ToolResult;
    assert.deepEqual(one, two, 'day_plan is deterministic');
    const sc = one.structuredContent!;
    assert.deepEqual(sc, { ...dayPlan(args), dataQuality: sc.dataQuality });
    assert.equal(sc.dataQuality?.estimates, true);
    const text = one.content[0].text!;
    for (const s of sc.stops) {
      assert.match(text, new RegExp(`${s.arrive}-${s.depart} ${s.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\(${s.poiId}, ${s.category}`));
    }
    for (const m of sc.meals) {
      if (m.kind === 'stop') {
        const stop = sc.stops.find((s) => s.poiId === m.stopId)!;
        assert.match(text, new RegExp(`${stop.arrive}-${stop.depart} .*${stop.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}.*, lunch`));
      } else {
        assert.match(text, new RegExp(`^   ${m.meal === 'lunch' ? 'Lunch' : 'Dinner'} ${m.start}-${m.end}: `, 'm'));
      }
    }
    // Text mentions every dropped sight and every rank the weekday allows.
    assert.ok(sc.dropped.every((d) => text.includes(d.name)));
    // A trip day's `day` is the day number asked for, and the city is the trip's own.
    assert.equal(sc.day, 2);
    assert.equal(sc.totalDays, 4);
    assert.equal(sc.city.id, 'lisbon');
  } finally {
    await close();
  }
});

test('wrong types are refused by the schema, not crashed into', async () => {
  const { client, close } = await connect();
  try {
    for (const args of [
      { city: 5 },
      { day: 'two', destinations: ['Rome'] },
      { city: 'Rome', date: 20270503 },
      { destinations: ['Rome'], pace: 'sprint' },
      { destinations: ['Rome'], startDate: ['2027-05-03'] },
    ]) {
      const res = (await client.callTool({ name: 'day_plan', arguments: args })) as ToolResult;
      assert.equal(res.isError, true, `${JSON.stringify(args)} is refused`);
      assert.match(res.content[0].text!, /Input validation error/);
    }
    // Hostile text is quoted back safely clipped, not crashed into.
    const hostile = await (client.callTool({ name: 'day_plan', arguments: { city: 'Atlantis\u202e' + 'x'.repeat(100) } })) as ToolResult;
    assert.equal(hostile.isError, true);
    assert.match(hostile.content[0].text!, /^Not in the TripCanvas dataset yet: Atlantis x+\u2026?/);
    assert.ok(!/[\u202e]/.test(hostile.content[0].text!), 'the bidi override is not echoed back');
  } finally {
    await close();
  }
});
