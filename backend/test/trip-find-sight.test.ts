// Find a sight anywhere in the dataset (round 33): `find_sight` searches every sight's name and id
// in all cities, ignoring case and accents and tolerating small typos, ranks exact names first and
// then prefix and substring hits by city name, narrows to one city when asked, and returns up to
// 20 matches with a no-match message that names close suggestions.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { allDestinations } from '../src/data.js';
import { FIND_SIGHT_LIMIT, FIND_SIGHT_QUERY_MAX, findSight, findSightSummary, type FindSightResult } from '../src/engine/findsight.js';
import { PlanError } from '../src/engine/planner.js';
import { DISCLAIMER } from '../src/engine/provenance.js';
import { createServer } from '../src/server.js';
import type { Destination } from '../src/types.js';

const dests = allDestinations();

async function connect() {
  const server = createServer();
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'find-sight-test', version: '0' });
  await Promise.all([server.connect(a), client.connect(b)]);
  return { client, close: () => client.close() };
}

type ToolResult = {
  isError?: boolean;
  content: Array<{ type: string; text?: string }>;
  structuredContent?: FindSightResult & { dataQuality?: { estimates: boolean; totalSights: number } };
};

test('find_sight lists the tool as read-only, closed-world and text only', async () => {
  const { client, close } = await connect();
  try {
    const tool = (await client.listTools()).tools.find((t) => t.name === 'find_sight');
    assert.ok(tool, 'find_sight is registered');
    assert.equal(tool.annotations?.readOnlyHint, true);
    assert.equal(tool.annotations?.openWorldHint, false);
    assert.equal(tool._meta?.ui, undefined, 'find_sight has no view');
    const props = tool.inputSchema.properties as Record<string, { type?: string; minLength?: number; maxLength?: number; description?: string }>;
    assert.deepEqual(Object.keys(props).sort(), ['city', 'query']);
    assert.deepEqual([...(tool.inputSchema.required ?? [])], ['query'], 'query is required');
    assert.equal(props.query.minLength, 1, 'query cannot be empty');
    assert.equal(props.query.maxLength, FIND_SIGHT_QUERY_MAX, 'query is capped at 60 characters in the schema');
    assert.match(props.city.description ?? '', /city/i);
    assert.match(tool.description ?? '', /202 cities/);
    assert.match(tool.description ?? '', /typos/);
  } finally {
    await close();
  }
});

test('"louvre" finds it in Paris, by name or by id, in any case', async () => {
  const { client, close } = await connect();
  try {
    const res = (await client.callTool({ name: 'find_sight', arguments: { query: 'louvre' } })) as ToolResult;
    assert.ok(!res.isError, res.content[0].text);
    const sc = res.structuredContent!;
    assert.equal(sc.query, 'louvre');
    assert.equal(sc.city, null);
    assert.deepEqual(sc.matches, [{ id: 'paris-louvre', name: 'Louvre Museum', city: 'Paris', country: 'France' }]);
    assert.equal(sc.dataQuality?.estimates, true);
    assert.deepEqual(Object.keys(sc).sort(), ['city', 'dataQuality', 'matches', 'query'], 'structuredContent is query, city, matches and dataQuality');

    const text = res.content[0].text!;
    const lines = text.split('\n');
    assert.equal(lines[0], 'Sights matching "louvre" (1):');
    assert.equal(lines[1], '1. Louvre Museum (paris-louvre), Paris, France.');
    assert.equal(lines[lines.length - 1], DISCLAIMER);

    // Case, extra spaces, the full name and the id all reach the same sight.
    for (const query of ['LOUVRE', '  Louvre  ', 'Louvre Museum', 'paris-louvre', 'Paris Louvre Museum']) {
      const r = findSight({ query });
      assert.equal(r.matches[0]?.id, 'paris-louvre', `${query} finds the Louvre`);
      assert.equal(r.matches[0]?.city, 'Paris');
    }
  } finally {
    await close();
  }
});

