// Day trips by train (round 32): `day_trips` lists every covered city the rail graph reaches from
// one city within a one-way time limit, fastest first, with the round-trip hours (twice the
// one-way time: the outbound and return legs of a same-day trip), the change cities on the route
// and the top sights of each city so the traveller can pick one.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { allDestinations } from '../src/data.js';
import {
  DAY_TRIP_DEFAULT_HOURS,
  DAY_TRIP_MAX_HOURS,
  DAY_TRIP_NOTE,
  DAY_TRIP_SIGHTS,
  dayTrips,
  dayTripsSummary,
  type DayTripsResult,
} from '../src/engine/daytrips.js';
import { PlanError } from '../src/engine/planner.js';
import { DISCLAIMER } from '../src/engine/provenance.js';
import { railReach, railRoute } from '../src/engine/rail.js';
import { createServer } from '../src/server.js';

const dests = allDestinations();
const byId = new Map(dests.map((d) => [d.id, d]));

async function connect() {
  const server = createServer();
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'day-trips-test', version: '0' });
  await Promise.all([server.connect(a), client.connect(b)]);
  return { client, close: () => client.close() };
}

type ToolResult = {
  isError?: boolean;
  content: Array<{ type: string; text?: string }>;
  structuredContent?: DayTripsResult & { dataQuality?: { estimates: boolean; railLinksTotal: number } };
};

test('day_trips lists the tool as read-only, closed-world and text only', async () => {
  const { client, close } = await connect();
  try {
    const tool = (await client.listTools()).tools.find((t) => t.name === 'day_trips');
    assert.ok(tool, 'day_trips is registered');
    assert.equal(tool.annotations?.readOnlyHint, true);
    assert.equal(tool.annotations?.openWorldHint, false);
    assert.equal(tool._meta?.ui, undefined, 'day_trips has no view');
    const props = tool.inputSchema.properties as Record<string, { type?: string; minimum?: number; maximum?: number; description?: string }>;
    assert.deepEqual(Object.keys(props).sort(), ['city', 'maxHours']);
    assert.deepEqual([...(tool.inputSchema.required ?? [])], ['city'], 'city is required');
    assert.equal(props.maxHours.maximum, 6, 'maxHours is capped at 6 in the schema');
    assert.equal(props.maxHours.minimum, 0.5);
    assert.match(props.maxHours.description ?? '', /default 2/);
    assert.match(tool.description ?? '', /check the timetable/);
  } finally {
    await close();
  }
});

test('Florence: nearby cities within the default 2 h one way, fastest first, with routes and top sights', async () => {
  const { client, close } = await connect();
  try {
    const res = (await client.callTool({ name: 'day_trips', arguments: { city: 'Florence' } })) as ToolResult;
    assert.ok(!res.isError, res.content[0].text);
    const sc = res.structuredContent!;
    assert.equal(sc.kind, 'day-trips');
    assert.equal(sc.from, 'Florence');
    assert.equal(sc.maxHours, DAY_TRIP_DEFAULT_HOURS);
    assert.equal(sc.maxHours, 2);
    assert.deepEqual(sc.trips.map((t) => t.city), ['Rome', 'Milan']);
    // Verona (1.5 h) is a hub, not a destination: it routes trains but is not a day trip.
    assert.ok(!sc.trips.some((t) => t.city === 'Verona'));

    const rome = sc.trips[0];
    assert.deepEqual(rome, {
      city: 'Rome',
      country: 'Italy',
      hours: 1.5,
      roundTripHours: 3,
      route: [],
      sights: byId.get('rome')!.pois.slice(0, DAY_TRIP_SIGHTS).map((p) => ({ id: p.id, name: p.name })),
    });
    const milan = sc.trips[1];
    assert.deepEqual(milan, {
      city: 'Milan',
      country: 'Italy',
      hours: 1.9,
      roundTripHours: 3.8,
      route: [],
      sights: byId.get('milan')!.pois.slice(0, DAY_TRIP_SIGHTS).map((p) => ({ id: p.id, name: p.name })),
    });
    assert.equal(rome.sights.length, 5);
    assert.equal(rome.sights[0].id, 'rome-colosseum');
    assert.equal(rome.sights[0].name, 'Colosseum and Roman Forum');
    // The hours are the rail graph's own, and the round trip is two of them.
    for (const t of sc.trips) {
      const id = dests.find((d) => d.name === t.city)!.id;
      assert.equal(t.hours, railRoute('florence', id)!.hours, `${t.city}: rail graph hours`);
      assert.equal(t.roundTripHours, Math.round(t.hours * 20) / 10, `${t.city}: round trip is 2 x one-way`);
      assert.ok(t.hours <= sc.maxHours, `${t.city} is beyond the limit`);
    }
    assert.equal(sc.dataQuality?.estimates, true);

    // Text: a numbered list with the hours, both legs, the route and the sights; and the
    // same-day return assumption plus the timetable caveat.
    const text = res.content[0].text!;
    const lines = text.split('\n');
    assert.equal(lines[0], `Day trips by train from Florence, within 2 h one way, fastest first. ${DAY_TRIP_NOTE}`);
    assert.ok(lines[0].includes('same-day return'), 'text assumes a same-day return');
    assert.match(lines[0], /check the timetable/);
    assert.match(lines[1], /^1\. Rome, Italy\. 1\.5 h by train one way, 3 h round trip, direct\. Top sights: Colosseum and Roman Forum \(rome-colosseum\), /);
    assert.match(lines[2], /^2\. Milan, Italy\. 1\.9 h by train one way, 3\.8 h round trip, direct\. Top sights: Milan Cathedral \(milan-cathedral\), /);
    assert.ok(lines.some((l) => l.startsWith('Costs and times are planning estimates')), 'closes with the disclaimer');
  } finally {
    await close();
  }
});

