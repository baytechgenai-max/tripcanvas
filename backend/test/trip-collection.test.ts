// Sight collection (round 38): `collection` is a themed shortlist of sights across cities. It
// filters every sight in up to six chosen cities (or all cities) by category (data/vocabulary.json
// poiCategories), interest (the tags), and free entry, ranks the matches must-see first (a city's
// first three sights in the dataset), then by city name and sight name, and returns up to `limit`
// (default 20, at most 50) with the entry price and a one-line why. No new data: the vocabulary is
// data/vocabulary.json's.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { allDestinations } from '../src/data.js';
import {
  COLLECTION_CATEGORIES,
  COLLECTION_DEFAULT_LIMIT,
  COLLECTION_INTERESTS,
  COLLECTION_MAX_CITIES,
  COLLECTION_MAX_LIMIT,
  COLLECTION_MUST_SEE,
  COLLECTION_NOTE,
  collection,
  collectionSummary,
  vocabWord,
  type CollectionParams,
} from '../src/engine/collection.js';
import { PlanError } from '../src/engine/planner.js';
import { DISCLAIMER } from '../src/engine/provenance.js';
import { createServer } from '../src/server.js';
import type { CollectionResult, CollectionSight, Destination, Poi } from '../src/types.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const dests = allDestinations();
const byName = new Map(dests.map((d) => [d.name, d]));
const poiById = new Map(dests.flatMap((d) => d.pois.map((p) => [p.id, { poi: p, city: d }] as const)));

async function connect() {
  const server = createServer();
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'collection-test', version: '0' });
  await Promise.all([server.connect(a), client.connect(b)]);
  return { client, close: () => client.close() };
}

type ToolResult = {
  isError?: boolean;
  content: Array<{ type: string; text?: string }>;
  structuredContent?: CollectionResult & { dataQuality?: { estimates: boolean; totalSights: number } };
};

/** Every sight in the dataset that matches the filters, counted straight from the data. */
function expectedIds(p: { cities?: string[]; category?: string; interest?: string; free?: boolean }, cities: Destination[] = dests): string[] {
  const out: string[] = [];
  for (const d of cities) {
    for (const poi of d.pois) {
      if (p.category !== undefined && poi.category !== p.category) continue;
      if (p.interest !== undefined && !poi.tags.includes(p.interest)) continue;
      if (p.free === true && !(typeof poi.costUSD === 'number' && poi.costUSD === 0)) continue;
      out.push(poi.id);
    }
  }
  return out;
}

test('collection is registered read-only, closed-world and text only, with the vocabulary in its schema', async () => {
  const { client, close } = await connect();
  try {
    const tools = (await client.listTools()).tools;
    const tool = tools.find((t) => t.name === 'collection');
    assert.ok(tool, 'collection is registered');
    assert.equal(tool.annotations?.readOnlyHint, true);
    assert.equal(tool.annotations?.openWorldHint, false);
    assert.equal(tool._meta?.ui, undefined, 'collection has no view');
    const props = tool.inputSchema.properties as Record<string, { type?: string; minimum?: number; maximum?: number; description?: string }>;
    assert.deepEqual(Object.keys(props).sort(), ['category', 'cities', 'free', 'interest', 'limit']);
    assert.deepEqual([...(tool.inputSchema.required ?? [])], [], 'every input is optional');
    assert.equal(props.limit.minimum, 1);
    assert.equal(props.limit.maximum, COLLECTION_MAX_LIMIT);
    assert.match(props.limit.description ?? '', /default 20/);
    assert.equal(props.free.type, 'boolean');
    for (const c of COLLECTION_CATEGORIES) assert.match(props.category.description ?? '', new RegExp(`\\b${c}\\b`));
    for (const i of COLLECTION_INTERESTS) assert.match(props.interest.description ?? '', new RegExp(`\\b${i}\\b`));
    assert.match(props.cities.description ?? '', new RegExp(`1 to ${COLLECTION_MAX_CITIES} cities`));
    assert.match(tool.description ?? '', /must-see first/);
    assert.match(tool.description ?? '', /No sights match/);
  } finally {
    await close();
  }
});

