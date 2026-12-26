// Rail route options (round 39): `railOptions` answers "how do I get from city A to city B by
// rail?" from the shipped rail graph only — direct links first, then every one-change route via a
// hub with a direct link to both ends, fastest first, each with hours, distance in km and notes.
// Nothing is invented: every leg is a link in RAIL_LINKS with its sourced hours. These tests pin
// the real example routes, the edge cases (same city, unknown city, no route, a multi-change
// fastest route, the limit) and check every pair of destinations on the graph against the graph.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { allDestinations } from '../src/data.js';
import { haversineKm } from '../src/engine/geo.js';
import { PlanError } from '../src/engine/planner.js';
import { DISCLAIMER } from '../src/engine/provenance.js';
import {
  CHANGE_HOURS,
  RAIL_LINKS,
  RAIL_NETWORK,
  RAIL_NODES,
  railLinkHours,
  railNeighbours,
  railRoute,
} from '../src/engine/rail.js';
import {
  RAIL_CHANGE_MINUTES,
  RAIL_OPTIONS_DEFAULT_LIMIT,
  RAIL_OPTIONS_MAX_LIMIT,
  RAIL_OPTIONS_NOTE,
  railOptions,
  railOptionsSummary,
} from '../src/engine/railoptions.js';

const dests = allDestinations();
const byName = new Map(dests.map((d) => [d.name, d]));
const onRail = dests.filter((d) => railNeighbours(d.id).length > 0);
const key = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);
const links = new Map(RAIL_LINKS.map(([a, b, h]) => [key(a, b), h]));

/** Expected one-change minutes from the graph's own links and the 45-minute allowance. */
const viaMinutes = (a: string, hub: string, b: string): number =>
  Math.round(railLinkHours(a, hub)! * 60) + RAIL_CHANGE_MINUTES + Math.round(railLinkHours(hub, b)! * 60);

test('London to Paris: the direct link comes first, then one-change routes via Brussels and Amsterdam, fastest first', () => {
  const r = railOptions({ from: 'London', to: 'Paris' });
  assert.equal(r.kind, 'rail-options');
  assert.equal(r.status, 'ok');
  assert.deepEqual(r.from, { id: 'london', name: 'London', country: 'United Kingdom' });
  assert.deepEqual(r.to, { id: 'paris', name: 'Paris', country: 'France' });
  assert.equal(r.limit, RAIL_OPTIONS_DEFAULT_LIMIT);
  assert.equal(r.totalOneChange, 2);
  assert.equal(r.fastest, undefined, 'the fastest route is the direct link, already first');
  assert.equal(r.notes, undefined);

  assert.deepEqual(r.options.map((o) => [o.changes, o.via, o.hours, o.km]), [
    [0, [], 2.3, 344],
    [1, ['Brussels'], 4.2, 582],
    [1, ['Amsterdam'], 8.1, 788],
  ]);
  // A direct option is one leg straight from the link, with the straight-line distance.
  const direct = r.options[0];
  assert.deepEqual(direct.legs, [{ from: 'London', to: 'Paris', hours: 2.3, km: 344 }]);
  assert.deepEqual(direct.notes, ['No change of train.']);
  assert.equal(344, Math.round(haversineKm(RAIL_NODES.london, RAIL_NODES.paris)));
  // One change: two real links, 45 minutes added, km = the two legs' distances added.
  const brussels = r.options[1];
  assert.deepEqual(brussels.legs, [
    { from: 'London', to: 'Brussels', hours: 2, km: 320 },
    { from: 'Brussels', to: 'Paris', hours: 1.4, km: 262 },
  ]);
  assert.equal(582, 320 + 262);
  assert.equal(brussels.hours, 4.2, '2 h + 45 min + 1.4 h = 4.15 h, rounded to 4.2');
  assert.deepEqual(brussels.notes, ['Allow about 45 min for the change at Brussels.', '1.9 h slower than the direct service.']);
  assert.deepEqual(r.options[2].notes, ['Allow about 45 min for the change at Amsterdam.', '5.8 h slower than the direct service.']);

  const text = railOptionsSummary(r).split('\n');
  assert.equal(text[0], 'Rail options from London to Paris, direct links first, then one-change routes, fastest first:');
  assert.equal(text[1], '1. Direct: London to Paris, 2.3 h, 344 km. No change of train.');
  assert.equal(
    text[2],
    '2. One change at Brussels: London to Brussels (2 h), then Brussels to Paris (1.4 h); 4.2 h on the rails including 45 min for the change, 582 km. Allow about 45 min for the change at Brussels. 1.9 h slower than the direct service.',
  );
  assert.equal(
    text[3],
    '3. One change at Amsterdam: London to Amsterdam (4 h), then Amsterdam to Paris (3.3 h); 8.1 h on the rails including 45 min for the change, 788 km. Allow about 45 min for the change at Amsterdam. 5.8 h slower than the direct service.',
  );
  assert.equal(text[4], RAIL_OPTIONS_NOTE);
  assert.equal(text[5], DISCLAIMER);
  assert.equal(text.length, 6);
});

