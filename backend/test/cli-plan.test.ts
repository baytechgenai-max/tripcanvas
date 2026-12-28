// `tripcanvas-mcp plan` (backend/src/plan-cli.ts): plan a trip from the terminal with the same
// engine as the MCP tools, print Markdown or JSON, write an iCalendar file with --ics, a printable,
// self-contained HTML page with --html, and a share link with --share (reopened by --from-share).
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import ICAL from 'ical.js';
import { htmlEsc, exportTrip, tripToCsv, tripToHtml, tripToIcs, tripToMarkdown } from '../src/engine/export.js';
import { planTrip } from '../src/engine/planner.js';
import { DISCLAIMER, trainTimesNote } from '../src/engine/provenance.js';
import { PLAN_USAGE, parsePlanArgs, planMain, type PlanCliIo } from '../src/plan-cli.js';
import { decodeShare, encodeShare, planInputFromShare, shareRequestFromTrip, shareTokenFromText } from '../src/share.js';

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
  assert.equal(r.out.replace(/\r\n/g, '\n'), readFileSync(file, 'utf8').replace(/\r\n/g, '\n'));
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
  assert.match(r.out, /--html <file>/);
  assert.match(r.out, /--csv <file>/);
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
    [['Kyoto', '--html', ''], /--html needs a value/],
    [['Kyoto', '--csv', ''], /--csv needs a value/],
    [['Kyoto', '--ics', '-', '--html', '-'], /--ics - and --html - cannot both print to stdout/],
    [['Kyoto', '--ics', '-', '--csv', '-'], /--ics - and --csv - cannot both print to stdout/],
    [['Kyoto', '--html', '-', '--csv', '-'], /--html - and --csv - cannot both print to stdout/],
    [['Kyoto', '--share', '--csv', '-'], /--share prints the link to stdout; leave out --json, --ics - and --html -/],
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

test('a write failure exits 1 with the reason and prints nothing to stdout', () => {
  let out = '';
  let err = '';
  const code = planMain(['Kyoto', '--days', '2', '--start-date', '2027-04-12', '--ics', 'x.ics'], {
    cwd: tmpdir(),
    out: (t) => (out += t),
    err: (t) => (err += t),
    writeFile: () => {
      throw new Error('EACCES: permission denied');
    },
  });
  assert.equal(code, 1);
  assert.equal(out, '', 'the itinerary is not printed after a failed write');
  assert.match(err, /cannot write x\.ics: EACCES/);
});

test('a real write failure (a folder that does not exist) exits 1 and says which file failed', () => {
  const r = run(['Kyoto', '--days', '2', '--start-date', '2027-04-12', '--ics', 'no-such-folder/trip.ics']);
  assert.equal(r.code, 1);
  assert.equal(r.out, '');
  assert.match(r.err, /^tripcanvas plan: cannot write no-such-folder\/trip\.ics: ENOENT/);
  assert.ok(!existsSync(join(r.io.cwd, 'no-such-folder')), 'nothing was created');
});

test('--ics - without a start date is refused like --ics <file>, not an empty calendar', () => {
  const r = run(['Kyoto', '--days', '2', '--ics', '-']);
  assert.equal(r.code, 2, 'exit 2: a calendar cannot be made without a date');
  assert.equal(r.out, '', 'no empty VCALENDAR on stdout');
  assert.match(r.err, /A calendar export needs a start date\. Pass startDate as YYYY-MM-DD\./);
  // The same for a share link that carries no date, and for a calendar with an empty itinerary.
  const undated = encodeShare(shareRequestFromTrip(planTrip({ destinations: 'Kyoto', days: 2 })));
  const fromShare = run(['--from-share', undated, '--ics', '-']);
  assert.equal(fromShare.code, 2);
  assert.equal(fromShare.out, '');
  assert.match(fromShare.err, /A calendar export needs a start date/);
  // With a date it prints the calendar on stdout, as before.
  const dated = run(['Kyoto', '--days', '2', '--start-date', '2027-04-12', '--ics', '-']);
  assert.equal(dated.code, 0, dated.err);
  assert.match(dated.out, /BEGIN:VEVENT\r\n[\s\S]*DTSTART;VALUE=DATE:20270412/);
});

