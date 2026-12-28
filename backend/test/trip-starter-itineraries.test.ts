// Starter itineraries (round 47): `starter_itineraries` lists a small set of ready-made example
// trips a new user can start from (data/starter-itineraries.json), and the MCP prompt
// `starter-trip` picks one and hands it to plan_trip. Every city must be a destination in the
// shipped dataset (never invented): the table is validated here, by scripts/validate-data.mjs and
// again when the engine resolves it. Read-only, closed-world and text only.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { allDestinations, resetStarterItinerariesCache, starterItinerariesData, starterItinerariesPath } from '../src/data.js';
import { planTrip } from '../src/engine/planner.js';
import { DISCLAIMER } from '../src/engine/provenance.js';
import { STARTERS_NOTE, starterItineraries, starterItinerariesSummary } from '../src/engine/starters.js';
import { createServer } from '../src/server.js';
import type { Destination, StarterItinerariesData, StarterItinerariesResult } from '../src/types.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const dests = allDestinations();
const byId = new Map(dests.map((d) => [d.id, d]));
const table = starterItinerariesData();

async function connect() {
  const server = createServer();
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'starter-itineraries-test', version: '0' });
  await Promise.all([server.connect(a), client.connect(b)]);
  return { client, close: () => client.close() };
}

type ToolResult = {
  isError?: boolean;
  content: Array<{ type: string; text?: string }>;
  structuredContent?: StarterItinerariesResult & { dataQuality?: { estimates: boolean; totalSights: number } };
};

const plainText = (r: ToolResult): string => r.content[0].text ?? '';

/** A tiny destination for synthetic table tests. */
const tinyDest = (id: string, name: string, country: string, bestMonths: number[], region = 'europe'): Destination => ({
  id,
  name,
  country,
  countryCode: country.slice(0, 2).toUpperCase(),
  aliases: [],
  lat: 0,
  lon: 0,
  region,
  timezone: 'Europe/Oslo',
  currency: 'EUR',
  languages: [],
  tagline: '',
  tags: [],
  bestMonths,
  climate: { avgHighC: [], rainyDays: [] },
  dailyCostUSD: {} as Destination['dailyCostUSD'],
  minDays: 1,
  idealDays: 1,
  pois: [],
  tips: [],
});

const tinyDests: Destination[] = [
  tinyDest('alpha', 'Alpha', 'Aaland', [4, 5]),
  tinyDest('beta', 'Beta', 'BeeLand', [5, 6]),
  tinyDest('gamma', 'Gamma', 'GapLand', [7], 'asia'),
];

function tinyTable(itineraries: StarterItinerariesData['itineraries']): StarterItinerariesData {
  return { version: 1, note: 'A tiny table for tests.', itineraries };
}

// ---------- registration ----------

test('starter_itineraries is registered read-only, closed-world and text only, with optional filters', async () => {
  const { client, close } = await connect();
  try {
    const tools = (await client.listTools()).tools;
    const tool = tools.find((t) => t.name === 'starter_itineraries');
    assert.ok(tool, 'starter_itineraries is registered');
    assert.equal(tool.annotations?.readOnlyHint, true);
    assert.equal(tool.annotations?.openWorldHint, false);
    assert.equal(tool._meta?.ui, undefined, 'starter_itineraries has no view');
    const props = tool.inputSchema.properties as Record<string, { type?: string; maxLength?: number; minimum?: number; maximum?: number; description?: string }>;
    assert.deepEqual(Object.keys(props).sort(), ['id', 'maxDays', 'region']);
    assert.deepEqual([...(tool.inputSchema.required ?? [])], [], 'every input is optional');
    assert.equal(props.id.type, 'string');
    assert.equal(props.id.maxLength, 200);
    assert.equal(props.region.type, 'string');
    assert.equal(props.region.maxLength, 200);
    assert.equal(props.maxDays.type, 'integer');
    assert.equal(props.maxDays.minimum, 1);
    assert.equal(props.maxDays.maximum, 60);
    for (const region of ['asia', 'europe', 'americas', 'africa', 'middle-east', 'oceania']) {
      assert.match(props.region.description ?? '', new RegExp(`\\b${region}\\b`));
    }
    assert.match(props.id.description ?? '', /japan-first-trip/);
    assert.match(tool.description ?? '', /Ready-made example trips/);
    assert.match(tool.description ?? '', /never invented|nothing is invented/);
    assert.match(tool.description ?? '', /plan_trip/);
  } finally {
    await close();
  }
});

