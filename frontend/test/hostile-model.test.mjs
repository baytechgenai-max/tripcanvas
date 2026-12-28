// Hostile and malformed `structuredContent` against the view (round 3, 2026-12-12). The layouts
// read tool results as typed data; `readModel` (src/ui/model.ts) is the gate in front of them.
// Before it, all three layouts threw on a missing field or a null day and printed "$NaN" for a
// string amount. Checked here, in every layout:
//   - every real result passes the gate (no false rejections over 300 seeded plans and explores);
//   - seeded mutations of a real result are either turned away by the gate or render without
//     throwing and without NaN / undefined / [object in the text;
//   - markup and Markdown in every text field render as text: no element is created from it and
//     innerHTML is never touched;
//   - the DOM stays bounded: oversized results are turned away.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FakeElement } from './fake-dom.mjs';

const { themes } = await import('../src/ui/registry.ts');
const { describeLeg } = await import('../src/ui/legs.ts');
const { readModel } = await import('../src/ui/model.ts');
const { planTrip } = await import('../../backend/src/engine/planner.ts');
const { exploreDestinations } = await import('../../backend/src/engine/search.ts');
const { suggestTrip } = await import('../../backend/src/engine/suggest.ts');
const { compareTrips } = await import('../../backend/src/engine/compare.ts');
const { allDestinations } = await import('../../backend/src/data.ts');

const dests = allDestinations();

// Any HTML-parsing write fails the test outright (the view's no-innerHTML rule).
for (const prop of ['innerHTML', 'outerHTML']) {
  Object.defineProperty(FakeElement.prototype, prop, {
    configurable: true,
    get: () => '',
    set() {
      throw new Error(`${prop} was set`);
    },
  });
}
FakeElement.prototype.insertAdjacentHTML = () => {
  throw new Error('insertAdjacentHTML was called');
};

