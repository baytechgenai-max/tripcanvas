// Round trips (round 32). `plan_trip` and `export_trip` take `returnToStart`: after the last city
// the trip travels back to the first. The return leg joins `legs` (flagged `return: true`), the
// inter-city budget (total, per person, the last city's share), the CO2 and distance totals, and
// the last day as `returnTravel`; the text summary, Markdown, HTML, iCalendar and KML show it.
// A single city has nothing to return from and says so; with the flag absent the output is
// unchanged.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { exportTrip, tripToHtml } from '../src/engine/export.js';
import { planTrip } from '../src/engine/planner.js';
import { createServer } from '../src/server.js';
import type { BudgetTier, Trip } from '../src/types.js';

const money = (n: number): string => `$${Math.round(n).toLocaleString('en-US')}`;

async function connect() {
  const [a, b] = InMemoryTransport.createLinkedPair();
  const server = createServer();
  const client = new Client({ name: 'return-test', version: '0' });
  await Promise.all([server.connect(a), client.connect(b)]);
  const call = async (name: string, args: Record<string, unknown>) => {
    const r = (await client.callTool({ name, arguments: args })) as {
      isError?: boolean;
      content: { text: string }[];
      structuredContent?: Trip;
    };
    return { ...r, text: r.content[0]?.text ?? '' };
  };
  return { call, close: () => client.close() };
}

test('without returnToStart (or with false) the trip is exactly as before', () => {
  const args = { destinations: ['Tokyo', 'Kyoto'], days: 5, startDate: '2027-04-12' };
  const base = planTrip(args);
  const off = planTrip({ ...args, returnToStart: false });
  assert.deepEqual(off, base);
  assert.equal('returnToStart' in base.request, false);
  assert.equal(base.legs.length, 1);
  assert.equal(base.days.at(-1)!.returnTravel, undefined);
});

test('a 2-city return trip adds the return leg to legs, the budget and the last day', () => {
  const args = { destinations: ['Tokyo', 'Kyoto'], days: 5, startDate: '2027-04-12' };
  const base = planTrip(args);
  const rt = planTrip({ ...args, returnToStart: true });
  // The itinerary itself is unchanged: same cities, days, dates and stops.
  assert.equal(rt.totalDays, base.totalDays);
  assert.equal(rt.endDate, base.endDate);
  assert.deepEqual(rt.cities, base.cities);
  assert.deepEqual(
    rt.days.map((d) => d.stops),
    base.days.map((d) => d.stops),
  );
  // The return leg runs from the last city back to the first.
  assert.equal(rt.legs.length, 2);
  const back = rt.legs[1]!;
  assert.equal(back.return, true);
  assert.equal(base.legs[0]!.return, undefined);
  assert.deepEqual([back.fromId, back.toId, back.from, back.to], ['kyoto', 'tokyo', 'Kyoto', 'Tokyo']);
  assert.equal(back.mode, base.legs[0]!.mode);
  assert.equal(back.hours, base.legs[0]!.hours);
  assert.equal(back.costUSD, base.legs[0]!.costUSD);
  assert.equal(back.distanceKm, base.legs[0]!.distanceKm);
  // The last day carries it; the other days are as they were.
  assert.deepEqual(rt.days.at(-1)!.returnTravel, back);
  assert.deepEqual(rt.days.slice(0, -1), base.days.slice(0, -1));
  const { returnTravel: _back, ...lastDay } = rt.days.at(-1)!;
  assert.deepEqual(lastDay, base.days.at(-1));
  // Budget: the return leg is charged per person to the last city, and the totals move with it.
  const travelers = rt.travelers;
  assert.equal(rt.budget.breakdown.intercity, base.budget.breakdown.intercity + back.costUSD * travelers);
  assert.equal(rt.budget.total, base.budget.total + back.costUSD * travelers);
  assert.equal(rt.budget.perPerson, Math.round(rt.budget.total / travelers));
  assert.equal(rt.budget.perPersonPerDay, Math.round(rt.budget.total / travelers / rt.totalDays));
  assert.equal(rt.budget.byCity[1]!.total, base.budget.byCity[1]!.total + back.costUSD * travelers);
  assert.equal(rt.budget.byCity[0]!.total, base.budget.byCity[0]!.total);
  assert.equal(rt.budget.byCity.reduce((n, c) => n + c.total, 0), rt.budget.total);
  // CO2 and distance totals include the return journey.
  assert.equal(rt.totals.distanceKm, base.totals.distanceKm + back.distanceKm);
  assert.ok(Math.abs(rt.totals.co2Kg - (base.totals.co2Kg + back.co2Kg)) < 1e-9);
  // The echo keeps the flag, so a re-plan from the view keeps the return.
  assert.equal(rt.request.returnToStart, true);
  const { id: _id, ...again } = planTrip(rt.request);
  const { id: _firstId, ...original } = rt;
  assert.deepEqual(again, original);
});

