// Tool-handler fuzzing (round 48 hardening QA): all 25 MCP tools driven through a real MCP client
// (in-memory transport) with malformed arguments, a tool × value matrix plus targeted hostile
// cases: non-record arguments, wrong types, unknown keys, prototype names, oversized strings and
// arrays, deeply nested JSON, bad dates, bad enums, control and reordering characters, hostile
// `import_trip` files (re-signed so the checksum passes and the field checks run) and every
// `export_trip` format. Every bad input must come back as a clean result: a PlanError text, a
// schema validation error, or a JSON-RPC -32602 for a request that is not a record at all. Never
// an uncaught exception, a stack trace, a server-side "internal error" log, an unbounded echo or
// prototype pollution.
//
// Two real bugs were found this way and are pinned below: a deeply nested request inside an
// `import_trip` file overflowed the stack in the checksum's canonical JSON (an "internal error"),
// and a `find_sight` query with no letters or digits ("%", "...", an emoji) matched every sight
// in the dataset instead of asking for a sight name.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { EXPORT_FORMATS } from '../src/engine/export.js';
import { findSight } from '../src/engine/findsight.js';
import { PlanError } from '../src/engine/planner.js';
import * as tripfile from '../src/engine/tripfile.js';
import {
  TRIP_FILE_MAX_BYTES,
  importTripFile,
  tripFileChecksum,
  type TripFile,
  type TripFileSummary,
} from '../src/engine/tripfile.js';
import { createServer } from '../src/server.js';

async function connect() {
  const server = createServer();
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'fuzz-tools-test', version: '0' });
  await Promise.all([server.connect(a), client.connect(b)]);
  return { client, close: () => client.close() };
}

type ToolResult = {
  isError?: boolean;
  content: Array<{ type: string; text?: string }>;
  structuredContent?: Record<string, unknown>;
};

/** What one hostile call produced, in the terms this file checks. */
interface Outcome {
  /** ok: a normal result; error: isError result; protocol: JSON-RPC -32602 (not a record); threw: anything else. */
  kind: 'ok' | 'error' | 'protocol' | 'threw';
  text: string;
  code?: number;
  message?: string;
  /** console.error lines written during the call (the server logs "TripCanvas tool error:" for a non-PlanError). */
  logged: string[];
}

/** Control characters (except tab, LF and CR) and bidi/format overrides must never come back. */
const UNSAFE_TEXT = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]/;
const STACKY = /(^|\n)\s+at .+:\d+:\d+|TypeError|ReferenceError|RangeError|SyntaxError|Cannot read prop|is not a function/;

/** Calls one tool and records what came back and what the server logged meanwhile. */
async function probe(client: Client, name: string, args: unknown, logged: string[]): Promise<Outcome> {
  const before = logged.length;
  try {
    const r = (await client.callTool({ name, arguments: args as Record<string, unknown> })) as ToolResult;
    return {
      kind: r.isError ? 'error' : 'ok',
      text: r.content?.map((c) => c.text ?? '').join('') ?? '',
      logged: logged.slice(before),
    };
  } catch (e) {
    const err = e as { code?: number; message?: string };
    const code = typeof err?.code === 'number' ? err.code : undefined;
    return {
      kind: code === -32602 ? 'protocol' : 'threw',
      text: '',
      code,
      message: String(err?.message ?? e),
      logged: logged.slice(before),
    };
  }
}

/** A clean outcome for a malformed request: no throw, no internal error, no stack, no leak. */
function assertClean(label: string, o: Outcome): void {
  assert.notEqual(o.kind, 'threw', `${label}: threw instead of answering: ${o.message}`);
  assert.deepEqual(o.logged, [], `${label}: the server logged an error: ${o.logged.join(' | ')}`);
  assert.doesNotMatch(o.text, /TripCanvas hit an internal error/, `${label}: came back as an internal error`);
  assert.doesNotMatch(o.text, STACKY, `${label}: the text looks like a stack trace: ${o.text.slice(0, 200)}`);
  assert.doesNotMatch(o.text, UNSAFE_TEXT, `${label}: unsafe characters came back: ${JSON.stringify(o.text.slice(0, 120))}`);
  assert.ok(o.text.length < 20_000, `${label}: the answer is ${o.text.length} characters`);
  if (o.kind === 'error' || o.kind === 'ok') assert.ok(o.text.length > 0, `${label}: empty text`);
}

/** Runs `probe` with console.error captured; restores console.error afterwards. */
async function withLogs<T>(f: (logged: string[]) => Promise<T>): Promise<T> {
  const logged: string[] = [];
  const orig = console.error;
  console.error = (...xs: unknown[]) => {
    logged.push(xs.map((x) => (x instanceof Error ? `${x.name}: ${x.message}` : String(x))).join(' '));
  };
  try {
    return await f(logged);
  } finally {
    console.error = orig;
  }
}

const repeat = (ch: string, n: number): string => ch.repeat(n);
const nestArrays = (depth: number, inner = '1'): string => `${repeat('[', depth)}${inner}${repeat(']', depth)}`;
const nestObjects = (depth: number): string => `${repeat('{"a":', depth)}1${repeat('}', depth)}`;
/** Deep enough to be over TRIP_FILE_MAX_DEPTH (16), shallow enough for JSON.stringify on Windows (smaller stack than macOS/Linux). */
const SIGNED_DEEP = 64;

/** A valid trip file exported through the tool, as text and as an object. */
async function validTripFile(client: Client): Promise<{ text: string; file: TripFile }> {
  const r = (await client.callTool({
    name: 'export_trip',
    arguments: { destinations: ['Tokyo'], days: 2, format: 'json' },
  })) as ToolResult;
  assert.ok(!r.isError, r.content[0].text);
  const text = r.content[0].text ?? '';
  return { text, file: JSON.parse(text) as TripFile };
}

/** Re-signs a tampered file so its checksum passes and the field checks are what run. */
function resigned(file: { format: unknown; version: unknown; request: unknown; summary: unknown }): string {
  return JSON.stringify({ ...file, checksum: tripFileChecksum(file) });
}

