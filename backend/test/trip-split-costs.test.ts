// Split costs (round 39): `split_costs` divides a trip cost among travellers in integer cents.
// One total or a list of named categories; travellers as names or a count; optional custom weights
// (`shares`) and optional who paid how much (`paidBy`, which must add up to the total). Every
// traveller gets their share, what they paid and their balance (owes / is owed), and with paidBy
// the answer adds the settle-up transfers (largest debtor to largest creditor first). These tests
// cover the engine arithmetic (cents parsing, allocation and remainder ties, settlement, invariants
// over a seeded fuzz), the text summary and the MCP tool registration and errors.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { DATA_QUALITY } from '../src/engine/provenance.js';
import {
  SPLIT_MAX_CATEGORIES,
  SPLIT_MAX_CENTS,
  SPLIT_MAX_TRAVELLERS,
  SPLIT_MAX_WEIGHT,
  SPLIT_NAME_MAX,
  SPLIT_NOTE,
  allocateCents,
  formatSplitCents,
  parseSplitCents,
  parseSplitWeight,
  settleUp,
  splitCosts,
  splitCostsSummary,
  type SplitCostsParams,
} from '../src/engine/split.js';
import { PlanError } from '../src/engine/planner.js';
import { createServer } from '../src/server.js';
import type { SplitCostsResult, SplitPerson, SplitTransfer } from '../src/types.js';

async function connect() {
  const server = createServer();
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'split-costs-test', version: '0' });
  await Promise.all([server.connect(a), client.connect(b)]);
  return { client, close: () => client.close() };
}

type ToolResult = {
  isError?: boolean;
  content: Array<{ type: string; text: string }>;
  structuredContent?: SplitCostsResult & { dataQuality?: typeof DATA_QUALITY };
};

const throwsPlan = (fn: () => unknown, re: RegExp, msg?: string) => {
  assert.throws(fn, (e: unknown) => e instanceof PlanError && re.test(e.message), msg ?? `expected PlanError matching ${re}`);
};

/** Sum of every person's share, in cents. */
const shareSum = (r: SplitCostsResult): number => r.travellers.reduce((n, p) => n + p.shareCents, 0);
const byName = (r: SplitCostsResult, name: string): SplitPerson => r.travellers.find((p) => p.name === name)!;

// ---------- registration ----------

test('split_costs is registered read-only, closed-world and text only, with its own inputs', async () => {
  const { client, close } = await connect();
  try {
    const tools = (await client.listTools()).tools;
    const tool = tools.find((t) => t.name === 'split_costs');
    assert.ok(tool, 'split_costs is registered');
    assert.equal(tools.length, 23, 'twenty-three tools now');
    assert.equal(tool.annotations?.readOnlyHint, true);
    assert.equal(tool.annotations?.openWorldHint, false);
    assert.equal(tool._meta?.ui, undefined, 'split_costs has no view');
    const props = tool.inputSchema.properties as Record<string, { type?: string; description?: string; minItems?: number; maxItems?: number; anyOf?: unknown[]; minimum?: number; maximum?: number }>;
    assert.deepEqual(Object.keys(props).sort(), ['categories', 'paidBy', 'shares', 'total', 'travellers']);
    assert.deepEqual([...(tool.inputSchema.required ?? [])], ['travellers'], 'only travellers is required');
    assert.match(props.total.description ?? '', /Give total or categories, not both/);
    assert.equal(props.categories.minItems, 1);
    assert.equal(props.categories.maxItems, SPLIT_MAX_CATEGORIES);
    assert.match(props.categories.description ?? '', /added up and split/);
    assert.match(props.travellers.description ?? '', new RegExp(`Traveller 1.*${SPLIT_MAX_TRAVELLERS} at most|${SPLIT_MAX_TRAVELLERS} at most`));
    assert.ok((props.travellers.anyOf ?? []).length >= 2, 'travellers accepts names or a count');
    assert.match(props.shares.description ?? '', /not listed counts as 1/);
    assert.match(props.shares.description ?? '', /weight 0 pays nothing/);
    assert.match(props.paidBy.description ?? '', /must add up to the total/);
    const desc = tool.description ?? '';
    assert.match(desc, /integer cents/);
    assert.match(desc, /leftover cents go to the largest fractional remainders, ties to the earlier traveller/);
    assert.match(desc, /settle-up transfers/);
    assert.match(desc, /paidBy/);
  } finally {
    await close();
  }
});

// ---------- money and weight parsing ----------

test('parseSplitCents reads numbers and "$1,234.50" text into integer cents and refuses bad amounts', () => {
  assert.equal(parseSplitCents(0, 'x'), 0);
  assert.equal(parseSplitCents(100, 'x'), 10000);
  assert.equal(parseSplitCents(19.99, 'x'), 1999, 'float 19.99 * 100 is 1998.9999999999998');
  assert.equal(parseSplitCents(0.1, 'x'), 10);
  assert.equal(parseSplitCents(1200.5, 'x'), 120050);
  assert.equal(parseSplitCents('1200.5', 'x'), 120050);
  assert.equal(parseSplitCents('$1,200.50', 'x'), 120050);
  assert.equal(parseSplitCents(' $ 1,234.56 ', 'x'), 123456);
  assert.equal(parseSplitCents('0', 'x'), 0);
  assert.equal(parseSplitCents('1,000,000.00', 'x'), 100000000);
  assert.equal(parseSplitCents(1e7, 'x'), SPLIT_MAX_CENTS);
  assert.equal(parseSplitCents(9999999.99, 'x'), SPLIT_MAX_CENTS - 1, 'largest two-decimal amount');
  // Round 40: a string with misplaced commas or spaces inside the digits ("$1,2,3" -> $123,
  // "1 2" -> $12) was silently read as a different amount. Only plain digits or proper thousands
  // groups are amounts now.
  for (const bad of ['1,2,3', '1,00', '12,34', '1,,200', '1,2000', '1,200,00', '1 2', '$1 200', '1\u202e2', '1,234.5.6']) {
    throwsPlan(() => parseSplitCents(bad, 'total'), /^total must be an amount in US dollars from 0 to 10000000/);
  }
  assert.ok(Object.is(parseSplitCents(-0, 'x'), 0), 'negative zero is read as zero');
  for (const bad of [-1, '-1', -0.01, 1.234, '1.234', '0.001', 'abc', '', '  ', '$', '1,23.4.5', NaN, Infinity, -Infinity, 1e7 + 0.01, 1e20, true, null, undefined, {}, []]) {
    throwsPlan(() => parseSplitCents(bad, 'total'), /^total must be an amount in US dollars from 0 to 10000000 with at most two decimal places/);
  }
  throwsPlan(() => parseSplitCents('abc', 'total'), /\(got "abc"\)/);
  throwsPlan(() => parseSplitCents(-1, 'total'), /\(got -1\)/);
});

