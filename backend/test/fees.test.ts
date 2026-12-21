// A fee every visitor must pay per night (Bhutan's Sustainable Development Fee, data/SCHEMA.md
// `nightlyFeeUSD`) counts in the daily cost a budget search ranks by and in a trip's total.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { allDestinations, getDestinationById } from '../src/data.js';
import { planTrip } from '../src/engine/planner.js';
import { dailyPerPerson, exploreDestinations } from '../src/engine/search.js';
import type { BudgetTier } from '../src/types.js';

const dests = allDestinations();
const TIERS: BudgetTier[] = ['budget', 'mid', 'luxury'];

test('Thimphu carries Bhutan\'s nightly fee, and it is the only city that has one', () => {
  const thimphu = getDestinationById('thimphu');
  assert.ok(thimphu);
  assert.equal(thimphu.nightlyFeeUSD, 100);
  assert.deepEqual(dests.filter((d) => d.nightlyFeeUSD !== undefined).map((d) => d.id), ['thimphu']);
});

test('a budget search never ranks Thimphu below what the fee alone costs', () => {
  const thimphu = getDestinationById('thimphu')!;
  const fee = thimphu.nightlyFeeUSD!;
  for (const style of TIERS) {
    assert.ok(dailyPerPerson(thimphu, style) > fee, `${style}: ${dailyPerPerson(thimphu, style)}`);
    // Every city, cheapest first, as a budget search sees them.
    const all = exploreDestinations({ style, maxDailyUSD: 100_000, limit: 24 }, dests);
    const everyone = exploreDestinations({ style, limit: 24 }, dests);
    for (const r of [all, everyone]) {
      const t = r.results.find((x) => x.id === 'thimphu');
      if (t) assert.ok(t.dailyUSD > fee, `${style}: Thimphu at $${t.dailyUSD} a day`);
    }
    // A cap the fee alone breaks leaves Thimphu out.
    const capped = exploreDestinations({ style, maxDailyUSD: fee, limit: 24 }, dests);
    assert.ok(!capped.results.some((x) => x.id === 'thimphu'), `${style}: Thimphu under a $${fee} cap`);
  }
  // The cheapest cities in the budget tier: Thimphu is not among those whose whole day costs less than the fee.
  const cheap = dests.filter((d) => dailyPerPerson(d, 'budget') < fee).map((d) => d.id);
  assert.ok(cheap.length > 10, 'other cities still cost less than the fee a day');
  assert.ok(!cheap.includes('thimphu'));
});

test('a trip to Thimphu pays the fee for every traveller and night, in the stay', () => {
  const thimphu = getDestinationById('thimphu')!;
  const fee = thimphu.nightlyFeeUSD!;
  for (const style of TIERS) {
    const t = planTrip({ destinations: ['Thimphu'], days: 4, travelers: 3, style }, dests);
    const nights = 3;
    const rooms = 2;
    const tier = thimphu.dailyCostUSD[style];
    assert.equal(t.budget.breakdown.stay, tier.stay * nights * rooms + fee * nights * 3);
    assert.ok(t.budget.total >= fee * nights * 3, `${style}: total ${t.budget.total}`);
    assert.ok(t.budget.alternatives[style] === t.budget.total);
  }
  // On a route, the city before the last pays for every day it gets (one night each), the last one night fewer.
  const route = planTrip({ destinations: [{ query: 'Thimphu', days: 3 }, { query: 'Kathmandu', days: 3 }], travelers: 2, style: 'budget' }, dests);
  const before = planTrip({ destinations: [{ query: 'Thimphu', days: 3 }, { query: 'Kathmandu', days: 3 }], travelers: 2, style: 'budget' }, dests.map((d) => (d.id === 'thimphu' ? { ...d, nightlyFeeUSD: undefined } : d)));
  assert.equal(route.budget.total - before.budget.total, fee * 3 * 2);
  // A budget the room and meals fit but the fee does not is reported as over.
  const noFee = planTrip({ destinations: ['Thimphu'], days: 4, travelers: 1, style: 'budget' }, dests.map((d) => (d.id === 'thimphu' ? { ...d, nightlyFeeUSD: undefined } : d)));
  const over = planTrip({ destinations: ['Thimphu'], days: 4, travelers: 1, style: 'budget', budgetUSD: noFee.budget.total + fee }, dests);
  assert.equal(over.budget.fits, false);
});

test('no other city changes: without a fee the daily cost is the tier alone', () => {
  for (const d of dests) {
    if (d.nightlyFeeUSD) continue;
    for (const style of TIERS) {
      const c = d.dailyCostUSD[style];
      assert.equal(dailyPerPerson(d, style), c.stay / 2 + c.food + c.transport + c.activities);
    }
  }
});