test('the category and interest lists are data/vocabulary.json itself', () => {
  const vocab = JSON.parse(readFileSync(join(root, 'data', 'vocabulary.json'), 'utf8'));
  assert.deepEqual([...COLLECTION_CATEGORIES], vocab.poiCategories);
  assert.deepEqual([...COLLECTION_INTERESTS], vocab.tags);
  assert.equal(COLLECTION_MUST_SEE, 3);
});

test('a category filter narrows correctly across cities', async () => {
  const { client, close } = await connect();
  try {
    // Rome: 3 museums out of 15 sights, in ranked order (Vatican Museums is a top-three must-see).
    const rome = (await client.callTool({ name: 'collection', arguments: { cities: ['Rome'], category: 'museum' } })) as ToolResult;
    assert.ok(!rome.isError, rome.content[0].text);
    const sc = rome.structuredContent!;
    assert.deepEqual(sc.sights.map((s) => s.id), ['rome-vatican-museums', 'rome-borghese-gallery', 'rome-capitoline-museums']);
    assert.equal(sc.total, 3);
    assert.equal(sc.count, 3);
    assert.equal(sc.total, expectedIds({ cities: ['Rome'], category: 'museum' }, [byName.get('Rome')!]).length);
    assert.ok(sc.sights.every((s) => s.category === 'museum' && s.city === 'Rome' && s.country === 'Italy'));
    assert.equal(sc.query.category, 'museum');

    // Open to all cities, the same category spans many cities and keeps every sight a museum.
    const all = collection({ category: 'museum', limit: COLLECTION_MAX_LIMIT });
    assert.equal(all.total, expectedIds({ category: 'museum' }).length);
    assert.ok(all.sights.every((s) => s.category === 'museum'));
    assert.ok(new Set(all.sights.map((s) => s.city)).size > 10, 'museums come from many cities');

    // Temple across Kyoto and Tokyo: 9 sights, exact ranked order (must-sees first, then the rest).
    const temples = collection({ cities: ['Kyoto', 'Tokyo'], category: 'temple' });
    assert.equal(temples.total, 9);
    assert.deepEqual(temples.sights.map((s) => s.id), [
      'kyoto-fushimi-inari',
      'kyoto-kinkakuji',
      'kyoto-kiyomizudera',
      'tokyo-meiji-shrine',
      'tokyo-sensoji',
      'kyoto-ginkakuji',
      'kyoto-ryoanji',
      'kyoto-tenryuji',
      'tokyo-kamakura-great-buddha',
    ]);
    assert.deepEqual(temples.sights.map((s) => s.mustSee), [true, true, true, true, true, false, false, false, false]);
    assert.equal(temples.total, expectedIds({ category: 'temple' }, [byName.get('Kyoto')!, byName.get('Tokyo')!]).length);

    // Category words are matched against the vocabulary (case and a plural are fine); anything else is an error.
    assert.equal(collection({ cities: ['Rome'], category: 'Museums' }).query.category, 'museum');
    assert.equal(collection({ cities: ['Kyoto'], category: 'TEMPLES' }).query.category, 'temple');
  } finally {
    await close();
  }
});