const baseArgs: Record<string, Record<string, unknown>> = {
  plan_trip: { destinations: ['Tokyo'], days: 3 },
  explore_destinations: { month: 5 },
  get_destination: { name: 'Tokyo' },
  export_trip: { destinations: ['Tokyo'], days: 3, format: 'markdown' },
  import_trip: { file: '' }, // filled from a real export in the matrix test
  compare_trips: { a: { destinations: ['Tokyo'], days: 3 }, b: { destinations: ['Kyoto'], days: 3 } },
  day_trips: { city: 'Florence' },
  find_sight: { query: 'Louvre' },
  budget_breakdown: { destinations: ['Tokyo'], days: 3 },
  packing_list: { destinations: ['Tokyo'], days: 3, month: 4 },
  best_months: { cities: ['Tokyo'] },
  nearby_sights: { city: 'Florence' },
  suggest_trip: { month: 10 },
  fit_budget: { destinations: ['Tokyo'], days: 3, budgetUSD: 2000 },
  check_trip: { destinations: ['Tokyo'], days: 3 },
  plan_gaps: { destinations: ['Tokyo'], days: 3 },
  optimize_order: { cities: ['Lisbon', 'Porto', 'Madrid'] },
  collection: { cities: ['Tokyo'] },
  rail_options: { from: 'London', to: 'Paris' },
  compare_destinations: { destinations: ['Tokyo', 'Kyoto'] },
  phrasebook: { destination: 'Kyoto' },
  walking_tour: { city: 'Rome' },
  split_costs: { total: 300, travellers: ['Ana', 'Ben'] },
  day_plan: { destinations: ['Tokyo'], days: 3, day: 1 },
  starter_itineraries: {},
};

const ALL_TOOLS = Object.keys(baseArgs).sort();

test('the matrix covers every registered tool', async () => {
  const { client, close } = await connect();
  try {
    const names = (await client.listTools()).tools.map((t) => t.name).sort();
    assert.equal(names.length, 25);
    assert.deepEqual(names, ALL_TOOLS);
  } finally {
    await close();
  }
});

test('non-record arguments are refused at the protocol layer, never as an internal error', async () => {
  const { client, close } = await connect();
  try {
    await withLogs(async (logged) => {
      let calls = 0;
      for (const name of ALL_TOOLS) {
        for (const v of [null, [], 0, -1, 1e20, true, 'x']) {
          const o = await probe(client, name, v, logged);
          calls++;
          assertClean(`${name} args=${JSON.stringify(v)}`, o);
          assert.equal(o.kind, 'protocol', `${name} args=${JSON.stringify(v)}: expected a -32602 protocol refusal`);
          assert.equal(o.code, -32602);
        }
      }
      assert.equal(calls, 25 * 7);
      assert.deepEqual(logged, []);
    });
  } finally {
    await close();
  }
});

test('tool × value matrix: wrong-typed, oversized, nested and hostile values never throw, log or leak', async () => {
  const { client, close } = await connect();
  try {
    const { text: fileText } = await validTripFile(client);
    const base: Record<string, Record<string, unknown>> = { ...baseArgs, import_trip: { file: fileText } };
    const values: Array<[string, unknown]> = [
      ['null', null],
      ['0', 0],
      ['-1', -1],
      ['1e20', 1e20],
      ['true', true],
      ['"x"', 'x'],
      ['[]', []],
      ['{}', {}],
      ['[null]', [null]],
      ['[{}]', [{}]],
      ['nested60', JSON.parse(nestArrays(60))],
      ['str2001', repeat('a', 2001)],
      ['str100k', repeat('a', 100_000)],
      ['proto', '__proto__'],
      ['ctor', 'constructor'],
      ['nul', 'a\u0000b'],
      ['rtl', 'a\u202eb'],
      ['lone-surrogate', 'a\ud800b'],
      ['Infinity', Infinity],
      ['NaN', NaN],
      ['1e308', 1e308],
      ['-0', -0],
    ];
    let fields = 0;
    let calls = 0;
    await withLogs(async (logged) => {
      for (const name of ALL_TOOLS) {
        for (const key of Object.keys(base[name])) {
          fields++;
          for (const [vn, v] of values) {
            const args = { ...base[name], [key]: v };
            const o = await probe(client, name, args, logged);
            calls++;
            assertClean(`${name}.${key}=${vn}`, o);
          }
        }
      }
      assert.deepEqual(logged, []);
    });
    // Every cell of the tool × argument-field × hostile-value matrix ran (25 tools, each argument
    // field of its base request, 23 values: 858 cells today).
    assert.equal(calls, fields * values.length);
    assert.equal(fields, 39, '39 argument fields across the 25 tools');
    assert.equal(calls, 39 * 22);
  } finally {
    await close();
  }
});

