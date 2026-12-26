// Optimize the order of cities (round 38): `optimize_order` costs every pair of 2 to 8 cities with
// the planner's own leg builder (buildLeg: the train-or-flight choice, hours and mid-tier cost) and
// checks every permutation (8! = 40,320 at most) for the least total travel time, ties broken
// alphabetically. The caller's order is compared with it: saving in hours and for the party in USD.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { allDestinations } from '../src/data.js';
import { round } from '../src/engine/geo.js';
import {
  ORDER_DEFAULT_DAYS,
  ORDER_DEFAULT_TRAVELLERS,
  ORDER_MAX_CITIES,
  ORDER_MAX_PERMUTATIONS,
  ORDER_TIER,
  optimizeOrder,
  optimizeOrderSummary,
  type OptimizeOrderParams,
} from '../src/engine/order.js';
import { PlanError, buildLeg } from '../src/engine/planner.js';
import { DISCLAIMER } from '../src/engine/provenance.js';
import { createServer } from '../src/server.js';
import type { Destination, Leg, OptimizeOrderResult } from '../src/types.js';

async function connect() {
  const server = createServer();
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'optimize-order-test', version: '0' });
  await Promise.all([server.connect(a), client.connect(b)]);
  return { client, close: () => client.close() };
}

type ToolResult = {
  isError?: boolean;
  content: Array<{ type: string; text?: string }>;
  structuredContent?: OptimizeOrderResult & { dataQuality?: { estimates: boolean; totalSights: number } };
};

const dests = allDestinations();
const byName = (name: string): Destination => {
  const d = dests.find((x) => x.name === name);
  assert.ok(d, `dataset has ${name}`);
  return d;
};
const legOf = (a: string, b: string): Leg => buildLeg(byName(a), byName(b), ORDER_TIER);

/** Assert `fn` throws a PlanError whose own message matches `want` (string = exact, RegExp = match). */
function planError(fn: () => unknown, want: string | RegExp): void {
  assert.throws(fn, (e: unknown) => {
    assert.ok(e instanceof PlanError, `expected a PlanError, got ${String(e)}`);
    if (typeof want === 'string') assert.equal((e as Error).message, want);
    else assert.match((e as Error).message, want);
    return true;
  });
}

/** Hand-checked totals from buildLeg: sum of leg hours (one decimal) and per-person cost. */
function totals(order: string[], roundTrip = false): { hours: number; cost: number } {
  let hours = 0;
  let cost = 0;
  const steps = roundTrip ? order.length : order.length - 1;
  for (let i = 0; i < steps; i++) {
    const leg = legOf(order[i], order[(i + 1) % order.length]);
    hours += leg.hours;
    cost += leg.costUSD;
  }
  return { hours: round(hours, 1), cost };
}

/** Every permutation of `items`, for an independent brute-force check of the best order. */
function* allOrders(items: string[]): Generator<string[]> {
  if (items.length <= 1) {
    yield items;
    return;
  }
  for (let i = 0; i < items.length; i++) {
    const head = items[i];
    const rest = items.slice(0, i).concat(items.slice(i + 1));
    for (const tail of allOrders(rest)) yield [head, ...tail];
  }
}

const F3: OptimizeOrderParams = { cities: ['Florence', 'Rome', 'Venice'] };
const F4: OptimizeOrderParams = { cities: ['Paris', 'London', 'Amsterdam', 'Brussels'] };
const BEST3: OptimizeOrderParams = { cities: ['Lisbon', 'Madrid', 'Porto'] };

test('optimize_order is registered read-only, closed-world and text only, with its own inputs', async () => {
  const { client, close } = await connect();
  try {
    const tools = (await client.listTools()).tools;
    const tool = tools.find((t) => t.name === 'optimize_order');
    assert.ok(tool, 'optimize_order is registered');
    assert.equal(tool.annotations?.readOnlyHint, true);
    assert.equal(tool.annotations?.openWorldHint, false);
    assert.equal(tool._meta?.ui, undefined, 'optimize_order has no view');
    const props = tool.inputSchema.properties as Record<string, { description?: string }>;
    assert.deepEqual(Object.keys(props).sort(), ['cities', 'days', 'pace', 'roundTrip', 'start', 'travellers']);
    assert.deepEqual([...(tool.inputSchema.required ?? [])].sort(), ['cities']);
    assert.match(tool.description ?? '', /least total travel time/);
    assert.match(tool.description ?? '', /ties broken alphabetically/);
    assert.match(tool.description ?? '', /already the best/);
    assert.match(tool.description ?? '', /40,320/);
  } finally {
    await close();
  }
});