test('every tier and party prices the return leg', () => {
  const args = { destinations: ['Tokyo', 'Kyoto'], days: 5, travellers: 4 };
  const base = planTrip(args);
  const rt = planTrip({ ...args, returnToStart: true });
  const party = 4;
  for (const tier of ['budget', 'mid', 'luxury'] as BudgetTier[]) {
    // The same leg the other way, at this tier: the per-person price of the return.
    const backCost = planTrip({ destinations: ['Kyoto', 'Tokyo'], days: 5, style: tier }).legs[0]!.costUSD;
    assert.equal(rt.budget.alternatives[tier], base.budget.alternatives[tier] + backCost * party, tier);
  }
  const back = rt.legs.at(-1)!;
  assert.equal(rt.budget.breakdown.intercity, base.budget.breakdown.intercity + back.costUSD * party);
  assert.equal(rt.budget.total, base.budget.total + back.costUSD * party);
  assert.equal(rt.budget.perPerson, Math.round(rt.budget.total / party));
  assert.equal(rt.budget.perPersonPerDay, Math.round(rt.budget.total / party / rt.totalDays));
});

test('train mode and three cities: the return is the final leg back to the first city', () => {
  const rt = planTrip({ destinations: ['Paris', 'London', 'Edinburgh'], days: 9, travelMode: 'train', returnToStart: true });
  assert.deepEqual(
    rt.cities.map((c) => c.id),
    ['paris', 'london', 'edinburgh'],
  );
  assert.equal(rt.legs.length, 3);
  const back = rt.legs[2]!;
  assert.deepEqual([back.fromId, back.toId, back.return], ['edinburgh', 'paris', true]);
  assert.equal(back.mode, 'train');
  assert.ok(back.hours > 0 && back.costUSD > 0);
  assert.deepEqual(rt.days.at(-1)!.returnTravel, back);
  assert.equal(rt.legs[0]!.return, undefined);
  assert.equal(rt.legs[1]!.return, undefined);
});

test('a single city has nothing to return from and says so', () => {
  const base = planTrip({ destinations: ['Rome'], days: 4 });
  const rt = planTrip({ destinations: ['Rome'], days: 4, returnToStart: true });
  assert.equal(rt.legs.length, 0);
  assert.equal(rt.days.at(-1)!.returnTravel, undefined);
  assert.deepEqual(rt.days, base.days);
  assert.deepEqual(rt.budget, base.budget);
  assert.deepEqual(rt.cities, base.cities);
  assert.equal(rt.request.returnToStart, true);
  assert.ok(
    rt.warnings.some((w) => w.includes('nothing to return from')),
    rt.warnings.join('\n'),
  );
  assert.equal(base.warnings.some((w) => w.includes('nothing to return from')), false);
  // Re-planning the echo is stable.
  const { id: _id, ...again } = planTrip(rt.request);
  const { id: _firstId, ...original } = rt;
  assert.deepEqual(again, original);
});

test('a must-see that adds a second city makes a round trip of it', () => {
  const rt = planTrip({ destinations: ['Lisbon'], mustSee: ['Colosseum'], returnToStart: true });
  assert.deepEqual(
    rt.cities.map((c) => c.id),
    ['lisbon', 'rome'],
  );
  assert.equal(rt.legs.length, 2);
  assert.deepEqual([rt.legs[1]!.fromId, rt.legs[1]!.toId, rt.legs[1]!.return], ['rome', 'lisbon', true]);
  assert.deepEqual(rt.days.at(-1)!.returnTravel, rt.legs[1]);
});

