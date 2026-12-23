// Packing list from the trip's climate (round 33): `packing_list` plans a `plan_trip` request and
// turns the monthly average highs and rainy-day counts of the months each city's days fall in into
// a packing list: clothing layers by temperature band, rain gear, sun protection and trip basics,
// each item with the figures it comes from.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { allDestinations } from '../src/data.js';
import {
  HEAVY_RAIN_DAYS,
  RAIN_DAYS,
  SUN_HOT_C,
  SUNNY_MAX_RAIN_DAYS,
  packingList,
  packingSummary,
  tempBand,
  type PackingResult,
} from '../src/engine/packing.js';
import { PlanError, planTrip, type PlanInput } from '../src/engine/planner.js';
import { DISCLAIMER } from '../src/engine/provenance.js';
import { createServer } from '../src/server.js';

const dests = allDestinations();
const byName = new Map(dests.map((d) => [d.name, d]));

async function connect() {
  const server = createServer();
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'packing-test', version: '0' });
  await Promise.all([server.connect(a), client.connect(b)]);
  return { client, close: () => client.close() };
}

type ToolResult = {
  isError?: boolean;
  content: Array<{ type: string; text?: string }>;
  structuredContent?: PackingResult & { dataQuality?: { estimates: boolean; verifiedSights: number; totalSights: number } };
};

const category = (r: PackingResult, name: string) => r.categories.find((c) => c.name === name);
const items = (r: PackingResult, name: string) => category(r, name)?.items.map((i) => i.item) ?? [];
const allItems = (r: PackingResult) => r.categories.flatMap((c) => c.items);

test('temperature bands: warm above 24°C, mild 14 to 24°C, cool 5 to 14°C, cold below 5°C', () => {
  assert.equal(tempBand(24.1), 'warm');
  assert.equal(tempBand(25), 'warm');
  assert.equal(tempBand(33), 'warm');
  assert.equal(tempBand(24), 'mild');
  assert.equal(tempBand(19), 'mild');
  assert.equal(tempBand(14), 'mild');
  assert.equal(tempBand(13.9), 'cool');
  assert.equal(tempBand(10), 'cool');
  assert.equal(tempBand(5), 'cool');
  assert.equal(tempBand(4.9), 'cold');
  assert.equal(tempBand(0), 'cold');
  assert.equal(tempBand(-12), 'cold');
});

test('packing_list lists the tool as read-only, closed-world, text only and with the plan_trip arguments', async () => {
  const { client, close } = await connect();
  try {
    const tools = (await client.listTools()).tools;
    const tool = tools.find((t) => t.name === 'packing_list');
    assert.ok(tool, 'packing_list is registered');
    assert.equal(tool.annotations?.readOnlyHint, true);
    assert.equal(tool.annotations?.openWorldHint, false);
    assert.equal(tool._meta?.ui, undefined, 'packing_list has no view');
    // Same request shape as plan_trip: the schema is reused, not copied.
    const plan = tools.find((t) => t.name === 'plan_trip')!;
    assert.deepEqual(Object.keys(tool.inputSchema.properties as object).sort(), Object.keys(plan.inputSchema.properties as object).sort());
    assert.deepEqual(tool.inputSchema.required, plan.inputSchema.required);
    assert.match(tool.description ?? '', /startDate or month/);
    assert.match(tool.description ?? '', /rain gear/);
  } finally {
    await close();
  }
});