test('3 cities: Florence, Rome, Venice — Rome first is 1.7 h and $42 (2 travellers) faster', () => {
  const r = optimizeOrder(F3);
  // From buildLeg: Florence -> Rome 2.0 h, Rome -> Venice 4.3 h = 6.3 h, $92 per person ($184 for 2).
  // Rome -> Florence 2.0 h, Florence -> Venice 2.6 h = 4.6 h, $71 per person ($142 for 2).
  const input = totals(['Florence', 'Rome', 'Venice']);
  const best = totals(['Rome', 'Florence', 'Venice']);
  assert.deepEqual(input, { hours: 6.3, cost: 92 });
  assert.deepEqual(best, { hours: 4.6, cost: 71 });

  assert.equal(r.kind, 'order');
  assert.deepEqual(r.inputOrder, ['Florence', 'Rome', 'Venice']);
  assert.deepEqual(r.bestOrder, ['Rome', 'Florence', 'Venice']);
  assert.notDeepEqual(r.bestOrder, r.inputOrder, 'the best order differs from the one given');
  assert.equal(r.inputTravelHours, 6.3);
  assert.equal(r.bestTravelHours, 4.6);
  assert.equal(r.savingHours, 1.7);
  assert.equal(r.savingCostPerPersonUSD, 21);
  assert.equal(r.savingCostUSD, 42);
  assert.equal(r.inputCostUSD, 184);
  assert.equal(r.bestCostUSD, 142);
  assert.equal(r.travellers, 2);
  assert.equal(r.days, ORDER_DEFAULT_DAYS);
  assert.equal(r.pace, 'balanced');
  assert.equal(r.roundTrip, false);
  assert.equal(r.start, undefined);
  assert.equal(r.notes, undefined);
  assert.deepEqual(
    r.legs.map((l) => [l.from, l.to, l.mode, l.hours, l.costUSD]),
    [
      ['Rome', 'Florence', 'train', 2, 37],
      ['Florence', 'Venice', 'train', 2.6, 34],
    ],
  );
  assert.ok(r.legs.every((l) => l.return === undefined), 'no return leg on an open route');

  const text = optimizeOrderSummary(r);
  const lines = text.split('\n');
  assert.equal(lines[0], 'Best order for Rome, Florence and Venice (7 days, 2 travellers, balanced pace, mid tier):');
  assert.equal(lines[1], 'Your order: Florence → Rome → Venice — 6.3 h, $184 for 2 travellers ($92 per person).');
  assert.equal(lines[2], 'Best order: Rome → Florence → Venice — 4.6 h, $142 for 2 travellers ($71 per person).');
  assert.equal(lines[3], 'Saving: 1.7 h and $42 ($21 per person).');
  assert.equal(lines[4], 'Legs of the best order (per person, mid tier):');
  assert.equal(lines[5], '1. Rome → Florence: train, 2.0 h, $37.');
  assert.equal(lines[6], '2. Florence → Venice: train, 2.6 h, $34.');
  assert.ok(text.endsWith(DISCLAIMER));
});

test('4 cities: Paris, London, Amsterdam, Brussels — the best order differs and savings scale with travellers', () => {
  const r2 = optimizeOrder(F4);
  assert.deepEqual(r2.bestOrder, ['Amsterdam', 'Brussels', 'Paris', 'London']);
  assert.deepEqual(r2.inputOrder, ['Paris', 'London', 'Amsterdam', 'Brussels']);
  assert.equal(r2.inputTravelHours, 9.7);
  assert.equal(r2.bestTravelHours, 7.1);
  assert.equal(r2.savingHours, 2.6);
  assert.equal(r2.savingCostPerPersonUSD, 10);
  assert.equal(r2.savingCostUSD, 20, '2 travellers');
  assert.equal(r2.inputCostUSD, 264);
  assert.equal(r2.bestCostUSD, 244);
  assert.equal(r2.legs.length, 3);
  assert.equal(r2.legs.map((l) => `${l.from} → ${l.to} (${l.mode}, ${l.hours} h)`).join('; '), 'Amsterdam → Brussels (train, 2.4 h); Brussels → Paris (train, 1.9 h); Paris → London (train, 2.8 h)');

  // The same order for 4 travellers: the same hours and per-person saving, four times the party saving.
  const r4 = optimizeOrder({ ...F4, days: 10, travellers: 4 });
  assert.equal(r4.days, 10);
  assert.equal(r4.travellers, 4);
  assert.equal(r4.savingHours, 2.6);
  assert.equal(r4.savingCostPerPersonUSD, 10);
  assert.equal(r4.savingCostUSD, 40);
  assert.equal(r4.inputCostUSD, 528);
  assert.equal(r4.bestCostUSD, 488);
  const text = optimizeOrderSummary(r4);
  assert.match(text, /^Best order for Amsterdam, Brussels, Paris and London \(10 days, 4 travellers, balanced pace, mid tier\):$/m);
  assert.match(text, /^Your order: Paris → London → Amsterdam → Brussels — 9\.7 h, \$528 for 4 travellers \(\$132 per person\)\.$/m);
  assert.match(text, /^Best order: Amsterdam → Brussels → Paris → London — 7\.1 h, \$488 for 4 travellers \(\$122 per person\)\.$/m);
  assert.match(text, /^Saving: 2\.6 h and \$40 \(\$10 per person\)\.$/m);

  // One traveller: the whole-party cost is the per-person cost and no per-person note is printed.
  const r1 = optimizeOrder({ ...F4, travellers: 1 });
  assert.equal(r1.savingCostUSD, 10);
  assert.match(optimizeOrderSummary(r1), /^Saving: 2\.6 h and \$10\.$/m);
  assert.match(optimizeOrderSummary(r1), /^Your order: Paris → London → Amsterdam → Brussels — 9\.7 h, \$132 \(1 traveller\)\.$/m);
});

