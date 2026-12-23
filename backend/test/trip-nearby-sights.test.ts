// Sights near a city (round 35): `nearby_sights` lists the sights of other covered cities within a
// straight-line radius (haversine) of one city's centre, nearest first, with the distance from the
// centre and the train hours from that city when the rail graph links the two. The city's own
// sights are left out.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { allDestinations } from '../src/data.js';
import { haversineKm, round } from '../src/engine/geo.js';
import {
  NEARBY_DEFAULT_LIMIT,
  NEARBY_DEFAULT_RADIUS_KM,
  NEARBY_MAX_LIMIT,
  NEARBY_MAX_RADIUS_KM,
  NEARBY_MIN_RADIUS_KM,
  NEARBY_NOTE,
  nearbySights,
  nearbySightsSummary,
  type NearbySightsResult,
} from '../src/engine/nearby.js';
import { PlanError } from '../src/engine/planner.js';
import { DISCLAIMER } from '../src/engine/provenance.js';
import { railReach, railRoute } from '../src/engine/rail.js';
import { createServer } from '../src/server.js';
import type { Destination, Poi } from '../src/types.js';

const dests = allDestinations();
const byId = new Map(dests.map((d) => [d.id, d]));
const poiById = new Map(dests.flatMap((d) => d.pois.map((p) => [p.id, { poi: p, city: d }] as const)));

async function connect() {
  const server = createServer();
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'nearby-sights-test', version: '0' });
  await Promise.all([server.connect(a), client.connect(b)]);
  return { client, close: () => client.close() };
}

type ToolResult = {
  isError?: boolean;
  content: Array<{ type: string; text?: string }>;
  structuredContent?: NearbySightsResult & { dataQuality?: { estimates: boolean } };
};

test('nearby_sights lists the tool as read-only, closed-world and text only', async () => {
  const { client, close } = await connect();
  try {
    const tool = (await client.listTools()).tools.find((t) => t.name === 'nearby_sights');
    assert.ok(tool, 'nearby_sights is registered');
    assert.equal(tool.annotations?.readOnlyHint, true);
    assert.equal(tool.annotations?.openWorldHint, false);
    assert.equal(tool._meta?.ui, undefined, 'nearby_sights has no view');
    const props = tool.inputSchema.properties as Record<string, { type?: string; minimum?: number; maximum?: number; description?: string }>;
    assert.deepEqual(Object.keys(props).sort(), ['city', 'limit', 'radiusKm']);
    assert.deepEqual([...(tool.inputSchema.required ?? [])], ['city'], 'city is required');
    assert.equal(props.radiusKm.minimum, NEARBY_MIN_RADIUS_KM);
    assert.equal(props.radiusKm.maximum, NEARBY_MAX_RADIUS_KM);
    assert.match(props.radiusKm.description ?? '', /default 150/);
    assert.equal(props.limit.minimum, 1);
    assert.equal(props.limit.maximum, NEARBY_MAX_LIMIT);
    assert.match(props.limit.description ?? '', /default 15/);
    assert.match(tool.description ?? '', /straight-line|haversine/i);
    assert.match(tool.description ?? '', /rail/);
  } finally {
    await close();
  }
});