test('no direct link: one-change routes only, fastest first, with the change and time in the notes', () => {
  // Edinburgh has one link (to London); London links to Amsterdam, so London is the only change.
  const edinburgh = railOptions({ from: 'Edinburgh', to: 'Amsterdam' });
  assert.equal(edinburgh.status, 'ok');
  assert.equal(edinburgh.totalOneChange, 1);
  assert.equal(edinburgh.fastest, undefined, 'the graph fastest is this same one-change route');
  assert.deepEqual(edinburgh.options, [
    {
      changes: 1,
      via: ['London'],
      legs: [
        { from: 'Edinburgh', to: 'London', hours: 4.4, km: 534 },
        { from: 'London', to: 'Amsterdam', hours: 4, km: 358 },
      ],
      hours: 9.2,
      km: 892,
      notes: ['Allow about 45 min for the change at London.'],
    },
  ]);
  assert.equal(edinburgh.options[0].hours, railRoute('edinburgh', 'amsterdam')!.hours);
  assert.match(railOptionsSummary(edinburgh), /^Rail options from Edinburgh to Amsterdam, direct links first, then one-change routes, fastest first:\n1\. One change at London: /);

  // Fez to Marrakech has no direct link: Casablanca (7.0 h) beats Rabat (7.6 h), the guides' 7 h route.
  const morocco = railOptions({ from: 'Fez', to: 'Marrakech' });
  assert.deepEqual(morocco.options.map((o) => [o.via, o.hours, o.km]), [
    [['Casablanca'], 7, 465],
    [['Rabat'], 7.6, 456],
  ]);
  assert.equal(morocco.options[0].hours, railRoute('fez', 'marrakech')!.hours);
  assert.equal(railRoute('fez', 'marrakech')!.via[0], 'Casablanca');
  // Hanoi to Ho Chi Minh City: Hoi An (Da Nang station) 32.4 h, then Hue 32.5 h; no direct link carried.
  const vietnam = railOptions({ from: 'Hanoi', to: 'Ho Chi Minh City' });
  assert.deepEqual(vietnam.options.map((o) => [o.via, o.hours]), [
    [['Hoi An'], 32.4],
    [['Hue'], 32.5],
  ]);
  assert.equal(vietnam.options[0].hours, railRoute('hanoi', 'ho-chi-minh-city')!.hours);
});

test('rail hubs that are not destinations can be either end or the change city, and say so', () => {
  // Frankfurt is a hub: its own link to Berlin plus Hamburg and Munich as changes.
  const frankfurt = railOptions({ from: 'Frankfurt', to: 'Berlin' });
  assert.deepEqual(frankfurt.from, { id: 'frankfurt', name: 'Frankfurt', hub: true });
  assert.deepEqual(frankfurt.to, { id: 'berlin', name: 'Berlin', country: 'Germany' });
  assert.deepEqual(frankfurt.notes, [
    'Frankfurt is a rail hub in the dataset, not a destination city.',
    'Showing the 5 fastest of 6 one-change routes in the dataset (limit 5, up to 10); raise limit to see more.',
  ]);
  assert.deepEqual(frankfurt.options.map((o) => [o.changes, o.via, o.hours]), [
    [0, [], 4.1],
    [1, ['Hamburg'], 6.3],
    [1, ['Munich'], 8],
    [1, ['Amsterdam'], 11],
    [1, ['Basel'], 11.1],
    [1, ['Paris'], 12.4],
  ]);
  assert.equal(frankfurt.totalOneChange, 6);
  assert.equal(railOptions({ from: 'Frankfurt', to: 'Berlin', limit: 10 }).options.length, 7);
  assert.match(railOptionsSummary(frankfurt), /Frankfurt is a rail hub in the dataset, not a destination city\./);

  // New Delhi is the hub's alias; it resolves to the graph node delhi and keeps the hub note.
  const delhi = railOptions({ from: 'New Delhi', to: 'Jaipur' });
  assert.deepEqual(delhi.from, { id: 'delhi', name: 'Delhi', hub: true });
  assert.deepEqual(delhi.options.map((o) => [o.changes, o.via, o.hours]), [
    [0, [], 3.5],
    [1, ['Mumbai'], 33.2],
  ]);
  assert.ok(delhi.options[1].notes.includes('29.7 h slower than the direct service.'));
  assert.deepEqual(delhi.notes, ['Read "New Delhi" as Delhi, a rail hub in the dataset (not a destination city).']);

  // A hub can be the destination too: Taipei to Hualien is a direct link to the Hualien hub.
  const taiwan = railOptions({ from: 'Taipei', to: 'Hualien' });
  assert.deepEqual(taiwan.to, { id: 'hualien', name: 'Hualien', hub: true });
  assert.equal(taiwan.status, 'ok');
  assert.equal(taiwan.totalOneChange, 0);
  assert.deepEqual(taiwan.options.map((o) => [o.changes, o.hours, o.km]), [[0, 2, 118]]);
  assert.deepEqual(taiwan.notes, ['Hualien is a rail hub in the dataset, not a destination city.']);

  // A one-change route through a hub that is not a destination: Madrid to Porto changes at Vigo.
  const vigo = railOptions({ from: 'Madrid', to: 'Porto' });
  assert.deepEqual(vigo.options.map((o) => [o.via, o.hours, o.km]), [
    [['Vigo'], 7.5, 584],
    [['Lisbon'], 13.7, 776],
  ]);
  assert.deepEqual(vigo.options[0].notes, [
    'Allow about 45 min for the change at Vigo.',
    'Vigo is a rail hub in the dataset, not a destination city.',
  ]);
  assert.equal(vigo.options[0].hours, railRoute('madrid', 'porto')!.hours);
  // "Frankfurt am Main" is accepted as an alias and noted; a hub read by a prefix says it was read.
  const main = railOptions({ from: 'Frankfurt am Main', to: 'Berlin' });
  assert.deepEqual(main.from, { id: 'frankfurt', name: 'Frankfurt', hub: true });
  assert.equal(main.notes![0], 'Read "Frankfurt am Main" as Frankfurt, a rail hub in the dataset (not a destination city).');
  const pref = railOptions({ from: 'Veron', to: 'Venice' });
  assert.deepEqual(pref.from, { id: 'verona', name: 'Verona', hub: true });
  assert.ok(pref.notes?.some((n) => /^Read "Veron" as Verona, a rail hub in the dataset \(not a destination city\)\.$/.test(n)));
});

