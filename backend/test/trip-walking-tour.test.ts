// Walking tour (round 39): `walking_tour` builds a loop from a city's centre over that city's own
// sights: from the current point, the nearest unvisited sight whose leg out, typical visit time
// and walk back to the centre still fit the hours budget (default 3). Distances are straight-line
// (haversine) from the shipped coordinates at 5 km/h; every leg, the return leg, the totals and
// the sights left out (no time, over the 8-sight cap, or unusable coordinates) are reported.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { allDestinations } from '../src/data.js';
import { haversineKm, round } from '../src/engine/geo.js';
import { PlanError } from '../src/engine/planner.js';
import { DISCLAIMER } from '../src/engine/provenance.js';
import {
  WALK_DEFAULT_HOURS,
  WALK_MAX_HOURS,
  WALK_MAX_SIGHTS,
  WALK_MIN_HOURS,
  WALK_NOTE,
  WALK_SPEED_KMH,
  walkingTour,
  walkingTourSummary,
} from '../src/engine/walk.js';
import { createServer } from '../src/server.js';
import type { Destination, Poi, WalkingTourResult } from '../src/types.js';

const dests = allDestinations();
const byId = new Map(dests.map((d) => [d.id, d]));

async function connect() {
  const server = createServer();
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'walking-tour-test', version: '0' });
  await Promise.all([server.connect(a), client.connect(b)]);
  return { client, close: () => client.close() };
}

type ToolResult = {
  isError?: boolean;
  content: Array<{ type: string; text?: string }>;
  structuredContent?: WalkingTourResult & { dataQuality?: { estimates: boolean } };
};

/** Whole minutes at the walking speed, as the engine reports them. */
const minutes = (km: number): number => (km > 0 ? Math.max(1, Math.round((km / WALK_SPEED_KMH) * 60)) : 0);

test('walking_tour lists the tool as read-only, closed-world and text only', async () => {
  const { client, close } = await connect();
  try {
    const tool = (await client.listTools()).tools.find((t) => t.name === 'walking_tour');
    assert.ok(tool, 'walking_tour is registered');
    assert.equal(tool.annotations?.readOnlyHint, true);
    assert.equal(tool.annotations?.openWorldHint, false);
    assert.equal(tool._meta?.ui, undefined, 'walking_tour has no view');
    const props = tool.inputSchema.properties as Record<string, { type?: string; minimum?: number; maximum?: number; description?: string }>;
    assert.deepEqual(Object.keys(props).sort(), ['city', 'hours']);
    assert.deepEqual([...(tool.inputSchema.required ?? [])], ['city'], 'city is required');
    assert.equal(props.hours.minimum, WALK_MIN_HOURS);
    assert.equal(props.hours.maximum, WALK_MAX_HOURS);
    assert.match(props.hours.description ?? '', /default 3/);
    assert.match(props.hours.description ?? '', /5 km\/h/);
    assert.match(tool.description ?? '', /walking loop/i);
    assert.match(tool.description ?? '', /5 km\/h/);
    assert.match(tool.description ?? '', new RegExp(`At most ${WALK_MAX_SIGHTS} sights`));
    assert.match(tool.description ?? '', /left out/);
  } finally {
    await close();
  }
});

