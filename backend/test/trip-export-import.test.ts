// Export / import round-trips (round 48): `export_trip` gains a versioned, portable JSON trip file
// (format "tripcanvas-trip", version 1): the plan_trip arguments that produced the trip, the
// resolved plan summary (days, cities, dates) and a deterministic sha256 checksum over the
// normalized payload. The new read-only, closed-world tool `import_trip` takes that file, checks it
// strictly (size, known fields only, every value in range, checksum) and plans it again through the
// same engine as plan_trip, so a saved trip reopens exactly: the same structured trip plus what was
// read from the file. Malformed files are refused with an error result, never an exception.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { allDestinations } from '../src/data.js';
import {
  EXPORT_FORMATS,
  exportTrip,
  tripToCsv,
  tripToGeoJson,
  tripToGpx,
  tripToHtml,
  tripToIcs,
  tripToKml,
  tripToMarkdown,
} from '../src/engine/export.js';
import { PlanError, planTrip, type PlanInput } from '../src/engine/planner.js';
import {
  TRIP_FILE_FORMAT,
  TRIP_FILE_MAX_BYTES,
  TRIP_FILE_MAX_DEPTH,
  TRIP_FILE_VERSION,
  buildTripFile,
  canonicalJson,
  canonicalTripRequest,
  exceedsJsonDepth,
  importTripFile,
  importedTripLine,
  readTripFile,
  sha256Hex,
  tripFileChecksum,
  tripFileSummary,
  tripToJsonFile,
  type TripFile,
  type TripFileRequest,
} from '../src/engine/tripfile.js';
import { createServer } from '../src/server.js';
import type { Trip } from '../src/types.js';

async function connect() {
  const server = createServer();
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'trip-export-import-test', version: '0' });
  await Promise.all([server.connect(a), client.connect(b)]);
  return { client, close: () => client.close() };
}

type ToolResult = {
  isError?: boolean;
  content: Array<{ type: string; text?: string }>;
  structuredContent?: Record<string, unknown>;
};

const TOKYO_KYOTO: PlanInput = { destinations: ['Tokyo', 'Kyoto'], days: 6, startDate: '2027-04-12', interests: ['food'] };

/** Several requests that between them use every plan_trip argument. */
const VARIATIONS: Array<[string, TripFileRequest]> = [
  ['two cities with a start date and interests', TOKYO_KYOTO],
  ['three cities by train in luxury', { destinations: ['Paris', 'London', 'Edinburgh'], days: 9, travelMode: 'train', startDate: '2027-06-01', style: 'luxury' }],
  ['destination text, month, legacy travelers, budget', { destinations: 'Lisbon and Porto', month: 5, travelers: 3, budgetUSD: 2500 }],
  ['packed pace, relaxed pace', { destinations: ['Hanoi'], pace: 'packed' }],
  ['relaxed pace with travellers', { destinations: ['Rome'], days: 4, pace: 'relaxed', travellers: 4 }],
  ['must-see and avoid', { destinations: ['Rome'], days: 5, mustSee: ['Colosseum'], avoid: ['Vatican Museums', 'Trevi Fountain'] }],
  ['avoid a city of the trip', { destinations: ['Madrid', 'Paris', 'Rome'], days: 8, avoid: ['Madrid'], returnToStart: true }],
  ['round trip between two cities', { destinations: ['Tokyo', 'Osaka'], days: 6, startDate: '2027-03-01', returnToStart: true }],
  ['budget tier and interest list', { destinations: ['Bangkok', 'Chiang Mai'], days: 7, style: 'budget', interests: ['food', 'temples', 'nature'] }],
  ['interests as text', { destinations: ['Mexico City'], days: 4, interests: 'food, art, history', month: 11 }],
  ['fixed days per city', { destinations: [{ query: 'Tokyo', days: 4 }, { query: 'Kanazawa', days: 2 }] }],
  ['a country with days to spare', { destinations: 'Italy', days: 10 }],
  ['excluded sights', { destinations: ['Kyoto'], days: 3, excludePois: ['kyoto-fushimi-inari'] }],
  ['no dates at all', { destinations: ['Cape Town'], days: 4 }],
  ['trip with no start date and a short stay', { destinations: ['Singapore'], days: 1 }],
];

// ---------- registration & schema ----------

test('export_trip lists json as its eighth format and import_trip is registered read-only, closed-world and text only', async () => {
  const { client, close } = await connect();
  try {
    const tools = (await client.listTools()).tools;
    assert.deepEqual([...EXPORT_FORMATS], ['markdown', 'ics', 'kml', 'gpx', 'geojson', 'csv', 'html', 'json']);
    const exporter = tools.find((t) => t.name === 'export_trip')!;
    const exportProps = exporter.inputSchema.properties as Record<string, { enum?: string[]; description?: string }>;
    assert.deepEqual(exportProps.format?.enum, ['markdown', 'ics', 'kml', 'gpx', 'geojson', 'csv', 'html', 'json']);
    assert.match(exportProps.format?.description ?? '', /json for a portable trip file/);
    assert.match(exporter.description ?? '', /tripcanvas-trip/);
    assert.match(exporter.description ?? '', /import_trip/);

    const importer = tools.find((t) => t.name === 'import_trip');
    assert.ok(importer, 'import_trip is registered');
    assert.equal(importer.annotations?.readOnlyHint, true);
    assert.equal(importer.annotations?.openWorldHint, false);
    assert.equal(importer._meta?.ui, undefined, 'import_trip has no view');
    assert.deepEqual(Object.keys(importer.inputSchema.properties as object), ['file']);
    assert.deepEqual([...(importer.inputSchema.required ?? [])], ['file']);
    const desc = importer.description ?? '';
    for (const word of ['tripcanvas-trip', 'version 1', 'checksum', 'plan_trip', 'export_trip']) {
      assert.ok(desc.includes(word), `import_trip description names ${word}`);
    }
    assert.match(desc, /unknown/i);
    // 25 tools and 3 prompts.
    assert.equal(tools.length, 25);
    assert.equal((await client.listPrompts()).prompts.length, 3);
  } finally {
    await close();
  }
});

// ---------- the JSON trip file ----------

test('sha256Hex matches node:crypto on empty, ASCII, unicode and long inputs', () => {
  for (const s of ['', 'abc', 'The quick brown fox jumps over the lazy dog', 'héllo — 東京 🧳', 'a'.repeat(1000), 'x'.repeat(200)]) {
    assert.equal(sha256Hex(s), createHash('sha256').update(s, 'utf8').digest('hex'), `sha256 of ${JSON.stringify(s.slice(0, 20))}`);
  }
});

test('the trip file is a versioned JSON object: format, version, request, summary and a deterministic sha256 checksum', () => {
  const args: TripFileRequest = { destinations: ['Tokyo', 'Kyoto'], days: 6, startDate: '2027-04-12', interests: ['food'] };
  const trip = planTrip(args);
  const file = buildTripFile(trip, args);
  assert.deepEqual(Object.keys(file), ['format', 'version', 'request', 'summary', 'checksum']);
  assert.equal(file.format, TRIP_FILE_FORMAT);
  assert.equal(file.format, 'tripcanvas-trip');
  assert.equal(file.version, TRIP_FILE_VERSION);
  assert.equal(file.version, 1);
  assert.deepEqual(file.request, args, 'the request is the plan_trip arguments that produced the trip');
  assert.match(file.checksum, /^sha256:[0-9a-f]{64}$/);
  // The checksum is the sha256 of the canonical JSON of format, version, request and summary.
  const canonical = canonicalJson({ format: file.format, version: file.version, request: file.request, summary: file.summary });
  const expected = `sha256:${createHash('sha256').update(canonical, 'utf8').digest('hex')}`;
  assert.equal(file.checksum, expected, 'independent sha256 over the canonical payload');
  assert.equal(tripFileChecksum({ format: file.format, version: file.version, request: file.request, summary: file.summary }), expected);
  assert.ok(!canonical.includes('\n') && !canonical.includes('": ') && !canonical.includes(', '), 'canonical JSON is compact: no whitespace between tokens');

  // The resolved plan summary: days, cities and dates.
  assert.deepEqual(file.summary, {
    title: '6 days in Tokyo & Kyoto',
    totalDays: 6,
    travelers: 2,
    pace: 'balanced',
    budgetTier: 'mid',
    startDate: '2027-04-12',
    endDate: '2027-04-17',
    totalCostUSD: trip.budget.total,
    cities: [
      { id: 'tokyo', name: 'Tokyo', country: 'Japan', days: 3 },
      { id: 'kyoto', name: 'Kyoto', country: 'Japan', days: 3 },
    ],
    days: trip.days.map((d) => ({ day: d.day, date: d.date, city: d.city, stops: d.stops.length })),
  });
  assert.deepEqual(file.summary, tripFileSummary(trip));
  assert.equal(file.summary.days.length, 6);
  assert.equal(file.summary.days[0].date, '2027-04-12');
  assert.equal(file.summary.days[5].date, '2027-04-17');
  for (const d of trip.days) assert.equal(typeof d.date, 'string', 'a dated trip has a date on every day');

  // Without a start date the summary has no dates, and the days carry none.
  const undated = buildTripFile(planTrip({ destinations: ['Cape Town'], days: 3 }), { destinations: ['Cape Town'], days: 3 });
  assert.equal('startDate' in undated.summary, false);
  assert.equal('endDate' in undated.summary, false);
  assert.equal('date' in undated.summary.days[0], false);
});

