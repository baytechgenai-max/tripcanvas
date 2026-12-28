// Plan gaps (round 47): `plan_gaps` plans a trip with the same engine plan_trip uses and lays each
// day out with day_plan's clock, then reports the holes a traveller would notice without adding
// any estimate of its own: unplanned stretches of 30 minutes or more in a day, days with no
// sights or no meal slots, the meal gap (no lunch or no dinner slot), days that end before the
// 18:00 evening hold, sights the planner could not place and sights closed on a dated weekday.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { allDestinations } from '../src/data.js';
import { dayPlan, DAY_EVENING_FROM, DAY_LUNCH_FROM } from '../src/engine/dayplan.js';
import {
  EARLY_END_MARGIN_MINUTES,
  GAP_CODES,
  GAP_MIN_MINUTES,
  durationText,
  planGaps,
  planGapsForTrip,
  planGapsSummary,
  planGapsSummaryLine,
} from '../src/engine/gaps.js';
import { PlanError, planTrip, type PlanInput } from '../src/engine/planner.js';
import { DISCLAIMER } from '../src/engine/provenance.js';
import { createServer } from '../src/server.js';
import type { Destination, GapCode, PlanGap, PlanGapsResult, Poi, Trip } from '../src/types.js';

async function connect() {
  const server = createServer();
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'plan-gaps-test', version: '0' });
  await Promise.all([server.connect(a), client.connect(b)]);
  return { client, close: () => client.close() };
}

type ToolResult = {
  isError?: boolean;
  content: Array<{ type: string; text?: string }>;
  structuredContent?: PlanGapsResult & { dataQuality?: { estimates: boolean; totalSights: number } };
};

const ROME = { destinations: ['Rome'], days: 3, startDate: '2027-05-03' };
const TOKYO_MONDAY = { destinations: ['Tokyo'], days: 3, startDate: '2027-05-03' };
const codes = (r: PlanGapsResult): string[] => r.gaps.map((g) => g.code);
const forDay = (r: PlanGapsResult, day: number, code?: GapCode): PlanGap[] =>
  r.gaps.filter((g) => g.day === day && (code === undefined || g.code === code));
const toMin = (hhmm: string): number => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));

/** A one-city dataset for day shapes the real data does not have (same helper as schedule-edges). */
function town(id: string, pois: Array<Partial<Poi> & { id: string }>): Destination {
  return {
    id,
    name: id[0].toUpperCase() + id.slice(1),
    country: 'Testland',
    countryCode: 'TT',
    region: 'europe',
    lat: 0,
    lon: 0,
    timezone: 'Europe/Berlin',
    currency: 'EUR',
    languages: ['Testish'],
    tagline: 'A city that only exists in tests.',
    tags: ['culture'],
    bestMonths: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
    climate: { avgHighC: Array(12).fill(20), rainyDays: Array(12).fill(5) },
    dailyCostUSD: {
      budget: { stay: 40, food: 20, transport: 5, activities: 5 },
      mid: { stay: 100, food: 40, transport: 10, activities: 20 },
      luxury: { stay: 300, food: 100, transport: 30, activities: 50 },
    },
    minDays: 1,
    idealDays: 2,
    pois: pois.map((p, i) => ({
      name: p.id,
      lat: 0.001 * (i + 1),
      lon: 0,
      category: 'landmark',
      durationHours: 2,
      costUSD: 10,
      bestTime: 'any',
      tags: ['culture'],
      blurb: 'A test sight.',
      ...p,
    })) as Poi[],
    tips: ['Bring a notebook.'],
  };
}

test('plan_gaps is registered read-only, closed-world and text only, with the same arguments as plan_trip', async () => {
  const { client, close } = await connect();
  try {
    const tools = (await client.listTools()).tools;
    const gaps = tools.find((t) => t.name === 'plan_gaps');
    assert.ok(gaps, 'plan_gaps is registered');
    assert.equal(gaps.annotations?.readOnlyHint, true);
    assert.equal(gaps.annotations?.openWorldHint, false);
    assert.equal(gaps._meta?.ui, undefined, 'plan_gaps has no view');
    const plan = tools.find((t) => t.name === 'plan_trip');
    assert.ok(plan, 'plan_trip is registered');
    assert.deepEqual(
      Object.keys(gaps.inputSchema.properties as object).sort(),
      Object.keys(plan.inputSchema.properties as object).sort(),
      'plan_gaps takes the plan_trip arguments',
    );
    assert.deepEqual([...(gaps.inputSchema.required ?? [])].sort(), ['destinations']);
    const desc = gaps.description ?? '';
    for (const word of ['unplanned-time', 'no-sights', 'no-meals', 'no-lunch', 'no-dinner', 'ends-early', 'closed-sight', 'sight-unplaced', 'must-see-unplaced']) {
      assert.ok(desc.includes(word), `the description names ${word}`);
    }
    assert.match(desc, /at least 30 minutes/);
    assert.match(desc, /18:00 evening hold/);
    assert.match(desc, /no new estimates/);
  } finally {
    await close();
  }
});

