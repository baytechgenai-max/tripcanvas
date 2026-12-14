import assert from 'node:assert/strict';
import { test } from 'node:test';
import { allDestinations, getDestinationById } from '../src/data.js';
import { haversineKm } from '../src/engine/geo.js';
import { planTrip } from '../src/engine/planner.js';
import { resolveDestination } from '../src/engine/search.js';

const dests = allDestinations();

test('over-budget hint names the best tier that still fits', () => {
  const probe = planTrip({ destinations: ['Tokyo', 'Kyoto', 'Osaka'], days: 8 });
  const { mid, luxury } = probe.budget.alternatives;
  // A budget between mid and luxury: mid fits, luxury does not.
  const limit = Math.round((mid + luxury) / 2);
  const t = planTrip({ destinations: ['Tokyo', 'Kyoto', 'Osaka'], days: 8, style: 'luxury', budgetUSD: limit });
  assert.equal(t.budget.fits, false);
  const hint = t.warnings.find((w) => w.includes('over budget'));
  assert.ok(hint, 'expected an over-budget warning');
  assert.ok(hint.includes('the mid tier fits'), hint);
});

test('typos and country names resolve with a note', () => {
  assert.equal(resolveDestination('Barcelna', dests).match?.id, 'barcelona');
  const r = resolveDestination('Japan', dests);
  assert.equal(r.via, 'country');
  assert.equal(r.match?.country, 'Japan');
  const t = planTrip({ destinations: ['Japan'], days: 3 });
  assert.ok(t.warnings.some((w) => w.includes('is a country')));
});

test('rail corridors use the train, long hops fly, and routes are untangled', () => {
  const iberia = planTrip({ destinations: ['Lisbon', 'Porto', 'Madrid', 'Seville'], days: 12, optimizeRoute: false });
  // Porto-Madrid has no direct train (about 7 h on the rails via Vigo), so it flies with the train as the alternative.
  assert.deepEqual(iberia.legs.map((l) => l.mode), ['train', 'flight', 'train']);
  assert.equal(iberia.legs[1].alternatives?.[0]?.mode, 'train');
  const pacific = planTrip({ destinations: ['Melbourne', 'Sydney', 'Auckland'], days: 11 });
  assert.ok(pacific.legs.every((l) => l.mode === 'flight'));
  const central = planTrip({ destinations: ['Munich', 'Vienna', 'Prague', 'Budapest'], days: 12 });
  assert.deepEqual(central.cities.map((c) => c.id), ['munich', 'prague', 'vienna', 'budapest']);
  assert.ok(central.warnings.some((w) => w.includes('Reordered stops')));
  assert.equal(planTrip({ destinations: 'Lisbon and Porto', days: 6 }).cities.length, 2);
});

test('a lone short sight in town borrows a neighbour from a fuller day', () => {
  for (const [id, days] of [['munich', 3], ['fez', 3], ['bali', 7]] as const) {
    const t = planTrip({ destinations: [id], days, pace: 'packed' });
    // No day is left with one short sight in town. A day trip on its own is fine: since the
    // 12-15 data pass moved Bou Inania onto its Wikipedia point, Fez's third day is Volubilis.
    for (const d of t.days) {
      if (d.stops.length !== 1) continue;
      const dest = getDestinationById(id)!;
      const poi = dest.pois.find((p) => p.id === d.stops[0].poiId)!;
      const dayTrip = poi.durationHours >= 4 || haversineKm(dest, poi) > 15;
      assert.ok(dayTrip, `${id}: a day has only ${poi.id}`);
    }
    const ids = t.days.flatMap((d) => d.stops.map((s) => s.poiId));
    assert.equal(new Set(ids).size, ids.length, `${id}: a sight is scheduled twice`);
  }
});

