// Rail route options (round 39): `rail_options` answers "how do I get from city A to city B by
// rail?" over MCP — a read-only, closed-world, text-only tool. It lists the direct links first,
// then one-change routes via a hub, fastest first, with hours, distance in km and notes; same city
// and no route are plain answers, an unknown city is a clear error. Real MCP calls through the
// in-memory transport, plus registration and schema checks.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { DATA_QUALITY, DISCLAIMER } from '../src/engine/provenance.js';
import { RAIL_LINKS, railLinkHours } from '../src/engine/rail.js';
import {
  RAIL_CHANGE_MINUTES,
  RAIL_OPTIONS_DEFAULT_LIMIT,
  RAIL_OPTIONS_MAX_LIMIT,
  RAIL_OPTIONS_NOTE,
  railOptions,
  railOptionsSummary,
} from '../src/engine/railoptions.js';
import { createServer } from '../src/server.js';
import type { RailOptionsResult } from '../src/types.js';

async function connect() {
  const server = createServer();
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'rail-options-test', version: '0' });
  await Promise.all([server.connect(a), client.connect(b)]);
  return { client, close: () => client.close() };
}

type ToolResult = {
  isError?: boolean;
  content: Array<{ type: string; text?: string }>;
  structuredContent?: RailOptionsResult & { dataQuality?: typeof DATA_QUALITY };
};

test('rail_options is registered read-only, closed-world and text only, with from, to and limit in its schema', async () => {
  const { client, close } = await connect();
  try {
    const tools = (await client.listTools()).tools;
    const tool = tools.find((t) => t.name === 'rail_options');
    assert.ok(tool, 'rail_options is registered');
    assert.equal(tools.filter((t) => t.name === 'rail_options').length, 1);
    assert.equal(tool.annotations?.readOnlyHint, true);
    assert.equal(tool.annotations?.openWorldHint, false);
    assert.equal(tool._meta?.ui, undefined, 'rail_options has no view');
    const props = tool.inputSchema.properties as Record<string, { type?: string; minimum?: number; maximum?: number; description?: string }>;
    assert.deepEqual(Object.keys(props).sort(), ['from', 'limit', 'to']);
    assert.deepEqual([...(tool.inputSchema.required ?? [])].sort(), ['from', 'to'], 'from and to are required');
    assert.equal(props.from.type, 'string');
    assert.equal(props.to.type, 'string');
    assert.match(props.from.description ?? '', /rail hub/);
    assert.match(props.from.description ?? '', /Frankfurt/);
    assert.match(props.to.description ?? '', /same forms as from/);
    assert.equal(props.limit.type, 'integer');
    assert.equal(props.limit.minimum, 1);
    assert.equal(props.limit.maximum, RAIL_OPTIONS_MAX_LIMIT);
    assert.match(props.limit.description ?? '', /default 5/);
    assert.match(props.limit.description ?? '', /Direct links are always listed/);
    const desc = tool.description ?? '';
    assert.match(desc, /direct train links/i);
    assert.match(desc, /one-change route/);
    assert.match(desc, /fastest first/i);
    assert.match(desc, /never|nothing is invented/i);
    assert.match(desc, /Same city is a plain message, not an error/);
    assert.match(desc, /145 sourced links/);
    assert.match(desc, /45 min per change/);
    // The schema advertises the limit the engine enforces.
    assert.equal(RAIL_OPTIONS_DEFAULT_LIMIT, 5);
    assert.equal(RAIL_OPTIONS_MAX_LIMIT, 10);
    assert.equal(RAIL_CHANGE_MINUTES, 45);
  } finally {
    await close();
  }
});

