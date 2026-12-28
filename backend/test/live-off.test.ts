// Live adapters off = TripCanvas as it was (round 10). The weather and exchange-rate adapters
// (backend/src/live/) are off unless switched on, and with them off every tool, prompt and resource
// answers byte for byte what it did before they existed. The snapshot was recorded from main at
// 58a296d, before the adapters landed; it changes only when the dataset or the tools change on
// purpose (refreshed 2026-12-21 for the 20 new cities: the city list, the data note and the
// explore rankings changed, no plan did; refreshed 2026-12-22 for the travelMode description, which
// now says a short hop goes by train too: no answer changed; refreshed 2026-12-23 for the three
// India rail links: only the rail link counts and the data note changed, no plan did; refreshed again
// for the five Morocco rail links, and again for the five Vietnam rail links: each time only the
// counts and the data note changed, no plan did; refreshed once more for the five Europe rail links
// (Berlin-Vienna, Frankfurt-Vienna, Berlin-Budapest, Florence-Naples, Seville-Valencia), and for the
// three new cities (Port Moresby, Apia, Antananarivo): the covered-cities list, the data note,
// dataQuality and the explore counts changed, no plan did; again for the five r27 rail links
// (Tokyo-Hiroshima, Kyoto-Hiroshima, Milan-Naples, Venice-Naples, Berlin-Paris): only the counts and
// the data note changed, no plan did; and again for the five r28 rail links (Berlin-Copenhagen,
// Berlin-Basel, Berlin-Bern, Copenhagen-Prague, Hamburg-Prague): only the counts and the data note
// changed, no plan did; and again for round 30's explore reach fields (fromCity, maxHours): only the
// explore tool's description and input schema changed, no answer did). Refresh it then with:
// changed, no plan did; and again for the r30 party size (`travellers`): only the two tool schemas
// changed, no answer did; and again for r31's `mustSee`: only the two tool schemas and the
// plan_trip description changed, no answer did). Refresh it then with:
// changed, no answer did; and again for round 31's `compare_trips` tool: only the tools list gained
// that one tool, no answer did; and again for r32's `avoid`: only the tool schemas (plan_trip,
// export_trip and compare_trips, which shares planInput) and the plan_trip description changed, no
// answer did). Refresh it then with:
// that one tool, no answer did; and again for round 32's `returnToStart`: only the tool schemas
// (plan_trip, export_trip and both sides of compare_trips) and the plan_trip description changed,
// no answer did). Refresh it then with:
// explore tool's description and input schema changed, no answer did; and again for the r30 party
// size (`travellers`): only the two tool schemas changed, no answer did; and again for r31's
// `mustSee`: only the two tool schemas and the plan_trip description changed, no answer did; and
// again for round 31's `compare_trips` tool: only the tools list gained that one tool, no answer
// did; and again for round 32's `day_trips` tool: only the tools list gained that one tool, no
// answer did; and again for round 33's `find_sight` tool: only the tools list gained that one
// tool, no answer did; and again for round 33's `packing_list` tool: only the tools list gained
// that one tool, no answer did; and again for round 34's `budget_breakdown` tool: only the tools
// list gained that one tool, no answer did; and again for round 35's `nearby_sights` tool: only
// the tools list gained that one tool, no answer did). Refresh it then with:
//   UPDATE_SNAPSHOTS=1 node --import tsx --test backend/test/live-off.test.ts
// and check in the diff that nothing live leaked in. Refreshed again for round 35's CSV export
// format: only the export_trip description and its format enum changed, no answer did. Refreshed
// for round 37: only the suggest_trip tool gained its view pointer (_meta.ui), no answer did.
// Refreshed for round 38: compare_trips gained its view pointer and description; export_trip gained the html
// format; check_trip, optimize_order and collection were added to the tools list. No recorded answer changed.
// Refreshed for round 39: rail_options was added to the tools list. No recorded answer changed.
// Refreshed for round 39: compare_destinations was added to the tools list; no recorded answer changed.
// Refreshed for round 39: walking_tour was added to the tools list. No recorded answer changed.
// Refreshed for round 39: split_costs was added to the tools list. No recorded answer changed.
// Refreshed for round 39: only the phrasebook tool joined the tools list; no recorded answer changed.
// Refreshed for round 40: only the day_plan tool joined the tools list; no recorded answer changed.
// Refreshed for round 47: only the plan_gaps tool joined the tools list; no recorded answer changed.
// Refreshed for round 47: only the starter_itineraries tool and the starter-trip prompt joined the tools and prompts lists; no recorded answer changed.
// Refreshed for round 48: only the import_trip tool joined the tools list and the export_trip description and format enum gained its json format; no recorded answer changed.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { createServer } from '../src/server.js';

