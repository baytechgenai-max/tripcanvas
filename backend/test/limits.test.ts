// Input size limits (round 4): every tool's input schema caps its strings and lists. Oversized
// input gets a tool error naming the field and the limit; everything a real request sends (and everything the view re-sends) passes.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { createServer, INPUT_LIMITS as L } from '../src/server.js';
import { allDestinations } from '../src/data.js';

async function connect() {
  const [a, b] = InMemoryTransport.createLinkedPair();
  const server = createServer();
  const client = new Client({ name: 'limits-test', version: '0' });
  await Promise.all([server.connect(a), client.connect(b)]);
  // `ms` is CPU time of this process (client and in-memory server together), not wall-clock: under
  // load the wall-clock bounds flaked while the work itself had not changed.
  const call = async (name: string, args: Record<string, unknown>) => {
    const t0 = process.cpuUsage();
    const r = (await client.callTool({ name, arguments: args })) as { isError?: boolean; content: { text: string }[] };
    const d = process.cpuUsage(t0);
    return { ...r, text: r.content[0]?.text ?? '', ms: (d.user + d.system) / 1000 };
  };
  return { call, close: () => client.close() };
}

const long = (n: number) => 'x'.repeat(n);
const many = (n: number, s = 'food') => Array.from({ length: n }, (_, i) => `${s}${i}`);

test('oversized input is refused at validation, naming the field and the limit', async () => {
  const { call, close } = await connect();
  const cases: [string, Record<string, unknown>, RegExp][] = [
    ['plan_trip', { destinations: long(L.text + 1) }, /destinations: at most 2000 characters/],
    ['plan_trip', { destinations: [long(L.name + 1)] }, /destinations\.0: at most 200 characters/],
    ['plan_trip', { destinations: ['Rome', { query: long(L.name + 1) }] }, /destinations\.1\.query: at most 200 characters/],
    ['plan_trip', { destinations: many(L.cities + 1, 'Rome') }, /destinations: at most 12 items/],
    ['plan_trip', { destinations: ['Rome'], interests: many(L.interests + 1) }, /interests: at most 40 items/],
    ['plan_trip', { destinations: ['Rome'], interests: long(L.text + 1) }, /interests: at most 2000 characters/],
    ['plan_trip', { destinations: ['Rome'], interests: ['food', long(L.name + 1)] }, /interests\.1: at most 200 characters/],
    ['plan_trip', { destinations: ['Rome'], excludePois: many(L.excludePois + 1) }, /excludePois: at most 200 items/],
    ['plan_trip', { destinations: ['Rome'], excludePois: [long(L.name + 1)] }, /excludePois\.0: at most 200 characters/],
    ['plan_trip', { destinations: ['Rome'], startDate: long(L.name + 1) }, /startDate: at most 200 characters/],
    ['plan_trip', { destinations: ['Rome'], days: 61 }, /days: Too big: expected number to be <=60/],
    ['export_trip', { destinations: ['Rome'], format: 'markdown', interests: many(L.interests + 1) }, /interests: at most 40 items/],
    ['explore_destinations', { interests: many(L.interests + 1) }, /interests: at most 40 items/],
    ['explore_destinations', { interests: long(L.text + 1) }, /interests: at most 2000 characters/],
    ['get_destination', { name: long(L.name + 1) }, /name: at most 200 characters/],
  ];
  for (const [name, args, want] of cases) {
    const r = await call(name, args);
    assert.equal(r.isError, true, `${name} ${JSON.stringify(args).slice(0, 80)} should be refused`);
    assert.match(r.text, /^Input validation error: Invalid arguments for tool /, r.text);
    assert.match(r.text, want, r.text);
    assert.ok(r.text.length < 400, `${name}: the error should not echo the input (${r.text.length} chars)`);
  }
  await close();
});