test('London to Paris over MCP: text summary, structuredContent plus dataQuality, direct link first', async () => {
  const { client, close } = await connect();
  try {
    const res = (await client.callTool({ name: 'rail_options', arguments: { from: 'London', to: 'Paris' } })) as ToolResult;
    assert.ok(!res.isError, res.content[0].text);
    const sc = res.structuredContent!;
    assert.deepEqual(Object.keys(sc).sort(), ['dataQuality', 'from', 'kind', 'limit', 'options', 'status', 'to', 'totalOneChange']);
    const expected = railOptions({ from: 'London', to: 'Paris' });
    assert.deepEqual({ ...sc, dataQuality: undefined }, { ...expected, dataQuality: undefined }, 'structuredContent is the engine result plus dataQuality');
    assert.equal(res.content[0].text, railOptionsSummary(expected), 'text is the summary verbatim');
    assert.equal(sc.kind, 'rail-options');
    assert.equal(sc.status, 'ok');
    assert.deepEqual(sc.from, { id: 'london', name: 'London', country: 'United Kingdom' });
    assert.deepEqual(sc.to, { id: 'paris', name: 'Paris', country: 'France' });
    assert.deepEqual(sc.options.map((o) => [o.changes, o.via, o.hours, o.km]), [
      [0, [], 2.3, 344],
      [1, ['Brussels'], 4.2, 582],
      [1, ['Amsterdam'], 8.1, 788],
    ]);
    assert.equal(sc.totalOneChange, 2);
    assert.equal(sc.limit, 5);
    // dataQuality: the shipped rail link counts, as every tool carries.
    assert.equal(sc.dataQuality?.estimates, true);
    assert.equal(sc.dataQuality?.railLinksVerified, 145);
    assert.equal(sc.dataQuality?.railLinksTotal, 145);
    assert.equal(sc.dataQuality?.railTimesVerified, false, 'this result quotes no trip legs, so the trip flag stays false');
    assert.equal(RAIL_LINKS.length, 145);

    // Every leg in structuredContent is a link of the shipped graph, with its sourced hours.
    for (const o of sc.options) {
      for (const l of o.legs) assert.ok(l.hours > 0 && l.km > 0);
    }
    assert.equal(railLinkHours('london', 'paris'), sc.options[0].legs[0].hours);
    assert.equal(railLinkHours('london', 'brussels'), sc.options[1].legs[0].hours);
    assert.equal(railLinkHours('brussels', 'paris'), sc.options[1].legs[1].hours);

    const text = res.content[0].text!.split('\n');
    assert.equal(text[0], 'Rail options from London to Paris, direct links first, then one-change routes, fastest first:');
    assert.equal(text[1], '1. Direct: London to Paris, 2.3 h, 344 km. No change of train.');
    assert.equal(text[text.length - 2], RAIL_OPTIONS_NOTE);
    assert.equal(text[text.length - 1], DISCLAIMER);
  } finally {
    await close();
  }
});

test('hubs work through MCP, limit caps one-change routes, and a multi-change fastest route is carried', async () => {
  const { client, close } = await connect();
  try {
    // New Delhi is an alias for the delhi hub: direct 3.5 h, one change at Mumbai 33.2 h.
    const delhi = (await client.callTool({ name: 'rail_options', arguments: { from: 'New Delhi', to: 'Jaipur' } })) as ToolResult;
    assert.ok(!delhi.isError, delhi.content[0].text);
    assert.deepEqual(delhi.structuredContent!.from, { id: 'delhi', name: 'Delhi', hub: true });
    assert.deepEqual(delhi.structuredContent!.options.map((o) => [o.changes, o.via, o.hours]), [[0, [], 3.5], [1, ['Mumbai'], 33.2]]);
    assert.ok(delhi.structuredContent!.notes?.includes('Read "New Delhi" as Delhi, a rail hub in the dataset (not a destination city).'));
    assert.match(delhi.content[0].text ?? '', /^Rail options from Delhi to Jaipur, direct links first/);

    // limit: 9 one-change routes at Basel-Zurich; default 5, limit 10 gets all 9, limit 1 gets one.
    const five = (await client.callTool({ name: 'rail_options', arguments: { from: 'Basel', to: 'Zurich' } })) as ToolResult;
    assert.equal(five.structuredContent!.options.length, 6);
    assert.equal(five.structuredContent!.totalOneChange, 9);
    assert.match(five.content[0].text ?? '', /Showing the 5 fastest of 9 one-change routes in the dataset \(limit 5, up to 10\); raise limit to see more\./);
    const ten = (await client.callTool({ name: 'rail_options', arguments: { from: 'Basel', to: 'Zurich', limit: 10 } })) as ToolResult;
    assert.equal(ten.structuredContent!.options.length, 10);
    assert.equal(ten.structuredContent!.options[0].changes, 0, 'the direct link is first at any limit');
    const one = (await client.callTool({ name: 'rail_options', arguments: { from: 'Basel', to: 'Zurich', limit: 1 } })) as ToolResult;
    assert.equal(one.structuredContent!.options.length, 2);

    // Amsterdam to Rome: changes-only, the fastest multi-change route in `fastest`.
    const rome = (await client.callTool({ name: 'rail_options', arguments: { from: 'Amsterdam', to: 'Rome' } })) as ToolResult;
    assert.ok(!rome.isError, rome.content[0].text);
    assert.equal(rome.structuredContent!.status, 'changes-only');
    assert.deepEqual(rome.structuredContent!.options, []);
    assert.deepEqual(rome.structuredContent!.fastest!.via, ['Paris', 'Milan']);
    assert.equal(rome.structuredContent!.fastest!.hours, 15.2);
    assert.match(rome.content[0].text ?? '', /^No direct service or one-change rail route from Amsterdam to Rome in the dataset\. The fastest route on the rail graph needs two changes:\n1\. Two changes at Paris and Milan: /);

    // Munich to Naples: a one-change option plus a faster 2-change route in `fastest`, noted in the text.
    const naples = (await client.callTool({ name: 'rail_options', arguments: { from: 'Munich', to: 'Naples' } })) as ToolResult;
    assert.equal(naples.structuredContent!.status, 'ok');
    assert.deepEqual(naples.structuredContent!.options.map((o) => [o.via, o.hours]), [[['Venice'], 14.8]]);
    assert.deepEqual(naples.structuredContent!.fastest!.via, ['Verona', 'Florence']);
    assert.equal(naples.structuredContent!.fastest!.hours, 11.2);
    assert.match(naples.content[0].text ?? '', /The fastest route on the rail graph needs two changes \(via Verona and Florence\) and takes 11\.2 h \(899 km\); it is not a direct or one-change route\./);
    // A one-change route through a hub that is not a destination is flagged, and most direct routes are not.
    const venice = (await client.callTool({ name: 'rail_options', arguments: { from: 'Munich', to: 'Venice' } })) as ToolResult;
    assert.ok(venice.structuredContent!.options[1].notes.includes('1.6 h faster than the direct service.'));
    assert.ok(venice.structuredContent!.options[1].notes.includes('Verona is a rail hub in the dataset, not a destination city.'));
  } finally {
    await close();
  }
});