test('accents are ignored, in the data and in the query: "Sacre Coeur"', async () => {
  const { client, close } = await connect();
  try {
    // Paris has "Sacre-Coeur and Montmartre"; Algiers has "Sacré-Cœur Cathedral" (œ folded to oe).
    const res = (await client.callTool({ name: 'find_sight', arguments: { query: 'Sacre Coeur' } })) as ToolResult;
    assert.ok(!res.isError, res.content[0].text);
    const ids = res.structuredContent!.matches.map((m) => m.id);
    assert.deepEqual(ids, ['paris-sacre-coeur-montmartre', 'algiers-sacre-coeur']);
    assert.deepEqual(res.structuredContent!.matches[1], {
      id: 'algiers-sacre-coeur',
      name: 'Sacré-Cœur Cathedral',
      city: 'Algiers',
      country: 'Algeria',
    });
    assert.match(res.content[0].text!, /^Sights matching "Sacre Coeur" \(2\):\n1\. Sacre-Coeur and Montmartre \(paris-sacre-coeur-montmartre\), Paris, France\.\n2\. Sacré-Cœur Cathedral \(algiers-sacre-coeur\), Algiers, Algeria\.\n/);

    // Typed with the accents, or in capitals, or with a plain hyphen, the same two come back.
    for (const query of ['sacré-cœur', 'SACRE COEUR', 'sacre-coeur']) {
      assert.deepEqual(findSight({ query }).matches.map((m) => m.id), ids, `${query} finds both`);
    }

    // A sight named with accents is found from a plain keyboard: "Musee National" -> Musée National.
    const plain = findSight({ query: 'Musee National' });
    assert.deepEqual(plain.matches.slice(0, 2).map((m) => m.id), ['lome-musee-national', 'yaounde-musee-national']);
    assert.deepEqual(findSight({ query: 'Musée National' }).matches.map((m) => m.id), plain.matches.map((m) => m.id));
  } finally {
    await close();
  }
});

test('city narrows the search; an unknown city is a clear error', async () => {
  const { client, close } = await connect();
  try {
    // Three "Sacred Heart Cathedral" sights and one "Sacred Heart Church" in five cities without a city; one with it.
    const all = (await client.callTool({ name: 'find_sight', arguments: { query: 'sacred heart' } })) as ToolResult;
    assert.ok(!all.isError, all.content[0].text);
    assert.deepEqual(all.structuredContent!.matches.map((m) => m.city), ['Harare', 'Koror', 'Sarajevo', 'South Tarawa', 'Suva']);

    for (const city of ['Sarajevo', 'sarajevo', 'Sarajev']) {
      const res = (await client.callTool({ name: 'find_sight', arguments: { query: 'sacred heart', city } })) as ToolResult;
      assert.ok(!res.isError, `${city}: ${res.content[0].text}`);
      const sc = res.structuredContent!;
      assert.equal(sc.city, 'Sarajevo', 'the resolved city name is echoed');
      assert.deepEqual(sc.matches, [
        { id: 'sarajevo-sacred-heart-cathedral', name: 'Sacred Heart Cathedral', city: 'Sarajevo', country: 'Bosnia and Herzegovina' },
      ]);
      assert.equal(res.content[0].text!.split('\n')[0], 'Sights matching "sacred heart" in Sarajevo (1):');
      assert.match(res.content[0].text!, /^1\. Sacred Heart Cathedral \(sarajevo-sacred-heart-cathedral\), Sarajevo, Bosnia and Herzegovina\.$/m);
    }

    // The Paris filter leaves only the Paris sight.
    const paris = findSight({ query: 'sacre coeur', city: 'paris' });
    assert.equal(paris.city, 'Paris');
    assert.deepEqual(paris.matches.map((m) => m.id), ['paris-sacre-coeur-montmartre']);

    // Nothing in that city: no match, and the suggestion comes from the whole dataset, labelled with its city.
    const london = (await client.callTool({ name: 'find_sight', arguments: { query: 'louvre', city: 'London' } })) as ToolResult;
    assert.ok(!london.isError, london.content[0].text);
    assert.equal(london.structuredContent!.city, 'London');
    assert.deepEqual(london.structuredContent!.matches, []);
    assert.equal(
      london.content[0].text,
      'No sight matches "louvre" in London. Did you mean: Louvre Museum (Paris)?',
    );

    // An unknown city is a PlanError with close matches, like day_trips.
    const bad = (await client.callTool({ name: 'find_sight', arguments: { query: 'louvre', city: 'Atlantis' } })) as ToolResult;
    assert.equal(bad.isError, true);
    assert.equal(bad.content[0].text, 'Not in the TripCanvas dataset yet: Atlantis. Did you mean: Athens, Lucerne, Tunis?');
    assert.equal(bad.structuredContent, undefined);
    assert.throws(
      () => findSight({ query: 'louvre', city: 'Atlantis' }),
      (e: unknown) => e instanceof PlanError && /Did you mean: Athens, Lucerne, Tunis\?/.test((e as Error).message),
    );
    // A blank city is the same as none.
    assert.deepEqual(findSight({ query: 'louvre', city: '   ' }), findSight({ query: 'louvre' }));
  } finally {
    await close();
  }
});

