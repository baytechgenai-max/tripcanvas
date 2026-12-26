// Check a trip (round 38): `check_trip` plans with the same engine plan_trip uses and answers
// "does this plan actually work?" — the problems a traveller should know before booking, each
// with a severity (warning / info), a code and a short message naming the day or sight. A trip
// with no warnings has ok true. Only checks the dataset supports: closed weekdays (with a date),
// sightseeing hours, first start and last end, days with no sights, inter-city travel hours,
// duplicate sights, an unplaced must-see and the total over budgetUSD.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { allDestinations } from '../src/data.js';
import {
  EARLY_START,
  LATE_END,
  RELAXED_TOO_PACKED_HOURS,
  TOO_PACKED_HOURS,
  TRAVEL_DAY_MAX_HOURS,
  checkPlannedTrip,
  checkSummaryLine,
  checkTrip,
  checkTripSummary,
} from '../src/engine/checks.js';
import { PlanError, planTrip } from '../src/engine/planner.js';
import { DISCLAIMER } from '../src/engine/provenance.js';
import { createServer } from '../src/server.js';
import type { CheckTripResult, Trip } from '../src/types.js';

async function connect() {
  const server = createServer();
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'check-trip-test', version: '0' });
  await Promise.all([server.connect(a), client.connect(b)]);
  return { client, close: () => client.close() };
}

type ToolResult = {
  isError?: boolean;
  content: Array<{ type: string; text?: string }>;
  structuredContent?: CheckTripResult & { dataQuality?: { estimates: boolean; totalSights: number } };
};

const CLEAN_ROME = { destinations: ['Rome'], days: 3, startDate: '2026-03-02' };
const PACKED_BEIJING = { destinations: ['Beijing'], days: 3, startDate: '2026-03-02', pace: 'packed' as const };
const CLOSED_TOKYO = { destinations: ['Tokyo'], days: 3, startDate: '2026-03-02' };

const codes = (r: CheckTripResult): string[] => r.issues.map((i) => i.code);

test('check_trip is registered read-only, closed-world and text only, with the same arguments as plan_trip', async () => {
  const { client, close } = await connect();
  try {
    const tools = (await client.listTools()).tools;
    const check = tools.find((t) => t.name === 'check_trip');
    assert.ok(check, 'check_trip is registered');
    assert.equal(check.annotations?.readOnlyHint, true);
    assert.equal(check.annotations?.openWorldHint, false);
    assert.equal(check._meta?.ui, undefined, 'check_trip has no view');
    const plan = tools.find((t) => t.name === 'plan_trip');
    assert.ok(plan, 'plan_trip is registered');
    assert.deepEqual(
      Object.keys(check.inputSchema.properties as object).sort(),
      Object.keys(plan.inputSchema.properties as object).sort(),
      'check_trip takes the plan_trip arguments',
    );
    assert.deepEqual([...(check.inputSchema.required ?? [])].sort(), ['destinations']);
    assert.match(check.description ?? '', /Does this plan actually work\?/);
    assert.match(check.description ?? '', /too-packed/);
    assert.match(check.description ?? '', /closed-sight/);
    assert.match(check.description ?? '', /over-budget/);
    assert.match(check.description ?? '', /no opening hours beyond the closed weekdays/);
  } finally {
    await close();
  }
});

test('a clean 3-day trip: ok true, no issues, and the summary says the plan works', () => {
  for (const req of [CLEAN_ROME, { destinations: ['Tokyo'], days: 3 }]) {
    const r = checkTrip(req as Parameters<typeof checkTrip>[0]);
    assert.equal(r.kind, 'check');
    assert.equal(r.ok, true);
    assert.deepEqual(r.counts, { warnings: 0, info: 0, total: 0 });
    assert.deepEqual(r.issues, []);
    const text = checkTripSummary(r);
    assert.equal(text.split('\n')[0], '0 warnings, 0 info — the plan works.');
    assert.match(text, /No problems found\./);
    assert.ok(text.endsWith(DISCLAIMER));
  }
});