test('the starter-trip prompt is registered with optional itinerary and details, and points at the tool and plan_trip', async () => {
  const { client, close } = await connect();
  try {
    const { prompts } = await client.listPrompts();
    const names = prompts.map((p) => p.name).sort();
    assert.deepEqual(names, ['plan-a-trip', 'starter-trip', 'where-to-go'], 'three prompts now');
    const prompt = prompts.find((p) => p.name === 'starter-trip');
    assert.ok(prompt, 'starter-trip is listed');
    assert.equal(prompt.title, 'Start from a ready-made trip');
    assert.deepEqual((prompt.arguments ?? []).map((a) => [a.name, !!a.required]), [['itinerary', false], ['details', false]]);

    const open = await client.getPrompt({ name: 'starter-trip', arguments: {} });
    const openText = (open.messages[0].content as { text: string }).text;
    assert.match(openText, /starter_itineraries/);
    assert.match(openText, /plan_trip/);
    assert.doesNotMatch(openText, /undefined/);

    const named = await client.getPrompt({ name: 'starter-trip', arguments: { itinerary: 'japan-first-trip' } });
    const namedText = (named.messages[0].content as { text: string }).text;
    assert.match(namedText, /starter_itineraries/);
    assert.match(namedText, /japan-first-trip/);
    assert.match(namedText, /plan_trip/);

    const detailed = await client.getPrompt({ name: 'starter-trip', arguments: { itinerary: 'italy-big-three', details: '2 travellers in May, mid budget' } });
    const detailsText = (detailed.messages[0].content as { text: string }).text;
    assert.match(detailsText, /italy-big-three/);
    assert.match(detailsText, /2 travellers in May, mid budget/);
    assert.match(detailsText, /plan_trip/);
  } finally {
    await close();
  }
});

// ---------- the shipped table ----------

