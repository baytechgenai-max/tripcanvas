// Compare destinations (round 39): `compare_destinations` puts 2 to 4 destinations side by side
// from the offline dataset — country, per-person-per-day cost at each tier, best months, sight
// count, the first three sights (the top-three rule), tags — and a short "which fits what"
// summary (cheapest per day at mid tier, most sights, most best months, best months shared by
// all, shared tags, tags only one carries). Unknown destinations are a PlanError with close
// matches, a duplicate is kept once with a note, fewer than 2 or more than 4 are errors. No new
// data.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { allDestinations } from '../src/data.js';
import {
  COMPARE_DEST_FIT_TIER,
  COMPARE_DEST_MAX,
  COMPARE_DEST_MIN,
  COMPARE_DEST_NOTE,
  COMPARE_DEST_TOP_SIGHTS,
  compareDestinations,
  compareDestinationsSummary,
  type CompareDestinationsParams,
} from '../src/engine/comparedestinations.js';
import { PlanError } from '../src/engine/planner.js';
import { DISCLAIMER } from '../src/engine/provenance.js';
import { dailyPerPerson, monthName } from '../src/engine/search.js';
import { createServer } from '../src/server.js';
import type { CompareDestinationsResult, Destination, Poi } from '../src/types.js';

const dests = allDestinations();
const byName = new Map(dests.map((d) => [d.name, d]));

async function connect() {
  const server = createServer();
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'compare-destinations-test', version: '0' });
  await Promise.all([server.connect(a), client.connect(b)]);
  return { client, close: () => client.close() };
}

type ToolResult = {
  isError?: boolean;
  content: Array<{ type: string; text?: string }>;
  structuredContent?: CompareDestinationsResult & { dataQuality?: { estimates: boolean; totalSights: number } };
};

/** A synthetic destination built from a real record, with the fields this tool reads overridden. */
function synth(
  id: string,
  name: string,
  opts: {
    country?: string;
    costs?: { budget?: Partial<Destination['dailyCostUSD']['budget']>; mid?: Partial<Destination['dailyCostUSD']['mid']>; luxury?: Partial<Destination['dailyCostUSD']['luxury']> };
    nightlyFeeUSD?: number;
    pois?: Poi[];
    tags?: string[];
    bestMonths?: number[];
  } = {},
): Destination {
  const base = byName.get('Rome')!;
  const tier = (t: 'budget' | 'mid' | 'luxury') => ({ ...base.dailyCostUSD[t], ...(opts.costs?.[t] ?? {}) });
  const d: Destination = {
    ...base,
    id,
    name,
    country: opts.country ?? 'Testland',
    countryCode: 'TL',
    dailyCostUSD: { budget: tier('budget'), mid: tier('mid'), luxury: tier('luxury') },
    pois: opts.pois ?? base.pois.slice(0, 4).map((p) => ({ ...p })),
    tags: opts.tags ?? base.tags,
    bestMonths: opts.bestMonths ?? base.bestMonths,
  };
  if (opts.nightlyFeeUSD !== undefined) d.nightlyFeeUSD = opts.nightlyFeeUSD;
  else delete d.nightlyFeeUSD;
  return d;
}

function sight(id: string, name: string, category = 'landmark', costUSD: number | null = 0): Poi {
  const base = byName.get('Rome')!.pois[0];
  const p: Poi = { ...base, id, name, category, tags: ['history'] };
  if (costUSD === null) delete (p as Partial<Poi>).costUSD;
  else p.costUSD = costUSD;
  return p;
}

test('compare_destinations is registered read-only, closed-world and text only, with a 2 to 4 destinations schema', async () => {
  const { client, close } = await connect();
  try {
    const tools = (await client.listTools()).tools;
    const tool = tools.find((t) => t.name === 'compare_destinations');
    assert.ok(tool, 'compare_destinations is registered');
    assert.equal(tool.annotations?.readOnlyHint, true);
    assert.equal(tool.annotations?.openWorldHint, false);
    assert.equal(tool._meta?.ui, undefined, 'compare_destinations has no view');
    const props = tool.inputSchema.properties as Record<string, { description?: string }>;
    assert.deepEqual(Object.keys(props), ['destinations']);
    assert.deepEqual([...(tool.inputSchema.required ?? [])], ['destinations']);
    assert.match(props.destinations.description ?? '', new RegExp(`2 to ${COMPARE_DEST_MAX} destinations`));
    assert.match(props.destinations.description ?? '', /close matches/);
    assert.match(props.destinations.description ?? '', /listed twice|repeated one is kept once/);
    assert.match(tool.description ?? '', /Which fits what/);
    assert.match(tool.description ?? '', /per-person-per-day cost/);
    assert.match(tool.description ?? '', new RegExp(`first ${COMPARE_DEST_TOP_SIGHTS} sights`));
    assert.equal(COMPARE_DEST_MIN, 2);
    assert.equal(COMPARE_DEST_MAX, 4);
    assert.equal(COMPARE_DEST_TOP_SIGHTS, 3);
    assert.equal(COMPARE_DEST_FIT_TIER, 'mid');
  } finally {
    await close();
  }
});

