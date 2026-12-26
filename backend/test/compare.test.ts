// Compare two trips (round 31): `compare_trips` plans two `plan_trip` requests with the same engine
// and reports them side by side — cities in order, days, the three budget tiers (total and per
// person), inter-city travel (mode and hours), sights and the first city's climate — with a compact
// table and the differences, always A minus B (so a negative budget difference is A cheaper).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { allDestinations } from '../src/data.js';
import { COMPARE_TIERS, CompareError, compareSummary, compareTrips, type CompareResult } from '../src/engine/compare.js';
import { PlanError, planTrip, type PlanInput } from '../src/engine/planner.js';
import { createServer, VIEW_URI } from '../src/server.js';

async function connect() {
  const server = createServer();
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'compare-test', version: '0' });
  await Promise.all([server.connect(a), client.connect(b)]);
  return { client, close: () => client.close() };
}

type ToolResult = {
  isError?: boolean;
  content: Array<{ type: string; text?: string }>;
  structuredContent?: CompareResult & { dataQuality?: { estimates: boolean; verifiedSights: number; totalSights: number } };
};

const A: PlanInput = { destinations: ['Tokyo', 'Kyoto'], days: 6, startDate: '2027-04-12', interests: ['food'] };
const B: PlanInput = { destinations: ['Lisbon', 'Porto'], days: 5, month: 5, travellers: 3, budgetUSD: 2500 };

test('compare_trips lists the tool as read-only, closed-world and attached to the view', async () => {
  const { client, close } = await connect();
  try {
    const tool = (await client.listTools()).tools.find((t) => t.name === 'compare_trips');
    assert.ok(tool, 'compare_trips is registered');
    assert.equal(tool.annotations?.readOnlyHint, true);
    assert.equal(tool.annotations?.openWorldHint, false);
    assert.deepEqual(tool._meta?.ui, { resourceUri: VIEW_URI }, 'compare_trips shows its results in the view (round 38)');
    const props = tool.inputSchema.properties as Record<string, { required?: string[] }>;
    assert.deepEqual(Object.keys(props).sort(), ['a', 'b']);
    assert.deepEqual([...(tool.inputSchema.required ?? [])].sort(), ['a', 'b'], 'both requests are required');
    assert.deepEqual([...(props.a.required ?? [])], ['destinations'], 'each side has the plan_trip shape');
  } finally {
    await close();
  }
});

test('each side carries the must-see sights the request listed, in planning order (round 38)', async () => {
  const { client, close } = await connect();
  try {
    const withMust: PlanInput = { ...A, mustSee: ['Fushimi Inari Taisha', 'Senso-ji Temple'] };
    const withMustB: PlanInput = { ...B, mustSee: ['Belem Tower'] };
    const res = (await client.callTool({ name: 'compare_trips', arguments: { a: withMust, b: withMustB } })) as ToolResult;
    assert.ok(!res.isError, res.content[0].text);
    const sc = res.structuredContent!;
    const ta = planTrip(withMust);
    const tb = planTrip(withMustB);
    const ordered = (t: ReturnType<typeof planTrip>) => [...new Set(t.days.flatMap((d) => d.stops).filter((s) => s.mustSee).map((s) => s.name))];
    assert.deepEqual(sc.a.mustSee, ordered(ta));
    assert.deepEqual(sc.b.mustSee, ordered(tb));
    assert.ok(sc.a.mustSee.includes('Fushimi Inari Taisha') && sc.a.mustSee.includes('Senso-ji Temple'), JSON.stringify(sc.a.mustSee));
    assert.deepEqual(sc.b.mustSee, ['Belem Tower']);
    // Without mustSee in the request the field is still there, empty (additive, backward compatible).
    const plain = ((await client.callTool({ name: 'compare_trips', arguments: { a: A, b: B } })) as ToolResult).structuredContent!;
    assert.deepEqual(plain.a.mustSee, []);
    assert.deepEqual(plain.b.mustSee, []);
  } finally {
    await close();
  }
});

