// Party size for the budget (round 30). `travellers` (1-6) is the party the three tiers are priced
// for: a room is shared by two, everything else is per person, and the totals are for the group.
// `travelers` is the older spelling of the same argument (1-12) and still works. With neither given
// the plan is for two people, exactly as before (the live-off snapshot and the engine goldens hold
// the default output to the byte).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { allDestinations } from '../src/data.js';
import { MAX_TRAVELLERS, planTrip } from '../src/engine/planner.js';
import type { BudgetTier } from '../src/types.js';
import { createServer } from '../src/server.js';

const rome = allDestinations().find((d) => d.id === 'rome')!;
const T = [1, 2, 4] as const;

/** The party of `n` for the same Rome trip at one tier: 3 days means 2 nights in a single city. */
const party = (n: number, tier: BudgetTier = 'mid') => planTrip({ destinations: ['Rome'], days: 3, travellers: n, style: tier });

test('no party given is the party of two the plan always costed', () => {
  const plain = planTrip({ destinations: ['Rome'], days: 3 });
  const spelled = planTrip({ destinations: ['Rome'], days: 3, travellers: 2 });
  const old = planTrip({ destinations: ['Rome'], days: 3, travelers: 2 });
  assert.equal(plain.travelers, 2);
  assert.deepEqual(spelled, plain);
  assert.deepEqual(old, plain);
  // And a NaN from the library's typed callers reads as "not given", like days and travelers.
  assert.deepEqual(planTrip({ destinations: ['Rome'], days: 3, travellers: Number.NaN }), plain);
});

test('1, 2 and 4 travellers: stay by the room, everything else by the person', () => {
  // Hand-checked from data/destinations/europe-west.json: Rome, mid tier, stay 200, food 65,
  // transport 10 a day. Three days in one city is two nights.
  const cost = rome.dailyCostUSD.mid;
  const nights = 2;
  const activities = party(1).budget.breakdown.activities; // per person: the schedule ignores the party
  for (const n of T) {
    const t = party(n);
    const rooms = Math.ceil(n / 2);
    const b = t.budget;
    assert.equal(t.travelers, n);
    assert.equal(b.travelers, n);
    assert.equal(b.breakdown.stay, cost.stay * nights * rooms, `${n} travellers: stay`);
    assert.equal(b.breakdown.food, cost.food * 3 * n, `${n} travellers: food`);
    assert.equal(b.breakdown.localTransport, cost.transport * 3 * n, `${n} travellers: local transport`);
    assert.equal(b.breakdown.activities, activities * n, `${n} travellers: activities`);
    assert.equal(b.breakdown.intercity, 0, `${n} travellers: one city, no journey`);
    assert.equal(b.total, Object.values(b.breakdown).reduce((a, x) => a + x, 0), `${n} travellers: breakdown adds up`);
    assert.equal(b.perPerson, Math.round(b.total / n), `${n} travellers: per person`);
    assert.equal(b.perPersonPerDay, Math.round(b.total / n / t.totalDays), `${n} travellers: per person per day`);
    // The day cards stay per person whatever the party: the group total is the budget's job.
    assert.equal(t.days.reduce((a, d) => a + d.costUSD, 0), Math.round(activities), `${n} travellers: days are per person`);
  }
  // Two share a room, so 2 travelers pay the same stay as 1 and 4 pay two rooms rather than four.
  assert.equal(party(2).budget.breakdown.stay, party(1).budget.breakdown.stay);
  assert.equal(party(4).budget.breakdown.stay, party(1).budget.breakdown.stay * 2);
  assert.equal(party(4).budget.breakdown.food, party(1).budget.breakdown.food * 4);
});

test('the budget tier is hand-checked too, and every tier is the group total', () => {
  // Budget tier: stay 85, food 30, transport 6. Two rooms for four people.
  const cost = rome.dailyCostUSD.budget;
  const activities = party(1, 'budget').budget.breakdown.activities;
  const four = party(4, 'budget').budget;
  assert.equal(four.breakdown.stay, cost.stay * 2 * 2);
  assert.equal(four.breakdown.food, cost.food * 3 * 4);
  assert.equal(four.breakdown.localTransport, cost.transport * 3 * 4);
  assert.equal(four.breakdown.activities, activities * 4);
  assert.equal(four.total, four.breakdown.stay + four.breakdown.food + four.breakdown.localTransport + four.breakdown.activities);
  // All three tiers price the same party: each alternative is the whole group's total, not per person.
  const alt = four.alternatives;
  assert.deepEqual(alt, {
    budget: four.total,
    mid: party(4).budget.total,
    luxury: party(4, 'luxury').budget.total,
  });
  assert.ok(alt.budget < alt.mid && alt.mid < alt.luxury);
  assert.ok(alt.mid > party(1).budget.total, 'four people cost more in all than one');
});

test('journeys between cities are charged per person', () => {
  // Rome to Florence is one leg; a party of 4 pays it four times.
  const byId = new Map(allDestinations().map((d) => [d.id, d]));
  assert.ok(byId.has('florence'));
  const one = planTrip({ destinations: ['Rome', 'Florence'], days: 4, travellers: 1 });
  const four = planTrip({ destinations: ['Rome', 'Florence'], days: 4, travellers: 4 });
  assert.equal(four.cities.map((c) => c.days).join(), one.cities.map((c) => c.days).join());
  assert.equal(one.legs.length, 1);
  assert.equal(four.legs[0].costUSD, one.legs[0].costUSD, 'the leg price is per person');
  assert.equal(one.budget.breakdown.intercity, one.legs[0].costUSD);
  assert.equal(four.budget.breakdown.intercity, one.legs[0].costUSD * 4);
  // Stay: two nights in Rome and one in Florence, both by the room.
  const rooms = 2;
  const fourStay = byId.get('rome')!.dailyCostUSD.mid.stay * 2 * rooms + byId.get('florence')!.dailyCostUSD.mid.stay * 1 * rooms;
  assert.equal(four.budget.breakdown.stay, fourStay);
});

