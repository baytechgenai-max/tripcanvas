// Leaving things out (round 32). `plan_trip` and `export_trip` take `avoid`: up to 24 sight
// names or ids and/or city names. Avoided sights never appear in any day; an avoided city is left
// out and said so; a city whose every sight was avoided is dropped and said so. Unknown text is an
// error naming it, and a sight that is both mustSee and avoid is an error naming it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { allDestinations } from '../src/data.js';
import { MAX_AVOID, PlanError, planTrip } from '../src/engine/planner.js';
import { createServer } from '../src/server.js';

const dests = allDestinations();
const rome = dests.find((d) => d.id === 'rome')!;
const lisbon = dests.find((d) => d.id === 'lisbon')!;
const porto = dests.find((d) => d.id === 'porto')!;
const allStops = (t: ReturnType<typeof planTrip>) => t.days.flatMap((d) => d.stops.map((s) => s.poiId));

test('an avoided sight is absent from every day, by name or id, and listed in leftOut', () => {
  const base = planTrip({ destinations: ['Lisbon'], days: 4 });
  assert.ok(allStops(base).includes('lisbon-belem-tower'));
  const t = planTrip({ destinations: ['Lisbon'], days: 4, avoid: ['Belem Tower', 'lisbon-jeronimos-monastery'] });
  assert.ok(!allStops(t).includes('lisbon-belem-tower'));
  assert.ok(!allStops(t).includes('lisbon-jeronimos-monastery'));
  // The rest of the trip is still Lisbon and still has sights.
  assert.deepEqual(t.cities.map((c) => c.id), ['lisbon']);
  assert.ok(allStops(t).length > 0);
  assert.deepEqual(t.avoid, ['lisbon-belem-tower', 'lisbon-jeronimos-monastery']);
  assert.deepEqual(t.request.avoid, ['lisbon-belem-tower', 'lisbon-jeronimos-monastery']);
  assert.deepEqual(t.leftOut, {
    cities: [],
    sights: [
      { id: 'lisbon-belem-tower', name: 'Belem Tower', city: 'Lisbon', cityId: 'lisbon' },
      { id: 'lisbon-jeronimos-monastery', name: 'Jeronimos Monastery', city: 'Lisbon', cityId: 'lisbon' },
    ],
  });
  assert.ok(t.warnings.some((w) => w.includes('Belem Tower') || w.includes('Jeronimos Monastery')), t.warnings.join('\n'));
  // The echoed request plans the same trip again.
  const again = planTrip(t.request);
  assert.deepEqual(again.avoid, t.avoid);
  assert.ok(!allStops(again).includes('lisbon-belem-tower'));
});

test('avoiding a city removes it from the trip and says so', () => {
  const t = planTrip({ destinations: ['Lisbon', 'Porto'], days: 5, avoid: ['Porto'] });
  assert.deepEqual(t.cities.map((c) => c.id), ['lisbon']);
  assert.ok(!t.days.some((d) => d.destinationId === 'porto'));
  assert.ok(t.warnings.some((w) => w.includes('Left out Porto')), t.warnings.join('\n'));
  assert.deepEqual(t.avoid, ['porto']);
  assert.deepEqual(t.leftOut, { cities: [{ id: 'porto', name: 'Porto', reason: 'avoided' }], sights: [] });
  // A city not in the trip is accepted and changes nothing.
  const none = planTrip({ destinations: ['Lisbon'], days: 4, avoid: ['Porto'] });
  assert.deepEqual(none.cities.map((c) => c.id), ['lisbon']);
  assert.deepEqual(none.leftOut, { cities: [], sights: [] });
  assert.ok(!none.warnings.some((w) => w.includes('Porto')));
});

test('a city whose every sight was avoided is dropped and says so', () => {
  const t = planTrip({ destinations: ['Lisbon', 'Porto'], days: 5, avoid: lisbon.pois.map((p) => p.name) });
  assert.deepEqual(t.cities.map((c) => c.id), ['porto']);
  assert.ok(!t.days.some((d) => d.destinationId === 'lisbon'));
  assert.ok(t.warnings.some((w) => w.includes('Left out Lisbon') && w.includes('every sight')), t.warnings.join('\n'));
  assert.deepEqual(t.leftOut?.cities, [{ id: 'lisbon', name: 'Lisbon', reason: 'no-sights' }]);
  // Nothing left at all is an error, not an empty trip.
  assert.throws(
    () => planTrip({ destinations: ['Lisbon'], days: 3, avoid: lisbon.pois.map((p) => p.id) }),
    (e: unknown) => e instanceof PlanError && /left out/i.test(e.message),
  );
  assert.throws(
    () => planTrip({ destinations: ['Porto'], days: 3, avoid: ['Porto'] }),
    (e: unknown) => e instanceof PlanError && /left out/i.test(e.message),
  );
});