test('a packed day fires too-packed (warning) and a late finish (info); a day at the limit does not', () => {
  const r = checkTrip(PACKED_BEIJING);
  assert.equal(r.ok, false, 'a warning makes the plan not ok');
  assert.deepEqual(r.counts, { warnings: 1, info: 1, total: 2 });
  const packed = r.issues.find((i) => i.code === 'too-packed');
  assert.ok(packed, 'too-packed fires on Beijing day 2 (11 h of sightseeing)');
  assert.equal(packed.severity, 'warning');
  assert.equal(packed.day, 2);
  assert.match(packed.message, /^Day 2 in Beijing has 11 h of sightseeing \(09:00–22:35\)/);
  assert.match(packed.message, /too packed for a packed pace/);
  const late = r.issues.find((i) => i.code === 'late-end');
  assert.ok(late, 'day 2 ends at 22:35');
  assert.equal(late.severity, 'info');
  assert.equal(late.day, 2);
  assert.match(late.message, /ends at 22:35/);

  // London day 1 at a balanced pace is exactly 10 h: not more than 10, so no too-packed.
  const london = checkTrip({ destinations: ['London'], days: 3, startDate: '2026-03-02' });
  assert.ok(!codes(london).includes('too-packed'), 'exactly the limit is not over it');
  assert.equal(london.ok, true);
  const londonLate = london.issues.find((i) => i.code === 'late-end');
  assert.ok(londonLate);
  assert.match(londonLate.message, /Day 1 in London ends at 23:30/);
  // Thresholds are exported and match the brief: 10 h (8 h relaxed), 22:00.
  assert.equal(TOO_PACKED_HOURS, 10);
  assert.equal(RELAXED_TOO_PACKED_HOURS, 8);
  assert.equal(LATE_END, '22:00');
});

test('a sight closed on its scheduled date fires closed-sight; the same trip on another date or undated does not', () => {
  const r = checkTrip(CLOSED_TOKYO);
  assert.equal(r.ok, false);
  const closed = r.issues.find((i) => i.code === 'closed-sight');
  assert.ok(closed, 'Tokyo National Museum is closed on Mondays and planned on Mon 2026-03-02');
  assert.equal(closed.severity, 'warning');
  assert.equal(closed.day, 1);
  assert.equal(closed.sight, 'Tokyo National Museum');
  assert.match(closed.message, /^Day 1 in Tokyo: Tokyo National Museum is usually closed on Mondays \(Mon 2026-03-02\)\.$/);

  const tuesday = checkTrip({ destinations: ['Tokyo'], days: 3, startDate: '2026-03-03' });
  assert.ok(!codes(tuesday).includes('closed-sight'), 'the planner moves the museum off Monday when it can');
  const undated = checkTrip({ destinations: ['Tokyo'], days: 3 });
  assert.ok(!codes(undated).includes('closed-sight'), 'no start date, no weekday to check');
  assert.equal(undated.ok, true);
});

test('a forced order keeps a closed sight on its closed day, and the check reports it', () => {
  // Start on Wednesday 2026-03-04 for 6 days: Monday 2026-03-09 is day 6, and the planner moves
  // the museum (closed Mondays) off it. A custom order that puts it back on day 6 keeps it there,
  // and the check reports the clash.
  const base = planTrip({ destinations: ['Tokyo'], days: 6, startDate: '2026-03-04' });
  const museum = allDestinations().find((d) => d.id === 'tokyo')!.pois.find((p) => p.name === 'Tokyo National Museum')!;
  assert.ok(museum.closedDays?.includes(1));
  const monday = base.days.find((d) => d.date === '2026-03-09');
  assert.ok(monday, 'the trip includes Monday 2026-03-09');
  const days = base.days.map((d) => d.stops.map((s) => s.poiId).filter((id) => id !== museum.id));
  assert.ok(!monday.stops.some((s) => s.poiId === museum.id), 'the planner moved it off Monday');
  days[monday.day - 1] = [...days[monday.day - 1], museum.id];
  const r = checkTrip({ destinations: ['Tokyo'], days: 6, startDate: '2026-03-04', order: [{ city: 'tokyo', days }] });
  const closed = r.issues.find((i) => i.code === 'closed-sight');
  assert.ok(closed, 'the museum is back on Monday 2026-03-09');
  assert.equal(closed.day, 6);
  assert.equal(closed.sight, 'Tokyo National Museum');
  assert.equal(closed.message, 'Day 6 in Tokyo: Tokyo National Museum is usually closed on Mondays (Mon 2026-03-09).');
});