test('small typos are tolerated', () => {
  // One slip (a missing or swapped letter) on a combined name, a full name and a two-word name.
  for (const [query, id] of [
    ['Coloseum', 'rome-colosseum'],
    ['Eifel Tower', 'paris-eiffel-tower'],
    ['Eiffel Towre', 'paris-eiffel-tower'],
    ['Sagrada Famila', 'barcelona-sagrada-familia'],
    ['Louvre Musuem', 'paris-louvre'],
  ] as const) {
    const r = findSight({ query });
    assert.equal(r.matches[0]?.id, id, `${query} finds ${id}`);
    assert.equal(r.total, 1, `${query} matches one sight`);
  }

  // Two slips are allowed on a long name, one only on an ordinary one.
  assert.equal(findSight({ query: 'Sagrada Fmilia' }).matches[0]?.id, 'barcelona-sagrada-familia');
  // A slip that changes the first letter is not read as a match (a slip rarely does).
  assert.deepEqual(findSight({ query: 'Biffel Tower' }).matches, []);
  // A typo is offered only when nothing matches as typed: "Sacre Coeur" is not drowned in near misses.
  assert.ok(findSight({ query: 'Sacre Coeur' }).matches.every((m) => /sacre/i.test(m.id)));
});

test('ranking: exact names first, then prefix and substring, then by city name', () => {
  // A synthetic dataset pins the order exactly: exact name, exact part of a combined name, prefix
  // (Gamma before Zeta by city name), then substring at a word start.
  const base = dests.find((d) => d.id === 'rome')!;
  const poi = base.pois[0];
  const city = (id: string, name: string, sights: Array<[string, string]>): Destination => ({
    ...base,
    id,
    name,
    country: 'Testland',
    countryCode: 'TL',
    pois: sights.map(([sid, sname]) => ({ ...poi, id: sid, name: sname })),
  });
  const synth = [
    city('delta', 'Delta', [['delta-colosseum', 'Great Colosseum']]),
    city('zeta', 'Zeta', [['zeta-colosseum', 'Colosseum Walk']]),
    city('beta', 'Beta', [['beta-colosseum', 'Colosseum and Forum']]),
    city('gamma', 'Gamma', [['gamma-colosseum-tour', 'Colosseum Tour']]),
    city('alpha', 'Alpha', [['alpha-colosseum', 'Colosseum']]),
  ];
  const r = findSight({ query: 'colosseum' }, synth);
  assert.deepEqual(r.matches.map((m) => m.id), [
    'alpha-colosseum', // exact name
    'beta-colosseum', // exact part of a combined name
    'gamma-colosseum-tour', // prefix, Gamma before Zeta
    'zeta-colosseum',
    'delta-colosseum', // substring
  ]);

  // On the real dataset: an exact name beats a longer name holding the words.
  assert.deepEqual(findSight({ query: 'central park' }).matches.map((m) => m.id), ['new-york-central-park', 'lima-miraflores-central-park']);
  // Prefix hits ("Natural History Museum ...") come before substring hits, and ties go by city name.
  assert.deepEqual(findSight({ query: 'natural history' }).matches.map((m) => m.id), [
    'port-louis-natural-history-museum',
    'victoria-seychelles-natural-history-museum',
    'bucharest-antipa-museum',
    'new-york-american-museum-of-natural-history',
    'washington-dc-natural-history-museum',
  ]);
  // A query that mentions a whole sight name ranks the longer name it mentions first.
  assert.equal(findSight({ query: 'the louvre museum on a rainy day' }).matches[0]?.id, 'paris-louvre');
  assert.equal(findSight({ query: 'louvre museum paris' }).matches[0]?.id, 'paris-louvre');
});