test('an interest filter matches the sight tags across cities', async () => {
  // Kyoto's hiking-tagged sights: Fushimi Inari only.
  const hike = collection({ cities: ['Kyoto', 'Tokyo'], interest: 'hiking' });
  assert.equal(hike.total, 1);
  assert.equal(hike.sights[0].id, 'kyoto-fushimi-inari');
  assert.ok(hike.sights[0].mustSee);
  assert.ok(poiById.get('kyoto-fushimi-inari')!.poi.tags.includes('hiking'));
  assert.equal(hike.query.interest, 'hiking');

  // Free food interest in Lisbon and Porto: Ribeira only (free).
  const food = collection({ cities: ['Lisbon', 'Porto'], interest: 'food', free: true });
  assert.deepEqual(food.sights.map((s) => s.id), ['porto-ribeira']);
  assert.equal(food.sights[0].price, 0);
  assert.ok(poiById.get('porto-ribeira')!.poi.tags.includes('food'));

  // A wider interest across cities is narrowed from the unfiltered city set; every sight carries the tag.
  const culture = collection({ cities: ['Rome', 'Florence'], interest: 'culture', limit: COLLECTION_MAX_LIMIT });
  const cityDests = [byName.get('Rome')!, byName.get('Florence')!];
  assert.equal(culture.total, expectedIds({ interest: 'culture' }, cityDests).length);
  assert.ok(culture.total > 3 && culture.total < cityDests.reduce((n, d) => n + d.pois.length, 0));
  assert.ok(culture.sights.every((s) => poiById.get(s.id)!.poi.tags.includes('culture')));
  assert.equal(culture.total, 6); // Rome and Florence have 6 culture-tagged sights between them.

  // Plural and case fold onto the vocabulary tag ("Beaches" -> beach).
  const beach = collection({ interest: 'Beaches', limit: 50 });
  assert.equal(beach.query.interest, 'beach');
  assert.ok(beach.sights.length > 0 && beach.sights.every((s) => poiById.get(s.id)!.poi.tags.includes('beach')));

  // Category and interest together are an AND: only museum sights tagged art.
  const artMuseums = collection({ cities: ['Kyoto', 'Tokyo'], category: 'museum', interest: 'art' });
  assert.deepEqual(artMuseums.sights.map((s) => s.id), ['tokyo-nezu-museum', 'tokyo-national-museum']);
  assert.ok(artMuseums.sights.every((s) => s.category === 'museum' && poiById.get(s.id)!.poi.tags.includes('art')));
  assert.deepEqual(artMuseums.query, { cities: ['Kyoto', 'Tokyo'], category: 'museum', interest: 'art', free: false, limit: 20 });
});

test('the free filter keeps only sights whose entry cost is $0', async () => {
  const { client, close } = await connect();
  try {
    const res = (await client.callTool({ name: 'collection', arguments: { category: 'beach', free: true, limit: 50 } })) as ToolResult;
    assert.ok(!res.isError, res.content[0].text);
    const sc = res.structuredContent!;
    assert.equal(sc.query.free, true);
    assert.equal(sc.total, 58);
    assert.equal(sc.count, 50);
    assert.equal(sc.total, expectedIds({ category: 'beach', free: true }).length);
    assert.ok(sc.sights.every((s) => s.price === 0));
    assert.ok(sc.sights.every((s) => poiById.get(s.id)!.poi.costUSD === 0));
    assert.ok(sc.sights.some((s) => s.id === 'busan-haeundae-beach'), 'a free beach is included');
    assert.ok(!sc.sights.some((s) => s.id === 'sydney-manly-beach' && poiById.get(s.id)!.poi.costUSD !== 0));

    // Free narrows the category: paid museums in Rome are gone, and no match is a message, not an error.
    const none = (await client.callTool({ name: 'collection', arguments: { cities: ['Rome', 'Florence'], category: 'museum', free: true } })) as ToolResult;
    assert.ok(!none.isError, 'no matches is not an error');
    assert.equal(none.structuredContent!.total, 0);
    assert.deepEqual(none.structuredContent!.sights, []);

    // free: false is the same as omitting it.
    assert.deepEqual(collection({ category: 'beach', free: false }), collection({ category: 'beach' }));
    assert.equal(collection({ category: 'beach' }).query.free, false);
  } finally {
    await close();
  }
});