test('--ics - and --csv - reach exportTrip, so an undated or empty itinerary is refused, never printed blank', () => {
  // exportTrip's own rules for the two stdout exports: a calendar needs a start date, CSV needs a stop.
  const trip = planTrip({ destinations: 'Kyoto', days: 2, startDate: '2027-04-12' });
  trip.days = [];
  assert.throws(() => exportTrip(trip, 'csv'), /This trip has no stops to export as CSV\./);
  const undated = planTrip({ destinations: 'Kyoto', days: 2 });
  assert.throws(() => exportTrip(undated, 'ics'), /A calendar export needs a start date\. Pass startDate as YYYY-MM-DD\./);
});

test('a value flag followed by another option is a missing value, not a file named after the flag', () => {
  const cases: Array<[string[], RegExp]> = [
    [['Kyoto', '--days', '2', '--start-date', '2027-04-12', '--ics', '--share'], /--ics needs a value \(got the option "--share" instead\)/],
    [['Kyoto', '--days', '2', '--start-date', '2027-04-12', '--ics', '--html', 'x.html'], /--ics needs a value \(got the option "--html" instead\)/],
    [['Kyoto', '--csv', '--json'], /--csv needs a value \(got the option "--json" instead\)/],
    [['Kyoto', '--html', '-h'], /--html needs a value \(got the option "-h" instead\)/],
    [['Kyoto', '--days', '2', '--base', '--share'], /--base needs a value \(got the option "--share" instead\)/],
    [['--from-share', '--json'], /--from-share needs a value \(got the option "--json" instead\)/],
    [['Kyoto', '--days', '--json'], /--days needs a value \(got the option "--json" instead\)/],
    [['Kyoto', '-d', '--json'], /-d needs a value \(got the option "--json" instead\)/],
  ];
  for (const [args, message] of cases) {
    const r = run(args);
    assert.equal(r.code, 2, `exit code for ${JSON.stringify(args)}`);
    assert.match(r.err, message, JSON.stringify(args));
    assert.match(r.err, /Usage: tripcanvas-mcp plan/, 'usage follows the message');
    assert.equal(r.out, '', `nothing on stdout for ${JSON.stringify(args)}`);
    assert.equal(r.files.size, 0, `no file written for ${JSON.stringify(args)}`);
    assert.deepEqual(readdirSync(r.io.cwd), [], `nothing created in the working folder for ${JSON.stringify(args)}`);
  }
  // A file named "-" (stdout), a negative number and a plain value are still values, with their own checks.
  assert.throws(() => parsePlanArgs(['Kyoto', '--budget', '-5']), /--budget needs a positive number/);
  assert.throws(() => parsePlanArgs(['Kyoto', '--days', '-5']), /--days must be from 1 to 60/);
  const stdoutIcs = parsePlanArgs(['Kyoto', '--ics', '-']);
  assert.ok(!('help' in stdoutIcs));
  assert.equal(stdoutIcs.ics, '-');
});

test('--json cannot share stdout with --ics - / --csv - / --html -, and still combines with file exports', () => {
  for (const flag of ['--ics', '--csv', '--html']) {
    const r = run(['Kyoto', '--days', '2', '--json', flag, '-']);
    assert.equal(r.code, 2, flag);
    assert.equal(r.out, '', flag);
    assert.match(r.err, new RegExp(`\\${flag} - and --json cannot both print to stdout; leave out --json`), flag);
    assert.match(r.err, /Usage: tripcanvas-mcp plan/, flag);
  }
  // With a file, --json still prints the whole trip and the file is written.
  const ok = run(['Kyoto', '--days', '2', '--start-date', '2027-04-12', '--json', '--csv', 'k.csv']);
  assert.equal(ok.code, 0, ok.err);
  assert.equal(JSON.parse(ok.out).title, '2 days in Kyoto');
  assert.ok(ok.files.has(join(ok.io.cwd, 'k.csv')));
  assert.match(ok.err, /^Wrote k\.csv: CSV, \d+ stops, \d+ bytes\.\n$/);
});

test('--budget takes plain dollars: hex and exponent forms are refused with the same message', () => {
  for (const value of ['0x10', '0b101', '1e3', 'Infinity', 'NaN', '$2000', '12,00']) {
    const r = run(['Kyoto', '--budget', value]);
    assert.equal(r.code, 2, value);
    assert.equal(r.out, '');
    assert.match(r.err, new RegExp(`--budget needs a positive number of US dollars, not "${value.replace('$', '\\$')}"`), value);
  }
  for (const value of ['2000', '1499.5', '0.99']) {
    const r = run(['Kyoto', '--days', '2', '--budget', value, '--json']);
    assert.equal(r.code, 0, `${value}: ${r.err}`);
    // The planner echoes the budget it planned with, rounded to whole dollars (at least 1).
    assert.equal(JSON.parse(r.out).request.budgetUSD, Math.max(1, Math.round(Number(value))));
  }
});