test('parseSplitWeight reads weights to six decimal places and keeps millionths exactly', () => {
  assert.deepEqual(parseSplitWeight(2, 'w'), { weight: 2, micro: 2_000_000n });
  assert.deepEqual(parseSplitWeight(0, 'w'), { weight: 0, micro: 0n });
  assert.deepEqual(parseSplitWeight('0.5', 'w'), { weight: 0.5, micro: 500_000n });
  assert.deepEqual(parseSplitWeight(1.000001, 'w'), { weight: 1.000001, micro: 1_000_001n });
  assert.deepEqual(parseSplitWeight(SPLIT_MAX_WEIGHT, 'w'), { weight: 1e6, micro: 1_000_000_000_000n });
  for (const bad of [-1, '-1', 0.0000001, '0.1234567', 'x', '', NaN, Infinity, 1e6 + 1, null, undefined, true, {}]) {
    throwsPlan(() => parseSplitWeight(bad, 'shares["Ana"]'), /^shares\["Ana"\] must be a weight from 0 to 1000000 with at most six decimal places/);
  }
});

test('formatSplitCents: whole dollars lose .00, fractions keep two digits, thousands get commas', () => {
  assert.equal(formatSplitCents(0), '$0');
  assert.equal(formatSplitCents(5), '$0.05');
  assert.equal(formatSplitCents(50), '$0.50');
  assert.equal(formatSplitCents(3333), '$33.33');
  assert.equal(formatSplitCents(3334), '$33.34');
  assert.equal(formatSplitCents(10000), '$100');
  assert.equal(formatSplitCents(123456), '$1,234.56');
  assert.equal(formatSplitCents(-125), '-$1.25');
});

// ---------- travellers ----------

test('travellers: a name list, text like "Ana, Ben and Cy", or a count numbered Traveller 1..N', () => {
  const list = splitCosts({ total: 60, travellers: ['Ana', 'Ben', 'Cy'] });
  assert.deepEqual(list.travellers.map((p) => p.name), ['Ana', 'Ben', 'Cy']);
  assert.deepEqual(list.travellers.map((p) => p.shareCents), [2000, 2000, 2000]);

  const text = splitCosts({ total: 60, travellers: 'Ana, Ben and Cy' });
  assert.deepEqual(text.travellers.map((p) => p.name), ['Ana', 'Ben', 'Cy']);
  assert.deepEqual(splitCosts({ total: 60, travellers: 'Ana; Ben & Cy + Dee' }).travellers.map((p) => p.name), ['Ana', 'Ben', 'Cy', 'Dee']);
  assert.deepEqual(splitCosts({ total: 60, travellers: 'Fernando' }).travellers.map((p) => p.name), ['Fernando'], '"and" inside a name is not a separator');

  const count = splitCosts({ total: 60, travellers: 3 });
  assert.deepEqual(count.travellers.map((p) => p.name), ['Traveller 1', 'Traveller 2', 'Traveller 3']);
  assert.deepEqual(count.travellers.map((p) => p.shareCents), [2000, 2000, 2000]);

  const one = splitCosts({ total: 12.5, travellers: 1, paidBy: { 'Traveller 1': 12.5 } });
  assert.equal(one.travellers[0].shareCents, 1250);
  assert.equal(one.travellers[0].balanceCents, 0);
  assert.deepEqual(one.transfers, []);

  // Names are cleaned: surrounding and repeated spaces collapse, control characters become spaces.
  assert.deepEqual(splitCosts({ total: 10, travellers: ['  Ana   Maria ', 'Ben'] }).travellers.map((p) => p.name), ['Ana Maria', 'Ben']);
});

test('travellers: blank, duplicate, too many and wrongly typed names are clear errors', () => {
  throwsPlan(() => splitCosts({ total: 10, travellers: [] }), /Give at least one traveller/);
  throwsPlan(() => splitCosts({ total: 10, travellers: '' }), /Give at least one traveller/);
  throwsPlan(() => splitCosts({ total: 10, travellers: ' , ; ' }), /Give at least one traveller/);
  throwsPlan(() => splitCosts({ total: 10, travellers: ['Ana', ''] }), /Traveller names cannot be blank/);
  throwsPlan(() => splitCosts({ total: 10, travellers: ['Ana', '   '] }), /Traveller names cannot be blank/);
  throwsPlan(() => splitCosts({ total: 10, travellers: ['Ana', 'ana'] }), /Travellers must have different names: "Ana" was listed twice/);
  throwsPlan(() => splitCosts({ total: 10, travellers: 'Ana, ana' }), /Travellers must have different names/);
  throwsPlan(() => splitCosts({ total: 10, travellers: 0 }), /count must be a whole number from 1 to 20/);
  throwsPlan(() => splitCosts({ total: 10, travellers: -2 }), /count must be a whole number from 1 to 20/);
  throwsPlan(() => splitCosts({ total: 10, travellers: 2.5 }), /count must be a whole number from 1 to 20/);
  throwsPlan(() => splitCosts({ total: 10, travellers: SPLIT_MAX_TRAVELLERS + 1 }), /count must be a whole number from 1 to 20/);
  throwsPlan(() => splitCosts({ total: 10, travellers: Array.from({ length: SPLIT_MAX_TRAVELLERS + 1 }, (_, i) => `P${i}`) }), /Too many travellers: at most 20, got 21/);
  throwsPlan(() => splitCosts({ total: 10, travellers: ['A'.repeat(SPLIT_NAME_MAX + 1)] }), new RegExp(`at most ${SPLIT_NAME_MAX} characters`));
  throwsPlan(() => splitCosts({ total: 10, travellers: [42 as unknown as string] }), /travellers names must be text/);
  throwsPlan(() => splitCosts({ total: 10, travellers: {} as unknown as string[] }), /Give travellers: names such as/);
  throwsPlan(() => splitCosts({ total: 10 } as unknown as SplitCostsParams), /Give travellers: names such as/);
  throwsPlan(() => splitCosts(undefined as unknown as SplitCostsParams), /Give total \(or categories\) and travellers/);
  // Exactly the limit works.
  const twenty = splitCosts({ total: 20, travellers: SPLIT_MAX_TRAVELLERS });
  assert.equal(twenty.travellers.length, SPLIT_MAX_TRAVELLERS);
  assert.ok(twenty.travellers.every((p) => p.shareCents === 100));
  const longest = splitCosts({ total: 10, travellers: ['B'.repeat(SPLIT_NAME_MAX)] });
  assert.equal(longest.travellers[0].name.length, SPLIT_NAME_MAX);
});

