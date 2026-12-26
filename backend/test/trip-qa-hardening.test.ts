// QA hardening (round 39): adversarial inputs against the planning engine. Each test fails on the
// round-38 code: a city typed with its country ("Tokyo, Japan", "Washington, D.C.") was split on
// its comma and the country became a second city (or an error); an optimize_order list was split
// per item and its 8-city limit counted repeats; wrong-typed engine input and an invalid pace or
// style threw a TypeError instead of a PlanError; and startDate years 0-99 silently became 1900-1999,
// while a trip running past 9999 produced a malformed endDate ("+010000-02"). (The fit_budget
// drop-sights option is in trip-qa-fit.test.ts.)
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { allDestinations } from '../src/data.js';
import { bestMonths } from '../src/engine/bestmonths.js';
import { budgetBreakdown } from '../src/engine/budget.js';
import { checkPlannedTrip, checkTrip } from '../src/engine/checks.js';
import { collection } from '../src/engine/collection.js';
import { CompareError, compareTrips } from '../src/engine/compare.js';
import { fitBudget } from '../src/engine/fit.js';
import { optimizeOrder } from '../src/engine/order.js';
import { PlanError, planTrip } from '../src/engine/planner.js';
import { resolveDestination } from '../src/engine/search.js';
import type { Destination, PlannedStop, Trip } from '../src/types.js';

const dests = allDestinations();

const planError = (fn: () => unknown, re: RegExp): void => {
  try {
    fn();
  } catch (e) {
    assert.ok(e instanceof PlanError, `expected a PlanError, got ${(e as Error)?.name}: ${(e as Error)?.message}`);
    assert.match((e as Error).message, re);
    return;
  }
  assert.fail('expected a PlanError');
};

/** A one-city dataset for shapes the real data does not have. */
function syntheticCity(sights: Array<{ id: string; name: string; costUSD: number }>, closedDays?: number[]): Destination {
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
      ...(closedDays ? { closedDays } : {}),
      tags: [],
      blurb: 'A sight.',
    })),
    tips: ['Bring a notebook.'],
  };
}

test('free text "City, Country" stays one city: Tokyo, Japan is Tokyo, not Tokyo and Kyoto', () => {
  const cases: Array<[string, string[]]> = [
    ['Tokyo, Japan', ['tokyo']],
    ['Florence, Italy', ['florence']],
    ['New York, USA', ['new-york']],
    ['London, UK', ['london']],
    ['Washington, D.C.', ['washington-dc']],
    ['Port of Spain, Trinidad and Tobago', ['port-of-spain']],
    ['Trinidad and Tobago', ['port-of-spain']],
    ['Barcelna, Spain', ['barcelona']],
    ['Kyoto, Japan and Osaka, Japan', ['kyoto', 'osaka']],
    ['Tokyo, Japan; Kyoto, Japan', ['tokyo', 'kyoto']],
    ['Tokyo, Japan, Kyoto, Japan', ['tokyo', 'kyoto']],
    ['Florence, Italy and Rome', ['florence', 'rome']],
    ['New York, USA and Boston, USA', ['new-york', 'boston']],
    ['Washington, D.C. and New York', ['washington-dc', 'new-york']],
    ['Chicago, Illinois and Tokyo', ['chicago', 'tokyo']],
    // Round 40: a country with "and" whose name spans more than one word per side.
    ['Saint Vincent and the Grenadines and Tokyo', ['kingstown', 'tokyo']],
    ['Port of Spain, Trinidad and Tobago and Tokyo', ['port-of-spain', 'tokyo']],
  ];
  for (const [text, want] of cases) {
    const t = planTrip({ destinations: text, days: 4 }, dests);
    assert.deepEqual(t.cities.map((c) => c.id), want, `${text}: cities`);
    assert.ok(!t.warnings.some((w) => /is a country/.test(w)), `${text}: no country substitution: ${t.warnings.join(' | ')}`);
  }
  // Plain comma lists, "and" lists and list input work as before.
  assert.deepEqual(planTrip({ destinations: 'Tokyo, Kyoto and Osaka', days: 6 }, dests).cities.map((c) => c.id), ['tokyo', 'kyoto', 'osaka']);
  assert.deepEqual(planTrip({ destinations: 'Lisbon and Porto', days: 4 }, dests).cities.map((c) => c.id), ['lisbon', 'porto']);
  assert.deepEqual(planTrip({ destinations: ['Florence, Italy'], days: 3 }, dests).cities.map((c) => c.id), ['florence']);
  // A country on its own is still a country: alone with days it tours, beside a city it adds one.
  const tour = planTrip({ destinations: 'two weeks in Italy', days: 14 }, dests);
  assert.ok(tour.cities.length >= 2 && tour.cities.every((c) => c.country === 'Italy'));
  const both = planTrip({ destinations: 'Japan and Tokyo', days: 7 }, dests);
  assert.equal(both.cities.length, 2);
  assert.ok(both.cities.every((c) => c.country === 'Japan'));
  // A city the dataset does not have is still an error, never swapped for another city.
  for (const unknown of ['Sapporo, Japan', 'Bologna, Italy']) {
    assert.throws(
      () => planTrip({ destinations: unknown, days: 3 }, dests),
      (e: unknown) => e instanceof PlanError && /^Not in the TripCanvas dataset yet: /.test(e.message),
      unknown,
    );
  }
});