test('the JSON text is deterministic: pretty-printed, newline-terminated, key order fixed, independent of input key order', () => {
  const trip = planTrip(TOKYO_KYOTO);
  const a = tripToJsonFile(trip, TOKYO_KYOTO);
  const b = tripToJsonFile(trip, TOKYO_KYOTO);
  assert.equal(a, b);
  assert.ok(a.endsWith('}\n'));
  assert.equal(a, `${JSON.stringify(JSON.parse(a), null, 2)}\n`);
  // Keys in another order, and an explicit undefined, give the same request and the same bytes.
  const reordered = { interests: ['food'], startDate: '2027-04-12', days: 6, destinations: ['Tokyo', 'Kyoto'], style: undefined } as TripFileRequest;
  assert.deepEqual(Object.keys(canonicalTripRequest(reordered)), ['destinations', 'days', 'style', 'interests', 'startDate'].filter((k) => k !== 'style'));
  assert.equal(tripToJsonFile(trip, reordered), a);
  // Same request through the canonical key order produces the same trip and the same file.
  assert.equal(tripToJsonFile(planTrip(canonicalTripRequest(reordered)), canonicalTripRequest(reordered)), a);
  // No undefined values or nulls leak into the JSON.
  assert.ok(!a.includes('undefined') && !a.includes('null'));
  // Two different trips: different checksums.
  const other = tripToJsonFile(planTrip({ destinations: ['Tokyo', 'Kyoto'], days: 5, startDate: '2027-04-12', interests: ['food'] }), {
    destinations: ['Tokyo', 'Kyoto'],
    days: 5,
    startDate: '2027-04-12',
    interests: ['food'],
  });
  assert.notEqual(JSON.parse(other).checksum, JSON.parse(a).checksum);
});

test('canonicalJson sorts object keys at every depth and matches JSON.stringify for arrays and primitives', () => {
  assert.equal(canonicalJson({ b: 1, a: [{ d: 4, c: 3 }, 'x'] }), '{"a":[{"c":3,"d":4},"x"],"b":1}');
  assert.equal(canonicalJson(null), 'null');
  assert.equal(canonicalJson(12.5), '12.5');
  assert.equal(canonicalJson('a"b'), '"a\\"b"');
  assert.equal(canonicalJson({ z: undefined, a: true }), '{"a":true}');
  // Empty containers, nested empties and undefined inside arrays and objects, as JSON.stringify does.
  for (const v of [[], {}, [[], {}, [1, [2, [3]]]], { a: [1, 2, { b: undefined, c: [] }], d: { e: {}, f: [true, false, null] } }, { b: { y: 1, x: 2 }, a: [] }]) {
    const reference = (x: unknown): string => {
      if (x === null || typeof x !== 'object') return JSON.stringify(x) ?? 'null';
      if (Array.isArray(x)) return `[${x.map((y) => (y === undefined ? 'null' : reference(y))).join(',')}]`;
      const o = x as Record<string, unknown>;
      return `{${Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${reference(o[k])}`).join(',')}}`;
    };
    assert.equal(canonicalJson(v), reference(v), JSON.stringify(v));
  }
  // Iterative, not recursive: a value thousands of levels deep is hashed without a stack overflow.
  let deep: unknown = 1;
  for (let i = 0; i < 20_000; i++) deep = [deep];
  assert.equal(canonicalJson(deep).length, 40_001);
});

test('exportTrip picks the JSON file name and MIME type, with or without the request arguments', () => {
  const trip = planTrip(TOKYO_KYOTO);
  const withArgs = exportTrip(trip, 'json', TOKYO_KYOTO);
  assert.equal(withArgs.filename, '6-days-in-tokyo-kyoto.json');
  assert.equal(withArgs.mimeType, 'application/json');
  assert.equal(withArgs.text, tripToJsonFile(trip, TOKYO_KYOTO));
  // Called without the arguments (the engine API), the request is rebuilt from the trip's echoed request.
  const bare = exportTrip(trip, 'json');
  assert.equal(bare.filename, withArgs.filename);
  assert.equal(bare.text, exportTrip(trip, 'json').text, 'deterministic without arguments too');
  const parsed = JSON.parse(bare.text) as TripFile;
  assert.equal(parsed.format, 'tripcanvas-trip');
  // It imports and re-plans to the same days, cities, stops and budget.
  const { trip: replanned } = importTripFile(bare.text);
  // The echoed request is the resolved plan (city ids and days, no total days), so the itinerary,
  // budget and cities are identical; only the request-derived id can differ from the first plan.
  assert.equal(replanned.title, trip.title);
  assert.equal(replanned.totalDays, trip.totalDays);
  assert.deepEqual(replanned.days, trip.days);
  assert.deepEqual(replanned.budget, trip.budget);
  assert.deepEqual(replanned.cities, trip.cities);
  assert.deepEqual(replanned.legs, trip.legs);
});

// ---------- round-trips ----------

test('plan_trip -> export_trip(json) -> import_trip returns the identical trip, byte-identical on re-export', async () => {
  const { client, close } = await connect();
  try {
    for (const [label, args] of VARIATIONS) {
      const planned = (await client.callTool({ name: 'plan_trip', arguments: args as unknown as Record<string, unknown> })) as ToolResult;
      assert.equal(planned.isError, undefined, `${label}: plan_trip should succeed`);
      const exported = (await client.callTool({ name: 'export_trip', arguments: { ...args, format: 'json' } })) as ToolResult;
      assert.equal(exported.isError, undefined, `${label}: export_trip json should succeed: ${exported.content[0]?.text}`);
      assert.equal(exported.structuredContent?.kind, 'export');
      assert.equal(exported.structuredContent?.format, 'json');
      assert.equal(exported.structuredContent?.mimeType, 'application/json');
      assert.match(String(exported.structuredContent?.filename), /\.json$/);
      const fileText = exported.content[0]!.text!;
      assert.equal(exported.structuredContent?.text, fileText);

      const imported = (await client.callTool({ name: 'import_trip', arguments: { file: fileText } })) as ToolResult;
      assert.equal(imported.isError, undefined, `${label}: import_trip should succeed: ${imported.content[0]?.text}`);

      // The same structured trip as plan_trip, plus what it read.
      const { imported: meta, ...rest } = imported.structuredContent as Record<string, unknown>;
      assert.deepEqual(rest, planned.structuredContent, `${label}: the imported trip equals plan_trip's structuredContent`);
      const m = meta as Record<string, unknown>;
      assert.equal(m.format, 'tripcanvas-trip');
      assert.equal(m.version, 1);
      assert.equal(m.checksum, (JSON.parse(fileText) as TripFile).checksum);
      assert.equal(m.bytes, new TextEncoder().encode(fileText).length);
      assert.deepEqual(m.summary, (JSON.parse(fileText) as TripFile).summary);
      assert.deepEqual(m.request, (JSON.parse(fileText) as TripFile).request);
      // The text is the import line and then plan_trip's own summary text.
      assert.equal(imported.content[0]!.text, `${importedTripLine(m as never)}\n${planned.content[0]!.text}`);
      assert.match(imported.content[0]!.text!, /^Imported TripCanvas trip file \(tripcanvas-trip v1, checksum verified, \d+ bytes\): /);

      // Re-export with the same arguments: byte-identical.
      const again = (await client.callTool({ name: 'export_trip', arguments: { ...args, format: 'json' } })) as ToolResult;
      assert.equal(again.content[0]!.text, fileText, `${label}: re-export is byte-identical`);
      // Re-export from the trip the file re-planned, using the request the file carried: byte-identical.
      const importedTrip = rest as unknown as Trip;
      assert.equal(exportTrip(importedTrip, 'json', m.request as TripFileRequest).text, fileText, `${label}: engine re-export is byte-identical`);
    }
  } finally {
    await close();
  }
});