test('Berlin, Tokyo and Porto: a full table, the "which fits what" summary and every dataset field', async () => {
  const { client, close } = await connect();
  try {
    const args = { destinations: ['Berlin', 'Tokyo', 'Porto'] };
    const res = (await client.callTool({ name: 'compare_destinations', arguments: args })) as ToolResult;
    assert.ok(!res.isError, res.content[0].text);
    const sc = res.structuredContent!;
    const direct = compareDestinations(args);
    assert.equal(res.content[0].text, compareDestinationsSummary(direct));
    const { dataQuality: dq, ...rest } = sc;
    assert.deepEqual(rest, direct);
    assert.equal(dq?.estimates, true);
    assert.equal(dq?.totalSights, 2843);
    assert.deepEqual(Object.keys(sc).sort(), ['dataQuality', 'destinations', 'fits', 'kind']);
    assert.equal(sc.kind, 'compare-destinations');
    assert.equal('notes' in sc, false, 'no notes when every input was clean');

    const lines = res.content[0].text!.split('\n');
    assert.equal(lines[0], 'Destination comparison: Berlin (Germany), Tokyo (Japan) and Porto (Portugal).');
    assert.equal(lines[1], '');
    assert.equal(lines[2], '|  | Berlin | Tokyo | Porto |');
    assert.equal(lines[3], '|---|---|---|---|');
    assert.equal(lines[4], '| Country | Germany | Japan | Portugal |');
    assert.equal(lines[5], '| Per person per day, budget / mid / luxury | $80 / $197 / $520 | $73 / $187 / $595 | $57.50 / $135 / $345 |');
    assert.equal(lines[6], '| Best months | May, June, July, August, September | March, April, May, October, November | April, May, June, September, October |');
    assert.equal(lines[7], '| Sights | 16 | 14 | 12 |');
    assert.equal(
      lines[8],
      '| Top sights | Brandenburg Gate (landmark), Reichstag Building (landmark), Memorial to the Murdered Jews of Europe (landmark) | Senso-ji Temple (temple), Shibuya Crossing (landmark), Meiji Shrine (temple) | Ribeira (neighborhood), Dom Luis I Bridge (landmark), Livraria Lello (experience) |',
    );
    assert.equal(
      lines[9],
      '| Tags | history, art, culture, nightlife, food, city | food, culture, city, shopping, nightlife, architecture, family | food, culture, history, architecture, city, photography, budget |',
    );
    assert.equal(lines[10], '');
    assert.equal(lines[11], 'Which fits what:');
    assert.equal(lines[12], '- Cheapest per person per day (mid tier): Porto at $135 (Berlin $197, Tokyo $187).');
    assert.equal(lines[13], '- Most sights: Berlin (16).');
    assert.equal(lines[14], '- Most best months: Berlin, Tokyo and Porto, tied at 5.');
    assert.equal(lines[15], '- Best months for all of them: May.');
    assert.equal(lines[16], '- Shared tags: culture, food, city.');
    assert.equal(lines[17], '- Tags only one destination has: Berlin — art; Tokyo — shopping, family; Porto — photography, budget.');
    assert.equal(lines[18], COMPARE_DEST_NOTE);
    assert.equal(lines[19], DISCLAIMER);
    assert.equal(lines.length, 20);

    // Every structured field matches the dataset it came from.
    assert.deepEqual(sc.destinations.map((d) => d.id), ['berlin', 'tokyo', 'porto']);
    for (const d of sc.destinations) {
      const real = byName.get(d.name)!;
      assert.equal(d.country, real.country);
      assert.equal(d.region, real.region);
      assert.deepEqual(d.perPersonPerDayUSD, {
        budget: dailyPerPerson(real, 'budget'),
        mid: dailyPerPerson(real, 'mid'),
        luxury: dailyPerPerson(real, 'luxury'),
      });
      assert.deepEqual(d.bestMonths, real.bestMonths);
      assert.equal(d.bestMonthsText, real.bestMonths.map(monthName).join(', '));
      assert.equal(d.sightCount, real.pois.length);
      assert.deepEqual(d.tags, real.tags);
      assert.deepEqual(d.topSights.map((s) => s.id), real.pois.slice(0, 3).map((p) => p.id));
      assert.deepEqual(d.topSights.map((s) => s.name), real.pois.slice(0, 3).map((p) => p.name));
      assert.deepEqual(d.topSights.map((s) => s.category), real.pois.slice(0, 3).map((p) => p.category));
      assert.deepEqual(d.topSights.map((s) => s.price), real.pois.slice(0, 3).map((p) => p.costUSD));
    }
    assert.deepEqual(sc.destinations[0].topSights[0], { id: 'berlin-brandenburg-gate', name: 'Brandenburg Gate', category: 'landmark', price: 0 });
    assert.deepEqual(sc.destinations[1].topSights[1], { id: 'tokyo-shibuya-crossing', name: 'Shibuya Crossing', category: 'landmark', price: 0 });
    assert.equal(sc.destinations[2].perPersonPerDayUSD.budget, 57.5, 'half dollars are kept exactly');
    assert.deepEqual(sc.fits, {
      cheapestPerDay: { names: ['Porto'], perPersonPerDayUSD: 135, tier: 'mid' },
      mostSights: { names: ['Berlin'], count: 16 },
      mostBestMonths: { names: ['Berlin', 'Tokyo', 'Porto'], count: 5 },
      sharedBestMonths: [5],
      sharedTags: ['culture', 'food', 'city'],
      uniqueTags: [
        { name: 'Berlin', tags: ['art'] },
        { name: 'Tokyo', tags: ['shopping', 'family'] },
        { name: 'Porto', tags: ['photography', 'budget'] },
      ],
    });
  } finally {
    await close();
  }
});

