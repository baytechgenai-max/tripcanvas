// Suggest a trip (round 36): `suggest_trip` ranks up to five destinations for a month and optional
// days, budget, party size, region and interests. Each suggestion says whether the month is among
// the city's best months, the estimated mid-tier cost for the party, whether it fits the budget,
// the top sights, one or two suggested cities and a short reason.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { allDestinations } from '../src/data.js';
import { PlanError, planTrip } from '../src/engine/planner.js';
import { DISCLAIMER } from '../src/engine/provenance.js';
import { railReach } from '../src/engine/rail.js';
import {
  BEST_MONTH_BONUS,
  SECOND_CITY_MIN_DAYS,
  SUGGEST_DEFAULT_DAYS,
  SUGGEST_DEFAULT_TRAVELLERS,
  SUGGEST_MAX_RESULTS,
  SUGGEST_TIER,
  parseMonth,
  suggestTrip,
  suggestTripSummary,
  type SuggestTripParams,
} from '../src/engine/suggest.js';
import { VIEW_URI, createServer } from '../src/server.js';
import type { Destination, SuggestTripResult } from '../src/types.js';

const dests = allDestinations();
const byName = new Map(dests.map((d) => [d.name, d]));

async function connect() {
  const server = createServer();
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'suggest-trip-test', version: '0' });
  await Promise.all([server.connect(a), client.connect(b)]);
  return { client, close: () => client.close() };
}

type ToolResult = {
  isError?: boolean;
  content: Array<{ type: string; text?: string }>;
  structuredContent?: SuggestTripResult & { dataQuality?: { estimates: boolean; verifiedSights: number; totalSights: number } };
};

const matchesInterest = (d: Destination, t: string): boolean =>
  d.tags.includes(t) || d.pois.some((p) => p.tags.includes(t) || p.category === t);

test('parseMonth reads numbers and month names, and refuses anything else', () => {
  for (let m = 1; m <= 12; m++) assert.equal(parseMonth(m), m);
  assert.equal(parseMonth('April'), 4);
  assert.equal(parseMonth(' april '), 4);
  assert.equal(parseMonth('APR'), 4);
  assert.equal(parseMonth('Oct'), 10);
  assert.equal(parseMonth('sept'), 9);
  assert.equal(parseMonth('December'), 12);
  assert.equal(parseMonth('10'), 10);
  for (const bad of [0, 13, 1.5, -1, '', '   ', 'Foo', 'Mondy', 4.2]) {
    assert.throws(() => parseMonth(bad), (e: unknown) => e instanceof PlanError, `parseMonth(${JSON.stringify(bad)}) throws`);
  }
  assert.throws(() => parseMonth('Foo'), /Unknown month "Foo"/);
  assert.throws(() => parseMonth(13), /whole number from 1 to 12/);
});

test('suggest_trip is registered read-only, closed-world and points at the view', async () => {
  const { client, close } = await connect();
  try {
    const tool = (await client.listTools()).tools.find((t) => t.name === 'suggest_trip');
    assert.ok(tool, 'suggest_trip is registered');
    assert.equal(tool.annotations?.readOnlyHint, true);
    assert.equal(tool.annotations?.openWorldHint, false);
    assert.deepEqual(tool._meta?.ui, { resourceUri: VIEW_URI }, 'suggest_trip shows its results in the view');
    const props = tool.inputSchema.properties as Record<string, { description?: string }>;
    assert.deepEqual(Object.keys(props).sort(), ['budget', 'days', 'interests', 'month', 'region', 'travellers']);
    assert.deepEqual([...(tool.inputSchema.required ?? [])], ['month'], 'month is required');
    assert.match(tool.description ?? '', /up to 5 destinations/i);
    assert.match(tool.description ?? '', /best months/);
  } finally {
    await close();
  }
});

test('month fit: the top suggestions have the month among their best months, and the month changes the list', () => {
  for (const month of [1, 4, 7, 10]) {
    const r = suggestTrip({ month });
    assert.equal(r.destinations.length, SUGGEST_MAX_RESULTS);
    for (const d of r.destinations) {
      assert.equal(d.bestMonth, true, `${d.name} in month ${month}`);
      assert.ok(d.bestMonths.includes(month), `${d.name}'s best months include ${month}`);
      assert.match(d.reason, /is among its best months/);
    }
  }
  const april = suggestTrip({ month: 'April' }).destinations.map((d) => d.name);
  const january = suggestTrip({ month: 1 }).destinations.map((d) => d.name);
  assert.notDeepEqual(april, january, 'April and January suggest different destinations');
  assert.equal(suggestTrip({ month: 'April' }).query.month, 4);
  assert.equal(suggestTrip({ month: 'April' }).query.monthName, 'April');
  assert.equal(suggestTrip({ month: 'April' }).query.days, SUGGEST_DEFAULT_DAYS);
  assert.equal(suggestTrip({ month: 'April' }).query.travellers, SUGGEST_DEFAULT_TRAVELLERS);
});