test('a very early start is an info issue (not a warning), and an early enough start is fine', () => {
  const r = checkTrip({ destinations: ['Bali'], days: 3, startDate: '2026-03-02', pace: 'packed' });
  const early = r.issues.find((i) => i.code === 'early-start');
  assert.ok(early, 'Mount Batur Sunrise Trek starts at 03:30');
  assert.equal(early.severity, 'info');
  assert.equal(early.day, 3);
  assert.match(early.message, /^Day 3 in Bali starts at 03:30 — a very early start\.$/);
  assert.equal(r.ok, true, 'info issues do not fail the plan');
  assert.equal(r.counts.warnings, 0);
  assert.equal(r.counts.info, 1);
  assert.equal(EARLY_START, '07:00');
  // A 09:00 start is not early.
  assert.ok(!codes(checkTrip(CLEAN_ROME)).includes('early-start'));
});

test('a day with no sights at all is an info issue for each empty day', () => {
  const r = checkTrip({ destinations: [{ query: 'Abidjan', days: 12 }], days: 12 });
  const empty = r.issues.filter((i) => i.code === 'empty-day');
  assert.deepEqual(empty.map((i) => i.day), [9, 10, 11, 12]);
  for (const i of empty) {
    assert.equal(i.severity, 'info');
    assert.match(i.message, /^Day \d+ in Abidjan has no sights booked\.$/);
  }
  assert.equal(r.ok, true);
  assert.deepEqual(r.counts, { warnings: 0, info: 4, total: 4 });
  const text = checkTripSummary(r);
  assert.equal(text.split('\n')[0], '0 warnings, 4 info — the plan works.');
  assert.match(text, /\nDay 9\n  info \(empty-day\): Day 9 in Abidjan has no sights booked\./);
});

test('more travel hours in one day than the threshold fires travel-heavy', () => {
  const r = checkTrip({ destinations: ['Tokyo', 'London'], days: 5 });
  const heavy = r.issues.find((i) => i.code === 'travel-heavy');
  assert.ok(heavy, 'Tokyo to London is 14.5 h of travel on day 4');
  assert.equal(heavy.severity, 'warning');
  assert.equal(heavy.day, 4);
  assert.match(heavy.message, /^Day 4 in London has 14\.5 h of travel \(Tokyo to London\) — a long travel day\.$/);
  assert.equal(TRAVEL_DAY_MAX_HOURS, 6);
  // A short train hop is under the threshold.
  const japan = checkTrip({ destinations: ['Tokyo', 'Kyoto'], days: 6 });
  assert.ok(!codes(japan).includes('travel-heavy'));
});

test('the same sight twice in a plan is a duplicate-sight warning, on the same day or another', () => {
  const trip = planTrip({ destinations: ['Tokyo'], days: 3 });
  const first = trip.days[0].stops[0];
  const again = { ...first };
  delete again.mustSee;
  const dupAnotherDay: Trip = { ...trip, days: trip.days.map((d, i) => (i === 1 ? { ...d, stops: [...d.stops, again] } : d)) };
  const r1 = checkPlannedTrip(dupAnotherDay);
  const dup1 = r1.issues.find((i) => i.code === 'duplicate-sight');
  assert.ok(dup1);
  assert.equal(dup1.severity, 'warning');
  assert.equal(dup1.day, 2);
  assert.equal(dup1.sight, first.name);
  assert.equal(dup1.message, `Day 2 in Tokyo repeats ${first.name} (already on Day 1).`);

  const day2First = trip.days[1].stops[0];
  const dupSameDay: Trip = { ...trip, days: trip.days.map((d, i) => (i === 1 ? { ...d, stops: [...d.stops, { ...day2First }, { ...day2First }] } : d)) };
  const dups = checkPlannedTrip(dupSameDay).issues.filter((i) => i.code === 'duplicate-sight');
  assert.equal(dups.length, 2, 'each repeat after the first is one issue');
  assert.equal(dups[0].message, `Day 2 in Tokyo lists ${day2First.name} twice.`);
  // A real plan never repeats a sight.
  assert.ok(!codes(checkPlannedTrip(trip)).includes('duplicate-sight'));
});