test('Rome in the default 3 hours: a loop from the centre, nearest fitting sight first, with legs and totals', async () => {
  const { client, close } = await connect();
  try {
    const res = (await client.callTool({ name: 'walking_tour', arguments: { city: 'Rome' } })) as ToolResult;
    assert.ok(!res.isError, res.content[0].text);
    const sc = res.structuredContent!;
    assert.equal(sc.dataQuality?.estimates, true);
    assert.deepEqual(Object.keys(sc).sort(), [
      'city',
      'dataQuality',
      'end',
      'hours',
      'leftOut',
      'returnLeg',
      'speedKmh',
      'start',
      'stops',
      'totals',
    ]);
    assert.equal(sc.hours, WALK_DEFAULT_HOURS);
    assert.equal(sc.hours, 3);
    assert.equal(sc.speedKmh, 5);
    assert.deepEqual(sc.city, { id: 'rome', name: 'Rome', country: 'Italy' });
    assert.deepEqual(sc.start, { name: 'Rome centre', lat: 41.9028, lon: 12.4964 });
    assert.deepEqual(sc.end, sc.start, 'the loop ends where it started');

    // Trevi Fountain is nearest to the centre; Spanish Steps and the Pantheon fit after it.
    assert.deepEqual(sc.stops, [
      { id: 'rome-trevi-fountain', name: 'Trevi Fountain', category: 'landmark', visitHours: 0.5, walkKm: 1.1, walkMinutes: 13 },
      { id: 'rome-spanish-steps-pincio', name: 'Spanish Steps and Pincio Terrace', category: 'viewpoint', visitHours: 1, walkKm: 0.57, walkMinutes: 7 },
      { id: 'rome-pantheon', name: 'Pantheon', category: 'landmark', visitHours: 0.5, walkKm: 0.96, walkMinutes: 12 },
    ]);
    assert.deepEqual(sc.returnLeg, { walkKm: 1.68, walkMinutes: 20 });
    assert.deepEqual(sc.totals, { sights: 3, distanceKm: 4.31, walkHours: 0.86, visitHours: 2, totalHours: 2.86 });
    // Every sight of Rome is either on the tour or named as left out, and the total is within budget.
    assert.equal(sc.stops.length + sc.leftOut.length, byId.get('rome')!.pois.length);
    assert.ok(sc.leftOut.every((x) => x.reason === 'time'));
    assert.equal(sc.leftOut[0].id, 'rome-piazza-navona', 'left out listed nearest to the end of the loop first');
    assert.ok(sc.totals.totalHours <= sc.hours);

    // Text: header, start/end, one numbered line per stop with the leg from the previous point,
    // the return leg, the left-out line, the distance note and the disclaimer.
    const lines = res.content[0].text!.split('\n');
    assert.equal(
      lines[0],
      'Walking tour of Rome, Italy: 3 sights, 4.31 km on foot, 0.86 h walking + 2 h at sights = 2.86 h of a 3 h budget.',
    );
    assert.equal(lines[1], 'Start and end: Rome centre (41.9028, 12.4964).');
    assert.equal(lines[2], '1. Trevi Fountain (rome-trevi-fountain), landmark, 0.5 h visit. 1.1 km, 13 min walk from Rome centre.');
    assert.equal(lines[3], '2. Spanish Steps and Pincio Terrace (rome-spanish-steps-pincio), viewpoint, 1 h visit. 0.57 km, 7 min walk from Trevi Fountain.');
    assert.equal(lines[4], '3. Pantheon (rome-pantheon), landmark, 0.5 h visit. 0.96 km, 12 min walk from Spanish Steps and Pincio Terrace.');
    assert.equal(lines[5], 'Return: 1.68 km, 20 min walk back to Rome centre.');
    assert.match(lines[6], /^Left out: 11 sights not within the 3 h budget \(Piazza Navona, .*Ostia Antica\)\.$/);
    assert.equal(lines[7], WALK_NOTE);
    assert.equal(lines[8], DISCLAIMER);
    assert.equal(lines.length, 9);
  } finally {
    await close();
  }
});