test('two destinations: singular header, table without a third column, and a two-way summary', () => {
  const r = compareDestinations({ destinations: ['Tokyo', 'Lisbon'] });
  const lines = compareDestinationsSummary(r).split('\n');
  assert.equal(lines[0], 'Destination comparison: Tokyo (Japan) and Lisbon (Portugal).');
  assert.equal(lines[2], '|  | Tokyo | Lisbon |');
  assert.equal(lines[3], '|---|---|---|');
  assert.equal(lines[5], '| Per person per day, budget / mid / luxury | $73 / $187 / $595 | $63.50 / $157 / $445 |');
  assert.equal(lines[12], '- Cheapest per person per day (mid tier): Lisbon at $157 (Tokyo $187).');
  assert.equal(lines[13], '- Most sights: Tokyo and Lisbon, tied at 14.');
  assert.equal(lines[14], '- Most best months: Tokyo and Lisbon, tied at 5.');
  assert.equal(lines[15], '- Best months for all of them: April, May, October.');
  assert.equal(lines[16], '- Shared tags: food, culture, city.');
  assert.equal(lines[17], '- Tags only one destination has: Tokyo — shopping, nightlife, architecture, family; Lisbon — history, budget, photography.');
  assert.equal(lines.length, 20);
  assert.deepEqual(r.fits.sharedBestMonths, [4, 5, 10]);
  assert.deepEqual(r.fits.uniqueTags.map((u) => u.name), ['Tokyo', 'Lisbon']);
});

test('the summary handles no shared months or tags, and no unique tags', () => {
  const r = compareDestinations({ destinations: ['Tokyo', 'Cape Town', 'Reykjavik'] });
  const lines = compareDestinationsSummary(r).split('\n');
  assert.equal(lines[0], 'Destination comparison: Tokyo (Japan), Cape Town (South Africa) and Reykjavik (Iceland).');
  assert.equal(lines[12], '- Cheapest per person per day (mid tier): Cape Town at $160 (Tokyo $187, Reykjavik $380).');
  assert.equal(lines[13], '- Most sights: Tokyo, Cape Town and Reykjavik, tied at 14.');
  assert.equal(lines[14], '- Most best months: Cape Town (7: January, February, March, April, October, November, December).');
  assert.equal(lines[15], '- No month is among the best months of all of them.');
  assert.equal(lines[16], '- Shared tags: city.');
  assert.equal(lines[17], '- Tags only one destination has: Tokyo — shopping, nightlife, architecture, family; Cape Town — beach, history, wildlife; Reykjavik — adventure, wellness.');
  assert.deepEqual(r.fits.sharedBestMonths, []);
  assert.deepEqual(r.fits.sharedTags, ['city']);

  // Synthetic: identical tags on both and identical best months: no unique tag, everything shared.
  const a = synth('alpha', 'Alpha', { tags: ['food', 'art'], bestMonths: [4, 5] });
  const b = synth('beta', 'Beta', { tags: ['food', 'art'], bestMonths: [4, 5] });
  const same = compareDestinations({ destinations: ['Alpha', 'Beta'] }, [a, b]);
  assert.deepEqual(same.fits.sharedTags, ['food', 'art']);
  assert.deepEqual(same.fits.uniqueTags, []);
  assert.deepEqual(same.fits.sharedBestMonths, [4, 5]);
  const sameText = compareDestinationsSummary(same);
  assert.match(sameText, /- Shared tags: food, art\./);
  assert.match(sameText, /- No tag belongs to only one destination\./);
  assert.match(sameText, /- Best months for all of them: April, May\./);
  assert.match(sameText, /- Most best months: Alpha and Beta, tied at 2\./);
});