test('a given order that is already the best says so with no saving', () => {
  const r = optimizeOrder(BEST3);
  assert.deepEqual(r.inputOrder, ['Lisbon', 'Madrid', 'Porto']);
  assert.deepEqual(r.bestOrder, ['Lisbon', 'Madrid', 'Porto']);
  assert.equal(r.inputTravelHours, 6.1);
  assert.equal(r.bestTravelHours, 6.1);
  assert.equal(r.savingHours, 0);
  assert.equal(r.savingCostUSD, 0);
  assert.equal(r.savingCostPerPersonUSD, 0);
  assert.deepEqual(r.legs.map((l) => [l.from, l.to, l.mode, l.hours]), [
    ['Lisbon', 'Madrid', 'flight', 3.1],
    ['Madrid', 'Porto', 'flight', 3],
  ]);
  const text = optimizeOrderSummary(r);
  assert.match(text, /^Your order is already the best: no faster order visits these cities, so there is nothing to save\.$/m);
  assert.ok(!/^Saving:/m.test(text), 'no saving line when the order is already best');

  // Flipping the two ends gives the same length (the reverse path), and the alphabetical order wins the tie.
  const rev = optimizeOrder({ cities: ['Porto', 'Madrid', 'Lisbon'] });
  assert.equal(rev.savingHours, 0);
  assert.deepEqual(rev.bestOrder, ['Lisbon', 'Madrid', 'Porto']);
  assert.equal(rev.bestTravelHours, 6.1);
  const revText = optimizeOrderSummary(rev);
  assert.match(revText, /^Your order is already as fast as the best: no order beats 6\.1 h\. The alphabetical pick Lisbon → Madrid → Porto ties it and costs the same\.$/m);
});

test('round trip: the last leg returns to the first city, the total includes it, and the best cycle is chosen', () => {
  // 3 cities: Florence -> Rome -> Venice -> Florence is already the best cycle.
  const r3 = optimizeOrder({ ...F3, roundTrip: true });
  assert.equal(r3.roundTrip, true);
  assert.deepEqual(r3.inputOrder, ['Florence', 'Rome', 'Venice']);
  assert.deepEqual(r3.bestOrder, ['Florence', 'Rome', 'Venice']);
  // 2.0 + 4.3 + 2.6 = 8.9 h; $37 + $55 + $34 = $126 per person, $252 for 2.
  assert.equal(r3.inputTravelHours, 8.9);
  assert.equal(r3.bestTravelHours, 8.9);
  assert.equal(r3.savingHours, 0);
  assert.equal(r3.inputCostUSD, 252);
  assert.equal(r3.legs.length, 3);
  assert.deepEqual(r3.legs.map((l) => [l.from, l.to, l.mode, l.hours, l.costUSD, l.return === true]), [
    ['Florence', 'Rome', 'train', 2, 37, false],
    ['Rome', 'Venice', 'train', 4.3, 55, false],
    ['Venice', 'Florence', 'train', 2.6, 34, true],
  ]);
  const text = optimizeOrderSummary(r3);
  assert.match(text, /^Best order for Florence, Rome and Venice \(7 days, 2 travellers, balanced pace, mid tier, round trip\):$/m);
  assert.match(text, /^3\. Venice → Florence \(return\): train, 2\.6 h, \$34\.$/m);
  assert.match(text, /^Round trip: the last leg travels back from Venice to Florence\.$/m);

  // 4 cities: the best cycle differs from the open-route best.
  const r4 = optimizeOrder({ ...F4, roundTrip: true });
  assert.deepEqual(r4.bestOrder, ['Amsterdam', 'Brussels', 'London', 'Paris']);
  assert.notDeepEqual(r4.bestOrder, optimizeOrder(F4).bestOrder);
  assert.equal(r4.legs.length, 4);
  assert.equal(r4.legs[3].return, true);
  assert.equal(r4.legs[3].to, 'Amsterdam');
  assert.equal(r4.legs[0].return, undefined);
  assert.equal(r4.inputTravelHours, totals(['Paris', 'London', 'Amsterdam', 'Brussels'], true).hours);
  assert.equal(r4.bestTravelHours, totals(['Amsterdam', 'Brussels', 'London', 'Paris'], true).hours);
  assert.equal(r4.inputTravelHours, 11.6);
  assert.equal(r4.bestTravelHours, 11.5);
  assert.equal(r4.savingHours, 0.1);
  // The quickest cycle costs more: the saving is reported honestly as a negative cost saving.
  assert.equal(r4.savingCostPerPersonUSD, -14);
  assert.equal(r4.savingCostUSD, -28);
  assert.match(optimizeOrderSummary(r4), /^Saving: 0\.1 h, but the best order costs \$28 more \(\$14 per person\)\.$/m);

  // A round trip is a cycle: a rotation is the same trip, so the alphabetical rotation is the best order.
  const rot = optimizeOrder({ cities: ['Madrid', 'Porto', 'Lisbon'], roundTrip: true });
  assert.equal(rot.savingHours, 0);
  assert.deepEqual(rot.bestOrder, ['Lisbon', 'Madrid', 'Porto']);
  assert.equal(rot.bestTravelHours, 9.5);
  assert.match(optimizeOrderSummary(rot), /Your order is already as fast as the best/);
});