test('every leg is the straight-line distance from the shipped coordinates, and times follow 5 km/h', () => {
  for (const [city, hours] of [['Rome', 8], ['Kyoto', 6], ['Lisbon', 5], ['Tokyo', 10]] as const) {
    const d = byId.get(city.toLowerCase())!;
    const r = walkingTour({ city, hours });
    assert.ok(r.stops.length > 0, `${city} has stops`);
    const poiById = new Map(d.pois.map((p) => [p.id, p]));
    let prev: { lat: number; lon: number } = { lat: d.lat, lon: d.lon };
    let km = 0;
    let visit = 0;
    for (const s of r.stops) {
      const p = poiById.get(s.id)!;
      assert.ok(p, `${s.id} is a sight of ${city}`);
      assert.equal(s.name, p.name);
      assert.equal(s.category, p.category);
      assert.equal(s.visitHours, p.durationHours);
      const raw = haversineKm(prev, p);
      assert.equal(s.walkKm, round(raw, 2), `${s.id} walkKm`);
      assert.equal(s.walkMinutes, minutes(s.walkKm), `${s.id} walkMinutes`);
      assert.equal(s.walkMinutes, Math.max(1, Math.round((s.walkKm / 5) * 60)));
      km = round(km + s.walkKm, 2);
      visit = round(visit + s.visitHours, 2);
      prev = p;
    }
    const back = round(haversineKm(prev, { lat: d.lat, lon: d.lon }), 2);
    assert.deepEqual(r.returnLeg, { walkKm: back, walkMinutes: minutes(back) });
    km = round(km + back, 2);
    assert.equal(r.totals.distanceKm, km);
    assert.equal(r.totals.walkHours, round(km / WALK_SPEED_KMH, 2));
    assert.equal(r.totals.visitHours, visit);
    assert.equal(r.totals.totalHours, round(r.totals.walkHours + r.totals.visitHours, 2));
    assert.equal(r.totals.sights, r.stops.length);
    // Walking plus visits plus the return leg stays within the budget.
    const used = r.stops.reduce((h, s) => h + s.walkKm / WALK_SPEED_KMH + s.visitHours, 0) + back / WALK_SPEED_KMH;
    assert.ok(used <= hours + 1e-9, `${city} ${hours} h uses ${used}`);
    assert.ok(r.totals.totalHours <= hours, `${city} ${hours} h totals ${r.totals.totalHours}`);
  }
});

test('the hours budget bounds the loop: more hours adds stops, fewer hours drops them', () => {
  // Kyoto: 3 h fits Pontocho Alley only; 6 h adds Gion and Nishiki Market.
  const k3 = walkingTour({ city: 'Kyoto', hours: 3 });
  assert.deepEqual(k3.stops.map((s) => s.id), ['kyoto-pontocho']);
  const k6 = walkingTour({ city: 'Kyoto', hours: 6 });
  assert.deepEqual(k6.stops.map((s) => s.id), ['kyoto-pontocho', 'kyoto-gion', 'kyoto-nishiki-market']);
  assert.ok(k6.totals.totalHours > k3.totals.totalHours && k6.totals.totalHours <= 6);
  // Rome: the Stop count never falls as the budget grows, and the budget always holds.
  let prevStops = -1;
  for (const hours of [0.5, 0.94, 1, 1.5, 2, 3, 4, 6, 8, 12]) {
    const r = walkingTour({ city: 'Rome', hours });
    assert.ok(r.totals.totalHours <= hours, `${hours} h totals ${r.totals.totalHours}`);
    assert.ok(r.stops.length >= prevStops, `${hours} h has fewer stops than the budget before`);
    prevStops = r.stops.length;
  }
  assert.equal(walkingTour({ city: 'Rome', hours: 0.94 }).stops.length, 1, 'Trevi Fountain alone needs 0.94 h');
  assert.equal(walkingTour({ city: 'Rome', hours: 0.93 }).stops.length, 0, '0.93 h is too short for it');
  // The default is 3 hours.
  assert.deepEqual(walkingTour({ city: 'Rome' }), walkingTour({ city: 'Rome', hours: WALK_DEFAULT_HOURS }));
});

test('city resolves like destinations: names, ids, aliases and small typos', () => {
  const byName = walkingTour({ city: 'Rome' });
  assert.deepEqual(walkingTour({ city: 'rome' }), byName);
  assert.deepEqual(walkingTour({ city: 'Roma' }), byName);
  assert.deepEqual(walkingTour({ city: 'Eternal City' }), byName);
  assert.deepEqual(walkingTour({ city: 'Romee' }), byName);
  assert.deepEqual(walkingTour({ city: 'kyoto' }), walkingTour({ city: 'Kyoto' }));
  assert.deepEqual(walkingTour({ city: 'Kioto' }), walkingTour({ city: 'Kyoto' }));
});