test('the usage documents the -d alias and the exit codes', () => {
  assert.match(PLAN_USAGE, /\(also -d; cities may also be arguments\)/);
  assert.match(PLAN_USAGE, /Exit status: 0 when the plan was printed \(or the link made\), 1 when a file could not be written,\n2 for a bad option or a trip that cannot be planned/);
});

test('parsePlanArgs rejects what planMain rejects and builds the planner input', () => {
  assert.deepEqual(parsePlanArgs(['Kyoto', '--days', '4', '--start-date', '2027-04-12', '--ics', 'k.ics']), {
    input: { destinations: 'Kyoto', days: 4, startDate: '2027-04-12' },
    ics: 'k.ics',
    json: false,
  });
  assert.deepEqual(parsePlanArgs(['Kyoto', '--html', 'k.html']), { input: { destinations: 'Kyoto' }, html: 'k.html', json: false });
  assert.deepEqual(parsePlanArgs(['Kyoto', '--csv', 'k.csv']), { input: { destinations: 'Kyoto' }, csv: 'k.csv', json: false });
  assert.deepEqual(parsePlanArgs(['-h']), { help: true });
  assert.throws(() => parsePlanArgs(['Kyoto', '--json=1']), /unknown option/);
});

// ---------- --csv: one row per stop ----------