test('start city: the best order starts there, the given order is begun there, and a start outside the list is an error', () => {
  // London, Paris, Brussels starting at Brussels: the given order is rotated to begin at Brussels.
  const r = optimizeOrder({ cities: ['London', 'Paris', 'Brussels'], start: 'Brussels' });
  assert.equal(r.start, 'Brussels');
  assert.deepEqual(r.inputOrder, ['Brussels', 'London', 'Paris']);
  assert.deepEqual(r.bestOrder, ['Brussels', 'Paris', 'London']);
  assert.equal(r.inputTravelHours, 5.3);
  assert.equal(r.bestTravelHours, 4.7);
  assert.equal(r.savingHours, 0.6);
  assert.equal(r.savingCostUSD, 12);
  assert.equal(r.savingCostPerPersonUSD, 6);
  assert.equal(r.legs[0].from, 'Brussels');
  assert.deepEqual(r.notes, ['Your order was started at Brussels: Brussels → London → Paris.']);
  const text = optimizeOrderSummary(r);
  assert.match(text, /^Best order for Brussels, Paris and London \(7 days, 2 travellers, balanced pace, mid tier, starting at Brussels\):$/m);
  assert.match(text, /^Your order was started at Brussels: Brussels → London → Paris\.$/m);

  // Start as an id or an alias, and a start that is already first needs no rotation.
  const byId = optimizeOrder({ cities: ['London', 'Paris', 'Brussels'], start: 'brussels' });
  assert.deepEqual(byId.bestOrder, r.bestOrder);
  assert.deepEqual(byId.notes, r.notes);
  const first = optimizeOrder({ cities: ['Paris', 'Brussels', 'London'], start: 'Paris' });
  assert.deepEqual(first.inputOrder, ['Paris', 'Brussels', 'London']);
  assert.deepEqual(first.bestOrder, ['Paris', 'Brussels', 'London']);
  assert.equal(first.start, 'Paris');
  assert.equal(first.notes, undefined, 'no rotation note when the given order already starts there');

  // A start city outside the list or not in the dataset is a clear error.
  assert.throws(() => optimizeOrder({ cities: ['London', 'Paris'], start: 'Madrid' }), (e: unknown) => {
    assert.ok(e instanceof PlanError);
    assert.equal((e as Error).message, 'start must be one of the cities in the list: London and Paris (got "Madrid").');
    return true;
  });
  planError(() => optimizeOrder({ cities: ['London', 'Paris'], start: 'Atlantis' }), 'start must be one of the cities in the list: London and Paris (got "Atlantis").');
  planError(() => optimizeOrder({ cities: ['London', 'Paris'], start: '' }), 'start must be one of the cities in the list: London and Paris (got "").');
  planError(() => optimizeOrder({ cities: ['London', 'Paris'], start: 7 as unknown as string }), 'start must be a city name or id from the list.');

  // Round trip with a start: the cycle starts there, and its return leg ends there.
  const rt = optimizeOrder({ ...F4, roundTrip: true, start: 'London' });
  assert.deepEqual(rt.bestOrder, ['London', 'Brussels', 'Amsterdam', 'Paris']);
  assert.equal(rt.legs.length, 4);
  assert.equal(rt.legs[0].from, 'London');
  assert.equal(rt.legs[3].to, 'London');
  assert.equal(rt.legs[3].return, true);
});