test('resolveDestination reads a country after a city, including aliases and a small typo', () => {
  const cases: Array<[string, string, string]> = [
    ['Tokyo, Japan', 'tokyo', 'exact'],
    ['New York, USA', 'new-york', 'exact'],
    ['London, UK', 'london', 'exact'],
    ['Port of Spain, Trinidad and Tobago', 'port-of-spain', 'exact'],
    ['Washington, D.C.', 'washington-dc', 'exact'],
    ['Santiago, Chile', 'santiago', 'exact'],
    ['Barcelna, Spain', 'barcelona', 'fuzzy'],
    ['Londn, England', 'london', 'fuzzy'],
  ];
  for (const [q, id, via] of cases) {
    const r = resolveDestination(q, dests);
    assert.equal(r.match?.id, id, `${q}: id`);
    assert.equal(r.via, via, `${q}: via`);
  }
  // Unknown places in a known country are never swapped for another city.
  for (const q of ['Sapporo, Japan', 'Bologna, Italy', 'Paris, Texas', 'Manchester, UK', 'Little Italy', 'New England']) {
    assert.equal(resolveDestination(q, dests).match, undefined, q);
  }
});

test('compare_trips, budget_breakdown, fit_budget and best_months see one Tokyo for "Tokyo, Japan"', () => {
  assert.deepEqual(compareTrips({ destinations: 'Tokyo, Japan', days: 4 }, { destinations: 'Kyoto, Japan', days: 3 }, dests).a.cities, ['Tokyo']);
  assert.deepEqual(budgetBreakdown({ destinations: 'Tokyo, Japan', days: 4 }, undefined, dests).byCity.map((c) => c.name), ['Tokyo']);
  assert.deepEqual(fitBudget({ destinations: 'Tokyo, Japan', days: 4, budgetUSD: 99999 }, dests).cities.map((c) => c.id), ['tokyo']);
  assert.deepEqual(bestMonths({ cities: 'Tokyo, Japan' }, dests).cities, [{ name: 'Tokyo', country: 'Japan' }]);
  assert.deepEqual(bestMonths({ cities: 'Washington, D.C.' }, dests).cities, [{ name: 'Washington, D.C.', country: 'United States' }]);
  // check_trip plans Tokyo only: its issues never mention Kyoto.
  const checked = checkTrip({ destinations: 'Tokyo, Japan', days: 4 }, dests);
  assert.ok(!checked.issues.some((i) => /Kyoto/.test(i.message)), JSON.stringify(checked.issues));
});