test('at most 20 matches; the text says how many matched in all', async () => {
  const { client, close } = await connect();
  try {
    const res = (await client.callTool({ name: 'find_sight', arguments: { query: 'museum' } })) as ToolResult;
    assert.ok(!res.isError, res.content[0].text);
    const sc = res.structuredContent!;
    assert.equal(sc.matches.length, FIND_SIGHT_LIMIT);
    assert.equal(FIND_SIGHT_LIMIT, 20);
    const full = findSight({ query: 'museum' });
    assert.ok(full.total > 20, 'more than 20 sights match "museum"');
    assert.equal(full.matches.length, 20);
    assert.equal(res.content[0].text!.split('\n')[0], `Sights matching "museum" (showing 20 of ${full.total}):`);
    // Numbered 1 to 20, each with id, name, city and country, all real sights.
    const lines = res.content[0].text!.split('\n');
    assert.match(lines[1], /^1\. .+ \([a-z0-9-]+\), .+, .+\.$/);
    assert.match(lines[20], /^20\. .+ \([a-z0-9-]+\), .+, .+\.$/);
    const byId = new Map(dests.flatMap((d) => d.pois.map((p) => [p.id, { poi: p, dest: d }] as const)));
    for (const m of sc.matches) {
      const found = byId.get(m.id);
      assert.ok(found, `${m.id} is a real sight`);
      assert.equal(m.name, found!.poi.name);
      assert.equal(m.city, found!.dest.name);
      assert.equal(m.country, found!.dest.country);
    }
  } finally {
    await close();
  }
});

test('no match: a clear message with up to 3 close suggestions', async () => {
  const { client, close } = await connect();
  try {
    // "Louvre Pyramid" is not a sight; the Louvre is suggested.
    const res = (await client.callTool({ name: 'find_sight', arguments: { query: 'Louvre Pyramid' } })) as ToolResult;
    assert.ok(!res.isError, 'no match is not a tool error');
    const sc = res.structuredContent!;
    assert.deepEqual(sc, { query: 'Louvre Pyramid', city: null, matches: [], dataQuality: sc.dataQuality });
    const text = res.content[0].text!;
    assert.match(text, /^No sight matches "Louvre Pyramid"\. Did you mean: /);
    const listed = text.replace(/^.*Did you mean: /, '').replace(/\?$/, '').split(', ');
    assert.ok(listed.length >= 1 && listed.length <= 3, `up to 3 suggestions, got ${listed.length}`);
    assert.ok(listed.includes('Louvre Museum (Paris)'), `the Louvre is suggested: ${text}`);
    assert.ok(!text.includes(DISCLAIMER), 'a no-match answer stays short');

    // Nothing close at all: a plain message, no made-up suggestions.
    const none = (await client.callTool({ name: 'find_sight', arguments: { query: 'xyzzy' } })) as ToolResult;
    assert.ok(!none.isError);
    assert.deepEqual(none.structuredContent!.matches, []);
    assert.equal(none.content[0].text, 'No sight matches "xyzzy". Try a different spelling or a shorter word.');
    assert.equal(findSightSummary(findSight({ query: 'xyzzy' })), none.content[0].text);
  } finally {
    await close();
  }
});