test('maxHours filters the list; a change city appears in the route; an empty answer says why', async () => {
  const { client, close } = await connect();
  try {
    // 3 h one way adds Venice (2.1) and Naples (2.8) but still no hub.
    const three = (await client.callTool({ name: 'day_trips', arguments: { city: 'florence', maxHours: 3 } })) as ToolResult;
    assert.ok(!three.isError, three.content[0].text);
    assert.equal(three.structuredContent!.maxHours, 3);
    assert.deepEqual(three.structuredContent!.trips.map((t) => t.city), ['Rome', 'Milan', 'Venice', 'Naples']);
    for (const t of three.structuredContent!.trips) assert.ok(t.hours <= 3, `${t.city} is over the 3 h limit`);

    // 5 h one way adds Lugano, 4 h via Milan.
    const five = dayTrips({ city: 'Florence', maxHours: 5 });
    const lugano = five.trips.find((t) => t.city === 'Lugano');
    assert.ok(lugano, 'Lugano is within 5 h');
    assert.equal(lugano!.hours, 4);
    assert.equal(lugano!.roundTripHours, 8);
    assert.deepEqual(lugano!.route, ['Milan']);
    assert.ok(five.trips.every((t) => t.hours <= 5));
    for (let i = 1; i < five.trips.length; i++) assert.ok(five.trips[i - 1].hours <= five.trips[i].hours, 'fastest first');
    const summary = dayTripsSummary(five);
    assert.match(summary, /5\. Lugano, Switzerland\. 4 h by train one way, 8 h round trip, via Milan\./);

    // 1 h one way leaves nothing: an empty list with the nearest day trip, not an error.
    const one = (await client.callTool({ name: 'day_trips', arguments: { city: 'Florence', maxHours: 1 } })) as ToolResult;
    assert.ok(!one.isError, one.content[0].text);
    assert.deepEqual(one.structuredContent!.trips, []);
    assert.match(
      one.content[0].text!,
      /^Nothing is within 1 h one way by train of Florence\. The nearest day trip is Rome at 1\.5 h one way \(3 h round trip\); check the timetable\./,
    );

    // The engine caps anything above 6 h and says so; the schema refuses it first.
    const wide = dayTrips({ city: 'Florence', maxHours: 10 });
    assert.equal(wide.maxHours, DAY_TRIP_MAX_HOURS);
    assert.ok(wide.trips.every((t) => t.hours <= DAY_TRIP_MAX_HOURS));
    assert.match(wide.notes?.join(' ') ?? '', /capped at 6/);
    for (const bad of [7, 0, -1]) {
      const r = (await client.callTool({ name: 'day_trips', arguments: { city: 'Florence', maxHours: bad } })) as ToolResult;
      assert.equal(r.isError, true, `maxHours ${bad} should fail validation`);
      assert.match(r.content[0].text ?? '', /maxHours/);
    }
  } finally {
    await close();
  }
});