test('tips scale with the number of cities', () => {
  const one = planTrip({ destinations: ['Lisbon'], days: 3 });
  assert.ok(one.tips.length >= 2 && one.tips.every((t) => !t.startsWith('Lisbon:')));
  const three = planTrip({ destinations: ['Tokyo', 'Kyoto', 'Osaka'], days: 8 });
  assert.equal(three.tips.length, 6);
  assert.ok(three.tips.some((t) => t.startsWith('Osaka:')));
  const six = planTrip({ destinations: ['Lisbon', 'Porto', 'Madrid', 'Seville', 'Barcelona', 'Paris'], days: 18 });
  assert.equal(six.tips.length, 6);
  assert.ok(six.tips.some((t) => t.startsWith('Paris:')), 'every city on a long route gets a tip');
});

test('everyday interest words steer the itinerary', () => {
  const t = planTrip({ destinations: ['Kyoto'], days: 2, interests: 'Temples, museums and kids' });
  assert.deepEqual(t.request.interests, ['temple', 'museum', 'family']);
  const plain = planTrip({ destinations: ['Kyoto'], days: 2 });
  const temples = (x: typeof t): number => x.days.flatMap((d) => d.stops).filter((s) => s.category === 'temple').length;
  assert.ok(temples(t) >= temples(plain), 'asking for temples should not plan fewer of them');
  // Re-planning from the echoed request keeps the same interests.
  assert.deepEqual(planTrip(t.request).request.interests, t.request.interests);
});

test('an interest that matches nothing is reported, not dropped silently', () => {
  const t = planTrip({ destinations: ['Rome'], days: 2, interests: 'food, quidditch' });
  assert.ok(t.warnings.some((w) => w.includes('"quidditch"') && w.includes('not used')), t.warnings.join(' | '));
  const fine = planTrip({ destinations: ['Rome'], days: 2, interests: 'food, museums' });
  assert.ok(!fine.warnings.some((w) => w.includes('not used')), fine.warnings.join(' | '));
});

test('a country with days to spare becomes a tour, and never repeats a named city', () => {
  const countryOf = (id: string): string | undefined => dests.find((d) => d.id === id)?.country;
  const tour = planTrip({ destinations: 'two weeks in Italy', days: 14 });
  assert.ok(tour.cities.length >= 2, `only ${tour.cities.map((c) => c.id).join(', ')}`);
  assert.ok(tour.cities.every((c) => countryOf(c.id) === 'Italy'));
  assert.equal(tour.totalDays, 14);
  assert.ok(tour.warnings.some((w) => w.startsWith('Italy is a country, so the plan covers')), tour.warnings.join(' | '));
  // Too few days for a second city: one city, as before.
  assert.equal(planTrip({ destinations: ['Japan'], days: 3 }).cities.length, 1);
  // A country beside one of its own cities adds another city instead of collapsing into it.
  const both = planTrip({ destinations: ['Japan', 'Tokyo'], days: 7 });
  assert.equal(both.cities.length, 2);
  assert.ok(both.cities.some((c) => c.id === 'tokyo'));
  assert.ok(both.cities.every((c) => countryOf(c.id) === 'Japan'));
  assert.ok(!both.warnings.some((w) => w.includes('listed twice')), both.warnings.join(' | '));
  // Re-planning from the echoed request gives the same route without country notes.
  const again = planTrip(tour.request);
  assert.deepEqual(again.cities.map((c) => [c.id, c.days]), tour.cities.map((c) => [c.id, c.days]));
  assert.ok(!again.warnings.some((w) => w.includes('is a country')));
});