test('names, ids, accents and small typos resolve through resolveSight and resolveDestination', () => {
  const t = planTrip({
    destinations: ['Lisbon', 'Porto'],
    days: 5,
    avoid: ['São Jorge Castle', 'Jeronimos Monestary', 'Porto'],
  });
  assert.ok(!allStops(t).includes('lisbon-sao-jorge-castle'));
  assert.ok(!allStops(t).includes('lisbon-jeronimos-monastery'));
  assert.deepEqual(t.cities.map((c) => c.id), ['lisbon']);
  assert.ok(t.warnings.some((w) => w.includes('Read "Jeronimos Monestary" as Jeronimos Monastery (Lisbon)')), t.warnings.join('\n'));
  assert.deepEqual(t.avoid, ['lisbon-sao-jorge-castle', 'lisbon-jeronimos-monastery', 'porto']);
  // A city typo is read the same way city names are.
  const typo = planTrip({ destinations: ['Lisbon', 'Porto'], days: 5, avoid: ['Portto'] });
  assert.deepEqual(typo.cities.map((c) => c.id), ['lisbon']);
  assert.ok(typo.warnings.some((w) => w.includes('Read "Portto" as Porto.')), typo.warnings.join('\n'));
});

test('an unknown avoid item is an error naming it, never silently dropped', () => {
  assert.throws(
    () => planTrip({ destinations: ['Rome'], avoid: ['Colosseum', 'Foo Bar Landmark'] }),
    (e: unknown) =>
      e instanceof PlanError && e.message.includes('Foo Bar Landmark') && e.message.includes('Avoid not in the TripCanvas dataset'),
  );
  assert.throws(
    () => planTrip({ destinations: ['Rome'], avoid: ['Italy'] }),
    (e: unknown) => e instanceof PlanError && e.message.includes('Italy'),
  );
});

test('a sight that is both mustSee and avoid is an error naming it', () => {
  assert.throws(
    () => planTrip({ destinations: ['Rome'], mustSee: ['Colosseum'], avoid: ['Colosseum'] }),
    (e: unknown) =>
      e instanceof PlanError && e.message.includes('Colosseum and Roman Forum') && /must-see/i.test(e.message) && /avoid/i.test(e.message),
  );
  // The same through an id on one side and a name on the other.
  assert.throws(
    () => planTrip({ destinations: ['Rome'], mustSee: ['rome-colosseum'], avoid: ['Colosseum'] }),
    (e: unknown) => e instanceof PlanError && e.message.includes('Colosseum and Roman Forum'),
  );
  // A must-see in an avoided city is the same conflict.
  assert.throws(
    () => planTrip({ destinations: ['Rome'], mustSee: ['Colosseum'], avoid: ['Rome'] }),
    (e: unknown) => e instanceof PlanError && e.message.includes('Colosseum and Roman Forum') && e.message.includes('Rome'),
  );
  // A must-see in another city does not clash with avoiding a sight elsewhere.
  const ok = planTrip({ destinations: ['Rome', 'Lisbon'], days: 4, mustSee: ['Colosseum'], avoid: ['Belem Tower'] });
  assert.ok(allStops(ok).includes('rome-colosseum'));
  assert.ok(!allStops(ok).includes('lisbon-belem-tower'));
});

test('without avoid the output is unchanged, and an empty list is the same as none', () => {
  const base = planTrip({ destinations: ['Lisbon', 'Porto'], days: 5 });
  assert.equal(base.avoid, undefined);
  assert.equal(base.leftOut, undefined);
  assert.equal(base.request.avoid, undefined);
  assert.deepEqual(planTrip({ destinations: ['Lisbon', 'Porto'], days: 5, avoid: [] }), base);
});

