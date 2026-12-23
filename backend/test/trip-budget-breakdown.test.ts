// Budget breakdown (round 34): `budget_breakdown` plans a `plan_trip` request with the same engine
// and lays out its budget: the five categories with amount and share of the total (largest first),
// the per-city totals and what the same trip costs in the other two tiers. The figures are the
// plan's own, never recomputed; an optional tier overrides the one plan_trip would pick.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import {
  BUDGET_CATEGORIES,
  BUDGET_TIERS,
  budgetBreakdown,
  budgetSummary,
  type BudgetBreakdown,
} from '../src/engine/budget.js';
import { PlanError, planTrip, type PlanInput } from '../src/engine/planner.js';
import type { TripBudget } from '../src/types.js';
import { DISCLAIMER } from '../src/engine/provenance.js';
import { createServer } from '../src/server.js';

async function connect() {
  const server = createServer();
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'budget-test', version: '0' });
  await Promise.all([server.connect(a), client.connect(b)]);
  return { client, close: () => client.close() };
}

type ToolResult = {
  isError?: boolean;
  content: Array<{ type: string; text?: string }>;
  structuredContent?: BudgetBreakdown & { dataQuality?: { estimates: boolean; totalSights: number } };
};

const SAMPLE: PlanInput = { destinations: ['Tokyo', 'Kyoto'], days: 6, month: 4 };
const CATEGORY_NAMES = ['Stay', 'Food', 'Local transport', 'Activities', 'Between cities'];

test('budget_breakdown lists the tool as read-only, closed-world, text only and with plan_trip arguments plus tier', async () => {
  const { client, close } = await connect();
  try {
    const tools = (await client.listTools()).tools;
    const tool = tools.find((t) => t.name === 'budget_breakdown');
    assert.ok(tool, 'budget_breakdown is registered');
    assert.equal(tool.annotations?.readOnlyHint, true);
    assert.equal(tool.annotations?.openWorldHint, false);
    assert.equal(tool._meta?.ui, undefined, 'budget_breakdown has no view');
    const plan = tools.find((t) => t.name === 'plan_trip')!;
    const props = tool.inputSchema.properties as Record<string, { enum?: string[]; description?: string }>;
    assert.deepEqual(Object.keys(props).sort(), [...Object.keys(plan.inputSchema.properties as object), 'tier'].sort());
    assert.deepEqual(tool.inputSchema.required, plan.inputSchema.required);
    assert.deepEqual(props.tier.enum, ['budget', 'mid', 'luxury']);
    assert.match(props.tier.description ?? '', /budget, mid or luxury/);
    assert.match(tool.description ?? '', /five categories/);
    assert.match(tool.description ?? '', /tier/);
  } finally {
    await close();
  }
});

test('the default tier is the one plan_trip would pick (mid, style, or budgetUSD)', () => {
  const mid = budgetBreakdown(SAMPLE);
  assert.equal(mid.tier, planTrip(SAMPLE).budget.tier);
  assert.equal(mid.tier, 'mid');

  const styled = budgetBreakdown({ ...SAMPLE, style: 'luxury' });
  assert.equal(styled.tier, 'luxury');
  assert.equal(styled.total, planTrip({ ...SAMPLE, style: 'luxury' }).budget.total);

  // $1,500 covers the budget tier ($1,043) but not mid ($2,067): plan_trip picks budget.
  const capped = budgetBreakdown({ ...SAMPLE, budgetUSD: 1500 });
  assert.equal(planTrip({ ...SAMPLE, budgetUSD: 1500 }).budget.tier, 'budget');
  assert.equal(capped.tier, 'budget');
  assert.equal(capped.total, 1043);
});

test('the five categories sum to the total and the percentages sum to about 100 (sample trip, all three tiers)', () => {
  for (const tier of BUDGET_TIERS) {
    const r = budgetBreakdown(SAMPLE, tier);
    assert.equal(r.tier, tier);
    assert.equal(r.categories.length, 5, `${tier}: five categories`);
    assert.deepEqual(r.categories.map((c) => c.name).sort(), [...CATEGORY_NAMES].sort());
    const sum = r.categories.reduce((n, c) => n + c.amount, 0);
    assert.equal(sum, r.total, `${tier}: categories sum to the total`);
    const pct = r.categories.reduce((n, c) => n + c.percent, 0);
    assert.ok(Math.abs(pct - 100) <= 0.5, `${tier}: percentages sum to ${pct}`);
    for (const c of r.categories) {
      assert.ok(c.amount >= 0, `${tier}: ${c.name} amount is not negative`);
      assert.ok(Math.abs(c.percent - (c.amount / r.total) * 100) <= 0.05, `${tier}: ${c.name} percent is its share`);
    }
  }
});