test('an unknown city is a clear error with close matches', async () => {
  const { client, close } = await connect();
  try {
    const res = (await client.callTool({ name: 'day_trips', arguments: { city: 'Atlantis' } })) as ToolResult;
    assert.equal(res.isError, true);
    assert.equal(res.content[0].text, 'Not in the TripCanvas dataset yet: Atlantis. Did you mean: Athens, Lucerne, Tunis?');
    assert.equal(res.structuredContent, undefined);

    assert.throws(
      () => dayTrips({ city: 'Atlantis' }),
      (e: unknown) => e instanceof PlanError && /Did you mean: Athens, Lucerne, Tunis\?/.test((e as Error).message),
    );
    assert.throws(() => dayTrips({ city: '   ' }), (e: unknown) => e instanceof PlanError && /Give a city/.test((e as Error).message));

    // Id, alias and small typo resolve like any city name.
    for (const city of ['florence', 'Firenze', 'Florenc']) {
      const r = dayTrips({ city });
      assert.equal(r.from, 'Florence', `${city} resolves to Florence`);
      assert.deepEqual(r.trips.map((t) => t.city), ['Rome', 'Milan']);
    }
  } finally {
    await close();
  }
});

test('a city with no rail links returns an empty list with a message, not an error', async () => {
  const { client, close } = await connect();
  try {
    for (const city of ['Sydney', 'Reykjavik']) {
      const res = (await client.callTool({ name: 'day_trips', arguments: { city } })) as ToolResult;
      assert.ok(!res.isError, `${city}: not an error`);
      const sc = res.structuredContent!;
      assert.equal(sc.from, city);
      assert.equal(sc.maxHours, 2);
      assert.deepEqual(sc.trips, []);
      assert.match(sc.notes?.join(' ') ?? '', new RegExp(`${city} has no rail links in the dataset, so there are no day trips by train from it\\.`));
      assert.match(res.content[0].text!, new RegExp(`^${city} has no rail links in the dataset`));
    }
    // A city on the graph but with nothing reachable at all is also an empty list, not a crash.
    const r = dayTrips({ city: 'Reykjavik' });
    assert.equal(r.trips.length, 0);
    assert.equal(dayTripsSummary(r), `${r.notes![0]}\n${DISCLAIMER}`);
  } finally {
    await close();
  }
});

test('every trip is a destination the graph reaches within the limit, matching railRoute and its own sights', () => {
  for (const [id, maxHours] of [['florence', 6], ['berlin', 6], ['tokyo', 6], ['casablanca', 6], ['paris', 6]] as const) {
    const r = dayTrips({ city: id, maxHours });
    const reach = new Map(railReach(id).map((x) => [x.id, x]));
    assert.ok(r.trips.length > 0, `${id} has day trips within ${maxHours} h`);
    const seen = new Set<string>();
    for (const t of r.trips) {
      const d = dests.find((x) => x.name === t.city);
      assert.ok(d, `${id}: ${t.city} is a dataset destination`);
      assert.ok(!seen.has(d!.id), `${id}: ${t.city} listed twice`);
      seen.add(d!.id);
      const rail = reach.get(d!.id)!;
      assert.ok(rail, `${id}: ${t.city} is on the graph`);
      assert.equal(t.hours, rail.hours, `${id}-${t.city}: hours`);
      assert.equal(t.hours, railRoute(id, d!.id)!.hours, `${id}-${t.city}: railRoute agrees`);
      assert.ok(t.hours <= maxHours, `${id}-${t.city}: ${t.hours} h is over ${maxHours} h`);
      assert.equal(t.roundTripHours, Math.round(t.hours * 20) / 10, `${id}-${t.city}: round trip is 2 x one-way`);
      assert.deepEqual(t.route, rail.via, `${id}-${t.city}: route is the change cities`);
      assert.equal(t.country, d!.country);
      assert.deepEqual(t.sights, d!.pois.slice(0, DAY_TRIP_SIGHTS).map((p) => ({ id: p.id, name: p.name })));
      assert.ok(t.sights.length >= 3 && t.sights.length <= 5, `${t.city}: 3 to 5 sights`);
    }
    for (let i = 1; i < r.trips.length; i++) {
      assert.ok(r.trips[i - 1].hours < r.trips[i].hours || (r.trips[i - 1].hours === r.trips[i].hours && r.trips[i - 1].city <= r.trips[i].city), `${id}: fastest first`);
    }
  }
});