test('savings arithmetic comes from buildLeg and the best order is the exact minimum over every permutation', () => {
  // Every leg in the result is the planner's leg builder for that pair, unchanged (plus return on a round trip).
  for (const params of [F3, F4, BEST3, { ...F4, roundTrip: true }, { cities: ['London', 'Paris', 'Brussels'], start: 'Brussels' }, { ...F4, roundTrip: true, start: 'London' }]) {
    const r = optimizeOrder(params);
    const n = r.bestOrder.length;
    const steps = r.roundTrip ? n : n - 1;
    assert.equal(r.legs.length, steps);
    for (let i = 0; i < steps; i++) {
      const want = buildLeg(byName(r.bestOrder[i]), byName(r.bestOrder[(i + 1) % n]), ORDER_TIER);
      const got = r.legs[i];
      if (i === steps - 1 && r.roundTrip) assert.deepEqual(got, { ...want, return: true });
      else assert.deepEqual(got, want);
    }
    const input = totals(r.inputOrder, r.roundTrip);
    const best = totals(r.bestOrder, r.roundTrip);
    assert.equal(r.inputTravelHours, input.hours);
    assert.equal(r.bestTravelHours, best.hours);
    assert.equal(r.savingHours, round(Math.max(0, input.hours - best.hours), 1) || 0);
    assert.equal(r.inputCostUSD, input.cost * r.travellers);
    assert.equal(r.bestCostUSD, best.cost * r.travellers);
    assert.equal(r.savingCostPerPersonUSD, input.cost - best.cost);
    assert.equal(r.savingCostUSD, (input.cost - best.cost) * r.travellers || 0);
    assert.equal(r.savingHours, round(r.inputTravelHours - r.bestTravelHours, 1) || 0);
  }

  // Brute force over every order with buildLeg agrees with the engine, including the alphabetical tie-break.
  for (const params of [F3, F4, { cities: ['Madrid', 'Porto', 'Lisbon'], roundTrip: true }, { cities: ['Florence', 'Rome', 'Venice'], start: 'Venice' }]) {
    const list = Array.isArray(params.cities) ? params.cities : [];
    const fixed = params.start ? [params.start] : [];
    const pool = params.start ? [...list.filter((c) => c !== params.start)] : list;
    const candidates = [...allOrders(pool)].map((o) => [...fixed, ...o]);
    let min = Infinity;
    for (const c of candidates) min = Math.min(min, totals(c, params.roundTrip === true).hours);
    const tied = candidates.filter((c) => totals(c, params.roundTrip === true).hours === min).sort((a, b) => a.join('\u0000').toLowerCase().localeCompare(b.join('\u0000').toLowerCase()));
    const r = optimizeOrder(params);
    assert.equal(r.bestTravelHours, min, `${JSON.stringify(params)} best hours`);
    assert.ok(tied.some((c) => JSON.stringify(c) === JSON.stringify(r.bestOrder)), `${JSON.stringify(params)} best order is among the minima`);
    assert.deepEqual(r.bestOrder, tied[0], `${JSON.stringify(params)} alphabetical tie-break`);
  }
});

test('8 cities: the full 40,320-order search runs and no order beats it', () => {
  assert.equal(ORDER_MAX_CITIES, 8);
  assert.equal(ORDER_MAX_PERMUTATIONS, 40320);
  const eight = ['Lisbon', 'Porto', 'Madrid', 'Seville', 'Barcelona', 'Paris', 'Rome', 'Florence'];
  const r = optimizeOrder({ cities: eight });
  assert.equal(r.bestOrder.length, 8);
  assert.deepEqual([...r.bestOrder].sort(), [...eight].sort());
  assert.equal(r.legs.length, 7);
  assert.ok(r.bestTravelHours <= r.inputTravelHours);
  assert.equal(r.savingHours, round(r.inputTravelHours - r.bestTravelHours, 1));
  assert.equal(r.bestTravelHours, totals(r.bestOrder).hours);
  // The same set in another input order finds the same best order.
  const reversed = optimizeOrder({ cities: [...eight].reverse() });
  assert.deepEqual(reversed.bestOrder, r.bestOrder);
  assert.equal(reversed.bestTravelHours, r.bestTravelHours);
  // With a start fixed only 7! = 5,040 orders are searched, and the best order starts there.
  const started = optimizeOrder({ cities: eight, start: 'Rome' });
  assert.equal(started.bestOrder[0], 'Rome');
  assert.equal(started.bestOrder.length, 8);
  const fromStart = optimizeOrder({ cities: eight, start: 'Lisbon' });
  assert.deepEqual(fromStart.bestOrder, r.bestOrder, 'the alphabetical best already starts at Lisbon');
});

