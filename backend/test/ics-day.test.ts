// Calendar export (.ics): one all-day event per day, dated from the trip's start date, titled
// "City, day N: theme", with that day's plan (times, sights, costs, travel, notes) in the
// description, stable UIDs and RFC 5545 line endings/folding/escaping. No clock times: the plan
// knows days, so every VEVENT is an all-day DATE event.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import ICAL from 'ical.js';
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { createServer } from '../src/server.js';
import { exportTrip, tripToIcs } from '../src/engine/export.js';
import { planTrip } from '../src/engine/planner.js';
import { mapsTrip } from './maps-fixture.js';

const unfold = (ics: string): string => ics.replace(/\r\n /g, '');
const events = (ics: string) => new ICAL.Component(ICAL.parse(ics)).getAllSubcomponents('vevent').map((c) => new ICAL.Event(c));

test('one all-day event per day, dated from the start date, with a "City, day N: theme" title', () => {
  const ics = tripToIcs(mapsTrip);
  const evs = events(ics);
  assert.equal(evs.length, mapsTrip.days.length);
  const dates = ['2027-05-10', '2027-05-11', '2027-05-12', '2027-05-13', '2027-05-14'];
  mapsTrip.days.forEach((d, i) => {
    const e = evs[i];
    assert.equal(e.uid, `fixture-lisbon-madrid-paris-day-${d.day}@tripcanvas`);
    assert.equal(e.summary, `${d.city}, day ${d.day}: ${d.title}`);
    assert.equal(e.startDate.isDate, true, 'all-day, not a clock time');
    assert.equal(e.endDate.isDate, true);
    assert.equal(e.startDate.toString(), dates[i]);
    assert.equal(e.component.getFirstPropertyValue('location'), d.city);
  });
  // Raw wire format: DATE values, no timed DTSTART/DTEND, CRLF only, 75-octet lines.
  assert.equal(new Set(ics.split('\r\n').filter((l) => l.startsWith('DTSTART;VALUE=DATE:'))).size, 5);
  assert.ok(!/^DTSTART[;:](?!VALUE=DATE)/m.test(ics));
  assert.ok(!/^DTEND[;:](?!VALUE=DATE)/m.test(ics));
  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n'));
  assert.ok(ics.endsWith('END:VCALENDAR\r\n'));
  assert.ok(!/[^\r]\n/.test(ics) && !/\r(?!\n)/.test(ics), 'CRLF everywhere');
  for (const line of ics.split('\r\n')) assert.ok(Buffer.byteLength(line) <= 75, `too long: ${line}`);
});

test("the day's description lists its sights with the plan's times and costs, travel and notes", () => {
  const ics = unfold(tripToIcs(mapsTrip));
  const evs = events(ics);
  const d1 = String(evs[0].component.getFirstPropertyValue('description'));
  assert.ok(d1.includes('09:00-10:30 Belem Tower'), d1);
  assert.ok(d1.includes('19:30-21:30 Tasca "Zé" & Sons <fado>'), d1);
  assert.ok(d1.includes('About $8 per person.'), d1);
  assert.ok(d1.includes('Free.'), d1);
  const d2 = String(evs[1].component.getFirstPropertyValue('description'));
  assert.ok(d2.includes('Train: Lisbon to Madrid'), d2);
  assert.ok(d2.includes('door to door via Badajoz'), d2);
  assert.ok(d2.includes('Estimate only: no ticket is booked.'), d2);
  assert.ok(d2.includes('Travel day: ease in with one sight.'), d2);
  assert.ok(d2.includes('17:00-19:00 Retiro Park'), d2);
  const d4 = String(evs[3].component.getFirstPropertyValue('description'));
  assert.ok(d4.includes('Flight: Madrid to Paris'), d4);
  const d5 = String(evs[4].component.getFirstPropertyValue('description'));
  assert.ok(d5.includes('09:00-12:00 Louvre Museum'), d5);
  assert.ok(d5.includes('About $22 per person.'), d5);
});