test('a mustSee that could not be placed is reported (must-see-unplaced); one that was placed is not', () => {
  // A 60-day trip cannot grow a day, so Lake Atitlán cannot join Acatenango on Antigua's only day.
  const r = checkTrip({
    destinations: [{ query: 'Antigua Guatemala', days: 1 }, { query: 'Bangkok', days: 59 }],
    days: 60,
    mustSee: ['Acatenango', 'Lake Atitlán'],
  });
  const unplaced = r.issues.filter((i) => i.code === 'must-see-unplaced');
  assert.equal(unplaced.length, 1);
  assert.equal(unplaced[0].severity, 'warning');
  assert.equal(unplaced[0].sight, 'Lake Atitlán');
  assert.equal(unplaced[0].day, undefined, 'not tied to a day');
  assert.equal(unplaced[0].message, 'Must-see Lake Atitlán could not be placed on any day of the plan.');
  assert.ok(!unplaced.some((i) => i.sight === 'Acatenango'), 'Acatenango was placed, so it is not reported');
  assert.equal(r.ok, false);

  const placed = checkTrip({ destinations: ['Rome'], days: 3, startDate: '2026-03-02', mustSee: ['Colosseum'] });
  assert.ok(!codes(placed).includes('must-see-unplaced'));
  assert.ok(!codes(checkTrip(CLEAN_ROME)).includes('must-see-unplaced'), 'no mustSee, no check');
});

test('a total over budgetUSD is an over-budget warning about the whole trip; at or under it is not', () => {
  const over = checkTrip({ destinations: ['Tokyo'], days: 3, style: 'mid', budgetUSD: 100 });
  const o = over.issues.find((i) => i.code === 'over-budget');
  assert.ok(o);
  assert.equal(o.severity, 'warning');
  assert.equal(o.day, undefined);
  assert.match(o.message, /^Trip total \$[\d,]+ is \$[\d,]+ over your \$100 budget\.$/);
  assert.equal(over.ok, false);
  // Without a style plan_trip picks the best tier that fits; when even the budget tier is over, it warns too.
  const tiny = checkTrip({ destinations: ['Tokyo'], days: 3, budgetUSD: 100 });
  assert.ok(tiny.issues.some((i) => i.code === 'over-budget' && /\$100 budget/.test(i.message)));
  // Over budget for the style asked, even though the budget tier would fit.
  const inBudget = checkTrip({ destinations: ['Tokyo'], days: 3, style: 'mid', budgetUSD: 5000 });
  assert.ok(!codes(inBudget).includes('over-budget'));
  assert.equal(inBudget.ok, true);
  // No budgetUSD: no over-budget check.
  assert.ok(!codes(checkTrip({ destinations: ['Tokyo'], days: 3, style: 'luxury' })).includes('over-budget'));
});

test('unknown cities and bad budgets are errors as for plan_trip (engine and MCP isError)', async () => {
  assert.throws(
    () => checkTrip({ destinations: ['Atlantis'] }),
    (e: unknown) => e instanceof PlanError && /^Not in the TripCanvas dataset yet: Atlantis\./.test((e as Error).message),
  );
  const { client, close } = await connect();
  try {
    const bad = (await client.callTool({ name: 'check_trip', arguments: { destinations: ['Atlantis'] } })) as ToolResult;
    assert.equal(bad.isError, true);
    assert.match(bad.content[0].text ?? '', /^Not in the TripCanvas dataset yet: Atlantis\./);
    assert.equal(bad.structuredContent, undefined, 'an error has no structuredContent');
    const zero = (await client.callTool({ name: 'check_trip', arguments: { destinations: ['Tokyo'], budgetUSD: 0 } })) as ToolResult;
    assert.equal(zero.isError, true, 'budgetUSD must be positive, as for plan_trip');
    const noDest = (await client.callTool({ name: 'check_trip', arguments: { destinations: [] } })) as ToolResult;
    assert.equal(noDest.isError, true);
  } finally {
    await close();
  }
});

