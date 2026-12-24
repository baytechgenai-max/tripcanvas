// Fit a trip to a budget (round 37): `fit_budget` plans a trip at the balanced (mid) tier with the
// same engine plan_trip uses and answers "can I do this for $X?". Under target: the headroom. Over:
// the gap and up to five changes that close it (budget tier, budget tier one day shorter, balanced
// tier with days dropped from the longest city one at a time, balanced tier without the priciest
// optional paid sights). Every total comes from planTrip; a cheaper month is not offered because
// the dataset has no month-by-month prices.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { allDestinations } from '../src/data.js';
import {
  FIT_BUDGET_STYLE,
  FIT_MAX_OPTIONS,
  FIT_NO_MONTH_COST,
  FIT_STYLE,
  fitBudget,
  fitBudgetSummary,
  parseBudgetUSD,
  type FitBudgetParams,
} from '../src/engine/fit.js';
import { PlanError, planTrip } from '../src/engine/planner.js';
import { DISCLAIMER } from '../src/engine/provenance.js';
import { createServer } from '../src/server.js';
import type { FitBudgetResult } from '../src/types.js';

async function connect() {
  const server = createServer();
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'fit-budget-test', version: '0' });
  await Promise.all([server.connect(a), client.connect(b)]);
  return { client, close: () => client.close() };
}

type ToolResult = {
  isError?: boolean;
  content: Array<{ type: string; text?: string }>;
  structuredContent?: FitBudgetResult & { dataQuality?: { estimates: boolean; totalSights: number } };
};

const SAMPLE: FitBudgetParams = { destinations: ['Tokyo', 'Kyoto'], days: 6, travellers: 2, budgetUSD: 2500 };
const dests = allDestinations();
const minDaysOf = (name: string): number => dests.find((d) => d.name === name)!.minDays;

test('fit_budget is registered read-only, closed-world and text only, with the trip inputs and a required budgetUSD', async () => {
  const { client, close } = await connect();
  try {
    const tools = (await client.listTools()).tools;
    const tool = tools.find((t) => t.name === 'fit_budget');
    assert.ok(tool, 'fit_budget is registered');
    assert.equal(tool.annotations?.readOnlyHint, true);
    assert.equal(tool.annotations?.openWorldHint, false);
    assert.equal(tool._meta?.ui, undefined, 'fit_budget has no view');
    const props = tool.inputSchema.properties as Record<string, { description?: string }>;
    assert.deepEqual(Object.keys(props).sort(), [
      'avoid',
      'budgetUSD',
      'days',
      'destinations',
      'interests',
      'month',
      'mustSee',
      'pace',
      'returnToStart',
      'startDate',
      'travelers',
      'travellers',
    ]);
    assert.deepEqual([...(tool.inputSchema.required ?? [])].sort(), ['budgetUSD', 'destinations']);
    assert.match(tool.description ?? '', /balanced \(mid\)/);
    assert.match(tool.description ?? '', /up to 5 concrete options/);
    assert.match(tool.description ?? '', /no month-by-month prices/);
  } finally {
    await close();
  }
});

test('a trip that fits: total is the balanced planTrip total, headroom and per-person headroom are right, and there are no options', () => {
  const r = fitBudget(SAMPLE);
  const plan = planTrip({ destinations: ['Tokyo', 'Kyoto'], days: 6, travellers: 2, style: FIT_STYLE });
  assert.equal(r.kind, 'fit');
  assert.equal(r.fits, true);
  assert.equal(r.target, 2500);
  assert.equal(r.total, plan.budget.total);
  assert.equal(r.total, 2067);
  assert.equal(r.perPerson, 1034);
  assert.equal(r.gap, 0);
  assert.equal(r.perPersonGap, 0);
  assert.equal(r.headroom, 433);
  assert.equal(r.perPersonHeadroom, 217);
  assert.equal(r.travellers, 2);
  assert.equal(r.days, 6);
  assert.deepEqual(r.cities, [
    { id: 'tokyo', name: 'Tokyo', days: 3 },
    { id: 'kyoto', name: 'Kyoto', days: 3 },
  ]);
  assert.deepEqual(r.options, [], 'no options when the balanced plan fits');
  assert.equal(r.notes, undefined, 'no notes when it fits');

  const text = fitBudgetSummary(r);
  assert.equal(
    text.split('\n')[0],
    'Budget fit: $2,500 target for 6 days in Tokyo and Kyoto (2 travellers, balanced tier).',
  );
  assert.equal(text.split('\n')[1], 'Total $2,067 — fits, $433 under budget ($217 per person).');
  assert.match(text, /No changes needed: the balanced plan is already within your budget\./);
  assert.ok(text.endsWith(DISCLAIMER));
});