test('dates fall back to the trip start date when a day has no date of its own', () => {
  const t = structuredClone(mapsTrip);
  for (const d of t.days) delete d.date;
  const evs = events(tripToIcs(t));
  assert.deepEqual(evs.map((e) => e.startDate.toString()), ['2027-05-10', '2027-05-11', '2027-05-12', '2027-05-13', '2027-05-14']);
  // Year boundary and leap day roll over correctly.
  const start = structuredClone(t);
  start.startDate = '2027-12-30';
  start.days = start.days.slice(0, 4).map((d, i) => ({ ...d, day: i + 1 }));
  delete start.days[3].date;
  const rolled = events(tripToIcs(start));
  assert.deepEqual(rolled.map((e) => e.startDate.toString()), ['2027-12-30', '2027-12-31', '2028-01-01', '2028-01-02']);
  const leap = structuredClone(start);
  leap.startDate = '2028-02-28';
  assert.deepEqual(events(tripToIcs(leap)).map((e) => e.startDate.toString()), ['2028-02-28', '2028-02-29', '2028-03-01', '2028-03-02']);
});

test('UIDs are unique, stable across exports and carry the trip id; no clock is read', () => {
  const a = tripToIcs(mapsTrip);
  const b = tripToIcs(structuredClone(mapsTrip));
  assert.equal(a, b);
  const uids = a.split('\r\n').filter((l) => l.startsWith('UID:'));
  assert.equal(new Set(uids).size, mapsTrip.days.length);
  for (const u of uids) assert.match(u, /^UID:fixture-lisbon-madrid-paris-day-[1-9]\d*@tripcanvas$/);
  // Every event's UID is the trip id, the day number and the fixed domain suffix.
  for (const [i, d] of mapsTrip.days.entries()) assert.equal(events(a)[i].uid, `${mapsTrip.id}-day-${d.day}@tripcanvas`);
});

test('escaping: commas, semicolons, backslashes and newlines in titles and descriptions', () => {
  const t = structuredClone(mapsTrip);
  t.days[0].title = 'A; B, C \\ D\nE';
  t.days[0].stops[0].name = 'Stop, with; marks \\ and\nbreak';
  const ics = tripToIcs(t);
  const raw = unfold(ics).split('\r\n');
  const summary = raw.find((l) => l.startsWith('SUMMARY:Lisbon, day 1:')) ?? raw.find((l) => l.startsWith('SUMMARY:'));
  assert.ok(summary, 'summary present');
  // The folded summary, unfolded: punctuation escaped, newline as \n, nothing raw.
  const full = unfold(ics);
  assert.ok(full.includes('SUMMARY:Lisbon\\, day 1: A\\; B\\, C \\\\ D\\nE'), full.slice(0, 600));
  assert.ok(full.includes('Stop\\, with\\; marks \\\\ and\\nbreak'), 'stop name escaped in the description');
  for (const line of ics.split('\r\n')) assert.ok(Buffer.byteLength(line) <= 75);
  // An independent parser reads the escaped title back unchanged.
  const ev = events(ics)[0];
  assert.equal(ev.summary, 'Lisbon, day 1: A; B, C \\ D\nE');
});

test('tool: export_trip format=ics returns the calendar in the tool result and structuredContent', async () => {
  const server = createServer();
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'ics-day-test', version: '0' });
  await Promise.all([server.connect(a), client.connect(b)]);
  try {
    const list = await client.listTools();
    const tool = list.tools.find((x) => x.name === 'export_trip')!;
    assert.ok((tool.inputSchema.properties as Record<string, { enum?: string[] }>).format.enum!.includes('ics'));
    const res = await client.callTool({ name: 'export_trip', arguments: { destinations: ['Rome'], days: 3, startDate: '2027-05-03', format: 'ics' } });
    assert.ok(!res.isError);
    const sc = res.structuredContent as { format: string; filename: string; mimeType: string; text: string };
    const textBlock = (res.content as Array<{ type: string; text?: string }>).find((c) => c.type === 'text')!;
    assert.equal(sc.format, 'ics');
    assert.equal(sc.mimeType, 'text/calendar');
    assert.match(sc.filename, /^[a-z0-9-]+\.ics$/);
    assert.equal(textBlock.text, sc.text);
    assert.equal(sc.text, exportTrip(planTrip({ destinations: ['Rome'], days: 3, startDate: '2027-05-03' }), 'ics').text);
    const evs = events(sc.text);
    assert.equal(evs.length, 3);
    for (const [i, e] of evs.entries()) {
      assert.equal(e.startDate.isDate, true);
      assert.ok(e.summary.startsWith(`Rome, day ${i + 1}: `), e.summary);
      assert.match(e.uid, /^[a-z0-9-]+-day-\d+@tripcanvas$/);
      assert.ok(evs.filter((x) => x.uid === e.uid).length === 1);
    }
  } finally {
    await client.close();
  }
});