test('unknown city is a clear error with close matches; blank city and bad hours are refused', async () => {
  const { client, close } = await connect();
  try {
    const res = (await client.callTool({ name: 'walking_tour', arguments: { city: 'Atlantis' } })) as ToolResult;
    assert.equal(res.isError, true);
    assert.equal(res.content[0].text, 'Not in the TripCanvas dataset yet: Atlantis. Did you mean: Athens, Lucerne, Tunis?');
    assert.throws(() => walkingTour({ city: 'Atlantis' }), (e: unknown) => e instanceof PlanError && /Did you mean: Athens/.test(e.message));
    assert.throws(() => walkingTour({ city: '' }), (e: unknown) => e instanceof PlanError && /Give a city/.test(e.message));
    assert.throws(() => walkingTour({ city: '   ' }), (e: unknown) => e instanceof PlanError && /Give a city/.test(e.message));

    for (const hours of [0, -1, 0.1, 12.1, Infinity, NaN]) {
      assert.throws(
        () => walkingTour({ city: 'Rome', hours }),
        (e: unknown) => e instanceof PlanError && /hours must be a number from 0.25 to 12/.test(e.message),
        `hours ${hours} should be refused by the engine`,
      );
    }
    // Boundaries the engine accepts.
    assert.equal(walkingTour({ city: 'Rome', hours: WALK_MIN_HOURS }).hours, 0.25);
    assert.equal(walkingTour({ city: 'Rome', hours: WALK_MAX_HOURS }).hours, 12);

    // The schema refuses out-of-range hours before the engine runs.
    for (const hours of [0, -1, 0.1, 12.1]) {
      const bad = (await client.callTool({ name: 'walking_tour', arguments: { city: 'Rome', hours } })) as ToolResult;
      assert.equal(bad.isError, true, `hours ${hours} should be refused by the schema`);
      assert.match(bad.content[0].text!, /Input validation error/);
    }
  } finally {
    await close();
  }
});

test('tiny budget: no sight fits, and the empty tour names the quickest round trip and the smallest budget that works', async () => {
  const { client, close } = await connect();
  try {
    const res = (await client.callTool({ name: 'walking_tour', arguments: { city: 'Kyoto', hours: 0.5 } })) as ToolResult;
    assert.ok(!res.isError, 'a budget too small for any sight is not an error');
    const sc = res.structuredContent!;
    assert.deepEqual(sc.stops, []);
    assert.ok(!('returnLeg' in sc), 'no return leg without stops');
    assert.deepEqual(sc.totals, { sights: 0, distanceKm: 0, walkHours: 0, visitHours: 0, totalHours: 0 });
    assert.equal(sc.leftOut.length, byId.get('kyoto')!.pois.length);
    assert.ok(sc.leftOut.every((x) => x.reason === 'time'));
    // Nishiki Market is the quickest round trip from Kyoto's centre (0.79 km each way, 1.5 h visit).
    assert.equal(sc.notes?.length, 1);
    assert.equal(
      sc.notes![0],
      'No sight fits in the 0.5 h budget for a loop from Kyoto centre. The quickest round trip is Nishiki Market (kyoto-nishiki-market): 0.79 km each way (0.32 h walking) plus 1.5 h at the sight, about 1.82 h in all. Try at least 1.9 h.',
    );
    // Text is the note, the distance note and the disclaimer; the engine agrees with the suggestion.
    assert.equal(res.content[0].text, [sc.notes![0], WALK_NOTE, DISCLAIMER].join('\n'));
    assert.equal(walkingTour({ city: 'Kyoto', hours: 0.5 }).stops.length, 0);
    assert.deepEqual(walkingTour({ city: 'Kyoto', hours: 1.9 }).stops.map((s) => s.id), ['kyoto-nishiki-market'], 'the suggested budget fits the quickest round trip');
    // The minimum allowed budget behaves the same way, over the tool.
    const min = (await client.callTool({ name: 'walking_tour', arguments: { city: 'Rome', hours: WALK_MIN_HOURS } })) as ToolResult;
    assert.ok(!min.isError);
    assert.deepEqual(min.structuredContent!.stops, []);
    assert.match(min.structuredContent!.notes![0], /^No sight fits in the 0\.25 h budget for a loop from Rome centre\./);
  } finally {
    await close();
  }
});