test('importTripFile re-plans through plan_trip: the engine-level trip is deep-equal, including id, warnings and leftOut', () => {
  for (const [label, args] of VARIATIONS) {
    const trip = planTrip(args);
    const text = tripToJsonFile(trip, args);
    const { trip: back, imported } = importTripFile(text);
    assert.deepEqual(back, trip, `${label}: identical trip`);
    assert.deepEqual(imported.request, args, `${label}: what it read`);
    // A second import of the same text is the same.
    const twice = importTripFile(text);
    assert.deepEqual(twice, { trip: back, imported });
    // Re-export from the revisited trip with the request it read: byte-identical.
    assert.equal(exportTrip(back, 'json', imported.request).text, text, `${label}: byte-identical re-export`);
  }
});

test('a custom day and stop order from the view survives the round-trip', () => {
  const base = planTrip({ destinations: ['Tokyo', 'Kyoto'], days: 6, startDate: '2027-04-12' });
  const order = base.request.order ? structuredClone(base.request.order) : [{ city: 'tokyo', days: base.days.filter((d) => d.destinationId === 'tokyo').map((d) => d.stops.map((s) => s.poiId).reverse()) }];
  // Reverse the first city's first day (keeping the same sights) through plan_trip's own order argument.
  const args: TripFileRequest = { destinations: ['Tokyo', 'Kyoto'], days: 6, startDate: '2027-04-12', order };
  const reordered = planTrip(args);
  const text = tripToJsonFile(reordered, args);
  const parsed = JSON.parse(text) as TripFile;
  assert.ok(Array.isArray(parsed.request.order) && parsed.request.order.length === 1, 'the order is carried in the file');
  const { trip, imported } = importTripFile(text);
  assert.deepEqual(trip, reordered);
  assert.deepEqual(imported.request.order, args.order);
  assert.deepEqual(trip.days, reordered.days);
});

test('the echoed request fallback works for a trip with avoid, mustSee and returnToStart', () => {
  const args: TripFileRequest = { destinations: ['Madrid', 'Paris', 'Rome'], days: 8, avoid: ['Madrid'], mustSee: ['Louvre'], returnToStart: true };
  const trip = planTrip(args);
  const bare = exportTrip(trip, 'json'); // no arguments: rebuilt from trip.request
  const { trip: back } = importTripFile(bare.text);
  assert.deepEqual(back.days, trip.days, 'same itinerary');
  assert.deepEqual(back.budget, trip.budget, 'same budget');
  assert.deepEqual(back.legs, trip.legs, 'same legs');
  assert.deepEqual(back.cities, trip.cities, 'same cities');
});

test('a currency passed to export_trip is carried in the file and accepted by import_trip', () => {
  const args: TripFileRequest = { destinations: ['Rome'], days: 3, startDate: '2027-05-03', currency: 'EUR' };
  const trip = planTrip({ destinations: ['Rome'], days: 3, startDate: '2027-05-03' });
  const file = buildTripFile(trip, args);
  assert.equal(file.request.currency, 'EUR');
  const { trip: back, imported } = importTripFile(tripToJsonFile(trip, args));
  assert.deepEqual(back, trip);
  assert.equal(imported.request.currency, 'EUR');
});

// ---------- every existing export format still works ----------

test('the seven other export formats are unchanged and export_trip still serves each', async () => {
  const { client, close } = await connect();
  try {
    const args = { destinations: ['Kyoto'], days: 2, startDate: '2027-04-12' };
    const trip = planTrip(args);
    const expected: Record<string, string> = {
      markdown: tripToMarkdown(trip),
      ics: tripToIcs(trip),
      kml: tripToKml(trip),
      gpx: tripToGpx(trip),
      geojson: tripToGeoJson(trip),
      csv: tripToCsv(trip),
      html: tripToHtml(trip),
    };
    for (const [format, text] of Object.entries(expected)) {
      const res = (await client.callTool({ name: 'export_trip', arguments: { ...args, format } })) as ToolResult;
      assert.equal(res.isError, undefined, `${format} should succeed`);
      assert.equal(res.content[0]!.text, text, `${format} text is unchanged`);
      assert.equal(res.structuredContent?.format, format);
      assert.equal(res.structuredContent?.text, text);
    }
    // Errors for the other formats are unchanged: a calendar needs dates, a trip with no stops no CSV.
    const undated = (await client.callTool({ name: 'export_trip', arguments: { destinations: ['Kyoto'], days: 2, format: 'ics' } })) as ToolResult;
    assert.equal(undated.isError, true);
    assert.match(undated.content[0]!.text!, /needs a start date/);
    // JSON needs neither dates nor stops.
    const json = (await client.callTool({ name: 'export_trip', arguments: { destinations: ['Kyoto'], days: 2, format: 'json' } })) as ToolResult;
    assert.equal(json.isError, undefined);
    const imported = (await client.callTool({ name: 'import_trip', arguments: { file: json.content[0]!.text! } })) as ToolResult;
    assert.equal(imported.isError, undefined);
  } finally {
    await close();
  }
});

// ---------- refusals: every malformed file is a clean error result ----------

const validArgs: TripFileRequest = { destinations: ['Tokyo', 'Kyoto'], days: 6, startDate: '2027-04-12', interests: ['food'] };
const validTrip = planTrip(validArgs);
const validFile = buildTripFile(validTrip, validArgs);
const validText = tripToJsonFile(validTrip, validArgs);

/** A copy of the valid file with `patch` applied and the checksum recomputed, so only the patched rule can refuse it. */
function reseal(patch: (f: TripFile) => void): string {
  const copy = JSON.parse(validText) as TripFile;
  patch(copy);
  copy.checksum = tripFileChecksum({ format: copy.format, version: copy.version, request: copy.request, summary: copy.summary });
  return `${JSON.stringify(copy, null, 2)}\n`;
}

/** A copy of the valid file with `patch` applied and the checksum left as it was (or patched too). */
function mutate(patch: (f: TripFile) => void): string {
  const copy = JSON.parse(validText) as TripFile;
  patch(copy);
  return `${JSON.stringify(copy, null, 2)}\n`;
}

function refuses(text: unknown, pattern: RegExp, label: string): void {
  assert.throws(
    () => importTripFile(text as string),
    (e: unknown) => e instanceof PlanError && pattern.test((e as Error).message),
    label,
  );
}

test('non-JSON and non-object input is refused with a clear PlanError', () => {
  refuses('', /empty/i, 'empty text');
  refuses('   \n ', /empty/i, 'whitespace only');
  refuses('not json at all', /not valid JSON/i, 'plain text');
  refuses('{"format": "tripcanvas-trip",', /not valid JSON/i, 'truncated JSON');
  refuses(`${validText} trailing`, /not valid JSON/i, 'trailing text');
  refuses(`${validText} {}`, /not valid JSON/i, 'two values');
  refuses('[]', /JSON object/i, 'an array');
  refuses('null', /JSON object/i, 'null');
  refuses('42', /JSON object/i, 'a number');
  refuses('"tripcanvas-trip"', /JSON object/i, 'a string');
  // The tool returns an error result for these too, never a thrown exception.
  return (async () => {
    const { client, close } = await connect();
    try {
      for (const bad of ['', 'nope', '[]']) {
        const res = (await client.callTool({ name: 'import_trip', arguments: { file: bad } })) as ToolResult;
        assert.equal(res.isError, true, `import_trip refuses ${JSON.stringify(bad)}`);
        assert.equal(res.structuredContent, undefined);
        assert.equal(typeof res.content[0]!.text, 'string');
      }
    } finally {
      await close();
    }
  })();
});

test('wrong format, wrong version and a bad checksum are refused', () => {
  refuses(reseal((f) => { (f as { format: string }).format = 'tripcanvas-other'; }), /format.*tripcanvas-trip/i, 'wrong format');
  refuses(reseal((f) => { (f as { format: unknown }).format = 7; }), /format/i, 'format not a string');
  refuses(reseal((f) => { (f as { version: number }).version = 2; }), /version.*2.*version 1/i, 'version 2');
  refuses(reseal((f) => { (f as { version: number }).version = 0; }), /version.*0/i, 'version 0');
  refuses(reseal((f) => { (f as { version: unknown }).version = '1'; }), /version/i, 'version as text');
  refuses(mutate((f) => { f.checksum = 'md5:abc'; }), /checksum/i, 'wrong algorithm');
  refuses(mutate((f) => { f.checksum = `sha256:${'0'.repeat(64)}`; }), /checksum mismatch/i, 'wrong digest');
  refuses(mutate((f) => { f.checksum = f.checksum.toUpperCase(); }), /checksum/i, 'uppercase digest');
  // A file changed after export, without recomputing the checksum.
  refuses(validText.replace('"days": 6', '"days": 5'), /checksum mismatch/i, 'tampered request');
  refuses(validText.replace('"title": "6 days in Tokyo & Kyoto"', '"title": "6 days in Ramsgate"'), /checksum mismatch/i, 'tampered summary');
  // A reordered file (same content, different key order) still verifies: the checksum is over canonical JSON.
  const shuffled = JSON.parse(validText) as Record<string, unknown>;
  const reordered = `${JSON.stringify({ checksum: shuffled.checksum, summary: shuffled.summary, request: shuffled.request, version: shuffled.version, format: shuffled.format })}\n`;
  assert.deepEqual(importTripFile(reordered).trip, validTrip);
  // A UTF-8 BOM before the JSON is accepted.
  assert.deepEqual(importTripFile(`\uFEFF${validText}`).trip, validTrip);
});

