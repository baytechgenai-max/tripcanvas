// What a plan echoes back is accepted again (review, 2026-12-13). The view re-plans and exports by
// re-sending the trip's `request`, so a request the server itself produced must pass the server's
// own input schema and give back the same trip. Before: any city given more than 30 days (a
// 31-day stay in Rome, 60 days in Tokyo, 60 days over two cities) echoed `days: 31+`, which the
// schema refuses (`destinations.0.days: Too big`), so every switch, removal and export of such a
// trip failed; and a budget under $0.50 echoed `budgetUSD: 0`, which `positive()` refuses.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { createServer } from '../src/server.js';
import { allDestinations } from '../src/data.js';
import { planTrip } from '../src/engine/planner.js';
import type { Trip } from '../src/types.js';

async function connect() {
  const [a, b] = InMemoryTransport.createLinkedPair();
  const server = createServer();
  const client = new Client({ name: 'roundtrip-test', version: '0' });
  await Promise.all([server.connect(a), client.connect(b)]);
  const call = async (name: string, args: Record<string, unknown>) =>
    (await client.callTool({ name, arguments: args })) as { isError?: boolean; content: { text: string }[]; structuredContent?: Trip };
  return { call, close: () => client.close() };
}

function rng(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Same trip: the same cities with the same days, the same length and tier. */
const shape = (t: Trip) => ({ title: t.title, days: t.totalDays, cities: t.cities.map((c) => [c.id, c.days]), tier: t.budget.tier });

test('a long stay in one city is planned as asked, not cut to 30 days', () => {
  const t = planTrip({ destinations: [{ query: 'Tokyo', days: 45 }] });
  assert.equal(t.totalDays, 45);
  assert.deepEqual(t.request.destinations, [{ query: 'tokyo', days: 45 }]);
});

test('the largest legal trips re-plan and export from their own echoed request', async () => {
  const { call, close } = await connect();
  const cases: Record<string, unknown>[] = [
    { destinations: ['Tokyo'], days: 60 },
    { destinations: ['Rome'], days: 31, startDate: '2027-05-01' },
    { destinations: ['Tokyo', 'Kyoto'], days: 60, startDate: '2027-04-05' },
    { destinations: [{ query: 'Lisbon', days: 30 }, 'Porto'], days: 60 },
    { destinations: ['Paris'], budgetUSD: 0.4 },
  ];
  for (const args of cases) {
    const first = await call('plan_trip', args);
    assert.ok(!first.isError, `${JSON.stringify(args)}: ${first.content[0]?.text}`);
    const t = first.structuredContent!;
    const again = await call('plan_trip', { ...t.request, pace: 'packed' });
    assert.ok(!again.isError, `re-plan of ${JSON.stringify(args)}: ${again.content[0]?.text}`);
    assert.deepEqual(shape(again.structuredContent!), shape(t), `re-plan of ${JSON.stringify(args)} changed the trip`);
    const file = await call('export_trip', { ...t.request, style: t.budget.tier, format: 'markdown' });
    assert.ok(!file.isError, `export of ${JSON.stringify(args)}: ${file.content[0]?.text}`);
  }
  await close();
});

test('seeded: every echoed request is accepted again and gives back the same trip', async () => {
  const { call, close } = await connect();
  const dests = allDestinations();
  const rand = rng(20261213);
  const int = (n: number) => Math.floor(rand() * n);
  for (let i = 0; i < 150; i++) {
    const n = 1 + int(rand() < 0.5 ? 2 : 6);
    const cities = [...dests].sort(() => rand() - 0.5).slice(0, n);
    const args: Record<string, unknown> = {
      destinations: cities.map((d) => (rand() < 0.3 ? { query: d.name, days: 1 + int(30) } : d.name)),
      days: rand() < 0.6 ? n + int(61 - n) : undefined,
      budgetUSD: rand() < 0.3 ? (rand() < 0.2 ? rand() : 100 + int(20000)) : undefined,
      startDate: rand() < 0.5 ? '2027-03-01' : undefined,
      travelMode: rand() < 0.3 ? 'train' : undefined,
    };
    const first = await call('plan_trip', args);
    if (first.isError) continue; // over 60 days in all, say: refused with a reason, nothing echoed
    const t = first.structuredContent!;
    const again = await call('plan_trip', t.request as unknown as Record<string, unknown>);
    assert.ok(!again.isError, `re-plan of ${JSON.stringify(args)}: ${again.content[0]?.text}`);
    assert.deepEqual(shape(again.structuredContent!), shape(t), `re-plan of ${JSON.stringify(args)}`);
  }
  await close();
});