test('resolution: ids, names, aliases, case, text input, fuzzy and country notes', async () => {
  // Ids, lower-case names and aliases resolve to the same destination as the display name.
  const byId = compareDestinations({ destinations: ['berlin', 'tokyo'] });
  const byNameRes = compareDestinations({ destinations: ['Berlin', 'Tokyo'] });
  assert.deepEqual(byId, byNameRes);
  assert.deepEqual(byId.destinations.map((d) => d.name), ['Berlin', 'Tokyo']);
  const alias = compareDestinations({ destinations: ['Lisboa', 'NYC'] });
  assert.deepEqual(alias.destinations.map((d) => d.name), ['Lisbon', 'New York']);
  assert.equal(alias.notes, undefined, 'an alias is an exact match, not a fuzzy read');

  // Free text splits on commas, semicolons and "and".
  assert.deepEqual(compareDestinations({ destinations: 'Berlin, Tokyo and Porto' }), compareDestinations({ destinations: ['Berlin', 'Tokyo', 'Porto'] }));
  assert.deepEqual(compareDestinations({ destinations: 'Berlin; Tokyo & Porto' }).destinations.map((d) => d.id), ['berlin', 'tokyo', 'porto']);

  // A small typo is read and noted; a country resolves to its best-covered city and is noted.
  const typo = compareDestinations({ destinations: ['Tokyoo', 'Lisbon'] });
  assert.deepEqual(typo.destinations.map((d) => d.name), ['Tokyo', 'Lisbon']);
  assert.deepEqual(typo.notes, ['Read "Tokyoo" as Tokyo.']);
  assert.match(compareDestinationsSummary(typo), /\nRead "Tokyoo" as Tokyo\.\n/);
  const country = compareDestinations({ destinations: ['Japan', 'Germany'] });
  assert.deepEqual(country.destinations.map((d) => d.name), ['Tokyo', 'Berlin']);
  assert.deepEqual(country.notes, [
    'Japan is a country, so Tokyo (its best-covered city) was compared.',
    'Germany is a country, so Berlin (its best-covered city) was compared.',
  ]);
  // The order given is the order compared and printed, whatever the resolution path.
  assert.deepEqual(compareDestinations({ destinations: ['Porto', 'Berlin', 'Tokyo'] }).destinations.map((d) => d.name), ['Porto', 'Berlin', 'Tokyo']);
});

test('text input keeps dataset names with commas and "and" together, like plan_trip', () => {
  // Round 40: the text path split on every comma and "and", so a dataset name with a comma
  // ("Chicago, Illinois", "Washington, D.C.") or a country with "and" ("Trinidad and Tobago",
  // "Saint Vincent and the Grenadines") was broken and refused as an unknown place.
  const cases: Array<[string, string[]]> = [
    ['Chicago, Illinois and Lisbon', ['chicago', 'lisbon']],
    ['Washington, D.C. and Lisbon', ['washington-dc', 'lisbon']],
    ['Trinidad and Tobago and Tokyo', ['port-of-spain', 'tokyo']],
    ['Port of Spain, Trinidad and Tobago and Tokyo', ['port-of-spain', 'tokyo']],
    ['Saint Vincent and the Grenadines and Tokyo', ['kingstown', 'tokyo']],
    ['Tokyo, Japan and Osaka, Japan', ['tokyo', 'osaka']],
    ['Chicago, Illinois; Washington, D.C. & Tokyo', ['chicago', 'washington-dc', 'tokyo']],
  ];
  for (const [text, ids] of cases) {
    const r = compareDestinations({ destinations: text });
    assert.deepEqual(r.destinations.map((d) => d.id), ids, text);
    assert.equal(r.notes, undefined, `${text}: no read note for an exact name`);
  }
  // A single place that happens to contain a comma is not enough to compare, and the list limit
  // still counts places after splitting.
  assert.throws(() => compareDestinations({ destinations: 'Chicago, Illinois' }), /At least 2 destinations are needed/);
  assert.throws(() => compareDestinations({ destinations: 'Tokyo, Kyoto, Lisbon, Rome and Paris' }), /Too many destinations/);
});