// ---------- allocation and remainder handling ----------

test('equal split of $100 among 3: 33.34 / 33.33 / 33.33, the leftover cent to the earlier traveller', () => {
  const r = splitCosts({ total: 100, travellers: ['Ana', 'Ben', 'Cy'] });
  assert.equal(r.totalCents, 10000);
  assert.equal(r.totalUSD, 100);
  assert.deepEqual(r.travellers.map((p) => p.shareCents), [3334, 3333, 3333]);
  assert.equal(shareSum(r), 10000);
  // Order matters for the leftover cent: reversing the names moves it to the new first traveller.
  assert.deepEqual(splitCosts({ total: 100, travellers: ['Cy', 'Ben', 'Ana'] }).travellers.map((p) => p.shareCents), [3334, 3333, 3333]);
  // $0.10 among 3 is 4 / 3 / 3 cents; $0.01 among 3 is 1 / 0 / 0.
  assert.deepEqual(splitCosts({ total: 0.1, travellers: 3 }).travellers.map((p) => p.shareCents), [4, 3, 3]);
  assert.deepEqual(splitCosts({ total: 0.01, travellers: 3 }).travellers.map((p) => p.shareCents), [1, 0, 0]);
  // Every remainder pattern for 7 travellers and totals 0..30 cents: the first (total mod 7) get one more.
  for (let cents = 0; cents <= 30; cents++) {
    const shares = splitCosts({ total: cents / 100, travellers: 7 }).travellers.map((p) => p.shareCents);
    const base = Math.floor(cents / 7);
    const extra = cents % 7;
    assert.deepEqual(shares, Array.from({ length: 7 }, (_, i) => base + (i < extra ? 1 : 0)), `total ${cents} cents`);
    assert.equal(shares.reduce((a, b) => a + b, 0), cents);
  }
  // $0 is a valid split: everyone's share is zero.
  const zero = splitCosts({ total: 0, travellers: ['Ana', 'Ben'] });
  assert.deepEqual(zero.travellers.map((p) => p.shareCents), [0, 0]);
  assert.equal(zero.totalUSD, 0);
});

test('allocateCents: floor then largest fractional remainder, ties to the earlier traveller', () => {
  // 10 cents by weights 3:2:1 = 5, 3.33, 1.67: floors 5+3+1 = 9, the extra goes to the 1.67 (index 2).
  assert.deepEqual(allocateCents(10, [3n, 2n, 1n].map((w) => w * 1_000_000n)), [5, 3, 2]);
  // 5 cents by 3:2:1 = 2.5, 1.67, 0.83: floors 2+1+0 = 3, the two extras go to index 2 (rem 5) then index 1 (rem 4).
  assert.deepEqual(allocateCents(5, [3n, 2n, 1n].map((w) => w * 1_000_000n)), [2, 2, 1]);
  // 100 cents by 1:2:3 = 16.67, 33.33, 50: the extra goes to index 0 (rem 4/6), not index 2 (rem 0).
  assert.deepEqual(allocateCents(100, [1n, 2n, 3n].map((w) => w * 1_000_000n)), [17, 33, 50]);
  // 100 cents by 1:1:2:2 = 16.67, 16.67, 33.33, 33.33: floors 16+16+33+33 = 98, the two extras go to
  // the tied largest remainders, indices 0 and 1 (4/6 each, against 2/6 for the 2s).
  assert.deepEqual(allocateCents(100, [1n, 1n, 2n, 2n].map((w) => w * 1_000_000n)), [17, 17, 33, 33]);
  // Exact division leaves no leftover: 100 by 1:1:2 -> 25, 25, 50.
  assert.deepEqual(allocateCents(100, [1n, 1n, 2n].map((w) => w * 1_000_000n)), [25, 25, 50]);
  // Weight zero gets nothing, even when there is a leftover cent.
  assert.deepEqual(allocateCents(7, [0n, 1_000_000n, 1_000_000n]), [0, 4, 3]);
  assert.deepEqual(allocateCents(0, [1_000_000n, 2_000_000n]), [0, 0]);
  // BigInt: $10,000,000 (1e9 cents) at weight 1,000,000 vs 0.000001: the billionth-cent precision of the
  // 1e21 product decides the leftover cent, and it goes to the larger remainder (the first traveller).
  assert.deepEqual(allocateCents(SPLIT_MAX_CENTS, [1_000_000_000_000n, 1n]), [1_000_000_000, 0]);
  throwsPlan(() => allocateCents(100, [0n, 0n]), /At least one traveller must have a share above zero/);
  // A seeded sweep: shares are integers, non-negative, and always add up to the total.
  let seed = 0x51f7c0de;
  const rnd = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let k = 0; k < 400; k++) {
    const n = 1 + Math.floor(rnd() * 12);
    const total = k % 10 === 0 ? Math.floor(rnd() * 20) : Math.floor(rnd() * 1_000_000_000);
    const ws = Array.from({ length: n }, () => BigInt(1 + Math.floor(rnd() * 1_000_000_000_000)));
    const shares = allocateCents(total, ws);
    assert.equal(shares.length, n);
    assert.ok(shares.every((s) => Number.isInteger(s) && s >= 0));
    assert.equal(shares.reduce((a, b) => a + b, 0), total, `sweep ${k}: total ${total}`);
  }
});