test('a full plan with no holes reports zero gaps: Berlin at a packed pace, and Cairo for one day', () => {
  for (const [req, days] of [
    [{ destinations: ['Berlin'], days: 3, pace: 'packed', startDate: '2027-05-03' }, 3],
    [{ destinations: ['Cairo'], days: 1, startDate: '2027-05-03' }, 1],
  ] as Array<[PlanInput, number]>) {
    const r = planGaps(req);
    assert.equal(r.kind, 'plan-gaps');
    assert.equal(r.days, days);
    assert.equal(r.daysWithGaps, 0);
    assert.equal(r.unplannedMinutes, 0);
    assert.deepEqual(r.gaps, []);
    assert.deepEqual(r.counts, {
      total: 0,
      byCode: { 'no-sights': 0, 'no-meals': 0, 'no-lunch': 0, 'no-dinner': 0, 'closed-sight': 0, 'sight-unplaced': 0, 'unplanned-time': 0, 'ends-early': 0, 'must-see-unplaced': 0 },
    });
    assert.deepEqual([...GAP_CODES].sort(), Object.keys(r.counts.byCode).sort(), 'every gap code is counted');
    assert.equal(planGapsSummaryLine(r), `0 gaps in ${days} day${days === 1 ? '' : 's'} — the plan has no holes to fill.`);
    const text = planGapsSummary(r);
    assert.equal(text.split('\n')[0], planGapsSummaryLine(r));
    assert.match(text, /\nNo gaps found\.\n/);
    assert.ok(text.endsWith(DISCLAIMER));
  }
});

test('Rome in 3 days: one gap, the 3 h 25 m unplanned on day 3, read from the day plan\'s own times', () => {
  const r = planGaps(ROME);
  assert.equal(r.counts.total, 1);
  assert.equal(r.days, 3);
  assert.equal(r.daysWithGaps, 1);
  assert.equal(r.unplannedMinutes, 205);
  const g = r.gaps[0];
  assert.deepEqual(g, {
    code: 'unplanned-time',
    day: 3,
    start: '13:35',
    end: '17:00',
    minutes: 205,
    message: 'Day 3 in Rome has 3 h 25 m unplanned, 13:35–17:00 (after lunch, before dinner).',
  });
  // The boundaries are the day plan's own: lunch ends 13:35, dinner starts 17:00.
  const day3 = dayPlan({ ...ROME, day: 3 });
  assert.equal(day3.meals.find((m) => m.meal === 'lunch')!.end, g.start);
  assert.equal(day3.meals.find((m) => m.meal === 'dinner')!.start, g.end);
  assert.equal(planGapsSummaryLine(r), '1 gap in 3 days — 1 day with gaps: 1 unplanned-time (3 h 25 m).');
  const text = planGapsSummary(r);
  assert.match(text, /^1 gap in 3 days — 1 day with gaps: 1 unplanned-time \(3 h 25 m\)\.\n\nDay 3\n  unplanned-time: Day 3 in Rome has 3 h 25 m unplanned, 13:35–17:00 \(after lunch, before dinner\)\.\n\n/);
  assert.ok(text.endsWith(DISCLAIMER));
});

