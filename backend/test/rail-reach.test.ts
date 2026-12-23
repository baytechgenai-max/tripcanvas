// Rail reachability (round 30): "what can I reach from here by train?". The graph is the one in
// engine/rail.ts, so the reference hours are the sourced link times plus the 45-minute change
// allowance. `maxHours` is door to door (rail time plus the 30-minute station allowance), the
// figure the planner compares with its 12-hour train limit; `railHours` is time on the rails.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { allDestinations } from '../src/data.js';
import { railReach, railRoute } from '../src/engine/rail.js';
import { exploreDestinations } from '../src/engine/search.js';
import { createServer } from '../src/server.js';

const dests = allDestinations();
const byId = new Map(dests.map((d) => [d.id, d]));

test('railReach lists Berlin-Basel 7.3 h direct and Berlin-Interlaken 10.1 h via Basel, fastest first', () => {
  const reach = railReach('berlin');
  const at = (id: string) => reach.find((r) => r.id === id)!;
  const basel = at('basel');
  assert.equal(basel.hours, 7.3);
  assert.deepEqual(basel.via, []);
  const interlaken = at('interlaken');
  assert.equal(interlaken.hours, 10.1);
  assert.deepEqual(interlaken.via, ['Basel']);
  // Tokyo-Hiroshima is the r27 Nozomi link, direct.
  const hiroshima = railReach('tokyo').find((r) => r.id === 'hiroshima')!;
  assert.equal(hiroshima.hours, 3.8);
  assert.deepEqual(hiroshima.via, []);
  // One search must give every city what a single route search gives: same hours, sorted by them.
  for (const r of reach) {
    const one = railRoute('berlin', r.id);
    assert.ok(one, `berlin-${r.id} has a pairwise route`);
    assert.equal(r.hours, one!.hours, `berlin-${r.id}: reach ${r.hours} h, railRoute ${one!.hours} h`);
  }
  for (let i = 1; i < reach.length; i++) assert.ok(reach[i - 1].hours <= reach[i].hours, `unsorted at ${reach[i].id}`);
});

test('a city with no rail links reaches nothing, and no hubs become results', () => {
  for (const id of ['ubud', 'sydney', 'nairobi', 'atlantis']) assert.deepEqual(railReach(id), [], `${id} should reach nothing`);
  // Frankfurt and Hamburg are hubs feeding the graph; they are not destinations, so explore hides them.
  const r = exploreDestinations({ fromCity: 'Berlin', maxHours: 12, limit: 24 }, dests);
  assert.ok(!r.results.some((x) => x.name === 'Frankfurt' || x.name === 'Hamburg'));
  assert.ok(r.results.every((x) => byId.has(x.id)), 'every result is a dataset city');
});

test('explore_destinations with fromCity and maxHours keeps what a train reaches and ranks it by hours', () => {
  const r = exploreDestinations({ fromCity: 'Berlin', maxHours: 8, limit: 24 }, dests);
  assert.equal(r.query.fromCity, 'Berlin');
  assert.equal(r.query.maxHours, 8);
  for (const x of r.results) {
    assert.ok(x.doorToDoorHours! <= 8, `${x.name}: ${x.doorToDoorHours} h door to door is over the 8 h limit`);
    assert.equal(x.doorToDoorHours, Math.round((x.railHours! + 0.5) * 10) / 10, `${x.name}: door time is rail time plus 0.5 h`);
  }
  for (let i = 1; i < r.results.length; i++) assert.ok(r.results[i - 1].railHours! <= r.results[i].railHours!);
  const basel = r.results.find((x) => x.id === 'basel')!;
  assert.equal(basel.railHours, 7.3);
  assert.deepEqual(basel.railVia, []);
  assert.equal(r.results.find((x) => x.id === 'interlaken'), undefined, 'Interlaken is 10.6 h door to door');
  assert.equal(r.total, r.results.length);

  // Up to 12 h (the planner's train ceiling) Interlaken is in, changing at Basel.
  const wide = exploreDestinations({ fromCity: 'Berlin', maxHours: 12, limit: 24 }, dests);
  const interlaken = wide.results.find((x) => x.id === 'interlaken')!;
  assert.equal(interlaken.railHours, 10.1);
  assert.deepEqual(interlaken.railVia, ['Basel']);
  // Reach mode defaults to the schema's 24, not the ranking's 8: the question wants the whole list.
  const all = exploreDestinations({ fromCity: 'Berlin', maxHours: 12 }, dests);
  assert.equal(all.query.limit, 24);
  assert.ok(all.results.length > 8);

  // A name, an id, a case variant or a small typo all resolve, as other city names do.
  const typo = exploreDestinations({ fromCity: 'Barlin', maxHours: 8, limit: 3 }, dests);
  assert.equal(typo.query.fromCity, 'Berlin');
  assert.ok(typo.results.length > 0 && typo.results[0].railHours! <= typo.results.at(-1)!.railHours!);
  const tokyo = exploreDestinations({ fromCity: 'tokyo', maxHours: 5, limit: 24 }, dests);
  const hiroshima = tokyo.results.find((x) => x.id === 'hiroshima')!;
  assert.equal(hiroshima.railHours, 3.8);
  assert.deepEqual(hiroshima.railVia, []);
  assert.equal(hiroshima.doorToDoorHours, 4.3);
});