test('custom shares: ratios, percentages, defaults of 1, zero weights and fractional weights', () => {
  // 2:1 between two: $100 -> $66.67 / $33.33 (the .67 gets the leftover cent, since 2/3 > 1/3).
  const two = splitCosts({ total: 100, travellers: ['Ana', 'Ben'], shares: { Ana: 2 } });
  assert.deepEqual(two.travellers.map((p) => [p.name, p.weight, p.shareCents]), [['Ana', 2, 6667], ['Ben', 1, 3333]]);

  // 2:1:1 with only Ana listed: Ben and Cy default to 1.
  const flat = splitCosts({ total: 100, travellers: ['Ana', 'Ben', 'Cy'], shares: { Ana: 2 } });
  assert.deepEqual(flat.travellers.map((p) => [p.weight, p.shareCents]), [[2, 5000], [1, 2500], [1, 2500]]);

  // Percentages as weights: 50/30/20.
  assert.deepEqual(splitCosts({ total: 100, travellers: ['Ana', 'Ben', 'Cy'], shares: { Ana: 50, Ben: 30, Cy: 20 } }).travellers.map((p) => p.shareCents), [5000, 3000, 2000]);

  // Fractional weights 0.5 : 1.5 = 1:3.
  assert.deepEqual(splitCosts({ total: 100, travellers: ['Ana', 'Ben'], shares: { Ana: 0.5, Ben: 1.5 } }).travellers.map((p) => p.shareCents), [2500, 7500]);

  // Weight 0 pays nothing of this cost; everyone else shares the rest.
  const zero = splitCosts({ total: 100, travellers: ['Ana', 'Ben', 'Cy'], shares: { Ben: 0 } });
  assert.deepEqual(zero.travellers.map((p) => [p.name, p.weight, p.shareCents]), [['Ana', 1, 5000], ['Ben', 0, 0], ['Cy', 1, 5000]]);

  // Weights as numeric text work too.
  assert.equal(splitCosts({ total: 30, travellers: ['Ana', 'Ben'], shares: { Ana: '1', Ben: '2' } }).travellers[1].shareCents, 2000);

  // A seeded sweep over uneven weights: every share is within one cent of the exact proportional share.
  let seed = 0x0ddba11;
  const rnd = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let k = 0; k < 200; k++) {
    const n = 1 + Math.floor(rnd() * 8);
    const total = Math.floor(rnd() * 10_000_000);
    const ws: number[] = Array.from({ length: n }, () => Math.floor(rnd() * 500_000) / 1000);
    let anyPositive = false;
    for (const w of ws) if (w > 0) anyPositive = true;
    if (!anyPositive) ws[0] = 1;
    const names = ws.map((_, i) => `P${i}`);
    const shares = Object.fromEntries(names.map((name, i) => [name, ws[i]]));
    const r = splitCosts({ total: total / 100, travellers: names, shares });
    assert.equal(shareSum(r), total, `sweep ${k}`);
    const W = ws.reduce((a, b) => a + b, 0);
    for (let i = 0; i < n; i++) {
      const exact = (total * ws[i]) / W;
      assert.ok(Math.abs(r.travellers[i].shareCents - exact) < 1, `sweep ${k}: person ${i} share ${r.travellers[i].shareCents} vs exact ${exact}`);
    }
  }

  // All zero weights and unknown names are errors.
  throwsPlan(() => splitCosts({ total: 100, travellers: ['Ana', 'Ben'], shares: { Ana: 0, Ben: 0 } }), /At least one traveller must have a share above zero/);
  throwsPlan(() => splitCosts({ total: 100, travellers: ['Ana', 'Ben'], shares: { Cy: 1 } }), /shares names a traveller who is not in travellers: "Cy"\. Travellers: Ana, Ben\./);
  throwsPlan(() => splitCosts({ total: 100, travellers: ['Ana', 'Ben'], shares: { Ana: -1 } }), /^shares\["Ana"\] must be a weight from 0 to 1000000/);
  throwsPlan(() => splitCosts({ total: 100, travellers: ['Ana', 'Ben'], shares: [] as unknown as Record<string, number> }), /shares must map traveller names to numbers/);
  throwsPlan(() => splitCosts({ total: 100, travellers: ['Ana', 'Ben'], shares: { '': 1 } }), /shares has a blank traveller name/);
  throwsPlan(() => splitCosts({ total: 100, travellers: ['Ana', 'Ben'], shares: { Ana: 1, ' ana ': 2 } }), /shares lists Ana more than once/);
  // A map key matches ignoring case and surrounding spaces; empty shares means equal shares.
  const loose = splitCosts({ total: 90, travellers: ['Ana', 'Ben'], shares: { ' Ana ': 2 } });
  assert.deepEqual(loose.travellers.map((p) => p.shareCents), [6000, 3000]);
  assert.equal(splitCosts({ total: 90, travellers: ['Ana', 'Ben'], shares: {} }).travellers[0].shareCents, 4500);
});

// ---------- categories ----------

test('categories: named amounts are added up, echoed in cents, and split; defaults and errors', () => {
  const r = splitCosts({
    categories: [
      { name: 'Stay', amount: 600 },
      { name: 'Food', amount: '360.50' },
      { amount: 39.5 },
    ],
    travellers: ['Ana', 'Ben'],
    paidBy: { Ana: 1000 },
  });
  assert.equal(r.totalCents, 100000);
  assert.equal(r.totalUSD, 1000);
  assert.deepEqual(r.categories, [
    { name: 'Stay', cents: 60000 },
    { name: 'Food', cents: 36050 },
    { name: 'Category 3', cents: 3950 },
  ]);
  assert.equal(r.categories!.reduce((n, c) => n + c.cents, 0), r.totalCents);
  assert.deepEqual(r.travellers.map((p) => p.shareCents), [50000, 50000]);
  assert.equal(r.travellers[0].balanceCents, 50000, 'Ana paid $1,000 against a $500 share');
  assert.deepEqual(r.transfers, [{ from: 'Ben', to: 'Ana', cents: 50000 }]);

  // A single category is just an amount; category names with spaces are kept clean.
  const one = splitCosts({ categories: [{ name: '  Gas  ', amount: '100' }], travellers: 2 });
  assert.deepEqual(one.categories, [{ name: 'Gas', cents: 10000 }]);
  assert.equal(shareSum(one), 10000);

  // total and categories together are refused; neither is refused.
  throwsPlan(() => splitCosts({ total: 100, categories: [{ amount: 50 }], travellers: 2 }), /Give either total or categories, not both/);
  throwsPlan(() => splitCosts({ travellers: 2 }), /Give total: the cost to split in US dollars/);
  throwsPlan(() => splitCosts({ total: null, categories: null, travellers: 2 } as unknown as SplitCostsParams), /Give total: the cost to split/);
  // Category list limits and bad values.
  throwsPlan(() => splitCosts({ categories: [], travellers: 2 }), /categories must be a list of 1 to 20/);
  throwsPlan(
    () => splitCosts({ categories: Array.from({ length: SPLIT_MAX_CATEGORIES + 1 }, () => ({ amount: 1 })), travellers: 2 }),
    /Too many categories: at most 20, got 21/,
  );
  throwsPlan(() => splitCosts({ categories: [{ amount: 5 }, null as unknown as { amount: number }], travellers: 2 }), /categories\[1\] must be \{ name, amount \}/);
  throwsPlan(() => splitCosts({ categories: [{ name: '   ', amount: 5 }], travellers: 2 }), /categories\[0\]\.name cannot be blank/);
  throwsPlan(() => splitCosts({ categories: [{ name: 7 as unknown as string, amount: 5 }], travellers: 2 }), /categories\[0\]\.name must be text/);
  throwsPlan(() => splitCosts({ categories: [{ name: 'X'.repeat(61), amount: 5 }], travellers: 2 }), /categories\[0\]\.name can be at most 60 characters/);
  throwsPlan(() => splitCosts({ categories: [{ name: 'Stay', amount: -5 }], travellers: 2 }), /^categories\[0\]\.amount must be an amount in US dollars/);
  throwsPlan(() => splitCosts({ categories: [{ name: 'Stay', amount: 1 }, { name: 'Food', amount: '1.001' }], travellers: 2 }), /^categories\[1\]\.amount must be an amount/);
  // The sum of the categories may not pass the single-amount cap.
  throwsPlan(
    () => splitCosts({ categories: Array.from({ length: 2 }, () => ({ amount: SPLIT_MAX_CENTS / 100 })), travellers: 2 }),
    /categories add up to more than the \$10,000,000 maximum/,
  );
  // 20 categories at the limit are allowed.
  const maxCats = splitCosts({ categories: Array.from({ length: 20 }, (_, i) => ({ name: `C${i}`, amount: 1 })), travellers: 2 });
  assert.equal(maxCats.totalCents, 2000);
  assert.equal(maxCats.categories!.length, SPLIT_MAX_CATEGORIES);
});