test('counts and text agree: the summary line, every issue and the day groups match the structured result', () => {
  const r = checkTrip({ destinations: ['Beijing', 'Tokyo'], days: 7, startDate: '2026-03-02', pace: 'packed', style: 'mid', budgetUSD: 500 });
  const text = checkTripSummary(r);
  const lines = text.split('\n');
  const warnings = r.issues.filter((i) => i.severity === 'warning').length;
  const info = r.issues.filter((i) => i.severity === 'info').length;
  assert.deepEqual(r.counts, { warnings, info, total: r.issues.length });
  assert.equal(r.ok, warnings === 0);
  assert.equal(lines[0], `${warnings} warning${warnings === 1 ? '' : 's'}, ${info} info — ${warnings ? 'fix these before booking.' : 'the plan works.'}`);
  assert.equal(lines[0], checkSummaryLine(r.counts));
  for (const i of r.issues) {
    const row = `  ${i.severity} (${i.code}): ${i.message}`;
    assert.ok(lines.includes(row), `text has the issue line: ${row}`);
  }
  // Issue lines appear under their day group (or Trip), in day order; no issue is printed twice.
  const dayHeads = lines.filter((l) => /^Day \d+$/.test(l)).map((l) => Number(l.slice(4)));
  assert.deepEqual(dayHeads, [...new Set(r.issues.filter((i) => i.day !== undefined).map((i) => i.day!))].sort((a, b) => a - b));
  const issueLines = lines.filter((l) => /^  (warning|info) \(/.test(l));
  assert.equal(issueLines.length, r.issues.length, 'one line per issue');
  if (r.issues.some((i) => i.day === undefined)) assert.ok(lines.includes('Trip'));
  const dayKeys = r.issues.map((i) => i.day ?? Number.MAX_SAFE_INTEGER);
  assert.deepEqual(dayKeys, [...dayKeys].sort((a, b) => a - b), 'structured issues are in day order');
  assert.ok(r.issues.some((i) => i.code === 'over-budget'));
});

test('deterministic: the same request gives the same result and text every time', () => {
  const req = { destinations: ['Beijing', 'Tokyo'], days: 7, startDate: '2026-03-02', pace: 'packed' as const, mustSee: ['Great Wall at Mutianyu'] };
  const a = checkTrip(req);
  const b = checkTrip(req);
  assert.deepEqual(a, b);
  assert.equal(checkTripSummary(a), checkTripSummary(b));
});

test('MCP call returns the text and structuredContent { ok, counts, issues } plus dataQuality', async () => {
  const { client, close } = await connect();
  try {
    const clean = (await client.callTool({ name: 'check_trip', arguments: CLEAN_ROME })) as ToolResult;
    assert.ok(!clean.isError, clean.content[0].text);
    assert.equal(clean.structuredContent?.kind, 'check');
    assert.equal(clean.structuredContent?.ok, true);
    assert.deepEqual(clean.structuredContent?.counts, { warnings: 0, info: 0, total: 0 });
    assert.deepEqual(clean.structuredContent?.issues, []);
    assert.equal(clean.structuredContent?.dataQuality?.estimates, true);
    assert.equal(clean.content[0].text?.split('\n')[0], '0 warnings, 0 info — the plan works.');

    const packed = (await client.callTool({ name: 'check_trip', arguments: PACKED_BEIJING })) as ToolResult;
    assert.ok(!packed.isError);
    const sc = packed.structuredContent!;
    assert.equal(sc.ok, false);
    assert.equal(sc.counts.total, sc.issues.length);
    assert.ok(sc.issues.every((i) => i.severity === 'warning' || i.severity === 'info'));
    assert.ok(sc.issues.every((i) => typeof i.code === 'string' && i.message.length > 0));
    assert.deepEqual(sc.issues, checkTrip(PACKED_BEIJING).issues);
    assert.equal(packed.content[0].text, checkTripSummary(checkTrip(PACKED_BEIJING)));
  } finally {
    await close();
  }
});
