// Reordering days and stops (round 10). The view's reorder controls re-plan through `plan_trip`
// with `order`: the traveller's own sequence of days and stops per city. The engine keeps that
// sequence, re-times every day, keeps travel on the city's first day and the budget right, says
// what it could not keep, and echoes the order it applied so any later re-plan keeps it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { createServer } from '../src/server.js';
import { arrangeDays, planTrip } from '../src/engine/planner.js';
import type { DayOrder, DayPlan, Poi, Trip } from '../src/types.js';

/** The order the trip shows for one city: its days in sequence, each listing its stops. */
const shown = (t: Trip, city: string): string[][] => t.days.filter((d) => d.destinationId === city).map((d) => d.stops.map((s) => s.poiId));
const cityDays = (t: Trip, city: string): DayPlan[] => t.days.filter((d) => d.destinationId === city);
const mins = (hhmm: string): number => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));

/** Times on every day run forward: each stop starts after the one before it ends. */
function assertTimed(t: Trip): void {
  for (const d of t.days) {
    for (let i = 0; i < d.stops.length; i++) {
      const s = d.stops[i];
      assert.ok(mins(s.end) > mins(s.start) || s.end === '00:00', `day ${d.day}: ${s.name} ${s.start}-${s.end}`);
      if (i > 0) assert.ok(mins(s.start) >= mins(d.stops[i - 1].end), `day ${d.day}: ${s.name} starts before the stop before it ends`);
    }
  }
}

/** Move one item of a list to another index. */
function moved<T>(list: T[], from: number, to: number): T[] {
  const out = list.slice();
  const [x] = out.splice(from, 1);
  out.splice(to, 0, x);
  return out;
}

const base = planTrip({ destinations: ['Tokyo', 'Kyoto'], days: 6, startDate: '2027-04-12', interests: ['food', 'history'] });
const kyoto = 'kyoto';

test('moving a stop keeps the new sequence and re-times the day', () => {
  const days = shown(base, kyoto);
  // A full day after the arrival: its second stop goes first.
  const di = days.findIndex((d, i) => i > 0 && d.length >= 3);
  assert.ok(di > 0, 'a Kyoto day with three stops');
  const want = days.map((d, i) => (i === di ? moved(d, 1, 0) : d));
  const t = planTrip({ ...base.request, order: [{ city: kyoto, days: want }] });
  assert.deepEqual(shown(t, kyoto), want);
  assertTimed(t);
  // Only the order changed: the same sights, the same budget, the same journey.
  assert.equal(t.totals.stops, base.totals.stops);
  assert.deepEqual(t.budget, base.budget);
  assert.deepEqual(t.legs, base.legs);
  assert.deepEqual(shown(t, 'tokyo'), shown(base, 'tokyo'));
  // The day's clock follows the new first stop.
  const day = cityDays(t, kyoto)[di];
  assert.equal(day.stops[0].poiId, want[di][0]);
  assert.deepEqual(t.request.order, [{ city: kyoto, days: want }]);
});

test('moving a day keeps the journey on the city\'s first day, with dates and budget right', () => {
  const days = shown(base, kyoto);
  assert.ok(days.length >= 2);
  const want = moved(days, days.length - 1, 0);
  const t = planTrip({ ...base.request, order: [{ city: kyoto, days: want }] });
  assert.deepEqual(
    shown(t, kyoto).map((d) => [...d].sort()),
    want.map((d) => [...d].sort()),
    'each day keeps its sights',
  );
  const k = cityDays(t, kyoto);
  // The arrival is still on the first Kyoto day, whatever day now sits there, and it starts late.
  assert.deepEqual(k[0].travel, cityDays(base, kyoto)[0].travel);
  for (const d of k.slice(1)) assert.equal(d.travel, undefined);
  const leg = k[0].travel!;
  if (k[0].stops.length) assert.ok(mins(k[0].stops[0].start) >= (8 + leg.hours) * 60, 'the arrival day starts after the journey');
  // Day numbers and dates stay in sequence.
  assert.deepEqual(t.days.map((d) => d.day), base.days.map((d) => d.day));
  assert.deepEqual(t.days.map((d) => d.date), base.days.map((d) => d.date));
  assertTimed(t);
  assert.deepEqual(t.budget.byCity, base.budget.byCity);
  assert.equal(t.budget.total, base.budget.total);
});