// ---------- payments and settle-up ----------

test('paidBy: balances (paid minus share), who owes and is owed, and the settle-up transfers', () => {
  // One person paid everything: the other two pay Ana their exact shares.
  const a = splitCosts({ total: 100, travellers: ['Ana', 'Ben', 'Cy'], paidBy: { Ana: 100 } });
  assert.equal(a.paymentsRecorded, true);
  assert.deepEqual(a.travellers.map((p) => [p.name, p.shareCents, p.paidCents, p.balanceCents, p.status]), [
    ['Ana', 3334, 10000, 6666, 'owed'],
    ['Ben', 3333, 0, -3333, 'owes'],
    ['Cy', 3333, 0, -3333, 'owes'],
  ]);
  assert.deepEqual(a.transfers, [
    { from: 'Ben', to: 'Ana', cents: 3333 },
    { from: 'Cy', to: 'Ana', cents: 3333 },
  ]);

  // Everyone paid something: $40 / $30 / $30 against 33.34 / 33.33 / 33.33.
  const b = splitCosts({ total: 100, travellers: ['Ana', 'Ben', 'Cy'], paidBy: { Ana: 40, Ben: 30, Cy: 30 } });
  assert.deepEqual(b.travellers.map((p) => p.balanceCents), [666, -333, -333]);
  assert.deepEqual(b.transfers, [
    { from: 'Ben', to: 'Ana', cents: 333 },
    { from: 'Cy', to: 'Ana', cents: 333 },
  ]);

  // Two creditors, two debtors: the largest debtor clears the largest creditor first, then the rest.
  const c = splitCosts({ total: 100, travellers: 4, paidBy: { 'Traveller 1': 70, 'Traveller 2': 30 } });
  assert.deepEqual(c.travellers.map((p) => p.balanceCents), [4500, 500, -2500, -2500]);
  assert.deepEqual(c.transfers, [
    { from: 'Traveller 3', to: 'Traveller 1', cents: 2500 },
    { from: 'Traveller 4', to: 'Traveller 1', cents: 2000 },
    { from: 'Traveller 4', to: 'Traveller 2', cents: 500 },
  ]);

  // A debtor and a creditor on each side crossing over: B overpaid, A and C underpaid.
  const d = splitCosts({ total: 100, travellers: ['Ana', 'Ben', 'Cy'], paidBy: { Ana: 10, Ben: 90 } });
  assert.deepEqual(d.travellers.map((p) => [p.name, p.balanceCents]), [['Ana', -2334], ['Ben', 5667], ['Cy', -3333]]);
  assert.deepEqual(d.transfers, [
    { from: 'Cy', to: 'Ben', cents: 3333 },
    { from: 'Ana', to: 'Ben', cents: 2334 },
  ]);

  // Equal weights with weights: $100 split 2:1:1 = $50 / $25 / $25; Ana paid $65, Ben $35.
  const weighted = splitCosts({ total: 100, travellers: ['Ana', 'Ben', 'Cy'], shares: { Ana: 2 }, paidBy: { Ana: 65, Ben: 35 } });
  assert.deepEqual(weighted.travellers.map((p) => [p.name, p.shareCents, p.paidCents, p.balanceCents, p.status]), [
    ['Ana', 5000, 6500, 1500, 'owed'],
    ['Ben', 2500, 3500, 1000, 'owed'],
    ['Cy', 2500, 0, -2500, 'owes'],
  ]);
  assert.deepEqual(weighted.transfers, [
    { from: 'Cy', to: 'Ana', cents: 1500 },
    { from: 'Cy', to: 'Ben', cents: 1000 },
  ]);

  // Everyone paid exactly their share: nothing to settle.
  const even = splitCosts({ total: 100, travellers: ['Ana', 'Ben'], paidBy: { Ana: 50, Ben: 50 } });
  assert.ok(even.travellers.every((p) => p.balanceCents === 0 && p.status === 'settled'));
  assert.deepEqual(even.transfers, []);

  // paidBy keys match names ignoring case and spaces and in any order; 0 amounts are allowed.
  const loose = splitCosts({ total: 100, travellers: ['Ana', 'Ben'], paidBy: { ' ben ': 50, ANA: 50 } });
  assert.deepEqual(loose.travellers.map((p) => p.paidCents), [5000, 5000]);
  const zeroExtra = splitCosts({ total: 100, travellers: ['Ana', 'Ben'], paidBy: { Ana: 100, Ben: 0 } });
  assert.equal(zeroExtra.travellers[1].paidCents, 0);

  // A zero total with no payment works; a zero total with a payment does not add up.
  assert.deepEqual(splitCosts({ total: 0, travellers: ['Ana', 'Ben'], paidBy: {} }).transfers, []);
  throwsPlan(() => splitCosts({ total: 0, travellers: ['Ana', 'Ben'], paidBy: { Ana: 1 } }), /paidBy adds up to \$1 but the total is \$0/);

  // paidBy omitted: nobody has paid, balances are minus the shares, and no transfers are invented.
  const unpaid = splitCosts({ total: 100, travellers: ['Ana', 'Ben', 'Cy'] });
  assert.equal(unpaid.paymentsRecorded, false);
  assert.deepEqual(unpaid.transfers, []);
  assert.deepEqual(unpaid.travellers.map((p) => [p.paidCents, p.balanceCents, p.status]), [
    [0, -3334, 'owes'],
    [0, -3333, 'owes'],
    [0, -3333, 'owes'],
  ]);
  // A weight-0 traveller who paid nothing is settled; one who paid is owed it back.
  const zeroW = splitCosts({ total: 60, travellers: ['Ana', 'Ben'], shares: { Ben: 0 }, paidBy: { Ben: 60 } });
  assert.deepEqual(zeroW.travellers.map((p) => [p.name, p.shareCents, p.paidCents, p.balanceCents, p.status]), [['Ana', 6000, 0, -6000, 'owes'], ['Ben', 0, 6000, 6000, 'owed']]);
  assert.deepEqual(zeroW.transfers, [{ from: 'Ana', to: 'Ben', cents: 6000 }]);
});