test('too many sights: at most 8 stops, the rest are named as left out over the cap', async () => {
  const { client, close } = await connect();
  try {
    const res = (await client.callTool({ name: 'walking_tour', arguments: { city: 'Rome', hours: 12 } })) as ToolResult;
    assert.ok(!res.isError, res.content[0].text);
    const sc = res.structuredContent!;
    assert.equal(sc.stops.length, WALK_MAX_SIGHTS);
    assert.equal(sc.stops.length, 8);
    assert.equal(sc.totals.sights, 8);
    assert.equal(sc.stops.length + sc.leftOut.length, byId.get('rome')!.pois.length);
    const over = sc.leftOut.filter((x) => x.reason === 'limit');
    assert.equal(over.length, 6);
    assert.equal(over[0].id, 'rome-colosseum', 'left out listed nearest to the end of the loop first');
    assert.ok(sc.leftOut.every((x) => x.reason === 'limit'), 'the cap is what stopped this tour');
    assert.ok(sc.totals.totalHours <= 12);

    const lines = res.content[0].text!.split('\n');
    assert.equal(lines[0], 'Walking tour of Rome, Italy: 8 sights, 7.57 km on foot, 1.51 h walking + 10 h at sights = 11.51 h of a 12 h budget.');
    assert.equal(lines.length, 1 + 1 + 8 + 1 + 1 + 1 + 1);
    assert.equal(lines[10], 'Return: 1.59 km, 19 min walk back to Rome centre.');
    assert.match(lines[11], /^Left out: 6 sights over the 8-sight cap \(Colosseum and Roman Forum, .*Ostia Antica\)\.$/);
    assert.equal(lines[12], WALK_NOTE);
    assert.equal(lines[13], DISCLAIMER);
    // No budget can exceed the cap.
    for (const hours of [6, 9, 12]) {
      assert.ok(walkingTour({ city: 'Rome', hours }).stops.length <= WALK_MAX_SIGHTS);
    }
  } finally {
    await close();
  }
});

test('fractional hours budgets: the reported totals never exceed the budget', () => {
  // Round 40: rounding walk hours and visit hours each to 0.01 could push totalHours over a budget
  // with more than two decimals (Abidjan at 2.8875 h totalled 2.89 h).
  const cases: Array<[string, number, number]> = [
    ['abidjan', 2.8875, 2.89],
    ['almaty', 3.0483, 3.05],
    ['antananarivo', 2.9972, 3],
    ['roseau', 2.836, 2.84],
    ['sofia', 4.966, 4.97],
    ['barcelona', 5.9869, 5.99],
  ];
  for (const [city, hours, before] of cases) {
    const r = walkingTour({ city, hours });
    assert.ok(r.stops.length > 0, `${city} has stops`);
    assert.ok(r.totals.totalHours <= hours, `${city} at ${hours} h totals ${r.totals.totalHours} h`);
    assert.ok(r.totals.totalHours <= before, `${city} total`);
    assert.equal(r.totals.totalHours, round(r.totals.walkHours + r.totals.visitHours, 2));
    const head = walkingTourSummary(r).split('\n')[0];
    assert.ok(head.endsWith(`= ${r.totals.totalHours} h of a ${Number(hours.toFixed(2))} h budget.`), head);
  }
  // Every city and a spread of sub-cent budgets: the budget always holds, and when nothing fits
  // the smallest budget the note suggests really does fit a tour.
  for (const d of dests) {
    for (const hours of [0.333, 0.777, 1.234, 2.345, 3.456, 4.567, 5.678, 7.891, 9.999, 11.111]) {
      const r = walkingTour({ city: d.id, hours });
      assert.ok(r.totals.totalHours <= hours + 1e-9, `${d.name} at ${hours} h totals ${r.totals.totalHours}`);
      assert.equal(r.totals.totalHours, round(r.totals.walkHours + r.totals.visitHours, 2), `${d.name} ${hours} h adds up`);
      if (!r.stops.length) {
        const m = /Try at least ([\d.]+) h\./.exec(r.notes?.[0] ?? '');
        assert.ok(m, `${d.name} at ${hours} h names the smallest budget`);
        assert.ok(walkingTour({ city: d.id, hours: Number(m![1]) }).stops.length > 0, `${d.name}: the suggested ${m![1]} h fits`);
      }
    }
  }
});