function rng(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const actions = (id) => ({
  plan() {},
  explore() {},
  replan() {},
  exportTrip() {},
  requestFullscreen() {},
  setTheme() {},
  focusCity() {},
  scrollTo() {},
  can: () => true,
  describeLeg,
  themes: themes.map(({ id: i, name, description }) => ({ id: i, name, description })),
  currentTheme: id,
});

/** Renders `model` in `theme`; returns the panel. Throws what the layout throws. */
function renderIn(theme, model) {
  const panel = new FakeElement('div');
  theme.render(panel, model, actions(theme.id));
  return panel;
}

const GARBAGE = /NaN|undefined|\[object|Infinity/;
const count = (panel) => [...panel.all()].length;

const sampleTrip = planTrip({ destinations: ['Edinburgh', 'Amsterdam', 'Kyoto'], days: 9, startDate: '2027-04-05', travelMode: 'train', budgetUSD: 2000 });
const sampleExplore = exploreDestinations({ month: 10, interests: ['food', 'nope'], maxDailyUSD: 200, limit: 24 }, dests);
const sampleSuggest = suggestTrip({ month: 4, days: 7, travellers: 2, budget: 2500, interests: ['food'] }, dests);
const sampleCompare = compareTrips(
  { destinations: ['Tokyo', 'Kyoto'], days: 6, startDate: '2027-04-12', interests: ['food'], mustSee: ['Fushimi Inari Taisha'] },
  { destinations: ['Lisbon', 'Porto'], days: 5, month: 5, travellers: 3, budgetUSD: 2500 },
);

test('every real plan, explore, suggest and compare result passes the gate', () => {
  const rand = rng(20261212);
  const int = (n) => Math.floor(rand() * n);
  const pick = (xs) => xs[int(xs.length)];
  for (let i = 0; i < 300; i++) {
    let t;
    try {
      t = planTrip({
        destinations: [...new Set(Array.from({ length: 1 + int(6) }, () => pick(dests).id))],
        days: rand() < 0.3 ? undefined : 1 + int(60),
        travelers: 1 + int(12),
        pace: pick(['relaxed', 'balanced', 'packed']),
        style: rand() < 0.5 ? pick(['budget', 'mid', 'luxury']) : undefined,
        budgetUSD: rand() < 0.4 ? 100 + int(20000) : undefined,
        interests: rand() < 0.5 ? ['food', 'history', 'nope'] : [],
        startDate: rand() < 0.5 ? `2027-0${1 + int(9)}-1${int(10)}` : undefined,
        travelMode: rand() < 0.4 ? 'train' : undefined,
      });
    } catch {
      continue; // a PlanError has no structured result
    }
    const m = readModel(JSON.parse(JSON.stringify(t)));
    assert.equal(m?.kind, 'trip', `plan ${i}: ${JSON.stringify(m?.error)}`);
    const x = exploreDestinations({ month: 1 + int(12), interests: rand() < 0.5 ? 'food, art' : undefined, limit: 1 + int(24), style: pick(['budget', 'mid', 'luxury']) }, dests);
    assert.equal(readModel(JSON.parse(JSON.stringify(x)))?.kind, 'explore', `explore ${i}`);
  }
  for (const args of [{ month: 4 }, { month: 10, days: 5, travellers: 3, budget: 2500, interests: ['food'] }, { month: 1, region: 'Japan', budget: 100 }]) {
    assert.equal(readModel(JSON.parse(JSON.stringify(suggestTrip(args, dests))))?.kind, 'suggest', JSON.stringify(args));
  }
  const pairs = [
    [{ destinations: ['Tokyo', 'Kyoto'], days: 6, startDate: '2027-04-12', interests: ['food'] }, { destinations: ['Lisbon', 'Porto'], days: 5, month: 5, travellers: 3, budgetUSD: 2500 }],
    [{ destinations: ['Hanoi'], days: 3, travellers: 4 }, { destinations: ['Paris', 'London', 'Edinburgh'], days: 9, travelMode: 'train', startDate: '2027-06-01', style: 'luxury' }],
    [{ destinations: ['Rome'], days: 3 }, { destinations: ['Rome'], days: 3, style: 'mid' }],
  ];
  for (const [a, b] of pairs) assert.equal(readModel(JSON.parse(JSON.stringify(compareTrips(a, b, dests))))?.kind, 'comparison', JSON.stringify([a, b]));
});

test('results that are not a trip, an explore list, a suggest list or a comparison are left alone', () => {
  for (const v of [undefined, null, 1, 'trip', [], {}, { kind: 'destination' }, { kind: 'export' }]) assert.equal(readModel(v), undefined);
});

test('malformed results are named, not thrown', () => {
  const cases = [
    [{ kind: 'trip' }, 'trip.id'],
    [{ ...sampleTrip, days: undefined }, 'trip.days'],
    [{ ...sampleTrip, days: [null] }, 'trip.days[0]'],
    [{ ...sampleTrip, budget: { ...sampleTrip.budget, total: 'lots' } }, 'trip.budget.total'],
    [{ ...sampleTrip, budget: { ...sampleTrip.budget, total: Number.NaN } }, 'trip.budget.total'],
    [{ ...sampleTrip, pace: 'sprint' }, 'trip.pace'],
    [{ kind: 'explore' }, 'explore.query'],
    [{ ...sampleExplore, results: [null] }, 'explore.results[0]'],
    [{ kind: 'suggest' }, 'suggest.query'],
    [{ ...sampleSuggest, destinations: [null] }, 'suggest.destinations[0]'],
    [{ kind: 'comparison' }, 'comparison.a'],
    [{ ...sampleCompare, a: { ...sampleCompare.a, budget: undefined } }, 'comparison.a.budget'],
    [{ ...sampleCompare, differences: { ...sampleCompare.differences, cheaperPerDay: 'c' } }, 'comparison.differences.cheaperPerDay'],
    // Dates are formatted with Intl (which throws on an invalid Date) and months with monthName
    // (which throws on a huge number): the gate names them instead of letting a layout throw.
    [{ ...sampleTrip, startDate: 'next week' }, 'trip.startDate'],
    [{ ...sampleTrip, endDate: '2027-13-45' }, 'trip.endDate'],
    [{ ...sampleTrip, days: [{ ...sampleTrip.days[0], date: '2027-02-30' }, ...sampleTrip.days.slice(1)] }, 'trip.days[0].date'],
    [{ ...sampleTrip, cities: [{ ...sampleTrip.cities[0], weather: { ...sampleTrip.cities[0].weather, month: 1e308 } }, ...sampleTrip.cities.slice(1)] }, 'trip.cities[0].weather.month'],
    [{ ...sampleTrip, cities: [{ ...sampleTrip.cities[0], weather: { ...sampleTrip.cities[0].weather, month: 13 } }, ...sampleTrip.cities.slice(1)] }, 'trip.cities[0].weather.month'],
  ];
  for (const [data, path] of cases) assert.deepEqual(readModel(data), { error: path });
});

test('the date gate takes every real calendar date the server writes and refuses impossible ones', () => {
  // planTrip writes dates with toISOString().slice(0, 10): leap days and the year edges are real.
  for (const d of ['2028-02-29', '0001-01-01', '9999-12-31']) {
    assert.ok(!('error' in readModel({ ...sampleTrip, startDate: d, endDate: d, days: [{ ...sampleTrip.days[0], date: d }, ...sampleTrip.days.slice(1)] })), `${d} should pass the gate`);
  }
  for (const d of ['2027-02-29', '2027-02-30', '2027-13-01', '2027-4-5', ' 2027-04-05 ', '2027-04-05T00:00:00Z', '10000-01-01']) {
    assert.equal(readModel({ ...sampleTrip, startDate: d }).error, 'trip.startDate', `${JSON.stringify(d)} is not a date the layout can format`);
  }
  // Every month the weather can carry (1-12, whole numbers) passes; monthName() throws on 1e308.
  for (let m = 1; m <= 12; m++) {
    const data = { ...sampleTrip, cities: [{ ...sampleTrip.cities[0], weather: { ...sampleTrip.cities[0].weather, month: m } }, ...sampleTrip.cities.slice(1)] };
    assert.ok(!('error' in readModel(data)), `month ${m} should pass the gate`);
  }
  for (const m of [0, 13, -1, 2.5, 1e308]) {
    const data = { ...sampleTrip, cities: [{ ...sampleTrip.cities[0], weather: { ...sampleTrip.cities[0].weather, month: m } }, ...sampleTrip.cities.slice(1)] };
    assert.equal(readModel(data).error, 'trip.cities[0].weather.month', `month ${m} should be turned away`);
  }
});

test('oversized results are turned away, so the DOM stays bounded', () => {
  const day = sampleTrip.days[1];
  assert.equal(readModel({ ...sampleTrip, days: Array.from({ length: 10_000 }, () => day) }).error, 'trip.days');
  assert.equal(readModel({ ...sampleExplore, results: Array.from({ length: 10_000 }, () => sampleExplore.results[0]) }).error, 'explore.results');
  assert.equal(readModel({ ...sampleSuggest, destinations: Array.from({ length: 10_000 }, () => sampleSuggest.destinations[0]) }).error, 'suggest.destinations');
  assert.equal(readModel({ ...sampleCompare, a: { ...sampleCompare.a, cities: Array.from({ length: 10_000 }, () => 'Rome') } }).error, 'comparison.a.cities');
  assert.equal(readModel({ ...sampleCompare, b: { ...sampleCompare.b, mustSee: Array.from({ length: 10_000 }, () => 'x') } }).error, 'comparison.b.mustSee');
  assert.equal(readModel({ ...sampleTrip, title: 'x'.repeat(1_000_000) }).error, 'trip.title');
  // The echoed must-see list a pin reads is bounded to the planner's 12 sights.
  assert.equal(readModel({ ...sampleTrip, request: { ...sampleTrip.request, mustSee: Array.from({ length: 13 }, () => 'x') } }).error, 'trip.request.mustSee');
  assert.ok(!('error' in readModel({ ...sampleTrip, request: { ...sampleTrip.request, mustSee: Array.from({ length: 12 }, () => 'x') } })), '12 must-see ids pass');
  // The largest real trip renders in a bounded number of elements in every layout.
  const big = planTrip({ destinations: dests.slice(0, 12).map((d) => d.id), days: 60, pace: 'packed' });
  for (const theme of themes) assert.ok(count(renderIn(theme, readModel(big))) < 6000, `${theme.id}: ${count(renderIn(theme, readModel(big)))} elements`);
});

/** Every path to a value inside `v` (objects and arrays), so a mutation can pick one. */
function paths(v, at = []) {
  if (typeof v !== 'object' || v === null) return [];
  return Object.keys(v).flatMap((k) => [[...at, k], ...paths(v[k], [...at, k])]);
}

for (const theme of themes) {
  test(`${theme.id}: 600 seeded mutations are turned away or render cleanly`, () => {
    const rand = rng(31 + theme.id.length);
    const int = (n) => Math.floor(rand() * n);
    const pick = (xs) => xs[int(xs.length)];
    const odd = [undefined, null, Number.NaN, -1, 1e308, '', 'x', '<b>', [], {}, [null], { length: 3 }, true];
    // (The string 'NaN' is left out: shown as given, it is text, not a broken number.)
    const sweep = (base, iterations) => {
      let rendered = 0;
      for (let i = 0; i < iterations; i++) {
        const mutated = structuredClone(base);
        const all = paths(mutated);
        for (let n = 1 + int(3); n > 0; n--) {
          const p = pick(all);
          let o = mutated;
          for (const k of p.slice(0, -1)) o = o?.[k];
          if (o && typeof o === 'object') {
            if (rand() < 0.3) delete o[p.at(-1)];
            else o[p.at(-1)] = pick(odd);
          }
        }
        const m = readModel(mutated);
        if (!m || 'error' in m) continue;
        rendered++;
        const panel = renderIn(theme, m);
        const text = panel.textContent;
        assert.ok(!GARBAGE.test(text), `${theme.id} mutation ${i}: ${text.match(/.{0,40}(NaN|undefined|\[object|Infinity).{0,20}/)?.[0]}`);
      }
      return rendered;
    };
    // A comparison is checked deeply (every field), so many mutations are turned away by the gate:
    // the mixed sweep keeps the four kinds in rotation and the second sweep exercises comparison
    // mutations on their own, with a lower bar for how many reach a layout.
    const rendered = [sampleTrip, sampleExplore, sampleSuggest, sampleCompare].reduce((n, base) => n + sweep(base, 150), 0);
    assert.ok(rendered > 20, `only ${rendered} mutations got past the gate, too few to tell anything`);
    const renderedCompare = sweep(sampleCompare, 400);
    assert.ok(renderedCompare > 5, `only ${renderedCompare} comparison mutations got past the gate`);
  });

  test(`${theme.id}: markup and Markdown in every text field render as text`, () => {
    const HOSTILE = '<img src=x onerror=alert(1)><script>alert(2)</script>[x](javascript:alert(3))\u202e';
    const poison = (v) =>
      typeof v === 'string' && !/^(\d{4}-\d\d-\d\d|\d\d:\d\d)$/.test(v) ? `${v}${HOSTILE}` : Array.isArray(v) ? v.map(poison) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, ['kind', 'pace', 'tier', 'mode', 'slot', 'style', 'travelMode', 'cheaperPerDay', 'cheaperTotal', 'moreTravel', 'moreSights', 'longer'].includes(k) ? x : poison(x)])) : v;
    for (const data of [poison(sampleTrip), poison(sampleExplore), poison(sampleSuggest), poison(sampleCompare)]) {
      const m = readModel(data);
      assert.ok(m && !('error' in m), JSON.stringify(m));
      const panel = renderIn(theme, m);
      const tags = new Set([...panel.all()].map((e) => e.tagName));
      for (const bad of ['IMG', 'SCRIPT', 'IFRAME', 'A', 'OBJECT', 'EMBED']) assert.ok(!tags.has(bad), `${theme.id}: a ${bad} element was created`);
      assert.ok(panel.textContent.includes('<img src=x onerror=alert(1)>'), `${theme.id}: the markup should show as text`);
      for (const e of panel.all()) for (const [k, v] of e.attrs) assert.ok(!/^on/i.test(k) && !(/^(href|src|action|formaction|xlink:href)$/i.test(k) && /javascript:/i.test(v)), `${theme.id}: attribute ${k}=${v}`);
    }
  });
}
