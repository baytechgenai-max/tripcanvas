import assert from 'node:assert/strict';
import { test } from 'node:test';
import { planTrip } from '../src/engine/planner.js';
import type { Destination } from '../src/types.js';

// A tiny synthetic city, so rare shapes can be exercised without touching the real dataset.
const city: Destination = {
  id: 'testville',
  name: 'Testville',
  country: 'Testland',
  countryCode: 'TT',
  region: 'europe',
  lat: 48,
  lon: 8,
  timezone: 'Europe/Berlin',
  currency: 'EUR',
  languages: ['Testish'],
  tagline: 'A city that only exists in tests.',
  tags: ['food', 'culture'],
  bestMonths: [5, 6, 7],
  climate: { avgHighC: Array(12).fill(20), rainyDays: Array(12).fill(5) },
  dailyCostUSD: {
    budget: { stay: 40, food: 20, transport: 5, activities: 5 },
    mid: { stay: 100, food: 40, transport: 10, activities: 20 },
    luxury: { stay: 300, food: 100, transport: 30, activities: 50 },
  },
  minDays: 1,
  idealDays: 2,
  pois: [
    { id: 'testville-club', name: 'Marathon Club', lat: 48.001, lon: 8.001, category: 'nightlife', durationHours: 5, costUSD: 20, bestTime: 'evening', tags: ['nightlife'], blurb: 'A club open past midnight for five hours.' },
    { id: 'testville-museum', name: 'Museum of Tests', lat: 48.002, lon: 8.002, category: 'museum', durationHours: 2, costUSD: 10, bestTime: 'morning', tags: ['culture'], closedDays: [1], blurb: 'Closed on Mondays.' },
    { id: 'testville-night-market', name: 'Night Market', lat: 48.003, lon: 8.003, category: 'market', durationHours: 1.5, costUSD: 5, bestTime: 'evening', tags: ['food', 'nightlife'], blurb: 'Street food after dark.' },
    { id: 'testville-park', name: 'Test Park', lat: 48.004, lon: 8.004, category: 'nature', durationHours: 1, costUSD: 0, bestTime: 'afternoon', tags: ['nature'], blurb: 'A small park.' },
  ],
  tips: ['Bring a notebook.', 'Everything here is fictional.'],
};

test('a long evening stop never runs past midnight', () => {
  const t = planTrip({ destinations: ['testville'], days: 1 }, [city]);
  const club = t.days[0].stops.find((s) => s.poiId === 'testville-club');
  assert.ok(club, 'the club should be planned');
  assert.ok(club.end <= '24:00', `ends at ${club.end}`);
  assert.ok(club.end > club.start || club.end === '23:59', `${club.start}-${club.end}`);
  assert.ok(club.start >= '18:00');
});

test('a Monday-closed sight is not planned on Monday', () => {
  // 2027-04-05 is a Monday.
  const t = planTrip({ destinations: ['testville'], days: 2, startDate: '2027-04-05' }, [city]);
  const monday = t.days[0].stops.map((s) => s.poiId);
  assert.ok(!monday.includes('testville-museum'), 'museum is closed on Monday');
});

test('a small city spreads its sights across days without repeats', () => {
  const t = planTrip({ destinations: ['testville'], days: 2 }, [city]);
  const ids = t.days.flatMap((d) => d.stops.map((s) => s.poiId));
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(t.days.every((d) => d.stops.length > 0), 'both days should have something');
  // With more days than sights, the extra day is marked open rather than left unexplained.
  const extra = planTrip({ destinations: ['testville'], days: 5 }, [city]);
  const empty = extra.days.filter((d) => !d.stops.length);
  assert.ok(empty.length > 0);
  assert.ok(empty.every((d) => d.note), 'an empty day always explains itself');
});

test('leap day and month boundaries parse or fall back cleanly', () => {
  const leap = planTrip({ destinations: ['testville'], days: 2, startDate: '2028-02-29' }, [city]);
  assert.equal(leap.days[0].date, '2028-02-29');
  assert.equal(leap.days[1].date, '2028-03-01');
  const invalid = planTrip({ destinations: ['testville'], days: 2, startDate: '2027-02-30' }, [city]);
  assert.equal(invalid.startDate, undefined);
  assert.equal(invalid.days[0].date, undefined);
});