test('a city with no sights is an empty tour with a note, not an error', () => {
  const base = byId.get('rome')!;
  const empty: Destination = { ...base, id: 'emptyville', name: 'Emptyville', country: 'Testland', countryCode: 'TL', lat: 0, lon: 0, pois: [] };
  const r = walkingTour({ city: 'Emptyville', hours: 3 }, [empty]);
  assert.deepEqual(r.city, { id: 'emptyville', name: 'Emptyville', country: 'Testland' });
  assert.deepEqual(r.stops, []);
  assert.ok(!('returnLeg' in r));
  assert.deepEqual(r.leftOut, []);
  assert.deepEqual(r.totals, { sights: 0, distanceKm: 0, walkHours: 0, visitHours: 0, totalHours: 0 });
  assert.deepEqual(r.notes, ['Emptyville has no sights in the dataset, so there is no walking tour to build.']);
  assert.equal(walkingTourSummary(r), [r.notes![0], WALK_NOTE, DISCLAIMER].join('\n'));
  // structuredContent from the server never carries an absent returnLeg or notes.
  assert.deepEqual(Object.keys(r).sort(), ['city', 'end', 'hours', 'leftOut', 'notes', 'speedKmh', 'start', 'stops', 'totals']);
});

test('a sight with no usable coordinates is left out as no-coordinates; a city with none is a note', () => {
  const base = byId.get('rome')!;
  const poi = (id: string, name: string, lat: number, lon: number, durationHours = 1): Poi => ({
    ...base.pois[0],
    id,
    name,
    lat,
    lon,
    durationHours,
  });
  const city = (pois: Poi[]): Destination => ({ ...base, id: 'testville', name: 'Testville', country: 'Testland', countryCode: 'TL', lat: 0, lon: 0, pois });

  const mixed = city([poi('ok', 'Good Sight', 0, 0.01, 0.5), poi('bad', 'Broken Sight', NaN, 0.01, 0.5), poi('far', 'No Coords', Infinity, 0)]);
  const r = walkingTour({ city: 'Testville', hours: 1 }, [mixed]);
  assert.deepEqual(r.stops.map((s) => s.id), ['ok']);
  assert.deepEqual(r.leftOut.map((x) => [x.id, x.reason]).sort(), [['bad', 'no-coordinates'], ['far', 'no-coordinates']].sort());
  const text = walkingTourSummary(r);
  assert.match(text, /Left out: 2 sights without usable coordinates \(Broken Sight, No Coords\)\./);

  const none = city([poi('bad', 'Broken Sight', NaN, NaN)]);
  const empty = walkingTour({ city: 'Testville', hours: 3 }, [none]);
  assert.deepEqual(empty.stops, []);
  assert.deepEqual(empty.notes, ['No sight in Testville has usable coordinates in the dataset, so there is no walking tour to build.']);
  assert.equal(empty.leftOut.length, 1);
  assert.equal(empty.leftOut[0].reason, 'no-coordinates');
});

test('greedy order: skips a nearer sight that does not fit, takes the nearest that does, and ties break by name then id', () => {
  const base = byId.get('rome')!;
  const poi = (id: string, name: string, lat: number, lon: number, durationHours = 0.5): Poi => ({
    ...base.pois[0],
    id,
    name,
    lat,
    lon,
    durationHours,
  });
  const city = (pois: Poi[]): Destination => ({ ...base, id: 'testville', name: 'Testville', country: 'Testland', countryCode: 'TL', lat: 0, lon: 0, pois });

  // Near but long (5 h) vs farther but short (0.5 h): with 2 h the near one cannot fit (about 5.4 h
  // with the walk back), so the farther, shorter one is taken and the near one is left out.
  const mixed = city([poi('near-long', 'Near Long', 0, 0.01, 5), poi('far-short', 'Far Short', 0, 0.02, 0.5)]);
  const skipped = walkingTour({ city: 'Testville', hours: 2 }, [mixed]);
  assert.deepEqual(skipped.stops.map((s) => s.id), ['far-short']);
  assert.deepEqual(skipped.leftOut.map((x) => [x.id, x.reason]), [['near-long', 'time']]);

  // Two sights at the same distance from the centre: the alphabetically first name goes first.
  const tied = city([poi('b', 'Beta', -0.01, 0, 0.25), poi('a', 'Alpha', 0.01, 0, 0.25)]);
  const order = walkingTour({ city: 'Testville', hours: 3 }, [tied]);
  assert.deepEqual(order.stops.map((s) => s.id), ['a', 'b']);
  assert.equal(order.stops[0].walkKm, 1.11);
  assert.equal(order.stops[1].walkKm, 2.22);

  // Same place and same name: the id decides, so the order never depends on the input order.
  const tieId = city([poi('z', 'Same', 0.01, 0, 0.25), poi('a2', 'Same', 0.01, 0, 0.25)]);
  const orderId = walkingTour({ city: 'Testville', hours: 3 }, [tieId]);
  assert.deepEqual(orderId.stops.map((s) => s.id), ['a2', 'z']);
  assert.equal(orderId.stops[1].walkKm, 0);
  assert.equal(orderId.stops[1].walkMinutes, 0);

  // When nothing fits, the note names the sight with the smallest total, not the nearest.
  const tiny = walkingTour({ city: 'Testville', hours: 0.5 }, [mixed]);
  assert.deepEqual(tiny.stops, []);
  assert.match(tiny.notes![0], /The quickest round trip is Far Short \(far-short\)/);
});