test('categories are sorted largest amount first and match plan_trip budget.breakdown', () => {
  const expected: Record<string, keyof TripBudget['breakdown']> = {
    Stay: 'stay',
    Food: 'food',
    'Local transport': 'localTransport',
    Activities: 'activities',
    'Between cities': 'intercity',
  };
  for (const tier of BUDGET_TIERS) {
    const r = budgetBreakdown(SAMPLE, tier);
    const trip = planTrip({ ...SAMPLE, style: tier });
    for (let i = 1; i < r.categories.length; i++) {
      assert.ok(r.categories[i - 1].amount >= r.categories[i].amount, `${tier}: sorted largest first`);
    }
    for (const c of r.categories) assert.equal(c.amount, trip.budget.breakdown[expected[c.name]]);
    assert.equal(r.total, trip.budget.total);
    assert.equal(r.perPerson, trip.budget.perPerson);
    assert.equal(r.perPersonPerDay, trip.budget.perPersonPerDay);
    assert.deepEqual(r.alternatives, trip.budget.alternatives);
    assert.deepEqual(r.byCity, trip.budget.byCity.map((c) => ({ name: c.name, total: c.total })));
  }
  // The sample's mid tier: stay is the biggest line, between-cities travel the smallest.
  const mid = budgetBreakdown(SAMPLE);
  assert.equal(mid.categories[0].name, 'Stay');
  assert.equal(mid.categories[4].name, 'Between cities');
});

test('per-city totals sum to the total', () => {
  for (const tier of BUDGET_TIERS) {
    const r = budgetBreakdown(SAMPLE, tier);
    assert.deepEqual(r.byCity.map((c) => c.name), ['Tokyo', 'Kyoto']);
    assert.equal(r.byCity.reduce((n, c) => n + c.total, 0), r.total, `${tier}: city totals sum to the total`);
  }
  // A single city is one line equal to the total.
  const one = budgetBreakdown({ destinations: ['Lisbon'], days: 4, month: 5 });
  assert.equal(one.byCity.length, 1);
  assert.equal(one.byCity[0].name, 'Lisbon');
  assert.equal(one.byCity[0].total, one.total);
});

test('tier override changes the numbers and beats style and budgetUSD', () => {
  const mid = budgetBreakdown(SAMPLE);
  const budget = budgetBreakdown(SAMPLE, 'budget');
  const luxury = budgetBreakdown(SAMPLE, 'luxury');
  assert.ok(budget.total < mid.total && mid.total < luxury.total, 'budget < mid < luxury');
  assert.notEqual(budget.categories.find((c) => c.name === 'Stay')!.amount, mid.categories.find((c) => c.name === 'Stay')!.amount);
  // The alternatives are the same trip in every tier whatever tier was asked for.
  for (const r of [budget, mid, luxury]) {
    assert.deepEqual(r.alternatives, { budget: budget.total, mid: mid.total, luxury: luxury.total });
  }
  // An override wins over the request's own style and budgetUSD.
  assert.equal(budgetBreakdown({ ...SAMPLE, style: 'budget' }, 'luxury').tier, 'luxury');
  assert.equal(budgetBreakdown({ ...SAMPLE, budgetUSD: 1500 }, 'mid').total, mid.total);
});

test('travellers change the party totals and the per-person split, as in plan_trip', () => {
  const r = budgetBreakdown({ ...SAMPLE, travellers: 4 });
  const trip = planTrip({ ...SAMPLE, travellers: 4 });
  assert.equal(r.total, trip.budget.total);
  assert.equal(r.perPerson, trip.budget.perPerson);
  assert.equal(r.perPerson, Math.round(r.total / 4));
  assert.equal(r.perPersonPerDay, trip.budget.perPersonPerDay);
});

test('validation follows plan_trip: an unknown city is the same PlanError, an invalid request is refused', async () => {
  assert.throws(() => budgetBreakdown({ destinations: ['Atlantis'] }), (e: unknown) => {
    assert.ok(e instanceof PlanError);
    assert.match(e.message, /^Not in the TripCanvas dataset yet: Atlantis/);
    return true;
  });
  const { client, close } = await connect();
  try {
    const unknown = (await client.callTool({ name: 'budget_breakdown', arguments: { destinations: ['Atlantis'] } })) as ToolResult;
    assert.equal(unknown.isError, true);
    assert.match(unknown.content[0].text ?? '', /^Not in the TripCanvas dataset yet: Atlantis/);
    const empty = (await client.callTool({ name: 'budget_breakdown', arguments: { destinations: [] } })) as ToolResult;
    assert.equal(empty.isError, true);
    assert.match(empty.content[0].text ?? '', /^Input validation error: Invalid arguments for tool budget_breakdown/);
  } finally {
    await close();
  }
});