test('optimize_order keeps a list item whole and counts the 8-city limit on different cities', () => {
  const dc = optimizeOrder({ cities: ['Washington, D.C.', 'New York'] }, dests);
  assert.deepEqual(dc.bestOrder, ['New York', 'Washington, D.C.']);
  assert.equal(dc.notes, undefined);
  const text = optimizeOrder({ cities: 'Florence, Italy and Rome' }, dests);
  assert.deepEqual([...text.bestOrder].sort(), ['Florence', 'Rome']);
  assert.equal(text.notes, undefined);
  const japan = optimizeOrder({ cities: 'Kyoto, Japan and Osaka, Japan' }, dests);
  assert.deepEqual([...japan.bestOrder].sort(), ['Kyoto', 'Osaka']);
  assert.equal(japan.notes, undefined);

  // The 8-city limit is on different cities: a repeat does not count twice.
  planError(() => optimizeOrder({ cities: Array(9).fill('Lisbon') }, dests), /^At least 2 different cities are needed/);
  const eight = ['Lisbon', 'Porto', 'Madrid', 'Seville', 'Rome', 'Florence', 'Venice', 'Paris'];
  const withDup = optimizeOrder({ cities: [...eight, 'Lisbon'] }, dests);
  assert.equal(withDup.bestOrder.length, 8);
  assert.deepEqual(withDup.notes, ['Lisbon was listed twice; kept it once.']);
  // Nine different cities are still refused with the same message.
  planError(() => optimizeOrder({ cities: [...eight, 'Athens'] }, dests), /^Too many cities: .*got 9\./);
});

test('collection free text keeps "City, Country" and "Washington, D.C." whole', () => {
  const florence = collection({ cities: 'Florence, Italy', limit: 50 }, dests);
  assert.deepEqual(florence.query.cities, ['Florence']);
  assert.equal(florence.notes, undefined);
  assert.ok(florence.sights.every((s) => s.city === 'Florence'));
  assert.equal(florence.total, dests.find((d) => d.id === 'florence')!.pois.length);
  const dc = collection({ cities: 'Washington, D.C.', limit: 50 }, dests);
  assert.deepEqual(dc.query.cities, ['Washington, D.C.']);
  assert.equal(dc.total, dests.find((d) => d.id === 'washington-dc')!.pois.length);
  const japan = collection({ cities: 'Kyoto, Japan and Osaka, Japan', limit: 5 }, dests);
  assert.deepEqual(japan.query.cities, ['Kyoto', 'Osaka']);
  // A list is still one city per item, and a country on its own is still its best-covered city.
  assert.deepEqual(collection({ cities: ['Italy'], limit: 1 }, dests).query.cities, ['Rome']);
});

test('odd engine inputs are PlanErrors or ignored, never a TypeError', () => {
  planError(() => planTrip({ destinations: 'Lisbon', pace: 'bogus' as never }, dests), /^pace must be one of relaxed, balanced, packed\.$/);
  planError(() => planTrip({ destinations: 'Lisbon', style: 'free' as never }, dests), /^style must be one of budget, mid, luxury\.$/);
  planError(() => checkTrip({ destinations: 'Lisbon', pace: 'fast' as never }, dests), /^pace must be one of relaxed, balanced, packed\.$/);

  // Blank, null, non-string and query-less destination items are ignored, not a crash.
  for (const bad of [[], [''], ['   '], [null], [42], [{ query: 42 }], [{ query: '  ' }], null, undefined, 42, {}]) {
    planError(() => planTrip({ destinations: bad as never }, dests), /^Give at least one destination\.$/);
  }
  assert.deepEqual(planTrip({ destinations: ['Lisbon', '  ', null] as never, days: 3 }, dests).cities.map((c) => c.id), ['lisbon']);

  // interests of the wrong type are ignored; non-string items are dropped.
  assert.deepEqual(planTrip({ destinations: ['Lisbon'], days: 3, interests: 42 as never }, dests).request.interests, []);
  assert.deepEqual(planTrip({ destinations: ['Lisbon'], days: 3, interests: [42, 'food'] as never }, dests).request.interests, ['food']);

  // A non-string startDate is not a date.
  assert.equal(planTrip({ destinations: ['Lisbon'], days: 2, startDate: 20270412 as never }, dests).startDate, undefined);

  // compare_trips names the side for a bad style instead of crashing.
  assert.throws(
    () => compareTrips({ destinations: ['Lisbon'] }, { destinations: ['Porto'], style: 'free' as never }, dests),
    (e: unknown) => e instanceof CompareError && e.side === 'b' && /^Trip B: style must be one of budget, mid, luxury\.$/.test(e.message),
  );
});