test('a hot, rainy month gives rain gear and light clothes, each with the figures behind it', async () => {
  const { client, close } = await connect();
  try {
    const res = (await client.callTool({ name: 'packing_list', arguments: { destinations: ['Bangkok'], days: 4, month: 7 } })) as ToolResult;
    assert.ok(!res.isError, res.content[0].text);
    const sc = res.structuredContent!;
    assert.equal(sc.days, 4);
    // Bangkok in July: 33°C average high, 18 rainy days.
    assert.deepEqual(sc.cities, [{ city: 'Bangkok', month: 7, avgHighC: 33, rainyDays: 18 }]);

    // Warm band (> 24°C): light clothes.
    const layers = category(sc, 'Clothing layers')!;
    assert.ok(layers.items.some((i) => /Light, breathable clothes/.test(i.item)));
    assert.ok(!layers.items.some((i) => /Thermal|Insulated/.test(i.item)));
    assert.match(layers.items[0].why, /Bangkok in July has an average high of 33°C/);

    // 18 rainy days >= 10 and >= 15: umbrella / rain jacket and waterproof shoes.
    assert.equal(RAIN_DAYS, 10);
    assert.equal(HEAVY_RAIN_DAYS, 15);
    assert.deepEqual(items(sc, 'Rain gear'), ['Umbrella or packable rain jacket', 'Waterproof shoes or quick-dry sandals']);
    assert.equal(category(sc, 'Rain gear')!.items[0].why, 'Bangkok in July has 18 rainy days.');
    assert.equal(category(sc, 'Rain gear')!.items[1].why, 'Bangkok in July has 18 rainy days.');

    // 33°C >= 28°C: sun protection, with a bottle for the heat.
    assert.deepEqual(items(sc, 'Sun protection'), ['Sunscreen (SPF 30 or higher)', 'Sunglasses and a sun hat', 'Reusable water bottle']);
    assert.match(category(sc, 'Sun protection')!.items[0].why, /33°C with 18 rainy days/);

    // Trip basics: days, cities, pace and party.
    assert.deepEqual(items(sc, 'Trip basics'), ['Passport, ID and booking confirmations', 'Day bag and comfortable walking shoes', 'Sleepwear and toiletries']);
    assert.equal(category(sc, 'Trip basics')!.items[0].why, 'Trip of 4 days in Bangkok for 2 travellers.');
    assert.match(category(sc, 'Trip basics')!.items[1].why, /^Balanced pace, about \d+(\.\d+)? km of walking a day\.$/);
    assert.equal(category(sc, 'Trip basics')!.items[2].why, '3 nights away over 4 days.');

    // One bullet per item with its "why", then the climate note and the usual disclaimer.
    const text = res.content[0].text!;
    assert.match(text, /^Packing list for 4 days in Bangkok, July\.\nClimate used: Bangkok in July: average high 33°C, 18 rainy days\.\n\n/);
    const bullets = text.split('\n').filter((l) => l.startsWith('- '));
    assert.equal(bullets.length, allItems(sc).length);
    for (const line of bullets) assert.match(line, /^- [A-Z][^:]+: .+ — .+\.$/);
    assert.ok(text.includes('- Rain gear: Umbrella or packable rain jacket — Bangkok in July has 18 rainy days.'));
    assert.ok(text.includes('Climate figures are monthly averages from the offline dataset, not a forecast.'));
    assert.ok(text.endsWith(DISCLAIMER));
    // No medical claims anywhere in the list.
    assert.ok(!/medical|medicine|prevent|protect against|health|doctor|vaccin/i.test(text), text);
  } finally {
    await close();
  }
});

test('a cold month gives warm layers and no sun protection', async () => {
  const { client, close } = await connect();
  try {
    const res = (await client.callTool({ name: 'packing_list', arguments: { destinations: ['Oslo'], days: 3, month: 1 } })) as ToolResult;
    assert.ok(!res.isError, res.content[0].text);
    const sc = res.structuredContent!;
    // Oslo in January: 0°C average high, 12 rainy days.
    assert.deepEqual(sc.cities, [{ city: 'Oslo', month: 1, avgHighC: 0, rainyDays: 12 }]);
    assert.deepEqual(items(sc, 'Clothing layers'), ['Thermal base layers', 'Insulated coat', 'Hat, gloves and warm socks']);
    for (const i of category(sc, 'Clothing layers')!.items) assert.equal(i.why, 'Oslo in January has an average high of 0°C.');
    assert.ok(!allItems(sc).some((i) => /Light, breathable|Light layers/.test(i.item)), 'no warm-weather clothes');
    assert.equal(category(sc, 'Sun protection'), undefined, '0°C is not hot or sunny');
    // 12 rainy days still calls for the umbrella, but not for waterproof shoes (under 15).
    assert.deepEqual(items(sc, 'Rain gear'), ['Umbrella or packable rain jacket']);
    assert.match(res.content[0].text!, /^Packing list for 3 days in Oslo, January\./);
  } finally {
    await close();
  }
});