test('a target exactly equal to the total fits with no headroom', () => {
  const r = fitBudget({ ...SAMPLE, budgetUSD: 2067 });
  assert.equal(r.fits, true);
  assert.equal(r.gap, 0);
  assert.equal(r.headroom, 0);
  assert.equal(r.perPersonHeadroom, 0);
  assert.deepEqual(r.options, []);
  const text = fitBudgetSummary(r);
  assert.match(text, /Total \$2,067 — fits, exactly on budget\./);
  assert.ok(!/under budget/.test(text), 'zero headroom is not called "under budget"');
});

test('over budget: the gap is right and options come in order (budget style, budget style shorter, balanced shorter, drop sights), each total from planTrip', () => {
  const r = fitBudget({ ...SAMPLE, budgetUSD: 1900 });
  const base = planTrip({ destinations: ['Tokyo', 'Kyoto'], days: 6, travellers: 2, style: FIT_STYLE });
  assert.equal(r.fits, false);
  assert.equal(r.total, base.budget.total);
  assert.equal(r.gap, r.total - 1900);
  assert.equal(r.gap, 167);
  assert.equal(r.perPersonGap, 84);
  assert.equal(r.headroom, 0);
  assert.deepEqual(r.options.map((o) => o.kind), ['budget-style', 'budget-shorter', 'mid-shorter', 'mid-drop-sights']);

  const [budgetStyle, budgetShorter, midShorter, dropSights] = r.options;
  assert.equal(budgetStyle.label, 'Switch to budget style');
  assert.equal(budgetStyle.total, planTrip({ destinations: ['Tokyo', 'Kyoto'], days: 6, travellers: 2, style: FIT_BUDGET_STYLE }).budget.total);
  assert.equal(budgetStyle.total, 1043);
  assert.equal(budgetStyle.fits, true, 'the budget style fits when it mathematically can');
  assert.equal(budgetStyle.saving, r.total - budgetStyle.total);
  assert.equal(budgetStyle.perPerson, 522);
  assert.equal(budgetStyle.perPersonSaving, 512);

  // One day shorter (Kyoto 3 -> 2), budget tier: Tokyo 3, Kyoto 2.
  assert.equal(budgetShorter.changes, 'Use the budget tier and drop 1 day from Kyoto (3 → 2 days).');
  assert.equal(
    budgetShorter.total,
    planTrip({ destinations: [{ query: 'tokyo', days: 3 }, { query: 'kyoto', days: 2 }], travellers: 2, style: 'budget', optimizeRoute: false }).budget.total,
  );
  assert.equal(budgetShorter.total, 916);
  assert.equal(budgetShorter.fits, true);

  // Balanced, one day shorter: same day map at mid tier; fits $1,900.
  assert.equal(midShorter.changes, 'Drop 1 day from Kyoto (3 → 2 days).');
  assert.equal(
    midShorter.total,
    planTrip({ destinations: [{ query: 'tokyo', days: 3 }, { query: 'kyoto', days: 2 }], travellers: 2, style: 'mid', optimizeRoute: false }).budget.total,
  );
  assert.equal(midShorter.total, 1759);
  assert.equal(midShorter.fits, true);
  assert.equal(midShorter.saving, r.total - midShorter.total);

  // Balanced with the 5 priciest optional sights left out through avoid, until it fits.
  assert.deepEqual(
    dropSights.changes,
    'Leave out 5 paid sights: Pontocho Alley ($40), Shinjuku Golden Gai ($25), Tsukiji Outer Market ($20), Nishiki Market ($15), Tokyo Skytree ($15).',
  );
  assert.equal(
    dropSights.total,
    planTrip({
      destinations: ['Tokyo', 'Kyoto'],
      days: 6,
      travellers: 2,
      style: 'mid',
      avoid: ['kyoto-pontocho', 'tokyo-golden-gai', 'tokyo-tsukiji-outer-market', 'kyoto-nishiki-market', 'tokyo-skytree'],
    }).budget.total,
  );
  assert.equal(dropSights.total, 1885);
  assert.equal(dropSights.fits, true);
  assert.equal(dropSights.saving, r.total - dropSights.total);
  for (const o of r.options) {
    assert.equal(o.fits, o.total <= 1900);
    assert.equal(o.saving, r.total - o.total);
    assert.equal(o.perPerson, Math.round(o.total / 2));
  }
  assert.ok(r.options.some((o) => o.fits), 'at least one option fits');
  assert.ok(r.notes?.includes(FIT_NO_MONTH_COST));
});