test('missing and unknown keys are refused at every level', () => {
  for (const key of ['format', 'version', 'request', 'summary']) {
    refuses(reseal((f) => { delete (f as unknown as Record<string, unknown>)[key]; }), new RegExp(`missing.*${key}`, 'i'), `missing ${key}`);
  }
  const withoutChecksum = JSON.parse(validText) as Record<string, unknown>;
  delete withoutChecksum.checksum;
  refuses(`${JSON.stringify(withoutChecksum)}\n`, /missing.*checksum/i, 'missing checksum');
  refuses(reseal((f) => { (f as unknown as Record<string, unknown>).extra = 1; }), /unknown field.*extra/i, 'unknown root key');
  refuses(reseal((f) => { (f.request as unknown as Record<string, unknown>).nightlife = true; }), /unknown field.*nightlife/i, 'unknown request key');
  refuses(reseal((f) => { f.request.destinations = [{ query: 'Tokyo', nights: 3 } as unknown as { query: string }, { query: 'Kyoto' }]; }), /unknown field.*nights/i, 'unknown destination key');
  refuses(reseal((f) => { (f.summary as unknown as Record<string, unknown>).mood = 'happy'; }), /unknown field.*mood/i, 'unknown summary key');
  refuses(reseal((f) => { (f.summary.cities[0] as unknown as Record<string, unknown>).region = 'asia'; }), /unknown field.*region/i, 'unknown city key');
  refuses(reseal((f) => { (f.summary.days[0] as unknown as Record<string, unknown>).extra = 1; }), /unknown field.*extra/i, 'unknown day key');
  // Prototype-polluting keys are just unknown keys.
  refuses(validText.replace('"request": {', '"request": { "__proto__": { "polluted": true },'), /unknown field|checksum/i, '__proto__ in request');
  refuses(validText.replace('{', '{ "__proto__": { "polluted": true },'), /unknown field|checksum/i, '__proto__ at the root');
  assert.equal(({} as Record<string, unknown>).polluted, undefined);
  // Missing required request fields.
  refuses(reseal((f) => { delete (f.request as { destinations?: unknown }).destinations; }), /destinations/i, 'request without destinations');
  refuses(reseal((f) => { delete (f.summary as unknown as Record<string, unknown>).cities; }), /cities/i, 'summary without cities');
  // Unknown order keys.
  refuses(reseal((f) => { f.request.order = [{ city: 'tokyo', days: [], why: 'first' } as unknown as { city: string; days: string[][] }]; }), /unknown field.*why/i, 'unknown order key');
});

test('out-of-range and wrong-typed request values are refused', () => {
  const bad: Array<[string, (f: TripFile) => void, RegExp]> = [
    ['days too large', (f) => { f.request.days = 61; }, /days/],
    ['days zero', (f) => { f.request.days = 0; }, /days/],
    ['days fractional', (f) => { f.request.days = 2.5; }, /days/],
    ['days as text', (f) => { (f.request as unknown as Record<string, unknown>).days = '6'; }, /days/],
    ['travellers too many', (f) => { f.request.travellers = 7; }, /travellers/],
    ['travellers zero', (f) => { f.request.travellers = 0; }, /travellers/],
    ['travelers too many', (f) => { f.request.travelers = 13; }, /travelers/],
    ['unknown style', (f) => { (f.request as unknown as Record<string, unknown>).style = 'ultra'; }, /style/],
    ['unknown pace', (f) => { (f.request as unknown as Record<string, unknown>).pace = 'fast'; }, /pace/],
    ['budget zero', (f) => { f.request.budgetUSD = 0; }, /budgetUSD/],
    ['budget negative', (f) => { f.request.budgetUSD = -100; }, /budgetUSD/],
    ['month 13', (f) => { f.request.month = 13; }, /month/],
    ['month 0', (f) => { f.request.month = 0; }, /month/],
    ['startDate too long', (f) => { f.request.startDate = '2'.repeat(201); }, /startDate/],
    ['startDate not a string', (f) => { (f.request as unknown as Record<string, unknown>).startDate = 20270412; }, /startDate/],
    ['travelMode bus', (f) => { (f.request as unknown as Record<string, unknown>).travelMode = 'bus'; }, /travelMode/],
    ['optimizeRoute not boolean', (f) => { (f.request as unknown as Record<string, unknown>).optimizeRoute = 'yes'; }, /optimizeRoute/],
    ['returnToStart not boolean', (f) => { (f.request as unknown as Record<string, unknown>).returnToStart = 1; }, /returnToStart/],
    ['empty destinations array', (f) => { f.request.destinations = []; }, /destinations/],
    ['thirteen destinations', (f) => { f.request.destinations = Array.from({ length: 13 }, () => 'Tokyo'); }, /destinations/],
    ['destination name too long', (f) => { f.request.destinations = ['T'.repeat(201)]; }, /destination/i],
    ['destination object without query', (f) => { f.request.destinations = [{ days: 2 } as { query: string; days?: number }]; }, /query/i],
    ['destination object days too many', (f) => { f.request.destinations = [{ query: 'Tokyo', days: 61 }]; }, /days/],
    ['destinations text too long', (f) => { f.request.destinations = 'Tokyo '.repeat(400); }, /destinations/],
    ['interests too many', (f) => { f.request.interests = Array.from({ length: 41 }, () => 'food'); }, /interests/],
    ['interest too long', (f) => { f.request.interests = ['f'.repeat(201)]; }, /interest/i],
    ['interests text too long', (f) => { f.request.interests = 'food '.repeat(500); }, /interests/],
    ['excludePois too many', (f) => { f.request.excludePois = Array.from({ length: 201 }, (_, i) => `p${i}`); }, /excludePois/],
    ['mustSee too many', (f) => { f.request.mustSee = Array.from({ length: 13 }, (_, i) => `s${i}`); }, /mustSee/],
    ['avoid too many', (f) => { f.request.avoid = Array.from({ length: 25 }, (_, i) => `a${i}`); }, /avoid/],
    ['order too many cities', (f) => { f.request.order = Array.from({ length: 13 }, (_, i) => ({ city: `c${i}`, days: [] })); }, /order/],
    ['order too many days', (f) => { f.request.order = [{ city: 'tokyo', days: Array.from({ length: 61 }, () => []) }]; }, /order/],
    ['order day too many stops', (f) => { f.request.order = [{ city: 'tokyo', days: [Array.from({ length: 25 }, (_, i) => `s${i}`)] }]; }, /order/],
    ['order too many stops in all', (f) => { f.request.order = Array.from({ length: 9 }, (_, c) => ({ city: `c${c}`, days: [Array.from({ length: 23 }, (_, i) => `s${i}`)] })); }, /order/],
    ['order city not a string', (f) => { f.request.order = [{ city: 5 as unknown as string, days: [] }]; }, /order/],
    ['order day not a list', (f) => { f.request.order = [{ city: 'tokyo', days: ['x' as unknown as string[]] }]; }, /order/],
    ['currency not a code', (f) => { (f.request as unknown as Record<string, unknown>).currency = 'EURO'; }, /currency/],
  ];
  for (const [label, patch, pattern] of bad) refuses(reseal(patch), pattern, label);
  // Valid boundary values still import (and plan): the summary is the plan for the same request.
  const edgeArgs: TripFileRequest = {
    destinations: [{ query: 'Tokyo', days: 2 }],
    travellers: 6,
    style: 'mid',
    pace: 'relaxed',
    month: 1,
    optimizeRoute: false,
    travelMode: 'auto',
    excludePois: [],
    returnToStart: false,
    mustSee: [],
    avoid: [],
    interests: [],
    order: [],
  };
  const edgeTrip = planTrip(edgeArgs);
  assert.equal(edgeTrip.totalDays, 2);
  const edges = reseal((f) => {
    f.request = edgeArgs;
    f.summary = tripFileSummary(edgeTrip);
  });
  assert.equal(importTripFile(edges).trip.totalDays, 2);
  // The empty lists are carried in the file and read back as empty lists.
  const edgesParsed = JSON.parse(tripToJsonFile(edgeTrip, edgeArgs)) as TripFile;
  assert.deepEqual(edgesParsed.request.excludePois, []);
  assert.deepEqual(edgesParsed.request.order, []);
  assert.deepEqual(importTripFile(tripToJsonFile(edgeTrip, edgeArgs)).trip, edgeTrip);
});