test('input handling: one city, nine cities, duplicates, unknown city, text list, ids, fuzzy and country names, days, travellers and pace', () => {
  const one = ['Tokyo'];
  assert.throws(() => optimizeOrder({ cities: one }), (e: unknown) => {
    assert.ok(e instanceof PlanError);
    assert.equal((e as Error).message, 'At least 2 cities are needed to compare orders (got 1: Tokyo). Give 2 to 8 cities, for example ["Lisbon", "Porto"].');
    return true;
  });
  planError(() => optimizeOrder({ cities: [] }), 'Give 2 to 8 cities to put in the best order, for example ["Lisbon", "Porto"].');
  planError(() => optimizeOrder({ cities: '   ' }), /^Give 2 to 8 cities/);

  const nine = ['Tokyo', 'Kyoto', 'Osaka', 'Seoul', 'Beijing', 'Bangkok', 'Dubai', 'Paris', 'Rome'];
  assert.throws(() => optimizeOrder({ cities: nine }), (e: unknown) => {
    assert.ok(e instanceof PlanError);
    assert.equal(
      (e as Error).message,
      'Too many cities: optimize_order checks every order up to 8 cities (40,320 orders at most); got 9. Split the trip into groups of 8 or fewer.',
    );
    return true;
  });
  planError(() => optimizeOrder({ cities: nine.join(' and ') }), /^Too many cities: .*got 9\./);

  planError(() => optimizeOrder({ cities: ['Tokyo', 'Tokyo'] }), /^At least 2 different cities are needed to compare orders/);
  assert.throws(() => optimizeOrder({ cities: ['Atlantis', 'Madrid'] }), (e: unknown) => {
    assert.ok(e instanceof PlanError);
    assert.match((e as Error).message, /^Not in the TripCanvas dataset yet: Atlantis\. Did you mean: .*\?$/);
    return true;
  });
  planError(() => optimizeOrder({ cities: ['Lisbon', 'Atlantis', 'Narnia'] }), /^Not in the TripCanvas dataset yet: Atlantis, Narnia\./);

  // Text input, ids, aliases, small typos and a country (its best-covered city, with a note).
  const text = optimizeOrder({ cities: 'Florence, Rome and Venice' });
  assert.deepEqual(text.bestOrder, ['Rome', 'Florence', 'Venice']);
  const ids = optimizeOrder({ cities: ['florence', 'rome', 'venice'] });
  assert.deepEqual(ids.bestOrder, text.bestOrder);
  assert.equal(ids.notes, undefined);
  const fuzzy = optimizeOrder({ cities: ['Florence', 'Rhome', 'Venice'] });
  assert.deepEqual(fuzzy.bestOrder, ['Rome', 'Florence', 'Venice']);
  assert.deepEqual(fuzzy.notes, ['Read "Rhome" as Rome.']);
  const dup = optimizeOrder({ cities: ['Florence', 'Rome', 'Florence', 'Venice'] });
  assert.deepEqual(dup.bestOrder, ['Rome', 'Florence', 'Venice']);
  assert.deepEqual(dup.notes, ['Florence was listed twice; kept it once.']);
  const country = optimizeOrder({ cities: ['Portugal', 'Madrid', 'Porto'] });
  assert.deepEqual(country.bestOrder, ['Lisbon', 'Madrid', 'Porto']);
  assert.deepEqual(country.notes, ['Portugal is a country, so Lisbon (its best-covered city) was used.']);
  const countryDup = optimizeOrder({ cities: ['Portugal', 'Madrid', 'Lisbon'] });
  assert.deepEqual(countryDup.bestOrder, ['Lisbon', 'Madrid']);
  assert.deepEqual(countryDup.notes, ['Portugal is a country, so Lisbon (its best-covered city) was used.', 'Lisbon was listed twice; kept it once.']);

  // days, travellers and pace: defaults, boundaries, and clear errors when out of range.
  const d = optimizeOrder(F3);
  assert.equal(d.days, ORDER_DEFAULT_DAYS);
  assert.equal(d.travellers, ORDER_DEFAULT_TRAVELLERS);
  assert.equal(d.pace, 'balanced');
  assert.equal(optimizeOrder({ ...F3, days: 1 }).days, 1);
  assert.equal(optimizeOrder({ ...F3, days: 60 }).days, 60);
  assert.equal(optimizeOrder({ ...F3, travellers: 6 }).savingCostUSD, 126);
  assert.equal(optimizeOrder({ ...F3, pace: 'relaxed' }).pace, 'relaxed');
  assert.equal(optimizeOrder({ ...F3, pace: 'packed' }).pace, 'packed');
  planError(() => optimizeOrder({ ...F3, days: 0 }), 'days must be a whole number from 1 to 60.');
  planError(() => optimizeOrder({ ...F3, days: 61 }), 'days must be a whole number from 1 to 60.');
  planError(() => optimizeOrder({ ...F3, days: 2.5 }), 'days must be a whole number from 1 to 60.');
  planError(() => optimizeOrder({ ...F3, travellers: 0 }), 'travellers must be a whole number from 1 to 6.');
  planError(() => optimizeOrder({ ...F3, travellers: 7 }), 'travellers must be a whole number from 1 to 6.');
  planError(() => optimizeOrder({ ...F3, travellers: 1.5 }), 'travellers must be a whole number from 1 to 6.');
  planError(() => optimizeOrder({ ...F3, pace: 'fast' as unknown as OptimizeOrderParams['pace'] }), 'pace must be one of relaxed, balanced, packed.');
  planError(() => optimizeOrder({ ...F3, roundTrip: 'yes' as unknown as boolean }), 'roundTrip must be true or false.');
});

