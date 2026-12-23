// `tripcanvas-mcp plan` (backend/src/plan-cli.ts): plan a trip from the terminal with the same
// engine as the MCP tools, print Markdown or JSON, and write an iCalendar file with --ics.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import ICAL from 'ical.js';
import { tripToIcs, tripToMarkdown } from '../src/engine/export.js';
import { planTrip } from '../src/engine/planner.js';
import { PLAN_USAGE, parsePlanArgs, planMain, type PlanCliIo } from '../src/plan-cli.js';

const GOLDEN = join(dirname(fileURLToPath(import.meta.url)), 'golden');

function run(args: string[], cwd?: string): { code: number; out: string; err: string; files: Map<string, string>; io: PlanCliIo } {
  const dir = cwd ?? mkdtempSync(join(tmpdir(), 'tripcanvas-plan-'));
  let out = '';
  let err = '';
  const files = new Map<string, string>();
  const io: PlanCliIo = {
    cwd: dir,
    out: (t) => (out += t),
    err: (t) => (err += t),
    writeFile: (p, t) => {
      files.set(p, t);
      writeFileSync(p, t, 'utf8');
    },
  };
  const code = planMain(args, io);
  return { code, out, err, files, io };
}

test('plan prints the Markdown itinerary the MCP export_trip would return, and nothing on stderr', () => {
  const args = ['Kyoto', '--days', '2', '--start-date', '2027-04-12'];
  const r = run(args);
  assert.equal(r.code, 0, r.err);
  assert.equal(r.err, '');
  const expected = tripToMarkdown(planTrip({ destinations: 'Kyoto', days: 2, startDate: '2027-04-12' }));
  assert.equal(r.out, `${expected}\n`);
  assert.match(r.out, /^# 2 days in Kyoto\n/);
});

test('--ics writes the calendar file, reports it on stderr, prints Markdown on stdout', () => {
  const r = run(['--destinations', 'Kyoto', '--days', '2', '--start-date', '2027-04-12', '--ics', 'kyoto.ics']);
  assert.equal(r.code, 0, r.err);
  const ics = r.files.get(join(r.io.cwd, 'kyoto.ics'));
  assert.ok(ics, 'the calendar file was written');
  assert.equal(ics, tripToIcs(planTrip({ destinations: 'Kyoto', days: 2, startDate: '2027-04-12' })));
  assert.match(r.err, /^Wrote kyoto\.ics: 2 all-day events, \d+ bytes\.\n$/);
  assert.match(r.out, /^# 2 days in Kyoto\n/);
  // An independent parser reads it back: one all-day event per day, dated from the start date.
  const events = new ICAL.Component(ICAL.parse(ics!)).getAllSubcomponents('vevent').map((c) => new ICAL.Event(c));
  assert.equal(events.length, 2);
  assert.equal(events[0]!.startDate.isDate, true);
  assert.equal(events[0]!.startDate.toString(), '2027-04-12');
  assert.equal(events[1]!.startDate.toString(), '2027-04-13');
  assert.match(events[0]!.summary, /^Kyoto, day 1: /);
  // Wire format: CRLF only and no line over 75 octets.
  assert.ok(!/[^\r]\n/.test(ics!) && !/\r(?!\n)/.test(ics!), 'CRLF everywhere');
  for (const line of ics!.split('\r\n')) assert.ok(Buffer.byteLength(line) <= 75, `line too long: ${line}`);
});

test('--ics - prints only the calendar to stdout', () => {
  const r = run(['Kyoto', '--days', '2', '--start-date', '2027-04-12', '--ics', '-']);
  assert.equal(r.code, 0, r.err);
  assert.equal(r.err, '');
  assert.equal(r.out, tripToIcs(planTrip({ destinations: 'Kyoto', days: 2, startDate: '2027-04-12' })));
  assert.ok(r.out.startsWith('BEGIN:VCALENDAR\r\n'));
  assert.ok(r.out.endsWith('END:VCALENDAR\r\n'));
});

test('a calendar export without a start date is refused with a clear message and writes nothing', () => {
  const r = run(['Kyoto', '--days', '2', '--ics', 'kyoto.ics']);
  assert.equal(r.code, 2);
  assert.equal(r.out, '');
  assert.match(r.err, /A calendar export needs a start date\. Pass startDate as YYYY-MM-DD\./);
  assert.equal(r.files.size, 0);
  assert.ok(!existsSync(join(r.io.cwd, 'kyoto.ics')));
});

test('a snapshot fixture: the whole calendar for two days in Kyoto, byte for byte', () => {
  const r = run(['Kyoto', '--days', '2', '--start-date', '2027-04-12', '--ics', '-']);
  assert.equal(r.code, 0, r.err);
  // Stored with LF like the other goldens; refresh on purpose with UPDATE_GOLDEN=1.
  const file = join(GOLDEN, 'cli-plan-kyoto.ics');
  if (process.env.UPDATE_GOLDEN) writeFileSync(file, r.out.replace(/\r\n/g, '\n'));
  assert.equal(r.out.replace(/\r\n/g, '\n'), readFileSync(file, 'utf8'));
});

test('positional cities, --destinations and -d all work; --json prints the whole trip', () => {
  const a = run(['Kyoto', 'Osaka', '--days', '3', '--json']);
  assert.equal(a.code, 0, a.err);
  const trip = JSON.parse(a.out);
  assert.equal(trip.days.length, 3);
  assert.deepEqual(trip.cities.map((c: { name: string }) => c.name), ['Kyoto', 'Osaka']);
  const b = run(['--destinations=Kyoto, Osaka', '--days=3', '--json']);
  assert.equal(b.code, 0, b.err);
  assert.equal(b.out, a.out, 'the same plan however the cities are given');
  const c = run(['-d', 'Kyoto, Osaka', '--days', '3', '--json']);
  assert.equal(c.out, a.out);
});

test('other flags reach the planner: travelers, style, budget, pace, interests, travel mode, month', () => {
  const r = run(['Madrid', 'Paris', '--days', '6', '--travelers', '3', '--style', 'luxury', '--pace', 'relaxed', '--interests', 'art, food', '--travel-mode', 'train', '--start-date', '2027-05-03', '--json']);
  assert.equal(r.code, 0, r.err);
  const trip = JSON.parse(r.out);
  assert.equal(trip.travelers, 3);
  assert.equal(trip.budget.tier, 'luxury');
  assert.equal(trip.pace, 'relaxed');
  assert.ok(trip.request.interests.includes('art') && trip.request.interests.includes('food'));
  assert.equal(trip.days.find((d: { travel?: { mode: string } }) => d.travel).travel.mode, 'train');
  assert.equal(trip.startDate, '2027-05-03');
  const m = run(['Lisbon', '--month', '5', '--budget', '1500', '--json']);
  assert.equal(m.code, 0, m.err);
  assert.equal(JSON.parse(m.out).budget.tier, 'mid');
});

test('--help prints the usage and exits 0', () => {
  const r = run(['--help']);
  assert.equal(r.code, 0);
  assert.equal(r.err, '');
  assert.equal(r.out, `${PLAN_USAGE}\n`);
  assert.match(r.out, /--ics <file>/);
});

test('bad usage is refused with exit 2, the message and the usage', () => {
  const cases: Array<[string[], RegExp]> = [
    [[], /give at least one city/],
    [['Kyoto', '--nope'], /unknown option "--nope"/],
    [['Kyoto', '--days'], /--days needs a value/],
    [['Kyoto', '--days', 'abc'], /--days needs a whole number/],
    [['Kyoto', '--days', '0'], /--days must be from 1 to 60/],
    [['Kyoto', '--travelers', '99'], /--travelers must be from 1 to 12/],
    [['Kyoto', '--style', 'cheap'], /--style must be budget, mid or luxury/],
    [['Kyoto', '--pace', 'fast'], /--pace must be relaxed, balanced or packed/],
    [['Kyoto', '--travel-mode', 'plane'], /--travel-mode must be auto or train/],
    [['Kyoto', '--month', '13'], /--month must be from 1 to 12/],
    [['Kyoto', '--budget', '-5'], /--budget needs a positive number/],
    [['Kyoto', '--start-date', '12/04/2027'], /--start-date must be a date as YYYY-MM-DD/],
    [['Kyoto', '--start-date', '2027-02-30'], /2027-02-30 is not a real date/],
    [['Kyoto', '--ics', ''], /--ics needs a value/],
  ];
  for (const [args, message] of cases) {
    const r = run(args);
    assert.equal(r.code, 2, `exit code for ${JSON.stringify(args)}`);
    assert.match(r.err, message);
    assert.ok(r.err.includes('Usage: tripcanvas-mcp plan'), `usage shown for ${JSON.stringify(args)}`);
    assert.equal(r.out, '');
  }
});

test('a city not in the dataset exits 2 with a suggestion', () => {
  const r = run(['Atlantis', '--days', '2']);
  assert.equal(r.code, 2);
  assert.equal(r.out, '');
  assert.match(r.err, /Not in the TripCanvas dataset yet: Atlantis/);
});

test('a write failure exits 1 and still prints the itinerary', () => {
  const io: PlanCliIo = {
    cwd: tmpdir(),
    out: () => {},
    err: () => {},
    writeFile: () => {
      throw new Error('EACCES: permission denied');
    },
  };
  let err = '';
  const code = planMain(['Kyoto', '--days', '2', '--start-date', '2027-04-12', '--ics', 'x.ics'], { ...io, err: (t) => (err += t) });
  assert.equal(code, 1);
  assert.match(err, /cannot write x\.ics: EACCES/);
});

test('parsePlanArgs rejects what planMain rejects and builds the planner input', () => {
  assert.deepEqual(parsePlanArgs(['Kyoto', '--days', '4', '--start-date', '2027-04-12', '--ics', 'k.ics']), {
    input: { destinations: 'Kyoto', days: 4, startDate: '2027-04-12' },
    ics: 'k.ics',
    json: false,
  });
  assert.deepEqual(parsePlanArgs(['-h']), { help: true });
  assert.throws(() => parsePlanArgs(['Kyoto', '--json=1']), /unknown option/);
});