test('Tokyo dated Monday: a closed sight, the evening-hold gaps after each last sight, and a day that ends early', () => {
  const r = planGaps(TOKYO_MONDAY);
  assert.equal(r.counts.total, 5);
  assert.equal(r.daysWithGaps, 3);
  assert.equal(r.unplannedMinutes, 115 + 76 + 167);
  assert.deepEqual(r.gaps, [
    {
      code: 'closed-sight',
      day: 1,
      sight: 'Tokyo National Museum',
      message: 'Day 1 in Tokyo: Tokyo National Museum is usually closed on Mondays (Mon 2027-05-03).',
    },
    {
      code: 'unplanned-time',
      day: 1,
      start: '16:05',
      end: '18:00',
      minutes: 115,
      message: 'Day 1 in Tokyo has 1 h 55 m unplanned, 16:05–18:00 (after Tokyo National Museum, before dinner).',
    },
    {
      code: 'ends-early',
      day: 1,
      end: '16:05',
      minutes: 115,
      message: 'Day 1 in Tokyo: the last sight, Tokyo National Museum, ends at 16:05, 1 h 55 m before the 18:00 evening hold.',
    },
    {
      code: 'unplanned-time',
      day: 2,
      start: '15:44',
      end: '17:00',
      minutes: 76,
      message: 'Day 2 in Tokyo has 1 h 16 m unplanned, 15:44–17:00 (after Harajuku and Omotesando, before dinner).',
    },
    {
      code: 'unplanned-time',
      day: 3,
      start: '16:13',
      end: '19:00',
      minutes: 167,
      message: 'Day 3 in Tokyo has 2 h 47 m unplanned, 16:13–19:00 (after Yanaka Old Town and Yanaka Ginza, before dinner).',
    },
  ]);
  // Day 1: the last sight ends 16:05 and dinner is placed from 18:00 (the day ended earlier).
  // Day 2: the leg from Harajuku ends 15:44 and dinner is held to the hour before Shibuya Crossing 18:00.
  // Day 3: the leg from Yanaka ends 16:13 and dinner is held to the hour before nightlife at 20:00.
  // The clock is the plan's own (undated: day_plan drops a closed sight when dated and refills the day).
  assert.equal(planTrip(TOKYO_MONDAY).days[0].stops.at(-1)!.end, '16:05');
  const d1 = dayPlan({ destinations: ['Tokyo'], days: 3, day: 1 });
  const d2 = dayPlan({ destinations: ['Tokyo'], days: 3, day: 2 });
  const d3 = dayPlan({ destinations: ['Tokyo'], days: 3, day: 3 });
  assert.equal(d1.stops.at(-1)!.depart, '16:05');
  assert.equal(d1.meals.find((m) => m.meal === 'dinner')!.start, '18:00');
  assert.equal(toMin(d2.stops.at(-2)!.depart) + d2.stops.at(-1)!.leg!.minutes, toMin('15:44'));
  assert.equal(d2.meals.find((m) => m.meal === 'dinner')!.start, '17:00');
  assert.equal(toMin(d3.stops.at(-2)!.depart) + d3.stops.at(-1)!.leg!.minutes, toMin('16:13'));
  assert.equal(d3.meals.find((m) => m.meal === 'dinner')!.start, '19:00');

  // No date: closing days are not checked, so no closed-sight gap; Tuesday the museum is moved off Monday.
  const undated = planGaps({ destinations: ['Tokyo'], days: 3 });
  const tuesday = planGaps({ destinations: ['Tokyo'], days: 3, startDate: '2027-05-04' });
  assert.ok(!codes(undated).includes('closed-sight'));
  assert.ok(!codes(tuesday).includes('closed-sight'));
  assert.equal(undated.counts.total, 4);
  assert.deepEqual(tuesday.gaps, undated.gaps, 'Tuesday and undated leave the museum open: same gaps');

  const text = planGapsSummary(r);
  assert.equal(text.split('\n')[0], '5 gaps in 3 days — 3 days with gaps: 1 closed-sight, 3 unplanned-time (5 h 58 m), 1 ends-early.');
  assert.match(text, /^Day 1\n  closed-sight: .*\n  unplanned-time: .*\n  ends-early: .*$/m);
  assert.ok(text.endsWith(DISCLAIMER));
});

test('the planner\'s lunch gap and dinner hour are planned time; a fixed 11:00 start leaves the morning unplanned', () => {
  // Munich day 1: Marienplatz has a fixed 11:00 start, Viktualienmarkt is a market stop at noon
  // (lunch, not a gap) and Frauenkirche ends 13:45 before the dinner hour at 18:00.
  const r = planGaps({ destinations: ['Munich'], days: 3, startDate: '2027-05-03' });
  const m = planTrip({ destinations: ['Munich'], days: 3, startDate: '2027-05-03' }).days[0];
  assert.equal(m.stops[0].start, '11:00');
  assert.match(m.stops[0].name, /Marienplatz/);
  assert.equal(m.stops[1].start, '12:05', 'the market stop at noon is the lunch slot');
  const day1 = forDay(r, 1);
  assert.deepEqual(day1.map((g) => g.code), ['unplanned-time', 'unplanned-time', 'ends-early'], 'the noon market counts as lunch: no no-lunch gap');
  assert.deepEqual(day1[0], {
    code: 'unplanned-time',
    day: 1,
    start: '09:00',
    end: '11:00',
    minutes: 120,
    message: `Day 1 in Munich has 2 h unplanned, 09:00–11:00 (before ${m.stops[0].name}).`,
  });
  assert.deepEqual(day1[1], {
    code: 'unplanned-time',
    day: 1,
    start: '13:45',
    end: '18:00',
    minutes: 255,
    message: `Day 1 in Munich has 4 h 15 m unplanned, 13:45–18:00 (after ${m.stops.at(-1)!.name}, before dinner).`,
  });
  assert.equal(day1[2].minutes, 255);
  // The lunch break the planner leaves (Rome day 1, 12:45–13:45) is planned time, not a gap.
  const rome = planGaps(ROME);
  assert.deepEqual(forDay(rome, 1), []);
  assert.ok(forDay(rome, 1, 'unplanned-time').length === 0, 'the lunch hour is not reported as unplanned');
  assert.equal(dayPlan({ ...ROME, day: 1 }).meals.find((x) => x.meal === 'lunch')!.start, '12:45');
  assert.equal(DAY_LUNCH_FROM, 12.25);
});