test('limit: default 20, 1 to 50, applied after the ranking, and the total is kept', async () => {
  const { client, close } = await connect();
  try {
    const def = (await client.callTool({ name: 'collection', arguments: {} })) as ToolResult;
    assert.ok(!def.isError, def.content[0].text);
    const sc = def.structuredContent!;
    assert.equal(sc.count, COLLECTION_DEFAULT_LIMIT);
    assert.equal(sc.sights.length, 20);
    assert.equal(sc.total, 2783, 'every sight in the dataset matches with no filters');
    assert.equal(sc.query.limit, 20);
    assert.equal('cities' in sc.query, false, 'all cities leaves query.cities out');
    assert.equal(sc.query.free, false);

    const five = collection({ cities: ['Kyoto', 'Tokyo'], limit: 5 });
    assert.equal(five.total, 28);
    assert.equal(five.count, 5);
    assert.deepEqual(five.sights.map((s) => s.id), ['kyoto-fushimi-inari', 'kyoto-kinkakuji', 'kyoto-kiyomizudera', 'tokyo-meiji-shrine', 'tokyo-sensoji']);
    assert.equal(collectionSummary(five).split('\n')[0], 'Sights in Kyoto and Tokyo, grouped by city, must-see first (showing 5 of 28):');

    const one = collection({ category: 'beach', limit: 1 });
    assert.equal(one.count, 1);
    assert.equal(one.sights[0].id, 'busan-haeundae-beach');
    assert.equal(one.total, expectedIds({ category: 'beach' }).length);

    const most = collection({ category: 'beach', limit: COLLECTION_MAX_LIMIT });
    assert.equal(most.count, 50);
    assert.equal(collectionSummary(most).split('\n')[0], `Beach sights across all cities, grouped by city, must-see first (showing 50 of ${most.total}):`);
    // A small set lists in full without "showing N of M".
    assert.equal(collectionSummary(collection({ cities: ['Rome'], category: 'museum' })).split('\n')[0], 'Museum sights in Rome, grouped by city, must-see first (3):');
  } finally {
    await close();
  }
});

test('ordering is deterministic: must-see first, then city name, then sight name, then id', () => {
  const cases: CollectionParams[] = [
    {},
    { category: 'temple' },
    { interest: 'history', limit: 50 },
    { cities: ['Kyoto', 'Tokyo'], category: 'temple' },
    { category: 'beach', free: true, limit: 50 },
    { cities: ['Rome', 'Paris', 'Lisbon'], interest: 'art' },
  ];
  for (const p of cases) {
    const r = collection(p);
    for (let i = 1; i < r.sights.length; i++) {
      const a = r.sights[i - 1];
      const b = r.sights[i];
      // Must-see comes before anything that is not.
      assert.ok(!(a.mustSee === false && b.mustSee === true), `${JSON.stringify(p)}: must-see after non-must-see at ${i}`);
      if (a.mustSee === b.mustSee) {
        const c = a.city.localeCompare(b.city);
        const n = a.name.localeCompare(b.name);
        assert.ok(c < 0 || (c === 0 && n <= 0), `${JSON.stringify(p)}: ${a.id} before ${b.id} breaks city/name order`);
      }
    }
    // mustSee is the first three dataset sights of the sight's own city, no more and no fewer.
    for (const s of r.sights) {
      const city = byName.get(s.city)!;
      const want = city.pois.slice(0, COLLECTION_MUST_SEE).some((p) => p.id === s.id);
      assert.equal(s.mustSee, want, `${s.id} mustSee`);
    }
    // Repeated calls give byte-identical output.
    assert.equal(JSON.stringify(collection(p)), JSON.stringify(r));
    assert.equal(collectionSummary(collection(p)), collectionSummary(r));
  }
});

test('every sight carries its dataset fields: id, name, city, country, category, description, price, mustSee', () => {
  const r = collection({ cities: ['Rome'], category: 'museum' });
  const vatican = r.sights[0];
  const real = poiById.get('rome-vatican-museums')!;
  assert.deepEqual(vatican, {
    id: 'rome-vatican-museums',
    name: 'Vatican Museums and Sistine Chapel',
    city: 'Rome',
    country: 'Italy',
    category: 'museum',
    description: real.poi.blurb,
    price: real.poi.costUSD,
    mustSee: true,
  });
  assert.equal(vatican.price, 27);
  // Every sight in a broad collection matches the dataset it came from.
  const all = collection({ category: 'beach', free: true, limit: 50 });
  for (const s of all.sights) {
    const { poi, city } = poiById.get(s.id)!;
    assert.equal(s.name, poi.name);
    assert.equal(s.city, city.name);
    assert.equal(s.country, city.country);
    assert.equal(s.category, poi.category);
    assert.equal(s.description, poi.blurb);
    assert.equal(s.price, poi.costUSD);
  }
});

