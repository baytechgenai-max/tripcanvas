// Best months to go (round 34): `best_months` ranks the months for one or more cities from the
// dataset's monthly climate. The score is stated in every answer: 10 minus 0.5 per °C the average
// high is outside 18-26°C and 0.25 per rainy day, averaged across the cities.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { allDestinations } from '../src/data.js';
import {
  BEST_MONTHS_DEFAULT_DAYS,
  BEST_MONTHS_MAX_CITIES,
  COMFORT_HIGH_C,
  COMFORT_LOW_C,
  RAIN_PENALTY_PER_DAY,
  SCORE_RULE,
  TEMP_PENALTY_PER_C,
  bestMonths,
  bestMonthsSummary,
  climateScore,
  rawClimateScore,
  type BestMonthsResult,
} from '../src/engine/bestmonths.js';
import { PlanError } from '../src/engine/planner.js';
import { DISCLAIMER } from '../src/engine/provenance.js';
import { createServer } from '../src/server.js';

const dests = allDestinations();
const byName = new Map(dests.map((d) => [d.name, d]));

async function connect() {
  const server = createServer();
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'best-months-test', version: '0' });
  await Promise.all([server.connect(a), client.connect(b)]);
  return { client, close: () => client.close() };
}

type ToolResult = {
  isError?: boolean;
  content: Array<{ type: string; text?: string }>;
  structuredContent?: BestMonthsResult & { dataQuality?: { estimates: boolean; verifiedSights: number; totalSights: number } };
};

test('the score: comfortable 18-26°C and fewer rainy days is better, extremes and rain cost points', () => {
  // Comfortable highs inside the band (both ends included) lose nothing; rain is 0.25 a day.
  for (const t of [18, 20, 23, 26]) assert.equal(rawClimateScore(t, 0), 10, `${t}°C is comfortable`);
  assert.equal(rawClimateScore(20, 4), 10 - 4 * RAIN_PENALTY_PER_DAY);
  // Outside the band: 0.5 per °C below 18 or above 26.
  assert.equal(rawClimateScore(17, 0), 10 - TEMP_PENALTY_PER_C);
  assert.equal(rawClimateScore(10, 0), 10 - 8 * TEMP_PENALTY_PER_C);
  assert.equal(rawClimateScore(27, 0), 10 - TEMP_PENALTY_PER_C);
  assert.equal(rawClimateScore(35, 0), 10 - 9 * TEMP_PENALTY_PER_C);
  assert.equal(COMFORT_LOW_C, 18);
  assert.equal(COMFORT_HIGH_C, 26);
  // Both apply together, the result is never below 0, and the exported score is rounded to one decimal.
  assert.equal(climateScore(19, 10), 7.5); // Tokyo in April: 19°C, 10 rainy days
  assert.equal(climateScore(17, 8), 7.5); // Tokyo in November: 17°C, 8 rainy days
  assert.equal(climateScore(0, 12), 0); // never negative
  assert.equal(climateScore(-20, 30), 0);
  assert.equal(climateScore(23, 11), 7.3); // 10 - 2.75 = 7.25, rounded to 7.3
});

test('best_months lists the tool as read-only, closed-world and text only', async () => {
  const { client, close } = await connect();
  try {
    const tool = (await client.listTools()).tools.find((t) => t.name === 'best_months');
    assert.ok(tool, 'best_months is registered');
    assert.equal(tool.annotations?.readOnlyHint, true);
    assert.equal(tool.annotations?.openWorldHint, false);
    assert.equal(tool._meta?.ui, undefined, 'best_months has no view');
    const props = tool.inputSchema.properties as Record<
      string,
      { type?: string; minItems?: number; maxItems?: number; minimum?: number; maximum?: number; description?: string }
    >;
    assert.deepEqual(Object.keys(props).sort(), ['cities', 'days', 'months']);
    assert.deepEqual([...(tool.inputSchema.required ?? [])], ['cities'], 'cities is required');
    assert.match(tool.description ?? '', /18-26/);
    assert.match(tool.description ?? '', /close matches/);
  } finally {
    await close();
  }
});