test('the meal gap: a day that runs across lunchtime with no lunch slot, and a day too late for dinner', () => {
  // Cairo relaxed: day 1 has the market stop at noon held to 18:00 by the evening rule, so no
  // lunch is shown; day 2 is one morning museum, then nothing until dinner at 18:00.
  const cairo = planGaps({ destinations: ['Cairo'], days: 2, startDate: '2027-05-03', pace: 'relaxed' });
  assert.deepEqual(cairo.gaps.filter((g) => g.code === 'no-lunch'), [
    { code: 'no-lunch', day: 1, message: 'Day 1 in Cairo has no lunch slot: the sights run 09:00–20:00 with no lunch planned (the next meal is dinner at 17:00).' },
    { code: 'no-lunch', day: 2, message: 'Day 2 in Cairo has no lunch slot: the sights run 09:00–13:00 with no lunch planned (the next meal is dinner at 18:00).' },
  ]);
  assert.deepEqual(cairo.counts.byCode, {
    'no-sights': 0,
    'no-meals': 0,
    'no-lunch': 2,
    'no-dinner': 0,
    'closed-sight': 0,
    'sight-unplaced': 0,
    'unplanned-time': 2,
    'ends-early': 1,
    'must-see-unplaced': 0,
  });
  // Abidjan day 1 ends 11:25: the last sight ends before noon, so the noon lunch hour never opens.
  const abidjan = planGaps({ destinations: ['Abidjan'], days: 12 });
  const day1Lunch = forDay(abidjan, 1, 'no-lunch');
  assert.deepEqual(day1Lunch, [
    { code: 'no-lunch', day: 1, message: "Day 1 in Abidjan has no lunch slot: the last sight ends at 11:25, before the planner's noon lunch hour." },
  ]);
  // A day with a lunch slot (Rome day 2, lunch break 12:40–13:40) is not a meal gap.
  assert.equal(forDay(planGaps(ROME), 2, 'no-lunch').length, 0);
  // Yogyakarta packed day 2: the 2 h leg to the evening beach leaves under half an hour before
  // the nightlife floor, so no dinner hour fits there and none fits after a 23:30 finish.
  const yo = planGaps({ destinations: ['Yogyakarta'], days: 3, startDate: '2027-05-03', pace: 'packed' });
  assert.deepEqual(yo.gaps.filter((g) => g.code === 'no-dinner'), [
    { code: 'no-dinner', day: 2, message: "Day 2 in Yogyakarta has no dinner slot: the last sight ends at 23:30, too late for the planner's 1 h dinner before midnight." },
  ]);
});

