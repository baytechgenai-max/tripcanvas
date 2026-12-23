// Must-see sights (round 31). `plan_trip` takes `mustSee`: up to 12 sight names or ids, matched
// like city names (accents, small typos, combined names). Every one is scheduled in its city and
// flagged on its stop; a sight in a city the request did not name brings that city in at the end.
// An unknown sight is an error naming the text, never dropped.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { allDestinations } from '../src/data.js';
import { MAX_MUST_SEE, PlanError, planTrip } from '../src/engine/planner.js';
import { resolveSight } from '../src/engine/search.js';
import { createServer } from '../src/server.js';

const dests = allDestinations();
const rome = dests.find((d) => d.id === 'rome')!;
const mustStops = (t: ReturnType<typeof planTrip>) =>
  t.days.flatMap((d) => d.stops.filter((s) => s.mustSee).map((s) => ({ day: d.day, city: d.city, stop: s })));

test('a must-see already in the plan stays in, once, and is flagged', () => {
  const base = planTrip({ destinations: ['Lisbon'], days: 4 });
  const pick = base.days[0].stops[0];
  const withMust = planTrip({ destinations: ['Lisbon'], days: 4, mustSee: [pick.name] });
  assert.deepEqual(withMust.cities.map((c) => [c.id, c.days]), base.cities.map((c) => [c.id, c.days]));
  const found = mustStops(withMust);
  assert.equal(found.length, 1);
  assert.equal(found[0].stop.poiId, pick.poiId);
  assert.equal(found[0].stop.mustSee, true);
  // The rest of the plan is the same itinerary, only the must-see stop carries the flag.
  const strip = (t: typeof base) => t.days.map((d) => d.stops.map(({ mustSee: _m, ...s }) => s));
  assert.deepEqual(strip(withMust), strip(base));
  // The echo carries the resolved sight id, so a re-plan from the view keeps it.
  assert.deepEqual(withMust.request.mustSee, [pick.poiId]);
  const again = planTrip(withMust.request);
  assert.deepEqual(mustStops(again).map((x) => x.stop.poiId), [pick.poiId]);
});

test('a must-see outside the plan is added and flagged; its city joins at the end and says so', () => {
  const t = planTrip({ destinations: ['Lisbon'], mustSee: ['Colosseum'] });
  assert.deepEqual(t.cities.map((c) => c.id), ['lisbon', 'rome']);
  assert.ok(t.warnings.some((w) => w.includes('Added Rome to the end of the trip') && w.includes('Colosseum and Roman Forum')), t.warnings.join('\n'));
  const found = mustStops(t);
  assert.equal(found.length, 1);
  assert.equal(found[0].stop.poiId, 'rome-colosseum');
  assert.equal(found[0].city, 'Rome');
  assert.ok(t.days.some((d) => d.destinationId === 'rome' && d.stops.some((s) => s.mustSee)));
  // With a fixed trip length the added city still gets at least one day.
  const tight = planTrip({ destinations: ['Lisbon'], days: 5, mustSee: ['Colosseum'] });
  assert.equal(tight.totalDays, 5);
  assert.ok(tight.cities.every((c) => c.days >= 1));
  assert.equal(tight.cities[tight.cities.length - 1].id, 'rome');
});

test('a low-ranked must-see is placed even when the usual pick would leave it out, and beats excludePois', () => {
  const plain = planTrip({ destinations: ['Rome'], days: 2 });
  assert.ok(!plain.days.some((d) => d.stops.some((s) => s.poiId === 'rome-aventine-orange-garden')));
  const t = planTrip({
    destinations: ['Rome'],
    days: 2,
    mustSee: ['Aventine Hill and the Orange Garden'],
    excludePois: ['rome-aventine-orange-garden'],
  });
  const found = mustStops(t);
  assert.deepEqual(found.map((x) => x.stop.poiId), ['rome-aventine-orange-garden']);
  // Placed in its afternoon band, not at a random hour.
  assert.equal(found[0].stop.slot, 'afternoon');
});