test('a single-day trip: one day, no overnight item, basics still name the day', async () => {
  const { client, close } = await connect();
  try {
    const res = (await client.callTool({ name: 'packing_list', arguments: { destinations: ['Tokyo'], days: 1, startDate: '2027-07-15' } })) as ToolResult;
    assert.ok(!res.isError, res.content[0].text);
    const sc = res.structuredContent!;
    assert.equal(sc.days, 1);
    assert.deepEqual(sc.cities, [{ city: 'Tokyo', month: 7, avgHighC: 30, rainyDays: 12 }]);
    assert.deepEqual(items(sc, 'Trip basics'), ['Passport, ID and booking confirmations', 'Day bag and comfortable walking shoes']);
    assert.equal(category(sc, 'Trip basics')!.items[0].why, 'Trip of 1 day in Tokyo for 2 travellers.');
    assert.ok(!allItems(sc).some((i) => /Sleepwear/.test(i.item)), 'no overnight on a day trip');
    assert.match(res.content[0].text!, /^Packing list for 1 day in Tokyo, July\./);
    assert.ok(!/nights? away/.test(res.content[0].text!));
  } finally {
    await close();
  }
});

test('two cities in one month: each city is read for the months its days fall in, in trip order', async () => {
  const { client, close } = await connect();
  try {
    const res = (await client.callTool({ name: 'packing_list', arguments: { destinations: ['Tokyo', 'Kyoto'], days: 6, startDate: '2027-04-12' } })) as ToolResult;
    assert.ok(!res.isError, res.content[0].text);
    const sc = res.structuredContent!;
    assert.equal(sc.days, 6);
    assert.deepEqual(sc.cities, [
      { city: 'Tokyo', month: 4, avgHighC: 19, rainyDays: 10 },
      { city: 'Kyoto', month: 4, avgHighC: 20, rainyDays: 10 },
    ]);
    // Both are mild (14-24°C) and both have 10 rainy days: one mild item, one rain item, both citing both cities.
    assert.deepEqual(items(sc, 'Clothing layers'), ['Light layers (t-shirt, long-sleeve top and a light jacket)']);
    assert.equal(
      category(sc, 'Clothing layers')!.items[0].why,
      'Tokyo in April has an average high of 19°C; Kyoto in April has an average high of 20°C.',
    );
    assert.deepEqual(items(sc, 'Rain gear'), ['Umbrella or packable rain jacket']);
    assert.equal(category(sc, 'Rain gear')!.items[0].why, 'Tokyo in April has 10 rainy days; Kyoto in April has 10 rainy days.');
    assert.equal(category(sc, 'Sun protection'), undefined, '19-20°C is not hot or sunny');
    const text = res.content[0].text!;
    assert.match(text, /^Packing list for 6 days in Tokyo and Kyoto, April\./);
    assert.match(text, /Climate used: Tokyo in April: average high 19°C, 10 rainy days; Kyoto in April: average high 20°C, 10 rainy days\./);
  } finally {
    await close();
  }
});

test('a stay that crosses into a new month lists the city again for the new month', async () => {
  // Tokyo, 29 April to 3 May: two days in April (19°C, 10 rainy days) and three in May (23°C, 11 rainy days).
  const r = packingList({ destinations: ['Tokyo'], days: 5, startDate: '2027-04-29' });
  assert.equal(r.days, 5);
  assert.deepEqual(r.cities, [
    { city: 'Tokyo', month: 4, avgHighC: 19, rainyDays: 10 },
    { city: 'Tokyo', month: 5, avgHighC: 23, rainyDays: 11 },
  ]);
  assert.equal(
    category(r, 'Clothing layers')!.items[0].why,
    'Tokyo in April has an average high of 19°C; Tokyo in May has an average high of 23°C.',
  );
  assert.match(packingSummary(r), /^Packing list for 5 days in Tokyo, April and May\./);

  // Month only (no start date): the trip starts on day 1 of that month and rolls over the same way.
  // Bangkok, December (31°C, 1 rainy day) for 40 days: 31 days in December, 9 in January (32°C, 1 rainy day).
  const rolled = packingList({ destinations: ['Bangkok'], days: 40, month: 12 });
  assert.deepEqual(rolled.cities, [
    { city: 'Bangkok', month: 12, avgHighC: 31, rainyDays: 1 },
    { city: 'Bangkok', month: 1, avgHighC: 32, rainyDays: 1 },
  ]);
  assert.equal(category(rolled, 'Rain gear'), undefined, 'one rainy day is not rainy');
  assert.deepEqual(items(rolled, 'Sun protection'), ['Sunscreen (SPF 30 or higher)', 'Sunglasses and a sun hat', 'Reusable water bottle']);
  assert.match(packingSummary(rolled), /^Packing list for 40 days in Bangkok, December and January\./);
});