test('the planner reports a party it had to change, like days', () => {
  const low = party(0);
  assert.equal(low.travelers, 1);
  assert.ok(low.warnings.some((w) => w === `Travellers must be a whole number from 1 to ${MAX_TRAVELLERS}, so the plan uses 1.`), low.warnings.join('\n'));
  const high = party(7);
  assert.equal(high.travelers, MAX_TRAVELLERS);
  assert.ok(high.warnings.some((w) => w.includes(`from 1 to ${MAX_TRAVELLERS}`)));
  const half = party(2.5);
  assert.equal(half.travelers, 3);
  assert.ok(half.warnings.some((w) => w.startsWith('Travellers')));
  // The older spelling keeps its own bound and its own wording.
  const oldLow = planTrip({ destinations: ['Rome'], days: 3, travelers: 0 });
  assert.equal(oldLow.travelers, 1);
  assert.ok(oldLow.warnings.some((w) => w === 'Travelers must be a whole number from 1 to 12, so the plan uses 1.'));
  // Both spellings disagreeing: travellers wins, and the plan says so.
  const both = planTrip({ destinations: ['Rome'], days: 3, travellers: 4, travelers: 2 });
  assert.equal(both.travelers, 4);
  assert.equal(both.budget.travelers, 4);
  assert.ok(both.warnings.some((w) => w.includes('Both travellers (4) and travelers (2)')));
  const agree = planTrip({ destinations: ['Rome'], days: 3, travellers: 4, travelers: 4 });
  assert.equal(agree.travelers, 4);
  assert.ok(!agree.warnings.some((w) => w.startsWith('Travellers') || w.startsWith('Both')), agree.warnings.join('\n'));
});

async function connect() {
  const [a, b] = InMemoryTransport.createLinkedPair();
  const server = createServer();
  const client = new Client({ name: 'party-test', version: '0' });
  await Promise.all([server.connect(a), client.connect(b)]);
  const call = async (name: string, args: Record<string, unknown>) => {
    const r = (await client.callTool({ name, arguments: args })) as {
      isError?: boolean;
      content: { text: string }[];
      structuredContent?: Record<string, unknown>;
    };
    return { ...r, text: r.content[0]?.text ?? '' };
  };
  return { call, close: () => client.close() };
}

test('the tool refuses a party outside 1-6 at validation', async () => {
  const { call, close } = await connect();
  const cases: [string, Record<string, unknown>, RegExp][] = [
    ['plan_trip', { destinations: ['Rome'], travellers: 0 }, /travellers: Too small: expected number to be >=1/],
    ['plan_trip', { destinations: ['Rome'], travellers: 7 }, /travellers: Too big: expected number to be <=6/],
    ['plan_trip', { destinations: ['Rome'], travellers: 1.5 }, /travellers: Invalid input/],
    ['plan_trip', { destinations: ['Rome'], travellers: '2' }, /travellers: Invalid input/],
    ['export_trip', { destinations: ['Rome'], format: 'markdown', travellers: 7 }, /travellers: Too big/],
  ];
  for (const [name, args, want] of cases) {
    const r = await call(name, args);
    assert.equal(r.isError, true, `${name} ${JSON.stringify(args)} should be refused`);
    assert.match(r.text, /^Input validation error: Invalid arguments for tool /, r.text);
    assert.match(r.text, want, r.text);
  }
  // The older spelling still takes the range it always did.
  assert.equal((await call('plan_trip', { destinations: ['Rome'], days: 2, travelers: 7 })).isError, undefined);
  await close();
});

test('the tool prices the party ask, in the total and the per-person split', async () => {
  const { call, close } = await connect();
  const one = await call('plan_trip', { destinations: ['Rome'], days: 3, travellers: 1 });
  const two = await call('plan_trip', { destinations: ['Rome'], days: 3, travellers: 2 });
  const four = await call('plan_trip', { destinations: ['Rome'], days: 3, travellers: 4 });
  for (const r of [one, two, four]) assert.equal(r.isError, undefined, r.text);
  const b = (r: { structuredContent?: Record<string, unknown> }) => r.structuredContent!.budget as {
    travelers: number;
    total: number;
    perPerson: number;
    perPersonPerDay: number;
    breakdown: Record<string, number>;
    alternatives: Record<BudgetTier, number>;
  };
  assert.equal(b(one).travelers, 1);
  assert.equal(b(two).travelers, 2);
  assert.equal(b(four).travelers, 4);
  assert.equal(b(four).perPerson, Math.round(b(four).total / 4));
  assert.equal(b(four).breakdown.stay, b(two).breakdown.stay * 2);
  assert.ok(b(four).alternatives.mid > b(two).alternatives.mid);
  // The text summary states the party and the total for the whole group.
  assert.match(four.text, /for 4 \(/, four.text);
  assert.match(four.text, /Estimated total: \$[\d,]+/, four.text);
  assert.match(four.text, /per person per day/, four.text);
  // The export takes the same argument: its header names the party.
  const md = await call('export_trip', { destinations: ['Rome'], days: 3, travellers: 4, format: 'markdown' });
  assert.equal(md.isError, undefined);
  assert.match(md.text, /4 travelers/);
  // And every accepted party of 1-6 plans.
  for (let n = 1; n <= MAX_TRAVELLERS; n++) {
    const r = await call('plan_trip', { destinations: ['Kyoto'], days: 2, travellers: n });
    assert.equal(r.isError, undefined, `${n}: ${r.text}`);
    assert.equal(b(r).travelers, n);
  }
  await close();
});