test('scoring: a best month outranks the same city out of season, and ties sort by name', () => {
  const base = byName.get('Tokyo')!;
  const make = (id: string, name: string, bestMonths: number[]): Destination => ({ ...base, id, name, bestMonths });
  const alpha = make('alpha', 'Alpha', [4]);
  const beta = make('beta', 'Beta', [4]);
  const off = make('off', 'Aardvark', [10]);
  // Equal data: Alpha and Beta tie on score, so name decides; both beat Aardvark, whose April is off-season.
  const r = suggestTrip({ month: 4, days: 3 }, [off, beta, alpha]);
  assert.deepEqual(r.destinations.map((d) => d.name), ['Alpha', 'Beta', 'Aardvark']);
  assert.equal(r.destinations[0].score, r.destinations[1].score);
  assert.ok(r.destinations[0].score > r.destinations[2].score);
  const monthGap = r.destinations[0].score - r.destinations[2].score;
  assert.ok(monthGap >= BEST_MONTH_BONUS - 0.01, `best-month bonus applied (gap ${monthGap})`);
  assert.equal(r.destinations[2].bestMonth, false);
  assert.match(r.destinations[2].reason, /is not among its best months/);
});

test('deterministic ordering: repeated calls agree, sorted by score then name', () => {
  const a = suggestTrip({ month: 4, days: 7, region: 'Europe' });
  const b = suggestTrip({ month: 4, days: 7, region: 'Europe' });
  assert.deepEqual(a, b);
  for (let i = 1; i < a.destinations.length; i++) {
    const prev = a.destinations[i - 1];
    const cur = a.destinations[i];
    assert.ok(prev.score > cur.score || (prev.score === cur.score && prev.name.localeCompare(cur.name) <= 0), `${prev.name} before ${cur.name}`);
  }
});

test('budget filters and annotates: only trips that fit are kept, and headroom lifts cheaper ones', () => {
  const all = suggestTrip({ month: 4, days: 7, travellers: 2 });
  assert.ok(all.destinations.every((d) => d.budgetFit === null), 'no budget gives budgetFit null');
  assert.ok(all.destinations.some((d) => d.estimatedCost > 1500), 'some April options cost more than $1,500');

  const within = suggestTrip({ month: 4, days: 7, travellers: 2, budget: 1500 });
  assert.equal(within.query.budget, 1500);
  assert.ok(within.destinations.length > 0);
  for (const d of within.destinations) {
    assert.equal(d.budgetFit, true, `${d.name} fits`);
    assert.ok(d.estimatedCost <= 1500, `${d.name} costs ${d.estimatedCost}`);
    assert.match(d.reason, /within your \$1,500 budget/);
  }
  // The expensive April option is filtered out; cheaper in-season cities take its place.
  assert.ok(all.destinations.some((d) => d.name === 'Los Angeles'), 'Los Angeles is in the unfiltered April top 5');
  assert.ok(!within.destinations.some((d) => d.name === 'Los Angeles'), 'the $3,010 Los Angeles trip is filtered out by a $1,500 budget');

  // A budget that nothing fits: the cheapest come back, all marked over budget, with a note.
  const tiny = suggestTrip({ month: 4, days: 7, travellers: 2, budget: 100 });
  assert.equal(tiny.destinations.length, SUGGEST_MAX_RESULTS);
  for (const d of tiny.destinations) {
    assert.equal(d.budgetFit, false);
    assert.ok(d.estimatedCost > 100);
    assert.match(d.reason, /over your \$100 budget/);
  }
  for (let i = 1; i < tiny.destinations.length; i++) {
    assert.ok(tiny.destinations[i - 1].estimatedCost <= tiny.destinations[i].estimatedCost, 'cheapest first when nothing fits');
  }
  assert.ok(tiny.notes?.some((n) => /Nothing fits a \$100 budget/.test(n)));

  // A generous budget keeps the in-season leaders; the bonus is small enough not to bury them.
  const generous = suggestTrip({ month: 4, days: 7, travellers: 2, budget: 5000 });
  assert.equal(generous.destinations.length, SUGGEST_MAX_RESULTS);
  assert.ok(generous.destinations.every((d) => d.budgetFit === true));
});