test('paidBy must add up to the total; bad or unknown payment entries are clear errors', () => {
  throwsPlan(() => splitCosts({ total: 100, travellers: ['Ana', 'Ben'], paidBy: { Ana: 40 } }), /^paidBy adds up to \$40 but the total is \$100 \(\$60 more is still unpaid\)\. paidBy must add up to the total/);
  throwsPlan(() => splitCosts({ total: 100, travellers: ['Ana', 'Ben'], paidBy: { Ana: 120 } }), /^paidBy adds up to \$120 but the total is \$100 \(\$20 more was paid\)/);
  throwsPlan(() => splitCosts({ total: 100, travellers: ['Ana', 'Ben'], paidBy: {} }), /paidBy adds up to \$0 but the total is \$100/);
  throwsPlan(() => splitCosts({ total: 100, travellers: ['Ana', 'Ben'], paidBy: { Cy: 100 } }), /paidBy names a traveller who is not in travellers: "Cy"\. Travellers: Ana, Ben\./);
  throwsPlan(() => splitCosts({ total: 100, travellers: ['Ana', 'Ben'], paidBy: { Ana: -50, Ben: 150 } }), /^paidBy\["Ana"\] must be an amount in US dollars/);
  throwsPlan(() => splitCosts({ total: 100, travellers: ['Ana', 'Ben'], paidBy: { Ana: 100.005 } }), /^paidBy\["Ana"\] must be an amount in US dollars/);
  throwsPlan(() => splitCosts({ total: 100, travellers: ['Ana', 'Ben'], paidBy: 'Ana: 100' as unknown as Record<string, number> }), /paidBy must map traveller names to numbers/);
  throwsPlan(() => splitCosts({ total: 100, travellers: ['Ana', 'Ben'], paidBy: { '': 100 } }), /paidBy has a blank traveller name/);
  throwsPlan(() => splitCosts({ total: 100, travellers: ['Ana', 'Ben'], paidBy: { Ana: 60, ana: 40 } }), /paidBy lists Ana more than once/);
  // The two map errors name their field.
  throwsPlan(() => splitCosts({ total: 100, travellers: ['Ana'], shares: 'x' as unknown as Record<string, number> }), /^shares must map traveller names to numbers/);
});

test('settleUp handles empty, single and mixed balances, and ties by traveller order', () => {
  assert.deepEqual(settleUp([]), []);
  assert.deepEqual(settleUp([{ name: 'Ana', balanceCents: 0 }]), []);
  assert.deepEqual(settleUp([{ name: 'Ana', balanceCents: -500 }, { name: 'Ben', balanceCents: 500 }]), [{ from: 'Ana', to: 'Ben', cents: 500 }]);
  // Ties among equal debtors or creditors go to the earlier traveller in the list.
  const tie = settleUp([
    { name: 'A', balanceCents: -100 },
    { name: 'B', balanceCents: -100 },
    { name: 'C', balanceCents: 100 },
    { name: 'D', balanceCents: 100 },
  ]);
  assert.deepEqual(tie, [
    { from: 'A', to: 'C', cents: 100 },
    { from: 'B', to: 'D', cents: 100 },
  ]);
  // One debtor, many creditors, uneven amounts: paid in order of the largest creditor.
  const one = settleUp([
    { name: 'D', balanceCents: -1000 },
    { name: 'C1', balanceCents: 300 },
    { name: 'C2', balanceCents: 500 },
    { name: 'C3', balanceCents: 200 },
  ]);
  assert.deepEqual(one, [
    { from: 'D', to: 'C2', cents: 500 },
    { from: 'D', to: 'C1', cents: 300 },
    { from: 'D', to: 'C3', cents: 200 },
  ]);
});

// ---------- text summary ----------

test('summary: shares, who owes and is owed, the transfers, and the note', () => {
  const r = splitCosts({ total: 100, travellers: ['Ana', 'Ben', 'Cy'], paidBy: { Ana: 100 } });
  assert.equal(
    splitCostsSummary(r),
    [
      'Split of $100 among 3 travellers, equal shares:',
      '',
      '- Ana: share $33.34, paid $100 — is owed $66.66',
      '- Ben: share $33.33, paid $0 — owes $33.33',
      '- Cy: share $33.33, paid $0 — owes $33.33',
      '',
      'Settle up in 2 transfers:',
      '- Ben pays Ana $33.33',
      '- Cy pays Ana $33.33',
      '',
      SPLIT_NOTE,
    ].join('\n'),
  );

  // Categories and custom weights; one settled traveller and a single transfer.
  const w = splitCosts({
    categories: [
      { name: 'Stay', amount: 600 },
      { name: 'Food', amount: 360 },
      { name: 'Activities', amount: 40 },
    ],
    travellers: 'Ana, Ben and Cy',
    shares: { Ana: 2 },
    paidBy: { Ana: 650, Ben: 250, Cy: 100 },
  });
  assert.equal(
    splitCostsSummary(w),
    [
      'Split of $1,000 among 3 travellers, weights Ana 2, Ben 1, Cy 1:',
      'Categories: Stay $600, Food $360, Activities $40.',
      '',
      '- Ana: share $500, paid $650 — is owed $150',
      '- Ben: share $250, paid $250 — settled up',
      '- Cy: share $250, paid $100 — owes $150',
      '',
      'Settle up in 1 transfer:',
      '- Cy pays Ana $150',
      '',
      SPLIT_NOTE,
    ].join('\n'),
  );

  // No payments recorded: each traveller owes their share and the text says how to get the transfers.
  const unpaid = splitCosts({ total: 10, travellers: 3 });
  assert.equal(
    splitCostsSummary(unpaid),
    [
      'Split of $10 among 3 travellers, equal shares:',
      '',
      '- Traveller 1: share $3.34, paid $0 — owes $3.34, not paid yet',
      '- Traveller 2: share $3.33, paid $0 — owes $3.33, not paid yet',
      '- Traveller 3: share $3.33, paid $0 — owes $3.33, not paid yet',
      '',
      'No payments recorded: each traveller owes their share. Add paidBy (who paid how much) to get the settle-up transfers.',
      '',
      SPLIT_NOTE,
    ].join('\n'),
  );

  // Everyone paid their share: nothing to settle.
  const even = splitCosts({ total: 50, travellers: ['Ana', 'Ben'], paidBy: { Ana: 25, Ben: 25 } });
  const text = splitCostsSummary(even);
  assert.match(text, /^Split of \$50 among 2 travellers, equal shares:/);
  assert.match(text, /- Ana: share \$25, paid \$25 — settled up/);
  assert.match(text, /Nothing to settle: everyone has paid their share\./);
  assert.ok(!text.includes('Settle up'), 'no transfers section when settled');

  // A zero share with no payments is "nothing to pay"; a weight-0 line appears with the others.
  const zero = splitCosts({ total: 60, travellers: ['Ana', 'Ben'], shares: { Ben: 0 } });
  assert.match(splitCostsSummary(zero), /^Split of \$60 among 2 travellers, weights Ana 1, Ben 0:/);
  assert.match(splitCostsSummary(zero), /- Ben: share \$0, paid \$0 — nothing to pay/);
  // Equal weights given explicitly still read "equal shares"; a single traveller is singular.
  assert.match(splitCostsSummary(splitCosts({ total: 10, travellers: ['Ana'], shares: { Ana: 1 } })), /^Split of \$10 among 1 traveller, equal shares:/);
  // Every line the summary lists is in order and nothing has code in it.
  assert.ok(!splitCostsSummary(w).includes('${') && !splitCostsSummary(w).includes('undefined'));
});