test('targeted hostile arguments per tool: bad enums, dates, sizes, unknown keys and prototype names', async () => {
  const { client, close } = await connect();
  try {
    const { text: fileText } = await validTripFile(client);
    const parse = (s: string): unknown => JSON.parse(s);
    const cases: Array<[string, string, unknown]> = [];
    const add = (label: string, name: string, args: unknown): void => {
      cases.push([label, name, args]);
    };

    // export_trip: every format works; bad formats are refused; unknown and prototype keys are ignored.
    for (const f of EXPORT_FORMATS) {
      add(`export format ${f}`, 'export_trip', { destinations: ['Tokyo'], days: 2, startDate: '2027-04-05', format: f });
    }
    for (const f of ['JSON', 'pdf', '', 'markdown ', 'html;x', '__proto__', 'constructor', null, 0, true, ['json'], {}]) {
      add(`export bad format ${JSON.stringify(f)}`, 'export_trip', { destinations: ['Tokyo'], days: 2, format: f });
    }
    add('export no format', 'export_trip', { destinations: ['Tokyo'], days: 2 });
    add('export ics without date', 'export_trip', { destinations: ['Tokyo'], days: 2, format: 'ics' });
    add('export json currency', 'export_trip', { destinations: ['Tokyo'], days: 2, format: 'json', currency: 'JPY' });
    add('export json bad currency', 'export_trip', { destinations: ['Tokyo'], days: 2, format: 'json', currency: 'EURO' });
    add('export proto key', 'export_trip', parse('{"destinations":["Tokyo"],"days":2,"format":"json","__proto__":{"polluted":true}}'));
    add('export unknown key', 'export_trip', { destinations: ['Tokyo'], days: 2, format: 'json', extra: { a: 1 } });

    // plan_trip, check_trip, plan_gaps, budget_breakdown, packing_list, fit_budget: bad request shapes.
    for (const tool of ['plan_trip', 'check_trip', 'plan_gaps', 'budget_breakdown', 'packing_list', 'fit_budget']) {
      const b = { budgetUSD: 100 };
      add(`${tool} empty destinations`, tool, { destinations: [], ...b });
      add(`${tool} blank destinations`, tool, { destinations: '   ', ...b });
      add(`${tool} blank destinations list`, tool, { destinations: [''], ...b });
      add(`${tool} blank destination object`, tool, { destinations: [{ query: '   ' }], ...b });
      add(`${tool} 13 destinations`, tool, { destinations: Array(13).fill('Tokyo'), ...b });
      add(`${tool} 201 destinations`, tool, { destinations: Array(201).fill('Tokyo'), ...b });
      add(`${tool} destination object days 0`, tool, { destinations: [{ query: 'Tokyo', days: 0 }], ...b });
      add(`${tool} destination object extra key`, tool, { destinations: [{ query: 'Tokyo', extra: 1 }], ...b });
      for (const d of ['2027-02-30', '2027-13-01', '0000-00-00', '2027-4-5', '2027-04-05T00:00:00Z', '2027-04-05\u202e', '__proto__', '']) {
        add(`${tool} date ${JSON.stringify(d)}`, tool, { destinations: ['Tokyo'], days: 2, startDate: d, ...b });
      }
      for (const [k, v] of [
        ['days', 0], ['days', 61], ['days', 2.5], ['days', 1e20], ['days', '2'],
        ['travellers', 0], ['travellers', 7], ['travellers', 1.5], ['travelers', 13], ['travelers', -1],
        ['style', 'ultra'], ['pace', 'fast'], ['travelMode', 'plane'], ['month', 0], ['month', 13], ['month', '4'],
        ['budgetUSD', -5], ['budgetUSD', 0], ['budgetUSD', '2000'], ['budgetUSD', 'abc'], ['budgetUSD', 'NaN'], ['budgetUSD', '1e999'],
        ['optimizeRoute', 'yes'], ['returnToStart', 1], ['interests', Array(41).fill('x')], ['interests', repeat('a', 2001)],
        ['excludePois', Array(201).fill('x')], ['mustSee', Array(13).fill('Senso-ji')], ['avoid', Array(25).fill('x')],
        ['order', 'x'], ['order', [{ city: 'tokyo', days: 'x' }]], ['order', [{ city: 'tokyo', days: [Array(25).fill('x')] }]],
        ['order', Array(13).fill({ city: 'tokyo', days: [] })], ['order', [{ city: 'tokyo', days: [Array(200).fill('x'), Array(200).fill('x')] }]],
      ] as Array<[string, unknown]>) {
        add(`${tool} ${k}=${JSON.stringify(v).slice(0, 30)}`, tool, { destinations: ['Tokyo'], days: 2, [k]: v, ...b });
      }
      add(`${tool} proto destinations`, tool, parse('{"destinations":["Tokyo","__proto__","constructor","toString"],"days":2,"budgetUSD":100}'));
      add(`${tool} control destinations`, tool, { destinations: ['Tokyo\u0000', '\u202e'], days: 2, ...b });
      add(`${tool} unknown key`, tool, { destinations: ['Tokyo'], days: 2, unknownKey: { a: 1 }, ...b });
    }
    // Valid shapes that must still be ordinary answers, not errors.
    add('plan country 60 days', 'plan_trip', { destinations: 'Italy', days: 60 });
    add('plan 12 cities 60 days', 'plan_trip', { destinations: ['Tokyo', 'Kyoto', 'Osaka', 'Rome', 'Paris', 'London', 'Lisbon', 'Madrid', 'Berlin', 'Prague', 'Vienna', 'Athens'], days: 60 });
    add('plan huge budget', 'plan_trip', { destinations: ['Tokyo'], days: 3, budgetUSD: 1e308 });
    add('plan mustSee unknown', 'plan_trip', { destinations: ['Tokyo'], days: 2, mustSee: ['Atlantis'] });
    add('plan mustSee and avoid', 'plan_trip', { destinations: ['Tokyo'], days: 2, mustSee: ['Senso-ji'], avoid: ['Senso-ji'] });
    add('plan avoid all cities', 'plan_trip', { destinations: ['Tokyo', 'Kyoto'], days: 4, avoid: ['Tokyo', 'Kyoto'] });
    add('plan order unknown city', 'plan_trip', { destinations: ['Tokyo'], days: 2, order: [{ city: '__proto__', days: [['__proto__']] }] });
    add('plan order 24 same sight', 'plan_trip', { destinations: ['Tokyo'], days: 2, order: [{ city: 'tokyo', days: [Array(24).fill('tokyo-sensoji')] }] });
    add('plan destinations text 2000', 'plan_trip', { destinations: repeat('Tokyo, ', 250).slice(0, 2000), days: 5 });
    add('plan destinations text control', 'plan_trip', { destinations: 'Tokyo\u0000, \u202eKyoto', days: 5 });
    add('packing startDate invalid', 'packing_list', { destinations: ['Tokyo'], days: 2, startDate: '2027-02-30' });
    add('packing month 2', 'packing_list', { destinations: ['Tokyo'], days: 2, month: 2 });

    // day_plan: city and destinations combinations, dates and day numbers.
    for (const [label, args] of [
      ['city only', { city: 'Rome' }],
      ['city bad date', { city: 'Rome', date: '2027-02-30' }],
      ['city control date', { city: 'Rome', date: 'x\u0000' }],
      ['city with days', { city: 'Rome', days: 3 }],
      ['city with day 2', { city: 'Rome', day: 2 }],
      ['city and destinations', { city: 'Rome', destinations: ['Tokyo'] }],
      ['neither', {}],
      ['day 99', { destinations: ['Tokyo'], days: 3, day: 99 }],
      ['day 0', { destinations: ['Tokyo'], days: 3, day: 0 }],
      ['day with date', { destinations: ['Tokyo'], days: 2, day: 1, date: '2027-04-05' }],
      ['unknown city', { city: 'Atlantis' }],
      ['blank city', { city: '  ' }],
      ['proto city', { city: '__proto__' }],
      ['day 60 without days', { destinations: ['Tokyo'], day: 60 }],
    ] as Array<[string, Record<string, unknown>]>) {
      add(`day_plan ${label}`, 'day_plan', args);
    }

    // suggest_trip: months, budgets, party sizes, regions.
    for (const m of [0, 13, -1, 1.5, 'Oct', 'October', 'oct.', '13', '0', 'October ', 'constructor', '__proto__', '', repeat('x', 200), repeat('x', 201), '\u0000', {}]) {
      add(`suggest month=${JSON.stringify(m).slice(0, 30)}`, 'suggest_trip', { month: m });
    }
    for (const [k, v] of [['days', 0], ['days', 100], ['days', 3.5], ['budget', -1], ['budget', 1e308], ['travellers', 0], ['travellers', 100], ['travellers', 2.5], ['region', 'Mars'], ['region', '__proto__'], ['region', 'Japan\u0000'], ['interests', ['__proto__', 'constructor', 'hasOwnProperty']], ['interests', Array(41).fill('food')]] as Array<[string, unknown]>) {
      add(`suggest ${k}=${JSON.stringify(v).slice(0, 30)}`, 'suggest_trip', { month: 5, [k]: v });
    }

    // fit_budget: the budget as text in every shape.
    for (const v of ['$2,500', 'abc', '', '  ', '1e999', 'NaN', 'Infinity', '-5', 0, -5, 0.001, 1e308, '$', '∞', '__proto__', repeat('9', 30)]) {
      add(`fit_budget budgetUSD=${JSON.stringify(v)}`, 'fit_budget', { destinations: ['Tokyo'], days: 3, budgetUSD: v });
    }

    // optimize_order, collection, rail_options, compare_destinations, phrasebook, walking_tour, day_trips, nearby_sights.
    add('order 1 city', 'optimize_order', { cities: ['Lisbon'] });
    add('order 9 cities', 'optimize_order', { cities: ['Lisbon', 'Porto', 'Madrid', 'Paris', 'Rome', 'Berlin', 'Vienna', 'Prague', 'Athens'] });
    add('order start not in list', 'optimize_order', { cities: ['Lisbon', 'Porto'], start: 'Madrid' });
    add('order start proto', 'optimize_order', { cities: ['Lisbon', 'Porto'], start: '__proto__' });
    add('order unknown city', 'optimize_order', { cities: ['Lisbon', 'Atlantis'] });
    add('order blank text', 'optimize_order', { cities: '   ' });
    add('collection category bad', 'collection', { category: 'nonsense' });
    add('collection category proto', 'collection', { category: '__proto__' });
    add('collection interest bad', 'collection', { interest: 'nonsense' });
    add('collection interest ctor', 'collection', { interest: 'constructor' });
    add('collection unknown city', 'collection', { cities: ['Atlantis'] });
    add('collection 31 cities', 'collection', { cities: Array(31).fill('Tokyo') });
    add('collection control city', 'collection', { cities: ['Tokyo\u0000'] });
    add('collection free string', 'collection', { free: 'yes' });
    add('collection limit 0', 'collection', { limit: 0 });
    add('collection limit 1000', 'collection', { limit: 1000 });
    add('collection ok', 'collection', { cities: ['Tokyo'], free: true, limit: 1 });
    add('rail same city', 'rail_options', { from: 'London', to: 'London' });
    add('rail unknown', 'rail_options', { from: 'Atlantis', to: 'Paris' });
    add('rail proto', 'rail_options', { from: '__proto__', to: 'constructor' });
    add('rail limit 0', 'rail_options', { from: 'London', to: 'Paris', limit: 0 });
    add('rail control', 'rail_options', { from: 'London\u0000', to: 'Paris' });
    add('compare 1 destination', 'compare_destinations', { destinations: ['Tokyo'] });
    add('compare 5 destinations', 'compare_destinations', { destinations: ['Tokyo', 'Kyoto', 'Lisbon', 'Rome', 'Paris'] });
    add('compare duplicate', 'compare_destinations', { destinations: ['Tokyo', 'Tokyo'] });
    add('compare proto', 'compare_destinations', { destinations: ['__proto__', 'constructor'] });
    add('compare unknown', 'compare_destinations', { destinations: ['Tokyo', 'Atlantis'] });
    for (const d of ['', ' ', 'Atlantis', '__proto__', 'constructor', 'Japan', 'Switzerland', 'Tokyo\u0000', repeat('x', 201)]) {
      add(`phrasebook ${JSON.stringify(d).slice(0, 30)}`, 'phrasebook', { destination: d });
    }
    add('walk unknown', 'walking_tour', { city: 'Atlantis' });
    add('walk proto', 'walking_tour', { city: '__proto__' });
    add('walk control', 'walking_tour', { city: 'Rome\u0000' });
    add('walk hours 0', 'walking_tour', { city: 'Rome', hours: 0 });
    add('walk hours 100', 'walking_tour', { city: 'Rome', hours: 100 });
    add('daytrips unknown', 'day_trips', { city: 'Atlantis' });
    add('daytrips proto', 'day_trips', { city: '__proto__' });
    add('daytrips control', 'day_trips', { city: 'Florence\u0000' });
    add('daytrips maxHours 0', 'day_trips', { city: 'Florence', maxHours: 0 });
    add('daytrips maxHours 7', 'day_trips', { city: 'Florence', maxHours: 7 });
    add('nearby unknown', 'nearby_sights', { city: 'Atlantis' });
    add('nearby proto', 'nearby_sights', { city: '__proto__' });
    add('nearby radius 0', 'nearby_sights', { city: 'Florence', radiusKm: 0 });
    add('nearby radius 1e9', 'nearby_sights', { city: 'Florence', radiusKm: 1e9 });
    add('nearby limit 1000', 'nearby_sights', { city: 'Florence', limit: 1000 });

    // explore_destinations, best_months, starter_itineraries, get_destination.
    for (const [k, v] of [['month', 0], ['month', 13], ['month', '5'], ['region', 'mars'], ['limit', 0], ['limit', 100], ['maxDailyUSD', -1], ['maxDailyUSD', 1e308], ['fromCity', 'Atlantis'], ['fromCity', '__proto__'], ['fromCity', 'London\u0000'], ['style', 'x'], ['interests', Array(41).fill('food')]] as Array<[string, unknown]>) {
      add(`explore ${k}=${JSON.stringify(v).slice(0, 30)}`, 'explore_destinations', { [k]: v });
    }
    add('explore maxHours without fromCity', 'explore_destinations', { maxHours: 2 });
    add('explore fromCity maxHours 0', 'explore_destinations', { fromCity: 'London', maxHours: 0 });
    add('explore fromCity maxHours 100', 'explore_destinations', { fromCity: 'London', maxHours: 100 });
    add('best_months unknown', 'best_months', { cities: ['Atlantis'] });
    add('best_months proto', 'best_months', { cities: ['__proto__'] });
    add('best_months 13 cities', 'best_months', { cities: Array(13).fill('Tokyo') });
    add('best_months months empty', 'best_months', { cities: ['Tokyo'], months: [] });
    add('best_months months bad', 'best_months', { cities: ['Tokyo'], months: [0, 13] });
    add('best_months months duplicate', 'best_months', { cities: ['Tokyo'], months: [1, 1, 1] });
    add('best_months months 13', 'best_months', { cities: ['Tokyo'], months: Array(13).fill(1) });
    add('best_months days 0', 'best_months', { cities: ['Tokyo'], days: 0 });
    add('starter id unknown', 'starter_itineraries', { id: 'nope' });
    add('starter id proto', 'starter_itineraries', { id: '__proto__' });
    add('starter id ctor', 'starter_itineraries', { id: 'constructor' });
    add('starter region bad', 'starter_itineraries', { region: 'mars' });
    add('starter region proto', 'starter_itineraries', { region: '__proto__' });
    add('starter blank id', 'starter_itineraries', { id: '   ' });
    add('starter blank region', 'starter_itineraries', { region: '  ' });
    add('starter maxDays 0', 'starter_itineraries', { maxDays: 0 });
    add('starter maxDays 61', 'starter_itineraries', { maxDays: 61 });
    add('starter maxDays 1', 'starter_itineraries', { maxDays: 1 });
    add('starter id and region', 'starter_itineraries', { id: 'japan-first-trip', region: 'europe' });
    add('starter control id', 'starter_itineraries', { id: 'japan\u0000' });
    add('get_destination proto', 'get_destination', { name: '__proto__' });
    add('get_destination ctor', 'get_destination', { name: 'constructor' });
    add('get_destination control', 'get_destination', { name: 'Tokyo\u0000' });
    add('get_destination unknown', 'get_destination', { name: 'Atlantis' });
    add('get_destination blank', 'get_destination', { name: '   ' });

    // compare_trips: either side malformed.
    add('compare_trips A bad', 'compare_trips', { a: { destinations: ['Atlantis'] }, b: { destinations: ['Tokyo'] } });
    add('compare_trips B bad', 'compare_trips', { a: { destinations: ['Tokyo'] }, b: { destinations: [] } });
    add('compare_trips a null', 'compare_trips', { a: null, b: { destinations: ['Tokyo'] } });
    add('compare_trips b nested', 'compare_trips', { a: { destinations: ['Tokyo'] }, b: { destinations: [[[['Tokyo']]]] } });

    // split_costs: amounts, weights, paidBy, names, prototype keys.
    for (const [label, args] of [
      ['no total or categories', { travellers: ['Ana', 'Ben'] }],
      ['both total and categories', { total: 100, categories: [{ amount: 100 }], travellers: ['Ana'] }],
      ['total 0', { total: 0, travellers: ['Ana'] }],
      ['total negative', { total: -5, travellers: ['Ana'] }],
      ['total string bad', { total: 'abc', travellers: ['Ana'] }],
      ['total string huge', { total: '1e999', travellers: ['Ana'] }],
      ['total 1e308', { total: 1e308, travellers: ['Ana', 'Ben'] }],
      ['total 0.001', { total: 0.001, travellers: ['Ana', 'Ben'] }],
      ['total string formatted', { total: '$1,200.50', travellers: ['Ana', 'Ben'] }],
      ['total string fullwidth', { total: '１００', travellers: ['Ana', 'Ben'] }],
      ['travellers 0', { total: 100, travellers: 0 }],
      ['travellers 51', { total: 100, travellers: 51 }],
      ['travellers empty', { total: 100, travellers: [] }],
      ['travellers blank name', { total: 100, travellers: [''] }],
      ['travellers duplicate', { total: 100, travellers: ['Ana', 'ana'] }],
      ['travellers proto names', { total: 100, travellers: ['__proto__', 'constructor', 'toString'] }],
      ['travellers control', { total: 100, travellers: ['A\u0000', '\u202e'] }],
      ['shares proto key', { total: 100, travellers: ['Ana', 'Ben'], shares: parse('{"__proto__": 2, "Ana": 1}') }],
      ['shares ctor key', { total: 100, travellers: ['Ana', 'Ben'], shares: parse('{"constructor": 2}') }],
      ['shares unknown', { total: 100, travellers: ['Ana'], shares: { Zed: 5 } }],
      ['shares all zero', { total: 100, travellers: ['Ana'], shares: { Ana: 0 } }],
      ['shares negative', { total: 100, travellers: ['Ana'], shares: { Ana: -1 } }],
      ['shares huge', { total: 100, travellers: ['Ana', 'Ben'], shares: { Ana: 1e308, Ben: 1 } }],
      ['shares over max', { total: 100, travellers: ['Ana', 'Ben'], shares: { Ana: 1000001, Ben: 1 } }],
      ['shares string bad', { total: 100, travellers: ['Ana'], shares: { Ana: 'abc' } }],
      ['paidBy short', { total: 100, travellers: ['Ana', 'Ben'], paidBy: { Ana: 30 } }],
      ['paidBy proto key', { total: 100, travellers: ['Ana', 'Ben'], paidBy: parse('{"__proto__": 100}') }],
      ['paidBy negative', { total: 100, travellers: ['Ana', 'Ben'], paidBy: { Ana: -100, Ben: 200 } }],
      ['categories bad amount', { categories: [{ amount: 'x' }], travellers: ['Ana'] }],
      ['categories 25', { categories: Array(25).fill({ amount: 1 }), travellers: ['Ana'] }],
      ['categories proto name', { categories: [{ name: '__proto__', amount: 10 }], travellers: ['Ana'] }],
      ['categories control', { categories: [{ name: 'A\u0000', amount: 10 }], travellers: ['A\u0000'] }],
      ['shares as list', { total: 100, travellers: ['Ana'], shares: [1] }],
      ['names text blank', { total: 100, travellers: '   ' }],
      ['names text and', { total: 100, travellers: ' and ' }],
    ] as Array<[string, Record<string, unknown>]>) {
      add(`split ${label}`, 'split_costs', args);
    }

    await withLogs(async (logged) => {
      for (const [label, name, args] of cases) {
        const o = await probe(client, name, args, logged);
        assertClean(label, o);
        assert.ok(o.kind === 'ok' || o.kind === 'error', `${label}: unexpected ${o.kind}`);
      }
      assert.deepEqual(logged, []);
      // Nothing leaked onto Object.prototype or any built-in through the prototype-named keys above.
      assert.deepEqual(Object.keys(Object.prototype), []);
      assert.equal(({} as Record<string, unknown>).polluted, undefined);
      assert.equal(({} as Record<string, unknown>).a, undefined);
      assert.equal(([] as unknown as Record<string, unknown>).polluted, undefined);
    });
  } finally {
    await close();
  }
});