test('travelMode "train" takes the train where one exists and keeps the flight as the alternative', () => {
  const route = ['Madrid', 'Paris', 'Rome'];
  const auto = planTrip({ destinations: route, days: 10 });
  const rail = planTrip({ destinations: route, days: 10, travelMode: 'train' });
  assert.equal(rail.request.travelMode, 'train');
  assert.equal(rail.cities.length, auto.cities.length);
  assert.equal(rail.totalDays, auto.totalDays);
  // Madrid-Paris and Paris-Rome are flown on auto (over 700 km within Europe); by rail they take the train.
  assert.deepEqual(auto.legs.map((l) => l.mode), ['flight', 'flight']);
  assert.deepEqual(rail.legs.map((l) => l.mode), ['train', 'train']);
  for (const l of rail.legs) {
    assert.equal(l.alternatives?.[0]?.mode, 'flight', `${l.from}-${l.to} lost its flight alternative`);
    assert.ok(l.co2Kg < auto.legs.find((a) => a.fromId === l.fromId)!.co2Kg, 'the train emits less');
  }
  // Europe's rail passes all price as one booking: the intercity split matches the legs.
  const intercity = rail.legs.reduce((n, l) => n + l.costUSD, 0) * rail.travelers;
  assert.ok(Math.abs(intercity - rail.budget.breakdown.intercity) <= rail.legs.length, `legs ${intercity} vs breakdown ${rail.budget.breakdown.intercity}`);
  // A short hop that is already a train, and a route with no rail option, are unchanged.
  const japan = planTrip({ destinations: ['Tokyo', 'Kyoto'], days: 5, travelMode: 'train' });
  assert.equal(japan.legs[0].mode, 'train');
  const pacific = planTrip({ destinations: ['Sydney', 'Auckland'], days: 5, travelMode: 'train' });
  assert.equal(pacific.legs[0].mode, 'flight');
  assert.equal(pacific.legs[0].alternatives, undefined);
});

test('free-text lists are accepted as a convenience', () => {
  const t = planTrip({ destinations: 'Tokyo, Kyoto and Osaka', days: 7, interests: 'food & history' });
  assert.deepEqual(t.cities.map((c) => c.id), ['tokyo', 'kyoto', 'osaka']);
  assert.deepEqual(t.request.interests, ['food', 'history']);
  const single = planTrip({ destinations: 'Rome', days: 2 });
  assert.equal(single.cities.length, 1);
});

test('a duplicated city is kept once', () => {
  const t = planTrip({ destinations: ['Paris', 'paris, France', 'Rome'], days: 6 });
  assert.deepEqual(t.cities.map((c) => c.id), ['paris', 'rome']);
  assert.ok(t.warnings.some((w) => w.includes('listed twice')));
});

test('arrival days start after the journey and travel is attached to them', () => {
  const t = planTrip({ destinations: ['Tokyo', 'Kyoto'], days: 6 });
  const arrival = t.days.find((d) => d.travel);
  assert.ok(arrival);
  assert.equal(arrival.city, 'Kyoto');
  assert.equal(arrival.travel!.mode, 'train');
  if (arrival.stops.length) assert.ok(arrival.stops[0].start >= '10:00', arrival.stops[0].start);
});

test('clamped inputs are reported, not applied silently', () => {
  const t = planTrip({ destinations: ['Rome'], days: 2, travelers: 0 });
  assert.equal(t.travelers, 1);
  assert.ok(t.warnings.some((w) => w.includes('Travelers')));
  const days = planTrip({ destinations: ['Rome'], days: 99 });
  assert.equal(days.totalDays, 60);
  assert.ok(days.warnings.some((w) => w.includes('Days')));
  const exact = planTrip({ destinations: ['Rome'], days: 3, travelers: 4 });
  assert.ok(!exact.warnings.some((w) => w.startsWith('Travelers') || w.startsWith('Days')));
});

test('start date drives dates, month and season notes', () => {
  const t = planTrip({ destinations: ['Kyoto'], days: 3, startDate: '2027-04-05' });
  assert.deepEqual(t.days.map((d) => d.date), ['2027-04-05', '2027-04-06', '2027-04-07']);
  assert.equal(t.cities[0].weather?.month, 4);
  assert.equal(typeof t.cities[0].inSeason, 'boolean');
  const bad = planTrip({ destinations: ['Kyoto'], days: 3, startDate: 'next week' });
  assert.equal(bad.startDate, undefined);
});