test('Tokyo: the months rank as the dataset arrays give them, best first, with the figures behind each score', async () => {
  const { client, close } = await connect();
  try {
    const res = (await client.callTool({ name: 'best_months', arguments: { cities: ['Tokyo'] } })) as ToolResult;
    assert.ok(!res.isError, res.content[0].text);
    const sc = res.structuredContent!;
    assert.deepEqual(sc.cities, [{ name: 'Tokyo', country: 'Japan' }]);
    assert.equal(sc.months.length, 12, 'all twelve months by default');
    assert.deepEqual(
      sc.months.map((m) => [m.month, m.name, m.score]),
      [
        [4, 'April', 7.5],
        [11, 'November', 7.5],
        [5, 'May', 7.3],
        [10, 'October', 7.3],
        [6, 'June', 7],
        [9, 'September', 6.5],
        [12, 'December', 5.8],
        [3, 'March', 5.5],
        [8, 'August', 5.3],
        [7, 'July', 5],
        [1, 'January', 4.8],
        [2, 'February', 4.5],
      ],
    );
    // Hand-check from the dataset: Tokyo is 19°C with 10 rainy days in April (10 - 2.5 = 7.5)
    // and 17°C with 8 rainy days in November (10 - 0.5 - 2 = 7.5); the tie stays in calendar order.
    const tokyo = byName.get('Tokyo')!;
    assert.deepEqual(sc.months[0].cities, [{ name: 'Tokyo', avgHighC: tokyo.climate.avgHighC[3], rainyDays: tokyo.climate.rainyDays[3] }]);
    assert.deepEqual(sc.months[0].cities, [{ name: 'Tokyo', avgHighC: 19, rainyDays: 10 }]);
    assert.deepEqual(sc.months[1].cities, [{ name: 'Tokyo', avgHighC: 17, rainyDays: 8 }]);
    // Every month's score is the score of the dataset figures shown beside it.
    for (const m of sc.months) {
      assert.equal(m.month >= 1 && m.month <= 12, true);
      assert.equal(m.cities.length, 1);
      const c = m.cities[0];
      assert.equal(c.avgHighC, tokyo.climate.avgHighC[m.month - 1]);
      assert.equal(c.rainyDays, tokyo.climate.rainyDays[m.month - 1]);
      assert.equal(m.score, climateScore(c.avgHighC, c.rainyDays));
      assert.ok(m.score >= 0 && m.score <= 10);
    }
    for (let i = 1; i < sc.months.length; i++) {
      assert.ok(sc.months[i - 1].score >= sc.months[i].score, 'best first');
    }

    const lines = res.content[0].text!.split('\n');
    assert.equal(lines[0], 'Best months for Tokyo, for a 7-day trip, best first:');
    assert.equal(lines[1], '1. April — Tokyo 19°C, 10 rainy days; score 7.5/10');
    assert.equal(lines[2], '2. November — Tokyo 17°C, 8 rainy days; score 7.5/10');
    assert.equal(lines[12], '12. February — Tokyo 10°C, 6 rainy days; score 4.5/10');
    assert.equal(lines[13], 'Best month: April, score 7.5/10.');
    assert.equal(lines[14], SCORE_RULE);
    assert.match(lines[15], /monthly averages from the offline dataset, not a forecast/);
    assert.equal(lines[lines.length - 1], DISCLAIMER);
  } finally {
    await close();
  }
});

