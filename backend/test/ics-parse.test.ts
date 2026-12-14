import assert from 'node:assert/strict';
import { test } from 'node:test';
import ICAL from 'ical.js';
import { tripToIcs } from '../src/engine/export.js';
import { planTrip } from '../src/engine/planner.js';

const trip = planTrip({ destinations: ['Tokyo', 'Kyoto'], days: 5, startDate: '2027-04-05' });

test('an independent parser reads the whole calendar', () => {
  const tricky = structuredClone(trip);
  tricky.days[0].stops[0].name = 'Name, with; punctuation \\ and a break\nline';
  const component = new ICAL.Component(ICAL.parse(tripToIcs(tricky)));
  assert.equal(component.name, 'vcalendar');
  assert.equal(component.getFirstPropertyValue('x-wr-calname'), trip.title);

  const events = component.getAllSubcomponents('vevent').map((c) => new ICAL.Event(c));
  assert.equal(events.length, trip.totals.stops + trip.legs.length);

  const first = events.find((e) => e.summary.startsWith('Name'));
  assert.ok(first, 'the renamed stop should be found');
  assert.equal(first.summary, 'Name, with; punctuation \\ and a break\nline');
  assert.equal(first.startDate.hour, 9);
  assert.equal(first.startDate.minute, 0);
  assert.equal(first.startDate.isDate, false);

  const allDay = events.filter((e) => e.startDate.isDate);
  assert.equal(allDay.length, trip.legs.length, 'one all-day event per journey');
  for (const e of allDay) assert.match(e.summary, /^(Flight|Train|Drive):/);

  for (const e of events) {
    assert.ok(e.summary.length > 0);
    assert.ok(e.uid && e.uid.endsWith('@tripcanvas'));
    assert.ok(!e.uid.startsWith('-'), 'uid should start with the trip id');
  }
  // Every event starts on one of the trip days or the travel day after.
  const startDays = new Set(trip.days.map((d) => d.date));
  for (const e of events) {
    const iso = `${e.startDate.year}-${String(e.startDate.month).padStart(2, '0')}-${String(e.startDate.day).padStart(2, '0')}`;
    assert.ok(startDays.has(iso), `event on ${iso} is outside the trip`);
  }
});

test('the calendar parses with a demo trip and keeps location and geo', () => {
  const component = new ICAL.Component(ICAL.parse(tripToIcs(trip)));
  const events = component.getAllSubcomponents('vevent').map((c) => new ICAL.Event(c));
  const withGeo = events.filter((e) => e.component.getFirstProperty('geo'));
  assert.ok(withGeo.length >= trip.totals.stops - trip.legs.length);
  for (const e of withGeo) {
    // ical.js returns GEO as "lat,lon" even though the wire format uses a semicolon.
    const geo = String(e.component.getFirstPropertyValue('geo'));
    assert.match(geo, /^-?\d+(\.\d+)?[,;]-?\d+(\.\d+)?$/);
  }
});