test('a one-change route faster than the direct link is noted, and the direct link still comes first', () => {
  // Munich to Venice: the direct link is 9 h; via Verona (a hub) is 5.4 + 0.75 + 1.2 = 7.35 h.
  assert.ok(railLinkHours('verona', 'munich')! + CHANGE_HOURS + railLinkHours('verona', 'venice')! < railLinkHours('munich', 'venice')!);
  const r = railOptions({ from: 'Munich', to: 'Venice' });
  assert.equal(r.status, 'ok');
  assert.deepEqual(r.options.map((o) => [o.changes, o.via, o.hours, o.km]), [
    [0, [], 9, 305],
    [1, ['Verona'], 7.4, 408],
    [1, ['Vienna'], 11.8, 791],
  ]);
  assert.deepEqual(r.options[1].notes, [
    'Allow about 45 min for the change at Verona.',
    '1.6 h faster than the direct service.',
    'Verona is a rail hub in the dataset, not a destination city.',
  ]);
  assert.deepEqual(r.options[2].notes, ['Allow about 45 min for the change at Vienna.', '2.8 h slower than the direct service.']);
  assert.equal(r.fastest, undefined, 'via Verona is a one-change route, so it is listed as an option');
  assert.equal(railRoute('munich', 'venice')!.hours, 7.4);
  assert.equal(railRoute('munich', 'venice')!.via[0], 'Verona');
  const lines = railOptionsSummary(r).split('\n');
  assert.match(lines[1], /^1\. Direct: Munich to Venice, 9 h, 305 km\. No change of train\.$/);
  assert.match(lines[2], /^2\. One change at Verona: .* 7\.4 h on the rails including 45 min for the change, 408 km\. /);
});

test('the fastest route with two or more changes is returned as fastest, never mixed into options', () => {
  // Amsterdam to Rome has no direct link and no hub linked to both: the graph's fastest route is
  // Paris, Milan with 2 changes (15.2 h). status is changes-only and the text shows that route.
  const rome = railOptions({ from: 'Amsterdam', to: 'Rome' });
  assert.equal(rome.status, 'changes-only');
  assert.equal(rome.options.length, 0);
  assert.equal(rome.totalOneChange, 0);
  const route = railRoute('amsterdam', 'rome')!;
  assert.deepEqual(route.via, ['Paris', 'Milan']);
  assert.equal(route.hours, 15.2);
  assert.ok(rome.fastest);
  assert.equal(rome.fastest.changes, 2);
  assert.deepEqual(rome.fastest.via, ['Paris', 'Milan']);
  assert.equal(rome.fastest.hours, route.hours);
  assert.deepEqual(rome.fastest.legs.map((l) => [l.from, l.to, l.hours]), [
    ['Amsterdam', 'Paris', 3.3],
    ['Paris', 'Milan', 7.2],
    ['Milan', 'Rome', 3.2],
  ]);
  assert.equal(rome.fastest.km, 430 + 639 + 478);
  assert.deepEqual(rome.fastest.notes, ['Allow about 45 min for each change at Paris and Milan.']);
  assert.equal(rome.notes, undefined, 'no duplicate note when there are no options');
  const text = railOptionsSummary(rome).split('\n');
  assert.equal(text[0], 'No direct service or one-change rail route from Amsterdam to Rome in the dataset. The fastest route on the rail graph needs two changes:');
  assert.equal(
    text[1],
    '1. Two changes at Paris and Milan: Amsterdam to Paris (3.3 h), Paris to Milan (7.2 h), Milan to Rome (3.2 h); 15.2 h on the rails including 45 min per change, 1547 km. Allow about 45 min for each change at Paris and Milan.',
  );
  assert.equal(text[2], RAIL_OPTIONS_NOTE);
  assert.equal(text[3], DISCLAIMER);

  // Munich to Naples has one one-change route (Venice, 14.8 h), yet the graph's fastest is two
  // changes via Verona and Florence (11.2 h): options keep the one-change route, fastest carries
  // the quicker multi-change route, and the text says so.
  const naples = railOptions({ from: 'Munich', to: 'Naples' });
  assert.equal(naples.status, 'ok');
  assert.deepEqual(naples.options.map((o) => [o.changes, o.via, o.hours, o.km]), [[1, ['Venice'], 14.8, 840]]);
  assert.ok(naples.fastest);
  assert.equal(naples.fastest.changes, 2);
  assert.deepEqual(naples.fastest.via, ['Verona', 'Florence']);
  assert.equal(naples.fastest.hours, railRoute('munich', 'naples')!.hours);
  assert.equal(naples.fastest.hours, 11.2);
  assert.equal(naples.fastest.km, 304 + 186 + 409);
  assert.deepEqual(naples.fastest.notes, [
    'Allow about 45 min for each change at Verona and Florence.',
    'Verona is a rail hub in the dataset, not a destination city.',
  ]);
  assert.deepEqual(naples.notes, [
    'The fastest route on the rail graph needs two changes (via Verona and Florence) and takes 11.2 h (899 km); it is not a direct or one-change route.',
  ]);
  const naplesText = railOptionsSummary(naples).split('\n');
  assert.match(naplesText[1], /^1\. One change at Venice: /);
  assert.equal(naplesText[2], naples.notes![0]);
});