test('months restricts the ranking; days frames the answer', async () => {
  const { client, close } = await connect();
  try {
    const res = (await client.callTool({ name: 'best_months', arguments: { cities: ['Tokyo'], months: [4, 5, 10], days: 10 } })) as ToolResult;
    assert.ok(!res.isError, res.content[0].text);
    const sc = res.structuredContent!;
    // April 7.5; May and October both 7.3, so May (month 5) comes before October (month 10).
    assert.deepEqual(sc.months.map((m) => [m.month, m.score]), [[4, 7.5], [5, 7.3], [10, 7.3]]);
    const text = res.content[0].text!;
    assert.equal(text.split('\n')[0], 'Best months for Tokyo, for a 10-day trip, best first:');
    assert.equal(text.split('\n').filter((l) => /^\d+\. /.test(l)).length, 3);
    assert.equal(text.split('\n')[4], 'Best month: April, score 7.5/10.');

    // Order as given does not matter, and a month listed twice is scored once.
    const unsorted = bestMonths({ cities: 'Tokyo', months: [10, 4, 4] });
    assert.deepEqual(unsorted.months.map((m) => m.month), [4, 10]);
    // One month alone: still a ranked list of one and a best month line.
    const one = (await client.callTool({ name: 'best_months', arguments: { cities: ['Tokyo'], months: [12] } })) as ToolResult;
    assert.ok(!one.isError, one.content[0].text);
    assert.deepEqual(one.structuredContent!.months, [
      { month: 12, name: 'December', score: 5.8, cities: [{ name: 'Tokyo', avgHighC: 12, rainyDays: 5 }] },
    ]);
    assert.match(one.content[0].text!, /^1\. December — Tokyo 12°C, 5 rainy days; score 5\.8\/10$/m);
    assert.match(one.content[0].text!, /^Best month: December, score 5\.8\/10\.$/m);
  } finally {
    await close();
  }
});

test('several cities: the score is the average of the per-city scores, and the cities are listed in order', async () => {
  const { client, close } = await connect();
  try {
    const res = (await client.callTool({ name: 'best_months', arguments: { cities: ['Tokyo', 'Kyoto'] } })) as ToolResult;
    assert.ok(!res.isError, res.content[0].text);
    const sc = res.structuredContent!;
    assert.deepEqual(sc.cities, [
      { name: 'Tokyo', country: 'Japan' },
      { name: 'Kyoto', country: 'Japan' },
    ]);
    assert.deepEqual(
      sc.months.map((m) => [m.month, m.score]),
      [
        [11, 7.6],
        [4, 7.5],
        [10, 7.5],
        [5, 7.3],
        [6, 6.4],
        [9, 6.1],
        [3, 5.4],
        [12, 5.3],
        [8, 4.8],
        [7, 4.4],
        [1, 4.3],
        [2, 4.3],
      ],
    );
    // Hand-check November: Tokyo 17°C, 8 rainy days -> 7.5; Kyoto 17°C, 7 rainy days -> 7.75;
    // the mean 7.625 rounds to 7.6. April: 7.5 and 7.5 -> 7.5. October: 7.25 and 7.75 -> 7.5,
    // so the tie with April goes to the earlier month.
    const nov = sc.months[0];
    assert.deepEqual(nov.cities, [
      { name: 'Tokyo', avgHighC: 17, rainyDays: 8 },
      { name: 'Kyoto', avgHighC: 17, rainyDays: 7 },
    ]);
    assert.equal(nov.score, 7.6);
    assert.equal(rawClimateScore(17, 8), 7.5);
    assert.equal(rawClimateScore(17, 7), 7.75);
    assert.equal(Math.round(((7.5 + 7.75) / 2) * 10) / 10, 7.6);
    for (const m of sc.months) {
      assert.deepEqual(m.cities.map((c) => c.name), ['Tokyo', 'Kyoto']);
      const mean = m.cities.reduce((sum, c) => sum + rawClimateScore(c.avgHighC, c.rainyDays), 0) / m.cities.length;
      assert.equal(m.score, Math.round((mean + Number.EPSILON) * 10) / 10, `${m.name}: average of the city scores`);
    }

    const lines = res.content[0].text!.split('\n');
    assert.equal(lines[0], 'Best months for Tokyo and Kyoto, for a 7-day trip, best first:');
    assert.equal(lines[1], '1. November — Tokyo 17°C, 8 rainy days; Kyoto 17°C, 7 rainy days; score 7.6/10');
    assert.equal(lines[2], '2. April — Tokyo 19°C, 10 rainy days; Kyoto 20°C, 10 rainy days; score 7.5/10');
    assert.equal(lines[3], '3. October — Tokyo 22°C, 11 rainy days; Kyoto 23°C, 9 rainy days; score 7.5/10');
    assert.equal(lines[13], 'Best month: November, score 7.6/10.');
  } finally {
    await close();
  }
});