test('no option is invented for a cheaper month: the dataset has no month costs and the notes say so', () => {
  const r = fitBudget({ ...SAMPLE, budgetUSD: 1900 });
  assert.ok(r.options.every((o) => !/month/i.test(o.kind) && !/month/i.test(o.label) && !/month/i.test(o.changes)));
  assert.ok(r.notes?.includes(FIT_NO_MONTH_COST));
  // The data carries climate and best months only, never a cost per month.
  for (const d of dests) {
    const costKeys = Object.keys(d.dailyCostUSD).sort();
    assert.deepEqual(costKeys, ['budget', 'luxury', 'mid']);
    assert.ok(!Object.keys(d).some((k) => /month.*cost|cost.*month|season.*price|price.*season/i.test(k)));
  }
});

test('per-person figures scale with travellers and the text prints them only for more than one traveller', () => {
  for (const travellers of [1, 2, 4]) {
    const r = fitBudget({ destinations: ['Tokyo', 'Kyoto'], days: 6, travellers, budgetUSD: 1900 });
    const plan = planTrip({ destinations: ['Tokyo', 'Kyoto'], days: 6, travellers, style: 'mid' });
    assert.equal(r.total, plan.budget.total, `${travellers}: total from planTrip`);
    assert.equal(r.perPerson, Math.round(r.total / travellers));
    assert.equal(r.perPersonGap, Math.round(r.gap / travellers));
    assert.equal(r.perPersonHeadroom, Math.round(r.headroom / travellers));
    for (const o of r.options) assert.equal(o.perPerson, Math.round(o.total / travellers));
    const text = fitBudgetSummary(r);
    if (travellers === 1) assert.ok(!/per person/.test(text), 'one traveller: no per-person figures');
    else assert.match(text, /per person/);
  }
  const four = fitBudget({ destinations: ['Tokyo', 'Kyoto'], days: 6, travellers: 4, budgetUSD: 1900 });
  assert.equal(four.total, 4134);
  assert.equal(four.perPerson, 1034);
  assert.equal(four.perPersonGap, 559);
  assert.equal(four.options[0].total, 2086);
  assert.equal(four.options[0].fits, false, 'budget style is $2,086 for four: still over $1,900');
  assert.equal(four.options[1].total, 1832);
  assert.equal(four.options[1].fits, true, 'budget style one day shorter fits');
  // Headroom per person when it fits.
  const fits = fitBudget({ destinations: ['Tokyo', 'Kyoto'], days: 6, travellers: 4, budgetUSD: 5000 });
  assert.equal(fits.headroom, 5000 - 4134);
  assert.equal(fits.perPersonHeadroom, Math.round((5000 - 4134) / 4));
  assert.match(fitBudgetSummary(fits), /\(\$217 per person\)/);
});