test('dry, mild month: layers only, no rain gear and no sun protection; a mixed trip gets every band', () => {
  // Florence in May: 24°C is mild (the top of the band), 8 rainy days is under 10.
  const mild = packingList({ destinations: ['Florence'], days: 3, month: 5 });
  assert.deepEqual(mild.cities, [{ city: 'Florence', month: 5, avgHighC: 24, rainyDays: 8 }]);
  assert.deepEqual(mild.categories.map((c) => c.name), ['Clothing layers', 'Trip basics']);
  assert.equal(mild.categories[0].items[0].why, 'Florence in May has an average high of 24°C.');

  // One trip, two climates in the same month: Oslo (0°C, 12 rainy days) and Bangkok (32°C, 1 rainy day) in January.
  const mixed = packingList({ destinations: ['Oslo', 'Bangkok'], days: 10, month: 1 });
  assert.deepEqual(mixed.cities, [
    { city: 'Oslo', month: 1, avgHighC: 0, rainyDays: 12 },
    { city: 'Bangkok', month: 1, avgHighC: 32, rainyDays: 1 },
  ]);
  const layerItems = items(mixed, 'Clothing layers');
  assert.ok(layerItems.includes('Thermal base layers'), 'cold band');
  assert.ok(layerItems.includes('Light, breathable clothes (t-shirts, shorts or light trousers)'), 'warm band');
  assert.ok(!layerItems.includes('Light layers (t-shirt, long-sleeve top and a light jacket)'), 'no mild band');
  assert.equal(category(mixed, 'Clothing layers')!.items[0].why, 'Oslo in January has an average high of 0°C.');
  assert.ok(layerItems.includes('Light, breathable clothes (t-shirts, shorts or light trousers)'));
  assert.equal(
    category(mixed, 'Clothing layers')!.items.find((i) => i.item.startsWith('Light, breathable'))!.why,
    'Bangkok in January has an average high of 32°C.',
  );
  assert.equal(category(mixed, 'Sun protection')!.items[0].why, 'Bangkok in January averages 32°C with 1 rainy day.');
  assert.equal(category(mixed, 'Rain gear')!.items[0].why, 'Oslo in January has 12 rainy days.');
});

test('sun protection for a sunny warm month just above 24°C, and not for a wet one', () => {
  assert.equal(SUN_HOT_C, 28);
  assert.equal(SUNNY_MAX_RAIN_DAYS, 6);
  // Porto in July: 25°C, 2 rainy days: warm and sunny -> sun protection (25 < 28, so the sunny rule fires).
  const porto = packingList({ destinations: ['Porto'], days: 3, month: 7 });
  assert.deepEqual(porto.cities, [{ city: 'Porto', month: 7, avgHighC: 25, rainyDays: 2 }]);
  assert.ok(category(porto, 'Sun protection'), '25°C with 2 rainy days is sunny');
  assert.equal(category(porto, 'Sun protection')!.items[0].why, 'Porto in July averages 25°C with 2 rainy days.');
  assert.equal(category(porto, 'Sun protection')!.items.length, 2, '25°C is not 28°C: no bottle from the hot rule');
  assert.ok(!items(porto, 'Sun protection').includes('Reusable water bottle'));
  assert.equal(category(porto, 'Rain gear'), undefined, '2 rainy days is not rainy');
  // A warm, wet month (above 24°C but 7+ rainy days and under 28°C) gets no sun protection.
  const fake = allDestinations().map((d) =>
    d.name === 'Porto' ? { ...d, climate: { avgHighC: d.climate.avgHighC.map((v, i) => (i === 6 ? 26 : v)), rainyDays: d.climate.rainyDays.map((v, i) => (i === 6 ? 9 : v)) } } : d,
  );
  const warmWet = packingList({ destinations: ['Porto'], days: 3, month: 7 }, fake);
  assert.equal(warmWet.cities[0].avgHighC, 26);
  assert.equal(warmWet.cities[0].rainyDays, 9);
  assert.equal(category(warmWet, 'Sun protection'), undefined, '26°C with 9 rainy days is neither hot nor sunny');
  assert.equal(category(warmWet, 'Rain gear'), undefined, '9 rainy days is under the rain threshold');
});