test('duplicates are kept once with a note; one unique destination left is an error', async () => {
  const { client, close } = await connect();
  try {
    const r = compareDestinations({ destinations: ['Tokyo', 'Berlin', 'tokyo'] });
    assert.deepEqual(r.destinations.map((d) => d.name), ['Tokyo', 'Berlin']);
    assert.deepEqual(r.notes, ['Tokyo was listed twice; kept it once.']);
    const text = compareDestinationsSummary(r);
    assert.equal(text.split('\n')[0], 'Destination comparison: Tokyo (Japan) and Berlin (Germany).');
    assert.match(text, /\nTokyo was listed twice; kept it once\.\n/);

    // Same by id, and through a country: Tokyo twice, or Tokyo named twice.
    assert.deepEqual(compareDestinations({ destinations: ['tokyo', 'Tokyo', 'Lisbon'] }).notes, ['Tokyo was listed twice; kept it once.']);
    const jp = compareDestinations({ destinations: ['Tokyo', 'Japan', 'Lisbon'] });
    assert.deepEqual(jp.destinations.map((d) => d.name), ['Tokyo', 'Lisbon']);
    assert.deepEqual(jp.notes, [
      'Japan is a country, so Tokyo (its best-covered city) was compared.',
      'Tokyo was listed twice; kept it once.',
    ]);
    // Listed three or more times: one note, with the real count (round 40: it printed the same
    // "listed twice" note once per extra copy).
    const thrice = compareDestinations({ destinations: ['Tokyo', 'Berlin', 'tokyo', 'Tokyo'] });
    assert.deepEqual(thrice.destinations.map((d) => d.name), ['Tokyo', 'Berlin']);
    assert.deepEqual(thrice.notes, ['Tokyo was listed 3 times; kept it once.']);
    assert.equal(compareDestinationsSummary(thrice).split('\n').filter((l) => /kept it once/.test(l)).length, 1);

    // Two copies of the same destination leave one: an error naming the duplicate.
    assert.throws(() => compareDestinations({ destinations: ['Tokyo', 'tokyo'] }), (e: unknown) => {
      assert.ok(e instanceof PlanError);
      assert.equal(e.message, 'Only one destination is left after removing duplicates (Tokyo); give 2 different destinations to compare, for example ["Tokyo", "Lisbon"].');
      return true;
    });
    assert.throws(() => compareDestinations({ destinations: ['Japan', 'Tokyo'] }), /Only one destination is left after removing duplicates \(Tokyo\)/);
    const res = (await client.callTool({ name: 'compare_destinations', arguments: { destinations: ['Tokyo', 'Tokyo'] } })) as ToolResult;
    assert.equal(res.isError, true);
    assert.equal(
      res.content[0].text,
      'Only one destination is left after removing duplicates (Tokyo); give 2 different destinations to compare, for example ["Tokyo", "Lisbon"].',
    );
  } finally {
    await close();
  }
});

test('unknown destinations: a helpful PlanError listing close matches', async () => {
  const { client, close } = await connect();
  try {
    assert.throws(() => compareDestinations({ destinations: ['Atlantis', 'Lisbon'] }), (e: unknown) => {
      assert.ok(e instanceof PlanError);
      assert.equal(e.message, 'Not in the TripCanvas dataset yet: Atlantis. Did you mean: Athens, Lucerne, Tunis?');
      return true;
    });
    // Two unknown names are both named; suggestions are pooled and deduplicated.
    assert.throws(() => compareDestinations({ destinations: ['Atlantis', 'Nowhereville'] }), /Not in the TripCanvas dataset yet: Atlantis, Nowhereville\. Did you mean: /);
    // No close match: no "Did you mean" tail.
    assert.throws(() => compareDestinations({ destinations: ['Tokyo', 'Zzzzzzzzzzzz'] }), (e: unknown) => {
      assert.ok(e instanceof PlanError);
      assert.equal(e.message, 'Not in the TripCanvas dataset yet: Zzzzzzzzzzzz.');
      return true;
    });
    // Hostile text is cleaned and capped, never echoed whole.
    assert.throws(() => compareDestinations({ destinations: ['Tokyo', 'x'.repeat(1_000_000)] }), (e: unknown) => e instanceof PlanError && e.message.length < 140);
    assert.throws(() => compareDestinations({ destinations: ['Tokyo', 'a\u202eb\u0000c'] }), /Not in the TripCanvas dataset yet: a b c\./);

    const res = (await client.callTool({ name: 'compare_destinations', arguments: { destinations: ['Tokyo', 'Atlantis'] } })) as ToolResult;
    assert.equal(res.isError, true);
    assert.equal(res.content[0].text, 'Not in the TripCanvas dataset yet: Atlantis. Did you mean: Athens, Lucerne, Tunis?');
  } finally {
    await close();
  }
});