test('summary values are checked strictly against the plan shape', () => {
  const bad: Array<[string, (f: TripFile) => void, RegExp]> = [
    ['title not a string', (f) => { (f.summary as unknown as Record<string, unknown>).title = 5; }, /summary.*title/i],
    ['totalDays out of range', (f) => { f.summary.totalDays = 61; }, /summary.*totalDays/i],
    ['totalDays disagrees with days', (f) => { f.summary.totalDays = 7; }, /summary/i],
    ['travelers out of range', (f) => { f.summary.travelers = 0; }, /summary.*travelers/i],
    ['pace invalid', (f) => { (f.summary as unknown as Record<string, unknown>).pace = 'fast'; }, /summary.*pace/i],
    ['budgetTier invalid', (f) => { (f.summary as unknown as Record<string, unknown>).budgetTier = 'free'; }, /summary.*budgetTier/i],
    ['startDate not a date', (f) => { f.summary.startDate = 'tomorrow'; }, /summary.*startDate/i],
    ['endDate not a date', (f) => { f.summary.endDate = '2027/04/17'; }, /summary.*endDate/i],
    ['totalCostUSD negative', (f) => { f.summary.totalCostUSD = -1; }, /summary.*totalCostUSD/i],
    ['totalCostUSD not a number', (f) => { (f.summary as unknown as Record<string, unknown>).totalCostUSD = 'lots'; }, /summary.*totalCostUSD/i],
    ['cities not a list', (f) => { (f.summary as unknown as Record<string, unknown>).cities = 'Tokyo'; }, /summary.*cities/i],
    ['city days out of range', (f) => { f.summary.cities[0].days = 61; }, /summary.*days/i],
    ['city id not a string', (f) => { (f.summary.cities[0] as unknown as Record<string, unknown>).id = 1; }, /summary.*id/i],
    ['cities do not add up to the days', (f) => { f.summary.cities[0].days = 2; }, /summary/i],
    ['day entry has a bad number', (f) => { f.summary.days[0].day = 9; }, /summary/i],
    ['day stops out of range', (f) => { f.summary.days[0].stops = 25; }, /summary.*stops/i],
    ['day date not a date', (f) => { f.summary.days[0].date = 'Monday'; }, /summary.*date/i],
    ['days not a list', (f) => { (f.summary as unknown as Record<string, unknown>).days = {}; }, /summary.*days/i],
  ];
  for (const [label, patch, pattern] of bad) refuses(reseal(patch), pattern, label);
});

test('a well-formed file whose request names an unknown city or sight is refused by the planner', () => {
  refuses(reseal((f) => { f.request.destinations = ['Atlantis']; }), /Not in the TripCanvas dataset yet: Atlantis/, 'unknown city');
  refuses(reseal((f) => { f.request.mustSee = ['Nonexistent Tower']; }), /Must-see not in the TripCanvas dataset/, 'unknown must-see');
  refuses(reseal((f) => { f.request.avoid = ['Nonexistent Place']; }), /Avoid not in the TripCanvas dataset/, 'unknown avoid');
  refuses(reseal((f) => { f.request.destinations = [{ query: 'Rome', days: 3 }]; f.request.days = undefined; f.request.mustSee = ['Colosseum']; f.request.avoid = ['Colosseum']; }), /Both must-see and avoided/, 'must-see and avoid the same sight');
});

test('oversized files are refused by byte length before any parsing', () => {
  const padded = validText + ' '.repeat(TRIP_FILE_MAX_BYTES);
  refuses(padded, new RegExp(`too large.*${TRIP_FILE_MAX_BYTES}`), 'whitespace padding over the limit');
  // Multi-byte characters count in bytes: fewer characters than the limit, more bytes than the limit.
  const multi = validText + 'é'.repeat(Math.floor(TRIP_FILE_MAX_BYTES / 2) + 10);
  assert.ok(multi.length < TRIP_FILE_MAX_BYTES + validText.length, 'fewer UTF-16 units than the byte limit');
  refuses(multi, /too large/, 'UTF-8 bytes over the limit');
  refuses(validText + 'x'.repeat(2 * 1024 * 1024), /too large/, 'megabytes');
  // A file exactly at the limit gets past the size check (and then fails later rules, not size).
  assert.throws(() => importTripFile(' '.repeat(TRIP_FILE_MAX_BYTES)), (e: unknown) => e instanceof PlanError && !/too large/.test((e as Error).message));
});

test('the largest legitimate request still fits in a trip file under the limit', () => {
  // 12 cities of 14-sight orders (200 ids), 40 long interests, 24 avoid, 12 must-see, all at the name limit.
  const ids = Array.from({ length: 200 }, (_, i) => `sight-${String(i).padStart(3, '0')}-${'x'.repeat(30)}`);
  const args: TripFileRequest = {
    destinations: Array.from({ length: 12 }, (_, i) => ({ query: `${'C'.repeat(180)}${i}`, days: 5 })),
    travellers: 6,
    style: 'luxury',
    budgetUSD: 999999,
    pace: 'packed',
    interests: Array.from({ length: 40 }, (_, i) => `i${i}-${'n'.repeat(190)}`),
    startDate: '2027-04-12',
    month: 4,
    optimizeRoute: false,
    returnToStart: true,
    travelMode: 'train',
    excludePois: Array.from({ length: 200 }, (_, i) => `poi-${i}-${'p'.repeat(180)}`),
    mustSee: Array.from({ length: 12 }, (_, i) => `m${i}-${'s'.repeat(180)}`),
    avoid: Array.from({ length: 24 }, (_, i) => `a${i}-${'v'.repeat(180)}`),
    order: Array.from({ length: 12 }, (_, c) => ({ city: `c${c}`, days: [[...ids.slice(c * 16, c * 16 + 16)], [...ids.slice(192 - c, 192 - c + 0)]] })),
  };
  // Build a fake trip-shaped summary via a real plan, then swap the request in: the file is valid and under the limit.
  const file = buildTripFile(validTrip, args);
  const text = `${JSON.stringify(file, null, 2)}\n`;
  const bytes = new TextEncoder().encode(text).length;
  assert.ok(bytes < TRIP_FILE_MAX_BYTES, `largest file is ${bytes} bytes, limit ${TRIP_FILE_MAX_BYTES}`);
  // The size and schema checks pass; the planner refuses the made-up city by name.
  assert.doesNotThrow(() => readTripFile(text));
  assert.throws(() => importTripFile(text), (e: unknown) => e instanceof PlanError && /Not in the TripCanvas dataset/.test((e as Error).message));
});

test('readTripFile returns what the file carries without planning; importTripFile plans it', () => {
  const read = readTripFile(validText);
  assert.deepEqual(read.request, validArgs);
  assert.deepEqual(read.summary, validFile.summary);
  assert.equal(read.checksum, validFile.checksum);
  assert.equal(read.bytes, new TextEncoder().encode(validText).length);
  // readTripFile does not check cities; importTripFile does.
  const atlantis = reseal((f) => { f.request.destinations = ['Atlantis']; });
  assert.deepEqual(readTripFile(atlantis).request.destinations, ['Atlantis']);
  assert.throws(() => importTripFile(atlantis), PlanError);
});

