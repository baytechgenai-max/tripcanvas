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
import { fmtTime, hopHours, hoursOf, PACE, planTrip, timeDay, WEEKDAYS, type PlanInput } from '../src/engine/planner.js';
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
    assert.match(lines[4], /^   Lunch 12:40-13:40: An hour left free around noon before the next sight/);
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

test('no lunch slot is shown at dinner time: a lunch never starts at or after 18:00 or after dinner', () => {
  // Round 46 QA: the planner's noon rule fires when a stop after noon is reached, before the
  // evening hold moves it to 18:00. A long morning (Beijing packed, Los Angeles packed) left a
  // "Lunch 18:05-19:05" gap before the evening stop, and an evening food or market stop reached
  // after noon was labelled lunch at 18:00 (Cairo relaxed: "Dinner 17:00-18:00" then
  // "Lunch 18:00-20:00"). The sight times are the planner's and stay; the meal label no longer
  // claims lunch at dinner time.
  const cairo = dayPlan({ city: 'Cairo', date: '2027-05-03', pace: 'relaxed' });
  assert.deepEqual(cairo.stops.map((s) => `${s.arrive}-${s.depart} ${s.poiId}${s.meal ? ' [lunch]' : ''}`), [
    '09:00-12:00 cairo-pyramids-of-giza',
    '18:00-20:00 cairo-khan-el-khalili',
  ]);
  assert.deepEqual(cairo.meals.map((m) => `${m.meal} ${m.kind} ${m.start}-${m.end}`), ['dinner break 17:00-18:00']);
  assert.doesNotMatch(dayPlanSummary(cairo), /Lunch|, lunch/);
  assert.match(dayPlanSummary(cairo), /^18:00-20:00 Khan el-Khalili \(cairo-khan-el-khalili, market; best in the evening\)$/m);

  // Beijing packed: Great Wall 10:15-15:15, the planner's hour gap 18:05-19:05, evening hutongs
  // 19:05-21:35. The gap is the planner's clock and the stop keeps 19:05, but no lunch is shown.
  const beijing = dayPlan({ city: 'Beijing', date: '2027-05-03', pace: 'packed' });
  assert.deepEqual(beijing.stops.map((s) => `${s.arrive}-${s.depart}`), ['10:15-15:15', '19:05-21:35']);
  assert.deepEqual(beijing.meals.map((m) => `${m.meal} ${m.kind} ${m.start}-${m.end}`), ['dinner break 21:35-22:35']);
  assert.equal(beijing.endsAt, '22:35');
  assert.doesNotMatch(dayPlanSummary(beijing), /Lunch|, lunch/);

  // Los Angeles packed: Universal 10:50-17:50, then Griffith Observatory 19:15-21:15 (was "Lunch 18:15-19:15").
  const la = dayPlan({ city: 'Los Angeles', date: '2027-05-03', pace: 'packed' });
  assert.deepEqual(la.stops.map((s) => `${s.arrive}-${s.depart}`), ['09:00-10:30', '10:50-17:50', '19:15-21:15']);
  assert.deepEqual(la.meals.map((m) => `${m.meal} ${m.kind} ${m.start}-${m.end}`), ['dinner break 21:15-22:15']);

  // The stop times are still exactly the planner's (timeDay) for these three days.
  for (const r of [cairo, beijing, la]) {
    const dest = byId.get(r.city.id)!;
    const pois = new Map(dest.pois.map((p) => [p.id, p]));
    const ordered = r.stops.map((s) => pois.get(s.poiId)!);
    const trip = planTrip({ destinations: [r.city.id], days: 1, startDate: r.date, pace: r.pace });
    assert.deepEqual(r.stops.map((s) => `${s.poiId}@${s.arrive}-${s.depart}`), trip.days[0].stops.map((s) => `${s.poiId}@${s.start}-${s.end}`));
    const outKm = haversineKm(dest, ordered[0]);
    const plain = timeDay(ordered, hoursOf(r.startsAt) + (outKm > 15 ? outKm / 50 : 0));
    assert.deepEqual(plain.stops.map((s) => `${s.poiId}@${s.start}-${s.end}`), r.stops.map((s) => `${s.poiId}@${s.arrive}-${s.depart}`));
  }

  // Synthetic: a food evening stop reached after noon is lunch at noon, not at its 18:00 start.
  const base = { lat: 0, lon: 0, costUSD: 0, tags: [], blurb: '' };
  const morning: Poi = { ...base, id: 'm', name: 'Morning', category: 'museum', durationHours: 2, bestTime: 'morning' };
  const foodEve: Poi = { ...base, id: 'f', name: 'Food evening', category: 'food', durationHours: 2, bestTime: 'evening' };
  const marketEve: Poi = { ...base, id: 'k', name: 'Market evening', category: 'market', durationHours: 1.5, bestTime: 'evening' };
  const museumEve: Poi = { ...base, id: 'n', name: 'Museum evening', category: 'museum', durationHours: 2, bestTime: 'evening' };
  // 09:00-11:00 morning, walk 0 km, ready 11:00 (< noon so no noon rule), held to 18:00: no lunch.
  const none = timeDayDetailed([morning, foodEve], 9);
  assert.deepEqual(none.meals.map((m) => `${m.meal} ${m.kind} ${m.start}-${m.end}`), ['dinner break 17:00-18:00']);
  assert.equal(none.stops[1].meal, undefined);
  // A morning ending after noon (09:00-12:30) makes the noon rule fire for the evening stop held to 18:00.
  const lateMorning: Poi = { ...base, id: 'l', name: 'Late morning', category: 'museum', durationHours: 3.5, bestTime: 'morning' };
  const foodHeld = timeDayDetailed([lateMorning, foodEve], 9);
  assert.deepEqual(foodHeld.stops.map((s) => `${s.arrive}-${s.depart}`), ['09:00-12:30', '18:00-20:00']);
  assert.equal(foodHeld.stops[1].meal, undefined, 'an evening food stop is not lunch');
  assert.deepEqual(foodHeld.meals.map((m) => `${m.meal} ${m.kind} ${m.start}-${m.end}`), ['dinner break 17:00-18:00']);
  const marketHeld = timeDayDetailed([lateMorning, marketEve], 9);
  assert.equal(marketHeld.stops[1].meal, undefined);
  assert.deepEqual(marketHeld.meals.map((m) => `${m.meal} ${m.start}-${m.end}`), ['dinner 17:00-18:00']);
  // A non-food evening stop after noon keeps the planner's 1 h gap before it (12:30-13:30), which
  // is a real lunch-time gap and still shown, then dinner before the evening stop.
  const museumHeld = timeDayDetailed([lateMorning, museumEve], 9);
  assert.deepEqual(museumHeld.stops.map((s) => `${s.arrive}-${s.depart}`), ['09:00-12:30', '18:00-20:00']);
  assert.deepEqual(museumHeld.meals.map((m) => `${m.meal} ${m.kind} ${m.start}-${m.end}`), ['lunch break 12:30-13:30', 'dinner break 17:00-18:00']);
  assert.deepEqual(museumHeld.dropped, []);
  // And the clock still agrees with the planner's timeDay on all three.
  for (const [detail, order] of [[foodHeld, [lateMorning, foodEve]], [marketHeld, [lateMorning, marketEve]], [museumHeld, [lateMorning, museumEve]]] as const) {
    const plain = timeDay([...order], 9);
    assert.deepEqual(detail.stops.map((s) => `${s.poiId}@${s.arrive}-${s.depart}`), plain.stops.map((s) => `${s.poiId}@${s.start}-${s.end}`));
  }
  // A control: a food stop that really is at noon is still lunch (Athens packed, Monastiraki Flea Market).
  const athens = dayPlan({ city: 'Athens', pace: 'packed' });
  const lunch = athens.meals.find((m) => m.meal === 'lunch')!;
  assert.equal(lunch.kind, 'stop');
  assert.ok(hoursOf(lunch.start) < DAY_EVENING_FROM, 'a real lunch is before 18:00');

  // Every city, Monday, three paces: no lunch starts at or after 18:00, none is an evening stop,
  // and no lunch follows dinner.
  let lunches = 0;
  for (const d of dests) {
    for (const pace of ['relaxed', 'balanced', 'packed'] as Pace[]) {
      const r = dayPlan({ city: d.id, date: '2027-05-03', pace });
      for (const s of r.stops) {
        if (s.meal === 'lunch') {
          assert.ok(hoursOf(s.arrive) < DAY_EVENING_FROM, `${d.id} ${pace}: lunch stop ${s.name} at ${s.arrive}`);
        }
      }
      const lunchMeal = r.meals.find((m) => m.meal === 'lunch');
      const dinner = r.meals.find((m) => m.meal === 'dinner');
      if (lunchMeal) {
        lunches++;
        assert.ok(hoursOf(lunchMeal.start) < DAY_EVENING_FROM, `${d.id} ${pace}: lunch at ${lunchMeal.start}`);
        assert.ok(hoursOf(lunchMeal.end) <= DAY_EVENING_FROM + 1e-9 || lunchMeal.kind === 'stop', `${d.id} ${pace}: lunch break ends at ${lunchMeal.end}`);
        if (dinner) assert.ok(hoursOf(lunchMeal.start) < hoursOf(dinner.start), `${d.id} ${pace}: lunch ${lunchMeal.start} after dinner ${dinner.start}`);
      }
    }
  }
  assert.ok(lunches > 400, `${lunches} lunches across the sweep`);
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

test('meal slots sit on the clock: 5-minute marks, minutes match the times, and no break starts before you arrive', () => {
  // Round 41 QA: the lunch gap and the dinner hour before an evening stop used the raw planner
  // hour, so the displayed time (rounded to the nearest 5 minutes) could start before the traveller
  // got there and disagree with `minutes` (Amsterdam dinner 17:20-18:00, minutes 38; Addis Ababa
  // lunch 12:15-13:15 while the 17-minute transit from Merkato only arrives at 12:17).
  const dates = ['2027-05-02', '2027-05-03', '2027-05-04', '2027-05-05', '2027-05-06', '2027-05-07', '2027-05-08'];
  let checked = 0;
  for (const d of dests) {
    for (const pace of ['relaxed', 'balanced', 'packed'] as Pace[]) {
      for (const date of dates) {
        const r = dayPlan({ city: d.id, date, pace });
        for (const m of r.meals) {
          assert.equal(Math.round(mins(m.start)) % 5, 0, `${d.id} ${pace} ${date} ${m.meal} starts on a 5-minute mark (${m.start})`);
          assert.equal(Math.round(mins(m.end)) % 5, 0, `${d.id} ${pace} ${date} ${m.meal} ends on a 5-minute mark (${m.end})`);
          assert.equal(Math.round(mins(m.end) - mins(m.start)), m.minutes, `${d.id} ${pace} ${date} ${m.meal} ${m.start}-${m.end} lasts the minutes it says (${m.minutes})`);
          if (m.kind !== 'break') continue;
          // A break never overlaps a sight.
          for (const s of r.stops) {
            assert.ok(mins(m.start) >= mins(s.depart) || mins(m.end) <= mins(s.arrive), `${d.id} ${pace} ${date} ${m.meal} ${m.start}-${m.end} overlaps ${s.poiId} ${s.arrive}-${s.depart}`);
          }
          // The break starts no earlier than the leg from the stop before it arrives.
          const prev = r.stops.filter((s) => mins(s.depart) <= mins(m.start)).at(-1);
          const next = r.stops.find((s) => mins(s.arrive) >= mins(m.end));
          if (prev) {
            assert.ok(mins(m.start) >= mins(prev.depart) + (next?.leg?.minutes ?? 0) - 1e-6, `${d.id} ${pace} ${date} ${m.meal} starts at ${m.start}, before the leg from ${prev.poiId} (departs ${prev.depart}, ${next?.leg?.minutes ?? 0} min) arrives`);
          }
          if (m.meal === 'lunch' && m.note === LUNCH_BREAK_NOTE) assert.ok(next, `${d.id} ${pace} ${date}: the lunch gap is followed by a sight`);
        }
        checked++;
      }
    }
  }
  assert.ok(checked > 4000, `checked ${checked}`);

  // The exact cases the sweep found.
  const amsterdam = dayPlan({ city: 'Amsterdam', date: '2027-05-03' });
  const amsDinner = amsterdam.meals.find((m) => m.meal === 'dinner')!;
  assert.deepEqual([amsDinner.start, amsDinner.end, amsDinner.minutes], ['17:25', '18:00', 35]);
  const miami = dayPlan({ city: 'Miami', date: '2027-05-03' }).meals.find((m) => m.meal === 'dinner')!;
  assert.deepEqual([miami.start, miami.end, miami.minutes], ['17:05', '18:00', 55]);
  const riyadh = dayPlan({ city: 'Riyadh', date: '2027-05-03' }).meals.find((m) => m.meal === 'dinner')!;
  assert.deepEqual([riyadh.start, riyadh.end, riyadh.minutes], ['17:20', '18:00', 40]);
  const dc = dayPlan({ city: 'Washington, D.C.', date: '2027-05-03' }).meals.find((m) => m.meal === 'dinner')!;
  assert.deepEqual([dc.start, dc.end, dc.minutes], ['17:30', '18:00', 30]);
  // The dinner starts no earlier than the transit from the previous sight arrives.
  const amsEve = amsterdam.stops.find((s) => s.arrive === amsDinner.end)!;
  const amsPrev = amsterdam.stops[amsterdam.stops.indexOf(amsEve) - 1];
  assert.ok(mins(amsDinner.start) >= mins(amsPrev.depart) + amsEve.leg!.minutes - 1e-6);

  // Addis Ababa relaxed: Merkato ends 12:00, the 17-minute transit ends at 12:17, so the lunch hour
  // is 12:20-13:20 and the museum still starts at 13:20 (the planner's own stop time).
  const addis = dayPlan({ city: 'Addis Ababa', date: '2027-05-03', pace: 'relaxed' });
  const addisLunch = addis.meals.find((m) => m.meal === 'lunch')!;
  assert.deepEqual([addisLunch.start, addisLunch.end, addisLunch.minutes], ['12:20', '13:20', 60]);
  assert.deepEqual(addis.stops.map((s) => `${s.poiId} ${s.arrive}-${s.depart}`), ['addis-ababa-merkato 09:00-12:00', 'addis-ababa-national-museum 13:20-15:20']);
  assert.match(dayPlanSummary(addis), /^   Lunch 12:20-13:20: /m);

  // A dinner hour that would be shorter than the 30-minute minimum after snapping is not shown as
  // a dinner before the evening stop; the evening's dinner comes after the day's sights instead.
  const base = { lat: 0, lon: 0, category: 'viewpoint', costUSD: 0, tags: [], blurb: '' };
  const evening: Poi = { ...base, id: 'eve', name: 'Eve', durationHours: 1, bestTime: 'evening' };
  // A fixed 17:00 stop ends at 17:30: the dinner hour before Eve is 17:30-18:00, exactly the
  // 30-minute minimum and on the 5-minute clock.
  const late: Poi = { ...base, id: 'late', name: 'Late', durationHours: 0.5, bestTime: 'any', startTime: '17:00' };
  const timed = timeDayDetailed([late, evening], 13.5);
  assert.deepEqual(timed.stops.map((s) => `${s.poiId} ${s.arrive}-${s.depart}`), ['late 17:00-17:30', 'eve 18:00-19:00']);
  assert.deepEqual(timed.meals.map((m) => `${m.meal} ${m.start}-${m.end} ${m.minutes}`), ['dinner 17:30-18:00 30']);
  // A fixed 17:10 stop ends at 17:40: only 20 minutes before Eve, under the minimum, so dinner is
  // after the evening sight instead.
  const later: Poi = { ...base, id: 'later', name: 'Later', durationHours: 0.5, bestTime: 'any', startTime: '17:10' };
  const timed2 = timeDayDetailed([later, evening], 13.5);
  assert.deepEqual(timed2.stops.map((s) => `${s.poiId} ${s.arrive}-${s.depart}`), ['later 17:10-17:40', 'eve 18:00-19:00']);
  assert.deepEqual(timed2.meals.map((m) => `${m.meal} ${m.start}-${m.end} ${m.minutes} ${m.note === DINNER_AFTER_NOTE ? 'after' : 'before'}`), ['dinner 19:00-20:00 60 after']);
});

test('a sight the planner drops past midnight is reported, not silently left out of the day', async () => {
  // Round 41 QA: planTrip's own timeDay drops sights past midnight and says so in its warnings, but
  // the day it returns only holds the stops that fit, so day_plan showed nothing under `dropped`.
  // Cusco, one packed day: the planner leaves out Plaza de Armas and Cusco Cathedral.
  const cusco = dayPlan({ city: 'Cusco', pace: 'packed' });
  assert.deepEqual(cusco.stops.map((s) => s.poiId), ['cusco-machu-picchu']);
  assert.deepEqual(cusco.dropped.map((d) => [d.poiId, d.name, d.reason, d.mustSee]), [['cusco-plaza-de-armas', 'Plaza de Armas and Cusco Cathedral', 'time', undefined]]);
  assert.equal(
    cusco.dropped[0].message,
    "Plaza de Armas and Cusco Cathedral did not fit on this day: it would run past midnight after the day's other stops, so it was left out. A slower pace or an extra day makes room.",
  );
  assert.match(dayPlanSummary(cusco), /^Dropped \(would run past midnight\): Plaza de Armas and Cusco Cathedral\.$/m);

  // A trip day with a must-see in the same city: Abidjan for 2 days with Assinie as the must-see,
  // day 1 leaves out La Pyramide and the Henri Konan Bédié Bridge.
  const abidjan = dayPlan({ destinations: ['Abidjan'], days: 2, pace: 'balanced', mustSee: ['Assinie'], day: 1 });
  assert.deepEqual(abidjan.dropped.map((d) => [d.poiId, d.reason, d.mustSee]), [
    ['abidjan-la-pyramide', 'time', undefined],
    ['abidjan-hkb-bridge', 'time', undefined],
  ]);
  assert.ok(abidjan.dropped.every((d) => !abidjan.stops.some((s) => s.poiId === d.poiId)), 'nothing reported as dropped is planned');
  assert.match(dayPlanSummary(abidjan), /^Dropped \(would run past midnight\): La Pyramide, Henri Konan Bédié Bridge\.$/m);

  // A must-see left off past midnight keeps its must-see flag in structuredContent and in the text.
  // Abidjan with days: 1 and two must-sees gets days added; day 3 cannot fit Assinie.
  const mustDrop = dayPlan({ destinations: ['Abidjan'], days: 1, pace: 'balanced', mustSee: ['Assinie', 'Grand-Bassam'], day: 3 });
  assert.equal(mustDrop.totalDays, 3);
  assert.deepEqual(mustDrop.dropped.map((d) => [d.poiId, d.reason, d.mustSee]), [['abidjan-assinie', 'time', true]]);
  assert.match(mustDrop.dropped[0].message, /^Assinie \(must-see\) did not fit on this day: /);
  assert.match(dayPlanSummary(mustDrop), /^Dropped \(would run past midnight\): Assinie \(must-see\)\.$/m);

  // The same on the tool, with text and structuredContent agreeing.
  const { client, close } = await connect();
  try {
    const res = (await client.callTool({ name: 'day_plan', arguments: { city: 'Cusco', pace: 'packed' } })) as ToolResult;
    assert.ok(!res.isError, res.content[0].text);
    assert.deepEqual(res.structuredContent!.dropped.map((d) => d.poiId), ['cusco-plaza-de-armas']);
    assert.match(res.content[0].text!, /^Dropped \(would run past midnight\): Plaza de Armas and Cusco Cathedral\.$/m);
  } finally {
    await close();
  }
});

test('a city that names more than one place is a clear error, not a silent pick; one city with a region or country still works', async () => {
  const multi: Array<[string, string[]]> = [
    ['Rome, Florence', ['Rome', 'Florence']],
    ['Rome and Florence', ['Rome', 'Florence']],
    ['Rome; Florence', ['Rome', 'Florence']],
    ['Rome/Florence', ['Florence', 'Rome']],
    ['Rome-Florence', ['Florence', 'Rome']],
    ['Rome Italy Florence', ['Florence', 'Rome']],
    ['Rome, Florence, Venice', ['Rome', 'Florence', 'Venice']],
    ['Italy and Spain', ['Rome', 'Barcelona']],
    ['Tokyo, Japan and Osaka, Japan', ['Tokyo', 'Osaka']],
    ['a week in tokyo and kyoto', ['Tokyo', 'Kyoto']],
  ];
  for (const [text, names] of multi) {
    const re = new RegExp(`^city plans one city, but that names ${names.length}: ${names.join(', ')}\\. Give one city, or use destinations with days and day for a day of a planned trip\\.$`);
    assert.throws(() => dayPlan({ city: text }), (e: unknown) => e instanceof Error && re.test(e.message), JSON.stringify(text));
  }
  // Single cities still resolve, with their country, region, state or filler around the name.
  const singles: Array<[string, string]> = [
    ['Rome, Italy', 'rome'],
    ['Rome Italy', 'rome'],
    ['New York, NY', 'new-york'],
    ['Washington, D.C.', 'washington-dc'],
    ['Port of Spain, Trinidad and Tobago', 'port-of-spain'],
    ['Saint Vincent and the Grenadines', 'kingstown'],
    ['Florence, Tuscany', 'florence'],
    ['A week in Rome', 'rome'],
    ['Kyoto, Japan', 'kyoto'],
    ['Italy', 'rome'],
  ];
  for (const [text, id] of singles) {
    assert.equal(dayPlan({ city: text }).city.id, id, JSON.stringify(text));
  }
  // Unknown text still gets plan_trip's error with close matches.
  assert.throws(() => dayPlan({ city: 'Atlantis' }), (e: unknown) => e instanceof Error && /^Not in the TripCanvas dataset yet: Atlantis\. Did you mean: /.test(e.message));

  const { client, close } = await connect();
  try {
    const res = (await client.callTool({ name: 'day_plan', arguments: { city: 'Rome, Florence' } })) as ToolResult;
    assert.equal(res.isError, true);
    assert.match(res.content[0].text!, /^city plans one city, but that names 2: Rome, Florence\./);
    const ok = (await client.callTool({ name: 'day_plan', arguments: { city: 'Washington, D.C.', date: '2027-05-03' } })) as ToolResult;
    assert.ok(!ok.isError, ok.content[0].text);
    assert.equal(ok.structuredContent!.city.id, 'washington-dc');
  } finally {
    await close();
  }
});

test('a day trip\'s leave-by note is printed once in the text, though notes still carries it', () => {
  // Round 41 QA: the note was pushed before the timeline and again with the notes at the end.
  const sintra = dayPlan({ destinations: ['Lisbon'], days: 4, startDate: '2027-05-10', day: 3 });
  assert.ok(sintra.dayTrip);
  assert.equal(sintra.notes[0], sintra.dayTrip!.note);
  const text = dayPlanSummary(sintra);
  assert.equal(text.split(sintra.dayTrip!.note).length - 1, 1, 'the day-trip note is printed once');
  assert.match(text, /^Day trip: leave Lisbon by about 08:45 \(about 0\.5 h each way\)\.$/m);
  for (const city of ['Beijing', 'Belize City', 'Cairns', 'Koror', 'Mumbai', 'Naples', 'San Salvador', 'Yogyakarta']) {
    const r = dayPlan({ city });
    assert.ok(r.dayTrip, `${city} has a day trip`);
    assert.equal(dayPlanSummary(r).split(r.dayTrip!.note).length - 1, 1, `${city}: the day-trip note is printed once`);
  }
  // A note that is not a day-trip note (here, an undated day) is still printed once, from notes.
  const undated = dayPlan({ destinations: ['Rome'], days: 1, day: 1 });
  assert.equal(undated.notes.at(-1), 'No date given, so closing days were not checked; add startDate (or date with city) to check them.');
  for (const n of undated.notes) assert.equal(dayPlanSummary(undated).split(n).length - 1, 1, `note printed once: ${n}`);
  // A travel day (arrival, no stops) keeps its planner note once, with no day trip.
  const travel = dayPlan({ destinations: ['Rome', 'Venice'], days: 8, startDate: '2027-05-10', day: 5 });
  if (travel.notes.length && !travel.dayTrip) for (const n of travel.notes) assert.equal(dayPlanSummary(travel).split(n).length - 1, 1, `note printed once: ${n}`);
});

test('a closed day-trip sight replaced by a sight in town does not keep the planner\'s leave-by note', async () => {
  // Paris, Monday 2027-05-03, relaxed, with the Palace of Versailles (closed Mondays) as a must-see:
  // the planner keeps it on day 1 as a day trip ("leave Paris by about 08:50"). day_plan drops it
  // and fills the day with a sight in town (the Eiffel Tower on a one-day trip, the Louvre on a
  // two-day trip), so the day it lays out is no longer a day trip: no dayTrip and no leave-by note.
  const paris = byId.get('paris')!;
  for (const days of [1, 2]) {
    const r = dayPlan({ destinations: ['Paris'], days, startDate: '2027-05-03', pace: 'relaxed', mustSee: ['paris-versailles'], day: 1 });
    assert.equal(r.dayTrip, undefined, `days ${days}: the replaced day is in town, not a day trip`);
    assert.deepEqual(r.dropped.map((d) => [d.poiId, d.reason]), [['paris-versailles', 'closed']]);
    assert.ok(r.stops.length >= 1 && r.stops.every((s) => haversineKm(paris, paris.pois.find((p) => p.id === s.poiId)!) <= 15), `days ${days}: every stop is in town`);
    assert.equal(r.startsAt, '09:00', `days ${days}: an in-town day starts at 09:00`);
    assert.ok(!r.notes.some((n) => n.startsWith('Day trip:')), `days ${days}: no stale leave-by note`);
    assert.ok(r.notes.some((n) => /^Replaced Palace of Versailles \(closed on Mondays\) with /.test(n)), `days ${days}: the replacement is noted`);
    const text = dayPlanSummary(r);
    assert.doesNotMatch(text, /Day trip: leave Paris/, `days ${days}: the text has no leave-by line`);
    assert.match(text, /^Dropped because closed: Palace of Versailles \(must-see\), usually closed on Mondays\.$/m);
  }
  // Over MCP too: structuredContent carries no dayTrip and the text has no leave-by line.
  const { client, close } = await connect();
  try {
    const res = (await client.callTool({
      name: 'day_plan',
      arguments: { destinations: ['Paris'], days: 1, startDate: '2027-05-03', pace: 'relaxed', mustSee: ['paris-versailles'], day: 1 },
    })) as ToolResult;
    assert.ok(!res.isError, res.content[0].text);
    assert.equal(res.structuredContent!.dayTrip, undefined);
    assert.ok(!res.structuredContent!.notes.some((n) => n.startsWith('Day trip:')));
    assert.doesNotMatch(res.content[0].text!, /Day trip:/);
  } finally {
    await close();
  }
  // Control: the same day with Versailles open (Tuesday) is still a day trip with its leave-by note.
  const open = dayPlan({ destinations: ['Paris'], days: 1, startDate: '2027-05-04', pace: 'relaxed', mustSee: ['paris-versailles'], day: 1 });
  assert.equal(open.dropped.length, 0);
  assert.equal(open.dayTrip?.note, 'Day trip: leave Paris by about 08:50 (about 0.4 h each way).');
  assert.equal(open.notes[0], open.dayTrip!.note);
  assert.equal(open.stops[0].arrive, '09:25');
  // Control: the planner's own non-day-trip notes (open day, arrival travel day) are still carried.
  const openDay = dayPlan({ destinations: ['Lima'], days: 6, day: 6 });
  assert.equal(openDay.dayTrip, undefined);
  assert.equal(openDay.notes[0], 'Nothing booked: wander, rest, or take a day trip.');
  const travel = dayPlan({ destinations: ['Paris', 'Rome'], days: 2, startDate: '2027-05-03', travelMode: 'train', day: 2 });
  assert.equal(travel.dayTrip, undefined);
  assert.equal(travel.stops.length, 0);
  assert.equal(travel.notes[0], 'Travel day: arrive from Paris and settle in.');
});

test('dates at month and year edges, leap day and DST days use UTC weekdays; a trip past year 9999 says why it is undated', () => {
  const weekday = (date: string): string => ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][new Date(`${date}T00:00:00Z`).getUTCDay()];
  const cases: Array<[string[], number, string, number, string]> = [
    // [destinations, days, startDate, day, expected date]
    [['Rome', 'Florence'], 5, '2027-12-29', 4, '2028-01-01'], // year edge
    [['Rome', 'Florence'], 5, '2028-02-27', 3, '2028-02-29'], // leap day
    [['New York', 'Boston'], 4, '2027-03-12', 3, '2027-03-14'], // US DST starts 02:00 (Sunday)
    [['Paris', 'Amsterdam'], 5, '2027-03-25', 4, '2027-03-28'], // EU DST starts 01:00 (Sunday)
    [['London', 'Paris'], 9, '2027-10-29', 6, '2027-11-03'], // EU DST ends on 2027-10-31 (Sunday)
    [['Rome'], 3, '2027-01-31', 2, '2027-02-01'], // month edge
  ];
  for (const [destinations, days, startDate, day, expected] of cases) {
    const r = dayPlan({ destinations, days, startDate, day });
    assert.equal(r.date, expected, `${startDate} + day ${day}`);
    assert.equal(r.weekday, weekday(expected), `${expected} weekday`);
    assert.match(dayPlanSummary(r).split('\n')[0], new RegExp(`, ${r.weekday!.slice(0, 3)} ${expected}: `));
  }
  // A date in the past is a normal dated day (deterministic: no clock is read).
  const past = dayPlan({ city: 'Florence', date: '1999-05-03' });
  assert.equal(past.date, '1999-05-03');
  assert.equal(past.weekday, 'Monday');
  assert.deepEqual(past.dropped.map((d) => d.name), ['Uffizi Gallery', "Galleria dell'Accademia"]);
  assert.match(dayPlanSummary(past).split('\n')[0], /^Day plan for Florence, Italy, Mon 1999-05-03: /);
  // Extreme but real years still read in UTC.
  for (const [date, wd] of [['0999-05-03', 'Friday'], ['9999-12-31', 'Friday']] as const) {
    const r = dayPlan({ city: 'Florence', date });
    assert.equal(r.date, date);
    assert.equal(r.weekday, wd);
    assert.match(dayPlanSummary(r).split('\n')[0], new RegExp(`^Day plan for Florence, Italy, ${wd.slice(0, 3)} ${date}: `));
  }

  // A real startDate whose trip would run past 9999-12-31 is not applied; the note says so instead
  // of claiming the date was not a real date.
  const over = dayPlan({ destinations: ['Rome'], days: 4, startDate: '9999-12-30', day: 2 });
  assert.equal(over.date, undefined);
  assert.equal(over.weekday, undefined);
  assert.deepEqual(over.dropped, []);
  assert.equal(over.notes.at(-1), 'No date could be applied: a 4-day trip from 9999-12-30 would run past 31 December 9999, so closing days were not checked.');
  // The last day that still fits is dated.
  const fits = dayPlan({ destinations: ['Rome'], days: 4, startDate: '9999-12-28', day: 2 });
  assert.equal(fits.date, '9999-12-29');
  // A startDate that is not a real date keeps the old note.
  const bad = dayPlan({ destinations: ['Rome'], days: 4, startDate: '9999-12-32', day: 2 });
  assert.equal(bad.notes.at(-1), 'No date could be applied (startDate must be a real date as YYYY-MM-DD), so closing days were not checked.');
  // A city with a date that cannot be applied (must-see elsewhere extends the trip past 9999): same reason.
  const cityOver = dayPlan({ city: 'Rome', startDate: '9999-12-31', mustSee: ['Eiffel Tower'] });
  assert.equal(cityOver.date, undefined);
  assert.match(cityOver.notes.at(-1)!, /^No date could be applied: a 2-day trip from 9999-12-31 would run past 31 December 9999/);
});

test('hostile sizes: the longest trip and the longest day plan still answer quickly and cleanly', () => {
  const cities = ['Rome', 'Paris', 'London', 'Lisbon', 'Madrid', 'Tokyo', 'Kyoto', 'Bangkok', 'Berlin', 'Prague', 'Vienna', 'Athens'];
  const t0 = Date.now();
  const last = dayPlan({ destinations: cities, days: 60, startDate: '2027-05-01', day: 60, travelMode: 'train' });
  const elapsed = Date.now() - t0;
  assert.equal(last.day, 60);
  assert.equal(last.totalDays, 60);
  assert.equal(last.date, '2027-06-29');
  assert.ok(elapsed < 5000, `day 60 of a 12-city 60-day trip took ${elapsed} ms`);
  assert.ok(!/undefined|NaN|Infinity/.test(dayPlanSummary(last)));
  // The first day is day 1 and the day after the last is the same clear error.
  assert.throws(() => dayPlan({ destinations: cities, days: 60, startDate: '2027-05-01', day: 61 }), (e: unknown) => e instanceof Error && /^day 61 is not in this trip: it has 60 days \(day must be 1 to 60\)\.$/.test(e.message));
  assert.throws(() => dayPlan({ destinations: cities, days: 60, startDate: '2027-05-01', day: 0 }), (e: unknown) => e instanceof Error && /day must be a whole number/.test(e.message));
  assert.throws(() => dayPlan({ destinations: [...cities, 'Dublin'], days: 60, day: 1 }), (e: unknown) => e instanceof Error && /^Too many stops: the limit is 12 per trip\.$/.test(e.message));
});

test('options from plan_trip passed together with day or city agree with the trip plan_trip builds', () => {
  const optionTrips: PlanInput[] = [
    { destinations: ['Rome'], days: 3, avoid: ['Colosseum'] },
    { destinations: ['Rome'], days: 3, excludePois: ['rome-vatican-museums'] },
    { destinations: ['Rome'], days: 3, mustSee: ['Ostia Antica', 'Vatican Museums'] },
    { destinations: ['Rome'], days: 3, order: [{ city: 'rome', days: [['rome-colosseum'], ['rome-trevi-fountain'], ['rome-pantheon']] }] },
    { destinations: ['Rome', 'Florence'], days: 5, optimizeRoute: false },
    { destinations: ['Lisbon', 'Porto'], days: 6, returnToStart: true },
    { destinations: ['Tokyo', 'Kyoto'], days: 5, travelMode: 'train', startDate: '2027-04-12', pace: 'packed' },
    { destinations: ['Rome', 'Naples'], days: 6, month: 5, interests: 'food, history', travellers: 3, style: 'luxury', budgetUSD: 1500, travelers: 4, returnToStart: true },
    // A country alone becomes a tour when there are days for it; the day plan reads the same trip.
    { destinations: 'Italy', days: 10, optimizeRoute: false },
    { destinations: [{ query: 'Rome', days: 2 }, { query: 'Florence', days: 2 }] },
  ];
  for (const opts of optionTrips) {
    const trip = planTrip(opts);
    for (const dayNo of [1, Math.ceil(trip.days.length / 2), trip.days.length]) {
      const planned = trip.days[dayNo - 1];
      const r = dayPlan({ ...opts, day: dayNo });
      assert.equal(r.mode, 'trip-day', JSON.stringify(opts).slice(0, 80));
      assert.equal(r.day, dayNo);
      assert.equal(r.totalDays, trip.days.length);
      assert.equal(r.city.id, planned.destinationId);
      assert.equal(r.date, planned.date);
      if (!r.dropped.length) {
        // Undropped: the day's stops and times are the planner's own.
        assert.deepEqual(r.stops.map((s) => `${s.poiId} ${s.arrive}-${s.depart}`), planned.stops.map((s) => `${s.poiId} ${s.start}-${s.end}`), `${JSON.stringify(opts).slice(0, 70)} day ${dayNo}`);
        assert.equal(r.costUSD, planned.costUSD);
        assert.equal(r.title, planned.title);
        assert.equal(r.walkKm, planned.walkKm);
      }
      if (planned.travel) assert.deepEqual(r.travel, planned.travel);
      if (planned.returnTravel) assert.deepEqual(r.returnTravel, planned.returnTravel);
    }
  }
  // The same options on a city day: avoid and excludePois keep sights out, interests narrow the day,
  // pace adds stops, and an order is kept (with the planner's own trimming).
  const avoided = dayPlan({ city: 'Rome', avoid: ['Colosseum'] });
  assert.ok(!avoided.stops.some((s) => s.poiId === 'rome-colosseum'));
  const excluded = dayPlan({ city: 'Rome', excludePois: ['rome-colosseum'] });
  assert.ok(!excluded.stops.some((s) => s.poiId === 'rome-colosseum'));
  const foodie = dayPlan({ city: 'Rome', interests: 'food' });
  assert.ok(foodie.stops.some((s) => s.category === 'food' || s.category === 'market'));
  const packed = dayPlan({ city: 'Rome', pace: 'packed' });
  const relaxed = dayPlan({ city: 'Rome', pace: 'relaxed' });
  assert.ok(packed.stops.length >= relaxed.stops.length);
  // A custom order (the view's reorder, as plan_trip takes it) is kept on the city day.
  const cityTrip = planTrip({ destinations: [{ query: 'Rome', days: 1 }], days: 1 });
  const natural = cityTrip.days[0].stops.map((s) => s.poiId);
  const reversed = [...natural].reverse();
  const ordered = dayPlan({ city: 'Rome', order: [{ city: 'rome', days: [reversed] }] });
  assert.deepEqual(ordered.stops.map((s) => s.poiId), reversed);
  // A city day ignores budget tier, party size and month (they do not change the day, and do not crash).
  const plain = dayPlan({ city: 'Rome' });
  for (const extra of [{ budgetUSD: 500 }, { style: 'luxury' as const }, { travellers: 4 }, { travelers: 4 }, { month: 1 }, { returnToStart: true }, { travelMode: 'train' as const }]) {
    assert.deepEqual(dayPlan({ city: 'Rome', ...extra }), plain, JSON.stringify(extra));
  }
  // Disagreeing plan options still fail clearly through day_plan.
  assert.throws(() => dayPlan({ destinations: ['Rome'], days: 2, mustSee: ['Colosseum'], avoid: ['Colosseum'], day: 1 }), (e: unknown) => e instanceof Error && /^Both must-see and avoided: /.test(e.message));
  assert.throws(() => dayPlan({ destinations: ['Rome'], days: 2, mustSee: ['Moon Base'], day: 1 }), (e: unknown) => e instanceof Error && /^Must-see not in the TripCanvas dataset: Moon Base/.test(e.message));
  assert.throws(() => dayPlan({ destinations: ['Rome'], days: 2, avoid: ['Nowhereville'], day: 1 }), (e: unknown) => e instanceof Error && /^Avoid not in the TripCanvas dataset: Nowhereville/.test(e.message));
});