test("round 3's floods fail fast at validation", async () => {
  const { call, close } = await connect();
  // The smoke test's old flood: 3000 unknown interests of 200+ characters with NUL and U+202E.
  const flood = Array.from({ length: 3000 }, (_, i) => `nope${i}${long(200)}\u0000‮`);
  for (const [name, args] of [
    ['plan_trip', { destinations: ['Lisbon'], interests: flood }],
    ['explore_destinations', { interests: flood }],
    ['export_trip', { destinations: ['Lisbon'], interests: flood, format: 'ics', startDate: '2027-05-01' }],
  ] as const) {
    const r = await call(name, args);
    assert.equal(r.isError, true, name);
    assert.match(r.text, /interests: at most 40 items/, r.text);
    assert.doesNotMatch(r.text, /[\u0000‮]|nope/, `${name}: the input was echoed`);
  }
  // Long lists are refused on their length, before their items are read; deep nesting on its type.
  const deep: unknown[] = [];
  let at = deep;
  for (let i = 0; i < 5000; i++) at.push((at = []));
  for (const [args, want] of [
    [{ destinations: ['Rome'], excludePois: many(200_000) }, /excludePois: at most 200 items/],
    [{ destinations: Array.from({ length: 50_000 }, () => ({ query: 'Rome', days: 1 })) }, /destinations: at most 12 items/],
    [{ destinations: deep }, /destinations: Invalid input/],
  ] as const) {
    const r = await call('plan_trip', args);
    assert.equal(r.isError, true);
    assert.match(r.text, want, r.text);
    assert.ok(r.ms < 200, `refused in ${r.ms.toFixed(1)} ms of CPU`);
  }
  // Megabyte strings are refused on their length, not read.
  const big = await call('plan_trip', { destinations: long(5_000_000) });
  assert.equal(big.isError, true);
  assert.match(big.text, /destinations: at most 2000 characters/);
  assert.ok(big.ms < 500, `5 MB string refused in ${big.ms.toFixed(1)} ms of CPU`);
  await close();
});

test('real requests sit well inside the limits', async () => {
  const { call, close } = await connect();
  const dests = allDestinations();
  // Every name and sight id in the dataset is far below the per-string limit.
  assert.ok(Math.max(...dests.map((d) => d.name.length)) * 4 < L.name);
  assert.ok(Math.max(...dests.flatMap((d) => d.pois.map((p) => p.id.length))) * 4 < L.name);
  assert.ok(Math.max(...dests.map((d) => d.pois.length)) * L.cities <= L.excludePois);

  // Right at every limit: accepted, and the engine's own handling still applies.
  const atLimit = await call('plan_trip', {
    destinations: ['Rome', { query: `Florence${' '.repeat(L.name - 8)}`, days: 2 }],
    interests: many(L.interests),
    excludePois: [...dests.find((d) => d.id === 'rome')!.pois.map((p) => p.id).slice(0, 2), ...many(L.excludePois - 2)],
    startDate: '2027-05-01',
  });
  assert.ok(!atLimit.isError, atLimit.text);
  assert.match(atLimit.text, /Only the first 24 interests were read; 16 more were left out\./);

  const text = await call('plan_trip', { destinations: `Tokyo, Kyoto and Osaka${' '.repeat(L.text - 22)}`, interests: long(L.text) });
  assert.ok(!text.isError, text.text);

  // The whole dataset as one text list: the largest legitimate free-text destinations.
  const tour = dests.slice(0, L.cities).map((d) => d.name).join(', ');
  assert.ok(tour.length < L.text / 5);
  const tourR = await call('plan_trip', { destinations: tour, days: 60 });
  assert.ok(!tourR.isError, tourR.text);

  // What the view sends back on a re-plan or an export (the trip's own request) passes.
  const plan = (await call('plan_trip', { destinations: ['Tokyo', 'Kyoto'], days: 6, interests: many(30) })) as unknown as {
    structuredContent: { request: Record<string, unknown> };
  };
  const again = await call('export_trip', { ...plan.structuredContent.request, format: 'markdown' });
  assert.ok(!again.isError, again.text);
  await close();
});

test('the limits are published in the tool schemas', async () => {
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'limits-test', version: '0' });
  await Promise.all([createServer().connect(a), client.connect(b)]);
  const { tools } = await client.listTools();
  const plan = JSON.stringify(tools.find((t) => t.name === 'plan_trip')!.inputSchema);
  for (const s of ['"maxLength":200', '"maxLength":2000', '"maxItems":12', '"maxItems":40', '"maxItems":200']) {
    assert.ok(plan.includes(s), `plan_trip schema lacks ${s}`);
  }
  for (const t of tools) {
    const json = JSON.stringify(t.inputSchema);
    // Every string and array in every tool's input has a bound.
    const strings = json.match(/"type":"string"(?!,"enum")[^}]*/g) ?? [];
    for (const s of strings) assert.match(s, /maxLength/, `${t.name}: unbounded string ${s}`);
  }
  await client.close();
});
