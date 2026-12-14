import assert from 'node:assert/strict';
import { test } from 'node:test';
import { allDestinations } from '../src/data.js';
import { haversineKm } from '../src/engine/geo.js';
import { planTrip } from '../src/engine/planner.js';
import type { Pace } from '../src/types.js';

const dests = allDestinations();
const paces: Pace[] = ['relaxed', 'balanced', 'packed'];

test('a day trip is never mixed with daytime sights back in town', () => {
  for (const d of dests) {
    const bestTime = new Map(d.pois.map((p) => [p.id, p.bestTime]));
    for (const pace of paces) {
      const t = planTrip({ destinations: [d.id], days: d.idealDays, pace });
      for (const day of t.days) {
        // Evening sights are attached afterwards: heading back to town for the evening is fine.
        const daytime = day.stops.filter((s) => bestTime.get(s.poiId) !== 'evening');
        const fromCentre = daytime.map((s) => haversineKm(d, s));
        if (Math.max(0, ...fromCentre) > 30) {
          const near = daytime.filter((_, i) => fromCentre[i] < 10).map((s) => s.name);
          assert.deepEqual(near, [], `${d.id}/${pace} day ${day.day}: day trip mixed with ${near.join(', ')}`);
        }
      }
    }
  }
});

test('no day is left empty at the recommended stay', () => {
  for (const d of dests) {
    for (const pace of paces) {
      const t = planTrip({ destinations: [d.id], days: d.idealDays, pace });
      const empty = t.days.filter((x) => !x.stops.length).map((x) => x.day);
      assert.deepEqual(empty, [], `${d.id}/${pace}: empty days ${empty.join(', ')}`);
    }
  }
});

test('sights with a fixed start time are scheduled at that time', () => {
  const fixed = dests.flatMap((d) => d.pois.filter((p) => p.startTime).map((p) => ({ d, p })));
  assert.ok(fixed.length >= 3, 'expected some sights with a fixed start');
  for (const { d, p } of fixed) {
    // Promote the sight with its own tags so it is certain to be in the plan.
    const t = planTrip({ destinations: [d.id], days: d.idealDays, interests: p.tags });
    const day = t.days.find((x) => x.stops.some((s) => s.poiId === p.id));
    assert.ok(day, `${p.id} was not scheduled`);
    const stop = day.stops.find((s) => s.poiId === p.id)!;
    assert.equal(stop.start, p.startTime, `${p.id} should start at ${p.startTime}`);
    if (p.startTime! < '09:00') assert.equal(day.stops[0].poiId, p.id, `${p.id} should open its day`);
  }
});

test('every city has enough sights for its recommended stay', () => {
  for (const d of dests) assert.ok(d.pois.length >= 12, `${d.id} has only ${d.pois.length} sights`);
});