test('days change the cost estimate, and the estimate is the mid-tier plan for the suggested cities', () => {
  const short = suggestTrip({ month: 4, days: 5, region: 'Japan', travellers: 2 });
  const long = suggestTrip({ month: 4, days: 12, region: 'Japan', travellers: 2 });
  const tokyoShort = short.destinations.find((d) => d.name === 'Tokyo')!;
  const tokyoLong = long.destinations.find((d) => d.name === 'Tokyo')!;
  assert.ok(tokyoShort && tokyoLong, 'Tokyo is suggested for Japan in April at 5 and 12 days');
  assert.ok(tokyoLong.estimatedCost > tokyoShort.estimatedCost, `${tokyoLong.estimatedCost} > ${tokyoShort.estimatedCost}`);
  for (const [days, d] of [[5, tokyoShort], [12, tokyoLong]] as const) {
    const trip = planTrip(
      { destinations: d.cities.map((name) => ({ query: name })), days, travellers: 2, style: SUGGEST_TIER },
      dests,
    );
    assert.equal(d.estimatedCost, trip.budget.total, `${days}-day estimate matches plan_trip at mid tier`);
    assert.match(d.reason, new RegExp(`Estimated \\$${d.estimatedCost.toLocaleString('en-US')} for ${days} days for 2 travellers at mid tier`));
  }
  // Travellers also move the estimate, for the whole party.
  const one = suggestTrip({ month: 4, days: 5, region: 'Japan', travellers: 1 }).destinations.find((d) => d.name === 'Tokyo')!;
  const four = suggestTrip({ month: 4, days: 5, region: 'Japan', travellers: 4 }).destinations.find((d) => d.name === 'Tokyo')!;
  assert.ok(four.estimatedCost > one.estimatedCost);
});

test('region narrows to a continent or a country, and an interest word is read as an interest', () => {
  const japan = suggestTrip({ month: 4, days: 7, region: 'Japan' });
  assert.equal(japan.query.region, 'Japan');
  assert.equal(japan.destinations.length, SUGGEST_MAX_RESULTS);
  for (const d of japan.destinations) assert.equal(d.country, 'Japan');

  const europe = suggestTrip({ month: 6, days: 5, region: 'europe' });
  assert.equal(europe.query.region, 'europe');
  for (const d of europe.destinations) assert.equal(d.region, 'europe');

  const alias = suggestTrip({ month: 4, days: 7, region: 'UK' });
  for (const d of alias.destinations) assert.equal(d.country, 'United Kingdom');

  // "beach" is not a region: it becomes an interest and still narrows the list.
  const beach = suggestTrip({ month: 7, days: 7, region: 'beach' });
  assert.equal(beach.query.region, undefined);
  assert.deepEqual(beach.query.interests, ['beach']);
  for (const d of beach.destinations) {
    assert.ok(matchesInterest(byName.get(d.name)!, 'beach'), `${d.name} matches beach`);
    assert.match(d.reason, /beach/);
  }

  assert.throws(() => suggestTrip({ month: 4, region: 'Atlantis' }), (e: unknown) => e instanceof PlanError && /Unknown region "Atlantis"/.test(e.message));
});

test('interests narrow the pool; unknown interests are reported and ignored', () => {
  const beach = suggestTrip({ month: 7, days: 7, interests: 'beach' });
  assert.deepEqual(beach.query.interests, ['beach']);
  assert.ok(beach.destinations.length > 0);
  for (const d of beach.destinations) {
    assert.ok(matchesInterest(byName.get(d.name)!, 'beach'), `${d.name} matches beach`);
    assert.match(d.reason, /Strong for beach|Has beach options/);
  }
  const foodHistory = suggestTrip({ month: 10, days: 5, interests: ['food', 'history'] });
  for (const d of foodHistory.destinations) {
    const x = byName.get(d.name)!;
    assert.ok(matchesInterest(x, 'food') || matchesInterest(x, 'history'), `${d.name} matches food or history`);
  }
  // An unknown interest does not empty the list; it is named in a note and the month decides.
  const unknown = suggestTrip({ month: 4, days: 7, interests: 'zzz' });
  assert.equal(unknown.destinations.length, SUGGEST_MAX_RESULTS);
  assert.ok(unknown.notes?.some((n) => /Nothing is tagged "zzz"/.test(n)));
});

test('suggested cities: one city on a short trip, two linked by train from 4 days', () => {
  const short = suggestTrip({ month: 4, days: 2, region: 'Japan' });
  for (const d of short.destinations) assert.equal(d.cities.length, 1);
  const long = suggestTrip({ month: 4, days: 7, region: 'Japan' });
  const tokyo = long.destinations.find((d) => d.name === 'Tokyo')!;
  assert.equal(tokyo.cities.length, 2, `${SECOND_CITY_MIN_DAYS}+ days adds a partner city when a train links one`);
  assert.equal(tokyo.cities[0], 'Tokyo');
  const partner = byName.get(tokyo.cities[1])!;
  assert.ok(partner, 'the partner is a dataset city');
  assert.ok(railReach('tokyo').some((r) => r.id === partner.id), 'the partner is reachable by train from Tokyo');
  assert.match(tokyo.reason, new RegExp(`Suggested cities: Tokyo and ${partner.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\.`));
});