test('a cold place and a hot place: extremes cost points, and the best month is the mild one', () => {
  // Oslo: June 21°C, 12 rainy days -> 7.0; January 0°C, 12 rainy days -> 0 (never negative).
  const oslo = bestMonths({ cities: ['Oslo'] });
  assert.equal(oslo.months[0].name, 'June');
  assert.equal(oslo.months[0].score, 7);
  assert.equal(oslo.months.find((m) => m.month === 1)!.score, 0);
  // Bangkok: December 31°C, 1 rainy day -> 7.3, the coolest, driest month; April 35°C, 7 rainy days -> 3.8.
  const bangkok = bestMonths({ cities: ['Bangkok'] });
  assert.equal(bangkok.months[0].name, 'December');
  assert.equal(bangkok.months[0].score, 7.3);
  assert.equal(bangkok.months.find((m) => m.month === 4)!.score, 3.8);
  // Dubai: January 24°C, 2 rainy days -> 9.5, the best; August 41°C, 0 rainy days -> 2.5.
  const dubai = bestMonths({ cities: ['Dubai'] });
  assert.deepEqual(dubai.months.slice(0, 2).map((m) => [m.name, m.score]), [['January', 9.5], ['December', 9.5]]);
  assert.equal(dubai.months.find((m) => m.month === 8)!.score, 2.5);
});

test('cities resolve like destinations: ids, aliases, typos, text, a country and duplicates', () => {
  // Ids and aliases reach the same city as names; a list or text works.
  assert.deepEqual(bestMonths({ cities: 'tokyo' }).cities, [{ name: 'Tokyo', country: 'Japan' }]);
  assert.deepEqual(bestMonths({ cities: 'Tokyo and Kyoto' }).cities.map((c) => c.name), ['Tokyo', 'Kyoto']);
  assert.deepEqual(bestMonths({ cities: 'Tokyo, Kyoto' }).cities.map((c) => c.name), ['Tokyo', 'Kyoto']);
  assert.deepEqual(bestMonths({ cities: ['kyoto', 'tokyo'] }).cities.map((c) => c.name), ['Kyoto', 'Tokyo']);
  // A small typo is read as the city and said so.
  const typo = bestMonths({ cities: ['Kyotoo'] });
  assert.deepEqual(typo.cities.map((c) => c.name), ['Kyoto']);
  assert.match(typo.notes?.join(' ') ?? '', /Read "Kyotoo" as Kyoto\./);
  // A country becomes its best-covered city and says so, as in plan_trip.
  const country = bestMonths({ cities: ['Italy'] });
  assert.equal(country.cities[0].country, 'Italy');
  assert.match(country.notes?.join(' ') ?? '', /Italy is a country, so .+ \(its best-covered city\) was scored\./);
  // The same city twice is kept once.
  const twice = bestMonths({ cities: ['Tokyo', 'tokyo'] });
  assert.deepEqual(twice.cities.map((c) => c.name), ['Tokyo']);
  assert.match(twice.notes?.join(' ') ?? '', /Tokyo was listed twice; kept it once\./);
  // More than six cities: the engine scores the first six and says how many it left out.
  const many = bestMonths({ cities: ['Tokyo', 'Kyoto', 'Osaka', 'Seoul', 'Beijing', 'Bangkok', 'Dubai'] });
  assert.equal(many.cities.length, BEST_MONTHS_MAX_CITIES);
  assert.match(many.notes?.join(' ') ?? '', /Only the first 6 cities were scored; 1 more were left out\./);
});