// ---------- invariants over a seeded sweep with payments ----------

test('seeded sweep: shares and payments add up to the total, balances to zero, and transfers settle everyone in at most n-1 moves', () => {
  let seed = 0xbadf00d;
  const rnd = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const ri = (n: number) => Math.floor(rnd() * n);
  for (let k = 0; k < 300; k++) {
    const n = 1 + ri(12);
    const names = Array.from({ length: n }, (_, i) => `P${i + 1}`);
    const total = k % 12 === 0 ? ri(30) : k % 12 === 1 ? ri(1_000_000_000) : ri(20_000_000);
    const useShares = rnd() < 0.7;
    const listed = useShares ? 1 + ri(n) : 0;
    const shares: Record<string, number> = {};
    for (let i = 0; i < listed; i++) {
      const w = ri(4) === 0 ? 0 : [1, 2, 3, 0.5, 1.25, ri(1000) / 100][ri(6)];
      shares[names[i]] = w;
    }
    if (useShares && listed === n && Object.values(shares).every((w) => w === 0)) shares[names[0]] = 1;
    // Payments: random non-negative amounts that add up to the total exactly.
    const paidBy: Record<string, number> = {};
    if (total > 0) {
      let left = total;
      for (let i = 0; i < n - 1; i++) {
        const p = ri(left + 1);
        paidBy[names[i]] = p / 100;
        left -= p;
      }
      paidBy[names[n - 1]] = left / 100;
    }
    const params: SplitCostsParams = { total: total / 100, travellers: names, ...(useShares ? { shares } : {}), paidBy };
    const r = splitCosts(params);
    const tag = `case ${k} (${JSON.stringify(params)})`;
    // Shares: integers, non-negative, sum to the total.
    for (const p of r.travellers) {
      assert.ok(Number.isInteger(p.shareCents) && p.shareCents >= 0, `${tag}: share`);
      assert.ok(Number.isInteger(p.paidCents) && p.paidCents >= 0, `${tag}: paid`);
      assert.ok(Number.isInteger(p.balanceCents), `${tag}: balance`);
      assert.equal(p.balanceCents, p.paidCents - p.shareCents, `${tag}: balance = paid - share`);
      assert.equal(p.status, p.balanceCents < 0 ? 'owes' : p.balanceCents > 0 ? 'owed' : 'settled', `${tag}: status`);
    }
    assert.equal(shareSum(r), total, `${tag}: shares sum to the total`);
    assert.equal(r.travellers.reduce((a, p) => a + p.paidCents, 0), total, `${tag}: payments sum to the total`);
    assert.equal(r.travellers.reduce((a, p) => a + p.balanceCents, 0), 0, `${tag}: balances sum to zero`);
    assert.equal(r.totalCents, total);
    // Transfers: positive integer cents, at most n-1 of them, and they settle every balance exactly.
    assert.ok(r.transfers.length <= Math.max(0, n - 1), `${tag}: ${r.transfers.length} transfers > n-1`);
    const remaining = new Map(r.travellers.map((p) => [p.name, p.balanceCents]));
    for (const t of r.transfers) {
      assert.ok(Number.isInteger(t.cents) && t.cents > 0, `${tag}: transfer cents`);
      assert.ok(remaining.get(t.from)! < 0, `${tag}: ${t.from} owes nothing but pays`);
      assert.ok(remaining.get(t.to)! > 0, `${tag}: ${t.to} is owed nothing but receives`);
      remaining.set(t.from, remaining.get(t.from)! + t.cents);
      remaining.set(t.to, remaining.get(t.to)! - t.cents);
    }
    for (const p of r.travellers) assert.equal(remaining.get(p.name), 0, `${tag}: ${p.name} settled by transfers`);
    // The text renders and carries the note.
    const text = splitCostsSummary(r);
    assert.ok(text.endsWith(SPLIT_NOTE), `${tag}: note`);
    assert.ok(!text.includes('NaN') && !text.includes('undefined'));
    // Same request, same answer.
    const again = JSON.stringify(splitCosts(params));
    assert.equal(JSON.stringify(r), again, `${tag}: deterministic`);
  }
});

// ---------- MCP tool ----------