test('tool: export_trip format=json and import_trip return matching text and structuredContent, and errors are clean results', async () => {
  const { client, close } = await connect();
  try {
    const args = { destinations: ['Tokyo', 'Kyoto'], days: 6, startDate: '2027-04-12', interests: ['food'] };
    const exported = (await client.callTool({ name: 'export_trip', arguments: { ...args, format: 'json' } })) as ToolResult;
    const fileText = exported.content[0]!.text!;
    const imported = (await client.callTool({ name: 'import_trip', arguments: { file: fileText } })) as ToolResult;
    assert.equal(imported.isError, undefined);
    const sc = imported.structuredContent!;
    assert.equal(sc.kind, 'trip');
    assert.equal(sc.title, '6 days in Tokyo & Kyoto');
    assert.equal(sc.totalDays, 6);
    assert.deepEqual((sc.imported as Record<string, unknown>).request, args);
    assert.ok(sc.dataQuality);
    // The structured trip keeps avoid and leftOut, exactly as plan_trip returns them.
    const avoidArgs = { destinations: ['Rome'], days: 4, avoid: ['Vatican Museums'] };
    const avoidedPlan = (await client.callTool({ name: 'plan_trip', arguments: avoidArgs })) as ToolResult;
    const avoided = (await client.callTool({ name: 'export_trip', arguments: { ...avoidArgs, format: 'json' } })) as ToolResult;
    const avoidedImport = (await client.callTool({ name: 'import_trip', arguments: { file: avoided.content[0]!.text! } })) as ToolResult;
    assert.equal(avoidedImport.isError, undefined);
    const { imported: _imported, ...avoidedRest } = avoidedImport.structuredContent!;
    assert.deepEqual(avoidedRest, avoidedPlan.structuredContent, 'avoid trip imports to the same structured trip');
    // A malformed file through the tool: an error result, no structuredContent, no exception.
    const bad = await client.callTool({ name: 'import_trip', arguments: { file: validText.replace('"days": 6', '"days": 7') } });
    assert.equal(bad.isError, true);
    assert.equal((bad as ToolResult).structuredContent, undefined);
    assert.match((bad as ToolResult).content[0]!.text!, /checksum mismatch/i);
    // Missing argument: the SDK's schema validation reports it as an error, not a crash.
    const missing = await client.callTool({ name: 'import_trip', arguments: {} });
    assert.equal(missing.isError, true);
    // Oversized through the tool: a file over the byte limit (but under the schema's character cap) is the engine's clean error.
    const heavy = (await client.callTool({ name: 'import_trip', arguments: { file: validText + 'é'.repeat(Math.floor(TRIP_FILE_MAX_BYTES / 2) + 10) } })) as ToolResult;
    assert.equal(heavy.isError, true);
    assert.match(heavy.content[0]!.text!, /too large/i);
    // A multi-megabyte file is refused by the schema bound without being parsed.
    const huge = (await client.callTool({ name: 'import_trip', arguments: { file: 'x'.repeat(300_000) } })) as ToolResult;
    assert.equal(huge.isError, true);
  } finally {
    await close();
  }
});

test('truncated, mutated and adversarial files only ever raise a PlanError', () => {
  // Every prefix of the valid file: refused (except the whole file), always with a PlanError.
  for (let cut = 0; cut < validText.length; cut += 37) {
    assert.throws(
      () => importTripFile(validText.slice(0, cut)),
      (e: unknown) => e instanceof PlanError,
      `prefix of length ${cut}`,
    );
  }
  // A wrong value at every path: refused or valid, but never another kind of exception.
  const paths: Array<(f: Record<string, unknown>) => void> = [
    (f) => { f.request = null; },
    (f) => { f.request = 'Tokyo'; },
    (f) => { f.request = []; },
    (f) => { f.summary = 5; },
    (f) => { f.summary = null; },
    (f) => { (f.request as Record<string, unknown>).destinations = 5; },
    (f) => { (f.request as Record<string, unknown>).destinations = [null]; },
    (f) => { (f.request as Record<string, unknown>).destinations = [{ query: 5 }]; },
    (f) => { (f.request as Record<string, unknown>).order = 'x'; },
    (f) => { (f.request as Record<string, unknown>).order = [null]; },
    (f) => { (f.request as Record<string, unknown>).order = [{ city: 'tokyo', days: [null] }]; },
    (f) => { (f.request as Record<string, unknown>).interests = [5]; },
    (f) => { (f.request as Record<string, unknown>).currencies = ['EUR']; },
    (f) => { (f.summary as Record<string, unknown>).cities = [null]; },
    (f) => { (f.summary as Record<string, unknown>).days = [{ day: 1 }]; },
    (f) => { (f.summary as Record<string, unknown>).totalCostUSD = 1e400; },
    (f) => { (f.request as Record<string, unknown>).budgetUSD = 1e400; },
  ];
  for (const [i, patch] of paths.entries()) {
    const copy = JSON.parse(validText) as Record<string, unknown>;
    patch(copy);
    const raw = JSON.stringify(copy);
    assert.throws(() => importTripFile(raw), (e: unknown) => e instanceof PlanError, `path ${i}`);
  }
  // Deeply nested JSON is not a trip file: refused by the depth check, no stack overflow, wherever
  // it nests (round 48 hardening QA: 3000 levels inside a re-signed request used to be a RangeError).
  const deep = `${'['.repeat(5000)}${']'.repeat(5000)}`;
  assert.throws(() => importTripFile(deep), (e: unknown) => e instanceof PlanError && /nested too deeply/.test((e as Error).message));
  const deepObject = '{"format":"tripcanvas-trip","version":1,"request":' + '{"a":'.repeat(2000) + '1' + '}'.repeat(2000) + ',"summary":{},"checksum":"sha256:' + '0'.repeat(64) + '"}';
  assert.throws(() => importTripFile(deepObject), (e: unknown) => e instanceof PlanError && /nested too deeply/.test((e as Error).message));
  for (const where of ['destinations', 'interests', 'summary']) {
    const nested = `${'['.repeat(3000)}${']'.repeat(3000)}`;
    const file = where === 'summary'
      ? `{"format":"tripcanvas-trip","version":1,"request":{"destinations":["Tokyo"]},"summary":${nested},"checksum":"sha256:${'0'.repeat(64)}"}`
      : `{"format":"tripcanvas-trip","version":1,"request":{"destinations":["Tokyo"],"${where}":${nested}},"summary":{},"checksum":"sha256:${'0'.repeat(64)}"}`;
    assert.throws(() => importTripFile(file), (e: unknown) => e instanceof PlanError && /nested too deeply/.test((e as Error).message), where);
  }
  // Legal files are far shallower than the limit, so the depth check never refuses a real export.
  const legalLevels = (text: string): number => {
    let level = 0;
    let max = 0;
    let inString = false;
    let escaped = false;
    for (const ch of text) {
      if (inString) {
        if (escaped) escaped = false;
        else if (ch === '\\') escaped = true;
        else if (ch === '"') inString = false;
      } else if (ch === '"') inString = true;
      else if (ch === '[' || ch === '{') max = Math.max(max, ++level);
      else if (ch === ']' || ch === '}') level--;
    }
    return max;
  };
  assert.ok(legalLevels(validText) < TRIP_FILE_MAX_DEPTH, `a real file is ${legalLevels(validText)} levels deep`);
  assert.equal(TRIP_FILE_MAX_DEPTH, 16);
  // exceedsJsonDepth: the value itself is level 1; braces and brackets inside strings are not containers.
  assert.equal(exceedsJsonDepth('1', 0), false, 'a primitive is no container at all');
  assert.equal(exceedsJsonDepth('[]', 1), false, 'one level is not more than one');
  assert.equal(exceedsJsonDepth('[[]]', 1), true);
  assert.equal(exceedsJsonDepth('[[]]', 2), false);
  assert.equal(exceedsJsonDepth('{"a":"[[[[{"', 1), false);
  assert.equal(exceedsJsonDepth('{"a":"\\"]"}', 1), false);
  assert.equal(exceedsJsonDepth('{"a":["\\"]]"]}', 2), false);
  assert.equal(exceedsJsonDepth('{"a":["\\"]]"]}', 1), true);
  assert.equal(exceedsJsonDepth(`${'['.repeat(20_000)}${']'.repeat(20_000)}`, TRIP_FILE_MAX_DEPTH), true);
  // Control characters and bidi overrides in a value are handled like plan_trip handles them (cleaned, then
  // refused by name if no city matches): a PlanError, never a crash.
  const ctrl = reseal((f) => { f.request.destinations = ['At\u0000lantis\u202e']; });
  assert.throws(() => importTripFile(ctrl), (e: unknown) => e instanceof PlanError && /Not in the TripCanvas dataset yet/.test((e as Error).message));
});

// ---------- recovery: truncated, trailing, old-schema, lying and foreign-dataset files ----------