test('an invalid tier is a PlanError in the engine and a validation error over MCP', async () => {
  for (const bad of ['cheap', 'Luxury', '', 'mid ']) {
    assert.throws(() => budgetBreakdown(SAMPLE, bad as never), (e: unknown) => {
      assert.ok(e instanceof PlanError, `${JSON.stringify(bad)} throws PlanError`);
      assert.match(e.message, /Unknown budget tier/);
      return true;
    });
  }
  const { client, close } = await connect();
  try {
    const res = (await client.callTool({ name: 'budget_breakdown', arguments: { ...SAMPLE, tier: 'cheap' } })) as ToolResult;
    assert.equal(res.isError, true, 'an invalid tier is a tool error');
    assert.match(res.content[0].text ?? '', /^Input validation error: Invalid arguments for tool budget_breakdown/);
    assert.match(res.content[0].text ?? '', /tier/);
  } finally {
    await close();
  }
});

test('structuredContent is exactly tier, total, perPerson, perPersonPerDay, categories, byCity and alternatives plus dataQuality', async () => {
  const { client, close } = await connect();
  try {
    const res = (await client.callTool({ name: 'budget_breakdown', arguments: { ...SAMPLE } })) as ToolResult;
    assert.ok(!res.isError, res.content[0].text);
    const sc = res.structuredContent!;
    assert.deepEqual(Object.keys(sc).sort(), [
      'alternatives',
      'byCity',
      'categories',
      'dataQuality',
      'perPerson',
      'perPersonPerDay',
      'tier',
      'total',
    ]);
    assert.equal(sc.tier, 'mid');
    assert.equal(typeof sc.total, 'number');
    assert.equal(typeof sc.perPerson, 'number');
    assert.equal(typeof sc.perPersonPerDay, 'number');
    for (const c of sc.categories) assert.deepEqual(Object.keys(c).sort(), ['amount', 'name', 'percent']);
    for (const c of sc.byCity) assert.deepEqual(Object.keys(c).sort(), ['name', 'total']);
    assert.deepEqual(Object.keys(sc.alternatives).sort(), ['budget', 'luxury', 'mid']);
    assert.equal(sc.dataQuality?.estimates, true, 'dataQuality travels on the result');
    // The same figures are what the engine returns directly.
    const direct = budgetBreakdown(SAMPLE);
    assert.deepEqual({ ...sc, dataQuality: undefined }, { ...direct, dataQuality: undefined });
  } finally {
    await close();
  }
});

test('the text is a compact category table, per-city lines and the other two tiers', async () => {
  const { client, close } = await connect();
  try {
    const res = (await client.callTool({ name: 'budget_breakdown', arguments: { ...SAMPLE } })) as ToolResult;
    assert.ok(!res.isError, res.content[0].text);
    const text = res.content[0].text!;
    const r = budgetBreakdown(SAMPLE);
    assert.equal(text, budgetSummary(r), 'the tool text is budgetSummary');
    const lines = text.split('\n');
    assert.match(lines[0], /^Budget breakdown \(Mid tier\): \$2,067 total, \$1,034 per person, \$172 per person per day\.$/);
    assert.equal(lines[1], '');
    assert.equal(lines[2], '| Category | Amount | % of total |');
    assert.equal(lines[3], '|---|---:|---:|');
    r.categories.forEach((c, i) => {
      assert.equal(lines[4 + i], `| ${c.name} | $${c.amount.toLocaleString('en-US')} | ${c.percent.toFixed(1)}% |`);
    });
    const after = lines.slice(4 + r.categories.length);
    assert.equal(after[0], '');
    assert.equal(after[1], 'By city:');
    assert.deepEqual(after.slice(2, 4), ['- Tokyo: $1,083', '- Kyoto: $984']);
    assert.equal(after[4], '');
    assert.equal(after[5], 'Other tiers for the same trip:');
    assert.deepEqual(after.slice(6, 8), ['- Budget: $1,043 total', '- Luxury: $6,077 total']);
    assert.ok(text.endsWith(DISCLAIMER), 'ends with the data disclaimer');
    // An override changes the head and lists the other two tiers instead.
    const lux = budgetSummary(budgetBreakdown(SAMPLE, 'luxury'));
    assert.match(lux, /^Budget breakdown \(Luxury tier\): \$6,077 total/);
    assert.match(lux, /- Budget: \$1,043 total\n- Mid: \$2,067 total/);
    assert.ok(!/- Luxury:/.test(lux), 'the chosen tier is not repeated under other tiers');
  } finally {
    await close();
  }
});

test('BUDGET_CATEGORIES and BUDGET_TIERS are the five plan_trip budget lines and three tiers', () => {
  assert.deepEqual([...BUDGET_TIERS], ['budget', 'mid', 'luxury']);
  assert.deepEqual(BUDGET_CATEGORIES.map((c) => c.name), CATEGORY_NAMES);
  assert.deepEqual(BUDGET_CATEGORIES.map((c) => c.key), ['stay', 'food', 'localTransport', 'activities', 'intercity']);
});