test('days with no sights or no meals: open days report both; a travel day says where from', () => {
  const r = planGaps({ destinations: ['Abidjan'], days: 12 });
  assert.equal(r.counts.byCode['no-sights'], 4);
  assert.equal(r.counts.byCode['no-meals'], 4);
  for (const day of [9, 10, 11, 12]) {
    assert.deepEqual(forDay(r, day), [
      { code: 'no-sights', day, message: `Day ${day} in Abidjan has no sights booked.` },
      { code: 'no-meals', day, message: `Day ${day} in Abidjan has no meals planned (no lunch or dinner slot).` },
    ]);
  }
  assert.equal(r.days, 12);
  assert.equal(r.daysWithGaps, 12);

  // A day with a travel leg and no stops: the message names the city it travels from.
  const trip = planTrip({ destinations: ['Tokyo', 'Kyoto'], days: 6 });
  const travelDay = trip.days.find((d) => d.travel);
  assert.ok(travelDay, 'the trip has an arrival day');
  const edited: Trip = { ...trip, days: trip.days.map((d) => (d.day === travelDay!.day ? { ...d, stops: [] } : d)) };
  const t = planGapsForTrip(edited);
  const g = forDay(t, travelDay!.day);
  assert.deepEqual(g.map((x) => x.code), ['no-sights', 'no-meals']);
  assert.equal(g[0].message, `Day ${travelDay!.day} in ${travelDay!.city} has no sights: travel day from ${travelDay!.travel!.from}.`);

  // A day with sights but no meal slot at all (one 14 h sight: no noon lunch hour, no room for a dinner hour).
  const solo = town('solo', [{ id: 'long', durationHours: 14 }]);
  const one = planTrip({ destinations: [solo.id], days: 1 }, [solo]);
  assert.equal(one.days[0].stops[0].end, '23:00');
  const r2 = planGapsForTrip(one, [solo]);
  assert.deepEqual(r2.gaps, [{ code: 'no-meals', day: 1, message: 'Day 1 in Solo has no meals planned (no lunch or dinner slot).' }]);
  assert.equal(r2.counts.byCode['no-lunch'], 0, 'no-meals replaces the single missing-meal gaps');
  assert.equal(r2.counts.byCode['no-dinner'], 0);
});

test('days that end early: the last sight ends at least 30 minutes before the 18:00 evening hold', () => {
  assert.equal(GAP_MIN_MINUTES, 30);
  assert.equal(EARLY_END_MARGIN_MINUTES, 30);
  assert.equal(DAY_EVENING_FROM, 18);
  // Bucharest packed day 2 ends at exactly 17:30: 30 minutes before 18:00, so it is flagged.
  const buch = planGaps({ destinations: ['Bucharest'], days: 3, pace: 'packed', startDate: '2027-05-03' });
  const early2 = forDay(buch, 2, 'ends-early');
  assert.deepEqual(early2, [
    {
      code: 'ends-early',
      day: 2,
      end: '17:30',
      minutes: 30,
      message: 'Day 2 in Bucharest: the last sight, Museum of the Romanian Peasant, ends at 17:30, 30 m before the 18:00 evening hold.',
    },
  ]);
  assert.deepEqual(forDay(buch, 2, 'unplanned-time').map((g) => [g.start, g.end, g.minutes]), [['17:30', '18:00', 30]]);
  // Algiers packed day 2 ends at 17:50: only 10 minutes before 18:00, under the 30-minute margin, so neither gap fires.
  const alg = planGaps({ destinations: ['Algiers'], days: 3, pace: 'packed', startDate: '2027-05-03' });
  assert.deepEqual(forDay(alg, 2), []);
  // The day ends at its last sight, not at the dinner slot: Tokyo day 3 ends 22:00 with a 20:00 nightlife sight.
  const tokyo = planGaps(TOKYO_MONDAY);
  assert.equal(forDay(tokyo, 3, 'ends-early').length, 0);
});

test('a day trip: the drive out and back are planned time, so the gap is after the return', () => {
  // Beijing packed day 1 is the Great Wall day trip (leave 08:50, 1.2 h each way, sight 10:15–15:15).
  const r = planGaps({ destinations: ['Beijing'], days: 3, startDate: '2027-05-03', pace: 'packed' });
  const dp = dayPlan({ destinations: ['Beijing'], days: 3, startDate: '2027-05-03', pace: 'packed', day: 1 });
  assert.equal(dp.dayTrip?.leaveBy, '08:50');
  assert.equal(dp.dayTrip?.hoursEachWay, 1.2);
  assert.deepEqual(dp.stops.map((s) => `${s.arrive}-${s.depart}`), ['10:15-15:15']);
  const day1 = forDay(r, 1);
  assert.deepEqual(day1.map((g) => g.code), ['no-lunch', 'unplanned-time', 'ends-early']);
  assert.deepEqual(day1[1], {
    code: 'unplanned-time',
    day: 1,
    start: '16:27',
    end: '18:00',
    minutes: 93,
    message: 'Day 1 in Beijing has 1 h 33 m unplanned, 16:27–18:00 (after Great Wall at Mutianyu, before dinner).',
  });
  // 15:15 + 1.2 h back = 16:27; the morning is the drive out from 08:50, not a gap from 09:00.
  assert.equal(toMin('15:15') + Math.round(dp.dayTrip!.hoursEachWay * 60), toMin('16:27'));
  assert.equal(day1[2].minutes, 165, 'ends-early counts from the last sight (15:15), not the drive back');
});