test('unknown category or interest is a clear error listing the accepted ones', async () => {
  const { client, close } = await connect();
  try {
    const cat = (await client.callTool({ name: 'collection', arguments: { category: 'castles' } })) as ToolResult;
    assert.equal(cat.isError, true);
    assert.equal(
      cat.content[0].text,
      'Unknown category "castles". Use one of: landmark, museum, food, nature, viewpoint, neighborhood, market, experience, nightlife, beach, temple.',
    );
    assert.throws(() => collection({ category: 'castles' }), (e: unknown) => e instanceof PlanError && /Use one of: landmark/.test(e.message));
    // A tag is not a category, and a category is not a tag.
    assert.throws(() => collection({ category: 'hiking' }), /Unknown category "hiking"\./);
    const intr = (await client.callTool({ name: 'collection', arguments: { interest: 'wine' } })) as ToolResult;
    assert.equal(intr.isError, true);
    assert.equal(
      intr.content[0].text,
      'Unknown interest "wine". Use one of: food, culture, history, nature, beach, adventure, nightlife, art, architecture, shopping, family, romance, wellness, hiking, wildlife, city, budget, luxury, photography, music.',
    );
    assert.throws(() => collection({ interest: 'temple' }), /Unknown interest "temple"\./);
    // Category is checked first when both are unknown.
    assert.throws(() => collection({ category: 'x', interest: 'y' }), /Unknown category "x"\./);
    // Blank strings are refused with the accepted list, and an empty category never falls back to all.
    assert.throws(() => collection({ category: '' }), /Give a category from: landmark, museum,/);
    assert.throws(() => collection({ interest: '   ' }), /Give an interest from: food, culture,/);
    // Hostile text is cleaned and capped, never echoed whole.
    assert.throws(() => collection({ category: 'x'.repeat(1_000_000) }), (e: unknown) => e instanceof PlanError && e.message.length < 180);
    assert.throws(() => collection({ interest: 'a\u202eb\u0000c' }), /Unknown interest "a b c"\./);
  } finally {
    await close();
  }
});

test('an unknown city is a PlanError with close matches; an empty cities list is refused', () => {
  assert.throws(() => collection({ cities: ['Atlantis'] }), (e: unknown) => {
    assert.ok(e instanceof PlanError);
    assert.equal(e.message, 'Not in the TripCanvas dataset yet: Atlantis. Did you mean: Athens, Lucerne, Tunis?');
    return true;
  });
  assert.throws(() => collection({ cities: ['Kyoto', 'Nowhereville'] }), /Not in the TripCanvas dataset yet: Nowhereville\./);
  assert.throws(() => collection({ cities: [] }), /Give at least one city \(1 to 6\), or omit cities to search all cities\./);
  assert.throws(() => collection({ cities: '   ' }), /Give at least one city/);
  assert.throws(() => collection({ cities: 42 as unknown as string }), /Give at least one city/);
});

test('no matches: an empty list and a "No sights match" message, not an error', async () => {
  const { client, close } = await connect();
  try {
    const res = (await client.callTool({ name: 'collection', arguments: { cities: ['Rome', 'Florence'], category: 'museum', free: true } })) as ToolResult;
    assert.ok(!res.isError);
    const sc = res.structuredContent!;
    assert.deepEqual(sc.sights, []);
    assert.equal(sc.total, 0);
    assert.equal(sc.count, 0);
    assert.deepEqual(sc.query, { cities: ['Rome', 'Florence'], category: 'museum', free: true, limit: 20 });
    assert.equal(
      res.content[0].text,
      `No sights match: category museum, free only, in Rome and Florence. Try another category, interest or city, or omit free.\n${DISCLAIMER}`,
    );
    // An interest with nothing in one city; all cities with no category/interest at all (synthetic empty set).
    const hike = collection({ cities: ['Lisbon'], interest: 'hiking' });
    assert.deepEqual(hike.sights, []);
    assert.equal(collectionSummary(hike), `No sights match: interest hiking, in Lisbon. Try another category, interest or city.\n${DISCLAIMER}`);
    const empty = collection({}, []);
    assert.equal(empty.total, 0);
    assert.equal(collectionSummary(empty), `No sights match: across all cities. Try another category, interest or city.\n${DISCLAIMER}`);
  } finally {
    await close();
  }
});