test('an unknown city is a clear error with close matches, and nothing is scored', async () => {
  const { client, close } = await connect();
  try {
    const bad = (await client.callTool({ name: 'best_months', arguments: { cities: ['Atlantis'] } })) as ToolResult;
    assert.equal(bad.isError, true);
    assert.equal(bad.content[0].text, 'Not in the TripCanvas dataset yet: Atlantis. Did you mean: Athens, Lucerne, Tunis?');
    assert.equal(bad.structuredContent, undefined);
    assert.throws(
      () => bestMonths({ cities: ['Atlantis'] }),
      (e: unknown) => e instanceof PlanError && /Did you mean: Athens, Lucerne, Tunis\?/.test((e as Error).message),
    );

    // One bad city among good ones fails the whole call and names every unknown one.
    const mixed = (await client.callTool({ name: 'best_months', arguments: { cities: ['Tokyo', 'Atlantis', 'Narnia'] } })) as ToolResult;
    assert.equal(mixed.isError, true);
    assert.match(mixed.content[0].text!, /^Not in the TripCanvas dataset yet: Atlantis, Narnia\. Did you mean: /);
    assert.equal(mixed.structuredContent, undefined);

    // A blank or empty list is an engine error, not an empty ranking.
    assert.throws(() => bestMonths({ cities: '   ' }), (e: unknown) => e instanceof PlanError && /Give at least one city/.test((e as Error).message));
    assert.throws(() => bestMonths({ cities: [] }), (e: unknown) => e instanceof PlanError && /Give at least one city/.test((e as Error).message));
  } finally {
    await close();
  }
});

test('validation: cities, months and days are refused in the schema when out of range', async () => {
  const { client, close } = await connect();
  try {
    const call = async (args: Record<string, unknown>) => {
      const r = (await client.callTool({ name: 'best_months', arguments: args })) as ToolResult;
      return { isError: r.isError, text: r.content[0].text ?? '', sc: r.structuredContent };
    };
    const seven = ['Tokyo', 'Kyoto', 'Osaka', 'Seoul', 'Beijing', 'Bangkok', 'Dubai'];
    const cases: [Record<string, unknown>, RegExp][] = [
      [{}, /cities/],
      [{ cities: [] }, /cities/],
      [{ cities: '' }, /cities/],
      [{ cities: seven }, /cities|at most 6/],
      [{ cities: ['Tokyo'], months: [] }, /months/],
      [{ cities: ['Tokyo'], months: [0] }, /months/],
      [{ cities: ['Tokyo'], months: [13] }, /months/],
      [{ cities: ['Tokyo'], months: [4.5] }, /months/],
      [{ cities: ['Tokyo'], months: 4 }, /months/],
      [{ cities: ['Tokyo'], days: 0 }, /days/],
      [{ cities: ['Tokyo'], days: 61 }, /days/],
      [{ cities: ['Tokyo'], days: 1.5 }, /days/],
      [{ cities: ['Tokyo'], days: '7' }, /days/],
    ];
    for (const [args, want] of cases) {
      const r = await call(args);
      assert.equal(r.isError, true, JSON.stringify(args));
      assert.match(r.text, /^Input validation error: Invalid arguments for tool best_months/, r.text);
      assert.match(r.text, want, r.text);
    }
    // The engine checks the same limits when called directly.
    assert.throws(() => bestMonths({ cities: ['Tokyo'], months: [0] }), (e: unknown) => e instanceof PlanError && /1 to 12/.test((e as Error).message));
    assert.throws(() => bestMonths({ cities: ['Tokyo'], months: [] }), (e: unknown) => e instanceof PlanError && /cannot be empty/.test((e as Error).message));
    assert.throws(() => bestMonths({ cities: ['Tokyo'], months: 4 as unknown as number[] }), (e: unknown) => e instanceof PlanError && /list/.test((e as Error).message));
    assert.throws(() => bestMonths({ cities: ['Tokyo'], days: 0 }), (e: unknown) => e instanceof PlanError && /days must be/.test((e as Error).message));
    assert.throws(() => bestMonths({ cities: ['Tokyo'], days: 61 }), (e: unknown) => e instanceof PlanError && /days must be/.test((e as Error).message));
    // Valid boundaries pass.
    for (const days of [1, 60]) assert.equal((await call({ cities: ['Tokyo'], days })).isError, undefined);
    assert.equal((await call({ cities: ['Tokyo'], months: [1, 12] })).isError, undefined);
  } finally {
    await close();
  }
});