test('limit caps the one-change routes, never the direct link; ties are broken by hub name', () => {
  // Basel to Zurich: direct 0.9 h plus 9 one-change routes through its many neighbours.
  const all = railOptions({ from: 'Basel', to: 'Zurich', limit: RAIL_OPTIONS_MAX_LIMIT });
  assert.equal(all.status, 'ok');
  assert.equal(all.totalOneChange, 9);
  assert.equal(all.options.length, 10, '9 one-change routes plus the direct link');
  assert.deepEqual(all.options.map((o) => o.via[0] ?? 'direct'), [
    'direct', 'Lucerne', 'Bern', 'Interlaken', 'Visp', 'Lausanne', 'Lugano', 'Frankfurt', 'Paris', 'Milan',
  ]);
  assert.equal(all.notes, undefined, 'nothing cut, so no cut note');
  for (let i = 2; i < all.options.length; i++) {
    assert.ok(all.options[i].hours >= all.options[i - 1].hours, 'one-change routes are fastest first');
  }
  // Default limit 5: direct + the 5 fastest one-change routes, with a note saying 4 were left out.
  const five = railOptions({ from: 'Basel', to: 'Zurich' });
  assert.equal(five.options.length, 6);
  assert.equal(five.totalOneChange, 9);
  assert.deepEqual(five.options.map((o) => o.via[0] ?? 'direct'), ['direct', 'Lucerne', 'Bern', 'Interlaken', 'Visp', 'Lausanne']);
  assert.deepEqual(five.notes, ['Showing the 5 fastest of 9 one-change routes in the dataset (limit 5, up to 10); raise limit to see more.']);
  assert.equal(railOptionsSummary(five).split('\n').includes(five.notes![0]), true);
  // limit 1: direct + one one-change route. limit 10 at the cap still cuts nothing.
  const one = railOptions({ from: 'Basel', to: 'Zurich', limit: 1 });
  assert.deepEqual(one.options.map((o) => o.via[0] ?? 'direct'), ['direct', 'Lucerne']);
  assert.match(one.notes![0], /^Showing the 1 fastest of 9 one-change routes .*; raise limit to see more\.$/);
  // No direct link: limit still caps the one-change routes (Fez-Marrackech has 2, both fit).
  assert.equal(railOptions({ from: 'Fez', to: 'Marrakech', limit: 1 }).options.length, 1);

  // Ties on hours: Paris to Milan is 8.15 h via Basel and via Zurich (both 8.2 h): Basel first by name.
  const milan = railOptions({ from: 'Paris', to: 'Milan' });
  assert.deepEqual(milan.options.map((o) => [o.changes, o.via, o.hours, o.km]), [
    [0, [], 7.2, 639],
    [1, ['Basel'], 8.2, 674],
    [1, ['Zurich'], 8.2, 704],
    [1, ['Geneva'], 8.4, 660],
  ]);
  assert.equal(viaMinutes('paris', 'basel', 'milan'), 489);
  assert.equal(viaMinutes('paris', 'zurich', 'milan'), 489);
  assert.equal(Math.round(viaMinutes('paris', 'basel', 'milan') / 6), 82, '489 min rounds to 8.2 h');
  // Berlin to Budapest: Munich and Prague tie at 11.8 h after Vienna (11.5 h).
  assert.deepEqual(railOptions({ from: 'Berlin', to: 'Budapest' }).options.map((o) => [o.via[0] ?? 'direct', o.hours]), [
    ['direct', 11],
    ['Vienna', 11.5],
    ['Munich', 11.8],
    ['Prague', 11.8],
  ]);

  // Bad limits: the engine refuses anything but a whole number from 1 to 10.
  for (const limit of [0, -1, 11, 1.5, Number.NaN, Number.POSITIVE_INFINITY, '5' as unknown as number, null as unknown as number]) {
    assert.throws(
      () => railOptions({ from: 'Paris', to: 'Milan', limit }),
      (e: unknown) => e instanceof PlanError && /^limit must be a whole number from 1 to 10\.$/.test(e.message),
      `limit ${String(limit)}`,
    );
  }
  assert.equal(RAIL_OPTIONS_DEFAULT_LIMIT, 5);
  assert.equal(RAIL_OPTIONS_MAX_LIMIT, 10);
});