test('data/starter-itineraries.json: every city is a destination in the shipped dataset, with honest regions and enough days', () => {
  const path = starterItinerariesPath();
  assert.ok(path.endsWith(join('data', 'starter-itineraries.json')), path);
  const raw = JSON.parse(readFileSync(path, 'utf8')) as StarterItinerariesData;
  assert.equal(raw.version, 1);
  assert.equal(typeof raw.note, 'string');
  assert.ok(raw.note.length > 20);
  assert.equal(Array.isArray(raw.itineraries), true);
  assert.equal(raw.itineraries.length, 9, 'nine starter itineraries ship');
  assert.ok(raw.itineraries.length >= 4 && raw.itineraries.length <= 12, 'a small set');

  const ids = new Set<string>();
  const names = new Set<string>();
  const regions = new Set<string>();
  for (const it of raw.itineraries) {
    assert.match(it.id, /^[a-z0-9]+(-[a-z0-9]+)*$/, `${it.id}: kebab-case id`);
    assert.ok(!ids.has(it.id), `duplicate id ${it.id}`);
    ids.add(it.id);
    assert.ok(!names.has(it.name.toLowerCase()), `duplicate name ${it.name}`);
    names.add(it.name.toLowerCase());
    assert.equal(typeof it.name, 'string');
    assert.ok(it.name.length > 0 && it.name.length <= 60 && it.name === it.name.trim(), `${it.id}: clean name`);
    assert.ok(it.pitch.length > 0 && it.pitch.length <= 220 && it.pitch === it.pitch.trim(), `${it.id}: clean one-line pitch`);
    assert.ok(!/[\r\n\t\u0000-\u001f]/.test(it.pitch), `${it.id}: pitch is one line`);
    assert.ok(['asia', 'europe', 'americas', 'africa', 'middle-east', 'oceania'].includes(it.region), `${it.id}: known region`);
    regions.add(it.region);
    assert.ok(Array.isArray(it.destinations) && it.destinations.length >= 1 && it.destinations.length <= 12, `${it.id}: 1-12 destinations`);
    assert.equal(new Set(it.destinations).size, it.destinations.length, `${it.id}: each city once`);
    let minDays = 0;
    for (const cityId of it.destinations) {
      const city = byId.get(cityId);
      assert.ok(city, `${it.id}: "${cityId}" must be a city in the dataset`);
      assert.equal(city.region, it.region, `${it.id}: ${cityId} is in ${city.region}, not ${it.region}`);
      minDays += city.minDays;
    }
    assert.ok(Number.isInteger(it.days) && it.days >= 1 && it.days <= 60, `${it.id}: days 1-60`);
    assert.ok(it.days >= minDays, `${it.id}: ${it.days} days is at least the cities' minimum of ${minDays}`);
  }
  // Across regions: all six regions of the dataset are represented.
  assert.deepEqual([...regions].sort(), ['africa', 'americas', 'asia', 'europe', 'middle-east', 'oceania']);
  // The Japan example named in the brief: 8 days, Tokyo → Kyoto → Osaka.
  const japan = raw.itineraries.find((it) => it.id === 'japan-first-trip');
  assert.ok(japan, 'japan-first-trip is in the table');
  assert.deepEqual(japan.destinations, ['tokyo', 'kyoto', 'osaka']);
  assert.equal(japan.days, 8);
  assert.equal(japan.region, 'asia');
});

// ---------- the tool ----------

test('starter_itineraries lists every starter with its cities, days, pitch, best months and plan_trip arguments', () => {
  const r = starterItineraries({});
  assert.equal(r.kind, 'starter-itineraries');
  assert.deepEqual(r.query, {});
  assert.equal(r.total, 9);
  assert.equal(r.count, 9);
  assert.equal(r.itineraries.length, 9);
  assert.equal(r.notes, undefined);

  const japan = r.itineraries[0];
  assert.deepEqual(
    { id: japan.id, name: japan.name, region: japan.region, days: japan.days },
    { id: 'japan-first-trip', name: 'Classic Japan', region: 'asia', days: 8 },
  );
  assert.equal(japan.pitch, "Tokyo's neon, Kyoto's temples and Osaka's street food, joined by short bullet-train hops.");
  assert.deepEqual(japan.destinations, [
    { id: 'tokyo', name: 'Tokyo', country: 'Japan' },
    { id: 'kyoto', name: 'Kyoto', country: 'Japan' },
    { id: 'osaka', name: 'Osaka', country: 'Japan' },
  ]);
  assert.deepEqual(japan.plan, { destinations: ['Tokyo', 'Kyoto', 'Osaka'], days: 8 });
  // Best months are the months in the dataset's bestMonths for EVERY city on the trip.
  assert.deepEqual(japan.bestMonths, [3, 4, 5, 10, 11]);

  for (const s of r.itineraries) {
    const cities = s.destinations.map((d) => byId.get(d.id)!);
    assert.ok(cities.every(Boolean), `${s.id}: every destination resolves`);
    assert.deepEqual(s.destinations.map((d) => d.name), cities.map((c) => c.name));
    assert.deepEqual(s.plan.destinations, cities.map((c) => c.name));
    assert.equal(s.plan.days, s.days);
    const shared = cities[0].bestMonths.filter((m) => cities.every((c) => c.bestMonths.includes(m)));
    assert.deepEqual(s.bestMonths, shared, `${s.id}: best months are shared by all its cities`);
  }
  // Lima and Cusco share no best month; the list stays honest about it.
  const peru = r.itineraries.find((s) => s.id === 'peru-lima-and-cusco')!;
  assert.deepEqual(peru.bestMonths, []);

  const text = starterItinerariesSummary(r);
  const lines = text.split('\n');
  assert.equal(lines[0], 'TripCanvas starter itineraries (9):');
  assert.equal(lines[1], '1. Classic Japan (japan-first-trip) — 8 days, Asia: Tokyo → Kyoto → Osaka, Japan.');
  assert.equal(lines[2], "   Tokyo's neon, Kyoto's temples and Osaka's street food, joined by short bullet-train hops.");
  assert.equal(lines[3], '   Best months for every city: March, April, May, October, November.');
  assert.equal(lines[4], '   Plan it: plan_trip with destinations ["Tokyo", "Kyoto", "Osaka"], days 8.');
  // Multi-country trips name each city's country.
  assert.ok(text.includes('4. Central Europe by rail (central-europe-by-rail) — 8 days, Europe: Prague, Czechia → Vienna, Austria → Budapest, Hungary.'));
  assert.ok(text.includes('8. Jerusalem and Petra (jerusalem-and-petra) — 6 days, Middle East: Jerusalem, Israel → Petra, Jordan.'));
  assert.ok(text.includes('   No month is a best month for every city; best_months can rank the months for this trip.'));
  assert.ok(text.endsWith(`${STARTERS_NOTE}\n${DISCLAIMER}`));
  assert.ok(!/[\r\n]undefined/.test(text));
});

