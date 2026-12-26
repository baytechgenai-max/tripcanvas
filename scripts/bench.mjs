#!/usr/bin/env node
// Rough timing of the planning engine. Usage: node --import tsx scripts/bench.mjs
import { allDestinations } from '../backend/src/data.ts';
import { exportTrip } from '../backend/src/engine/export.ts';
import { planTrip } from '../backend/src/engine/planner.ts';
import { exploreDestinations } from '../backend/src/engine/search.ts';

const dests = allDestinations();
const time = (label, n, fn) => {
  for (let i = 0; i < Math.min(n, 100); i++) fn(i); // warm up
  const t0 = performance.now();
  for (let i = 0; i < n; i++) fn(i);
  const ms = (performance.now() - t0) / n;
  console.log(`${label.padEnd(34)} ${ms.toFixed(4)} ms`);
};

time('single city, ideal stay', 2000, (i) => {
  const d = dests[i % dests.length];
  planTrip({ destinations: [d.id], days: d.idealDays });
});
time('8 cities, 30 days, dated', 500, (i) =>
  planTrip({ destinations: [0, 1, 2, 3, 4, 5, 6, 7].map((k) => dests[(i * 7 + k * 5) % dests.length].id), days: 30, startDate: '2027-05-01' }),
);
time(`explore, ${dests.length} destinations ranked`, 2000, (i) => exploreDestinations({ month: 1 + (i % 12), interests: ['food', 'history'] }, dests));
// The largest trip the server accepts (MAX_CITIES = 12), at the longest length: the case that
// would notice an accidental quadratic in route ordering or day allocation.
time('12 cities, 60 days (max trip)', 200, () =>
  planTrip({
    destinations: ['Lisbon', 'Reykjavik', 'New York', 'Mexico City', 'Cusco', 'Rio de Janeiro', 'Cape Town', 'Dubai', 'Beijing', 'Sydney', 'Queenstown', 'Paris'],
    days: 60,
  }),
);
const trip = planTrip({ destinations: ['Tokyo', 'Kyoto'], days: 7, startDate: '2027-04-05' });
time('markdown export, 7 days', 2000, () => exportTrip(trip, 'markdown'));
time('ics export, 7 days', 2000, () => exportTrip(trip, 'ics'));
time('kml export, 7 days', 2000, () => exportTrip(trip, 'kml'));
time('gpx export, 7 days', 2000, () => exportTrip(trip, 'gpx'));
time('geojson export, 7 days', 2000, () => exportTrip(trip, 'geojson'));
time('csv export, 7 days', 2000, () => exportTrip(trip, 'csv'));
time('html export, 7 days', 2000, () => exportTrip(trip, 'html'));