test('same city is a plain answer, not an error', () => {
  for (const [from, to] of [['Tokyo', 'Tokyo'], ['Lisboa', 'Lisbon'], ['NYC', 'new-york']]) {
    const r = railOptions({ from, to });
    assert.equal(r.status, 'same-city', `${from} to ${to}`);
    assert.equal(r.from.id, r.to.id);
    assert.deepEqual(r.options, []);
    assert.equal(r.totalOneChange, 0);
    assert.equal(r.fastest, undefined);
    const text = railOptionsSummary(r);
    assert.match(text, /^Same city: both names are (Tokyo|Lisbon|New York), so there is no rail journey to plan\. Pick two different cities\.\n/);
    assert.ok(text.endsWith(DISCLAIMER));
    assert.ok(!text.includes(RAIL_OPTIONS_NOTE), 'no rail hours are quoted, so no rail caveat');
  }
  // A country resolves to its best-covered city and says so; Italy to Rome is then the same city.
  const italy = railOptions({ from: 'Italy', to: 'Rome' });
  assert.equal(italy.status, 'same-city');
  assert.equal(italy.from.id, 'rome');
  assert.deepEqual(italy.notes, ['Italy is a country, so Rome (its best-covered city) was used.']);
  assert.equal(
    railOptionsSummary(italy).split('\n')[1],
    'Italy is a country, so Rome (its best-covered city) was used.',
  );
});

test('unknown cities are PlanErrors with close matches, and blank input names what is missing', () => {
  assert.throws(
    () => railOptions({ from: 'Atlantis', to: 'Paris' }),
    (e: unknown) => e instanceof PlanError && e.message === 'Not in the TripCanvas dataset yet: Atlantis. Did you mean: Athens, Lucerne, Tunis?',
  );
  assert.throws(
    () => railOptions({ from: 'Paris', to: 'Atlantis' }),
    (e: unknown) => e instanceof PlanError && /^Not in the TripCanvas dataset yet: Atlantis\./.test(e.message),
  );
  // A misspelt hub is suggested from the hubs, not only from the destinations.
  assert.throws(
    () => railOptions({ from: 'Frankfort', to: 'Berlin' }),
    (e: unknown) => e instanceof PlanError && e.message === 'Not in the TripCanvas dataset yet: Frankfort. Did you mean: Frankfurt?',
  );
  assert.throws(
    () => railOptions({ from: 'Tokyo', to: 'Veronna' }),
    (e: unknown) => e instanceof PlanError && e.message === 'Not in the TripCanvas dataset yet: Veronna. Did you mean: Vienna, Verona?',
  );
  // A city name the dataset does not cover has no guess when none is close.
  assert.throws(
    () => railOptions({ from: 'Bologna', to: 'Paris' }),
    (e: unknown) => e instanceof PlanError && e.message === 'Not in the TripCanvas dataset yet: Bologna.',
  );
  // Blank and missing city names name the field.
  for (const [bad, pattern] of [
    [{ from: '', to: 'Paris' }, /^Give a city to start from, for example London\.$/],
    [{ from: '   ', to: 'Paris' }, /^Give a city to start from, for example London\.$/],
    [{ from: 'Paris', to: '' }, /^Give a destination city, for example Paris\.$/],
    [{ from: 'Paris', to: '  ' }, /^Give a destination city, for example Paris\.$/],
    [{ from: 42 as unknown as string, to: 'Paris' }, /^Give a city to start from, for example London\.$/],
    [{ from: 'Paris', to: null as unknown as string }, /^Give a destination city, for example Paris\.$/],
  ] as Array<[Record<string, unknown>, RegExp]>) {
    assert.throws(() => railOptions(bad as unknown as { from: string; to: string }), (e: unknown) => e instanceof PlanError && pattern.test(e.message), JSON.stringify(bad));
  }
  // Hostile text is cleaned and clipped before it is echoed back.
  const hostile = 'Atlantis\u202e\u0000' + 'x'.repeat(300);
  assert.throws(
    () => railOptions({ from: hostile, to: 'Paris' }),
    (e: unknown) => {
      assert.ok(e instanceof PlanError);
      assert.ok(e.message.startsWith('Not in the TripCanvas dataset yet: Atlantis '), e.message);
      assert.ok(e.message.length < 110, `message length ${e.message.length}`);
      assert.ok(!/[\u0000\u202e]/.test(e.message), 'control and bidi characters are removed');
      return true;
    },
  );
});