test('MCP: text equals the summary, structuredContent is { query, total, count, sights } plus dataQuality, and bad input is isError', async () => {
  const { client, close } = await connect();
  try {
    const args = { cities: ['Kyoto', 'Tokyo'], category: 'temple' };
    const res = (await client.callTool({ name: 'collection', arguments: args })) as ToolResult;
    assert.ok(!res.isError, res.content[0].text);
    const sc = res.structuredContent!;
    const direct = collection(args);
    assert.equal(res.content[0].text, collectionSummary(direct));
    const { dataQuality: dq, ...rest } = sc;
    assert.deepEqual(rest, { query: direct.query, total: direct.total, count: direct.count, sights: direct.sights });
    assert.equal(sc.dataQuality?.estimates, true);
    assert.equal(sc.dataQuality?.totalSights, 2783);
    assert.deepEqual(Object.keys(sc).sort(), ['count', 'dataQuality', 'query', 'sights', 'total']);
    assert.deepEqual(Object.keys(sc.query).sort(), ['category', 'cities', 'free', 'limit']);
    assert.deepEqual(Object.keys(sc.sights[0]).sort(), ['category', 'city', 'country', 'description', 'id', 'mustSee', 'name', 'price']);

    const text = res.content[0].text!;
    const lines = text.split('\n');
    assert.equal(lines[0], 'Temple sights in Kyoto and Tokyo, grouped by city, must-see first (9):');
    assert.equal(lines[1], 'Kyoto, Japan');
    assert.equal(
      lines[2],
      '- Fushimi Inari Taisha (kyoto-fushimi-inari), temple, must-see, free — Thousands of vermilion torii gates climbing Mt Inari; start before 8am, the full loop takes about two hours.',
    );
    assert.equal(
      lines[3],
      '- Kinkaku-ji (Golden Pavilion) (kyoto-kinkakuji), temple, must-see, $3.50 entry — Zen temple whose top two floors are covered in gold leaf, reflected in a pond; a one-way path, about 45 minutes.',
    );
    // Grouped by city: Kyoto's six come together, then Tokyo's three.
    assert.equal(lines.indexOf('Tokyo, Japan'), 1 + 1 + 6);
    assert.equal(lines.length, 1 + 1 + 6 + 1 + 3 + 2);
    assert.equal(lines[lines.length - 2], COLLECTION_NOTE);
    assert.equal(lines[lines.length - 1], DISCLAIMER);

    // Free text cities, plural category, and the default-all-cities header.
    const freeText = collection({ cities: 'Kyoto and Tokyo', category: 'Museums' });
    assert.deepEqual(freeText.query, { cities: ['Kyoto', 'Tokyo'], category: 'museum', free: false, limit: 20 });
    const drawn = collection({ category: 'nightlife', free: true, limit: 5 });
    assert.equal(collectionSummary(drawn).split('\n')[0], 'Free nightlife sights across all cities, grouped by city, must-see first (5):');

    // Bad input over MCP: unknown vocabulary is the engine's error; schema refuses out-of-range limits and 7 cities.
    for (const [badArgs, pattern] of [
      [{ category: 'castles' }, /^Unknown category "castles"\. Use one of: /],
      [{ interest: 'wine' }, /^Unknown interest "wine"\. Use one of: /],
      [{ cities: ['Atlantis'] }, /^Not in the TripCanvas dataset yet: Atlantis\./],
    ] as Array<[Record<string, unknown>, RegExp]>) {
      const r = (await client.callTool({ name: 'collection', arguments: badArgs })) as ToolResult;
      assert.equal(r.isError, true, `${JSON.stringify(badArgs)} is an error`);
      assert.match(r.content[0].text ?? '', pattern);
    }
    for (const badArgs of [{ limit: 0 }, { limit: 51 }, { limit: 1.5 }, { cities: [] }, { cities: ['a', 'b', 'c', 'd', 'e', 'f', 'g'] }, { free: 'yes' }]) {
      const r = (await client.callTool({ name: 'collection', arguments: badArgs })) as ToolResult;
      assert.equal(r.isError, true, `${JSON.stringify(badArgs)} is a schema error`);
      assert.match(r.content[0].text ?? '', /^Input validation error/);
    }
  } finally {
    await close();
  }
});