test('--csv writes the CSV file, reports it on stderr, prints Markdown on stdout', () => {
  const r = run(['--destinations', 'Kyoto', '--days', '2', '--start-date', '2027-04-12', '--csv', 'kyoto.csv']);
  assert.equal(r.code, 0, r.err);
  const csv = r.files.get(join(r.io.cwd, 'kyoto.csv'));
  assert.ok(csv, 'the CSV file was written');
  const trip = planTrip({ destinations: 'Kyoto', days: 2, startDate: '2027-04-12' });
  assert.equal(csv, tripToCsv(trip));
  assert.equal(csv, exportTrip(trip, 'csv').text);
  assert.match(csv!, /^day,date,city,country,start time,end time,sight id,sight name,category,mustSee\r\n/);
  assert.equal(csv!.split('\r\n').filter(Boolean).length, 1 + trip.totals.stops, 'header plus one row per stop');
  assert.ok(!/[^\r]\n/.test(csv!) && !/\r(?!\n)/.test(csv!), 'CRLF everywhere');
  assert.match(r.err, /^Wrote kyoto\.csv: CSV, 8 stops, \d+ bytes\.\n$/);
  assert.match(r.out, /^# 2 days in Kyoto\n/);
});

test('--csv - prints only the CSV to stdout, and needs no start date', () => {
  const r = run(['Kyoto', '--days', '2', '--csv', '-']);
  assert.equal(r.code, 0, r.err);
  assert.equal(r.err, '');
  const trip = planTrip({ destinations: 'Kyoto', days: 2 });
  assert.equal(r.out, tripToCsv(trip));
  assert.ok(r.out.endsWith('\r\n'));
  assert.ok(r.out.startsWith('day,date,city,country,start time,end time,sight id,sight name,category,mustSee\r\n'));
  // Undated: the date column is there and blank.
  assert.match(r.out.split('\r\n')[1]!, /^1,,Kyoto,Japan,\d\d:\d\d,\d\d:\d\d,[a-z0-9-]+,/);
});

test('--csv with --ics - writes the calendar and prints the CSV; a write failure exits 1', () => {
  const r = run(['Kyoto', '--days', '2', '--start-date', '2027-04-12', '--ics', 'kyoto.ics', '--csv', '-']);
  assert.equal(r.code, 0, r.err);
  assert.ok(r.files.get(join(r.io.cwd, 'kyoto.ics'))?.startsWith('BEGIN:VCALENDAR\r\n'));
  assert.ok(r.out.startsWith('day,date,city,country,'));
  const io: PlanCliIo = {
    cwd: tmpdir(),
    out: () => {},
    err: () => {},
    writeFile: () => {
      throw new Error('EACCES: permission denied');
    },
  };
  let err = '';
  const code = planMain(['Kyoto', '--days', '2', '--csv', 'x.csv'], { ...io, err: (t) => (err += t) });
  assert.equal(code, 1);
  assert.match(err, /cannot write x\.csv: EACCES/);
});

// ---------- --html: the printable HTML page ----------

test('--html writes the printable page, reports it on stderr, prints Markdown on stdout', () => {
  const r = run(['Kyoto', '--days', '2', '--start-date', '2027-04-12', '--html', 'kyoto.html']);
  assert.equal(r.code, 0, r.err);
  const page = r.files.get(join(r.io.cwd, 'kyoto.html'));
  assert.ok(page, 'the HTML file was written');
  assert.equal(page, tripToHtml(planTrip({ destinations: 'Kyoto', days: 2, startDate: '2027-04-12' })));
  assert.match(r.err, /^Wrote kyoto\.html: printable HTML, 2 days, \d+ bytes\.\n$/);
  assert.match(r.out, /^# 2 days in Kyoto\n/);
});

test('--html - prints only a self-contained page: no scripts, no external resources, a print stylesheet, inline CSS', () => {
  const r = run(['Kyoto', '--days', '2', '--start-date', '2027-04-12', '--html', '-']);
  assert.equal(r.code, 0, r.err);
  assert.equal(r.err, '');
  assert.ok(r.out.startsWith('<!doctype html>\n<html lang="en">\n'));
  assert.ok(r.out.endsWith('</html>\n'));
  // Nothing executable, nothing to fetch and nothing outside the one file.
  assert.ok(!/<script/i.test(r.out), 'no <script>');
  assert.ok(!/<link\b/i.test(r.out), 'no <link>');
  assert.ok(!/\ssrc\s*=/i.test(r.out), 'no src=');
  assert.ok(!/@import|url\(/i.test(r.out), 'no imported CSS or url()');
  assert.ok(!/https?:\/\//i.test(r.out), 'no web addresses');
  assert.equal((r.out.match(/<style>/g) ?? []).length, 1, 'one inline <style> block');
  assert.match(r.out, /<style>[\s\S]*@media print \{[\s\S]*<\/style>/, 'a print stylesheet');
  assert.equal((r.out.match(/<section class="day"/g) ?? []).length, 2, 'one section per day');
});

test('the HTML page is one section per day with its city, sights and times, journey, cost summary and data notes', () => {
  const args = ['Kyoto', 'Osaka', '--days', '4', '--start-date', '2027-04-12', '--html', '-'];
  const a = run(args);
  assert.equal(a.code, 0, a.err);
  const trip = planTrip({ destinations: 'Kyoto, Osaka', days: 4, startDate: '2027-04-12' });
  assert.equal(a.out, tripToHtml(trip));
  // Same trip, same bytes: the page is a pure function of the trip (no clock, no random id).
  assert.equal(run(args).out, a.out);
  // Everything data-driven is escaped: '&' in the title is '&amp;' in the page.
  assert.ok(a.out.includes('<title>4 days in Kyoto &amp; Osaka - TripCanvas itinerary</title>'));
  assert.ok(a.out.includes('<h1>4 days in Kyoto &amp; Osaka</h1>'));
  for (const d of trip.days) {
    assert.ok(a.out.includes(`<section class="day" id="day-${d.day}">`), `section for day ${d.day}`);
    assert.ok(a.out.includes(`Day ${d.day} — ${htmlEsc(d.city)}: ${htmlEsc(d.title)} <span class="day-date">(${d.date})</span>`));
    for (const s of d.stops) {
      assert.ok(
        a.out.includes(`<span class="time">${s.start}–${s.end}</span> <strong class="name">${htmlEsc(s.name)}</strong>`),
        `sight and time on day ${d.day}: ${s.name}`,
      );
      assert.ok(a.out.includes(`<p class="blurb">${htmlEsc(s.blurb)}</p>`));
    }
    if (d.travel) {
      const mode = d.travel.mode[0]!.toUpperCase() + d.travel.mode.slice(1);
      assert.ok(a.out.includes(`<p class="travel"><strong>${mode}</strong> from ${htmlEsc(d.travel.from)}`), 'the train line between cities');
      const alt = d.travel.alternatives?.[0];
      if (alt) assert.ok(a.out.includes(`${alt.mode} would be ${alt.hours} h`), 'the alternative beside it');
    }
  }
  const money = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`;
  assert.ok(a.out.includes(`<strong>${money(trip.budget.total)}</strong> total, ${money(trip.budget.perPerson)} per person, ${money(trip.budget.perPersonPerDay)} per person per day.`));
  assert.ok(a.out.includes('<tr><td>Stay</td><td class="num">'));
  assert.ok(a.out.includes(`<p class="by-city">By city: Kyoto ${money(trip.budget.byCity[0]!.total)}, Osaka ${money(trip.budget.byCity[1]!.total)}.</p>`));
  assert.ok(a.out.includes('<h2>Good to know</h2>'));
  for (const tip of trip.tips) assert.ok(a.out.includes(`<li>${htmlEsc(tip)}</li>`));
  assert.ok(a.out.includes(htmlEsc(DISCLAIMER)), 'the data-quality note the text output ends with');
  assert.ok(a.out.includes(htmlEsc(trainTimesNote(trip.legs)!)), 'the train-times note the text output has');
});

test('the HTML page reads no clock: an undated trip has no dates and a dated one only its own days', () => {
  const undated = run(['Kyoto', '--days', '2', '--html', '-']);
  assert.equal(undated.code, 0, undated.err);
  assert.ok(!/\d{4}-\d{2}-\d{2}/.test(undated.out), 'an undated trip shows no date at all');
  assert.ok(!undated.out.includes('<span class="day-date">'), 'no date span without a start date');
  const dated = run(['Kyoto', '--days', '2', '--start-date', '2027-04-12', '--html', '-']);
  assert.equal(dated.code, 0, dated.err);
  assert.deepEqual([...new Set(dated.out.match(/\d{4}-\d{2}-\d{2}/g))].sort(), ['2027-04-12', '2027-04-13']);
});

test('every string from the trip or the caller is HTML-escaped', () => {
  const nasty = `<script>alert("x&y")</script> 'quoted'`;
  const t = structuredClone(planTrip({ destinations: 'Kyoto', days: 2, startDate: '2027-04-12' }));
  t.title = `Trip ${nasty}`;
  t.days[0]!.city = `City <b>${nasty}</b>`;
  t.days[0]!.title = `Theme & ${nasty}`;
  t.days[0]!.note = 'Note <iframe src=x>';
  t.days[0]!.stops[0]!.name = '<img src=x onerror=alert(1)>';
  t.days[0]!.stops[0]!.blurb = `Blurb ${nasty}`;
  t.days[1]!.travel = {
    fromId: 'a',
    toId: 'b',
    from: `From ${nasty}`,
    to: 'To',
    distanceKm: 1,
    mode: 'train',
    hours: 1,
    costUSD: 10,
    co2Kg: 1,
    via: [`Via <i>${nasty}</i>`],
    alternatives: [{ mode: 'flight', hours: 1, costUSD: 20, co2Kg: 2, via: ['Alt <i>x</i>'] }],
  };
  t.warnings.push(`Warning ${nasty}`);
  t.tips.push(`Tip ${nasty}`);
  const page = tripToHtml(t);
  const esc = htmlEsc(nasty);
  for (const tag of ['<script', '<img', '<iframe', '<b>', '<i>']) assert.ok(!page.toLowerCase().includes(tag), `no raw ${tag}`);
  assert.equal(htmlEsc(`<>&"'`), '&lt;&gt;&amp;&quot;&#39;');
  assert.equal(htmlEsc('ok\x00\x07 text'), 'ok text');
  assert.ok(page.includes(`<title>Trip ${esc} - TripCanvas itinerary</title>`));
  assert.ok(page.includes(`<h1>Trip ${esc}</h1>`));
  assert.ok(page.includes(`Day 1 — City &lt;b&gt;${esc}&lt;/b&gt;: Theme &amp; ${esc}`));
  assert.ok(page.includes('<p class="note">Note &lt;iframe src=x&gt;</p>'));
  assert.ok(page.includes('<strong class="name">&lt;img src=x onerror=alert(1)&gt;</strong>'));
  assert.ok(page.includes(`<p class="blurb">Blurb ${esc}</p>`));
  assert.ok(page.includes(`from From ${esc} via Via &lt;i&gt;${esc}&lt;/i&gt;`));
  assert.ok(page.includes('(flight would be 1 h via Alt &lt;i&gt;x&lt;/i&gt;, $20)'));
  assert.ok(page.includes(`<li>Warning ${esc}</li>`));
  assert.ok(page.includes(`<li>Tip ${esc}</li>`));
});

test('--html escapes caller text in the warnings: an interest typed as HTML shows as text', () => {
  const r = run(['Kyoto', '--days', '2', '--interests', '<img src=x onerror=alert(1)>', '--html', '-']);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /<section class="notes" id="notes">/);
  assert.ok(r.out.includes('No sights are tagged &quot;&lt;img src=x onerror=alert(1)&gt;&quot;, so that interest was not used.'));
  assert.ok(!/<img/i.test(r.out), 'the typed tag is never markup');
});

test('a snapshot fixture: the whole HTML page for two days in Kyoto, byte for byte', () => {
  const r = run(['Kyoto', '--days', '2', '--start-date', '2027-04-12', '--html', '-']);
  assert.equal(r.code, 0, r.err);
  const file = join(GOLDEN, 'cli-plan-kyoto.html');
  if (process.env.UPDATE_GOLDEN) writeFileSync(file, r.out.replace(/\r\n/g, '\n'));
  assert.equal(r.out.replace(/\r\n/g, '\n'), readFileSync(file, 'utf8').replace(/\r\n/g, '\n'));
});

test('--ics and --html can be written together; one may go to stdout; a write failure exits 1', () => {
  const trip = planTrip({ destinations: 'Kyoto', days: 2, startDate: '2027-04-12' });
  const r = run(['Kyoto', '--days', '2', '--start-date', '2027-04-12', '--ics', 'trip.ics', '--html', 'trip.html']);
  assert.equal(r.code, 0, r.err);
  assert.equal(r.files.get(join(r.io.cwd, 'trip.ics')), tripToIcs(trip));
  assert.equal(r.files.get(join(r.io.cwd, 'trip.html')), tripToHtml(trip));
  assert.match(r.err, /Wrote trip\.ics: 2 all-day events, \d+ bytes\.\nWrote trip\.html: printable HTML, 2 days, \d+ bytes\.\n$/);
  assert.match(r.out, /^# 2 days in Kyoto\n/);
  const mix = run(['Kyoto', '--days', '2', '--start-date', '2027-04-12', '--ics', 'trip.ics', '--html', '-']);
  assert.equal(mix.code, 0, mix.err);
  assert.ok(mix.out.startsWith('<!doctype html>'));
  assert.ok(mix.files.has(join(mix.io.cwd, 'trip.ics')));
  let err = '';
  const code = planMain(['Kyoto', '--days', '2', '--html', 'x.html'], {
    cwd: tmpdir(),
    out: () => {},
    err: (t) => (err += t),
    writeFile: () => {
      throw new Error('EACCES: permission denied');
    },
  });
  assert.equal(code, 1);
  assert.match(err, /cannot write x\.html: EACCES/);
});

// ---------- share links ----------

/** The token for `Kyoto --days 2 --start-date 2027-04-12`, made the way `--share` makes it. */
function kyotoToken(): string {
  return encodeShare(shareRequestFromTrip(planTrip({ destinations: 'Kyoto', days: 2, startDate: '2027-04-12' })));
}

test('--share prints only the share link, and its token rebuilds the same plan', () => {
  const r = run(['Kyoto', '--days', '2', '--start-date', '2027-04-12', '--share']);
  assert.equal(r.code, 0, r.err);
  assert.equal(r.err, '');
  const link = r.out.trimEnd();
  assert.equal(r.out, `${link}\n`, 'the link and one newline, nothing else');
  assert.ok(link.startsWith('https://tripcanvas-30u.pages.dev/view.html#t='), link);
  const token = shareTokenFromText(link);
  assert.ok(token);
  const decoded = decodeShare(token);
  assert.ok(decoded.ok);
  // The same request the plan was made from; defaults the planner would apply (2 travelers,
  // balanced pace) are not written into the link, so compare what the link carries.
  const request = shareRequestFromTrip(planTrip({ destinations: 'Kyoto', days: 2, startDate: '2027-04-12' }));
  assert.deepEqual(decoded.request.cities, request.cities);
  assert.equal(decoded.request.startDate, request.startDate);
  assert.equal(decoded.request.optimizeRoute, request.optimizeRoute);
  assert.equal(decoded.request.travelers, undefined, 'the default is left to the planner');
  // And the link is the one the view's decoder sees: a plan from the token is the same itinerary.
  const rebuilt = planTrip(planInputFromShare(decoded.request));
  assert.equal(tripToMarkdown(rebuilt), tripToMarkdown(planTrip({ destinations: 'Kyoto', days: 2, startDate: '2027-04-12' })));
});

test('--base moves the link to another host, with or without its trailing slash', () => {
  const a = run(['Kyoto', '--days', '2', '--share', '--base', 'http://localhost:4173']);
  assert.equal(a.code, 0, a.err);
  assert.match(a.out, /^http:\/\/localhost:4173\/view\.html#t=[A-Za-z0-9_-]+\n$/);
  const b = run(['Kyoto', '--days', '2', '--share', '--base=https://example.com/demo/']);
  assert.equal(b.code, 0, b.err);
  assert.match(b.out, /^https:\/\/example\.com\/demo\/view\.html#t=/);
  const c = run(['Kyoto', '--days', '2', '--share', '--base', 'ftp://example.com']);
  assert.equal(c.code, 2);
  assert.equal(c.out, '');
  assert.match(c.err, /--base must start with http:\/\/ or https:\/\//);
});

test('a snapshot fixture: the share link for two days in Kyoto, byte for byte', () => {
  const r = run(['Kyoto', '--days', '2', '--start-date', '2027-04-12', '--share']);
  assert.equal(r.code, 0, r.err);
  const file = join(GOLDEN, 'cli-plan-kyoto.share');
  if (process.env.UPDATE_GOLDEN) writeFileSync(file, r.out.replace(/\r\n/g, '\n'));
  // The golden is stored with LF; a Windows checkout may hand it back with CRLF.
  assert.equal(r.out.replace(/\r\n/g, '\n'), readFileSync(file, 'utf8').replace(/\r\n/g, '\n'));
});

test('--from-share rebuilds the plan from a token, a #t= fragment or a whole link', () => {
  const token = kyotoToken();
  const expected = `${tripToMarkdown(planTrip({ destinations: 'Kyoto', days: 2, startDate: '2027-04-12' }))}\n`;
  for (const value of [token, `#t=${token}`, `https://tripcanvas-30u.pages.dev/view.html#t=${token}`]) {
    const r = run(['--from-share', value]);
    assert.equal(r.code, 0, r.err);
    assert.equal(r.out, expected, `same Markdown from ${value.slice(0, 20)}…`);
    assert.equal(r.err, '');
  }
  const json = run(['--from-share', token, '--json']);
  assert.equal(json.code, 0, json.err);
  const trip = JSON.parse(json.out);
  assert.equal(trip.title, '2 days in Kyoto');
  assert.equal(trip.startDate, '2027-04-12');
  assert.deepEqual(trip.cities.map((c: { id: string }) => c.id), ['kyoto']);
});

test('--from-share writes files like any other plan, and can re-share under a new base', () => {
  const token = kyotoToken();
  const r = run(['--from-share', token, '--ics', 'shared.ics', '--share', '--base', 'https://example.com/']);
  assert.equal(r.code, 0, r.err);
  assert.ok(r.files.has(join(r.io.cwd, 'shared.ics')));
  assert.match(r.err, /^Wrote shared\.ics: 2 all-day events/);
  assert.match(r.out, /^https:\/\/example\.com\/view\.html#t=/);
  assert.equal(shareTokenFromText(r.out.trim()), token, 'the same trip gives the same token');
});

test('a damaged, cut-short or non-link --from-share exits 2 with a clear message and prints nothing', () => {
  const token = kyotoToken();
  const bad = [
    [token.slice(0, token.length - 8), /checksum|damaged|too short|not readable/],
    ['not a token', /characters that are not part of a share link/],
    ['https://tripcanvas-30u.pages.dev/view.html', /needs a share link with a #t= part/],
  ] as const;
  for (const [value, pattern] of bad) {
    const r = run(['--from-share', value]);
    assert.equal(r.code, 2, `${value.slice(0, 24)}: ${r.err}`);
    assert.equal(r.out, '');
    assert.match(r.err, pattern);
  }
});

test('--from-share takes no cities or planning flags, and --share takes no second stdout', () => {
  const token = kyotoToken();
  const cases: Array<[string[], RegExp]> = [
    [['Kyoto', '--from-share', token], /carries the cities already/],
    [['--from-share', token, '--days', '3'], /carries the trip already; leave out --days/],
    [['Kyoto', '--share', '--json'], /--share prints the link to stdout/],
    [['Kyoto', '--share', '--ics', '-'], /--share prints the link to stdout/],
    [['Kyoto', '--base', 'https://example.com'], /--base only applies to a share link/],
  ];
  for (const [args, pattern] of cases) {
    const r = run(args);
    assert.equal(r.code, 2, args.join(' '));
    assert.match(r.err, pattern, args.join(' '));
    assert.match(r.err, /Usage: tripcanvas-mcp plan/, 'usage follows the message');
  }
});

test('parsePlanArgs reads --share, --base and --from-share', () => {
  const shared = parsePlanArgs(['Kyoto', '--days', '2', '--share', '--base', 'https://example.com/x']);
  assert.ok(!('help' in shared));
  assert.equal(shared.share, true);
  assert.equal(shared.base, 'https://example.com/x/');
  const from = parsePlanArgs(['--from-share', 'abc', '--json']);
  assert.ok(!('help' in from));
  assert.equal(from.fromShare, 'abc');
  assert.equal(from.json, true);
  assert.equal(from.input.destinations, '', 'no cities are invented for a token');
  const both = parsePlanArgs(['--share', '--from-share', 'abc']);
  assert.ok(!('help' in both));
  assert.equal(both.share, true);
  assert.equal(both.fromShare, 'abc');
  assert.equal(both.input.destinations, '', 'the token is the request');
  assert.throws(() => parsePlanArgs(['--from-share']), /needs a value/);
});

test('a symlink at an output path is refused, so a write never lands outside where the user pointed', async () => {
  // Round 49: --ics / --csv / --html used writeFileSync directly, which follows a symbolic link.
  // In a shared or downloaded folder a planted link (out.ics -> ~/.zshrc) redirected the write.
  const { symlinkSync, lstatSync, rmSync } = await import('node:fs');
  const parent = mkdtempSync(join(tmpdir(), 'tripcanvas-link-'));
  const dir = join(parent, 'work');
  const { mkdirSync } = await import('node:fs');
  mkdirSync(dir);
  const victim = join(parent, 'victim.txt');
  writeFileSync(victim, 'keep me\n', 'utf8');
  try {
    let linked = true;
    try {
      symlinkSync(victim, join(dir, 'out.ics'), 'file');
    } catch (e) {
      linked = false; // Windows without developer mode cannot make symlinks: nothing to test there.
      const code = (e as NodeJS.ErrnoException).code;
      if (!['EPERM', 'EACCES', 'ENOTSUP', 'ENOSYS', 'UNKNOWN'].includes(String(code))) throw e;
    }
    if (linked) {
      let out = '';
      let err = '';
      // No writeFile override: the real default writer runs.
      const code = planMain(['Kyoto', '--days', '2', '--start-date', '2027-04-12', '--ics', 'out.ics'], { cwd: dir, out: (t) => (out += t), err: (t) => (err += t) });
      assert.equal(code, 1, err);
      assert.equal(out, '');
      assert.match(err, /^tripcanvas plan: cannot write out\.ics: ELOOP: refusing to write through a symbolic link/);
      assert.equal(readFileSync(victim, 'utf8'), 'keep me\n', 'the link target outside the folder is untouched');
      assert.ok(lstatSync(join(dir, 'out.ics')).isSymbolicLink(), 'the link itself is left as it was');
      assert.ok(!err.includes(parent), 'no absolute local path in the error');
    }
    // A directory in place of the file, and a path through a missing folder, are clean failures
    // that never print Node's own message (which carries the absolute path).
    mkdirSync(join(dir, 'sub'));
    for (const [target, want] of [
      ['sub', /cannot write sub: EISDIR: it is a directory/],
      ['no-such-folder/trip.ics', /cannot write no-such-folder\/trip\.ics: ENOENT: no such file or directory/],
      ['.', /cannot write \.: EISDIR: it is a directory/],
    ] as const) {
      let out = '';
      let err = '';
      const code = planMain(['Kyoto', '--days', '2', '--start-date', '2027-04-12', '--ics', target], { cwd: dir, out: (t) => (out += t), err: (t) => (err += t) });
      assert.equal(code, 1, `${target}: ${err}`);
      assert.equal(out, '');
      assert.match(err, want, target);
      assert.ok(!err.includes(parent), `no absolute local path in the error for ${target}: ${err}`);
    }
    // A regular existing file is still overwritten in place.
    writeFileSync(join(dir, 'trip.ics'), 'old', 'utf8');
    const ok = planMain(['Kyoto', '--days', '2', '--start-date', '2027-04-12', '--ics', 'trip.ics'], { cwd: dir, out: () => {}, err: () => {} });
    assert.equal(ok, 0);
    assert.match(readFileSync(join(dir, 'trip.ics'), 'utf8'), /^BEGIN:VCALENDAR/);
  } finally {
    rmSync(parent, { recursive: true, force: true });
  }
});