const SNAPSHOT = join(dirname(fileURLToPath(import.meta.url)), 'snapshots', 'live-off.json');

/** The calls recorded: every tool, with and without dates, money limits, trains, an export, an error. */
export const CALLS: Array<[string, Record<string, unknown>]> = [
  ['plan_trip', { destinations: ['Tokyo', 'Kyoto'], days: 6, startDate: '2027-04-12', interests: ['food'] }],
  ['plan_trip', { destinations: 'Lisbon and Porto', month: 5, travelers: 3, budgetUSD: 2500 }],
  ['plan_trip', { destinations: ['Paris', 'London', 'Edinburgh'], days: 9, travelMode: 'train', startDate: '2027-06-01', style: 'luxury' }],
  ['plan_trip', { destinations: ['Hanoi'], pace: 'packed' }],
  ['plan_trip', { destinations: ['Atlantis'] }],
  ['explore_destinations', { month: 10, interests: ['food', 'history'], limit: 5 }],
  ['explore_destinations', { region: 'europe', maxDailyUSD: 150 }],
  ['get_destination', { name: 'Lisbon' }],
  ['export_trip', { destinations: ['Rome'], days: 3, startDate: '2027-05-03', format: 'markdown' }],
  ['export_trip', { destinations: ['Rome'], days: 3, startDate: '2027-05-03', format: 'ics' }],
];

/** Everything a client sees, except the built view's HTML (which changes with every view edit). */
export async function record(server = createServer()): Promise<Record<string, unknown>> {
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'live-off-test', version: '0' });
  await Promise.all([server.connect(a), client.connect(b)]);
  try {
    const out: Record<string, unknown> = {};
    out.tools = await client.listTools();
    out.prompts = await client.listPrompts();
    out.resources = await client.listResources();
    const read = await client.readResource({ uri: 'ui://tripcanvas/view.html' });
    out.resourceMeta = read.contents.map((c) => Object.fromEntries(Object.entries(c).filter(([k]) => k !== 'text')));
    out.calls = [];
    for (const [name, args] of CALLS) {
      (out.calls as unknown[]).push({ name, args, result: await client.callTool({ name, arguments: args }) });
    }
    return out;
  } finally {
    await client.close();
  }
}

test('with the live adapters off, every answer is byte-identical to the snapshot from before they existed', async () => {
  // And no call reaches the network: any fetch would fail the test.
  const real = globalThis.fetch;
  let fetched = 0;
  globalThis.fetch = (async () => {
    fetched++;
    throw new Error('the offline server tried to reach the network');
  }) as typeof fetch;
  let now: string;
  try {
    now = JSON.stringify(await record(), null, 1);
  } finally {
    globalThis.fetch = real;
  }
  assert.equal(fetched, 0, 'no network call with the adapters off');
  if (process.env.UPDATE_SNAPSHOTS === '1' || !existsSync(SNAPSHOT)) {
    writeFileSync(SNAPSHOT, `${now}\n`);
    return;
  }
  const was = readFileSync(SNAPSHOT, 'utf8').replace(/\r\n/g, '\n').trimEnd();
  if (now !== was) {
    // Point at the first difference rather than printing two large documents.
    let i = 0;
    while (i < now.length && now[i] === was[i]) i++;
    assert.fail(`output changed at character ${i}:\n  was: ${JSON.stringify(was.slice(Math.max(0, i - 80), i + 80))}\n  now: ${JSON.stringify(now.slice(Math.max(0, i - 80), i + 80))}`);
  }
});

test('the view resource declares no outside origin, so the host keeps connect-src \'none\'', async () => {
  const r = await record();
  for (const c of r.resourceMeta as Array<{ _meta?: { ui?: { csp?: unknown } } }>) {
    assert.equal(c._meta?.ui?.csp, undefined, 'the view must not ask the host for any network origin');
  }
});