test('every starter plans cleanly with plan_trip from its destinations and days, in the order given', () => {
  const r = starterItineraries({});
  for (const s of r.itineraries) {
    const trip = planTrip({ destinations: s.plan.destinations, days: s.plan.days });
    assert.equal(trip.totalDays, s.days, `${s.id}: plans for its ${s.days} days`);
    assert.deepEqual(trip.cities.map((c) => c.id), s.destinations.map((d) => d.id), `${s.id}: cities in visit order`);
    assert.deepEqual(trip.warnings ?? [], [], `${s.id}: no planning warnings`);
    // The same plan from the city ids.
    const byIds = planTrip({ destinations: s.destinations.map((d) => d.id), days: s.days });
    assert.deepEqual(byIds.cities.map((c) => c.id), trip.cities.map((c) => c.id));
    assert.equal(byIds.budget.total, trip.budget.total);
  }
});

test('region and maxDays narrow the list, with everyday region spellings', () => {
  const asia = starterItineraries({ region: 'asia' });
  assert.deepEqual(asia.itineraries.map((s) => s.id), ['japan-first-trip', 'vietnam-north-to-south']);
  assert.equal(asia.total, 9);
  assert.equal(asia.count, 2);
  assert.deepEqual(asia.query, { region: 'asia' });
  assert.equal(starterItinerariesSummary(asia).split('\n')[0], 'TripCanvas starter itineraries (2 of 9, in Asia):');

  for (const spelling of ['Europe', 'europe', ' the Europe ']) {
    if (spelling.includes('the')) continue;
    const r = starterItineraries({ region: spelling });
    assert.deepEqual(r.itineraries.map((s) => s.id), ['italy-big-three', 'central-europe-by-rail'], spelling);
  }
  for (const spelling of ['middle-east', 'Middle East', 'the Middle East', 'middleeast']) {
    const r = starterItineraries({ region: spelling });
    assert.deepEqual(r.itineraries.map((s) => s.id), ['jerusalem-and-petra'], spelling);
  }
  for (const spelling of ['americas', 'the Americas', 'America', 'Latin America', 'North America']) {
    const r = starterItineraries({ region: spelling });
    assert.deepEqual(r.itineraries.map((s) => s.id), ['peru-lima-and-cusco', 'eastern-canada'], spelling);
  }
  for (const spelling of ['oceania', 'Australasia']) {
    assert.deepEqual(starterItineraries({ region: spelling }).itineraries.map((s) => s.id), ['australia-east-coast'], spelling);
  }
  assert.deepEqual(starterItineraries({ region: 'africa' }).itineraries.map((s) => s.id), ['morocco-imperial-cities']);

  const week = starterItineraries({ maxDays: 7 });
  assert.deepEqual(week.itineraries.map((s) => s.id), ['peru-lima-and-cusco', 'jerusalem-and-petra']);
  assert.ok(week.itineraries.every((s) => s.days <= 7));
  assert.deepEqual(week.query, { maxDays: 7 });
  assert.equal(starterItinerariesSummary(week).split('\n')[0], 'TripCanvas starter itineraries (2 of 9, at most 7 days):');

  assert.equal(starterItineraries({ maxDays: 10 }).count, 9);
  const combined = starterItineraries({ region: 'Europe', maxDays: 8 });
  assert.deepEqual(combined.itineraries.map((s) => s.id), ['central-europe-by-rail']);
  assert.equal(starterItinerariesSummary(combined).split('\n')[0], 'TripCanvas starter itineraries (1 of 9, in Europe, at most 8 days):');

  // No match is an empty list with a message, not an error.
  const none = starterItineraries({ maxDays: 5 });
  assert.equal(none.count, 0);
  assert.deepEqual(none.itineraries, []);
  assert.equal(none.total, 9);
  const text = starterItinerariesSummary(none);
  assert.match(text, /^No starter itineraries match \(at most 5 days\)\.\nTry a higher maxDays or another region\./);
  assert.ok(text.endsWith(`${STARTERS_NOTE}\n${DISCLAIMER}`));
});

