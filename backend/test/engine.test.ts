import assert from 'node:assert/strict';
import { test } from 'node:test';
import { allDestinations } from '../src/data.js';
import { haversineKm } from '../src/engine/geo.js';
import { PlanError, planTrip } from '../src/engine/planner.js';
import { exploreDestinations, levenshtein, norm, resolveDestination, typoDistance } from '../src/engine/search.js';

const dests = allDestinations();

test('dataset loads with unique ids', () => {
  assert.ok(dests.length >= 8);
  assert.equal(new Set(dests.map((d) => d.id)).size, dests.length);
});

test('haversine: Tokyo to Kyoto is roughly 365 km', () => {
  const tokyo = dests.find((d) => d.id === 'tokyo')!;
  const kyoto = dests.find((d) => d.id === 'kyoto')!;
  const km = haversineKm(tokyo, kyoto);
  assert.ok(km > 330 && km < 400, `got ${km}`);
});

test('norm and levenshtein', () => {
  assert.equal(norm('  Kyoto, Japan '), 'kyoto japan');
  assert.equal(levenshtein('kitten', 'sitting'), 3);
});

test('resolveDestination handles ids, country suffixes and unknowns', () => {
  assert.equal(resolveDestination('osaka', dests).match?.id, 'osaka');
  assert.equal(resolveDestination('Kyoto, Japan', dests).match?.id, 'kyoto');
  assert.equal(resolveDestination('Hong Kong', dests).match?.id, 'hong-kong');
  assert.equal(resolveDestination('a week in tokyo', dests).match?.id, 'tokyo');
  assert.equal(resolveDestination('zzzzzzzz', dests).match, undefined);
});

test('planTrip: multi-city trip is consistent', () => {
  const trip = planTrip({ destinations: ['Tokyo', 'Kyoto', 'Osaka'], days: 7, travelers: 2, startDate: '2027-04-05' });
  assert.equal(trip.totalDays, 7);
  assert.equal(trip.days.length, 7);
  assert.equal(trip.cities.length, 3);
  assert.equal(trip.legs.length, 2);
  assert.equal(trip.cities[0].id, 'tokyo');
  assert.equal(trip.startDate, '2027-04-05');
  assert.equal(trip.endDate, '2027-04-11');
  assert.equal(trip.cities.reduce((n, c) => n + c.days, 0), 7);

  const ids = trip.days.flatMap((d) => d.stops.map((s) => s.poiId));
  assert.equal(new Set(ids).size, ids.length, 'no sight is scheduled twice');

  for (const d of trip.days) {
    for (let i = 1; i < d.stops.length; i++) {
      assert.ok(d.stops[i].start >= d.stops[i - 1].end, `day ${d.day}: stops overlap`);
    }
  }

  const b = trip.budget;
  assert.equal(b.tier, 'mid');
  assert.ok(b.total > 0);
  assert.equal(b.total, Object.values(b.breakdown).reduce((a, x) => a + x, 0));
  assert.ok(b.alternatives.budget < b.alternatives.mid && b.alternatives.mid < b.alternatives.luxury);
});

test('planTrip: budget picks the best tier that fits', () => {
  const tight = planTrip({ destinations: ['Tokyo'], days: 4, budgetUSD: 50 });
  assert.equal(tight.budget.tier, 'budget');
  assert.equal(tight.budget.fits, false);
  const rich = planTrip({ destinations: ['Tokyo'], days: 4, budgetUSD: 1_000_000 });
  assert.equal(rich.budget.tier, 'luxury');
  assert.equal(rich.budget.fits, true);
});

test('planTrip: re-planning from the echoed request is stable', () => {
  const a = planTrip({ destinations: ['Osaka', 'Tokyo', 'Kyoto'], days: 8 });
  const b = planTrip(a.request);
  assert.deepEqual(b.cities.map((c) => [c.id, c.days]), a.cities.map((c) => [c.id, c.days]));
  assert.equal(b.budget.total, a.budget.total);
});

test('planTrip: excludePois and pace are respected', () => {
  const base = planTrip({ destinations: ['Kyoto'], days: 2, pace: 'relaxed' });
  const first = base.days[0].stops[0].poiId;
  const again = planTrip({ destinations: ['Kyoto'], days: 2, pace: 'relaxed', excludePois: [first] });
  assert.ok(!again.days.some((d) => d.stops.some((s) => s.poiId === first)));
  for (const d of base.days) assert.ok(d.stops.length <= 3);
});