test('the echoed request gives back the same trip, and the order survives other re-plans', () => {
  const days = shown(base, kyoto);
  const t = planTrip({ ...base.request, order: [{ city: kyoto, days: moved(days, 0, days.length - 1).map((d) => d.slice().reverse()) }] });
  const again = planTrip(t.request);
  assert.deepEqual(again, t);
  // A budget tier or travel-mode switch keeps the traveller's order.
  for (const patch of [{ style: 'luxury' as const }, { style: 'budget' as const }, { travelers: 4 }]) {
    const r = planTrip({ ...t.request, ...patch });
    assert.deepEqual(shown(r, kyoto), shown(t, kyoto), JSON.stringify(patch));
  }
});

test('removing a stop keeps the order of the others; a new sight joins the end of its day', () => {
  const days = shown(base, kyoto);
  const want = days.map((d) => d.slice().reverse());
  const t = planTrip({ ...base.request, order: [{ city: kyoto, days: want }] });
  const gone = want.find((d) => d.length >= 2)![0];
  const r = planTrip({ ...t.request, excludePois: [gone] });
  const after = shown(r, kyoto);
  assert.ok(!after.flat().includes(gone));
  // What is left keeps its relative order.
  const kept = want.flat().filter((id) => id !== gone && after.flat().includes(id));
  assert.deepEqual(after.flat().filter((id) => kept.includes(id)), kept);
  assert.deepEqual(r.request.order?.[0].days.flat().includes(gone), false);
  assert.deepEqual(planTrip(r.request), r);
});

test('a different number of days resets the city\'s order and says so', () => {
  const days = shown(base, kyoto);
  const t = planTrip({ ...base.request, order: [{ city: kyoto, days: moved(days, 0, days.length - 1) }] });
  const longer = planTrip({
    ...t.request,
    destinations: t.request.destinations.map((d) => (d.query === kyoto ? { ...d, days: (d.days ?? 1) + 1 } : d)),
  });
  assert.equal(longer.request.order, undefined);
  assert.ok(longer.warnings.some((w) => /Your own order of days and stops in Kyoto was reset/.test(w)), longer.warnings.join('\n'));
});

test('a day overfilled by moves keeps what fits and says what did not', () => {
  // Every Lisbon sight moved onto the first day: the day runs past midnight, so the rest is named.
  const lisbon = planTrip({ destinations: ['Lisbon'], days: 4, startDate: '2027-05-10' });
  const all = shown(lisbon, 'lisbon');
  const order: DayOrder = { city: 'lisbon', days: [all.flat(), ...all.slice(1).map(() => [])] };
  const t = planTrip({ ...lisbon.request, order: [order] });
  // The echo keeps every sight in the traveller's order, including those that did not fit.
  assert.deepEqual(t.request.order, [order]);
  const planned = t.days.flatMap((d) => d.stops.map((s) => s.poiId));
  assert.deepEqual(planned, all.flat().slice(0, planned.length), 'the stops that fit keep their order');
  const lost = all.flat().filter((id) => !planned.includes(id));
  assert.ok(lost.length > 0, 'a whole trip in one day does not fit');
  assert.equal(t.warnings.filter((w) => w.includes('did not fit on day 1 in Lisbon')).length, lost.length, t.warnings.join('\n'));
  assertTimed(t);
  assert.deepEqual(planTrip(t.request), t);
});

test('closing days in a custom order are warned about, not fixed', () => {
  // Rome's Vatican Museums close on Sundays: start on a Sunday and put it on the first day.
  const start = '2027-05-09';
  assert.equal(new Date(`${start}T00:00:00Z`).getUTCDay(), 0);
  const plain = planTrip({ destinations: ['Rome'], days: 4, startDate: start });
  const days = shown(plain, 'rome');
  const sunday = 'rome-vatican-museums';
  assert.ok(days.flat().includes(sunday), 'the plan includes the Vatican Museums');
  // The planner itself keeps it off the Sunday.
  assert.ok(!days[0].includes(sunday));
  const without = days.map((d) => d.filter((id) => id !== sunday));
  without[0] = [sunday, ...without[0]];
  const t = planTrip({ ...plain.request, order: [{ city: 'rome', days: without }] });
  assert.equal(t.days[0].stops[0].poiId, sunday);
  assert.ok(t.warnings.some((w) => /usually closed on Sundays, the day it is planned/.test(w)), t.warnings.join('\n'));
});