test('bad input is a clear PlanError, never a crash', () => {
  const cases: Array<[SuggestTripParams, RegExp]> = [
    [{ month: 'Foo' }, /Unknown month "Foo"/],
    [{ month: 13 }, /whole number from 1 to 12/],
    [{ month: 0 }, /whole number from 1 to 12/],
    [{ month: '' }, /Give a month/],
    [{ month: 4, days: 0 }, /days must be a whole number from 1 to 21/],
    [{ month: 4, days: 22 }, /days must be a whole number from 1 to 21/],
    [{ month: 4, days: 2.5 }, /days must be a whole number from 1 to 21/],
    [{ month: 4, budget: 0 }, /budget must be a positive number/],
    [{ month: 4, budget: -10 }, /budget must be a positive number/],
    [{ month: 4, travellers: 0 }, /travellers must be a whole number from 1 to 6/],
    [{ month: 4, travellers: 7 }, /travellers must be a whole number from 1 to 6/],
    [{ month: 4, region: 'Atlantis' }, /Unknown region "Atlantis"/],
  ];
  for (const [params, re] of cases) {
    assert.throws(() => suggestTrip(params), (e: unknown) => e instanceof PlanError && re.test(e.message), JSON.stringify(params));
  }
});

test('MCP: text and structuredContent agree, and bad months come back as isError', async () => {
  const { client, close } = await connect();
  try {
    const args = { month: 'April', days: 7, travellers: 2, budget: 2500, region: 'Japan' };
    const res = (await client.callTool({ name: 'suggest_trip', arguments: args })) as ToolResult;
    assert.ok(!res.isError, res.content[0]?.text);
    const sc = res.structuredContent!;
    const text = res.content[0].text!;
    assert.equal(sc.kind, 'suggest');
    assert.equal(sc.dataQuality?.estimates, true);
    assert.deepEqual(sc.query, { month: 4, monthName: 'April', days: 7, travellers: 2, budget: 2500, region: 'Japan', interests: [] });
    assert.ok(sc.destinations.length > 0 && sc.destinations.length <= SUGGEST_MAX_RESULTS);
    // The text is the summary of exactly the structured result.
    assert.equal(text, suggestTripSummary(sc));
    assert.match(text, /^Where to go in April for 7 days \(2 travellers, mid tier, budget \$2,500, region Japan\):/);
    for (const d of sc.destinations) {
      assert.equal(typeof d.name, 'string');
      assert.equal(typeof d.country, 'string');
      assert.equal(typeof d.score, 'number');
      assert.equal(typeof d.bestMonth, 'boolean');
      assert.equal(typeof d.estimatedCost, 'number');
      assert.equal(d.budgetFit, true);
      const city = byName.get(d.name)!;
      assert.equal(d.lat, city.lat, `${d.name} carries its latitude for the globe`);
      assert.equal(d.lon, city.lon, `${d.name} carries its longitude for the globe`);
      assert.ok(Array.isArray(d.sights) && d.sights.length > 0 && d.sights.length <= 3);
      assert.ok(Array.isArray(d.cities) && d.cities.length >= 1 && d.cities.length <= 2);
      assert.ok(d.reason.includes(`Estimated $${d.estimatedCost.toLocaleString('en-US')}`));
      assert.ok(d.reason.includes(`Suggested ${d.cities.length === 1 ? 'city' : 'cities'}: ${d.cities.join(' and ')}.`));
      const line = text.split('\n').find((l) => l.includes(`${d.name}, ${d.country} — score `));
      assert.ok(line, `text has a line for ${d.name}`);
      assert.ok(line!.endsWith(d.reason), 'the line carries the same reason');
    }
    assert.ok(text.endsWith(DISCLAIMER));

    for (const bad of [{ month: 'Smarch' }, { month: 13 }, { month: 4, days: 99 }, { month: 4, region: 'Atlantis' }]) {
      const err = (await client.callTool({ name: 'suggest_trip', arguments: bad })) as ToolResult;
      assert.equal(err.isError, true, `${JSON.stringify(bad)} is an error`);
      assert.ok((err.content[0]?.text ?? '').length > 10);
      assert.equal(err.structuredContent, undefined);
    }
    const unknownMonth = (await client.callTool({ name: 'suggest_trip', arguments: { month: 'Smarch' } })) as ToolResult;
    assert.match(unknownMonth.content[0].text!, /Unknown month "Smarch"/);
  } finally {
    await close();
  }
});