test('engine validation: limit 1-50 whole numbers, free a boolean, at most six cities', () => {
  for (const limit of [0, -1, 51, 1.5, Number.NaN, '5' as unknown as number]) {
    assert.throws(() => collection({ limit }), (e: unknown) => e instanceof PlanError && /limit must be a whole number from 1 to 50\./.test(e.message));
  }
  assert.throws(() => collection({ free: 'yes' as unknown as boolean }), /free must be true or false\./);
  assert.equal(collection({ limit: 1 }).count, 1);
  assert.equal(collection({ limit: 50 }).count, 50);

  // More than six cities: only the first six are searched, with a note. A repeated city is kept once.
  const seven = collection({ cities: ['Rome', 'Florence', 'Venice', 'Milan', 'Naples', 'Lisbon', 'Porto'] });
  assert.equal(seven.query.cities!.length, COLLECTION_MAX_CITIES);
  assert.deepEqual(seven.query.cities, ['Rome', 'Florence', 'Venice', 'Milan', 'Naples', 'Lisbon']);
  assert.ok(seven.notes?.some((n) => /Only the first 6 cities were searched; 1 more were left out/.test(n)));
  assert.ok(seven.sights.every((s) => seven.query.cities!.includes(s.city)));
  assert.equal(collectionSummary(seven).includes('Only the first 6 cities were searched'), true);

  const twice = collection({ cities: ['Kyoto', 'kyoto'] });
  assert.deepEqual(twice.query.cities, ['Kyoto']);
  assert.ok(twice.notes?.some((n) => /Kyoto was listed twice; kept it once/.test(n)));
  assert.equal(twice.total, byName.get('Kyoto')!.pois.length);

  // A country resolves to its best-covered city, as in plan_trip, and says so.
  const italy = collection({ cities: ['Italy'], category: 'temple' });
  assert.deepEqual(italy.query.cities, ['Rome']);
  assert.ok(italy.notes?.some((n) => /is a country, so Rome \(its best-covered city\) was searched/.test(n)));
  // A small typo resolves and is noted.
  const typo = collection({ cities: ['Kyotoo'], limit: 1 });
  assert.deepEqual(typo.query.cities, ['Kyoto']);
  assert.ok(typo.notes?.some((n) => /Read "Kyotoo" as Kyoto\./.test(n)));
});