test('import_trip: hostile trip files come back as PlanError results, including re-signed files and deep nesting', async () => {
  const { client, close } = await connect();
  try {
    const { text: validText, file } = await validTripFile(client);
    const copy = (): TripFile => structuredClone(file);
    const cases: Array<[string, string]> = [];
    const add = (label: string, text: string): void => {
      cases.push([label, text]);
    };
    const tampered = (label: string, fn: (f: TripFile) => void): void => {
      const f = copy();
      fn(f);
      add(`${label} (checksum now wrong)`, JSON.stringify(f));
    };
    const signed = (label: string, fn: (f: TripFile) => void): void => {
      const f = copy();
      fn(f);
      add(`${label} (re-signed)`, resigned(f));
    };

    // Not a usable file at all.
    for (const [label, text] of [
      ['empty', ''], ['whitespace', '   \n\t '], ['null', 'null'], ['list', '[]'], ['number', '42'], ['string', '"hello"'],
      ['true', 'true'], ['truncated json', '{'], ['trailing text', `${validText}x`], ['json array of objects', '[{}]'],
      ['deep array', nestArrays(5000)], ['deep object', `{"a":${nestObjects(3000)}}`],
      ['megabyte', repeat('a', 1024 * 1024)], ['too many bytes', ' '.repeat(TRIP_FILE_MAX_BYTES + 1 - Buffer.byteLength(validText)) + validText],
      ['multi-byte over', '😀'.repeat(40_000)],
    ] as Array<[string, string]>) {
      add(label, text);
    }
    add('BOM + valid', `\ufeff${validText}`);
    add('BOM + whitespace + valid', `\ufeff  \n${validText}`);
    add('exactly at the byte limit', ' '.repeat(TRIP_FILE_MAX_BYTES - Buffer.byteLength(validText)) + validText);

    // Root shape.
    add('proto at root', `{"__proto__":{"polluted":true},${validText.slice(1)}`);
    add('constructor at root', JSON.stringify({ ...file, constructor: 1 }));
    tampered('unknown root key', (f) => { (f as unknown as Record<string, unknown>).extra = 1; });
    tampered('missing checksum', (f) => { delete (f as Partial<TripFile>).checksum; });
    tampered('bad format', (f) => { (f as { format: string }).format = 'tripcanvas-trip2'; });
    tampered('version 2', (f) => { (f as { version: number }).version = 2; });
    tampered('version as text', (f) => { (f as unknown as { version: string }).version = '1'; });
    tampered('checksum uppercase', (f) => { f.checksum = f.checksum.toUpperCase(); });
    tampered('checksum not sha256', (f) => { f.checksum = 'md5:abc'; });
    tampered('checksum zeros', (f) => { f.checksum = `sha256:${'0'.repeat(64)}`; });
    tampered('checksum with newline', (f) => { f.checksum = `${f.checksum}\n`; });
    tampered('request value changed', (f) => { (f.request as { days?: number }).days = 3; });
    tampered('summary value changed', (f) => { (f.summary as TripFileSummary).totalCostUSD += 1; });

    // Request values out of range or of the wrong type, re-signed so the field checks run.
    const req = (label: string, fn: (r: Record<string, unknown>) => void): void => signed(`request ${label}`, (f) => fn(f.request as unknown as Record<string, unknown>));
    signed('request is null', (f) => { (f as unknown as { request: unknown }).request = null; });
    signed('request is a list', (f) => { (f as unknown as { request: unknown }).request = []; });
    req('empty destinations', (r) => { r.destinations = []; });
    req('13 destinations', (r) => { r.destinations = Array(13).fill('Tokyo'); });
    req('destination too long', (r) => { r.destinations = ['T'.repeat(201)]; });
    req('destinations text empty', (r) => { r.destinations = ''; });
    req('destinations text too long', (r) => { r.destinations = 'Tokyo '.repeat(400); });
    req('destination object bad days', (r) => { r.destinations = [{ query: 'Tokyo', days: 0 }]; });
    req('destination object unknown key', (r) => { r.destinations = [{ query: 'Tokyo', extra: 1 }]; });
    req('destination object missing query', (r) => { r.destinations = [{ days: 2 }]; });
    req('days 0', (r) => { r.days = 0; });
    req('days 61', (r) => { r.days = 61; });
    req('days fractional', (r) => { r.days = 2.5; });
    req('days as text', (r) => { r.days = '2'; });
    req('travellers 0', (r) => { r.travellers = 0; });
    req('travellers 7', (r) => { r.travellers = 7; });
    req('travelers 13', (r) => { r.travelers = 13; });
    req('style bad', (r) => { r.style = 'ultra'; });
    req('pace bad', (r) => { r.pace = 'fast'; });
    req('travelMode bad', (r) => { r.travelMode = 'plane'; });
    req('budget negative', (r) => { r.budgetUSD = -1; });
    req('budget zero', (r) => { r.budgetUSD = 0; });
    req('budget text', (r) => { r.budgetUSD = '2000'; });
    req('month 13', (r) => { r.month = 13; });
    req('month 0', (r) => { r.month = 0; });
    req('startDate too long', (r) => { r.startDate = '2'.repeat(201); });
    req('optimizeRoute not boolean', (r) => { r.optimizeRoute = 'yes'; });
    req('returnToStart not boolean', (r) => { r.returnToStart = 1; });
    req('interests text too long', (r) => { r.interests = 'food '.repeat(500); });
    req('interests 41', (r) => { r.interests = Array(41).fill('x'); });
    req('interest too long', (r) => { r.interests = ['f'.repeat(201)]; });
    req('interests number', (r) => { r.interests = 5; });
    req('excludePois 201', (r) => { r.excludePois = Array(201).fill('x'); });
    req('mustSee 13', (r) => { r.mustSee = Array(13).fill('x'); });
    req('avoid 25', (r) => { r.avoid = Array(25).fill('x'); });
    req('avoid not a list', (r) => { r.avoid = 'Colosseum'; });
    req('avoid number item', (r) => { r.avoid = [1]; });
    req('order not a list', (r) => { r.order = {}; });
    req('order 13 cities', (r) => { r.order = Array(13).fill({ city: 'tokyo', days: [] }); });
    req('order entry not an object', (r) => { r.order = ['tokyo']; });
    req('order entry unknown key', (r) => { r.order = [{ city: 'tokyo', days: [], extra: 1 }]; });
    req('order entry missing days', (r) => { r.order = [{ city: 'tokyo' }]; });
    req('order 61 days', (r) => { r.order = [{ city: 'tokyo', days: Array(61).fill([]) }]; });
    req('order day not a list', (r) => { r.order = [{ city: 'tokyo', days: ['x'] }]; });
    req('order 25 stops in a day', (r) => { r.order = [{ city: 'tokyo', days: [Array(25).fill('x')] }]; });
    req('order 201 sight ids in all', (r) => { r.order = [{ city: 'tokyo', days: [Array(24).fill('x'), Array(24).fill('x'), Array(24).fill('x'), Array(24).fill('x'), Array(24).fill('x'), Array(24).fill('x'), Array(24).fill('x'), Array(24).fill('x'), Array(24).fill('x')] }]; });
    req('order sight id too long', (r) => { r.order = [{ city: 'tokyo', days: [['x'.repeat(201)]] }]; });
    req('currency four letters', (r) => { r.currency = 'EURO'; });
    req('currency number', (r) => { r.currency = 978; });
    req('unknown key', (r) => { r.extra = 1; });
    req('proto key', (r) => { Object.defineProperty(r, '__proto__', { value: 1, enumerable: true, configurable: true, writable: true }); });
    req('constructor key', (r) => { Object.defineProperty(r, 'constructor', { value: 1, enumerable: true, configurable: true, writable: true }); });
    req('destinations deep', (r) => { r.destinations = JSON.parse(nestArrays(SIGNED_DEEP)); });
    req('interests deep', (r) => { r.interests = JSON.parse(nestArrays(SIGNED_DEEP)); });
    req('order deep', (r) => { r.order = JSON.parse(nestArrays(SIGNED_DEEP)); });
    signed('request nested deep object', (f) => { (f as unknown as { request: unknown }).request = JSON.parse(nestObjects(SIGNED_DEEP)); });
    signed('request deep inside', (f) => { (f.request as unknown as Record<string, unknown>).interests = JSON.parse(nestArrays(SIGNED_DEEP)); });
    signed('summary deep inside', (f) => { (f.summary as unknown as Record<string, unknown>).cities = JSON.parse(nestArrays(SIGNED_DEEP)); });

    // Summary values out of range or inconsistent, re-signed.
    const sum = (label: string, fn: (s: Record<string, unknown>) => void): void => signed(`summary ${label}`, (f) => fn(f.summary as unknown as Record<string, unknown>));
    signed('summary is null', (f) => { (f as unknown as { summary: unknown }).summary = null; });
    signed('summary is a list', (f) => { (f as unknown as { summary: unknown }).summary = []; });
    sum('unknown key', (s) => { s.extra = 1; });
    sum('missing title', (s) => { delete s.title; });
    sum('title empty', (s) => { s.title = ''; });
    sum('title too long', (s) => { s.title = 'x'.repeat(201); });
    sum('totalDays 0', (s) => { s.totalDays = 0; });
    sum('totalDays 61', (s) => { s.totalDays = 61; });
    sum('totalDays disagrees with days list', (s) => { s.totalDays = 3; });
    sum('cities add up wrong', (s) => { (s.cities as Array<{ days: number }>)[0].days = 99; });
    sum('travelers 13', (s) => { s.travelers = 13; });
    sum('pace bad', (s) => { s.pace = 'fast'; });
    sum('budgetTier bad', (s) => { s.budgetTier = 'ultra'; });
    sum('startDate not a date', (s) => { s.startDate = '2027-02-30'; });
    sum('endDate not a date', (s) => { s.endDate = '2027-13-01'; });
    sum('startDate not text', (s) => { s.startDate = 20270405; });
    sum('totalCostUSD negative', (s) => { s.totalCostUSD = -1; });
    sum('totalCostUSD text', (s) => { s.totalCostUSD = '100'; });
    sum('cities empty', (s) => { s.cities = []; });
    sum('cities 13', (s) => { s.cities = Array(13).fill({ id: 'tokyo', name: 'Tokyo', country: 'Japan', days: 1 }); });
    sum('city not an object', (s) => { s.cities = ['tokyo']; });
    sum('city unknown key', (s) => { (s.cities as Array<Record<string, unknown>>)[0].extra = 1; });
    sum('city missing name', (s) => { delete (s.cities as Array<Record<string, unknown>>)[0].name; });
    sum('city id empty', (s) => { (s.cities as Array<Record<string, unknown>>)[0].id = ''; });
    sum('city days 0', (s) => { (s.cities as Array<Record<string, unknown>>)[0].days = 0; });
    sum('days list shorter than totalDays', (s) => { (s.days as unknown[]).pop(); });
    sum('day not an object', (s) => { (s.days as unknown[])[0] = 'day 1'; });
    sum('day unknown key', (s) => { (s.days as Array<Record<string, unknown>>)[0].extra = 1; });
    sum('day numbered wrong', (s) => { (s.days as Array<Record<string, unknown>>)[0].day = 2; });
    sum('day date not a date', (s) => { (s.days as Array<Record<string, unknown>>)[0].date = '2027-02-30'; });
    sum('day city empty', (s) => { (s.days as Array<Record<string, unknown>>)[0].city = ''; });
    sum('day stops 25', (s) => { (s.days as Array<Record<string, unknown>>)[0].stops = 25; });
    sum('day stops negative', (s) => { (s.days as Array<Record<string, unknown>>)[0].stops = -1; });
    sum('day stops text', (s) => { (s.days as Array<Record<string, unknown>>)[0].stops = '3'; });

    // Re-signed files the planner refuses with its own PlanError.
    signed('unknown city', (f) => { (f.request as unknown as Record<string, unknown>).destinations = ['Atlantis']; });
    signed('unknown must-see', (f) => { (f.request as unknown as Record<string, unknown>).mustSee = ['Atlantis Lost City']; });
    signed('must-see also avoided', (f) => {
      const r = f.request as unknown as Record<string, unknown>;
      r.mustSee = ['Senso-ji'];
      r.avoid = ['Senso-ji'];
    });
    signed('avoid everything', (f) => { (f.request as unknown as Record<string, unknown>).avoid = ['Tokyo']; });
    signed('avoid unknown', (f) => { (f.request as unknown as Record<string, unknown>).avoid = ['Atlantis Lost City']; });
    signed('control characters in city', (f) => { (f.request as unknown as Record<string, unknown>).destinations = ['At\u0000lantis\u202e']; });
    signed('huge destination text', (f) => { (f.request as unknown as Record<string, unknown>).destinations = 'x'.repeat(100_000); });

    await withLogs(async (logged) => {
      for (const [label, text] of cases) {
        const o = await probe(client, 'import_trip', { file: text }, logged);
        assertClean(`import ${label}`, o);
        if (o.kind === 'ok') {
          // Only the two boundary files (valid plus BOM / padding) may succeed.
          assert.match(label, /^(BOM|exactly at the byte limit)/, `import ${label}: unexpectedly imported`);
        } else {
          assert.equal(o.kind, 'error', `import ${label}: expected an error result, got ${o.kind}`);
          assert.ok(o.text.length < 700, `import ${label}: error text is ${o.text.length} characters`);
        }
      }
      assert.deepEqual(logged, []);
    });

    // Deep nesting is refused by name (a PlanError), never a stack overflow, at the engine and the tool.
    for (const [where, f] of [
      ['request.destinations', { ...file, request: { ...file.request, destinations: JSON.parse(nestArrays(SIGNED_DEEP)) } }],
      ['request.interests', { ...file, request: { ...file.request, interests: JSON.parse(nestArrays(SIGNED_DEEP)) } }],
      ['request', { ...file, request: JSON.parse(nestObjects(SIGNED_DEEP)) }],
      ['summary.cities', { ...file, summary: { ...file.summary, cities: JSON.parse(nestArrays(SIGNED_DEEP)) } }],
    ] as Array<[string, { format: unknown; version: unknown; request: unknown; summary: unknown }]>) {
      const text = resigned(f);
      assert.throws(() => importTripFile(text), (e: unknown) => e instanceof PlanError && /nested too deeply/i.test((e as Error).message), where);
    }
    const ok = importTripFile(validText);
    assert.equal(ok.imported.bytes, Buffer.byteLength(validText));
    // The limit leaves room for the deepest legal request (root, request, order, entry, days, day).
    const maxDepth = (tripfile as Record<string, unknown>).TRIP_FILE_MAX_DEPTH;
    assert.equal(maxDepth, 16, 'tripfile.ts exports TRIP_FILE_MAX_DEPTH = 16');
    const deepLegal = (await client.callTool({
      name: 'export_trip',
      arguments: { destinations: ['Tokyo'], days: 2, order: [{ city: 'tokyo', days: [['tokyo-sensoji']] }], format: 'json' },
    })) as ToolResult;
    assert.ok(!deepLegal.isError, deepLegal.content[0].text);
    assert.equal(importTripFile(deepLegal.content[0].text).trip.days.length, 2);
    const limit = maxDepth as number;
    // The root object is level 1 and the summary value level 2, so limit - 1 nested arrays reach
    // exactly the limit: that file is refused for its summary, not for being too deep.
    const atLimit = JSON.stringify({ format: 'tripcanvas-trip', version: 1, request: { destinations: ['Tokyo'] }, summary: JSON.parse(nestArrays(limit - 1)), checksum: `sha256:${'0'.repeat(64)}` });
    assert.throws(() => importTripFile(atLimit), (e: unknown) => e instanceof PlanError && !/nested too deeply/i.test((e as Error).message));
    const overLimit = JSON.stringify({ format: 'tripcanvas-trip', version: 1, request: { destinations: ['Tokyo'] }, summary: JSON.parse(nestArrays(limit)), checksum: `sha256:${'0'.repeat(64)}` });
    assert.throws(() => importTripFile(overLimit), (e: unknown) => e instanceof PlanError && /nested too deeply/i.test((e as Error).message));
  } finally {
    await close();
  }
});

