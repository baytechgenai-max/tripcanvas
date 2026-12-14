import assert from 'node:assert/strict';
import { test } from 'node:test';
import { allDestinations } from '../src/data.js';
import { planTrip } from '../src/engine/planner.js';
import type { Destination, Poi, Trip } from '../src/types.js';

// Edge cases found in the 2026-12-11 engine pass. Synthetic cities keep each shape exact.

const dests = allDestinations();

function town(id: string, pois: Array<Partial<Poi> & { id: string }>, at = { lat: 48, lon: 8 }): Destination {
  return {
    id,
    name: id[0].toUpperCase() + id.slice(1),
    country: 'Testland',
    countryCode: 'TT',
    region: 'europe',
    lat: at.lat,
    lon: at.lon,
    timezone: 'Europe/Berlin',
    currency: 'EUR',
    languages: ['Testish'],
    tagline: 'A city that only exists in tests.',
    tags: ['culture'],
    bestMonths: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
    climate: { avgHighC: Array(12).fill(20), rainyDays: Array(12).fill(5) },
    dailyCostUSD: {
      budget: { stay: 40, food: 20, transport: 5, activities: 5 },
      mid: { stay: 100, food: 40, transport: 10, activities: 20 },
      luxury: { stay: 300, food: 100, transport: 30, activities: 50 },
    },
    minDays: 1,
    idealDays: 2,
    pois: pois.map((p, i) => ({
      name: p.id,
      lat: at.lat + 0.001 * (i + 1),
      lon: at.lon,
      category: 'landmark',
      durationHours: 2,
      costUSD: 10,
      bestTime: 'any',
      tags: ['culture'],
      blurb: 'A test sight.',
      ...p,
    })) as Poi[],
    tips: ['Bring a notebook.', 'Everything here is fictional.'],
  };
}

/** Every stop ends after it starts, by midnight, and after the previous stop. */
function assertClockSane(t: Trip, where: string): void {
  for (const day of t.days) {
    day.stops.forEach((s, i) => {
      assert.ok(s.end > s.start, `${where} day ${day.day}: ${s.name} ${s.start}-${s.end}`);
      assert.ok(s.end <= '23:55', `${where} day ${day.day}: ${s.name} ends ${s.end}`);
      if (i > 0) assert.ok(s.start >= day.stops[i - 1].end, `${where} day ${day.day}: ${s.name} at ${s.start} overlaps ${day.stops[i - 1].name} (ends ${day.stops[i - 1].end})`);
    });
  }
}

test('no train is offered across the Korea Strait, the Yellow Sea or the Taiwan Strait', () => {
  for (const pair of [['Seoul', 'Tokyo'], ['Busan', 'Osaka'], ['Seoul', 'Beijing'], ['Taipei', 'Shanghai'], ['Shanghai', 'Osaka']]) {
    for (const travelMode of ['auto', 'train'] as const) {
      const t = planTrip({ destinations: pair, days: 6, travelMode });
      const leg = t.legs[0];
      assert.equal(leg.mode, 'flight', `${pair.join('-')} (${travelMode}) went by ${leg.mode}`);
      assert.equal(leg.alternatives, undefined, `${pair.join('-')} (${travelMode}) offers a train alternative`);
      if (travelMode === 'train') assert.ok(t.warnings.some((w) => w.startsWith('No practical train')), `${pair.join('-')}: no warning that the leg flies`);
    }
  }
  // Rail that does exist is untouched: the Channel Tunnel, Japan, Korea and China domestic.
  assert.equal(planTrip({ destinations: ['London', 'Paris'], days: 6 }).legs[0].mode, 'train');
  assert.equal(planTrip({ destinations: ['Seoul', 'Busan'], days: 6 }).legs[0].mode, 'train');
  assert.equal(planTrip({ destinations: ['Beijing', 'Shanghai'], days: 6 }).legs[0].mode, 'train');
  const rail = planTrip({ destinations: ['Tokyo', 'Kyoto'], days: 5, travelMode: 'train' });
  assert.ok(!rail.warnings.some((w) => w.startsWith('No practical train')), 'an all-rail trip carries no flight warning');
});

test('a long evening stop after a full day never overlaps the stop before it', () => {
  const full = town('full', [
    { id: 'full-m1', durationHours: 3, bestTime: 'morning' },
    { id: 'full-m2', durationHours: 3, bestTime: 'afternoon' },
    { id: 'full-m3', durationHours: 3 },
    { id: 'full-club', durationHours: 5.5, bestTime: 'evening', category: 'nightlife' },
  ]);
  const away = town('away', [{ id: 'away-a' }, { id: 'away-b' }], { lat: 49.5, lon: 8 });
  for (const pace of ['relaxed', 'balanced', 'packed'] as const) {
    const one = planTrip({ destinations: ['full'], days: 1, pace }, [full]);
    assertClockSane(one, `full/${pace}`);
    const arriving = planTrip({ destinations: ['away', 'full'], days: 2, pace, optimizeRoute: false }, [away, full]);
    assertClockSane(arriving, `arrival/${pace}`);
    for (const t of [one, arriving]) {
      // The club is either planned or named in a warning, never lost silently.
      const planned = t.days.some((d) => d.stops.some((s) => s.poiId === 'full-club'));
      const warned = t.warnings.some((w) => w.startsWith('full-club did not fit'));
      if (planned) assert.ok(!warned);
      else assert.ok(warned || pace === 'relaxed', `${pace}: club neither planned nor reported`);
    }
  }
  // On a packed day the evening slot is gone: the club is reported, not squeezed over m2.
  const packed = planTrip({ destinations: ['full'], days: 1, pace: 'packed' }, [full]);
  assert.ok(packed.warnings.some((w) => w.includes('would run past midnight')), packed.warnings.join(' / '));
  assert.equal(packed.days[0].costUSD, packed.days[0].stops.reduce((n, s) => n + s.costUSD, 0), 'a dropped stop is not charged');
});