test('fewer than 2 and more than 4 destinations are clear errors, at the engine and over MCP', async () => {
  const { client, close } = await connect();
  try {
    // Empty and blank input.
    for (const bad of [[], '', '   ', 42 as unknown as string, undefined as unknown as string[]]) {
      assert.throws(() => compareDestinations({ destinations: bad }), (e: unknown) => {
        assert.ok(e instanceof PlanError);
        assert.equal(e.message, 'Give 2 to 4 destinations to compare, for example ["Tokyo", "Lisbon"].');
        return true;
      }, `destinations ${JSON.stringify(bad)} is refused`);
    }
    // One destination.
    assert.throws(() => compareDestinations({ destinations: ['Tokyo'] }), (e: unknown) => {
      assert.ok(e instanceof PlanError);
      assert.equal(e.message, 'At least 2 destinations are needed to compare (got 1: Tokyo). Give 2 to 4 destinations, for example ["Tokyo", "Lisbon"].');
      return true;
    });
    assert.throws(() => compareDestinations({ destinations: 'Tokyo' }), /At least 2 destinations are needed to compare \(got 1: Tokyo\)\./);
    // Five destinations.
    const five = ['Tokyo', 'Kyoto', 'Osaka', 'Lisbon', 'Porto'];
    assert.throws(() => compareDestinations({ destinations: five }), (e: unknown) => {
      assert.ok(e instanceof PlanError);
      assert.equal(e.message, 'Too many destinations: compare_destinations compares 2 to 4 at a time; got 5. Drop 1 and try again.');
      return true;
    });
    assert.throws(() => compareDestinations({ destinations: 'Tokyo, Kyoto, Osaka, Lisbon, Porto' }), /Too many destinations: compare_destinations compares 2 to 4 at a time; got 5\./);
    assert.throws(() => compareDestinations({ destinations: [...five, 'Rome'] }), /got 6\. Drop 2 and try again\./);
    // Four is allowed.
    assert.equal(compareDestinations({ destinations: ['Tokyo', 'Kyoto', 'Osaka', 'Lisbon'] }).destinations.length, 4);

    // Over MCP: one destination and five in text reach the engine; five in a list is refused by the schema.
    const one = (await client.callTool({ name: 'compare_destinations', arguments: { destinations: ['Tokyo'] } })) as ToolResult;
    assert.equal(one.isError, true);
    assert.match(one.content[0].text ?? '', /^At least 2 destinations are needed to compare \(got 1: Tokyo\)\./);
    const oneText = (await client.callTool({ name: 'compare_destinations', arguments: { destinations: 'Tokyo' } })) as ToolResult;
    assert.equal(oneText.isError, true);
    assert.match(oneText.content[0].text ?? '', /^At least 2 destinations are needed to compare/);
    const fiveText = (await client.callTool({ name: 'compare_destinations', arguments: { destinations: 'Tokyo, Kyoto, Osaka, Lisbon, Porto' } })) as ToolResult;
    assert.equal(fiveText.isError, true);
    assert.match(fiveText.content[0].text ?? '', /^Too many destinations: compare_destinations compares 2 to 4 at a time; got 5\./);
    for (const badArgs of [{ destinations: [] }, { destinations: five }, { destinations: 'x'.repeat(2001) }, {}, { destinations: 7 }]) {
      const r = (await client.callTool({ name: 'compare_destinations', arguments: badArgs })) as ToolResult;
      assert.equal(r.isError, true, `${JSON.stringify(badArgs).slice(0, 80)} is a schema error`);
      assert.match(r.content[0].text ?? '', /^Input validation error/);
    }
    // A list item over the 200-character name limit is a schema error too.
    const longItem = (await client.callTool({ name: 'compare_destinations', arguments: { destinations: ['Tokyo', 'x'.repeat(201)] } })) as ToolResult;
    assert.equal(longItem.isError, true);
    assert.match(longItem.content[0].text ?? '', /^Input validation error/);
  } finally {
    await close();
  }
});