test('deterministic: repeated calls and shuffled inputs give byte-identical results', () => {
  for (const params of [F3, F4, { ...F4, roundTrip: true, start: 'London' }, { cities: ['Madrid', 'Porto', 'Lisbon'], roundTrip: true }]) {
    const a = optimizeOrder(params);
    const b = optimizeOrder(params);
    assert.deepEqual(a, b);
    assert.equal(optimizeOrderSummary(a), optimizeOrderSummary(b));
    assert.equal(JSON.stringify(a), JSON.stringify(b));
  }
  // The order the caller typed does not change the best order (only inputOrder and the comparison).
  const a = optimizeOrder(F4);
  const b = optimizeOrder({ cities: ['Brussels', 'Amsterdam', 'London', 'Paris'] });
  assert.deepEqual(a.bestOrder, b.bestOrder);
  assert.equal(a.bestTravelHours, b.bestTravelHours);
  assert.notDeepEqual(a.inputOrder, b.inputOrder);
  // Ties go to the alphabetically first sequence, whatever order the cities were listed in.
  const names = ['Venice', 'Rome', 'Florence'];
  const expected = ['Rome', 'Florence', 'Venice'];
  for (const perm of allOrders(names)) {
    const r = optimizeOrder({ cities: perm });
    assert.deepEqual(r.bestOrder, expected, `input ${perm.join(' → ')}`);
  }
});