test('a fixed start late in the evening stays inside the day and after earlier stops', () => {
  const late = town('late', [
    { id: 'late-trek', startTime: '22:30', durationHours: 3 },
    { id: 'late-a', durationHours: 3 },
    { id: 'late-b', durationHours: 3 },
    { id: 'late-show', startTime: '23:00', durationHours: 2, bestTime: 'evening', category: 'nightlife' },
  ]);
  for (const pace of ['relaxed', 'balanced', 'packed'] as const) {
    for (const days of [1, 2]) assertClockSane(planTrip({ destinations: ['late'], days, pace }, [late]), `late/${pace}/${days}d`);
  }
});

test('an arrival day never starts a stop before the train or plane gets in', () => {
  const long = town('long', [{ id: 'long-l1', durationHours: 8 }, { id: 'long-eve', durationHours: 7, bestTime: 'evening' }], { lat: 52, lon: 8 });
  const away = town('away', [{ id: 'away-a' }, { id: 'away-b' }], { lat: 40, lon: 8 });
  const t = planTrip({ destinations: ['away', 'long'], days: 2, optimizeRoute: false }, [away, long]);
  const arrival = t.days[1];
  assert.ok(arrival.travel, 'day 2 is the arrival day');
  assert.ok(arrival.stops.length > 0, 'the 7-hour evening sight should still fit after the arrival');
  // Arrival days start an hour after the journey (which leaves at 08:00), between 09:00 and 16:00.
  const startHour = Math.min(16, Math.max(9, 9 + t.legs[0].hours));
  const earliest = `${String(Math.floor(startHour)).padStart(2, '0')}:${String(Math.floor((startHour % 1) * 60)).padStart(2, '0')}`;
  for (const s of arrival.stops) assert.ok(s.start >= earliest, `${s.name} starts at ${s.start}, before the arrival at ${earliest}`);
  assertClockSane(t, 'arrival');
});

test('a sight closed on six weekdays is still planned once, with a warning when it cannot move', () => {
  const shut = town('shut', [
    { id: 'shut-rare', closedDays: [0, 1, 2, 3, 4, 5] },
    { id: 'shut-open' },
    { id: 'shut-open2' },
  ]);
  // 2027-04-05 is a Monday; the only open day is Saturday.
  const t = planTrip({ destinations: ['shut'], days: 1, startDate: '2027-04-05' }, [shut]);
  const ids = t.days.flatMap((d) => d.stops.map((s) => s.poiId));
  assert.equal(ids.filter((x) => x === 'shut-rare').length, 1);
  assert.ok(t.warnings.some((w) => w.startsWith('shut-rare is usually closed on Mondays')));
  // Six days from Monday reach Saturday: the sight lands there with no warning.
  const week = planTrip({ destinations: ['shut'], days: 6, startDate: '2027-04-05' }, [shut]);
  const day = week.days.find((d) => d.stops.some((s) => s.poiId === 'shut-rare'));
  assert.equal(day?.date, '2027-04-10');
  assert.ok(!week.warnings.some((w) => w.includes('usually closed')), week.warnings.join(' / '));
});

test('one-day trips in every city keep the clock sane at every pace, dated or not', () => {
  for (const d of dests) {
    for (const pace of ['relaxed', 'balanced', 'packed'] as const) {
      for (const startDate of [undefined, '2027-04-05', '2027-04-11']) {
        const t = planTrip({ destinations: [d.id], days: 1, pace, startDate });
        const where = `${d.id}/${pace}/${startDate ?? 'undated'}`;
        assert.equal(t.days.length, 1, where);
        assert.equal(t.totalDays, 1, where);
        assert.ok(t.days[0].stops.length > 0, `${where}: nothing planned`);
        assert.equal(t.legs.length, 0, where);
        assert.equal(t.budget.breakdown.intercity, 0, where);
        // One day means no night in a hotel.
        assert.equal(t.budget.breakdown.stay, 0, where);
        assertClockSane(t, where);
      }
    }
  }
});

test('the longest single-city stay is consistent', () => {
  const t = planTrip({ destinations: ['Tokyo'], days: 60 });
  assert.equal(t.totalDays, 60);
  assert.equal(t.days.length, 60);
  assert.ok(t.warnings.some((w) => w.includes('nothing booked')));
  assert.ok(t.days.filter((d) => !d.stops.length).every((d) => d.note));
  assertClockSane(t, 'tokyo/60');
});

test('NaN numbers read as not given instead of leaking into the plan', () => {
  const days = planTrip({ destinations: ['Tokyo'], days: Number.NaN });
  assert.equal(days.totalDays, dests.find((d) => d.id === 'tokyo')!.idealDays);
  assert.ok(days.warnings.some((w) => w.includes('uses the recommended stay per city')), days.warnings.join(' / '));
  const people = planTrip({ destinations: ['Tokyo'], travelers: Number.NaN });
  assert.equal(people.travelers, 2);
  assert.ok(Number.isFinite(people.budget.total));
  const perCity = planTrip({ destinations: [{ query: 'Tokyo', days: Number.NaN }], days: 3 });
  assert.equal(perCity.totalDays, 3);
  assert.ok(!JSON.stringify(perCity).includes('NaN'));
});
