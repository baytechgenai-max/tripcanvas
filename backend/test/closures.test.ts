import assert from 'node:assert/strict';
import { test } from 'node:test';
import { allDestinations } from '../src/data.js';
import { planTrip } from '../src/engine/planner.js';

const dests = allDestinations();
// 2027-04-05 is a Monday; the seven dates cover every weekday as a first day.
const starts = ['2027-04-05', '2027-04-06', '2027-04-07', '2027-04-08', '2027-04-09', '2027-04-10', '2027-04-11'];
const weekday = (isoDate: string): number => new Date(`${isoDate}T00:00:00Z`).getUTCDay();

test('the dataset records closing days', () => {
  const n = dests.flatMap((d) => d.pois).filter((p) => p.closedDays?.length).length;
  assert.ok(n >= 50, `only ${n} sights have closedDays`);
  assert.equal(weekday('2027-04-05'), 1);
});

test('a sight planned on a day it is closed always carries a warning', () => {
  let scheduled = 0;
  let clashes = 0;
  for (const d of dests) {
    const closed = new Map(d.pois.filter((p) => p.closedDays).map((p) => [p.id, p.closedDays!]));
    if (!closed.size) continue;
    for (const startDate of starts) {
      const t = planTrip({ destinations: [d.id], days: d.idealDays, startDate });
      for (const day of t.days) {
        for (const s of day.stops) {
          const days = closed.get(s.poiId);
          if (!days) continue;
          scheduled++;
          if (!days.includes(weekday(day.date!))) continue;
          clashes++;
          assert.ok(
            t.warnings.some((w) => w.includes(s.name) && w.includes('closed')),
            `${d.id} from ${startDate}: ${s.name} is on a closed day without a warning`,
          );
        }
      }
    }
  }
  assert.ok(scheduled > 200, `only ${scheduled} visits to sights with closing days were planned`);
  // Reordering days should make clashes rare.
  assert.ok(clashes / scheduled < 0.05, `${clashes} of ${scheduled} visits fall on a closed day`);
});

test('without dates there are no closure warnings', () => {
  const t = planTrip({ destinations: ['Paris'], days: 5 });
  assert.ok(!t.warnings.some((w) => w.includes('usually closed')));
});

test('a Monday start in Paris keeps the Monday-closed museums off Monday', () => {
  const t = planTrip({ destinations: ['Paris'], days: 5, startDate: '2027-04-05' });
  const monday = t.days[0].stops.map((s) => s.poiId);
  for (const id of ['paris-musee-dorsay', 'paris-versailles', 'paris-marche-des-enfants-rouges']) {
    assert.ok(!monday.includes(id), `${id} is planned on Monday`);
  }
});
