import assert from 'node:assert/strict';
import { test } from 'node:test';
import { allDestinations } from '../src/data.js';
import { exportTrip } from '../src/engine/export.js';
import { haversineKm } from '../src/engine/geo.js';
import { PlanError, planTrip, SHORT_LEG_KM } from '../src/engine/planner.js';
import type { PlanInput } from '../src/engine/planner.js';
import type { BudgetTier, Pace } from '../src/types.js';

const dests = allDestinations();
const byId = new Map(dests.map((d) => [d.id, d]));

/** Small seeded generator (mulberry32), so a failure can be reproduced. */
function rng(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test('500 random trips keep every invariant', () => {
  const rand = rng(20261203);
  const int = (n: number): number => Math.floor(rand() * n);
  const pick = <T>(xs: T[]): T => xs[int(xs.length)];
  const tags = ['food', 'history', 'nature', 'art', 'nightlife', 'beach', 'hiking', 'shopping'];
  const paces: Pace[] = ['relaxed', 'balanced', 'packed'];
  const tiers: BudgetTier[] = ['budget', 'mid', 'luxury'];

  for (let i = 0; i < 500; i++) {
    const n = 1 + int(5);
    const cities = [...new Set(Array.from({ length: n }, () => pick(dests).id))];
    const input: PlanInput = {
      destinations: cities,
      days: rand() < 0.2 ? undefined : cities.length + int(14),
      travelers: 1 + int(6),
      pace: pick(paces),
      style: rand() < 0.5 ? pick(tiers) : undefined,
      budgetUSD: rand() < 0.5 ? 300 + int(15000) : undefined,
      interests: rand() < 0.6 ? [pick(tags), pick(tags)] : [],
      startDate: rand() < 0.5 ? `2027-${String(1 + int(12)).padStart(2, '0')}-${String(1 + int(28)).padStart(2, '0')}` : undefined,
      optimizeRoute: rand() < 0.7,
      // Rail is taken at random so both pricing paths and the alternative leg data are fuzzed.
      travelMode: rand() < 0.4 ? 'train' : undefined,
    };
    const where = `case ${i}: ${JSON.stringify(input)}`;

    let t;
    try {
      t = planTrip(input);
    } catch (e) {
      assert.ok(e instanceof PlanError, `${where} threw ${e}`);
      continue;
    }

    assert.equal(t.days.length, t.totalDays, where);
    if (input.days !== undefined) assert.equal(t.totalDays, input.days, where);
    assert.equal(t.cities.reduce((a, c) => a + c.days, 0), t.totalDays, where);
    assert.equal(t.cities.length, cities.length, where);
    assert.equal(t.cities[0].id, cities[0], `${where}: the first stop must stay first`);
    assert.equal(t.legs.length, cities.length - 1, where);
    // An alternative is offered only alongside a real mode: one of train and flight, or on a short hop
    // (under SHORT_LEG_KM) one of train and drive. In train mode a leg with a rail option takes it.
    for (const leg of t.legs) {
      if (leg.alternatives) {
        assert.equal(leg.alternatives.length, 1, where);
        assert.notEqual(leg.alternatives[0].mode, leg.mode, where);
        const pair = [leg.mode, leg.alternatives[0].mode].sort().join('+');
        const km = haversineKm(byId.get(leg.fromId)!, byId.get(leg.toId)!);
        assert.ok(pair === (km < SHORT_LEG_KM ? 'drive+train' : 'flight+train'), `${where}: ${pair} on a ${leg.distanceKm} km leg`);
        assert.ok(leg.alternatives[0].costUSD > 0 && leg.alternatives[0].hours > 0, where);
      }
      if (input.travelMode === 'train' && leg.mode !== 'train' && leg.alternatives?.[0]?.mode === 'train') {
        assert.fail(`${where}: a rail option was left unused in train mode`);
      }
    }
    assert.equal(t.days.filter((d) => d.travel).length, t.legs.length, where);
    t.days.forEach((d, k) => assert.equal(d.day, k + 1, where));

    const ids = t.days.flatMap((d) => d.stops.map((s) => s.poiId));
    assert.equal(new Set(ids).size, ids.length, `${where}: a sight is scheduled twice`);
    for (const d of t.days) {
      d.stops.forEach((s, k) => {
        assert.ok(s.end > s.start, `${where} day ${d.day}: ${s.name} runs past midnight (${s.start}-${s.end})`);
        if (k > 0) assert.ok(s.start >= d.stops[k - 1].end, `${where} day ${d.day}: ${s.name} overlaps`);
      });
    }

    const b = t.budget;
    assert.ok(b.total > 0, where);
    assert.equal(b.total, Object.values(b.breakdown).reduce((a, x) => a + x, 0), where);
    assert.ok(b.alternatives.budget < b.alternatives.mid && b.alternatives.mid < b.alternatives.luxury, where);
    assert.equal(b.alternatives[b.tier], b.total, where);
    // The per-city split shown in the view adds up to the total, give or take rounding per city.
    const byCity = b.byCity.reduce((a, c) => a + c.total, 0);
    assert.ok(Math.abs(byCity - b.total) <= b.byCity.length + 1, `${where}: per-city sum ${byCity} vs total ${b.total}`);
    assert.equal(b.byCity.length, t.cities.length, where);
    if (input.budgetUSD !== undefined) assert.equal(b.fits, b.total <= input.budgetUSD, where);
    if (input.startDate) assert.equal(t.days[0].date, input.startDate, where);

    // Re-planning from the echoed request (what the view does) changes nothing.
    const again = planTrip({ ...t.request, style: b.tier });
    assert.equal(again.budget.total, b.total, `${where}: re-plan changed the total`);
    assert.deepEqual(again.days.flatMap((d) => d.stops.map((s) => `${s.poiId}@${s.start}`)), t.days.flatMap((d) => d.stops.map((s) => `${s.poiId}@${s.start}`)), `${where}: re-plan changed the schedule`);

    assert.ok(exportTrip(t, 'markdown').text.startsWith('# '), where);
    if (t.startDate) assert.ok(exportTrip(t, 'ics').text.startsWith('BEGIN:VCALENDAR'), where);
  }
});