test('a trip file truncated at any offset is refused cleanly: every offset but the final newline', () => {
  // Every prefix of the exported file: a PlanError with a named reason, never another exception.
  // (Only the last character is the final newline; without it the file is still the whole JSON.)
  for (let cut = 0; cut < validText.length - 1; cut++) {
    const prefix = validText.slice(0, cut);
    assert.throws(
      () => importTripFile(prefix),
      (e: unknown) => e instanceof PlanError && /empty|not valid JSON|Missing field|Unknown field|checksum|Invalid|format|version/i.test((e as Error).message),
      `cut at ${cut} (…${JSON.stringify(prefix.slice(-12))})`,
    );
  }
  assert.deepEqual(importTripFile(validText.slice(0, validText.length - 1)).trip, validTrip, 'without the final newline');
  assert.deepEqual(importTripFile(validText).trip, validTrip, 'the whole file');
  // A larger file whose text carries multi-byte characters and an emoji: every offset too, including
  // cuts that split a surrogate pair.
  const bigArgs: TripFileRequest = { destinations: ['Tokyo', 'Kyoto'], days: 6, startDate: '2027-04-12', interests: ['food', 'art & culture — 日本 🍜'] };
  const bigTrip = planTrip(bigArgs);
  const bigText = tripToJsonFile(bigTrip, bigArgs);
  assert.ok(bigText.length > validText.length && bigText.includes('🍜'));
  for (let cut = 0; cut < bigText.length - 1; cut++) {
    assert.throws(() => importTripFile(bigText.slice(0, cut)), (e: unknown) => e instanceof PlanError, `large cut at ${cut}`);
  }
  assert.deepEqual(importTripFile(bigText).trip, bigTrip);
  // Through the tool: a truncated paste is an error result with no structuredContent and no crash.
  return (async () => {
    const { client, close } = await connect();
    try {
      for (const cut of [0, 1, Math.floor(validText.length / 3), validText.length - 2]) {
        const res = (await client.callTool({ name: 'import_trip', arguments: { file: validText.slice(0, cut) } })) as ToolResult;
        assert.equal(res.isError, true, `tool cut ${cut}`);
        assert.equal(res.structuredContent, undefined);
        assert.equal(typeof res.content[0]!.text, 'string');
        assert.ok(res.content[0]!.text!.length < 400);
      }
    } finally {
      await close();
    }
  })();
});

test('trailing garbage is refused; whitespace, CRLF and a BOM around the JSON import the same trip', () => {
  for (const tail of ['x', '{}', '[]', 'null', '1', '"x"', ',', ']', '}', ' // comment', '/* c */', '\u0000', '\uFEFF', '\u200b', '  x']) {
    refuses(`${validText}${tail}`, /not valid JSON/i, `tail ${JSON.stringify(tail)}`);
  }
  refuses(`${validText.replace(/\n$/, '')},`, /not valid JSON/i, 'trailing comma');
  refuses(`${validText}${validText}`, /not valid JSON/i, 'a second copy of the file appended');
  refuses(` \uFEFF${validText}`, /not valid JSON/i, 'a BOM after whitespace');
  refuses(`\uFEFF\uFEFF${validText}`, /not valid JSON/i, 'two BOMs');
  // Whitespace anywhere JSON allows it, CRLF or CR line endings and a leading BOM change no value:
  // the checksum is over the canonical payload, so all of these are the same trip.
  for (const [label, text] of [
    ['trailing newlines', `${validText}\n\n`],
    ['trailing CRLF and tabs', `${validText}\r\n\t `],
    ['leading whitespace', ` \r\n\t${validText}`],
    ['CRLF line endings', validText.replace(/\n/g, '\r\n')],
    ['CR line endings', validText.replace(/\n/g, '\r')],
    ['BOM with CRLF and surrounding whitespace', `\uFEFF  \r\n${validText.replace(/\n/g, '\r\n')}\r\n`],
    ['re-serialised with one-space indentation', `${JSON.stringify(JSON.parse(validText), null, 1)}\n`],
  ] as Array<[string, string]>) {
    assert.deepEqual(importTripFile(text).trip, validTrip, label);
  }
  // A file exactly at the byte limit with the padding before the JSON still imports.
  const pad = ' '.repeat(TRIP_FILE_MAX_BYTES - new TextEncoder().encode(validText).length);
  assert.equal(new TextEncoder().encode(pad + validText).length, TRIP_FILE_MAX_BYTES);
  assert.deepEqual(importTripFile(pad + validText).trip, validTrip);
  refuses(`${pad} ${validText}`, /too large/i, 'one byte over the limit');
});

test('a file with a version other than the number 1 is refused, naming the version', () => {
  const versions: Array<[string, unknown]> = [
    ['version 0', 0],
    ['version 2', 2],
    ['version as text', '1'],
    ['version 1.5', 1.5],
    ['version null', null],
    ['version true', true],
    ['version list', [1]],
    ['version object', { v: 1 }],
  ];
  for (const [label, version] of versions) {
    const f = JSON.parse(validText) as TripFile;
    (f as unknown as Record<string, unknown>).version = version;
    f.checksum = tripFileChecksum({ format: f.format, version: f.version, request: f.request, summary: f.summary });
    refuses(JSON.stringify(f, null, 2), /Unsupported trip file version: .*This TripCanvas reads version 1/, label);
  }
  // The JSON number 1 written with a decimal part is the number 1 (the checksum covers the value).
  const decimal = validText.replace('"version": 1', '"version": 1.0');
  assert.notEqual(decimal, validText);
  assert.deepEqual(importTripFile(decimal).trip, validTrip);
});

test('a file in an older or other schema is refused by name, never crashed on', () => {
  // A required summary field missing.
  for (const key of ['title', 'totalDays', 'travelers', 'pace', 'budgetTier', 'totalCostUSD', 'cities', 'days']) {
    refuses(
      reseal((f) => { delete (f.summary as unknown as Record<string, unknown>)[key]; }),
      new RegExp(`Invalid summary in the trip file: missing field "${key}"`),
      `summary without ${key}`,
    );
  }
  // Extra or legacy keys at every level (re-signed so the unknown key is what is refused).
  const legacy: Array<[string, (f: Record<string, any>) => void]> = [
    ['root exportedAt', (f) => { f.exportedAt = '2026-12-01T00:00:00Z'; }],
    ['root generator', (f) => { f.generator = 'tripcanvas 0.0.9'; }],
    ['request budget (old name)', (f) => { f.request.budget = 2000; }],
    ['request date (old name)', (f) => { f.request.date = '2027-04-12'; }],
    ['request travellerCount', (f) => { f.request.travellerCount = 2; }],
    ['summary currency', (f) => { f.summary.currency = 'USD'; }],
    ['summary generatedAt', (f) => { f.summary.generatedAt = '2026-12-01'; }],
    ['summary version', (f) => { f.summary.version = 1; }],
    ['summary pacing (old pace key)', (f) => { f.summary.pacing = 'balanced'; }],
    ['city lat', (f) => { f.summary.cities[0].lat = 35; }],
    ['day notes', (f) => { f.summary.days[0].notes = []; }],
    ['destination alias', (f) => { f.request.destinations = [{ query: 'Tokyo', days: 3, name: 'Tokyo' }, { query: 'Kyoto' }]; }],
  ];
  for (const [label, patch] of legacy) refuses(reseal(patch as never), /unknown field/i, label);
  // A v0-style document: everything at the root, no request, summary or checksum.
  refuses(JSON.stringify({ format: 'tripcanvas-trip', version: 0, cities: ['Tokyo'], days: 3 }), /Missing field in the trip file: "request"/, 'v0 root');
  // An older request that named its cities instead of destinations.
  refuses(reseal((f) => { f.request = { cities: ['Tokyo'], days: 3 } as unknown as TripFileRequest; }), /Invalid request in the trip file: (unknown field "cities"|destinations)/, 'request with cities');
  // Older summary shapes: the trip's own day objects (stops as a list), cities as names, a null pace.
  refuses(reseal((f) => { (f.summary.days as unknown as Array<Record<string, unknown>>)[0].stops = ['x']; }), /Invalid summary in the trip file: .*stops/i, 'day stops as a list');
  refuses(reseal((f) => { (f.summary as unknown as Record<string, unknown>).cities = ['Tokyo', 'Kyoto']; }), /Invalid summary in the trip file: cities\[0\]/i, 'cities as names');
  refuses(reseal((f) => { (f.summary as unknown as Record<string, unknown>).pace = null; }), /Invalid summary in the trip file: pace/i, 'null pace');
  // The format string itself is exact: a v0/other product's format is refused with both names.
  refuses(reseal((f) => { (f as { format: string }).format = 'tripcanvas-trip-v0'; }), /Not a TripCanvas trip file: format is "tripcanvas-trip-v0", expected "tripcanvas-trip"/, 'v0 format');
});