test('a typo and a country read are noted, like plan_trip', () => {
  const typo = railOptions({ from: 'Kyotoo', to: 'Osaka' });
  assert.equal(typo.from.id, 'kyoto');
  assert.deepEqual(typo.notes, ['Read "Kyotoo" as Kyoto.']);
  assert.match(railOptionsSummary(typo), /Read "Kyotoo" as Kyoto\./);
  // A country is read as its best-covered city, with a note for each end.
  const countries = railOptions({ from: 'Italy', to: 'France' });
  assert.equal(countries.from.id, 'rome');
  assert.equal(countries.to.id, 'paris');
  assert.deepEqual(countries.notes, [
    'Italy is a country, so Rome (its best-covered city) was used.',
    'France is a country, so Paris (its best-covered city) was used.',
  ]);
  assert.deepEqual(countries.options.map((o) => [o.changes, o.via, o.hours]), [[1, ['Milan'], 11.2]]);
});

test('no route is said honestly: different networks, a city off the network, or both, with what is possible', () => {
  // Tokyo (Japan) to Paris (Europe): different networks. Each end's rail reach is listed.
  const tokyoParis = railOptions({ from: 'Tokyo', to: 'Paris' });
  assert.equal(tokyoParis.status, 'no-route');
  assert.deepEqual(tokyoParis.options, []);
  assert.equal(tokyoParis.totalOneChange, 0);
  assert.equal(tokyoParis.fastest, undefined);
  assert.equal(tokyoParis.notes!.length, 3);
  assert.equal(
    tokyoParis.notes![0],
    'No rail route is carried between Tokyo and Paris: Tokyo is on the Japan network and Paris is on the Europe network, and the dataset has no rail link between the two networks.',
  );
  assert.equal(tokyoParis.notes![1], 'From Tokyo the rail graph reaches 7 places, fastest Hakone (1.4 h), Kyoto (2.2 h), Kanazawa (2.5 h) and 4 more.');
  assert.match(tokyoParis.notes![2], /^From Paris the rail graph reaches \d+ places, fastest Brussels \(1\.4 h\), London \(2\.3 h\), /);
  const text = railOptionsSummary(tokyoParis).split('\n');
  assert.equal(text[0], 'No rail route from Tokyo to Paris in the dataset.');
  assert.deepEqual(text.slice(1, -2), tokyoParis.notes);
  assert.equal(text[text.length - 2], RAIL_OPTIONS_NOTE);
  assert.equal(text[text.length - 1], DISCLAIMER);

  // Tokyo to New York: New York is not on a rail network at all; the coverage list says what exists.
  const newYork = railOptions({ from: 'Tokyo', to: 'New York' });
  assert.equal(newYork.status, 'no-route');
  assert.equal(
    newYork.notes![0],
    'No rail route is carried between Tokyo and New York: New York is not on a rail network in the dataset (the dataset carries rail for 58 destination cities in Japan, Korea, China, Taiwan, India, Morocco, Vietnam and Europe).',
  );
  assert.match(newYork.notes![1], /^From Tokyo the rail graph reaches 7 places, /);
  // The other way round lists Tokyo's reach only, and stays the same answer in reverse.
  const reverse = railOptions({ from: 'New York', to: 'Tokyo' });
  assert.equal(reverse.status, 'no-route');
  assert.equal(reverse.notes![0], 'No rail route is carried between New York and Tokyo: New York is not on a rail network in the dataset (the dataset carries rail for 58 destination cities in Japan, Korea, China, Taiwan, India, Morocco, Vietnam and Europe).');
  assert.match(reverse.notes![1], /^From Tokyo the rail graph reaches 7 places, /);

  // Neither on a rail network: no reach line, no rail caveat (no rail hours are quoted).
  const neither = railOptions({ from: 'New York', to: 'Rio de Janeiro' });
  assert.equal(neither.status, 'no-route');
  assert.deepEqual(neither.notes, [
    'No rail route is carried between New York and Rio de Janeiro: neither is on a rail network in the dataset (the dataset carries rail for 58 destination cities in Japan, Korea, China, Taiwan, India, Morocco, Vietnam and Europe).',
  ]);
  const neitherText = railOptionsSummary(neither).split('\n');
  assert.equal(neitherText[0], 'No rail route from New York to Rio de Janeiro in the dataset.');
  assert.equal(neitherText[1], neither.notes![0]);
  assert.equal(neitherText[2], DISCLAIMER);
  assert.ok(!neitherText.includes(RAIL_OPTIONS_NOTE));

  // Every rail network has a name in the no-route explanation.
  const networks = [...new Set(Object.values(RAIL_NETWORK))];
  const labels: Record<string, string> = {
    japan: 'Japan', korea: 'Korea', china: 'China', taiwan: 'Taiwan', india: 'India', morocco: 'Morocco', vietnam: 'Vietnam', europe: 'Europe',
  };
  assert.deepEqual(Object.keys(labels).sort(), [...networks].sort(), 'a label for every network in rail.ts');
  for (const net of networks) {
    const city = onRail.find((d) => RAIL_NETWORK[d.countryCode] === net)!;
    const other = onRail.find((d) => RAIL_NETWORK[d.countryCode] !== net)!;
    const rr = railOptions({ from: city.name, to: other.name });
    assert.equal(rr.status, 'no-route', `${city.name} to ${other.name} is across networks`);
    assert.ok(rr.notes![0].includes(`is on the ${labels[net]} network`), rr.notes![0]);
  }
});