test('planTrip: unknown destination throws a PlanError', () => {
  assert.throws(() => planTrip({ destinations: ['Atlantis'] }), PlanError);
  assert.throws(() => planTrip({ destinations: [] }), PlanError);
});

test('exploreDestinations: filters and sorts', () => {
  const r = exploreDestinations({ month: 4, interests: ['food'], limit: 5 }, dests);
  assert.ok(r.results.length > 0 && r.results.length <= 5);
  for (let i = 1; i < r.results.length; i++) assert.ok(r.results[i - 1].score >= r.results[i].score);
  const capped = exploreDestinations({ maxDailyUSD: 60, style: 'budget' }, dests);
  for (const x of capped.results) assert.ok(x.dailyUSD <= 60);
  const oceania = exploreDestinations({ region: 'oceania', limit: 24 }, dests);
  assert.ok(oceania.results.length >= 2);
  assert.ok(oceania.results.every((x) => x.region === 'oceania'));
  assert.equal(oceania.query.limit, 24);
  const none = exploreDestinations({ region: 'middle-east', maxDailyUSD: 1 }, dests);
  assert.equal(none.results.length, 0);
});

test('country names and everyday interest words resolve', () => {
  // A country name is not a typo for a similar city name.
  assert.equal(resolveDestination('Vietnam', dests).match?.country, 'Vietnam');
  for (const country of new Set(dests.map((d) => d.country))) {
    assert.equal(resolveDestination(country, dests).match?.country, country, `${country} should resolve to one of its cities`);
  }
  assert.equal(resolveDestination('USA', dests).match?.id, 'new-york');
  assert.equal(resolveDestination('UK', dests).match?.id, 'london');
  assert.equal(resolveDestination('Scotland', dests).match?.id, 'edinburgh');
  assert.equal(resolveDestination('Holland', dests).match?.id, 'amsterdam');
  assert.equal(resolveDestination('two weeks in Italy', dests).match?.country, 'Italy');
  assert.equal(resolveDestination('two weeks in Italy', dests).via, 'country');
  // City names still win over the country fallback.
  assert.equal(resolveDestination('Vienna', dests).match?.id, 'vienna');
  assert.equal(resolveDestination('Barcelna', dests).match?.id, 'barcelona');

  const r = exploreDestinations({ interests: 'Beaches, night life and kids' }, dests);
  assert.deepEqual(r.query.interests, ['beach', 'nightlife', 'family']);
  assert.ok(r.results[0].score > 0, 'everyday words should match real tags');
});

test('an unknown place in a known country is not swapped for another city', () => {
  for (const q of ['Bologna, Italy', 'New England', 'Little Italy', 'Sapporo Japan']) {
    const r = resolveDestination(q, dests);
    assert.equal(r.match, undefined, `${q} resolved to ${r.match?.id}`);
    assert.ok(r.suggestions.length > 0, `${q} should suggest that country's cities`);
  }
  assert.ok(resolveDestination('Bologna, Italy', dests).suggestions.includes('Rome'));
  assert.throws(() => planTrip({ destinations: ['Bologna, Italy'], days: 3 }), PlanError);
  // Filler around a country is still fine, and so is a known city with its country.
  for (const q of ['two weeks in Italy', 'Japan trip', '10 days in Spain', 'a week in the USA']) {
    assert.equal(resolveDestination(q, dests).via, 'country', q);
  }
  assert.equal(resolveDestination('Florence, Italy', dests).match?.id, 'florence');
});

test('Switzerland is covered: its cities, their local names and its country search resolve', () => {
  // Until 2026-12-22 'Zurich' resolved to nothing (it was a place the dataset lacked, below).
  const cases: [string, string][] = [
    ['Zurich', 'zurich'], ['Zürich', 'zurich'], ['Luzern', 'lucerne'], ['Berne', 'bern'],
    ['Jungfraujoch', 'interlaken'], ['Genève', 'geneva'], ['Genf', 'geneva'],
    ['Basel', 'basel'], ['Basle', 'basel'], ['Bâle', 'basel'], ['Lausanne', 'lausanne'],
    ['Lugano', 'lugano'], ['Zermatt', 'zermatt'],
  ];
  for (const [q, id] of cases) assert.equal(resolveDestination(q, dests).match?.id, id, q);
  const ch = resolveDestination('Switzerland', dests);
  assert.equal(ch.via, 'country');
  // The country's cities, most sights first (Interlaken leads on its longer ideal stay), four at most.
  assert.equal(ch.match?.countryCode, 'CH');
  assert.equal(ch.suggestions.length, 4);
  for (const name of ch.suggestions) assert.ok(['Basel', 'Bern', 'Geneva', 'Interlaken', 'Lausanne', 'Lucerne', 'Lugano', 'Zermatt', 'Zurich'].includes(name), name);
});