test('same city and no route are plain answers; unknown city is an isError with close matches', async () => {
  const { client, close } = await connect();
  try {
    // Same city: not an error, status same-city, no options.
    for (const args of [{ from: 'Tokyo', to: 'Tokyo' }, { from: 'Lisboa', to: 'Lisbon' }]) {
      const r = (await client.callTool({ name: 'rail_options', arguments: args })) as ToolResult;
      assert.ok(!r.isError, `${JSON.stringify(args)} is not an error`);
      assert.equal(r.structuredContent!.status, 'same-city');
      assert.deepEqual(r.structuredContent!.options, []);
      assert.match(r.content[0].text ?? '', /^Same city: both names are (Tokyo|Lisbon), so there is no rail journey to plan\./);
      assert.ok((r.content[0].text ?? '').endsWith(DISCLAIMER));
    }

    // No route: different networks (Tokyo-Paris) and off the network (Tokyo-New York), not errors.
    const paris = (await client.callTool({ name: 'rail_options', arguments: { from: 'Tokyo', to: 'Paris' } })) as ToolResult;
    assert.ok(!paris.isError, paris.content[0].text);
    assert.equal(paris.structuredContent!.status, 'no-route');
    assert.deepEqual(paris.structuredContent!.options, []);
    assert.equal(paris.structuredContent!.fastest, undefined);
    assert.match(paris.content[0].text ?? '', /^No rail route from Tokyo to Paris in the dataset\.\nNo rail route is carried between Tokyo and Paris: Tokyo is on the Japan network and Paris is on the Europe network/);
    assert.match(paris.content[0].text ?? '', /From Tokyo the rail graph reaches 7 places, fastest Hakone \(1\.4 h\), Kyoto \(2\.2 h\), Kanazawa \(2\.5 h\) and 4 more\./);
    assert.match(paris.content[0].text ?? '', /From Paris the rail graph reaches \d+ places, /);
    const ny = (await client.callTool({ name: 'rail_options', arguments: { from: 'New York', to: 'Tokyo' } })) as ToolResult;
    assert.ok(!ny.isError);
    assert.equal(ny.structuredContent!.status, 'no-route');
    assert.match(ny.content[0].text ?? '', /New York is not on a rail network in the dataset \(the dataset carries rail for 58 destination cities in Japan, Korea, China, Taiwan, India, Morocco, Vietnam and Europe\)\./);

    // Unknown city: isError with the close matches (a destination typo and a hub typo).
    for (const [args, pattern] of [
      [{ from: 'Atlantis', to: 'Paris' }, /^Not in the TripCanvas dataset yet: Atlantis\. Did you mean: Athens, Lucerne, Tunis\?$/],
      [{ from: 'Paris', to: 'Frankfort' }, /^Not in the TripCanvas dataset yet: Frankfort\. Did you mean: Frankfurt\?$/],
      [{ from: 'Bologna', to: 'Paris' }, /^Not in the TripCanvas dataset yet: Bologna\.$/],
    ] as Array<[Record<string, unknown>, RegExp]>) {
      const r = (await client.callTool({ name: 'rail_options', arguments: args })) as ToolResult;
      assert.equal(r.isError, true, `${JSON.stringify(args)} is an error`);
      assert.match(r.content[0].text ?? '', pattern);
    }
    // The same city on both sides is still resolved first: an unknown city is an error even when both match.
    const both = (await client.callTool({ name: 'rail_options', arguments: { from: 'Atlantis', to: 'Atlantis' } })) as ToolResult;
    assert.equal(both.isError, true);
    assert.match(both.content[0].text ?? '', /^Not in the TripCanvas dataset yet: Atlantis\./);
  } finally {
    await close();
  }
});