test('synthetic dataset: ties, nightly fee, missing prices, empty fields, pipe escaping and top-three cut', () => {
  // Equal mid cost ties for cheapest; Beta has the most sights; Beta and Gamma tie on best months.
  const alpha = synth('alpha', 'Alpha', {
    costs: { budget: { stay: 60, food: 20, transport: 5, activities: 5 }, mid: { stay: 120, food: 40, transport: 10, activities: 10 }, luxury: { stay: 300, food: 80, transport: 20, activities: 40 } },
    pois: [sight('a-1', 'Alpha One', 'landmark', 0), sight('a-2', 'Alpha Two', 'museum', 12), sight('a-3', 'Alpha Three', 'temple', null), sight('a-4', 'Alpha Four', 'nature', 5), sight('a-5', 'Alpha Five', 'food', 3)],
    tags: ['food', 'art'],
    bestMonths: [1, 2],
  });
  const beta = synth('beta', 'Beta', {
    costs: { budget: { stay: 60, food: 20, transport: 5, activities: 5 }, mid: { stay: 120, food: 40, transport: 10, activities: 10 }, luxury: { stay: 300, food: 80, transport: 20, activities: 40 } },
    pois: [sight('b-1', 'Beta One'), sight('b-2', 'Beta Two'), sight('b-3', 'Beta Three'), sight('b-4', 'Beta Four'), sight('b-5', 'Beta Five'), sight('b-6', 'Beta Six'), sight('b-7', 'Beta Seven')],
    tags: ['food', 'history'],
    bestMonths: [2, 3, 4],
  });
  const gamma = synth('gamma', 'Gamma', {
    costs: { budget: { stay: 80, food: 20, transport: 5, activities: 5 }, mid: { stay: 150, food: 40, transport: 10, activities: 10 }, luxury: { stay: 300, food: 80, transport: 20, activities: 40 } },
    pois: [sight('g-1', 'Gamma One'), sight('g-2', 'Gamma Two'), sight('g-3', 'Gamma Three')],
    tags: ['food'],
    bestMonths: [2, 3, 4],
  });
  const r = compareDestinations({ destinations: ['Alpha', 'Beta', 'Gamma'] }, [alpha, beta, gamma]);
  assert.deepEqual(r.destinations.map((d) => d.perPersonPerDayUSD), [
    { budget: 60, mid: 120, luxury: 290 },
    { budget: 60, mid: 120, luxury: 290 },
    { budget: 70, mid: 135, luxury: 290 },
  ]);
  assert.deepEqual(r.fits, {
    cheapestPerDay: { names: ['Alpha', 'Beta'], perPersonPerDayUSD: 120, tier: 'mid' },
    mostSights: { names: ['Beta'], count: 7 },
    mostBestMonths: { names: ['Beta', 'Gamma'], count: 3 },
    sharedBestMonths: [2],
    sharedTags: ['food'],
    uniqueTags: [
      { name: 'Alpha', tags: ['art'] },
      { name: 'Beta', tags: ['history'] },
    ],
  });
  // Top sights: only the first three; price present only where the data has one.
  assert.deepEqual(r.destinations[0].topSights, [
    { id: 'a-1', name: 'Alpha One', category: 'landmark', price: 0 },
    { id: 'a-2', name: 'Alpha Two', category: 'museum', price: 12 },
    { id: 'a-3', name: 'Alpha Three', category: 'temple' },
  ]);
  assert.equal('price' in r.destinations[0].topSights[2], false);
  assert.equal(r.destinations[0].sightCount, 5);
  assert.equal(r.destinations[1].topSights.length, 3);

  const text = compareDestinationsSummary(r);
  assert.match(text, /- Cheapest per person per day \(mid tier\): Alpha and Beta, tied at \$120\./);
  assert.match(text, /- Most sights: Beta \(7\)\./);
  assert.match(text, /- Most best months: Beta and Gamma, tied at 3\./);
  assert.match(text, /- Best months for all of them: February\./);
  assert.match(text, /- Shared tags: food\./);
  assert.match(text, /- Tags only one destination has: Alpha — art; Beta — history\./);
  assert.match(text, /\| Per person per day, budget \/ mid \/ luxury \| \$60 \/ \$120 \/ \$290 \| \$60 \/ \$120 \/ \$290 \| \$70 \/ \$135 \/ \$290 \|/);

  // The nightly visitor fee counts in every tier (as dailyPerPerson does).
  const noFee = synth('nofee', 'No Fee', { pois: [sight('f-1', 'Fee Sight')], tags: [], bestMonths: [] });
  const fee = synth('fee', 'Fee Town', { nightlyFeeUSD: 15, pois: [sight('f-1', 'Fee Sight')], tags: [], bestMonths: [] });
  const withFee = compareDestinations({ destinations: ['No Fee', 'Fee Town'] }, [noFee, fee]);
  assert.equal(withFee.destinations[1].perPersonPerDayUSD.mid, dailyPerPerson(fee, 'mid'));
  assert.equal(withFee.destinations[1].perPersonPerDayUSD.mid, withFee.destinations[0].perPersonPerDayUSD.mid + 15);
  assert.equal(withFee.destinations[1].perPersonPerDayUSD.budget, withFee.destinations[0].perPersonPerDayUSD.budget + 15);
  assert.equal(withFee.destinations[1].perPersonPerDayUSD.luxury, withFee.destinations[0].perPersonPerDayUSD.luxury + 15);

  // Empty fields do not break the table or the summary.
  const empty = synth('empty', 'Empty', { pois: [], tags: [], bestMonths: [] });
  const bare = compareDestinations({ destinations: ['Alpha', 'Empty'] }, [alpha, empty]);
  assert.deepEqual(bare.destinations[1].topSights, []);
  assert.equal(bare.destinations[1].bestMonthsText, '');
  assert.equal(bare.fits.mostBestMonths.count, 2);
  assert.deepEqual(bare.fits.sharedBestMonths, []);
  assert.deepEqual(bare.fits.sharedTags, []);
  const bareText = compareDestinationsSummary(bare);
  assert.match(bareText, /\| Best months \| January, February \| n\/a \|/);
  assert.match(bareText, /\| Sights \| 5 \| 0 \|/);
  assert.match(bareText, /\| Top sights \| Alpha One \(landmark\), Alpha Two \(museum\), Alpha Three \(temple\) \| none listed \|/);
  assert.match(bareText, /\| Tags \| food, art \| none \|/);
  assert.match(bareText, /- No month is among the best months of all of them\./);
  assert.match(bareText, /- No tags are shared by all of them\./);
  assert.match(bareText, /- Tags only one destination has: Alpha — food, art\./);

  // Two destinations with no best months at all: the "most best months" line is left out.
  const twoEmpty = compareDestinations({ destinations: ['Empty', 'Empty Too'] }, [empty, synth('empty2', 'Empty Too', { pois: [], tags: [], bestMonths: [] })]);
  assert.equal(twoEmpty.fits.mostBestMonths.count, 0);
  assert.doesNotMatch(compareDestinationsSummary(twoEmpty), /Most best months:/);
  assert.match(compareDestinationsSummary(twoEmpty), /- No tag belongs to only one destination\./);

  // A pipe in a name is escaped so the Markdown table keeps its columns.
  const piped = synth('piped', 'Pipe', { pois: [sight('p-1', 'A | B', 'landmark', 0)], tags: ['food'], bestMonths: [1] });
  const pipeText = compareDestinationsSummary(compareDestinations({ destinations: ['Alpha', 'Pipe'] }, [alpha, piped]));
  assert.match(pipeText, /\| Top sights \| Alpha One \(landmark\), Alpha Two \(museum\), Alpha Three \(temple\) \| A \\\| B \(landmark\) \|/);

  // Deterministic: repeated calls are byte-identical.
  assert.equal(JSON.stringify(compareDestinations({ destinations: ['Alpha', 'Beta', 'Gamma'] }, [alpha, beta, gamma])), JSON.stringify(r));
  assert.equal(compareDestinationsSummary(r), text);
});