test('real places the dataset lacks are not read as typos of covered cities', () => {
  for (const q of ['Siena', 'Sienna', 'Paros', 'Bologna', 'Salzburg', 'Kobe', 'Ibiza', 'Braga', 'Gdansk', 'Chinatown', 'Xian', 'Yangon', 'Udaipur']) {
    const r = resolveDestination(q, dests);
    assert.equal(r.match, undefined, `${q} resolved to ${r.match?.id} via ${r.via}`);
  }
  // Genuine slips still resolve, including swapped letters and near-complete names.
  assert.equal(typoDistance('prauge', 'prague'), 1);
  const typos: [string, string][] = [
    ['Barcelna', 'Barcelona'],
    ['Prauge', 'Prague'],
    ['New Yrok', 'New York'],
    ['Buenos Aries', 'Buenos Aires'],
    ['Sydny', 'Sydney'],
    ['Capetown', 'Cape Town'],
    ['Bankok', 'Bangkok'],
    ['Singapor', 'Singapore'],
    ['Edinburg', 'Edinburgh'],
  ];
  for (const [q, name] of typos) assert.equal(resolveDestination(q, dests).match?.name, name, q);
});

test('explore says when an interest matched nothing', () => {
  const r = exploreDestinations({ interests: 'food, quidditch' }, dests);
  assert.ok(r.notes?.some((n) => n.includes('"quidditch"')), JSON.stringify(r.notes));
  assert.equal(exploreDestinations({ interests: 'food, museums' }, dests).notes, undefined);
  assert.equal(exploreDestinations({}, dests).notes, undefined);
});

test('explore names bad weather when it demotes an out-of-season month', () => {
  for (const month of [1, 4, 7, 10]) {
    const r = exploreDestinations({ month, limit: 24 }, dests);
    for (const x of r.results) {
      if (x.inSeason !== false) continue;
      const w = x.weather!;
      const wet = w.rainyDays >= 15;
      const harsh = w.avgHighC >= 36 || w.avgHighC <= 3;
      if (wet || harsh) assert.ok(x.reasons.some((s) => /wet season|Very hot|Cold in/.test(s)), `${x.id} in month ${month} lacks a weather reason`);
    }
  }
});

test('a very long destination is turned down quickly (no edit-distance table per name)', () => {
  // The length gap bounds the distance; past the cap the exact value is not needed.
  assert.equal(typoDistance('prauge', 'prague', 0), 1);
  assert.equal(typoDistance('x'.repeat(50), 'paris', 3), 45);
  assert.equal(typoDistance('x'.repeat(50), 'paris'), 50);
  // 60 000 characters took about 3 s each before (one 90 kB request held the HTTP server for
  // 5.6 s); now a few milliseconds.
  // CPU time, not wall-clock: a busy machine makes the process wait for a core without the work
  // growing, and the wall-clock version flaked under load. 300 ms of CPU still fails the old 3 s code.
  const cpuMs = (f: () => void): number => {
    const t0 = process.cpuUsage();
    f();
    const d = process.cpuUsage(t0);
    return (d.user + d.system) / 1000;
  };
  for (const q of ['x'.repeat(60_000), 'Tokyoo'.repeat(10_000), `two weeks in ${'z'.repeat(60_000)}`]) {
    let r: ReturnType<typeof resolveDestination> | undefined;
    const ms = cpuMs(() => {
      r = resolveDestination(q, dests);
    });
    assert.equal(r!.match, undefined);
    assert.ok(ms < 300, `resolving a ${q.length}-character query took ${ms.toFixed(0)} ms of CPU`);
  }
  const ms = cpuMs(() => assert.throws(() => planTrip({ destinations: ['y'.repeat(60_000), 'Kyoto'] }), PlanError));
  assert.ok(ms < 300, `${ms.toFixed(0)} ms of CPU`);
});