test('a checksum-valid summary that contradicts the request is refused; dataset figures stay informational', () => {
  // Party size, pace, budget tier and dates come from the request alone: no export from any
  // dataset can disagree with the re-plan, so a file that does was edited after export.
  const dated: Array<[string, (f: TripFile) => void, RegExp]> = [
    ['travelers', (f) => { f.summary.travelers = 4; }, /Invalid summary in the trip file: it says 4 travelers but the request plans for 2 travelers\./],
    ['pace', (f) => { f.summary.pace = 'packed'; }, /Invalid summary in the trip file: it says pace "packed" but the request plans at pace "balanced"\./],
    ['budgetTier', (f) => { f.summary.budgetTier = 'luxury'; }, /Invalid summary in the trip file: it says budgetTier "luxury" but the request plans "mid"\./],
    ['startDate', (f) => { f.summary.startDate = '2030-01-01'; }, /Invalid summary in the trip file: it says startDate "2030-01-01" but the request plans startDate "2027-04-12"\./],
    ['endDate', (f) => { f.summary.endDate = '2030-01-06'; }, /Invalid summary in the trip file: it says endDate "2030-01-06" but the request plans endDate "2027-04-17"\./],
    ['endDate dropped', (f) => { delete (f.summary as unknown as Record<string, unknown>).endDate; }, /Invalid summary in the trip file: it has no endDate but the request plans endDate "2027-04-17"\./],
    ['startDate dropped', (f) => { delete (f.summary as unknown as Record<string, unknown>).startDate; }, /Invalid summary in the trip file: it has no startDate but the request plans startDate "2027-04-12"\./],
  ];
  for (const [label, patch, pattern] of dated) refuses(reseal(patch), pattern, label);
  // An undated request with a dated summary is a lie too.
  const undatedArgs: TripFileRequest = { destinations: ['Kyoto'], days: 2 };
  const undatedTrip = planTrip(undatedArgs);
  const undated = JSON.parse(tripToJsonFile(undatedTrip, undatedArgs)) as TripFile;
  undated.summary.startDate = '2027-04-12';
  undated.summary.endDate = '2027-04-13';
  undated.checksum = tripFileChecksum({ format: undated.format, version: undated.version, request: undated.request, summary: undated.summary });
  refuses(JSON.stringify(undated), /Invalid summary in the trip file: it says startDate "2027-04-12" but the request is not dated\./, 'dated summary for an undated request');

  // Dataset-derived figures (title, cost, cities, stop counts, the day split) may legitimately
  // differ for a file exported by an older dataset: they are reported as read, and the trip is
  // always the plan for the request, never what the summary claims.
  const lying = JSON.parse(validText) as TripFile;
  lying.summary.title = '6 days in Atlantis';
  lying.summary.totalCostUSD = 1;
  lying.summary.cities[0].id = 'tokyo-old-dataset';
  lying.summary.cities[0].name = 'Old Tokyo';
  lying.summary.days[0].stops = 0;
  lying.checksum = tripFileChecksum({ format: lying.format, version: lying.version, request: lying.request, summary: lying.summary });
  const res = importTripFile(JSON.stringify(lying, null, 2));
  assert.deepEqual(res.trip, validTrip, 'the trip is the plan for the request, not the summary');
  assert.deepEqual(res.imported.summary, lying.summary, 'the summary is reported verbatim');
  assert.equal(exportTrip(res.trip, 'json', res.imported.request).text, validText, 're-exporting gives the honest file');
  // A summary claiming a longer trip than the request asks for (internally consistent, re-signed).
  const longer = JSON.parse(validText) as TripFile;
  longer.summary.totalDays = 9;
  longer.summary.cities = [{ id: 'tokyo', name: 'Tokyo', country: 'Japan', days: 5 }, { id: 'kyoto', name: 'Kyoto', country: 'Japan', days: 4 }];
  longer.summary.days = Array.from({ length: 9 }, (_, i) => ({ day: i + 1, date: `2027-04-${String(12 + i).padStart(2, '0')}`, city: i < 5 ? 'Tokyo' : 'Kyoto', stops: 3 }));
  longer.checksum = tripFileChecksum({ format: longer.format, version: longer.version, request: longer.request, summary: longer.summary });
  const longerRes = importTripFile(JSON.stringify(longer, null, 2));
  assert.equal(longerRes.trip.totalDays, 6, 'the request asks for 6 days');
  assert.equal(longerRes.imported.summary.totalDays, 9, 'the file says 9, and that is what is reported');
});

test('a file from another dataset: unknown city and sight ids are the planner\'s errors; unknown summary ids are reported', () => {
  refuses(reseal((f) => { f.request.destinations = ['Atlantis']; }), /Not in the TripCanvas dataset yet: Atlantis/, 'unknown destination');
  refuses(reseal((f) => { f.request.destinations = [{ query: 'Atlantis', days: 2 }]; }), /Not in the TripCanvas dataset yet: Atlantis/, 'unknown destination object');
  refuses(reseal((f) => { f.request.mustSee = ['Nonexistent Tower']; }), /Must-see not in the TripCanvas dataset: Nonexistent Tower/, 'unknown must-see');
  refuses(reseal((f) => { f.request.avoid = ['Nonexistent Tower']; }), /Avoid not in the TripCanvas dataset: Nonexistent Tower/, 'unknown avoid');
  // Ids the planner has nothing to match (excludePois, order) leave the plan to the request.
  const ignored = reseal((f) => { f.request.excludePois = ['atlantis-old-sight']; f.request.order = [{ city: 'atlantis', days: [['atlantis-old-sight']] }]; });
  assert.deepEqual(importTripFile(ignored).trip, planTrip(JSON.parse(ignored).request as TripFileRequest));
  // Summary city ids from another dataset are carried, not trusted: the trip still comes from the request.
  const foreign = reseal((f) => { f.summary.cities.forEach((c) => { c.id = `old-${c.id}`; c.country = 'Old Japan'; }); });
  const res = importTripFile(foreign);
  assert.deepEqual(res.trip, validTrip);
  assert.deepEqual(res.imported.summary.cities.map((c) => `${c.id}/${c.country}`), ['old-tokyo/Old Japan', 'old-kyoto/Old Japan']);
});

test('importing a bad file changes nothing: no files, no dataset, and a fresh export is byte-identical', async () => {
  // On disk: export to a file, corrupt it, the import fails, export again -> the old bytes come back.
  const dir = mkdtempSync(join(tmpdir(), 'tripcanvas-r49-'));
  try {
    const filePath = join(dir, 'trip.json');
    const first = exportTrip(validTrip, 'json', validArgs).text;
    writeFileSync(filePath, first);
    writeFileSync(filePath, first.slice(0, Math.floor(first.length / 2)));
    assert.throws(() => importTripFile(readFileSync(filePath, 'utf8')), PlanError);
    writeFileSync(filePath, exportTrip(validTrip, 'json', validArgs).text);
    assert.equal(readFileSync(filePath, 'utf8'), first, 'the re-export is byte-identical');
    // Importing (good or bad) creates no file and touches nothing in the working directory.
    assert.deepEqual(readdirSync(dir), ['trip.json']);
    const cwd = process.cwd();
    const cwdBefore = readdirSync(cwd).sort();
    process.chdir(dir);
    try {
      const badFiles = ['', 'x', first.slice(0, 100), first.replace('"days": 6', '"days": 5'), `${first}x`, JSON.stringify({ format: 'tripcanvas-trip', version: 2 })];
      for (const text of badFiles) assert.throws(() => importTripFile(text), PlanError);
      assert.doesNotThrow(() => importTripFile(first));
      assert.deepEqual(readdirSync('.'), ['trip.json'], 'no file was written');
    } finally {
      process.chdir(cwd);
    }
    assert.deepEqual(readdirSync(cwd).sort(), cwdBefore);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  // In memory: the dataset passed in is not changed by good or bad imports, and importing twice
  // gives the same result; a corrupt file leaves no trace on the next export.
  const dests = allDestinations();
  const snapshot = JSON.stringify(dests);
  const good = importTripFile(validText, dests);
  assert.throws(() => importTripFile(reseal((f) => { f.request.destinations = ['Atlantis']; }), dests), PlanError);
  assert.throws(() => importTripFile(`${validText}x`, dests), PlanError);
  assert.throws(() => importTripFile(reseal((f) => { f.summary.travelers = 5; }), dests), PlanError);
  assert.equal(JSON.stringify(dests), snapshot, 'the dataset is untouched');
  assert.deepEqual(importTripFile(validText, dests), good, 'a second import gives the same result');
  // Through the tools: export -> corrupt copy fails -> export again is the same bytes and data.
  const { client, close } = await connect();
  try {
    const args = { destinations: ['Tokyo', 'Kyoto'], days: 6, startDate: '2027-04-12', interests: ['food'] };
    const before = (await client.callTool({ name: 'export_trip', arguments: { ...args, format: 'json' } })) as ToolResult;
    const corrupt = before.content[0]!.text!.replace('"days": 6', '"days": 5');
    const bad = (await client.callTool({ name: 'import_trip', arguments: { file: corrupt } })) as ToolResult;
    assert.equal(bad.isError, true);
    assert.equal(bad.structuredContent, undefined);
    const after = (await client.callTool({ name: 'export_trip', arguments: { ...args, format: 'json' } })) as ToolResult;
    assert.equal(after.content[0]!.text, before.content[0]!.text, 'the export after the failed import is byte-identical');
    assert.deepEqual(after.structuredContent, before.structuredContent);
  } finally {
    await close();
  }
});