test('names, ids, accents, typos, combined names and same-name sights in another city resolve', () => {
  const pick = (q: string, prefer: string[] = []) => {
    const r = resolveSight(q, dests, new Set(prefer));
    return r.match ? `${r.match.dest.id}:${r.match.poi.id}` : undefined;
  };
  assert.equal(pick('Colosseum'), 'rome:rome-colosseum');
  assert.equal(pick('roman forum'), 'rome:rome-colosseum');
  assert.equal(pick('rome-colosseum'), 'rome:rome-colosseum');
  assert.equal(pick('Golden Pavilion'), 'kyoto:kyoto-kinkakuji');
  assert.equal(pick('São Jorge Castle'), 'lisbon:lisbon-sao-jorge-castle');
  assert.equal(pick('Coloseum'), 'rome:rome-colosseum');
  assert.equal(pick('Jeronimos Monestary'), 'lisbon:lisbon-jeronimos-monastery');
  // Same name in two cities: the city already in the trip wins.
  assert.equal(pick('National Archaeological Museum', ['athens']), 'athens:athens-national-archaeological-museum');
  assert.equal(pick('National Archaeological Museum', ['naples']), 'naples:naples-archaeological-museum');

  // The typo is named in a warning so the caller sees what was read.
  const t = planTrip({ destinations: ['Lisbon'], mustSee: ['Jeronimos Monestary'] });
  assert.ok(t.warnings.some((w) => w.includes('Read "Jeronimos Monestary" as Jeronimos Monastery (Lisbon)')), t.warnings.join('\n'));
  assert.equal(mustStops(t)[0].stop.poiId, 'lisbon-jeronimos-monastery');
  // A same-name sight is placed in the city that was asked for.
  const athens = planTrip({ destinations: ['Athens'], mustSee: ['National Archaeological Museum'] });
  assert.deepEqual(athens.cities.map((c) => c.id), ['athens']);
  assert.equal(mustStops(athens)[0].stop.poiId, 'athens-national-archaeological-museum');
});

test('a must-see keeps its time of day', () => {
  const t = planTrip({ destinations: ['Kyoto'], days: 2, mustSee: ['Kinkaku-ji', 'Gion District'] });
  const found = mustStops(t);
  const kinkaku = found.find((x) => x.stop.poiId === 'kyoto-kinkakuji')!.stop;
  const gion = found.find((x) => x.stop.poiId === 'kyoto-gion')!.stop;
  assert.ok(kinkaku.start < '12:00', `Kinkaku-ji is a morning sight, got ${kinkaku.start}`);
  assert.ok(gion.start >= '18:00', `Gion is an evening sight, got ${gion.start}`);
});

test('a must-see closed on the only available day stays in and carries a clear note', () => {
  // 2027-05-03 is a Monday; the Borghese Gallery is closed on Mondays.
  const t = planTrip({ destinations: ['Rome'], days: 1, startDate: '2027-05-03', mustSee: ['Borghese Gallery'] });
  const found = mustStops(t);
  assert.deepEqual(found.map((x) => x.stop.poiId), ['rome-borghese-gallery']);
  assert.ok(
    t.warnings.some((w) => w.includes('Borghese Gallery (must-see)') && w.includes('closed on Mondays')),
    t.warnings.join('\n'),
  );
});

test('a must-see closed on its first day is moved to an open day when the city has one', () => {
  const t = planTrip({ destinations: ['Rome'], days: 2, startDate: '2027-05-03', mustSee: ['Borghese Gallery'] });
  const found = mustStops(t);
  assert.equal(found.length, 1);
  assert.equal(found[0].day, 2, 'moved off Monday');
  assert.equal(t.days[1].date, '2027-05-04');
  assert.ok(!t.warnings.some((w) => w.includes('Borghese Gallery') && w.includes('closed')), t.warnings.join('\n'));
});

test('a must-see that cannot fit after a late arrival adds a day in its city and says so', () => {
  // Amsterdam to Barcelona by train is 11.2 h, so a one-day Barcelona stay has no afternoon left
  // for Montserrat (5 h). The plan adds a day there rather than leaving the must-see out.
  const t = planTrip({ destinations: ['Amsterdam'], days: 2, travelMode: 'train', mustSee: ['Montserrat Monastery'] });
  assert.equal(t.totalDays, 3);
  assert.deepEqual(t.cities.map((c) => [c.id, c.days]), [['amsterdam', 1], ['barcelona', 2]]);
  assert.ok(t.warnings.some((w) => w.includes('Added a day in Barcelona to fit the must-see Montserrat Monastery.')), t.warnings.join('\n'));
  const found = mustStops(t);
  assert.equal(found.length, 1);
  assert.equal(found[0].stop.poiId, 'barcelona-montserrat');
  assert.equal(found[0].city, 'Barcelona');
  assert.ok(!t.warnings.some((w) => w.includes('did not fit')), t.warnings.join('\n'));
});

test('an unknown must-see is an error naming the text, never silently dropped', () => {
  assert.throws(
    () => planTrip({ destinations: ['Rome'], mustSee: ['Colosseum', 'Foo Bar Landmark'] }),
    (e: unknown) => e instanceof PlanError && e.message.includes('Foo Bar Landmark') && e.message.includes('Must-see not in the TripCanvas dataset'),
  );
});