test('every leg is a shipped link: all 633 same-network destination pairs build only from RAIL_LINKS', () => {
  let ok = 0;
  let changesOnly = 0;
  let withMultiFastest = 0;
  let withFasterOneChange = 0;
  for (let i = 0; i < onRail.length; i++) {
    for (let j = i + 1; j < onRail.length; j++) {
      const a = onRail[i];
      const b = onRail[j];
      if (RAIL_NETWORK[a.countryCode] !== RAIL_NETWORK[b.countryCode]) continue;
      const r = railOptions({ from: a.name, to: b.name, limit: RAIL_OPTIONS_MAX_LIMIT });
      const route = railRoute(a.id, b.id)!;
      assert.ok(route, `${a.name} to ${b.name} has a graph route`);
      assert.notEqual(r.status, 'same-city');
      assert.notEqual(r.status, 'no-route');
      assert.ok(r.options.length > 0 || r.status === 'changes-only', `${a.name} to ${b.name}`);

      // Why the pair is built the way it is, straight from the graph.
      const direct = links.get(key(a.id, b.id));
      const toN = new Set(railNeighbours(b.id));
      const hubs = railNeighbours(a.id).filter((h) => h !== a.id && h !== b.id && toN.has(h));
      assert.equal(r.totalOneChange, hubs.length, `${a.name} to ${b.name}: one-change count`);
      const notice = r.options.filter((o) => o.changes === 0);
      const one = r.options.filter((o) => o.changes === 1);
      assert.equal(notice.length, direct === undefined ? 0 : 1, `${a.name} to ${b.name}: direct count`);
      assert.ok(one.length <= RAIL_OPTIONS_MAX_LIMIT);
      assert.equal(one.length, Math.min(hubs.length, RAIL_OPTIONS_MAX_LIMIT), `${a.name} to ${b.name}: limit covers every hub at 10`);
      assert.equal(r.options.length, notice.length + one.length);
      assert.ok(r.options.slice(0, notice.length).every((o) => o.changes === 0), 'direct links come first');

      // Every option: legs are links of the graph with their exact hours; totals add up.
      for (const o of r.options) {
        assert.ok(o.legs.length === o.changes + 1, `${a.name} to ${b.name}: changes + 1 legs`);
        assert.equal(o.via.length, o.changes);
        for (const l of o.legs) {
          const link = links.get(key(nodeId(l.from), nodeId(l.to)));
          assert.ok(link !== undefined, `${l.from} to ${l.to} is a link in RAIL_LINKS`);
          assert.equal(l.hours, link, `${l.from} to ${l.to} hours come from RAIL_LINKS`);
          assert.ok(l.km > 0);
        }
        assert.equal(o.km, o.legs.reduce((s, l) => s + l.km, 0), `${a.name} to ${b.name}: km is the legs summed`);
        assert.ok(o.km >= Math.round(haversineKm(RAIL_NODES[a.id], RAIL_NODES[b.id])), 'never less than the direct line');
        if (o.changes === 0) {
          assert.equal(o.hours, direct);
          assert.equal(o.legs[0].km, Math.round(haversineKm(RAIL_NODES[a.id], RAIL_NODES[b.id])));
          assert.deepEqual(o.notes, ['No change of train.']);
        } else {
          const hub = nodeId(o.via[0]);
          assert.ok(hubs.includes(hub), `${a.name} to ${b.name}: via ${o.via[0]} is a common neighbour`);
          assert.equal(o.legs[0].hours, railLinkHours(a.id, hub));
          assert.equal(o.legs[1].hours, railLinkHours(hub, b.id));
          assert.equal(o.hours, Math.round(viaMinutes(a.id, hub, b.id) / 6) / 10);
          assert.equal(o.legs[0].km, Math.round(haversineKm(RAIL_NODES[a.id], RAIL_NODES[hub])));
          assert.equal(o.legs[1].km, Math.round(haversineKm(RAIL_NODES[hub], RAIL_NODES[b.id])));
          assert.ok(o.notes[0].startsWith('Allow about 45 min for the change at '));
          if (direct !== undefined) {
            const diff = Math.round((direct - o.hours) * 10);
            if (diff > 0) {
              assert.ok(o.notes.some((n) => / faster than the direct service\.$/.test(n)));
              withFasterOneChange++;
            } else assert.ok(o.notes.some((n) => / slower than the direct service\.$/.test(n)));
          }
        }
      }
      // One-change routes sorted: minutes, then hub display name.
      for (let k = 1; k < one.length; k++) {
        const pa = viaMinutes(a.id, nodeId(one[k - 1].via[0]), b.id);
        const pb = viaMinutes(a.id, nodeId(one[k].via[0]), b.id);
        assert.ok(pa < pb || (pa === pb && one[k - 1].via[0].localeCompare(one[k].via[0]) <= 0), `${a.name} to ${b.name}: sorted`);
      }

      // fastest: exactly the graph's fastest route when it needs 2+ changes, else absent.
      if (route.via.length >= 2) {
        assert.ok(r.fastest, `${a.name} to ${b.name}: needs ${route.via.length} changes`);
        assert.equal(r.fastest.hours, route.hours);
        assert.deepEqual(r.fastest.via, route.via);
        assert.equal(r.fastest.changes, route.via.length);
        assert.ok(r.fastest.changes >= 2);
        assert.ok(r.fastest.legs.length === r.fastest.changes + 1);
        for (let k = 1; k < r.fastest.legs.length; k++) {
          assert.equal(r.fastest.legs[k - 1].to, r.fastest.legs[k].from, 'legs join end to end');
        }
        withMultiFastest++;
        // No direct or one-change route can be quicker than dijkstra's fastest.
        for (const o of r.options) assert.ok(o.hours >= r.fastest.hours, `${a.name} to ${b.name}: ${o.hours} < fastest ${r.fastest.hours}`);
      } else {
        assert.equal(r.fastest, undefined, `${a.name} to ${b.name}: fastest is one of the options`);
        const list = r.options.filter((o) => o.changes === 0 && route.via.length === 0)
          .concat(r.options.filter((o) => o.changes === 1 && o.via[0] === route.via[0]));
        assert.ok(list.some((o) => o.hours === route.hours), `${a.name} to ${b.name}: the graph fastest is listed`);
      }
      if (r.status === 'changes-only') changesOnly++;
      else ok++;

      // The reverse direction gives the same options, reversed leg for leg.
      const rev = railOptions({ from: b.name, to: a.name, limit: RAIL_OPTIONS_MAX_LIMIT });
      assert.equal(rev.status, r.status);
      assert.equal(rev.totalOneChange, r.totalOneChange);
      assert.deepEqual(rev.options.map((o) => [o.changes, o.via, o.hours, o.km]), r.options.map((o) => [o.changes, o.via, o.hours, o.km]));
      assert.deepEqual(rev.fastest && [rev.fastest.changes, [...rev.fastest.via].reverse(), rev.fastest.hours, rev.fastest.km], r.fastest && [r.fastest.changes, r.fastest.via, r.fastest.hours, r.fastest.km]);

      // The summary always ends with the note and the disclaimer, and lists one numbered line per option.
      const lines = railOptionsSummary(r).split('\n');
      assert.equal(lines[lines.length - 2], RAIL_OPTIONS_NOTE);
      assert.equal(lines[lines.length - 1], DISCLAIMER);
      assert.equal(lines.filter((l) => /^\d+\. /.test(l)).length, r.options.length + (r.status === 'changes-only' ? 1 : 0));
    }
  }
  assert.equal(ok + changesOnly, 633, '633 same-network destination pairs');
  assert.ok(ok > 0 && changesOnly > 0);
  assert.ok(withMultiFastest > 0, 'some pairs have a multi-change fastest route');
  assert.ok(withFasterOneChange > 0, 'one one-change route (Munich-Venice) beats its direct link');
  assert.equal(withFasterOneChange, 1);
});

