import assert from 'node:assert/strict';
import { test } from 'node:test';
import { exportTrip, tripToIcs, tripToMarkdown } from '../src/engine/export.js';
import { PlanError, planTrip } from '../src/engine/planner.js';

const trip = planTrip({ destinations: ['Tokyo', 'Kyoto'], days: 5, startDate: '2027-04-05' });

test('markdown export lists every day and stop', () => {
  const md = tripToMarkdown(trip);
  assert.ok(md.startsWith(`# ${trip.title}\n`));
  for (const d of trip.days) {
    assert.ok(md.includes(`### Day ${d.day} - ${d.city}`), `day ${d.day} missing`);
    for (const s of d.stops) assert.ok(md.includes(s.name), `${s.name} missing`);
  }
  assert.ok(md.includes('| Stay |'));
  assert.ok(md.includes('By city: Tokyo $'), 'a multi-city export lists the cost per city');
  assert.ok(md.includes('planning estimates'));
});

test('both exports mention the alternative on a leg that has one', () => {
  const rail = planTrip({ destinations: ['Madrid', 'Paris'], days: 6, travelMode: 'train', startDate: '2027-05-03' });
  const md = tripToMarkdown(rail);
  // There is no through train Madrid-Paris: the route changes in Barcelona, and both exports say so.
  assert.match(md, /_Train from Madrid via Barcelona: about [\d.]+ h, \$[\d,]+ per person \(flight would be [\d.]+ h, \$[\d,]+\)\._/);
  const ics = tripToIcs(rail).replace(/\r\n /g, ''); // unfold the 75-octet line folding
  assert.ok(ics.includes('Alternative: flight'), 'the calendar event should name the alternative');
  assert.ok(ics.includes('door to door via Barcelona'), 'the calendar event should name the change');
});

test('calendar export is well-formed iCalendar: one all-day event per day', () => {
  const ics = tripToIcs(trip);
  assert.ok(ics.endsWith('END:VCALENDAR\r\n'));
  const lines = ics.split('\r\n');
  assert.equal(lines[0], 'BEGIN:VCALENDAR');
  const count = (prefix: string): number => lines.filter((l) => l.startsWith(prefix)).length;
  assert.equal(count('BEGIN:VEVENT'), trip.days.length);
  assert.equal(count('END:VEVENT'), trip.days.length);
  assert.equal(count('UID:'), trip.days.length);
  assert.equal(new Set(lines.filter((l) => l.startsWith('UID:'))).size, trip.days.length, 'UIDs must be unique');
  assert.equal(count('DTSTART;VALUE=DATE:'), trip.days.length);
  assert.ok(!/^DTSTART:/m.test(ics), 'no clock-time events: the plan only knows days');
  assert.match(ics, /DTSTART;VALUE=DATE:20270405\r\n/);
  assert.match(ics, /DTEND;VALUE=DATE:20270406\r\n/);
  for (const l of lines) assert.ok(Buffer.byteLength(l) <= 75, `line too long: ${l}`);
  assert.ok(!/[^\r]\n/.test(ics), 'every line break must be CRLF');
});

test('iCalendar escapes commas, semicolons, backslashes and newlines', () => {
  const tricky = structuredClone(trip);
  tricky.title = 'A; B, C \\ D';
  tricky.days[0].title = 'Name, with; punctuation \\ and a break\nline';
  tricky.days[0].stops[0].name = 'Name, with; punctuation \\ and a break\nline';
  tricky.days[0].stops[0].blurb = 'Blurb, with; punctuation \\ and a break\nline';
  const ics = tripToIcs(tricky);
  const summary = ics.split('\r\n').find((l) => l.startsWith('SUMMARY:'))!;
  assert.equal(summary, `SUMMARY:${tricky.days[0].city}\\, day 1: Name\\, with\\; punctuation \\\\ and a break\\nline`);
  assert.ok(ics.includes('X-WR-CALNAME:A\\; B\\, C \\\\ D'));
  const unfolded = ics.replace(/\r\n /g, '');
  const desc = unfolded.split('\r\n').find((l) => l.startsWith('DESCRIPTION:'))!;
  assert.ok(desc.includes('Blurb\\, with\\; punctuation \\\\ and a break\\nline'), desc);
  // Escaped values must still fill the 75-byte line limit.
  for (const line of ics.split('\r\n')) assert.ok(Buffer.byteLength(line) <= 75, `line too long: ${line}`);
});

test('single ticket prices keep their cents in both exports', () => {
  const kyoto = planTrip({ destinations: ['Kyoto'], days: 2, startDate: '2027-04-12' });
  const md = tripToMarkdown(kyoto);
  assert.ok(md.includes('($3.50)'), 'a $3.50 ticket should not be rounded to $4');
  assert.ok(!/\(\$\d+\.\d\)/.test(md), 'prices should not show a single decimal');
  // Unfold the calendar first: a long description may be split across lines.
  const ics = tripToIcs(kyoto).replace(/\r\n /g, '');
  assert.ok(ics.includes('About $3.50 per person.'));
});

test('exportTrip picks file name and type, and needs dates for a calendar', () => {
  const md = exportTrip(trip, 'markdown');
  assert.equal(md.mimeType, 'text/markdown');
  assert.match(md.filename, /^[a-z0-9-]+\.md$/);
  const ics = exportTrip(trip, 'ics');
  assert.equal(ics.mimeType, 'text/calendar');
  assert.match(ics.filename, /^[a-z0-9-]+\.ics$/);
  assert.throws(() => exportTrip(planTrip({ destinations: ['Tokyo'], days: 2 }), 'ics'), PlanError);
});