test('shorter trips never go below the cities\' minimum days', () => {
  assert.equal(minDaysOf('Tokyo'), 3);
  assert.equal(minDaysOf('Kyoto'), 2);
  // 6 days: Tokyo (3) and Kyoto (3); only Kyoto can lose a day before both are at their minimums (5).
  const six = fitBudget({ ...SAMPLE, budgetUSD: 100 });
  const shorter = six.options.filter((o) => o.kind === 'mid-shorter');
  assert.equal(shorter.length, 1, 'only one day can be dropped before the minimums are reached');
  assert.match(shorter[0].changes, /Kyoto \(3 → 2 days\)/);
  assert.equal(shorter[0].total, 1759);
  assert.equal(six.options.filter((o) => o.kind === 'budget-shorter').length, 1);

  // 5 days is already the minimum (3 + 2): no shorter-trip option at all.
  const five = fitBudget({ ...SAMPLE, days: 5, budgetUSD: 100 });
  assert.equal(five.days, 5);
  assert.deepEqual(five.options.map((o) => o.kind), ['budget-style', 'mid-drop-sights']);
  for (const o of five.options) assert.ok(!/shorter/.test(o.kind) && !/drop 1 day/.test(o.changes));
  assert.ok(!five.options.some((o) => /day/.test(o.label)), 'no day-dropping option at minimum days');

  // A long trip stops at the cap of 5 options and every shorter option keeps each city at or above its minimum.
  const long = fitBudget({ destinations: ['Lisbon', 'Porto'], days: 8, travellers: 2, budgetUSD: 100 });
  assert.equal(long.options.length, FIT_MAX_OPTIONS);
  assert.deepEqual(long.options.map((o) => o.kind), ['budget-style', 'budget-shorter', 'mid-shorter', 'mid-shorter', 'mid-drop-sights']);
  const minTotal = minDaysOf('Lisbon') + minDaysOf('Porto');
  assert.equal(minTotal, 4);
  // 8 -> 7 (Lisbon 4 -> 3) -> 6 (Porto 4 -> 3); each stays at or above the minimum.
  assert.match(long.options[2].changes, /Lisbon \(4 → 3 days\)/);
  assert.match(long.options[3].changes, /Lisbon \(4 → 3\), Porto \(4 → 3\)/);
  assert.ok(long.options[3].total < long.options[2].total);
  assert.ok(long.notes?.some((n) => /None of these options brings the trip within/.test(n)));
  assert.ok(long.notes?.some((n) => /No standard change/.test(n)) === false);
});

test('when no option fits, the notes say so; when there is nothing to change, that is said too', () => {
  const impossible = fitBudget({ ...SAMPLE, budgetUSD: 900 });
  assert.equal(impossible.fits, false);
  assert.ok(impossible.options.length > 0);
  assert.ok(impossible.options.every((o) => !o.fits), 'nothing reaches $900');
  assert.ok(impossible.notes?.some((n) => /None of these options brings the trip within your \$900 budget/.test(n)));
  const text = fitBudgetSummary(impossible);
  assert.match(text, /still \$143 over budget/);
  assert.match(text, /None of these options brings the trip within your \$900 budget/);
});

test('the priciest-sights option leaves out the most expensive optional sights, respects mustSee and keeps the caller\'s avoid', () => {
  // With Tokyo Skytree as a must-see, it is never avoided; the next paid sight (Nijo Castle, $9) takes the slot.
  const withMust = fitBudget({ ...SAMPLE, budgetUSD: 1900, mustSee: ['Tokyo Skytree'] });
  const drop = withMust.options.find((o) => o.kind === 'mid-drop-sights')!;
  assert.ok(drop);
  assert.ok(!/Skytree/.test(drop.changes), 'a must-see is never left out');
  assert.match(drop.changes, /Nijo Castle \(\$9\)/);
  assert.equal(
    drop.total,
    planTrip({
      destinations: ['Tokyo', 'Kyoto'],
      days: 6,
      travellers: 2,
      style: 'mid',
      mustSee: ['Tokyo Skytree'],
      avoid: ['kyoto-pontocho', 'tokyo-golden-gai', 'tokyo-tsukiji-outer-market', 'kyoto-nishiki-market', 'kyoto-nijo-castle'],
    }).budget.total,
  );
  assert.equal(drop.fits, true);

  // The caller's own avoid is kept, and the option only removes from what is left.
  const withAvoid = fitBudget({ ...SAMPLE, budgetUSD: 1900, avoid: ['Pontocho Alley'] });
  const drop2 = withAvoid.options.find((o) => o.kind === 'mid-drop-sights')!;
  assert.ok(!/Pontocho/.test(drop2.changes), 'Pontocho was already left out by the caller');
  assert.match(drop2.changes, /^Leave out 4 paid sights: Shinjuku Golden Gai \(\$25\)/);
  assert.equal(withAvoid.total, planTrip({ destinations: ['Tokyo', 'Kyoto'], days: 6, travellers: 2, style: 'mid', avoid: ['Pontocho Alley'] }).budget.total);

  // One sight is enough when the gap is small: stops at the first sight that fits.
  const near = fitBudget({ ...SAMPLE, budgetUSD: 2000 });
  const one = near.options.find((o) => o.kind === 'mid-drop-sights')!;
  assert.equal(one.label, 'Balanced style, leave out the priciest sight');
  assert.equal(one.changes, 'Leave out 1 paid sight: Pontocho Alley ($40).');
  assert.equal(one.fits, true);
  assert.equal(one.total, 1995);
});