test('find_sight refuses a query with no letters or digits instead of matching every sight', async () => {
  const { client, close } = await connect();
  try {
    await withLogs(async (logged) => {
      for (const q of ['%', '.*', '...', '!!!', '—', '?', ' - ', '😀', '\u0000\u202e', '___']) {
        const o = await probe(client, 'find_sight', { query: q }, logged);
        assertClean(`find_sight ${JSON.stringify(q)}`, o);
        assert.equal(o.kind, 'error', `find_sight ${JSON.stringify(q)}: matched something instead of asking for a sight name`);
        assert.equal(o.text, 'Give a sight name or id to search for, for example Louvre.');
      }
      // Punctuation around real letters still searches: "louvre!" finds the Louvre.
      const ok = await probe(client, 'find_sight', { query: 'louvre!' }, logged);
      assert.equal(ok.kind, 'ok');
      assert.match(ok.text, /Louvre Museum \(paris-louvre\)/);
      assert.deepEqual(logged, []);
    });
    // The engine itself refuses them as PlanErrors.
    for (const q of ['%', '...', '😀']) {
      assert.throws(() => findSight({ query: q }), (e: unknown) => e instanceof PlanError && /Give a sight name or id/.test((e as Error).message));
    }
  } finally {
    await close();
  }
});