test('two valid trips: structuredContent and the table carry the same numbers plan_trip gives', async () => {
  const { client, close } = await connect();
  try {
    const res = (await client.callTool({ name: 'compare_trips', arguments: { a: A, b: B } })) as ToolResult;
    assert.ok(!res.isError, res.content[0].text);
    const sc = res.structuredContent!;
    assert.equal(sc.kind, 'comparison');
    const tripA = planTrip(A);
    const tripB = planTrip(B);
    const today = allDestinations();
    for (const [side, trip, input] of [['a', tripA, A], ['b', tripB, B]] as const) {
      const got = sc[side];
      assert.equal(got.title, trip.title, `${side}: title`);
      assert.deepEqual(got.cities, trip.cities.map((c) => c.name), `${side}: cities in order`);
      assert.equal(got.days, trip.totalDays, `${side}: days`);
      assert.equal(got.sights, trip.totals.stops, `${side}: sights`);
      assert.equal(got.budget.tier, trip.budget.tier, `${side}: chosen tier`);
      assert.equal(got.budget.travelers, trip.budget.travelers, `${side}: party`);
      // Each tier's total is plan_trip's own alternatives figure; per person is that split by the party.
      for (const tier of COMPARE_TIERS) {
        const t = got.budget.tiers[tier];
        assert.equal(t.total, trip.budget.alternatives[tier], `${side} ${tier}: total`);
        assert.equal(t.perPerson, Math.round(trip.budget.alternatives[tier] / trip.budget.travelers), `${side} ${tier}: per person`);
        assert.equal(t.perPersonPerDay, Math.round(trip.budget.alternatives[tier] / trip.budget.travelers / trip.totalDays), `${side} ${tier}: per person per day`);
      }
      assert.deepEqual(got.budget.chosen, got.budget.tiers[trip.budget.tier], `${side}: chosen tier is its own figures`);
      assert.equal(got.budget.chosen.total, trip.budget.total);
      assert.equal(got.budget.chosen.perPerson, trip.budget.perPerson);
      assert.equal(got.budget.chosen.perPersonPerDay, trip.budget.perPersonPerDay);
      // Inter-city legs: mode and hours, as planned.
      assert.deepEqual(
        got.travel.legs,
        trip.legs.map((l) => ({ from: l.from, to: l.to, mode: l.mode, hours: l.hours })),
        `${side}: legs`,
      );
      assert.equal(got.travel.totalHours, Math.round(trip.legs.reduce((n, l) => n + l.hours, 0) * 10) / 10, `${side}: travel hours`);
      // Climate note for the first city, from the dataset.
      const first = today.find((d) => d.id === trip.cities[0].id)!;
      assert.equal(got.firstCity.name, trip.cities[0].name);
      assert.deepEqual(got.firstCity.bestMonths, first.bestMonths);
      assert.deepEqual(got.firstCity.avgHighC, first.climate.avgHighC);
      assert.match(got.firstCity.note, new RegExp(`^${first.name}: best in `));
      assert.ok(got.firstCity.travelMonth, `${side}: the month was given, so climate names it`);
      assert.equal(got.firstCity.travelMonth!.month, input === A ? 4 : 5);
      assert.equal(got.firstCity.travelMonth!.avgHighC, first.climate.avgHighC[(input === A ? 4 : 5) - 1]);
    }
    // Tokyo-Kyoto train 2.7 h, Lisbon-Porto train 3.4 h; the party sizes differ (2 and 3).
    assert.equal(sc.a.budget.travelers, 2);
    assert.equal(sc.b.budget.travelers, 3);
    assert.equal(sc.a.travel.summary, '1 leg: train 2.7 h');
    assert.equal(sc.b.travel.summary, '1 leg: train 3.4 h');
    assert.equal(sc.a.firstCity.travelMonth!.name, 'April');
    assert.equal(sc.b.firstCity.travelMonth!.name, 'May');

    // The text is a compact table plus the differences, and carries the same figures.
    const text = res.content[0].text!;
    assert.match(text, /^Trip comparison \(A = 6 days in Tokyo & Kyoto; B = 5 days in Lisbon & Porto\)\. Differences are A minus B\./);
    assert.match(text, /\| \| A \| B \| A - B \|/);
    assert.match(text, /\| Days \| 6 \| 5 \| \+1 \|/);
    assert.match(text, /\| Sights \| 22 \| 15 \| \+7 \|/);
    assert.match(text, /\| Inter-city travel \| 1 leg: train 2\.7 h \| 1 leg: train 3\.4 h \| -0\.7 h \|/);
    assert.match(text, new RegExp(`\\| Budget total / per person \\| \\$1,033 / \\$517 \\| \\$1,251 / \\$417 \\| -\\$218 / \\+\\$100 \\|`));
    assert.match(text, /\| Mid total \/ per person \| \$2,057 \/ \$1,029 \| \$2,437 \/ \$812 \| -\$380 \/ \+\$217 \|/);
    assert.match(text, /\| Luxury total \/ per person \| \$6,067 \/ \$3,034 \| \$5,973 \/ \$1,991 \| \+\$94 \/ \+\$1,043 \|/);
    assert.match(text, /\| First city best months \| Tokyo: March, April, May, October, November \| Lisbon: April, May, June, September, October \| \|/);
    assert.match(text, /\| First city climate \| Tokyo: best in .*in April about 19°C with 10 rainy days\. \| Lisbon: .*in May about 22°C with 6 rainy days\. \| \|/);
    assert.match(text, /Cheaper per person per day \(mid tier\): B, \$162 vs \$171 \(\$9 a day less\)\./);
    assert.match(text, /Cheaper in total \(mid tier\): A, \$2,057 vs \$2,437 \(\$380 less\)\./);
    assert.match(text, /Inter-city travel time: B has 0\.7 h more \(3\.4 h vs 2\.7 h\)\./);
    assert.match(text, /Sights: A has more, 22 vs 15 \(\+7\)\./);
    assert.match(text, /Costs and times are planning estimates from an offline dataset, not private|Costs and times are planning estimates from an offline dataset, not live prices\./);
    assert.ok(sc.dataQuality && sc.dataQuality.estimates === true, 'dataQuality travels on the result');
  } finally {
    await close();
  }
});