test('other trip inputs reach planTrip unchanged: returnToStart, pace and avoid change the base total', () => {
  const plain = fitBudget({ ...SAMPLE, budgetUSD: 1900 });
  const back = fitBudget({ ...SAMPLE, budgetUSD: 1900, returnToStart: true });
  assert.equal(back.total, planTrip({ destinations: ['Tokyo', 'Kyoto'], days: 6, travellers: 2, style: 'mid', returnToStart: true }).budget.total);
  assert.ok(back.total > plain.total, 'the return leg is charged');
  assert.equal(back.gap, back.total - 1900);
  const avoided = fitBudget({ ...SAMPLE, budgetUSD: 1900, avoid: ['Pontocho Alley'] });
  assert.equal(avoided.total, planTrip({ destinations: ['Tokyo', 'Kyoto'], days: 6, travellers: 2, style: 'mid', avoid: ['Pontocho Alley'] }).budget.total);
  assert.equal(avoided.total, 1995);
  const relaxed = fitBudget({ ...SAMPLE, budgetUSD: 1900, pace: 'relaxed' });
  assert.equal(relaxed.total, planTrip({ destinations: ['Tokyo', 'Kyoto'], days: 6, travellers: 2, style: 'mid', pace: 'relaxed' }).budget.total);
});

test('parseBudgetUSD reads numbers and numeric text and refuses everything else with a PlanError', () => {
  assert.equal(parseBudgetUSD(2500), 2500);
  assert.equal(parseBudgetUSD(0.5), 0.5);
  assert.equal(parseBudgetUSD('2500'), 2500);
  assert.equal(parseBudgetUSD('$2,500'), 2500);
  assert.equal(parseBudgetUSD(' 2,500 '), 2500);
  for (const bad of [0, -1, -0.01, NaN, Infinity, -Infinity, '', '   ', 'abc', '$', '-500', '2.5k', '1e3', null, undefined, {}, [], true]) {
    assert.throws(() => parseBudgetUSD(bad), (e: unknown) => e instanceof PlanError, `parseBudgetUSD(${JSON.stringify(bad)}) throws`);
  }
  assert.throws(() => parseBudgetUSD(0), /budgetUSD must be a positive number/);
  assert.throws(() => parseBudgetUSD('abc'), /budgetUSD must be a positive number of US dollars for the whole group, such as 2500 \(got "abc"\)/);
  assert.throws(() => parseBudgetUSD(undefined), /Give budgetUSD/);
  assert.throws(() => fitBudget({ ...SAMPLE, budgetUSD: 0 }), PlanError);
  assert.throws(() => fitBudget({ ...SAMPLE, budgetUSD: -10 }), PlanError);
  assert.throws(() => fitBudget({ ...SAMPLE, budgetUSD: 'cheap' }), PlanError);
});

test('an unknown city is the same PlanError as plan_trip', () => {
  assert.throws(() => fitBudget({ destinations: ['Atlantis'], budgetUSD: 1000 }), (e: unknown) => {
    assert.ok(e instanceof PlanError);
    assert.match(e.message, /^Not in the TripCanvas dataset yet: Atlantis/);
    return true;
  });
});