test('an empty or overlong query is rejected', async () => {
  const { client, close } = await connect();
  try {
    for (const args of [{ query: '' }, {}, { query: 'x'.repeat(FIND_SIGHT_QUERY_MAX + 1) }]) {
      const res = (await client.callTool({ name: 'find_sight', arguments: args })) as ToolResult;
      assert.equal(res.isError, true, `${JSON.stringify(args)} is refused by the schema`);
      assert.match(res.content[0].text ?? '', /query/);
    }
    // Whitespace only reaches the engine, which asks for a sight instead of searching for nothing.
    const blank = (await client.callTool({ name: 'find_sight', arguments: { query: '   ' } })) as ToolResult;
    assert.equal(blank.isError, true);
    assert.equal(blank.content[0].text, 'Give a sight name or id to search for, for example Louvre.');
    assert.throws(() => findSight({ query: '' }), (e: unknown) => e instanceof PlanError && /Give a sight name or id/.test((e as Error).message));
    assert.throws(() => findSight({ query: ' \n\t ' }), (e: unknown) => e instanceof PlanError);
    // A query with no letters or digits normalizes to nothing and used to be a substring of every
    // sight, so "%" or an emoji matched all 2843 of them (round 48 hardening QA). It now asks for a
    // name; punctuation around real letters still searches.
    for (const q of ['%', '.*', '...', '—', '?', '😀', '\u0000\u202e']) {
      assert.throws(() => findSight({ query: q }), (e: unknown) => e instanceof PlanError && /Give a sight name or id/.test((e as Error).message), q);
      const res = (await client.callTool({ name: 'find_sight', arguments: { query: q } })) as ToolResult;
      assert.equal(res.isError, true, q);
      assert.equal(res.content[0].text, 'Give a sight name or id to search for, for example Louvre.');
    }
    const punctuated = findSight({ query: 'louvre!' });
    assert.equal(punctuated.matches[0]?.id, 'paris-louvre');

    // A query at the 60-character limit is accepted (and finds nothing).
    const longest = 'x'.repeat(FIND_SIGHT_QUERY_MAX);
    const ok = (await client.callTool({ name: 'find_sight', arguments: { query: longest } })) as ToolResult;
    assert.ok(!ok.isError, ok.content[0].text);
    assert.deepEqual(ok.structuredContent!.matches, []);
    assert.equal(ok.structuredContent!.query, longest);
  } finally {
    await close();
  }
});

test('every query searches all 202 cities and every hit is a real sight', () => {
  const cities = new Set(dests.map((d) => d.id));
  assert.equal(cities.size, 202);
  const byId = new Map(dests.flatMap((d) => d.pois.map((p) => [p.id, { poi: p, dest: d }] as const)));
  for (const query of ['louvre', 'sacre coeur', 'colosseum', 'tower', 'museum', 'park', 'cathedral', 'beach', 'market', 'e']) {
    const r = findSight({ query });
    assert.ok(r.matches.length <= FIND_SIGHT_LIMIT, `${query}: at most 20`);
    assert.equal(r.matches.length, Math.min(FIND_SIGHT_LIMIT, r.total), `${query}: total agrees with the list`);
    const seen = new Set<string>();
    for (const m of r.matches) {
      const real = byId.get(m.id);
      assert.ok(real, `${query}: ${m.id} is a real sight`);
      assert.ok(!seen.has(m.id), `${query}: ${m.id} listed twice`);
      seen.add(m.id);
      assert.deepEqual(m, { id: real!.poi.id, name: real!.poi.name, city: real!.dest.name, country: real!.dest.country });
    }
  }
  // Searching with a city only ever returns sights in that city.
  for (const city of ['Paris', 'Rome', 'Tokyo', 'Cairo']) {
    const r = findSight({ query: 'a', city });
    assert.ok(r.matches.length > 0, `${city} has sights with an "a"`);
    assert.ok(r.matches.every((m) => m.city === city), `${city}: every hit is in ${city}`);
  }
});