test('budget difference is A minus B: negative when A is cheaper, positive when A costs more', async () => {
  const { client, close } = await connect();
  try {
    const cheap: PlanInput = { destinations: ['Hanoi'], days: 3, travellers: 4 };
    const dear: PlanInput = { destinations: ['Paris', 'London', 'Edinburgh'], days: 9, travelMode: 'train', startDate: '2027-06-01', style: 'luxury' };
    // A cheaper than B: every difference is negative and A wins the headline.
    const cheapFirst = ((await client.callTool({ name: 'compare_trips', arguments: { a: cheap, b: dear } })) as ToolResult).structuredContent!;
    const pa = planTrip(cheap);
    const pb = planTrip(dear);
    assert.ok(pa.budget.alternatives.mid < pb.budget.alternatives.mid);
    assert.equal(cheapFirst.differences.budget.mid.total, pa.budget.alternatives.mid - pb.budget.alternatives.mid);
    assert.ok(cheapFirst.differences.budget.mid.total < 0, 'A cheaper in total: negative');
    assert.equal(cheapFirst.differences.cheaperTotal, 'a');
    assert.equal(cheapFirst.differences.cheaperPerDay, 'a');
    assert.equal(cheapFirst.differences.budget.luxury.total, pa.budget.alternatives.luxury - pb.budget.alternatives.luxury);
    assert.ok(cheapFirst.differences.budget.luxury.total < 0, 'A cheaper at luxury too');
    // B has two train legs (7.7 h), A none.
    assert.equal(cheapFirst.a.travel.totalHours, 0);
    assert.equal(cheapFirst.b.travel.totalHours, 7.7);
    assert.equal(cheapFirst.differences.travelHours, -7.7);
    assert.equal(cheapFirst.differences.moreTravel, 'b');
    assert.equal(cheapFirst.differences.days, -6);
    assert.equal(cheapFirst.differences.longer, 'b');
    assert.deepEqual(cheapFirst.b.travel.modes, [{ mode: 'train', hours: 7.7 }]);
    assert.equal(cheapFirst.b.travel.summary, '2 legs: train 7.7 h (7.7 h total)');
    assert.equal(cheapFirst.a.travel.summary, 'no inter-city travel');
    // Flipped: differences change sign, the winner swaps.
    const dearFirst = ((await client.callTool({ name: 'compare_trips', arguments: { a: dear, b: cheap } })) as ToolResult).structuredContent!;
    assert.equal(dearFirst.differences.budget.mid.total, -cheapFirst.differences.budget.mid.total);
    assert.ok(dearFirst.differences.budget.mid.total > 0, 'A dearer in total: positive');
    assert.equal(dearFirst.differences.cheaperTotal, 'b');
    assert.equal(dearFirst.differences.moreTravel, 'a');
    assert.equal(dearFirst.differences.travelHours, 7.7);
    // Per person: A is 1 traveller (Rome & Florence), B is 4 (Hanoi); the per-person difference is A - B.
    const oneVsFour = compareTrips({ destinations: ['Rome', 'Florence'], days: 4, travellers: 1 }, cheap);
    const r1 = planTrip({ destinations: ['Rome', 'Florence'], days: 4, travellers: 1 });
    assert.equal(oneVsFour.differences.budget.mid.perPerson, r1.budget.perPerson - planTrip(cheap).budget.perPerson);
    assert.equal(oneVsFour.a.budget.tiers.mid.perPerson, r1.budget.perPerson);
    assert.equal(oneVsFour.b.budget.tiers.mid.perPerson, planTrip(cheap).budget.perPerson, 'Hanoi split four ways');
  } finally {
    await close();
  }
});