test('validation: a list of strings, at most 24; the engine clamps and warns', async () => {
  const [a, b] = InMemoryTransport.createLinkedPair();
  const server = createServer();
  const client = new Client({ name: 'avoid-test', version: '0' });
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
    const names = [...rome.pois, ...lisbon.pois].map((p) => p.name);
    assert.ok(names.length >= 25);
    const cases: [string, Record<string, unknown>, RegExp][] = [
      ['plan_trip', { destinations: ['Rome'], avoid: 'Colosseum' }, /avoid: Invalid input/],
      ['plan_trip', { destinations: ['Rome'], avoid: [123] }, /avoid\.0: Invalid input/],
      ['plan_trip', { destinations: ['Rome'], avoid: names.slice(0, 25) }, /avoid: at most 24 items/],
      ['export_trip', { destinations: ['Rome'], format: 'markdown', avoid: names.slice(0, 25) }, /avoid: at most 24 items/],
    ];
    for (const [name, args, want] of cases) {
      const r = await call(name, args);
      assert.equal(r.isError, true, `${name} ${JSON.stringify(args).slice(0, 80)} should be refused`);
      assert.match(r.text, /^Input validation error: Invalid arguments for tool /, r.text);
      assert.match(r.text, want, r.text);
    }
    // 24 is accepted.
    const full = await call('plan_trip', { destinations: ['Rome', 'Lisbon'], days: 6, avoid: names.slice(0, MAX_AVOID) });
    assert.equal(full.isError, undefined, full.text);
    // The engine reads 24 of 25 and says how many it left out.
    const trip = planTrip({ destinations: ['Rome', 'Lisbon'], days: 6, avoid: names.slice(0, 25) });
    assert.ok(trip.warnings.some((w) => w.includes(`Only the first ${MAX_AVOID} avoided items were read; 1 more were left out.`)), trip.warnings.join('\n'));
    assert.equal(trip.avoid?.length, MAX_AVOID);
  } finally {
    await client.close();
  }
});

test('the tool carries avoid and leftOut in structuredContent and notes what was left out in the text', async () => {
  const [a, b] = InMemoryTransport.createLinkedPair();
  const server = createServer();
  const client = new Client({ name: 'avoid-text-test', version: '0' });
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
    const r = await call('plan_trip', { destinations: ['Lisbon', 'Porto'], days: 5, avoid: ['Porto', 'Belem Tower'] });
    assert.equal(r.isError, undefined, r.text);
    const sc = r.structuredContent as {
      cities: { id: string }[];
      days: { destinationId: string; stops: { poiId: string }[] }[];
      avoid: string[];
      leftOut: { cities: { id: string; name: string; reason: string }[]; sights: { id: string; name: string; city: string }[] };
    };
    assert.deepEqual(sc.cities.map((c) => c.id), ['lisbon']);
    assert.deepEqual(sc.avoid, ['porto', 'lisbon-belem-tower']);
    assert.deepEqual(sc.leftOut.cities, [{ id: 'porto', name: 'Porto', reason: 'avoided' }]);
    assert.deepEqual(sc.leftOut.sights, [{ id: 'lisbon-belem-tower', name: 'Belem Tower', city: 'Lisbon', cityId: 'lisbon' }]);
    assert.ok(!sc.days.some((d) => d.stops.some((s) => s.poiId === 'lisbon-belem-tower')));
    assert.match(r.text, /Left out: Porto \(city\); Belem Tower \(Lisbon\)\./, r.text);

    // Unknown item: a tool error naming it.
    const bad = await call('plan_trip', { destinations: ['Rome'], avoid: ['Foo Bar Landmark'] });
    assert.equal(bad.isError, true);
    assert.match(bad.text, /Avoid not in the TripCanvas dataset: Foo Bar Landmark/);

    // Conflict: a tool error naming the sight.
    const clash = await call('plan_trip', { destinations: ['Rome'], mustSee: ['Colosseum'], avoid: ['Colosseum'] });
    assert.equal(clash.isError, true);
    assert.match(clash.text, /Colosseum and Roman Forum/);

    // export_trip takes the same argument: the Markdown leaves the sight out and carries leftOut.
    const md = await call('export_trip', { destinations: ['Rome'], days: 2, avoid: ['Colosseum'], format: 'markdown' });
    assert.equal(md.isError, undefined, md.text);
    assert.ok(!/^- \*\*\d\d:\d\d-\d\d:\d\d\*\* Colosseum and Roman Forum/m.test(md.text), md.text);
    assert.match(md.text, /Left out Colosseum and Roman Forum \(Rome\): it was in avoid\./);
    const esc = md.structuredContent as { avoid?: string[]; leftOut?: { sights: { id: string }[] } };
    assert.deepEqual(esc.avoid, ['rome-colosseum']);
    assert.deepEqual(esc.leftOut?.sights.map((s) => s.id), ['rome-colosseum']);
  } finally {
    await client.close();
  }
});