test('an arrival day that starts after lunchtime plans no lunch slot, and the arrival day clock is day_plan\'s', () => {
  // Abidjan to Addis Ababa: the 8.4 h flight starts day 3 at 16:00, after lunchtime.
  const r = planGaps({ destinations: ['Abidjan', 'Addis Ababa'], days: 4, startDate: '2027-05-03' });
  assert.equal(r.gaps.some((g) => g.code === 'no-lunch'), false, 'a day that starts after lunchtime is not a meal gap');
  assert.deepEqual(forDay(r, 3).map((g) => [g.code, g.start ?? null, g.end ?? null, g.minutes ?? null]), [
    ['unplanned-time', '17:30', '18:00', 30],
    ['ends-early', null, '17:30', 30],
  ]);
  // Tokyo to Kyoto day 4 starts 11:40 and leaves lunch at 14:35–15:35; the noon rule does not add a second lunch.
  const tk = planGaps({ destinations: ['Tokyo', 'Kyoto'], days: 6, startDate: '2027-05-03' });
  const d4 = dayPlan({ destinations: ['Tokyo', 'Kyoto'], days: 6, startDate: '2027-05-03', day: 4 });
  assert.equal(d4.startsAt, '11:40');
  assert.equal(d4.meals.find((m) => m.meal === 'lunch')!.start, '14:35');
  assert.equal(forDay(tk, 4, 'no-lunch').length, 0);
  assert.deepEqual(forDay(tk, 4), [], 'day 4 has no gap: the lunch hour is planned time');
});