test('engine validation: non-string items are ignored and bad shapes are refused', () => {
  // Mixed lists drop non-strings and blanks before counting.
  const mixed = compareDestinations({ destinations: ['Tokyo', 42, '', '  ', 'Lisbon'] as unknown as string[] });
  assert.deepEqual(mixed.destinations.map((d) => d.name), ['Tokyo', 'Lisbon']);
  assert.throws(() => compareDestinations({ destinations: ['Tokyo', 42] as unknown as string[] }), /At least 2 destinations are needed/);
  assert.throws(() => compareDestinations({ destinations: null as unknown as string[] }), /Give 2 to 4 destinations to compare/);
  assert.throws(() => compareDestinations({} as CompareDestinationsParams), /Give 2 to 4 destinations to compare/);
  assert.throws(() => compareDestinations({ destinations: { 0: 'Tokyo' } as unknown as string[] }), /Give 2 to 4 destinations to compare/);
});

test('MCP: text equals the summary, structuredContent carries dataQuality, and a clean call has no notes', async () => {
  const { client, close } = await connect();
  try {
    const res = (await client.callTool({ name: 'compare_destinations', arguments: { destinations: 'Berlin, Tokyo and Porto' } })) as ToolResult;
    assert.ok(!res.isError, res.content[0].text);
    const direct = compareDestinations({ destinations: 'Berlin, Tokyo and Porto' });
    assert.equal(res.content[0].text, compareDestinationsSummary(direct));
    assert.deepEqual(res.structuredContent!.destinations, direct.destinations);
    assert.deepEqual(res.structuredContent!.fits, direct.fits);
    assert.equal(res.structuredContent!.kind, 'compare-destinations');
    assert.equal(res.structuredContent!.dataQuality?.estimates, true);

    // A call with a note returns it in structuredContent too, and the text ends with note, note-line, disclaimer.
    const dup = (await client.callTool({ name: 'compare_destinations', arguments: { destinations: ['Tokyo', 'Berlin', 'tokyo'] } })) as ToolResult;
    assert.ok(!dup.isError);
    assert.deepEqual(dup.structuredContent!.notes, ['Tokyo was listed twice; kept it once.']);
    assert.equal(dup.content[0].text!.split('\n').at(-3), 'Tokyo was listed twice; kept it once.');
    assert.equal(dup.content[0].text!.split('\n').at(-2), COMPARE_DEST_NOTE);
    assert.equal(dup.content[0].text!.split('\n').at(-1), DISCLAIMER);

    // Commas and "and" inside a dataset place name ("Washington, D.C.", "Chicago, Illinois") do
    // not split the text over MCP either.
    const dc = (await client.callTool({ name: 'compare_destinations', arguments: { destinations: 'Washington, D.C. and Chicago, Illinois' } })) as ToolResult;
    assert.ok(!dc.isError, dc.content[0].text);
    assert.deepEqual(dc.structuredContent!.destinations.map((d) => d.id), ['washington-dc', 'chicago']);
    assert.ok(dc.content[0].text!.startsWith('Destination comparison: Washington, D.C. (United States) and Chicago (United States).'));
  } finally {
    await close();
  }
});