test('every destination pair across networks or off the network is no-route and never invents an option', () => {
  const offRail = dests.filter((d) => railNeighbours(d.id).length === 0);
  assert.equal(offRail.length, dests.length - onRail.length);
  let checked = 0;
  for (const a of dests) {
    for (const b of dests) {
      if (a.id === b.id) continue;
      const cross = !onRail.includes(a) || !onRail.includes(b) || RAIL_NETWORK[a.countryCode] !== RAIL_NETWORK[b.countryCode];
      if (!cross) continue;
      const r = railOptions({ from: a.name, to: b.name });
      assert.equal(r.status, 'no-route', `${a.name} to ${b.name}`);
      assert.deepEqual(r.options, []);
      assert.equal(r.totalOneChange, 0);
      assert.equal(r.fastest, undefined);
      assert.ok(r.notes && r.notes.length >= 1);
      assert.ok(r.notes[0].startsWith(`No rail route is carried between ${a.name} and ${b.name}: `));
      checked++;
    }
  }
  assert.ok(checked > 1000, `checked ${checked} cross-network or off-network pairs`);
});

/** "Ho Chi Minh City" or "Hoi An" -> its node id; a hub's display name -> its id. */
function nodeId(name: string): string {
  const d = byName.get(name);
  if (d) return d.id;
  for (const id of Object.keys(RAIL_NODES)) {
    if (id === name || id.split('-').map((w) => w[0].toUpperCase() + w.slice(1)).join(' ') === name) return id;
  }
  throw new Error(`no node for ${name}`);
}

test('the note and constants are the graph\'s own: 45 minutes per change, 145 links', () => {
  assert.equal(RAIL_CHANGE_MINUTES, 45);
  assert.equal(RAIL_CHANGE_MINUTES, Math.round(CHANGE_HOURS * 60));
  assert.equal(RAIL_LINKS.length, 145);
  assert.match(RAIL_OPTIONS_NOTE, /45 min for each change of train/);
  assert.match(RAIL_OPTIONS_NOTE, /not a live timetable/);
  assert.match(RAIL_OPTIONS_NOTE, /straight-line city-centre distances along the route, not track length/);
});