test('sights that could not be placed: an overfilled day and a must-see that fits on no day', () => {
  // Every Lisbon sight moved onto day 1: the planner keeps what fits and names the rest.
  const base = planTrip({ destinations: ['Lisbon'], days: 4, startDate: '2027-05-10' });
  const all = base.days.flatMap((d) => d.stops.map((s) => s.poiId));
  const over = planGaps({ destinations: ['Lisbon'], days: 4, startDate: '2027-05-10', order: [{ city: 'lisbon', days: [all, [], [], []] }] });
  const placed = new Set(planTrip({ destinations: ['Lisbon'], days: 4, startDate: '2027-05-10', order: [{ city: 'lisbon', days: [all, [], [], []] }] }).days.flatMap((d) => d.stops.map((s) => s.poiId)));
  const lost = all.filter((id) => !placed.has(id));
  assert.ok(lost.length >= 5, 'the overfilled day does not fit');
  const unplaced = over.gaps.filter((g) => g.code === 'sight-unplaced');
  assert.equal(unplaced.length, lost.length);
  assert.ok(unplaced.every((g) => g.day === 1 && g.sight && /^Day 1 in Lisbon: .+ could not be placed — it would run past midnight after the day's other stops\.$/.test(g.message)));
  assert.deepEqual(unplaced.map((g) => g.sight).sort(), [...new Set(unplaced.map((g) => g.sight))].sort(), 'each dropped sight is named once');
  for (const day of [2, 3, 4]) assert.deepEqual(forDay(over, day).map((g) => g.code), ['no-sights', 'no-meals']);

  // A 60-day trip cannot grow a day: the must-see Lake Atitlán is dropped from day 1 and is on no day.
  const trip = planTrip({ destinations: [{ query: 'Antigua Guatemala', days: 1 }, { query: 'Bangkok', days: 59 }], days: 60, mustSee: ['Acatenango', 'Lake Atitlán'] });
  const r = planGaps({ destinations: [{ query: 'Antigua Guatemala', days: 1 }, { query: 'Bangkok', days: 59 }], days: 60, mustSee: ['Acatenango', 'Lake Atitlán'] });
  const whole = r.gaps.filter((g) => g.day === undefined);
  assert.deepEqual(whole, [
    { code: 'must-see-unplaced', sight: 'Lake Atitlán', message: 'Must-see Lake Atitlán could not be placed on any day of the plan.' },
  ]);
  assert.deepEqual(r.gaps.filter((g) => g.code === 'sight-unplaced'), [
    { code: 'sight-unplaced', day: 1, sight: 'Lake Atitlán', message: 'Day 1 in Antigua Guatemala: Lake Atitlán (must-see) could not be placed — it would run past midnight after the day\'s other stops.' },
  ]);
  assert.ok(trip.days[0].stops.some((s) => s.mustSee), 'the placed must-see is not reported');
  const text = planGapsSummary(r);
  assert.match(text, /\nTrip\n  must-see-unplaced: Must-see Lake Atitlán could not be placed on any day of the plan\.\n/);
  assert.equal(r.gaps.at(-1)!.code, 'must-see-unplaced', 'whole-trip gaps come after the days');
});

test('a sight closed on its scheduled weekday in a custom order is a closed-sight gap, as check_trip reports it', () => {
  // Rome's Vatican Museums close on Sundays: start on a Sunday (2027-05-09) and put it on day 1.
  const start = '2027-05-09';
  assert.equal(new Date(`${start}T00:00:00Z`).getUTCDay(), 0);
  const plain = planTrip({ destinations: ['Rome'], days: 4, startDate: start });
  const sunday = 'rome-vatican-museums';
  const days = plain.days.map((d) => d.stops.map((s) => s.poiId).filter((id) => id !== sunday));
  days[0] = [sunday, ...days[0]];
  const r = planGaps({ destinations: ['Rome'], days: 4, startDate: start, order: [{ city: 'rome', days }] });
  const closed = r.gaps.filter((g) => g.code === 'closed-sight');
  assert.equal(closed.length, 1);
  assert.equal(closed[0].day, 1);
  assert.equal(closed[0].sight, 'Vatican Museums and Sistine Chapel');
  assert.equal(closed[0].message, 'Day 1 in Rome: Vatican Museums and Sistine Chapel is usually closed on Sundays (Sun 2027-05-09).');
});

test('every unplanned stretch sits between the day plan\'s own times and never covers a sight or meal (all cities)', () => {
  const dests = allDestinations();
  let checkedDays = 0;
  let checkedGaps = 0;
  for (const d of dests) {
    const req = { destinations: [d.id], days: 3 };
    const r = planGaps(req);
    for (const day of [1, 2, 3]) {
      const dp = dayPlan({ ...req, day });
      checkedDays++;
      assert.deepEqual(
        dp.stops.map((s) => `${s.arrive}-${s.depart}`),
        planTrip(req).days[day - 1].stops.map((s) => `${s.start}-${s.end}`),
        `${d.id} day ${day}: the day plan's clock is the plan's`,
      );
      const stops = dp.stops.map((s) => [toMin(s.arrive), toMin(s.depart)]);
      const meals = dp.meals.map((m) => [toMin(m.start), toMin(m.end)]);
      const startsAt = toMin(dp.startsAt);
      // Where a gap can start: the day's start, a sight's end, a leg's end, a meal's end, a day trip's drive back.
      const ends = new Set<number>([startsAt]);
      for (const s of dp.stops) ends.add(toMin(s.depart));
      dp.stops.forEach((s, i) => {
        if (s.leg && i > 0) ends.add(toMin(dp.stops[i - 1].depart) + s.leg.minutes);
      });
      for (const m of dp.meals) ends.add(toMin(m.end));
      if (dp.dayTrip && dp.stops.length) ends.add(toMin(dp.stops.at(-1)!.depart) + Math.round(dp.dayTrip.hoursEachWay * 60));
      // Where a gap can end: a sight's arrival or a meal's start.
      const arrivals = new Set<number>([...dp.stops.map((s) => toMin(s.arrive)), ...dp.meals.map((m) => toMin(m.start))]);
      for (const g of r.gaps.filter((x) => x.day === day && x.code === 'unplanned-time')) {
        checkedGaps++;
        const s = toMin(g.start!);
        const e = toMin(g.end!);
        assert.ok(e - s === g.minutes && g.minutes! >= GAP_MIN_MINUTES, `${d.id} day ${day}: ${JSON.stringify(g)}`);
        assert.ok(ends.has(s), `${d.id} day ${day}: gap start ${g.start} is a day-plan time`);
        assert.ok(arrivals.has(e), `${d.id} day ${day}: gap end ${g.end} is a day-plan time`);
        assert.ok(s >= startsAt && e <= toMin(dp.endsAt!), `${d.id} day ${day}: gap inside the day`);
        for (const [a, b] of [...stops, ...meals]) {
          assert.ok(!(s < b && e > a), `${d.id} day ${day}: gap ${g.start}–${g.end} does not cover a sight or meal (${a}–${b})`);
        }
      }
    }
  }
  assert.equal(checkedDays, dests.length * 3);
  assert.ok(checkedGaps > 300, `expected unplanned stretches across the cities, saw ${checkedGaps}`);
});

test('counts, order and text agree; a repeat call returns the same result and text', () => {
  const req = { destinations: ['Tokyo', 'Kyoto'], days: 6, startDate: '2027-05-03' };
  const r = planGaps(req);
  assert.equal(r.counts.total, r.gaps.length);
  assert.equal(r.counts.total, Object.values(r.counts.byCode).reduce((a, b) => a + b, 0));
  for (const c of GAP_CODES) assert.equal(r.counts.byCode[c], r.gaps.filter((g) => g.code === c).length, `byCode ${c}`);
  assert.equal(r.unplannedMinutes, r.gaps.filter((g) => g.code === 'unplanned-time').reduce((n, g) => n + g.minutes!, 0));
  assert.equal(r.unplannedMinutes, 671);
  assert.equal(r.days, 6);
  assert.equal(r.daysWithGaps, 5);
  // Day order, then the fixed code order within a day; whole-trip gaps last.
  const order = (g: PlanGap): number => GAP_CODES.indexOf(g.code);
  for (let i = 1; i < r.gaps.length; i++) {
    const a = r.gaps[i - 1];
    const b = r.gaps[i];
    const da = a.day ?? Infinity;
    const db = b.day ?? Infinity;
    assert.ok(da < db || (da === db && (order(a) < order(b) || (order(a) === order(b) && toMin(a.start ?? '00:00') <= toMin(b.start ?? '00:00')))), `${JSON.stringify(a)} then ${JSON.stringify(b)}`);
  }
  const text = planGapsSummary(r);
  assert.equal(text.split('\n')[0], '8 gaps in 6 days — 5 days with gaps: 1 closed-sight, 5 unplanned-time (11 h 11 m), 2 ends-early.');
  const headings = text.split('\n').filter((l) => /^Day \d+$/.test(l));
  assert.deepEqual(headings, ['Day 1', 'Day 2', 'Day 3', 'Day 5', 'Day 6']);
  const lines = text.split('\n').filter((l) => l.startsWith('  '));
  assert.equal(lines.length, r.gaps.length);
  for (const g of r.gaps) assert.ok(lines.includes(`  ${g.code}: ${g.message}`), `text has ${g.code}`);
  // Same request, same answer, text and structured.
  const again = planGaps(req);
  assert.deepEqual(again, r);
  assert.equal(planGapsSummary(again), text);
  assert.equal(durationText(0), '0 m');
  assert.equal(durationText(30), '30 m');
  assert.equal(durationText(60), '1 h');
  assert.equal(durationText(115), '1 h 55 m');
});

test('MCP: structuredContent matches the engine, JSON-only fields are there, and bad input is an error as for plan_trip', async () => {
  const { client, close } = await connect();
  try {
    const req = { destinations: ['Rome'], days: 3, startDate: '2027-05-03' };
    const res = (await client.callTool({ name: 'plan_gaps', arguments: req })) as ToolResult;
    assert.ok(!res.isError, res.content[0].text);
    const sc = res.structuredContent!;
    assert.equal(sc.dataQuality?.estimates, true);
    assert.equal(sc.kind, 'plan-gaps');
    const engine = planGaps(req);
    assert.deepEqual({ ...sc, dataQuality: undefined }, { ...engine, dataQuality: undefined });
    assert.equal(res.content[0].text, planGapsSummary(engine));
    assert.ok(res.content[0].text!.endsWith(DISCLAIMER));

    // Errors are the plan_trip errors, as isError results.
    const bad = (await client.callTool({ name: 'plan_gaps', arguments: { destinations: ['Atlantis'] } })) as ToolResult;
    assert.equal(bad.isError, true);
    assert.match(bad.content[0].text!, /^Not in the TripCanvas dataset yet: Atlantis\./);
    const zero = (await client.callTool({ name: 'plan_gaps', arguments: { destinations: ['Rome'], days: 0 } })) as ToolResult;
    assert.equal(zero.isError, true);
    const empty = (await client.callTool({ name: 'plan_gaps', arguments: { destinations: [] } })) as ToolResult;
    assert.equal(empty.isError, true);
    const missing = (await client.callTool({ name: 'plan_gaps', arguments: {} })) as ToolResult;
    assert.equal(missing.isError, true);
    const wrongType = (await client.callTool({ name: 'plan_gaps', arguments: { destinations: 42 } })) as ToolResult;
    assert.equal(wrongType.isError, true);
    // Hostile text is refused as an unknown city and never echoed raw.
    const hostile = (await client.callTool({ name: 'plan_gaps', arguments: { destinations: ['Zz\u202e\u0000'.repeat(5)] } })) as ToolResult;
    assert.equal(hostile.isError, true);
    assert.ok(!hostile.content[0].text!.includes('\u202e'));
    // The same engine errors are PlanError, as plan_trip's are.
    assert.throws(() => planGaps({ destinations: ['Lisbon'], pace: 'fast' as never }), (e: unknown) => e instanceof PlanError);
  } finally {
    await close();
  }
});