test('prompts and resources answer unknown names cleanly, and non-text prompt arguments are refused', async () => {
  const { client, close } = await connect();
  try {
    const prompts = await client.listPrompts();
    assert.deepEqual(prompts.prompts.map((p) => p.name), ['plan-a-trip', 'where-to-go', 'starter-trip']);
    for (const name of ['plan-a-trip', 'where-to-go', 'starter-trip']) {
      await assert.rejects(() => client.getPrompt({ name: `${name}-nope`, arguments: {} }), (e: { code?: number }) => e.code === -32602);
    }
    // Missing required prompt argument and non-text prompt arguments are refused, never a crash.
    await assert.rejects(() => client.getPrompt({ name: 'plan-a-trip', arguments: {} }), (e: { code?: number }) => e.code === -32602);
    await assert.rejects(
      () => client.getPrompt({ name: 'plan-a-trip', arguments: { destinations: 123 as unknown as string } }),
      (e: { code?: number }) => e.code === -32602 || e.code === -32603,
    );
    const ok = await client.getPrompt({ name: 'plan-a-trip', arguments: { destinations: 'Tokyo' } });
    assert.equal(ok.messages.length, 1);
    await assert.rejects(() => client.readResource({ uri: 'ui://tripcanvas/nope' }), (e: { code?: number }) => e.code === -32602);
    const view = await client.readResource({ uri: 'ui://tripcanvas/view.html' });
    assert.equal(view.contents.length, 1);
    // Unknown tool: a clean protocol error naming it.
    await assert.rejects(() => client.callTool({ name: 'plan_trip2', arguments: {} }), (e: { code?: number }) => e.code === -32602);
  } finally {
    await close();
  }
});