test('MCP: text equals the summary, structuredContent carries the result plus dataQuality, and bad input is an isError with a clear message', async () => {
  const { client, close } = await connect();
  try {
    const res = (await client.callTool({ name: 'fit_budget', arguments: { destinations: ['Tokyo', 'Kyoto'], days: 6, travellers: 2, budgetUSD: 1900 } })) as ToolResult;
    assert.ok(!res.isError, res.content[0].text);
    const sc = res.structuredContent!;
    const direct = fitBudget({ destinations: ['Tokyo', 'Kyoto'], days: 6, travellers: 2, budgetUSD: 1900 });
    assert.equal(res.content[0].text, fitBudgetSummary(direct));
    assert.deepEqual({ ...sc, dataQuality: undefined }, { ...direct, dataQuality: undefined });
    assert.equal(sc.dataQuality?.estimates, true);
    assert.deepEqual(Object.keys(sc).sort(), [
      'cities',
      'dataQuality',
      'days',
      'fits',
      'gap',
      'headroom',
      'kind',
      'notes',
      'options',
      'perPerson',
      'perPersonGap',
      'perPersonHeadroom',
      'target',
      'total',
      'travellers',
    ]);
    assert.deepEqual(Object.keys(sc.options[0]).sort(), ['changes', 'fits', 'kind', 'label', 'perPerson', 'perPersonSaving', 'saving', 'total']);

    const text = res.content[0].text!;
    assert.match(text, /^Budget fit: \$1,900 target for 6 days in Tokyo and Kyoto \(2 travellers, balanced tier\)\./);
    assert.match(text, /^Total \$2,067 — \$167 over budget \(\$84 per person\)\.$/m);
    assert.match(text, /^Options to close the gap \(each total is the whole party, from plan_trip\):$/m);
    assert.match(text, /^1\. Switch to budget style: .* Total \$1,043 \(saves \$1,024, \$512 per person\) — fits, \$857 under budget \(\$429 per person\)\.$/m);
    assert.match(text, /^4\. Balanced style, leave out the 5 priciest sights: .* Total \$1,885 \(saves \$182, \$91 per person\) — fits, \$15 under budget \(\$8 per person\)\.$/m);

    // Fits case over MCP.
    const fits = (await client.callTool({ name: 'fit_budget', arguments: { destinations: ['Tokyo', 'Kyoto'], days: 6, travellers: 2, budgetUSD: 2500 } })) as ToolResult;
    assert.ok(!fits.isError);
    assert.equal(fits.structuredContent?.fits, true);
    assert.deepEqual(fits.structuredContent?.options, []);

    // Invalid budgets and unknown cities come back as clear tool errors.
    for (const bad of [0, -5, 'abc']) {
      const err = (await client.callTool({ name: 'fit_budget', arguments: { destinations: ['Tokyo'], budgetUSD: bad } })) as ToolResult;
      assert.equal(err.isError, true, `budgetUSD ${JSON.stringify(bad)} is an error`);
      assert.match(err.content[0].text ?? '', /^budgetUSD must be a positive number of US dollars for the whole group/);
    }
    const unknown = (await client.callTool({ name: 'fit_budget', arguments: { destinations: ['Atlantis'], budgetUSD: 1000 } })) as ToolResult;
    assert.equal(unknown.isError, true);
    assert.match(unknown.content[0].text ?? '', /^Not in the TripCanvas dataset yet: Atlantis/);
    const missing = (await client.callTool({ name: 'fit_budget', arguments: { destinations: ['Tokyo'] } })) as ToolResult;
    assert.equal(missing.isError, true);
    assert.match(missing.content[0].text ?? '', /^Input validation error: Invalid arguments for tool fit_budget/);
  } finally {
    await close();
  }
});

test('deterministic: repeated calls give byte-identical output', () => {
  const a = fitBudget({ ...SAMPLE, budgetUSD: 1900 });
  const b = fitBudget({ ...SAMPLE, budgetUSD: 1900 });
  assert.deepEqual(a, b);
  assert.equal(fitBudgetSummary(a), fitBudgetSummary(b));
  assert.equal(JSON.stringify(a), JSON.stringify(b));
  const c = fitBudget({ destinations: ['Lisbon', 'Porto'], days: 8, travellers: 2, budgetUSD: 100 });
  assert.equal(JSON.stringify(c), JSON.stringify(fitBudget({ destinations: ['Lisbon', 'Porto'], days: 8, travellers: 2, budgetUSD: 100 })));
});

test('at most five options are returned and the priciest-sights option keeps its place', () => {
  const r = fitBudget({ destinations: ['Lisbon', 'Porto'], days: 8, travellers: 2, budgetUSD: 100 });
  assert.ok(r.options.length <= FIT_MAX_OPTIONS);
  assert.equal(r.options.length, 5);
  assert.equal(r.options[r.options.length - 1].kind, 'mid-drop-sights');
  for (const o of r.options) assert.ok(o.total > 0 && o.saving === r.total - o.total);
});