test('Kyoto: neighbouring city sights within the default 150 km, nearest first, with distance and train hours', async () => {
  const { client, close } = await connect();
  try {
    const res = (await client.callTool({ name: 'nearby_sights', arguments: { city: 'Kyoto' } })) as ToolResult;
    assert.ok(!res.isError, res.content[0].text);
    const sc = res.structuredContent!;
    assert.deepEqual(sc.city, { name: 'Kyoto', country: 'Japan' });
    assert.equal(sc.radiusKm, NEARBY_DEFAULT_RADIUS_KM);
    assert.equal(sc.radiusKm, 150);
    assert.equal(sc.dataQuality?.estimates, true);
    // structuredContent is exactly { city, radiusKm, sights } plus dataQuality: no total.
    assert.deepEqual(Object.keys(sc).sort(), ['city', 'dataQuality', 'radiusKm', 'sights']);
    assert.equal(sc.sights.length, NEARBY_DEFAULT_LIMIT);
    assert.equal(sc.sights.length, 15);

    // The 15 nearest sights of Osaka and Nara (28 in all within 150 km), nearest first.
    assert.deepEqual(sc.sights.map((s) => s.id), [
      'osaka-minoo-park',
      'nara-heijo-palace',
      'nara-todai-ji',
      'nara-mount-wakakusa',
      'nara-isui-en',
      'nara-kofuku-ji',
      'nara-national-museum',
      'nara-nara-park',
      'nara-toshodai-ji',
      'nara-kasuga-taisha',
      'nara-gango-ji',
      'nara-shin-yakushi-ji',
      'nara-yakushi-ji',
      'osaka-museum-of-housing-and-living',
      'osaka-castle',
    ]);
    assert.deepEqual(sc.sights[0], {
      id: 'osaka-minoo-park',
      name: 'Minoo Park and Waterfall',
      city: 'Osaka',
      country: 'Japan',
      distanceKm: 32.2,
      trainHours: 0.5,
    });
    assert.deepEqual(sc.sights[1], {
      id: 'nara-heijo-palace',
      name: 'Heijō Palace',
      city: 'Nara',
      country: 'Japan',
      distanceKm: 35.7,
      trainHours: 0.6,
    });

    const kyoto = byId.get('kyoto')!;
    const reach = new Map(railReach('kyoto').map((r) => [r.id, r.hours]));
    let prev = -Infinity;
    for (const s of sc.sights) {
      // Own city's sights are excluded.
      assert.notEqual(s.city, 'Kyoto', `${s.id} is in Kyoto itself`);
      assert.ok(!s.id.startsWith('kyoto-'), `${s.id} is a Kyoto sight`);
      // Every sight is a real dataset sight of the city named beside it.
      const real = poiById.get(s.id);
      assert.ok(real, `${s.id} is a dataset sight`);
      assert.equal(real.poi.name, s.name);
      assert.equal(real.city.name, s.city);
      assert.equal(real.city.country, s.country);
      // The distance is the straight line from Kyoto's centre to the sight, rounded to 0.1 km.
      const raw = haversineKm(kyoto, real.poi);
      assert.ok(raw <= sc.radiusKm, `${s.id} is outside the radius`);
      assert.equal(s.distanceKm, round(raw, 1), `${s.id} distance`);
      assert.ok(s.distanceKm >= prev, `${s.id} is out of order`);
      prev = s.distanceKm;
      // The train hours are the rail graph's own one-way time between the cities.
      const cityId = real.city.id;
      assert.equal(s.trainHours, reach.get(cityId), `${s.id} train hours`);
      assert.equal(s.trainHours, railRoute('kyoto', cityId)!.hours, `${s.id} railRoute hours`);
    }

    // Text: header with the count cut, a numbered line per sight, the distance note, the disclaimer.
    const text = res.content[0].text!;
    const lines = text.split('\n');
    assert.equal(lines[0], 'Sights near Kyoto within 150 km from other cities, nearest first (showing 15 of 28):');
    assert.equal(lines[1], '1. Minoo Park and Waterfall (osaka-minoo-park), Osaka, Japan. 32.2 km from Kyoto, 0.5 h by train.');
    assert.equal(lines[2], '2. Heijō Palace (nara-heijo-palace), Nara, Japan. 35.7 km from Kyoto, 0.6 h by train.');
    assert.equal(lines[3], '3. Tōdai-ji (nara-todai-ji), Nara, Japan. 36.4 km from Kyoto, 0.6 h by train.');
    assert.equal(lines.length, 1 + 15 + 2);
    assert.equal(lines[16], NEARBY_NOTE);
    assert.equal(lines[17], DISCLAIMER);
  } finally {
    await close();
  }
});