test('MCP: text equals the summary, structuredContent carries the result plus dataQuality, and bad input is an isError with a clear message', async () => {
  const { client, close } = await connect();
  try {
    const res = (await client.callTool({ name: 'optimize_order', arguments: { cities: ['Florence', 'Rome', 'Venice'] } })) as ToolResult;
    assert.ok(!res.isError, res.content[0].text);
    const sc = res.structuredContent!;
    const direct = optimizeOrder({ cities: ['Florence', 'Rome', 'Venice'] });
    assert.equal(res.content[0].text, optimizeOrderSummary(direct));
    assert.deepEqual({ ...sc, dataQuality: undefined }, { ...direct, dataQuality: undefined });
    assert.equal(sc.dataQuality?.estimates, true);
    for (const key of ['inputOrder', 'bestOrder', 'inputTravelHours', 'bestTravelHours', 'savingHours', 'savingCostUSD', 'legs', 'roundTrip']) {
      assert.ok(key in sc, `structuredContent has ${key}`);
    }
    assert.deepEqual(Object.keys(sc).sort(), [
      'bestCostUSD',
      'bestOrder',
      'bestTravelHours',
      'dataQuality',
      'days',
      'inputCostUSD',
      'inputOrder',
      'inputTravelHours',
      'kind',
      'legs',
      'pace',
      'roundTrip',
      'savingCostPerPersonUSD',
      'savingCostUSD',
      'savingHours',
      'travellers',
    ]);
    assert.deepEqual(Object.keys(sc.legs[0]).sort(), ['alternatives', 'co2Kg', 'costUSD', 'distanceKm', 'from', 'fromId', 'hours', 'mode', 'to', 'toId']);
    assert.match(res.content[0].text!, /^Best order for Rome, Florence and Venice \(7 days, 2 travellers, balanced pace, mid tier\):$/m);
    assert.match(res.content[0].text!, /^Saving: 1\.7 h and \$42 \(\$21 per person\)\.$/m);
    assert.match(res.content[0].text!, /^1\. Rome → Florence: train, 2\.0 h, \$37\.$/m);

    // Already-best and round-trip cases over MCP.
    const best = (await client.callTool({ name: 'optimize_order', arguments: { cities: ['Lisbon', 'Madrid', 'Porto'], travellers: 3 } })) as ToolResult;
    assert.ok(!best.isError);
    assert.equal(best.structuredContent?.savingHours, 0);
    assert.equal(best.structuredContent?.savingCostUSD, 0);
    assert.equal(best.structuredContent?.travellers, 3);
    assert.match(best.content[0].text!, /Your order is already the best/);
    const rt = (await client.callTool({ name: 'optimize_order', arguments: { cities: ['Paris', 'London', 'Amsterdam', 'Brussels'], roundTrip: true, start: 'London' } })) as ToolResult;
    assert.ok(!rt.isError);
    assert.equal(rt.structuredContent?.roundTrip, true);
    assert.equal(rt.structuredContent?.start, 'London');
    assert.equal(rt.structuredContent?.legs.length, 4);
    assert.equal(rt.structuredContent?.legs[3].return, true);

    // Invalid inputs: one city, nine cities, unknown city, start outside the list, bad days, bad travellers.
    const errors: Array<[Record<string, unknown>, RegExp]> = [
      [{ cities: ['Tokyo'] }, /^At least 2 cities are needed to compare orders \(got 1: Tokyo\)/],
      [{ cities: 'Tokyo' }, /^At least 2 cities are needed to compare orders/],
      [{ cities: ['Tokyo', 'Kyoto', 'Osaka', 'Seoul', 'Beijing', 'Bangkok', 'Dubai', 'Paris', 'Rome'] }, /at most 8 items|cities/],
      [{ cities: 'Tokyo and Kyoto and Osaka and Seoul and Beijing and Bangkok and Dubai and Paris and Rome' }, /^Too many cities: .*got 9\./],
      [{ cities: ['Atlantis', 'Madrid'] }, /^Not in the TripCanvas dataset yet: Atlantis/],
      [{ cities: ['Lisbon', 'Porto'], start: 'Madrid' }, /^start must be one of the cities in the list: Lisbon and Porto \(got "Madrid"\)\.$/],
      [{ cities: ['Lisbon', 'Porto'], days: 0 }, /days/],
      [{ cities: ['Lisbon', 'Porto'], travellers: 7 }, /travellers/],
      [{ cities: ['Lisbon', 'Porto'], pace: 'fast' }, /pace/],
      [{ cities: ['Lisbon', 'Porto'], roundTrip: 'yes' }, /roundTrip/],
      [{}, /cities/],
    ];
    for (const [args, want] of errors) {
      const err = (await client.callTool({ name: 'optimize_order', arguments: args })) as ToolResult;
      assert.equal(err.isError, true, JSON.stringify(args));
      assert.match(err.content[0].text ?? '', want, err.content[0].text);
    }
    // Schema refusals name the field.
    for (const args of [{ cities: ['Tokyo', 'Kyoto', 'Osaka', 'Seoul', 'Beijing', 'Bangkok', 'Dubai', 'Paris', 'Rome'] }, { cities: [] }, {}]) {
      const err = (await client.callTool({ name: 'optimize_order', arguments: args })) as ToolResult;
      assert.equal(err.isError, true);
      assert.match(err.content[0].text ?? '', /^Input validation error: Invalid arguments for tool optimize_order/, err.content[0].text);
    }
  } finally {
    await close();
  }
});

test('summary notes the count of travellers and lists every leg mode and hours in order', () => {
  const r = optimizeOrder({ cities: ['London', 'Paris', 'Brussels'], start: 'Brussels', travellers: 3, days: 5, pace: 'relaxed' });
  const text = optimizeOrderSummary(r);
  const lines = text.split('\n');
  assert.equal(lines[0], 'Best order for Brussels, Paris and London (5 days, 3 travellers, relaxed pace, mid tier, starting at Brussels):');
  assert.equal(lines[1], 'Your order: Brussels → London → Paris — 5.3 h, $291 for 3 travellers ($97 per person).');
  assert.equal(lines[2], 'Best order: Brussels → Paris → London — 4.7 h, $273 for 3 travellers ($91 per person).');
  assert.equal(lines[3], 'Saving: 0.6 h and $18 ($6 per person).');
  assert.equal(lines[4], 'Legs of the best order (per person, mid tier):');
  assert.equal(lines[5], '1. Brussels → Paris: train, 1.9 h, $41.');
  assert.equal(lines[6], '2. Paris → London: train, 2.8 h, $50.');
  assert.ok(lines[lines.length - 1].startsWith('Costs and times are planning estimates'));
  assert.ok(text.endsWith(DISCLAIMER));
});