test('a synthetic dataset pins must-see, tie breaks, the missing-price rule and the tags fallback', () => {
  const base = dests.find((d) => d.id === 'rome')!;
  const sight = (id: string, name: string, category: string, tags: string[], costUSD: number | undefined, blurb: string | undefined): Poi => {
    const p: Poi = { ...base.pois[0], id, name, category, tags, blurb: blurb ?? '' };
    if (costUSD === undefined) delete (p as Partial<Poi>).costUSD;
    else p.costUSD = costUSD;
    return p;
  };
  const city = (id: string, name: string, pois: Poi[]): Destination => ({ ...base, id, name, country: 'Testland', countryCode: 'TL', pois });
  // Beta's first three sights include two must-see temples; Alpha's first three are not temples.
  const alpha = city('alpha', 'Alpha', [
    sight('a-first', 'Alpha Landmark', 'landmark', ['history'], 5, 'A landmark.'),
    sight('a-two', 'Alpha Museum', 'museum', ['art'], 0, 'A museum.'),
    sight('a-three', 'Alpha Second Landmark', 'landmark', ['history'], 9, 'A second landmark.'),
    sight('a-four', 'Alpha Temple B', 'temple', ['culture', 'art'], 0, undefined),
    sight('a-five', 'Alpha Temple A', 'temple', ['culture'], undefined, undefined),
  ]);
  const beta = city('beta', 'Beta', [
    sight('b-one', 'Beta Temple Z', 'temple', ['culture'], 0, 'Must-see temple.'),
    sight('b-two', 'Beta Museum', 'museum', ['art'], 0, 'A museum.'),
    sight('b-three', 'Beta Temple Y', 'temple', ['culture'], 0, undefined),
    sight('b-four', 'Beta Temple X', 'temple', ['culture'], 4, 'Not a must-see.'),
  ]);
  const synth = [alpha, beta];

  // Temple in both: Beta's two must-sees come first (sight name Y before Z), then the rest by city
  // name, sight name and id. Alpha has no temple among its first three sights, so none is must-see.
  const temples = collection({ category: 'temple' }, synth);
  assert.deepEqual(temples.sights.map((s) => s.id), ['b-three', 'b-one', 'a-five', 'a-four', 'b-four']);
  assert.deepEqual(temples.sights.map((s) => s.mustSee), [true, true, false, false, false]);
  // Blurb is the description; without one the tags are the why line.
  assert.equal(temples.sights[1].description, 'Must-see temple.');
  assert.equal(temples.sights[0].description, 'Tagged culture.');
  assert.equal(temples.sights[2].description, 'Tagged culture.');
  assert.equal(temples.sights[3].description, 'Tagged culture, art.');
  // Price is carried when the data has it, absent when it does not.
  assert.equal(temples.sights[2].price, undefined);
  assert.equal('price' in temples.sights[2], false);
  assert.equal(temples.sights[3].price, 0);
  assert.equal(temples.sights[4].price, 4);
  const text = collectionSummary(temples);
  assert.match(text, /- Beta Temple Y \(b-three\), temple, must-see, free — Tagged culture\./);
  assert.match(text, /- Alpha Temple A \(a-five\), temple — Tagged culture\./);
  assert.match(text, /- Beta Temple X \(b-four\), temple, \$4 entry — Not a must-see\./);

  // free keeps only sights with a price of 0; a sight with no price in the data cannot be confirmed free.
  const free = collection({ category: 'temple', free: true }, synth);
  assert.deepEqual(free.sights.map((s) => s.id), ['b-three', 'b-one', 'a-four']);
  assert.ok(free.sights.every((s) => s.price === 0));

  // Limit applies after the sort; the tie between two sights with equal city and name falls to id.
  const twin = city('twin', 'Twin', [sight('twin-2', 'Same Name', 'temple', ['culture'], 0, 'B.'), sight('twin-1', 'Same Name', 'temple', ['culture'], 0, 'A.')]);
  const ties = collection({ cities: ['Twin'], category: 'temple' }, [twin]);
  assert.deepEqual(ties.sights.map((s) => s.id), ['twin-1', 'twin-2']);
  assert.deepEqual(collection({ category: 'temple', limit: 2 }, synth).sights.map((s) => s.id), ['b-three', 'b-one']);
});

test('vocabWord: accepts the words themselves and simple plurals, nothing else', () => {
  assert.equal(vocabWord('Museum', COLLECTION_CATEGORIES), 'museum');
  assert.equal(vocabWord('  temples ', COLLECTION_CATEGORIES), 'temple');
  assert.equal(vocabWord('beaches', COLLECTION_INTERESTS), 'beach');
  assert.equal(vocabWord('galleries', COLLECTION_INTERESTS), undefined, 'galleries is not a tag (art is)');
  assert.equal(vocabWord('families', COLLECTION_INTERESTS), 'family');
  assert.equal(vocabWord('', COLLECTION_CATEGORIES), undefined);
  assert.equal(vocabWord('castle', COLLECTION_CATEGORIES), undefined);
  assert.equal(vocabWord('arts', COLLECTION_INTERESTS), 'art');
});