test('years 0-99 and trip dates past 9999 never become a wrong or malformed date', () => {
  // Date.UTC reads years 0-99 as 1900-1999: 0050-06-15 must not silently become 15 June 1950.
  for (const startDate of ['0000-01-01', '0050-06-15', '0099-12-31']) {
    const t = planTrip({ destinations: ['Lisbon'], days: 2, startDate }, dests);
    assert.equal(t.startDate, undefined, `${startDate}: startDate`);
    assert.equal(t.endDate, undefined, `${startDate}: endDate`);
    assert.ok(t.days.every((d) => d.date === undefined), `${startDate}: no day dates`);
    assert.equal(t.request.startDate, undefined, `${startDate}: echoed request has no startDate`);
  }
  // Real four-digit years still date the trip.
  const dated = planTrip({ destinations: ['Lisbon'], days: 2, startDate: '0999-12-31' }, dests);
  assert.equal(dated.startDate, '0999-12-31');
  assert.equal(dated.endDate, '1000-01-01');
  assert.deepEqual(dated.days.map((d) => d.date), ['0999-12-31', '1000-01-01']);

  // A trip that would end in year 10000 is planned undated instead of giving a malformed endDate.
  const overflow = planTrip({ destinations: ['Lisbon'], days: 60, startDate: '9999-12-31' }, dests);
  assert.equal(overflow.startDate, undefined);
  assert.equal(overflow.endDate, undefined);
  assert.ok(overflow.days.every((d) => d.date === undefined));
  assert.equal(overflow.request.startDate, undefined);
  assert.ok(!JSON.stringify(overflow).includes('+010000'));

  // The last dates that fit in four digits still work.
  const edge = planTrip({ destinations: ['Lisbon'], days: 2, startDate: '9999-12-30' }, dests);
  assert.equal(edge.endDate, '9999-12-31');
  assert.deepEqual(edge.days.map((d) => d.date), ['9999-12-30', '9999-12-31']);
  assert.equal(planTrip({ destinations: ['Lisbon'], days: 60, startDate: '9998-12-31' }, dests).endDate, '9999-02-28');

  // check_trip must not read '0050-06-15' as 1950-06-15, which was a Thursday: the real year 50 date
  // was a Wednesday, so a Thursday-closed sight is not reported.
  const city = syntheticCity([{ id: 'fitville-thursday', name: 'Thursday Closed', costUSD: 0 }], [4]);
  const poi = city.pois[0];
  const stop: PlannedStop = {
    poiId: poi.id,
    name: poi.name,
    category: poi.category,
    lat: poi.lat,
    lon: poi.lon,
    slot: 'morning',
    start: '09:00',
    end: '10:00',
    durationHours: 1,
    costUSD: 0,
    blurb: poi.blurb,
  };
  const trip = {
    kind: 'trip',
    title: 'Fitville',
    totalDays: 1,
    travelers: 2,
    pace: 'balanced',
    cities: [],
    legs: [],
    days: [{ day: 1, date: '0050-06-15', destinationId: 'fitville', city: 'Fitville', title: 'Fitville', stops: [stop], walkKm: 0, costUSD: 0 }],
    budget: { tier: 'mid', currency: 'USD', travelers: 2, total: 0, perPerson: 0, perPersonPerDay: 0, breakdown: { stay: 0, food: 0, localTransport: 0, activities: 0, intercity: 0 }, byCity: [], alternatives: { budget: 0, mid: 0, luxury: 0 } },
    totals: { distanceKm: 0, co2Kg: 0, stops: 1, walkKm: 0 },
    tips: [],
    warnings: [],
    request: { destinations: [{ query: 'fitville' }], travelers: 2, pace: 'balanced', interests: [], optimizeRoute: false, excludePois: [] },
  } as unknown as Trip;
  const checked = checkPlannedTrip(trip, [city]);
  assert.ok(!checked.issues.some((i) => i.code === 'closed-sight'), JSON.stringify(checked.issues));
  // A date that really is a Thursday (2027-06-17) is still reported.
  trip.days[0].date = '2027-06-17';
  assert.ok(checkPlannedTrip(trip, [city]).issues.some((i) => i.code === 'closed-sight'));
});
