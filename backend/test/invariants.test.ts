import assert from 'node:assert/strict';
import { test } from 'node:test';
import { allDestinations } from '../src/data.js';
import { planTrip } from '../src/engine/planner.js';
import { resolveDestination } from '../src/engine/search.js';
import type { Pace } from '../src/types.js';

const dests = allDestinations();
const paces: Pace[] = ['relaxed', 'balanced', 'packed'];

test('the full dataset is loaded', () => {
  // Grows over time; this catches a file silently failing to load.
  assert.ok(dests.length >= 48, `only ${dests.length} destinations loaded`);
  assert.equal(new Set(dests.map((d) => d.countryCode)).size > 30, true);
});

test('every id, name and alias resolves to its own city', () => {
  for (const d of dests) {
    for (const q of [d.id, d.name, ...(d.aliases ?? [])]) {
      assert.equal(resolveDestination(q, dests).match?.id, d.id, `'${q}' should resolve to ${d.id}`);
    }
  }
});

test('every city plans cleanly at every pace', () => {
  for (const d of dests) {
    for (const pace of paces) {
      const where = `${d.id}/${pace}`;
      const t = planTrip({ destinations: [d.id], days: d.idealDays, pace });
      assert.equal(t.days.length, d.idealDays, where);
      assert.ok(t.totals.stops > 0, `${where}: no stops`);

      const ids = t.days.flatMap((x) => x.stops.map((s) => s.poiId));
      assert.equal(new Set(ids).size, ids.length, `${where}: a sight is scheduled twice`);

      for (const day of t.days) {
        assert.ok(day.stops.filter((s) => s.start >= '18:00').length <= 2, `${where} day ${day.day}: too many evening stops`);
        day.stops.forEach((s, i) => {
          assert.ok(s.end > s.start, `${where} day ${day.day}: ${s.name} runs past midnight (${s.start}-${s.end})`);
          if (i > 0) assert.ok(s.start >= day.stops[i - 1].end, `${where} day ${day.day}: ${s.name} overlaps the previous stop`);
        });
      }

      const b = t.budget;
      assert.equal(b.total, Object.values(b.breakdown).reduce((a, x) => a + x, 0), `${where}: breakdown does not add up`);
      assert.ok(b.alternatives.budget < b.alternatives.mid && b.alternatives.mid < b.alternatives.luxury, `${where}: tiers not increasing`);
    }
  }
});

test('long multi-region trips stay consistent', () => {
  const t = planTrip({ destinations: ['Sydney', 'Tokyo', 'Paris', 'New York', 'Cape Town'], days: 20, travelers: 3 });
  assert.equal(t.totalDays, 20);
  assert.equal(t.cities[0].id, 'sydney');
  assert.equal(t.legs.length, 4);
  assert.ok(t.legs.every((l) => l.mode === 'flight'));
  assert.equal(t.days.filter((d) => d.travel).length, 4);
});
