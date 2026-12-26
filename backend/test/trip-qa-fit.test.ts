// QA hardening (round 39): fit_budget's "leave out the priciest sights" option must never raise the
// trip total. Leaving a planned sight out can let a lower-ranked but pricier sight take its place,
// so on the round-38 code 108 of 1,782 single-city fits offered a mid-drop-sights option whose
// total was higher than the balanced plan it was meant to beat (Antigua Guatemala, relaxed, 1
// traveller: $289 base, $318 "saving" -$29). This test fails on the round-38 code.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { allDestinations } from '../src/data.js';
import { fitBudget } from '../src/engine/fit.js';
import { planTrip } from '../src/engine/planner.js';
import type { Destination } from '../src/types.js';

const dests = allDestinations();

/** A one-city dataset for shapes the real data does not have. */
function syntheticCity(sights: Array<{ id: string; name: string; costUSD: number }>): Destination {
  return {
    id: 'fitville',
    name: 'Fitville',
    country: 'Fitland',
    countryCode: 'FT',
    region: 'europe',
    lat: 48,
    lon: 8,
    timezone: 'Europe/Berlin',
    currency: 'EUR',
    languages: ['Fit'],
    tagline: 'A city that only exists in tests.',
    tags: ['food'],
    bestMonths: [5, 6, 7],
    climate: { avgHighC: Array(12).fill(20), rainyDays: Array(12).fill(5) },
    dailyCostUSD: {
      budget: { stay: 40, food: 20, transport: 5, activities: 5 },
      mid: { stay: 100, food: 40, transport: 10, activities: 20 },
      luxury: { stay: 300, food: 100, transport: 30, activities: 50 },
    },
    minDays: 1,
    idealDays: 1,
    pois: sights.map((s, i) => ({
      id: s.id,
      name: s.name,
      lat: 48 + i * 0.001,
      lon: 8 + i * 0.001,
      category: 'landmark',
      durationHours: 1,
      costUSD: s.costUSD,
      bestTime: 'any',
      tags: [],
      blurb: 'A sight.',
    })),
    tips: ['Bring a notebook.'],
  };
}

test('fit_budget never offers "leave out sights" when leaving them out costs more (or the same)', () => {
  // Relaxed pace plans the top three sights; leaving out the priciest ($10) lets the ranked-next
  // sight ($80) in, so every step of "leave out the priciest sights" raises the trip total.
  const city = syntheticCity([
    { id: 'fitville-costly', name: 'Costly Icon', costUSD: 10 },
    { id: 'fitville-cheap-a', name: 'Cheap A', costUSD: 1 },
    { id: 'fitville-cheap-b', name: 'Cheap B', costUSD: 1 },
    { id: 'fitville-sleeper', name: 'Sleeper', costUSD: 80 },
  ]);
  const base = planTrip({ destinations: ['fitville'], travellers: 1, pace: 'relaxed', style: 'mid' }, [city]);
  assert.deepEqual(
    base.days.flatMap((d) => d.stops.map((s) => s.poiId)).sort(),
    ['fitville-cheap-a', 'fitville-cheap-b', 'fitville-costly'],
  );
  const r = fitBudget({ destinations: ['fitville'], travellers: 1, pace: 'relaxed', budgetUSD: 1 }, [city]);
  assert.equal(r.total, base.budget.total);
  assert.ok(r.options.some((o) => o.kind === 'budget-style'), 'the budget tier is still offered');
  assert.ok(r.options.every((o) => o.saving > 0), JSON.stringify(r.options.map((o) => [o.kind, o.total, o.saving])));
  assert.ok(!r.options.some((o) => o.kind === 'mid-drop-sights'), 'a change that raises the total is not offered');

  // The cheapest step only matches the plan total (the $10 sight is replaced by a $10 sight, and
  // dropping more only adds a second $10 sight): no saving, so no option either.
  const same = syntheticCity([
    { id: 'fitville-costly', name: 'Costly Icon', costUSD: 10 },
    { id: 'fitville-cheap-a', name: 'Cheap A', costUSD: 1 },
    { id: 'fitville-cheap-b', name: 'Cheap B', costUSD: 1 },
    { id: 'fitville-same-a', name: 'Same A', costUSD: 10 },
    { id: 'fitville-same-b', name: 'Same B', costUSD: 10 },
    { id: 'fitville-same-c', name: 'Same C', costUSD: 10 },
  ]);
  const baseSame = planTrip({ destinations: ['fitville'], travellers: 1, pace: 'relaxed', style: 'mid' }, [same]);
  const r2 = fitBudget({ destinations: ['fitville'], travellers: 1, pace: 'relaxed', budgetUSD: 1 }, [same]);
  assert.equal(r2.total, baseSame.budget.total);
  assert.ok(r2.options.every((o) => o.saving > 0), JSON.stringify(r2.options.map((o) => [o.kind, o.total, o.saving])));
  assert.ok(!r2.options.some((o) => o.kind === 'mid-drop-sights'));

  // A real city where the old option raised the total (base $289, option $318): every option now costs less.
  const antigua = fitBudget({ destinations: ['antigua-guatemala'], travellers: 1, pace: 'relaxed', budgetUSD: 1 }, dests);
  assert.ok(antigua.options.some((o) => o.kind === 'mid-drop-sights'));
  for (const o of antigua.options) {
    assert.ok(o.saving > 0, `${o.kind}: saving ${o.saving}`);
    assert.equal(o.saving, antigua.total - o.total, o.kind);
    assert.ok(o.total < antigua.total, o.kind);
  }
});