test('bad input over MCP: schema refusals are Input validation errors; hostile text is cleaned and never an internal error', async () => {
  const { client, close } = await connect();
  try {
    for (const args of [
      {},
      { from: 'Paris' },
      { to: 'Paris' },
      { from: 'Paris', to: 'Rome', limit: 0 },
      { from: 'Paris', to: 'Rome', limit: 11 },
      { from: 'Paris', to: 'Rome', limit: 1.5 },
      { from: 'Paris', to: 'Rome', limit: '5' },
      { from: 'x'.repeat(201), to: 'Paris' },
      { from: 'Paris', to: 'x'.repeat(201) },
    ]) {
      const r = (await client.callTool({ name: 'rail_options', arguments: args })) as ToolResult;
      assert.equal(r.isError, true, `${JSON.stringify(args).slice(0, 80)} is a schema error`);
      assert.match(r.content[0].text ?? '', /^Input validation error/, r.content[0].text);
    }
    // A blank string passes the schema and is refused by the engine with a clear message.
    const blank = (await client.callTool({ name: 'rail_options', arguments: { from: '', to: 'Paris' } })) as ToolResult;
    assert.equal(blank.isError, true);
    assert.equal(blank.content[0].text, 'Give a city to start from, for example London.');
    // Control and reordering characters in an unknown city are removed, the echo is clipped, and the
    // error is the PlanError, not the generic internal-error fallback.
    const hostile = (await client.callTool({ name: 'rail_options', arguments: { from: 'Atlantis\u202e\u0000' + 'y'.repeat(190), to: 'Paris' } })) as ToolResult;
    assert.equal(hostile.isError, true);
    assert.match(hostile.content[0].text ?? '', /^Not in the TripCanvas dataset yet: Atlantis /);
    assert.ok((hostile.content[0].text ?? '').length < 110);
    assert.ok(!/[\u0000\u202e]/.test(hostile.content[0].text ?? ''));
    assert.ok(!/internal error/i.test(hostile.content[0].text ?? ''));
    // Non-string JSON values are refused by the schema.
    for (const args of [{ from: 7, to: 'Paris' }, { from: 'Paris', to: ['Rome'] }]) {
      const r = (await client.callTool({ name: 'rail_options', arguments: args as Record<string, unknown> })) as ToolResult;
      assert.equal(r.isError, true);
      assert.match(r.content[0].text ?? '', /^Input validation error/);
    }
  } finally {
    await close();
  }
});

test('every route returned over MCP is built from shipped links, and repeated calls are byte-identical', async () => {
  const { client, close } = await connect();
  try {
    const seen = new Set<number>();
    for (const [from, to] of [
      ['London', 'Paris'],
      ['Munich', 'Venice'],
      ['Madrid', 'Porto'],
      ['Mumbai', 'Jaipur'],
      ['Hanoi', 'Ho Chi Minh City'],
      ['Taipei', 'Hualien'],
      ['Frankfurt', 'Berlin'],
      ['Berlin', 'Budapest'],
    ]) {
      const a = (await client.callTool({ name: 'rail_options', arguments: { from, to } })) as ToolResult;
      const b = (await client.callTool({ name: 'rail_options', arguments: { from, to } })) as ToolResult;
      assert.ok(!a.isError, a.content[0].text);
      assert.equal(JSON.stringify(a), JSON.stringify(b), `${from} to ${to} is deterministic`);
      const sc = a.structuredContent!;
      assert.ok(sc.options.length <= 1 + RAIL_OPTIONS_DEFAULT_LIMIT + (sc.status === 'ok' && sc.totalOneChange === 0 ? 0 : 1));
      const allowed = new Set(RAIL_LINKS.map(([x, y, h]) => `${x}>${y}:${h}`).concat(RAIL_LINKS.map(([x, y, h]) => `${y}>${x}:${h}`)));
      const idOf = (name: string) => name.toLowerCase().replace(/ /g, '-');
      for (const o of [...sc.options, ...(sc.fastest ? [sc.fastest] : [])]) {
        for (const l of o.legs) {
          assert.ok(allowed.has(`${idOf(l.from)}>${idOf(l.to)}:${l.hours}`) || allowed.has(`${idOf(l.to)}>${idOf(l.from)}:${l.hours}`), `${l.from} to ${l.to} ${l.hours} h is a shipped link`);
          seen.add(l.hours);
        }
      }
      for (const o of sc.options) assert.ok(o.changes <= 1, 'options only hold direct links and one-change routes');
    }
    assert.ok(seen.size > 3);
  } finally {
    await close();
  }
});
