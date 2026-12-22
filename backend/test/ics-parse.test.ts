import assert from 'node:assert/strict';
import { test } from 'node:test';
import ICAL from 'ical.js';
import { tripToIcs } from '../src/engine/export.js';
import { planTrip } from '../src/engine/planner.js';

const trip = planTrip({ destinations: ['Tokyo', 'Kyoto'], days: 5, startDate: '2027-04-05' });

test('an independent parser reads the whole calendar: one all-day event per day', () => {
  const tricky = structuredClone(trip);
  tricky.days[0].title = 'Name, with; punctuation \\ and a break\nline';
  tricky.days[0].stops[0].name = 'Name, with; punctuation \\ and a break\nline';
  tricky.days[0].stops[0].blurb = 'Blurb, with; punctuation \\ and a break\nline';
  const component = new ICAL.Component(ICAL.parse(tripToIcs(tricky)));
  assert.equal(component.name, 'vcalendar');
  assert.equal(component.getFirstPropertyValue('x-wr-calname'), trip.title);

  const events = component.getAllSubcomponents('vevent').map((c) => new ICAL.Event(c));
  assert.equal(events.length, trip.days.length);

  const first = events[0];
  assert.equal(first.summary, `${tricky.days[0].city}, day 1: Name, with; punctuation \\ and a break\nline`);
  assert.equal(first.startDate.isDate, true);
  assert.equal(first.startDate.year, 2027);
  assert.equal(first.startDate.month, 4);
  assert.equal(first.startDate.day, 5);
  assert.equal(first.location, tricky.days[0].city);
  const desc = String(first.component.getFirstPropertyValue('description'));
  assert.ok(desc.includes('Blurb, with; punctuation \\ and a break\nline'), desc);
  assert.ok(desc.includes(`${tricky.days[0].stops[0].start}-${tricky.days[0].stops[0].end} `), desc);

  for (const e of events) {
    assert.ok(e.summary.length > 0);
    assert.equal(e.startDate.isDate, true, 'all-day: no clock times invented');
    assert.ok(e.uid && e.uid.endsWith('@tripcanvas'));
    assert.ok(!e.uid.startsWith('-'), 'uid should start with the trip id');
  }
  // Each day's event falls on that day's date, one after another from the start date.
  for (const [i, d] of trip.days.entries()) {
    const e = events[i];
    const iso = `${e.startDate.year}-${String(e.startDate.month).padStart(2, '0')}-${String(e.startDate.day).padStart(2, '0')}`;
    assert.equal(iso, d.date);
    assert.equal(e.endDate.year, e.startDate.year);
    assert.equal(e.uid, `${trip.id}-day-${d.day}@tripcanvas`);
  }
});

test('the calendar is identical on a second export and carries the journey in the day description', () => {
  const a = tripToIcs(trip);
  const b = tripToIcs(trip);
  assert.equal(a, b, 'stable UIDs and no clock reads');
  const component = new ICAL.Component(ICAL.parse(a));
  const events = component.getAllSubcomponents('vevent').map((c) => new ICAL.Event(c));
  const travel = trip.days.find((d) => d.travel)!;
  const ev = events.find((e) => e.uid === `${trip.id}-day-${travel.day}@tripcanvas`)!;
  const desc = String(ev.component.getFirstPropertyValue('description'));
  assert.ok(desc.includes(`${travel.travel!.mode === 'train' ? 'Train' : travel.travel!.mode === 'flight' ? 'Flight' : 'Drive'}: ${travel.travel!.from} to ${travel.travel!.to}`), desc);
  assert.ok(desc.includes('Estimate only: no ticket is booked.'), desc);
});