test('every text, calendar and map export shows the return leg', () => {
  const rt = planTrip({ destinations: ['Tokyo', 'Kyoto'], days: 5, startDate: '2027-04-12', returnToStart: true });
  const back = rt.legs.at(-1)!;
  assert.equal(back.mode, 'train');
  assert.equal(back.hours, 2.7);
  assert.equal(back.costUSD, 53);
  // Markdown: under the last day, and the budget row counts it.
  const md = exportTrip(rt, 'markdown').text;
  const backLine = `Return: Train back to Tokyo from Kyoto: about 2.7 h, ${money(back.costUSD)} per person`;
  assert.ok(md.includes(backLine), md);
  assert.ok(md.indexOf(backLine) > md.lastIndexOf('### Day 5'), 'the return line is on the last day');
  assert.ok(md.includes(`| Between cities | ${money(rt.budget.breakdown.intercity)} |`), md);
  // iCalendar: the last day's event describes the return; still one all-day event per day.
  const ics = exportTrip(rt, 'ics').text;
  assert.equal(ics.split('BEGIN:VEVENT').length - 1, rt.days.length);
  // Unfold (RFC 5545: CRLF + space) and unescape the TEXT values before matching.
  const lastEvent = ics.slice(ics.lastIndexOf('BEGIN:VEVENT')).replace(/\r\n /g, '').replace(/\\,/g, ',');
  assert.ok(lastEvent.includes('SUMMARY:Kyoto, day 5:'), lastEvent);
  assert.ok(lastEvent.includes('Return: Train back to Tokyo from Kyoto. About 2.7 h door to door, 370 km.'), lastEvent);
  // Printable HTML and KML carry the same return entry.
  const html = tripToHtml(rt);
  assert.ok(html.includes('<strong>Return: Train</strong> back to Tokyo from Kyoto: about 2.7 h, $53 per person'), html);
  const kml = exportTrip(rt, 'kml').text;
  assert.ok(kml.includes('Return: Train back to Tokyo from Kyoto: about 2.7 h, $53 per person'), kml);
  // The other map formats still export.
  for (const format of ['gpx', 'geojson'] as const) assert.ok(exportTrip(rt, format).text.length > 0, format);
  // Without the flag none of them mention a return.
  const base = planTrip({ destinations: ['Tokyo', 'Kyoto'], days: 5, startDate: '2027-04-12' });
  assert.ok(!exportTrip(base, 'markdown').text.includes('Return:'));
  assert.ok(!exportTrip(base, 'ics').text.includes('Return:'));
  assert.ok(!tripToHtml(base).includes('Return:'));
});

test('the tools: validation, structuredContent, text summary and exports', async () => {
  const { call, close } = await connect();
  try {
    for (const name of ['plan_trip', 'export_trip']) {
      const r = await call(name, {
        destinations: ['Tokyo', 'Kyoto'],
        days: 5,
        returnToStart: 'yes',
        ...(name === 'export_trip' ? { format: 'markdown' } : {}),
      });
      assert.equal(r.isError, true, `${name} accepts only a boolean`);
      assert.match(r.text, /returnToStart: Invalid input/);
    }
    const r = await call('plan_trip', { destinations: ['Tokyo', 'Kyoto'], days: 5, startDate: '2027-04-12', returnToStart: true });
    assert.equal(r.isError, undefined, r.text);
    const t = r.structuredContent!;
    assert.equal(t.request.returnToStart, true);
    assert.equal(t.legs.length, 2);
    assert.equal(t.legs[1]!.return, true);
    assert.deepEqual(t.days.at(-1)!.returnTravel, t.legs[1]);
    assert.match(r.text, /Day 5 - Kyoto: .*\[return train to Tokyo from Kyoto, about 2\.7 h\]/, r.text);
    assert.ok(r.text.includes(`Estimated total: ${money(t.budget.total)}`), r.text);

    // Single city: the text summary says there is nothing to return from.
    const one = await call('plan_trip', { destinations: ['Rome'], days: 3, returnToStart: true });
    assert.equal(one.isError, undefined, one.text);
    assert.equal(one.structuredContent!.legs.length, 0);
    assert.match(one.text, /nothing to return from/);

    // export_trip takes the same flag in Markdown and iCalendar.
    const md = await call('export_trip', {
      destinations: ['Tokyo', 'Kyoto'],
      days: 5,
      startDate: '2027-04-12',
      returnToStart: true,
      format: 'markdown',
    });
    assert.equal(md.isError, undefined, md.text);
    assert.match(md.text, /Return: Train back to Tokyo from Kyoto: about 2\.7 h, \$53 per person/);
    const ics = await call('export_trip', {
      destinations: ['Tokyo', 'Kyoto'],
      days: 5,
      startDate: '2027-04-12',
      returnToStart: true,
      format: 'ics',
    });
    assert.equal(ics.isError, undefined, ics.text);
    assert.match(ics.text, /Return: Train back to Tokyo from Kyoto\./);

    // Default (absent) is as before.
    const off = await call('plan_trip', { destinations: ['Tokyo', 'Kyoto'], days: 5, startDate: '2027-04-12' });
    assert.equal(off.isError, undefined, off.text);
    assert.equal(off.structuredContent!.legs.length, 1);
    assert.equal(off.structuredContent!.days.at(-1)!.returnTravel, undefined);
    assert.doesNotMatch(off.text, /return train/i);
  } finally {
    await close();
  }
});
