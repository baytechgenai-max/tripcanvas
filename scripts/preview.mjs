#!/usr/bin/env node
// Writes standalone preview pages (the built view plus sample data) for local visual checks.
// Usage: npm run build && node --import tsx scripts/preview.mjs [outDir]
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { allDestinations } from '../backend/src/data.ts';
import { compareTrips } from '../backend/src/engine/compare.ts';
import { planTrip } from '../backend/src/engine/planner.ts';
import { exploreDestinations } from '../backend/src/engine/search.ts';
import { suggestTrip } from '../backend/src/engine/suggest.ts';
import { themes } from './themes.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = resolve(process.argv[2] ?? join(root, '.preview'));
const html = readFileSync(join(root, 'frontend', 'dist', 'index.html'), 'utf8');

// Over budget, with one stop removed: the states the other samples never reach (the red
// "over budget" badge, the budget warning, the Undo button), so layout and a11y see them too.
const overBase = planTrip({ destinations: ['Paris', 'Rome'], days: 6, startDate: '2027-07-10', budgetUSD: 1200, travelers: 2 });
const over = planTrip({ ...overBase.request, excludePois: [overBase.days[0].stops[0].poiId] });
if (over.budget.fits !== false || !over.request.excludePois.length) throw new Error('the "over" sample must be over budget with a removed stop');

const samples = {
  trip: planTrip({
    destinations: ['Tokyo', 'Kyoto', 'Osaka'],
    days: 8,
    startDate: '2027-04-05',
    interests: ['food'],
    budgetUSD: 4000,
  }),
  // Pinned stops as must-see (round 48): two pressed toggles and two Must-see chips, so the
  // layout, a11y and forced-colours checks cover the pinned state at every width.
  pinned: planTrip({
    destinations: ['Tokyo', 'Kyoto', 'Osaka'],
    days: 8,
    startDate: '2027-04-05',
    interests: ['food'],
    budgetUSD: 4000,
    mustSee: ['Senso-ji Temple', 'Fushimi Inari Taisha'],
  }),
  explore: exploreDestinations({ month: 10, interests: ['food', 'history'], limit: 6 }, allDestinations()),
  // Suggest cards: a budget fit, top sights and a plan button on each destination.
  suggest: suggestTrip({ month: 4, days: 7, travellers: 2, budget: 2500, interests: ['food'] }, allDestinations()),
  // Two trips side by side: the compare table, with a must-see sight on each side.
  compare: compareTrips(
    { destinations: ['Tokyo', 'Kyoto'], days: 6, startDate: '2027-04-12', interests: ['food'], mustSee: ['Fushimi Inari Taisha'] },
    { destinations: ['Lisbon', 'Porto'], days: 5, month: 5, travellers: 3, budgetUSD: 2500, mustSee: ['Belem Tower'] },
  ),
  // A long world trip: long title, many cities, all three transport modes.
  world: planTrip({
    destinations: ['Lisbon', 'Reykjavik', 'New York', 'Mexico City', 'Cusco', 'Rio de Janeiro', 'Cape Town', 'Dubai', 'Beijing', 'Sydney', 'Queenstown', 'Paris'],
    days: 40,
    startDate: '2027-02-01',
    optimizeRoute: false,
  }),
  over,
  // Trains that change: Edinburgh -> Amsterdam via London, Paris -> Madrid via Barcelona, so the
  // longest journey text ("Train from Edinburgh via London · 9.7 h · ...") is in every check.
  rail: planTrip({ destinations: ['Edinburgh', 'Amsterdam', 'Paris', 'Madrid'], days: 10, startDate: '2027-05-03', optimizeRoute: false, travelMode: 'train' }),
  // Long destination names on a 20-day trip with a large luxury budget: the longest title, city
  // strip and budget switch labels a real request makes, so narrow-frame overflow is checked.
  long: planTrip({
    destinations: ['Bandar Seri Begawan', 'Antigua Guatemala', 'Washington, D.C.', 'Ho Chi Minh City', 'Luxembourg City', 'Rio de Janeiro'],
    days: 20,
    startDate: '2027-07-01',
    travelers: 6,
    style: 'luxury',
    interests: ['food', 'history'],
  }),
  // The empty states: an explore filter that matches nothing, and a suggest query whose region and
  // interest leave no destination (each still returns its note, which the view shows).
  nothing: exploreDestinations({ month: 1, interests: ['nightlife', 'wellness'], maxDailyUSD: 1, limit: 6 }, allDestinations()),
  none: suggestTrip({ month: 4, days: 7, region: 'Oceania', interests: ['luxury'] }, allDestinations()),
};
if (!samples.rail.legs.some((l) => l.via?.length)) throw new Error('the "rail" sample must have a train that changes');
if (samples.pinned.days.flatMap((d) => d.stops).filter((st) => st.mustSee).length !== 2) throw new Error('the "pinned" sample must have two must-see stops');
if (!samples.long.title.includes('Bandar Seri Begawan') || samples.long.totalDays !== 20) throw new Error('the "long" sample must be a 20-day trip with long city names');
if (samples.nothing.results.length) throw new Error('the "nothing" sample must have no explore results');
if (samples.none.destinations.length) throw new Error('the "none" sample must have no suggest destinations');

mkdirSync(out, { recursive: true });
const at = html.lastIndexOf('</body>');
// The view resolves its layout from ?theme=, localStorage, a meta tag, or window.TRIPCANVAS_UI_THEME.
// Previews are opened from file:// where storage is unavailable, so the variant pages set the hook;
// opening any page with ?theme=<id> overrides everything for screenshots and manual checks.
// The list of layouts lives in scripts/themes.mjs so every browser check covers the same set.
for (const [name, data] of Object.entries(samples)) {
  const json = JSON.stringify(data).replace(/</g, '\\u003c');
  for (const theme of themes) {
    // The hook is a classic inline script, so it runs before the view's (deferred) module script.
    const hook = theme.hook ? `<script>${theme.hook}</script>` : '';
    const inject = `${hook}<script>window.addEventListener('load', () => window.tripcanvas.render(${json}));</script>`;
    const file = join(out, `${name}${theme.suffix}.html`);
    writeFileSync(file, html.slice(0, at) + inject + html.slice(at));
    // The non-default URL carries the query as well: ?theme= beats any remembered picker choice.
    console.log(`${pathToFileURL(file).href}${theme.query}  [${theme.id}]`);
  }
}
// The view before any tool result: the shell's placeholder, which every layout shares.
const empty = join(out, 'empty.html');
writeFileSync(empty, html);
console.log(`${pathToFileURL(empty).href}  [placeholder]`);