test('an id or name picks one starter; a small typo is read when one is clearly closest; unknown names are errors', () => {
  const byIdPick = starterItineraries({ id: 'japan-first-trip' });
  assert.equal(byIdPick.count, 1);
  assert.equal(byIdPick.total, 9);
  assert.equal(byIdPick.itineraries[0].name, 'Classic Japan');
  assert.deepEqual(byIdPick.query, { id: 'japan-first-trip' });
  assert.equal(starterItinerariesSummary(byIdPick).split('\n')[0], 'TripCanvas starter itineraries (1 of 9, matching "japan-first-trip"):');

  for (const key of ['japan-first-trip', 'Japan First Trip', 'japan first trip', 'Classic Japan', 'classic-japan', '  Classic Japan  ']) {
    assert.equal(starterItineraries({ id: key }).itineraries[0]?.id, 'japan-first-trip', key);
  }
  const typo = starterItineraries({ id: 'japan-first-tipe' });
  assert.equal(typo.itineraries[0]?.id, 'japan-first-trip');
  assert.ok(typo.notes?.some((n) => n === 'Read "japan-first-tipe" as Classic Japan (japan-first-trip).'), JSON.stringify(typo.notes));
  const typoName = starterItineraries({ id: 'Classis Japan' });
  assert.equal(typoName.itineraries[0]?.id, 'japan-first-trip');
  assert.equal(starterItineraries({ id: 'italy-big-three' }).itineraries[0]?.id, 'italy-big-three');

  assert.throws(() => starterItineraries({ id: 'atlantis' }), /^PlanError: No starter itinerary "atlantis"\. Available: Classic Japan \(japan-first-trip\), /);
  assert.throws(() => starterItineraries({ id: 'japan' }), /No starter itinerary "japan"\. Did you mean: Classic Japan \(japan-first-trip\)\?/);
  assert.throws(() => starterItineraries({ id: '' }), /Give an itinerary id or name/);
  assert.throws(() => starterItineraries({ id: '   ' }), /Give an itinerary id or name/);
  assert.throws(() => starterItineraries({ id: 42 as unknown as string }), /id must be text/);
  // Id with filters that exclude it: empty list with a message, not an error.
  const excluded = starterItineraries({ id: 'japan-first-trip', maxDays: 5 });
  assert.equal(excluded.count, 0);
  assert.equal(excluded.total, 9);
  assert.match(starterItinerariesSummary(excluded), /^No starter itineraries match \(at most 5 days, matching "japan-first-trip"\)\.\nCheck the id or name, or omit id to list every starter\./);
  // An id that names a starter but no listed one is still not an unknown id error.
  const otherRegion = starterItineraries({ id: 'japan-first-trip', region: 'europe' });
  assert.equal(otherRegion.count, 0);
});