test('every city and every budget: sights add up, no duplicates, totals within budget and reconciled', () => {
  let checked = 0;
  for (const d of dests) {
    for (const hours of [0.25, 0.5, 1, 2, 3, 6, 12]) {
      const r = walkingTour({ city: d.id, hours });
      assert.equal(r.hours, hours);
      assert.equal(r.speedKmh, WALK_SPEED_KMH);
      assert.equal(r.stops.length + r.leftOut.length, d.pois.length, `${d.name} ${hours} h accounts for every sight`);
      assert.equal(new Set(r.stops.map((s) => s.id)).size, r.stops.length, `${d.name} has no repeated stop`);
      assert.equal(new Set(r.leftOut.map((s) => s.id)).size, r.leftOut.length, `${d.name} has no repeated left-out sight`);
      assert.ok(r.stops.length <= WALK_MAX_SIGHTS, `${d.name} respects the cap`);
      assert.equal(r.totals.sights, r.stops.length);
      assert.ok(r.totals.totalHours <= hours, `${d.name} ${hours} h totals ${r.totals.totalHours}`);
      assert.ok(r.totals.walkHours <= r.totals.totalHours);
      assert.equal(r.totals.totalHours, round(r.totals.walkHours + r.totals.visitHours, 2));
      assert.equal(r.totals.walkHours, round(r.totals.distanceKm / WALK_SPEED_KMH, 2));
      const legs = round(r.stops.reduce((a, s) => a + s.walkKm, 0) + (r.returnLeg?.walkKm ?? 0), 2);
      assert.equal(r.totals.distanceKm, legs, `${d.name} ${hours} h distance reconciles with the legs`);
      assert.equal(Boolean(r.stops.length), Boolean(r.returnLeg), `${d.name} has a return leg exactly when it has stops`);
      // Every stop is a real sight of this city, and no stop repeats.
      const ids = new Set(d.pois.map((p) => p.id));
      assert.ok(r.stops.every((s) => ids.has(s.id)));
      // Each accepted stop was the nearest one that still fit at the time: the final loop is a real loop.
      if (r.stops.length) {
        const first = d.pois.find((p) => p.id === r.stops[0].id)!;
        const last = d.pois.find((p) => p.id === r.stops[r.stops.length - 1].id)!;
        assert.equal(r.stops[0].walkKm, round(haversineKm({ lat: d.lat, lon: d.lon }, first), 2));
        assert.equal(r.returnLeg!.walkKm, round(haversineKm(last, { lat: d.lat, lon: d.lon }), 2), 'the return leg goes from the last stop to the centre');
        if (r.stops.length === 1) assert.equal(r.returnLeg!.walkKm, r.stops[0].walkKm, 'a single stop walks the same road back');
      }
      // Text is one block per tour: the note or the lines, always closed by the distance note and disclaimer.
      const lines = walkingTourSummary(r).split('\n');
      assert.equal(lines[lines.length - 2], WALK_NOTE);
      assert.equal(lines[lines.length - 1], DISCLAIMER);
      checked++;
    }
  }
  assert.equal(checked, dests.length * 7);
});