test('validation: a list of strings, at most 12; the engine clamps and warns', async () => {
  const [a, b] = InMemoryTransport.createLinkedPair();
  const server = createServer();
  const client = new Client({ name: 'mustsee-test', version: '0' });
  await Promise.all([server.connect(a), client.connect(b)]);
  const call = async (name: string, args: Record<string, unknown>) => {
    const r = (await client.callTool({ name, arguments: args })) as {
      isError?: boolean;
      content: { text: string }[];
      structuredContent?: Record<string, unknown>;
    };
    return { ...r, text: r.content[0]?.text ?? '' };
  };
  try {
    const names = rome.pois.map((p) => p.name);
    const cases: [string, Record<string, unknown>, RegExp][] = [
      ['plan_trip', { destinations: ['Rome'], mustSee: 'Colosseum' }, /mustSee: Invalid input/],
      ['plan_trip', { destinations: ['Rome'], mustSee: [123] }, /mustSee\.0: Invalid input/],
      ['plan_trip', { destinations: ['Rome'], mustSee: names.slice(0, 13) }, /mustSee: at most 12 items/],
      ['export_trip', { destinations: ['Rome'], format: 'markdown', mustSee: names.slice(0, 13) }, /mustSee: at most 12 items/],
    ];
    for (const [name, args, want] of cases) {
      const r = await call(name, args);
      assert.equal(r.isError, true, `${name} ${JSON.stringify(args).slice(0, 80)} should be refused`);
      assert.match(r.text, /^Input validation error: Invalid arguments for tool /, r.text);
      assert.match(r.text, want, r.text);
    }
    // An empty list is the same as none.
    assert.deepEqual(planTrip({ destinations: ['Rome'], days: 3, mustSee: [] }), planTrip({ destinations: ['Rome'], days: 3 }));

    // 12 is accepted; the engine reads 12 of 13 and says how many it left out.
    const twelve = await call('plan_trip', { destinations: ['Rome'], days: 4, mustSee: names.slice(0, MAX_MUST_SEE) });
    assert.equal(twelve.isError, undefined, twelve.text);
    const trip = planTrip({ destinations: ['Rome'], days: 4, mustSee: names.slice(0, 13) });
    assert.ok(trip.warnings.some((w) => w.includes(`Only the first ${MAX_MUST_SEE} must-see sights were read; 1 more were left out.`)), trip.warnings.join('\n'));
    assert.equal(mustStops(trip).length, MAX_MUST_SEE);
  } finally {
    await client.close();
  }
});

test('the tool flags must-see stops in structuredContent and lists them in the text', async () => {
  const [a, b] = InMemoryTransport.createLinkedPair();
  const server = createServer();
  const client = new Client({ name: 'mustsee-text-test', version: '0' });
  await Promise.all([server.connect(a), client.connect(b)]);
  const call = async (name: string, args: Record<string, unknown>) => {
    const r = (await client.callTool({ name, arguments: args })) as {
      isError?: boolean;
      content: { text: string }[];
      structuredContent?: Record<string, unknown>;
    };
    return { ...r, text: r.content[0]?.text ?? '' };
  };
  try {
    const r = await call('plan_trip', { destinations: ['Lisbon'], mustSee: ['Colosseum', 'Belem Tower'] });
    assert.equal(r.isError, undefined, r.text);
    const sc = r.structuredContent as { days: { day: number; city: string; stops: { poiId: string; name: string; mustSee?: boolean }[] }[] };
    const flagged = sc.days.flatMap((d) => d.stops.filter((s) => s.mustSee).map((s) => ({ day: d.day, city: d.city, id: s.poiId, name: s.name })));
    assert.deepEqual(flagged.map((x) => x.id).sort(), ['lisbon-belem-tower', 'rome-colosseum']);
    assert.ok(flagged.every((x) => x.name && x.day >= 1 && x.city));
    assert.match(r.text, /Must-see: /, r.text);
    for (const x of flagged) assert.ok(r.text.includes(`${x.name} (Day ${x.day}, ${x.city})`), r.text);
    assert.match(r.text, /Added Rome to the end of the trip/, r.text);

    // Unknown sight: a tool error naming the text.
    const bad = await call('plan_trip', { destinations: ['Rome'], mustSee: ['Foo Bar Landmark'] });
    assert.equal(bad.isError, true);
    assert.match(bad.text, /Must-see not in the TripCanvas dataset: Foo Bar Landmark/);

    // The export takes the same argument and marks the stop in the Markdown.
    const md = await call('export_trip', { destinations: ['Rome'], days: 2, mustSee: ['Colosseum'], format: 'markdown' });
    assert.equal(md.isError, undefined, md.text);
    assert.match(md.text, /Colosseum and Roman Forum \(must-see\)/);
  } finally {
    await client.close();
  }
});