test('radiusKm filters by straight-line distance from the centre', async () => {
  const { client, close } = await connect();
  try {
    // 33 km keeps only the nearest Osaka sight (32.2 km); Nara's nearest is 35.7 km.
    const tight = (await client.callTool({ name: 'nearby_sights', arguments: { city: 'Kyoto', radiusKm: 33 } })) as ToolResult;
    assert.ok(!tight.isError, tight.content[0].text);
    assert.equal(tight.structuredContent!.radiusKm, 33);
    assert.deepEqual(tight.structuredContent!.sights.map((s) => s.id), ['osaka-minoo-park']);
    assert.match(tight.content[0].text!, /^Sights near Kyoto within 33 km from other cities, nearest first \(1\):\n1\. Minoo Park and Waterfall/);

    // 36 km brings in Nara's Heijō Palace (35.7 km) but not Tōdai-ji (36.4 km).
    const wider = nearbySights({ city: 'Kyoto', radiusKm: 36 });
    assert.deepEqual(wider.sights.map((s) => s.id), ['osaka-minoo-park', 'nara-heijo-palace']);
    assert.equal(wider.total, 2);
    assert.ok(wider.sights.every((s) => s.distanceKm <= 36));

    // A larger radius widens the set: Milan within 150 km has only Lugano and Zermatt.
    const milan = nearbySights({ city: 'Milan' });
    assert.deepEqual([...new Set(milan.sights.map((s) => s.city))], ['Lugano', 'Zermatt']);
    assert.equal(milan.sights[0].city, 'Lugano');
    assert.equal(milan.sights[0].trainHours, railRoute('milan', 'lugano')!.hours);
    assert.ok(milan.sights.some((s) => s.city === 'Zermatt' && s.trainHours === railRoute('milan', 'zermatt')!.hours));
  } finally {
    await close();
  }
});

test('limit caps the list, nearest first, and the text says how many matched', async () => {
  const { client, close } = await connect();
  try {
    const three = (await client.callTool({ name: 'nearby_sights', arguments: { city: 'Kyoto', limit: 3 } })) as ToolResult;
    assert.ok(!three.isError, three.content[0].text);
    assert.equal(three.structuredContent!.sights.length, 3);
    assert.deepEqual(three.structuredContent!.sights.map((s) => s.id), ['osaka-minoo-park', 'nara-heijo-palace', 'nara-todai-ji']);
    const lines = three.content[0].text!.split('\n');
    assert.equal(lines[0], 'Sights near Kyoto within 150 km from other cities, nearest first (showing 3 of 28):');
    assert.equal(lines.length, 1 + 3 + 2);

    // The largest limit lists every match within the radius (28 for Kyoto at 150 km).
    const all = nearbySights({ city: 'Kyoto', limit: NEARBY_MAX_LIMIT });
    assert.equal(all.total, 28);
    assert.equal(all.sights.length, 28);
    assert.equal(nearbySightsSummary(all).split('\n')[0], 'Sights near Kyoto within 150 km from other cities, nearest first (28):');
    // Without a limit the default 15 is used.
    assert.equal(nearbySights({ city: 'Kyoto' }).sights.length, NEARBY_DEFAULT_LIMIT);
  } finally {
    await close();
  }
});

test('trainHours is omitted when the rail graph has no link between the two cities', async () => {
  const { client, close } = await connect();
  try {
    // Vienna has rail links, but Bratislava is not on the rail graph; the sights still appear, without hours.
    const vienna = (await client.callTool({ name: 'nearby_sights', arguments: { city: 'Vienna', radiusKm: 60 } })) as ToolResult;
    assert.ok(!vienna.isError, vienna.content[0].text);
    const sc = vienna.structuredContent!;
    assert.ok(sc.sights.length > 0);
    assert.ok(sc.sights.every((s) => s.city === 'Bratislava'));
    assert.equal(sc.sights[0].id, 'bratislava-devin-castle');
    assert.equal(sc.sights[0].distanceKm, 45);
    for (const s of sc.sights) assert.ok(!('trainHours' in s), `${s.id} should have no trainHours`);
    assert.ok(!railReach('vienna').some((r) => r.id === 'bratislava'));
    assert.equal(vienna.content[0].text!.split('\n')[1], '1. Devín Castle (bratislava-devin-castle), Bratislava, Slovakia. 45 km from Vienna.');
    assert.ok(!vienna.content[0].text!.includes('by train'), 'no train wording when there is no rail link');

    // Florence itself is on the rail graph; San Marino is not, so its 15 sights carry no hours either.
    const florence = nearbySights({ city: 'Florence' });
    assert.equal(florence.total, 15);
    assert.equal(florence.sights.length, 15);
    assert.ok(florence.sights.every((s) => s.city === 'San Marino' && !('trainHours' in s)));
    assert.equal(nearbySightsSummary(florence).split('\n')[0], 'Sights near Florence within 150 km from other cities, nearest first (15):');
    assert.equal(nearbySightsSummary(florence).split('\n')[1], '1. Porta della Rupe (san-marino-porta-della-rupe), San Marino, San Marino. 97.2 km from Florence.');
  } finally {
    await close();
  }
});