test('missing month: a request with neither startDate nor month is a clear error', async () => {
  for (const input of [
    { destinations: ['Tokyo'], days: 3 },
    { destinations: ['Tokyo'], days: 3, startDate: 'not-a-date' },
  ] as PlanInput[]) {
    assert.throws(() => packingList(input), (e: unknown) => {
      assert.ok(e instanceof PlanError);
      assert.match(e.message, /^Packing list needs the travel month: give startDate \(YYYY-MM-DD\) or month \(1-12\)/);
      return true;
    });
  }
  const { client, close } = await connect();
  try {
    const res = (await client.callTool({ name: 'packing_list', arguments: { destinations: ['Tokyo'], days: 3 } })) as ToolResult;
    assert.equal(res.isError, true);
    assert.match(res.content[0].text!, /^Packing list needs the travel month: give startDate \(YYYY-MM-DD\) or month \(1-12\)/);
    assert.equal(res.structuredContent, undefined);
  } finally {
    await close();
  }
});

test('a month with no climate data is a clear error naming the city and the month', () => {
  const shortAvg = allDestinations().map((d) =>
    d.name === 'Tokyo' ? { ...d, climate: { avgHighC: d.climate.avgHighC.slice(0, 6), rainyDays: [...d.climate.rainyDays] } } : d,
  );
  assert.throws(
    () => packingList({ destinations: ['Tokyo'], days: 2, month: 7 }, shortAvg),
    (e: unknown) => e instanceof PlanError && e.message === 'No climate data for Tokyo in July; the packing list cannot be built for that month.',
  );
  const nanRain = allDestinations().map((d) =>
    d.name === 'Tokyo' ? { ...d, climate: { avgHighC: [...d.climate.avgHighC], rainyDays: d.climate.rainyDays.map((v, i) => (i === 3 ? NaN : v)) } } : d,
  );
  assert.throws(
    () => packingList({ destinations: ['Tokyo'], days: 2, startDate: '2027-04-12' }, nanRain),
    (e: unknown) => e instanceof PlanError && e.message === 'No climate data for Tokyo in April; the packing list cannot be built for that month.',
  );
  // A city whose climate record is missing altogether (a synthetic destination) is the same error.
  const noClimate = allDestinations().map((d) => (d.name === 'Tokyo' ? { ...d, climate: { avgHighC: [], rainyDays: [] } } : d));
  assert.throws(
    () => packingList({ destinations: ['Tokyo'], days: 2, month: 1 }, noClimate),
    (e: unknown) => e instanceof PlanError && /^No climate data for Tokyo in January/.test(e.message),
  );
});