test('unknown cities and ids, repeats and odd shapes are ignored without an error', () => {
  const days = shown(base, kyoto);
  const odd = [
    { city: 'constructor', days: [['__proto__']] },
    { city: kyoto, days: days.map((d) => [...d, 'not-a-sight', d[0], 'tokyo-senso-ji']) },
    { city: kyoto, days: [] },
    null,
    { city: 7, days: 'x' },
  ] as unknown as DayOrder[];
  const t = planTrip({ ...base.request, order: odd });
  assert.deepEqual(shown(t, kyoto), days);
  assert.deepEqual(t.request.order, [{ city: kyoto, days }]);
  // Bounded: a huge order is cut to the engine's own limits before it is read.
  const huge = Array.from({ length: 50 }, (_, i) => ({ city: `c${i}`, days: Array.from({ length: 100 }, () => Array.from({ length: 100 }, () => 'x')) }));
  const h = planTrip({ ...base.request, order: huge });
  assert.equal(h.request.order, undefined);
});

test('arrangeDays: the plan picks the sights, the order picks where they go', () => {
  const p = (id: string): Poi => ({ id, name: id, category: 'x', durationHours: 1, costUSD: 0, bestTime: 'any', tags: [], blurb: '', lat: 0, lon: 0 });
  const [a, b, c, d, e] = ['a', 'b', 'c', 'd', 'e'].map(p);
  const auto = [[a, b], [c, d], [e]];
  // Listed sights go where listed; unlisted planned ones (e) join their plan day; gone ones (z) drop.
  const out = arrangeDays([['d', 'a'], ['z', 'b', 'a'], ['c']], auto);
  assert.deepEqual(out.map((g) => g.map((x) => x.id)), [['d', 'a'], ['b'], ['c', 'e']]);
});

test('over MCP: the text summary and the echo follow the new order; oversized orders are refused', async () => {
  const [x, y] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'reorder-test', version: '0' });
  await Promise.all([createServer().connect(x), client.connect(y)]);
  const call = async (args: Record<string, unknown>) =>
    (await client.callTool({ name: 'plan_trip', arguments: args })) as { isError?: boolean; content: { text: string }[]; structuredContent?: Trip };
  const days = shown(base, kyoto);
  const di = days.findIndex((d) => d.length >= 2);
  const want = days.map((d, i) => (i === di ? d.slice().reverse() : d));
  const r = await call({ ...base.request, order: [{ city: kyoto, days: want }] });
  assert.ok(!r.isError, r.content[0]?.text);
  const t = r.structuredContent!;
  assert.deepEqual(shown(t, kyoto), want);
  // Hosts without MCP Apps read the text: its day line lists the stops in the new order and times.
  const day = cityDays(t, kyoto)[di];
  const line = r.content[0].text.split('\n').find((l) => l.startsWith(`Day ${day.day} - Kyoto`))!;
  assert.ok(line.includes(day.stops.map((s) => `${s.start} ${s.name}`).join('; ')), line);
  // The echo is accepted again, by plan_trip and export_trip.
  const again = await call(t.request as unknown as Record<string, unknown>);
  assert.deepEqual(again.structuredContent, t);
  const md = (await client.callTool({ name: 'export_trip', arguments: { ...t.request, format: 'markdown' } })) as { isError?: boolean; content: { text: string }[] };
  assert.ok(!md.isError);
  assert.ok(md.content[0].text.indexOf(day.stops[0].name) < md.content[0].text.indexOf(day.stops[1].name, md.content[0].text.indexOf(day.stops[0].name)));
  // Limits: per day, per trip.
  const tooLong = await call({ destinations: ['Rome'], order: [{ city: 'rome', days: [Array.from({ length: 25 }, (_, i) => `p${i}`)] }] });
  assert.equal(tooLong.isError, true);
  assert.match(tooLong.content[0].text, /order\.0\.days\.0: at most 24 items|at most 24 items/);
  const tooMany = await call({
    destinations: ['Rome'],
    order: Array.from({ length: 12 }, (_, c) => ({ city: `c${c}`, days: Array.from({ length: 3 }, () => Array.from({ length: 6 }, (_, i) => `p${i}`)) })),
  });
  assert.equal(tooMany.isError, true);
  assert.match(tooMany.content[0].text, /at most 200 sight ids in all/);
  await client.close();
});