test('no results: an empty list and a message, not an error', async () => {
  const { client, close } = await connect();
  try {
    const res = (await client.callTool({ name: 'nearby_sights', arguments: { city: 'Kyoto', radiusKm: 1 } })) as ToolResult;
    assert.ok(!res.isError, 'no nearby sights is not an error');
    assert.deepEqual(res.structuredContent!.sights, []);
    assert.deepEqual(res.structuredContent!.city, { name: 'Kyoto', country: 'Japan' });
    assert.equal(res.structuredContent!.radiusKm, 1);
    assert.equal(
      res.content[0].text,
      `No sights from other cities are within 1 km of Kyoto. Try a larger radius (up to ${NEARBY_MAX_RADIUS_KM} km).\n${DISCLAIMER}`,
    );
    // Paris has no other city's sight within 150 km either.
    const paris = nearbySights({ city: 'Paris' });
    assert.deepEqual(paris.sights, []);
    assert.equal(paris.total, 0);
    assert.match(nearbySightsSummary(paris), /^No sights from other cities are within 150 km of Paris\./);
  } finally {
    await close();
  }
});

test('unknown city is a clear error with close matches; blank city is refused', async () => {
  const { client, close } = await connect();
  try {
    const res = (await client.callTool({ name: 'nearby_sights', arguments: { city: 'Atlantis' } })) as ToolResult;
    assert.equal(res.isError, true);
    assert.equal(res.content[0].text, 'Not in the TripCanvas dataset yet: Atlantis. Did you mean: Athens, Lucerne, Tunis?');
    assert.throws(() => nearbySights({ city: 'Atlantis' }), (e: unknown) => e instanceof PlanError && /Did you mean: Athens/.test(e.message));
    assert.throws(() => nearbySights({ city: '' }), (e: unknown) => e instanceof PlanError && /Give a city/.test(e.message));
    assert.throws(() => nearbySights({ city: '   ' }), (e: unknown) => e instanceof PlanError && /Give a city/.test(e.message));
  } finally {
    await close();
  }
});

test('city resolves like destinations: names, ids, aliases and small typos', async () => {
  const byName = nearbySights({ city: 'Kyoto' });
  const byId = nearbySights({ city: 'kyoto' });
  const byAlias = nearbySights({ city: 'Kioto' });
  const byTypo = nearbySights({ city: 'Kyotoo' });
  assert.deepEqual(byId, byName);
  assert.deepEqual(byAlias, byName);
  assert.deepEqual(byTypo, byName);
  // An accented alias ("Wien" for Vienna) resolves to the same city.
  assert.equal(nearbySights({ city: 'Wien' }).city.name, 'Vienna');
  // A country name resolves to its best-covered city, as in plan_trip (not a separate error).
  assert.equal(nearbySights({ city: 'Italy' }).city.name, 'Rome');
});