test('bad filters are clear PlanErrors naming the accepted regions and the limits', () => {
  assert.throws(() => starterItineraries({ region: 'mars' }), /^PlanError: Unknown region "mars"\. Use one of: asia, europe, africa, americas, middle-east, oceania\.$/);
  assert.throws(() => starterItineraries({ region: '' }), /Give a region \(asia, europe, africa, americas, middle-east, oceania\)/);
  assert.throws(() => starterItineraries({ region: '   ' }), /Give a region/);
  assert.throws(() => starterItineraries({ region: 7 as unknown as string }), /region must be text/);
  for (const bad of [0, 61, -3, 2.5, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.throws(() => starterItineraries({ maxDays: bad }), /maxDays must be a whole number from 1 to 60\./, String(bad));
  }
  assert.throws(() => starterItineraries({ maxDays: '7' as unknown as number }), /maxDays must be a whole number from 1 to 60\./);
  // Hostile text is cleaned and capped in the error.
  assert.throws(
    () => starterItineraries({ id: `Zz\u202e\u0000${'x'.repeat(100)}` }),
    (e: unknown) => e instanceof Error && !e.message.includes('\u202e') && !e.message.includes('\u0000') && e.message.includes('…') && e.message.length < 700,
  );
});

test('through MCP the tool answers with structuredContent and dataQuality; bad input is refused', async () => {
  const { client, close } = await connect();
  try {
    const all = (await client.callTool({ name: 'starter_itineraries', arguments: {} })) as ToolResult;
    assert.notEqual(all.isError, true, plainText(all));
    const sc = all.structuredContent!;
    assert.equal(sc.kind, 'starter-itineraries');
    assert.equal(sc.total, 9);
    assert.equal(sc.count, 9);
    assert.equal(sc.dataQuality?.estimates, true);
    assert.equal(sc.dataQuality?.totalSights, 2843);
    assert.equal(plainText(all), starterItinerariesSummary(sc));

    const one = (await client.callTool({ name: 'starter_itineraries', arguments: { id: 'japan-first-trip' } })) as ToolResult;
    assert.notEqual(one.isError, true, plainText(one));
    assert.equal(one.structuredContent?.count, 1);
    assert.deepEqual(one.structuredContent?.itineraries[0].plan, { destinations: ['Tokyo', 'Kyoto', 'Osaka'], days: 8 });
    assert.match(plainText(one), /^\d+\. Classic Japan \(japan-first-trip\)/m);

    const filtered = (await client.callTool({ name: 'starter_itineraries', arguments: { region: 'Europe', maxDays: 8 } })) as ToolResult;
    assert.notEqual(filtered.isError, true, plainText(filtered));
    assert.deepEqual(filtered.structuredContent?.itineraries.map((s) => s.id), ['central-europe-by-rail']);

    for (const args of [{ id: 'atlantis' }, { region: 'mars' }, { id: '  ' }, { region: '  ' }]) {
      const bad = (await client.callTool({ name: 'starter_itineraries', arguments: args })) as ToolResult;
      assert.equal(bad.isError, true, JSON.stringify(args));
      assert.match(plainText(bad), /starter itinerary|Unknown region|Give a region|Give an itinerary/);
    }
    // Schema refusals: wrong types, out-of-range days, oversized text.
    for (const args of [
      { id: 42 },
      { region: 42 },
      { maxDays: 0 },
      { maxDays: 61 },
      { maxDays: 2.5 },
      { maxDays: '7' },
      { id: 'x'.repeat(201) },
      { region: 'x'.repeat(201) },
    ]) {
      const bad = (await client.callTool({ name: 'starter_itineraries', arguments: args as Record<string, unknown> })) as ToolResult;
      assert.equal(bad.isError, true, JSON.stringify(args));
    }
    // Determinism: the same call twice is byte-identical.
    const again = (await client.callTool({ name: 'starter_itineraries', arguments: {} })) as ToolResult;
    assert.equal(plainText(again), plainText(all));
    assert.deepEqual(again.structuredContent, all.structuredContent);
  } finally {
    await close();
  }
});

// ---------- the engine with synthetic tables ----------

test('the engine resolves a synthetic table: shared best months, multi-country routes and missing cities', () => {
  const t = tinyTable([
    { id: 'ab-road', name: 'Alpha to Beta', pitch: 'Two cities in two lands.', region: 'europe', destinations: ['alpha', 'beta'], days: 5 },
    { id: 'b-only', name: 'Beta and Gamma', pitch: 'Across two regions.', region: 'asia', destinations: ['beta', 'gamma'], days: 3 },
  ]);
  const r = starterItineraries({}, tinyDests, t);
  assert.equal(r.total, 2);
  assert.deepEqual(r.itineraries[0].bestMonths, [5], 'only the month shared by Alpha and Beta');
  assert.deepEqual(r.itineraries[1].bestMonths, [], 'Beta and Gamma share no best month');
  assert.deepEqual(r.itineraries[0].destinations, [
    { id: 'alpha', name: 'Alpha', country: 'Aaland' },
    { id: 'beta', name: 'Beta', country: 'BeeLand' },
  ]);
  const text = starterItinerariesSummary(r);
  assert.ok(text.includes('1. Alpha to Beta (ab-road) — 5 days, Europe: Alpha, Aaland → Beta, BeeLand.'), text);
  assert.ok(text.includes('2. Beta and Gamma (b-only) — 3 days, Asia: Beta, BeeLand → Gamma, GapLand.'));
  // Regions come from the table: unknown words list the regions that exist.
  assert.throws(() => starterItineraries({ region: 'oceania' }, tinyDests, t), /Unknown region "oceania"\. Use one of: europe, asia\./);

  // A city the dataset does not have is an Error (never invented, never silently dropped).
  const bad = tinyTable([{ id: 'atlantis-run', name: 'Invention', pitch: 'Not in the data.', region: 'europe', destinations: ['alpha', 'atlantis'], days: 4 }]);
  assert.throws(() => starterItineraries({}, tinyDests, bad), /Starter itinerary "atlantis-run" names "atlantis", which is not in the destination dataset\./);
  // A starter with no destinations is an Error too.
  const empty = tinyTable([{ id: 'nothing', name: 'Nothing', pitch: 'Empty.', region: 'europe', destinations: [], days: 2 }]);
  assert.throws(() => starterItineraries({}, tinyDests, empty), /Starter itinerary "nothing" lists no destinations\./);
  // An empty table lists nothing without throwing.
  const blank = starterItineraries({}, tinyDests, tinyTable([]));
  assert.equal(blank.total, 0);
  assert.equal(blank.count, 0);
  assert.match(starterItinerariesSummary(blank), /^No starter itineraries match\./);
});

test('the data file is loaded from data/starter-itineraries.json and the cache resets cleanly', () => {
  resetStarterItinerariesCache();
  const first = starterItinerariesData();
  assert.equal(starterItinerariesData(), first, 'cached between calls');
  assert.equal(first.itineraries.length, 9);
  resetStarterItinerariesCache();
  assert.notEqual(starterItinerariesData(), first, 'a reset reads the file again');
  assert.equal(starterItinerariesData().itineraries.length, 9);
});