test('MCP: split_costs returns the summary as text and the result as structuredContent (cents) with dataQuality', async () => {
  const { client, close } = await connect();
  try {
    const args = { total: 100, travellers: ['Ana', 'Ben', 'Cy'], paidBy: { Ana: 100 } };
    const res = (await client.callTool({ name: 'split_costs', arguments: args })) as ToolResult;
    assert.ok(!res.isError, res.content[0].text);
    const expected = splitCosts(args);
    assert.equal(res.content[0].text, splitCostsSummary(expected));
    assert.deepEqual(res.structuredContent, { ...expected, dataQuality: DATA_QUALITY });
    const sc = res.structuredContent!;
    assert.equal(sc.totalCents, 10000);
    assert.equal(sc.totalUSD, 100);
    assert.equal('categories' in sc, false, 'no categories key when a single total is split');
    assert.ok(sc.travellers.every((p) => Number.isInteger(p.shareCents) && Number.isInteger(p.paidCents) && Number.isInteger(p.balanceCents)));
    assert.ok(sc.transfers.every((t: SplitTransfer) => Number.isInteger(t.cents)));
    assert.equal(sc.travellers.reduce((a, p) => a + p.shareCents, 0), sc.totalCents);
    assert.equal(sc.travellers.reduce((a, p) => a + p.balanceCents, 0), 0);
    assert.deepEqual(byName(sc, 'Ana').shareCents, 3334);
    assert.equal(sc.travellers.find((p) => p.name === 'Ben')!.status, 'owes');
    assert.equal(sc.paymentsRecorded, true);
    assert.match(res.content[0].text, /^Split of \$100 among 3 travellers, equal shares:/);
    assert.match(res.content[0].text, /- Ben pays Ana \$33\.33/);

    // The same call twice is byte-identical (deterministic remainder handling).
    const again = (await client.callTool({ name: 'split_costs', arguments: args })) as ToolResult;
    assert.equal(again.content[0].text, res.content[0].text);
    assert.deepEqual(again.structuredContent, res.structuredContent);

    // Categories and custom shares through the tool; the schema accepts numeric text too.
    const rich = (await client.callTool({
      name: 'split_costs',
      arguments: {
        categories: [
          { name: 'Stay', amount: '$600' },
          { name: 'Food', amount: '360.50' },
        ],
        travellers: 'Ana, Ben and Cy',
        shares: { Ana: '2' },
        paidBy: { Ana: '960.50' },
      },
    })) as ToolResult;
    assert.ok(!rich.isError, rich.content[0].text);
    assert.equal(rich.structuredContent!.totalCents, 96050);
    assert.deepEqual(rich.structuredContent!.categories, [
      { name: 'Stay', cents: 60000 },
      { name: 'Food', cents: 36050 },
    ]);
    // 2:1:1 of 96050 cents = 48025, 24012.5, 24012.5: floors 48025 + 24012 + 24012 = 96049, and the
    // leftover cent goes to the tied largest remainders (Ben and Cy, 2/4 each), so the earlier one, Ben.
    assert.deepEqual(rich.structuredContent!.travellers.map((p) => [p.name, p.shareCents]), [['Ana', 48025], ['Ben', 24013], ['Cy', 24012]]);
    assert.equal(rich.structuredContent!.travellers.reduce((a, p) => a + p.shareCents, 0), 96050);
    assert.equal(rich.structuredContent!.travellers.reduce((a, p) => a + p.balanceCents, 0), 0);
    assert.match(rich.content[0].text, /^Split of \$960\.50 among 3 travellers, weights Ana 2, Ben 1, Cy 1:/);

    // A count works over the tool; without paidBy there are no transfers.
    const count = (await client.callTool({ name: 'split_costs', arguments: { total: 60, travellers: 4 } })) as ToolResult;
    assert.ok(!count.isError, count.content[0].text);
    assert.deepEqual(count.structuredContent!.travellers.map((p) => p.name), ['Traveller 1', 'Traveller 2', 'Traveller 3', 'Traveller 4']);
    assert.deepEqual(count.structuredContent!.transfers, []);
    assert.equal(count.structuredContent!.paymentsRecorded, false);
    assert.match(count.content[0].text, /^No payments recorded: each traveller owes their share\./m);
  } finally {
    await close();
  }
});

test('MCP: bad input and PlanErrors come back as tool errors with plain messages', async () => {
  const { client, close } = await connect();
  try {
    const cases: Array<[Record<string, unknown>, RegExp, string]> = [
      [{ total: 100 }, /Input validation error.*travellers/, 'missing travellers'],
      [{ total: 100, travellers: 0 }, /Input validation error.*travellers/, 'zero travellers'],
      [{ total: 100, travellers: 21 }, /Input validation error.*travellers/, 'too many travellers'],
      [{ total: 100, travellers: [] }, /Input validation error.*travellers/, 'empty traveller list'],
      [{ total: 100, travellers: ['Ana', 'ana'] }, /Travellers must have different names/, 'duplicate names'],
      [{ travellers: 2 }, /Give total: the cost to split/, 'no total or categories'],
      [{ total: 100, categories: [{ amount: 100 }], travellers: 2 }, /Give either total or categories, not both/, 'both total and categories'],
      [{ total: -5, travellers: 2 }, /total must be an amount in US dollars from 0 to 10000000/, 'negative total'],
      [{ total: '1.234', travellers: 2 }, /total must be an amount in US dollars from 0 to 10000000/, 'three decimals'],
      [{ total: '$1,2,3', travellers: 2 }, /total must be an amount in US dollars from 0 to 10000000/, 'misplaced comma groups'],
      [{ total: '1 2', travellers: 2 }, /total must be an amount in US dollars from 0 to 10000000/, 'space inside the digits'],
      [{ total: 100, travellers: 2, paidBy: { 'Traveller 1': '1,00', 'Traveller 2': 0 } }, /paidBy\["Traveller 1"\] must be an amount/, 'misplaced comma groups in paidBy'],
      [{ total: 100, travellers: ['Ana', 'Ben'], shares: { Cy: 1 } }, /shares names a traveller who is not in travellers: "Cy"/, 'unknown shares name'],
      [{ total: 100, travellers: ['Ana', 'Ben'], shares: { Ana: 0, Ben: 0 } }, /At least one traveller must have a share above zero/, 'all zero weights'],
      [{ total: 100, travellers: ['Ana', 'Ben'], paidBy: { Ana: 90 } }, /paidBy adds up to \$90 but the total is \$100/, 'payments short'],
      [{ total: 100, travellers: ['Ana', 'Ben'], paidBy: { Ana: 110 } }, /paidBy adds up to \$110 but the total is \$100/, 'payments over'],
      [{ total: 100, travellers: ['Ana', 'Ben'], paidBy: { Cy: 100 } }, /paidBy names a traveller who is not in travellers: "Cy"/, 'unknown paidBy name'],
      [{ categories: [], travellers: 2 }, /Input validation error.*categories/, 'empty categories'],
      [{ categories: [{ name: 'Stay', amount: -1 }], travellers: 2 }, /^categories\[0\]\.amount must be an amount/, 'negative category'],
    ];
    for (const [args, re, what] of cases) {
      const res = (await client.callTool({ name: 'split_costs', arguments: args })) as ToolResult;
      assert.equal(res.isError, true, `${what}: should be a tool error`);
      assert.match(res.content[0].text ?? '', re, `${what}: ${res.content[0].text}`);
      assert.equal(res.structuredContent, undefined, `${what}: an error carries no structuredContent`);
    }
  } finally {
    await close();
  }
});