test('own city sights are excluded, even when they are the closest points; ties break by city, name, id', () => {
  const base = dests.find((d) => d.id === 'rome')!;
  const poi = (id: string, name: string, lat: number, lon: number): Poi => ({ ...base.pois[0], id, name, lat, lon });
  const city = (id: string, name: string, lat: number, lon: number, pois: Poi[]): Destination => ({
    ...base,
    id,
    name,
    country: 'Testland',
    countryCode: 'TL',
    lat,
    lon,
    pois,
  });
  const origin = city('origin', 'Origin', 0, 0, [poi('origin-sight', 'Own Sight', 0, 0.001)]);
  const alpha = city('alpha', 'Alpha', 0.5, 0, [poi('alpha-sight', 'Alpha Sight', 0.5, 0)]);
  const beta = city('beta', 'Beta', 0.5, 0, [
    poi('beta-sight-b', 'Beta Sight B', 0.5, 0),
    poi('beta-sight-a', 'Beta Sight A', 0.5, 0),
  ]);
  const gamma = city('gamma', 'Gamma', 1.0, 0, [poi('gamma-sight', 'Gamma Sight', 1.0, 0)]);
  const synth = [origin, beta, gamma, alpha];

  // Within 60 km: Alpha and Beta (same distance) but not Gamma; the origin's own sight never appears.
  const near = nearbySights({ city: 'Origin', radiusKm: 60 }, synth);
  assert.deepEqual(near.sights.map((s) => s.id), ['alpha-sight', 'beta-sight-a', 'beta-sight-b']);
  assert.ok(near.sights.every((s) => s.id !== 'origin-sight'));
  assert.deepEqual(near.city, { name: 'Origin', country: 'Testland' });
  assert.ok(near.sights.every((s) => !('trainHours' in s)), 'synthetic cities are not on the rail graph');

  // The radius is inclusive: a sight exactly at the distance is in; one hair closer is out.
  const exact = haversineKm(origin, alpha.pois[0]);
  assert.deepEqual(nearbySights({ city: 'Origin', radiusKm: exact }, synth).sights.map((s) => s.id), ['alpha-sight', 'beta-sight-a', 'beta-sight-b']);
  assert.deepEqual(nearbySights({ city: 'Origin', radiusKm: exact - 0.001 }, synth).sights, []);

  // Limit applies after the sort.
  assert.deepEqual(nearbySights({ city: 'Origin', radiusKm: 60, limit: 2 }, synth).sights.map((s) => s.id), ['alpha-sight', 'beta-sight-a']);
  // A wider radius reaches Gamma, still nearest first.
  const wide = nearbySights({ city: 'Origin', radiusKm: 120 }, synth);
  assert.deepEqual(wide.sights.map((s) => s.id), ['alpha-sight', 'beta-sight-a', 'beta-sight-b', 'gamma-sight']);
  assert.ok(wide.sights[0].distanceKm < wide.sights[3].distanceKm);
});

test('engine and schema validation: radiusKm 1-1000, limit 1-50 whole numbers', async () => {
  const { client, close } = await connect();
  try {
    for (const radiusKm of [0, -5, 1001, Infinity, NaN]) {
      assert.throws(
        () => nearbySights({ city: 'Kyoto', radiusKm }),
        (e: unknown) => e instanceof PlanError && /radiusKm must be a number from 1 to 1000 km/.test(e.message),
        `radiusKm ${radiusKm} should be refused`,
      );
    }
    for (const limit of [0, -1, 51, 1.5, NaN]) {
      assert.throws(
        () => nearbySights({ city: 'Kyoto', limit }),
        (e: unknown) => e instanceof PlanError && /limit must be a whole number from 1 to 50/.test(e.message),
        `limit ${limit} should be refused`,
      );
    }
    // Boundaries the engine accepts.
    assert.equal(nearbySights({ city: 'Kyoto', radiusKm: 1 }).sights.length, 0);
    assert.equal(nearbySights({ city: 'Kyoto', radiusKm: 1000 }).sights.length, NEARBY_DEFAULT_LIMIT);
    assert.equal(nearbySights({ city: 'Kyoto', limit: 1 }).sights.length, 1);
    assert.equal(nearbySights({ city: 'Kyoto', limit: 50 }).sights.length, 28);

    // The schema refuses out-of-range and non-integer inputs before the engine runs.
    for (const args of [
      { city: 'Kyoto', radiusKm: 0 },
      { city: 'Kyoto', radiusKm: 1001 },
      { city: 'Kyoto', limit: 0 },
      { city: 'Kyoto', limit: 51 },
      { city: 'Kyoto', limit: 2.5 },
    ]) {
      const res = (await client.callTool({ name: 'nearby_sights', arguments: args })) as ToolResult;
      assert.equal(res.isError, true, `${JSON.stringify(args)} should be refused by the schema`);
      assert.match(res.content[0].text!, /Input validation error/);
    }
  } finally {
    await close();
  }
});