test('a month with no climate data is a clear error naming the city and the month', () => {
  const short = dests.map((d) => (d.name === 'Tokyo' ? { ...d, climate: { avgHighC: d.climate.avgHighC.slice(0, 6), rainyDays: [...d.climate.rainyDays] } } : d));
  assert.throws(
    () => bestMonths({ cities: ['Tokyo'] }, short),
    (e: unknown) => e instanceof PlanError && e.message === 'No climate data for Tokyo in July; the months cannot be scored for that month.',
  );
  // A restricted ranking that avoids the missing month still works.
  assert.equal(bestMonths({ cities: ['Tokyo'], months: [4, 5] }, short).months.length, 2);
  const nan = dests.map((d) =>
    d.name === 'Tokyo' ? { ...d, climate: { avgHighC: [...d.climate.avgHighC], rainyDays: d.climate.rainyDays.map((v, i) => (i === 3 ? NaN : v)) } } : d,
  );
  assert.throws(
    () => bestMonths({ cities: ['Tokyo'] }, nan),
    (e: unknown) => e instanceof PlanError && e.message === 'No climate data for Tokyo in April; the months cannot be scored for that month.',
  );
  const none = dests.map((d) => (d.name === 'Tokyo' ? { ...d, climate: { avgHighC: [], rainyDays: [] } } : d));
  assert.throws(
    () => bestMonths({ cities: ['Tokyo'] }, none),
    (e: unknown) => e instanceof PlanError && /^No climate data for Tokyo in January/.test(e.message),
  );
});

test('structuredContent shape: cities, months and dataQuality, with the dataset figures', async () => {
  const { client, close } = await connect();
  try {
    const res = (await client.callTool({ name: 'best_months', arguments: { cities: ['Tokyo', 'Kyoto'], months: [4, 10, 11], days: 6 } })) as ToolResult;
    assert.ok(!res.isError, res.content[0].text);
    const sc = res.structuredContent!;
    assert.deepEqual(Object.keys(sc).sort(), ['cities', 'dataQuality', 'months']);
    assert.equal(sc.dataQuality?.estimates, true);
    for (const c of sc.cities) {
      assert.deepEqual(Object.keys(c).sort(), ['country', 'name']);
      assert.equal(typeof c.name, 'string');
      assert.equal(typeof c.country, 'string');
    }
    assert.equal(sc.months.length, 3);
    for (const m of sc.months) {
      assert.deepEqual(Object.keys(m).sort(), ['cities', 'month', 'name', 'score']);
      assert.ok(Number.isInteger(m.month) && m.month >= 1 && m.month <= 12);
      assert.equal(typeof m.name, 'string');
      assert.equal(typeof m.score, 'number');
      assert.equal(m.cities.length, 2);
      for (const c of m.cities) {
        assert.deepEqual(Object.keys(c).sort(), ['avgHighC', 'name', 'rainyDays']);
        const d = byName.get(c.name)!;
        assert.equal(c.avgHighC, d.climate.avgHighC[m.month - 1]);
        assert.equal(c.rainyDays, d.climate.rainyDays[m.month - 1]);
      }
    }
    // The engine result directly is the same object the tool returns (minus dataQuality).
    const { dataQuality: _dq, ...rest } = sc;
    assert.deepEqual(rest, bestMonths({ cities: ['Tokyo', 'Kyoto'], months: [4, 10, 11] }));
    // The summary takes the days the caller asked for; the default is 7.
    assert.equal(BEST_MONTHS_DEFAULT_DAYS, 7);
    assert.match(bestMonthsSummary(rest, 6), /^Best months for Tokyo and Kyoto, for a 6-day trip, best first:/);
    assert.match(bestMonthsSummary(rest), /^Best months for Tokyo and Kyoto, for a 7-day trip, best first:/);
  } finally {
    await close();
  }
});