test('reach mode keeps the ordinary filters and merges them into the list', () => {
  const europe = exploreDestinations({ fromCity: 'Berlin', maxHours: 12, region: 'europe', limit: 24 }, dests);
  assert.ok(europe.results.length > 5);
  assert.ok(europe.results.every((x) => x.region === 'europe'));
  const asia = exploreDestinations({ fromCity: 'Berlin', maxHours: 12, region: 'asia' }, dests);
  assert.equal(asia.results.length, 0);
  assert.match(asia.notes![0], /No city reachable from Berlin by train within 12 h door to door matches those filters/);
  // Interests still explain each city, but never reorder a reach list (it is ranked by the train).
  const food = exploreDestinations({ fromCity: 'Tokyo', maxHours: 6, interests: ['food'], limit: 24 }, dests);
  for (let i = 1; i < food.results.length; i++) assert.ok(food.results[i - 1].railHours! <= food.results[i].railHours!);
  assert.ok(food.results.some((x) => x.reasons.some((s) => /food/i.test(s))));
});

test('nothing in reach is an empty list with a helpful note, not an error', () => {
  const tooFar = exploreDestinations({ fromCity: 'Berlin', maxHours: 1 }, dests);
  assert.equal(tooFar.results.length, 0);
  assert.match(tooFar.notes![0], /Nothing is within 1 h door to door of Berlin by train\. The nearest city is Munich at 4\.5 h door to door \(4 h on the rails\)\./);

  const noRail = exploreDestinations({ fromCity: 'Sydney' }, dests);
  assert.equal(noRail.results.length, 0);
  assert.match(noRail.notes![0], /Sydney has no rail links in the dataset/);

  const unknown = exploreDestinations({ fromCity: 'Atlantis' }, dests);
  assert.equal(unknown.results.length, 0);
  assert.match(unknown.notes![0], /Not in the TripCanvas dataset: Atlantis/);
  assert.match(unknown.notes![0], /Did you mean/);
});

test('maxHours without fromCity is ignored with a note, and bad bounds are refused by the tool schema', async () => {
  const plain = exploreDestinations({ maxHours: 4 }, dests);
  assert.ok(plain.results.length > 0, 'the ordinary ranking still answers');
  assert.match(plain.notes!.join(' '), /maxHours only limits rail reach; add fromCity to use it\./);

  const [a, b] = InMemoryTransport.createLinkedPair();
  const server = createServer();
  const client = new Client({ name: 'rail-reach-test', version: '0' });
  await Promise.all([server.connect(a), client.connect(b)]);
  const call = async (args: Record<string, unknown>) => {
    const r = (await client.callTool({ name: 'explore_destinations', arguments: args })) as { isError?: boolean; content: { text: string }[] };
    return { isError: r.isError, text: r.content[0]?.text ?? '' };
  };
  try {
    for (const [hours, want] of [
      [0.4, /maxHours: Too small: expected number to be >=0\.5/],
      [0, /maxHours: Too small: expected number to be >=0\.5/],
      [49, /maxHours: Too big: expected number to be <=48/],
      [Number.NaN, /maxHours/],
    ] as const) {
      const r = await call({ fromCity: 'Berlin', maxHours: hours });
      assert.equal(r.isError, true, `maxHours ${hours} should be refused`);
      assert.match(r.text, want, r.text);
      assert.ok(r.text.length < 400, 'the error should not echo the input');
    }
    const long = await call({ fromCity: 'x'.repeat(201), maxHours: 6 });
    assert.equal(long.isError, true);
    assert.match(long.text, /fromCity: at most 200 characters/);

    // The answer itself: text names the route and hours, structuredContent carries them.
    const ok = (await client.callTool({ name: 'explore_destinations', arguments: { fromCity: 'Berlin', maxHours: 11, limit: 14 } })) as {
      isError?: boolean;
      content: { text: string }[];
      structuredContent: { query: Record<string, unknown>; results: Array<Record<string, unknown>> };
    };
    assert.ok(!ok.isError);
    assert.match(ok.content[0].text, /^Reachable from Berlin by train within 11 h door to door: \d+ of \d+ cities, fastest first\./);
    assert.match(ok.content[0].text, /7\.3 h by train, 7\.8 h door to door, direct/);
    assert.match(ok.content[0].text, /10\.1 h by train, 10\.6 h door to door, changing at Basel/);
    assert.equal(ok.structuredContent.query.fromCity, 'Berlin');
    assert.deepEqual(ok.structuredContent.results.find((x) => x.id === 'interlaken')!.railVia, ['Basel']);

    // An unreachable question is an answer, not a tool error.
    const empty = await call({ fromCity: 'Sydney', maxHours: 6 });
    assert.equal(empty.isError, undefined);
    assert.match(empty.text, /Sydney has no rail links in the dataset/);
  } finally {
    await client.close();
  }
});