test('a tie reports "tie", not a winner', () => {
  const r = compareTrips({ destinations: ['Rome'], days: 3 }, { destinations: ['Rome'], days: 3, style: 'mid' });
  assert.equal(r.differences.cheaperPerDay, 'tie');
  assert.equal(r.differences.cheaperTotal, 'tie');
  assert.equal(r.differences.moreTravel, 'tie');
  assert.equal(r.differences.moreSights, 'tie');
  assert.equal(r.differences.longer, 'tie');
  assert.equal(r.differences.budget.mid.total, 0);
  assert.equal(r.differences.travelHours, 0);
  const text = compareSummary(r);
  assert.match(text, /Cheaper per person per day \(mid tier\): tie at \$/);
  assert.match(text, /Cheaper in total \(mid tier\): tie at \$/);
  assert.match(text, /Inter-city travel time: tie at 0 h\./);
  assert.match(text, /Sights: tie at \d+\./);
});

test('one invalid side gives a clear error naming that side', async () => {
  const { client, close } = await connect();
  try {
    const badB = (await client.callTool({ name: 'compare_trips', arguments: { a: A, b: { destinations: ['Atlantis'] } } })) as ToolResult;
    assert.equal(badB.isError, true);
    assert.match(badB.content[0].text!, /^Trip B: Not in the TripCanvas dataset yet: Atlantis\./);
    assert.equal(badB.structuredContent, undefined);

    const badA = (await client.callTool({ name: 'compare_trips', arguments: { a: { destinations: ['Atlantis'], days: 4 }, b: B } })) as ToolResult;
    assert.equal(badA.isError, true);
    assert.match(badA.content[0].text!, /^Trip A: Not in the TripCanvas dataset yet: Atlantis\./);

    // Both invalid: the first side is reported.
    const both = (await client.callTool({ name: 'compare_trips', arguments: { a: { destinations: ['Atlantis'] }, b: { destinations: ['Atlantis'] } } })) as ToolResult;
    assert.equal(both.isError, true);
    assert.match(both.content[0].text!, /^Trip A: /);

    // Validation: a side missing, or a field out of range on one side.
    const noB = (await client.callTool({ name: 'compare_trips', arguments: { a: A } })) as ToolResult;
    assert.equal(noB.isError, true);
    assert.match(noB.content[0].text!, /b:.*expected object/);
    const noA = (await client.callTool({ name: 'compare_trips', arguments: { b: B } })) as ToolResult;
    assert.equal(noA.isError, true);
    assert.match(noA.content[0].text!, /a:.*expected object/);
    const zeroDays = (await client.callTool({ name: 'compare_trips', arguments: { a: A, b: { destinations: ['Rome'], days: 0 } } })) as ToolResult;
    assert.equal(zeroDays.isError, true);
    assert.match(zeroDays.content[0].text!, /b\.days:/);
    const tooManyTravellers = (await client.callTool({ name: 'compare_trips', arguments: { a: { destinations: ['Rome'], travellers: 7 }, b: B } })) as ToolResult;
    assert.equal(tooManyTravellers.isError, true);
    assert.match(tooManyTravellers.content[0].text!, /a\.travellers:/);
  } finally {
    await close();
  }
});

test('compareTrips throws CompareError with the side; a plan error keeps its suggestions', () => {
  assert.throws(
    () => compareTrips(A, { destinations: ['Atlantis'] }),
    (e: unknown) => e instanceof CompareError && e instanceof PlanError && e.side === 'b' && /Trip B: Not in the TripCanvas/.test(e.message),
  );
  assert.throws(
    () => compareTrips({ destinations: [] }, B),
    (e: unknown) => e instanceof CompareError && e.side === 'a' && /Trip A: Give at least one destination\./.test(e.message),
  );
  assert.throws(
    () => compareTrips({ destinations: 'Nowhere at all' }, B),
    (e: unknown) => e instanceof CompareError && e.side === 'a' && /Trip A: /.test(e.message),
  );
});