test('same request rules as plan_trip: schema limits, unknown city, avoid and mustSee, travellers and pace', async () => {
  const { client, close } = await connect();
  try {
    const call = async (args: Record<string, unknown>) => {
      const r = (await client.callTool({ name: 'packing_list', arguments: args })) as ToolResult;
      return { isError: r.isError, text: r.content[0].text ?? '', sc: r.structuredContent };
    };
    const cases: [Record<string, unknown>, RegExp][] = [
      [{ month: 5 }, /destinations/],
      [{ destinations: ['Rome'], month: 13 }, /month/],
      [{ destinations: ['Rome'], month: 0 }, /month/],
      [{ destinations: ['Rome'], month: 5, days: 0 }, /days/],
      [{ destinations: ['Rome'], month: 5, travellers: 7 }, /travellers/],
      [{ destinations: ['Rome'], month: 5, pace: 'fast' }, /pace/],
    ];
    for (const [args, want] of cases) {
      const r = await call(args);
      assert.equal(r.isError, true, JSON.stringify(args));
      assert.match(r.text, /^Input validation error: Invalid arguments for tool packing_list/, r.text);
      assert.match(r.text, want, r.text);
    }
    // Plan errors come through unchanged.
    const bad = await call({ destinations: ['Atlantis'], month: 5 });
    assert.equal(bad.isError, true);
    assert.match(bad.text, /^Not in the TripCanvas dataset yet: Atlantis/);

    // avoid drops a city, as in plan_trip.
    const avoided = await call({ destinations: ['Tokyo', 'Kyoto'], days: 6, month: 4, avoid: ['Kyoto'] });
    assert.ok(!avoided.isError, avoided.text);
    assert.deepEqual(avoided.sc!.cities.map((c) => c.city), ['Tokyo']);

    // mustSee in another city adds that city, as in plan_trip.
    const must = await call({ destinations: ['Tokyo'], days: 3, month: 4, mustSee: ['Colosseum'] });
    assert.ok(!must.isError, must.text);
    assert.deepEqual(must.sc!.cities.map((c) => c.city), ['Tokyo', 'Rome']);
    assert.deepEqual(must.sc!.cities.map((c) => c.month), [4, 4]);

    // travellers and pace show up in the trip basics; days follow the planned trip.
    const party = await call({ destinations: ['Lisbon'], days: 4, month: 5, travellers: 3, pace: 'relaxed' });
    assert.ok(!party.isError, party.text);
    const trip = planTrip({ destinations: ['Lisbon'], days: 4, month: 5, travellers: 3, pace: 'relaxed' });
    assert.equal(party.sc!.days, trip.totalDays);
    assert.equal(category(party.sc!, 'Trip basics')!.items[0].why, `Trip of ${trip.totalDays} days in Lisbon for 3 travellers.`);
    assert.match(category(party.sc!, 'Trip basics')!.items[1].why, /^Relaxed pace, about /);
  } finally {
    await close();
  }
});

test('structuredContent shape: days, cities, categories and dataQuality', async () => {
  const { client, close } = await connect();
  try {
    const res = (await client.callTool({ name: 'packing_list', arguments: { destinations: ['Tokyo', 'Kyoto'], days: 6, month: 4, travellers: 2 } })) as ToolResult;
    assert.ok(!res.isError, res.content[0].text);
    const sc = res.structuredContent!;
    assert.deepEqual(Object.keys(sc).sort(), ['categories', 'cities', 'dataQuality', 'days']);
    assert.equal(typeof sc.days, 'number');
    assert.ok(Array.isArray(sc.cities) && sc.cities.length > 0);
    for (const c of sc.cities) {
      assert.deepEqual(Object.keys(c).sort(), ['avgHighC', 'city', 'month', 'rainyDays']);
      assert.equal(typeof c.city, 'string');
      assert.ok(Number.isInteger(c.month) && c.month >= 1 && c.month <= 12);
      assert.equal(typeof c.avgHighC, 'number');
      assert.equal(typeof c.rainyDays, 'number');
      // The figures are the dataset's own for that city and month.
      const d = byName.get(c.city)!;
      assert.equal(c.avgHighC, d.climate.avgHighC[c.month - 1]);
      assert.equal(c.rainyDays, d.climate.rainyDays[c.month - 1]);
    }
    assert.ok(Array.isArray(sc.categories) && sc.categories.length > 0);
    for (const cat of sc.categories) {
      assert.deepEqual(Object.keys(cat).sort(), ['items', 'name']);
      assert.equal(typeof cat.name, 'string');
      assert.ok(cat.items.length > 0, `${cat.name} has items`);
      for (const i of cat.items) {
        assert.deepEqual(Object.keys(i).sort(), ['item', 'why']);
        assert.ok(i.item.length > 0 && i.why.length > 0);
        assert.ok(!/\n/.test(i.item + i.why));
      }
    }
    // The same shape is what the engine returns directly.
    const direct = packingList({ destinations: ['Tokyo', 'Kyoto'], days: 6, month: 4, travellers: 2 });
    assert.deepEqual(sc.categories, direct.categories);
    assert.deepEqual(sc.cities, direct.cities);
    assert.equal(sc.days, direct.days);
    assert.equal(sc.dataQuality?.estimates, true, 'dataQuality travels on the result');
    assert.equal(typeof sc.dataQuality?.verifiedSights, 'number');
  } finally {
    await close();
  }
});
