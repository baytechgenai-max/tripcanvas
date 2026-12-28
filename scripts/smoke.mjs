#!/usr/bin/env node
// End-to-end smoke test: spawns the built server and speaks raw MCP JSON-RPC over stdio.
// Usage: npm run build && node scripts/smoke.mjs
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const child = spawn(process.execPath, [join(root, 'backend', 'dist', 'index.js')], { stdio: ['pipe', 'pipe', 'inherit'] });

let buf = '';
let nextId = 1;
const pending = new Map();

child.stdout.on('data', (chunk) => {
  buf += chunk;
  let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i).trim();
    buf = buf.slice(i + 1);
    if (!line) continue;
    const msg = JSON.parse(line);
    const p = pending.get(msg.id);
    if (!p) continue;
    pending.delete(msg.id);
    if (msg.error) p.reject(new Error(JSON.stringify(msg.error)));
    else p.resolve(msg.result);
  }
});

const send = (m) => child.stdin.write(`${JSON.stringify(m)}\n`);
const request = (method, params) =>
  new Promise((res, rej) => {
    const id = nextId++;
    const timer = setTimeout(() => rej(new Error(`timeout waiting for ${method}`)), 10_000);
    pending.set(id, {
      resolve: (v) => {
        clearTimeout(timer);
        res(v);
      },
      reject: (e) => {
        clearTimeout(timer);
        rej(e);
      },
    });
    send({ jsonrpc: '2.0', id, method, params });
  });

const VIEW = 'ui://tripcanvas/view.html';

try {
  const init = await request('initialize', {
    protocolVersion: '2025-06-18',
    capabilities: {},
    clientInfo: { name: 'tripcanvas-smoke', version: '0.0.0' },
  });
  console.log(`initialize: ${init.serverInfo.name} ${init.serverInfo.version}, protocol ${init.protocolVersion}`);
  send({ jsonrpc: '2.0', method: 'notifications/initialized' });

  const { tools } = await request('tools/list', {});
  const names = tools.map((t) => t.name).sort();
  console.log(`tools: ${names.join(', ')}`);
  assert.deepEqual(names, ['best_months', 'budget_breakdown', 'check_trip', 'collection', 'compare_destinations', 'compare_trips', 'day_plan', 'day_trips', 'explore_destinations', 'export_trip', 'find_sight', 'fit_budget', 'get_destination', 'import_trip', 'nearby_sights', 'optimize_order', 'packing_list', 'phrasebook', 'plan_gaps', 'plan_trip', 'rail_options', 'split_costs', 'starter_itineraries', 'suggest_trip', 'walking_tour']);
  for (const name of ['plan_trip', 'explore_destinations', 'suggest_trip', 'compare_trips']) {
    const tool = tools.find((t) => t.name === name);
    assert.equal(tool._meta?.ui?.resourceUri, VIEW, `${name} must point at the view`);
  }
  for (const name of ['best_months', 'budget_breakdown', 'check_trip', 'collection', 'compare_destinations', 'compare_trips', 'day_plan', 'day_trips', 'explore_destinations', 'export_trip', 'find_sight', 'fit_budget', 'import_trip', 'nearby_sights', 'optimize_order', 'packing_list', 'phrasebook', 'plan_gaps', 'plan_trip', 'rail_options', 'split_costs', 'starter_itineraries', 'suggest_trip', 'walking_tour']) {
    const tool = tools.find((t) => t.name === name);
    assert.equal(tool.inputSchema?.type, 'object');
    assert.equal(tool.annotations?.readOnlyHint, true, `${name} should be read-only`);
    assert.equal(tool.annotations?.openWorldHint, false, `${name} should be closed-world`);
  }
  const plain = tools.find((t) => t.name === 'get_destination');
  assert.equal(plain._meta?.ui, undefined, 'get_destination has no UI');

  const plan = await request('tools/call', {
    name: 'plan_trip',
    arguments: { destinations: ['Tokyo', 'Kyoto'], days: 6, month: 4, interests: ['food'] },
  });
  assert.ok(!plan.isError, 'plan_trip should succeed');
  const trip = plan.structuredContent;
  assert.equal(trip.kind, 'trip');
  assert.equal(trip.totalDays, 6);
  assert.equal(trip.days.length, 6);
  // Unverified figures ship labelled as estimates, in the data and in the text.
  assert.equal(trip.dataQuality?.estimates, true, 'plan_trip carries dataQuality');
  // Tokyo-Kyoto is a sourced link (data/sources/2026-12-21-rail.json), so this trip's one train time is verified.
  assert.equal(trip.dataQuality.railTimesVerified, true);
  assert.deepEqual(trip.dataQuality.trainTimes, { total: 1, verified: 1 });
  assert.equal(typeof trip.dataQuality.railLinksVerified, 'number');
  assert.match(plan.content[0].text, /\nThe train time is taken from a published journey time\.\n/);
  assert.match(plan.content[0].text, /train connections are checked against a published source; the rest are unverified estimates\.$/);
  console.log(`plan_trip: ${trip.title}, ${trip.totals.stops} stops, $${trip.budget.total} (${trip.budget.tier})`);
  console.log(plan.content[0].text.split('\n').slice(0, 5).join('\n'));

  const bad = await request('tools/call', { name: 'plan_trip', arguments: { destinations: ['Atlantis'] } });
  assert.equal(bad.isError, true, 'unknown city should be a tool error');
  console.log(`plan_trip (unknown city): ${bad.content[0].text}`);

  const compare = await request('tools/call', {
    name: 'compare_trips',
    arguments: { a: { destinations: ['Tokyo', 'Kyoto'], days: 6, month: 4 }, b: { destinations: ['Lisbon', 'Porto'], days: 5, month: 5 } },
  });
  assert.ok(!compare.isError, compare.content?.[0]?.text);
  assert.equal(compare.structuredContent.kind, 'comparison');
  assert.deepEqual(compare.structuredContent.a.cities, ['Tokyo', 'Kyoto']);
  assert.equal(compare.structuredContent.a.days, 6);
  assert.deepEqual(compare.structuredContent.a.mustSee, [], 'must-see sights travel on each side (empty when none requested)');
  assert.match(compare.content[0].text, /\| \| A \| B \| A - B \|/);
  const badCompare = await request('tools/call', {
    name: 'compare_trips',
    arguments: { a: { destinations: ['Tokyo'] }, b: { destinations: ['Atlantis'] } },
  });
  assert.equal(badCompare.isError, true, 'an unknown city on one side should be a tool error');
  assert.match(badCompare.content[0].text, /^Trip B: Not in the TripCanvas dataset yet: Atlantis/);
  console.log(`compare_trips: ${compare.structuredContent.a.title} vs ${compare.structuredContent.b.title}, ${compare.structuredContent.differences.cheaperTotal} cheaper`);

  const dayTrips = await request('tools/call', { name: 'day_trips', arguments: { city: 'Florence' } });
  assert.ok(!dayTrips.isError, dayTrips.content?.[0]?.text);
  assert.equal(dayTrips.structuredContent.kind, 'day-trips');
  assert.equal(dayTrips.structuredContent.from, 'Florence');
  assert.equal(dayTrips.structuredContent.maxHours, 2);
  assert.deepEqual(dayTrips.structuredContent.trips.map((t) => t.city), ['Rome', 'Milan']);
  assert.equal(dayTrips.structuredContent.trips[0].roundTripHours, 3);
  assert.match(dayTrips.content[0].text, /^Day trips by train from Florence, within 2 h one way[^\n]*\n1\. Rome, Italy\. 1\.5 h by train one way, 3 h round trip, direct\./);
  assert.match(dayTrips.content[0].text, /same-day return/);
  const badDayTrip = await request('tools/call', { name: 'day_trips', arguments: { city: 'Atlantis' } });
  assert.equal(badDayTrip.isError, true, 'an unknown start city should be a tool error');
  assert.match(badDayTrip.content[0].text, /^Not in the TripCanvas dataset yet: Atlantis\. Did you mean: Athens/);
  console.log(`day_trips: from ${dayTrips.structuredContent.from}, ${dayTrips.structuredContent.trips.map((t) => `${t.city} ${t.roundTripHours} h round trip`).join('; ')}`);

  const findSight = await request('tools/call', { name: 'find_sight', arguments: { query: 'Sacre Coeur' } });
  assert.ok(!findSight.isError, findSight.content?.[0]?.text);
  assert.deepEqual(findSight.structuredContent.matches.map((m) => m.id), ['paris-sacre-coeur-montmartre', 'algiers-sacre-coeur']);
  assert.equal(findSight.structuredContent.city, null);
  assert.match(findSight.content[0].text, /^Sights matching "Sacre Coeur" \(2\):\n1\. Sacre-Coeur and Montmartre \(paris-sacre-coeur-montmartre\), Paris, France\./);
  const narrowed = await request('tools/call', { name: 'find_sight', arguments: { query: 'sacred heart', city: 'Sarajevo' } });
  assert.ok(!narrowed.isError, narrowed.content?.[0]?.text);
  assert.equal(narrowed.structuredContent.city, 'Sarajevo');
  assert.deepEqual(narrowed.structuredContent.matches.map((m) => m.id), ['sarajevo-sacred-heart-cathedral']);
  const noSight = await request('tools/call', { name: 'find_sight', arguments: { query: 'xyzzy' } });
  assert.ok(!noSight.isError, 'no match is not an error');
  assert.match(noSight.content[0].text, /^No sight matches "xyzzy"\. /);
  console.log(`find_sight: Sacre Coeur -> ${findSight.structuredContent.matches.map((m) => `${m.name} (${m.city})`).join('; ')}; Sarajevo -> ${narrowed.structuredContent.matches.length}`);
  const packing = await request('tools/call', { name: 'packing_list', arguments: { destinations: ['Bangkok'], days: 4, month: 7 } });
  assert.ok(!packing.isError, packing.content?.[0]?.text);
  assert.equal(packing.structuredContent.days, 4);
  assert.deepEqual(packing.structuredContent.cities, [{ city: 'Bangkok', month: 7, avgHighC: 33, rainyDays: 18 }]);
  assert.ok(packing.structuredContent.categories.some((c) => c.name === 'Rain gear'));
  assert.match(packing.content[0].text, /^Packing list for 4 days in Bangkok, July\./);
  const noMonth = await request('tools/call', { name: 'packing_list', arguments: { destinations: ['Bangkok'], days: 4 } });
  assert.equal(noMonth.isError, true, 'a packing list without a month should be a tool error');
  assert.match(noMonth.content[0].text, /^Packing list needs the travel month/);
  console.log(`packing_list: ${packing.structuredContent.days} days in ${packing.structuredContent.cities.map((c) => c.city).join(', ')}, ${packing.structuredContent.categories.length} categories`);
  const bestMonths = await request('tools/call', { name: 'best_months', arguments: { cities: ['Tokyo', 'Kyoto'] } });
  assert.ok(!bestMonths.isError, bestMonths.content?.[0]?.text);
  assert.deepEqual(bestMonths.structuredContent.cities, [{ name: 'Tokyo', country: 'Japan' }, { name: 'Kyoto', country: 'Japan' }]);
  assert.equal(bestMonths.structuredContent.months.length, 12);
  assert.deepEqual(bestMonths.structuredContent.months[0], {
    month: 11,
    name: 'November',
    score: 7.6,
    cities: [{ name: 'Tokyo', avgHighC: 17, rainyDays: 8 }, { name: 'Kyoto', avgHighC: 17, rainyDays: 7 }],
  });
  assert.match(bestMonths.content[0].text, /^Best months for Tokyo and Kyoto, for a 7-day trip, best first:\n1\. November — Tokyo 17°C, 8 rainy days; Kyoto 17°C, 7 rainy days; score 7\.6\/10/);
  assert.match(bestMonths.content[0].text, /\nBest month: November, score 7\.6\/10\.\n/);
  const badBestMonths = await request('tools/call', { name: 'best_months', arguments: { cities: ['Atlantis'] } });
  assert.equal(badBestMonths.isError, true, 'an unknown city should be a tool error');
  assert.match(badBestMonths.content[0].text, /^Not in the TripCanvas dataset yet: Atlantis\. Did you mean: Athens/);
  console.log(`best_months: ${bestMonths.structuredContent.months.slice(0, 3).map((m) => `${m.name} ${m.score}`).join(', ')}`);
  const nearby = await request('tools/call', { name: 'nearby_sights', arguments: { city: 'Kyoto' } });
  assert.ok(!nearby.isError, nearby.content?.[0]?.text);
  assert.deepEqual(nearby.structuredContent.city, { name: 'Kyoto', country: 'Japan' });
  assert.equal(nearby.structuredContent.radiusKm, 150);
  assert.equal(nearby.structuredContent.sights.length, 15);
  assert.deepEqual(nearby.structuredContent.sights[0], {
    id: 'osaka-minoo-park',
    name: 'Minoo Park and Waterfall',
    city: 'Osaka',
    country: 'Japan',
    distanceKm: 32.2,
    trainHours: 0.5,
  });
  assert.ok(nearby.structuredContent.sights.every((s) => s.city !== 'Kyoto'), 'own sights are left out');
  assert.match(nearby.content[0].text, /^Sights near Kyoto within 150 km from other cities, nearest first \(showing 15 of 28\):\n1\. Minoo Park and Waterfall \(osaka-minoo-park\), Osaka, Japan\. 32\.2 km from Kyoto, 0\.5 h by train\./);
  const nearEmpty = await request('tools/call', { name: 'nearby_sights', arguments: { city: 'Kyoto', radiusKm: 1 } });
  assert.ok(!nearEmpty.isError, 'no nearby sights is not an error');
  assert.deepEqual(nearEmpty.structuredContent.sights, []);
  assert.match(nearEmpty.content[0].text, /^No sights from other cities are within 1 km of Kyoto\./);
  const badNearby = await request('tools/call', { name: 'nearby_sights', arguments: { city: 'Atlantis' } });
  assert.equal(badNearby.isError, true, 'an unknown city should be a tool error');
  assert.match(badNearby.content[0].text, /^Not in the TripCanvas dataset yet: Atlantis\. Did you mean: Athens/);
  console.log(`nearby_sights: ${nearby.structuredContent.sights.length} sights near Kyoto, first ${nearby.structuredContent.sights[0].name} (${nearby.structuredContent.sights[0].distanceKm} km)`);
  const breakdown = await request('tools/call', { name: 'budget_breakdown', arguments: { destinations: ['Tokyo', 'Kyoto'], days: 6, month: 4 } });
  assert.ok(!breakdown.isError, breakdown.content?.[0]?.text);
  assert.equal(breakdown.structuredContent.tier, 'mid');
  assert.equal(breakdown.structuredContent.categories.length, 5);
  assert.equal(breakdown.structuredContent.categories.reduce((n, c) => n + c.amount, 0), breakdown.structuredContent.total);
  assert.equal(breakdown.structuredContent.byCity.reduce((n, c) => n + c.total, 0), breakdown.structuredContent.total);
  const budgetTier = await request('tools/call', { name: 'budget_breakdown', arguments: { destinations: ['Tokyo', 'Kyoto'], days: 6, month: 4, tier: 'budget' } });
  assert.ok(!budgetTier.isError, budgetTier.content?.[0]?.text);
  assert.ok(budgetTier.structuredContent.total < breakdown.structuredContent.total, 'the budget tier costs less than mid');
  const badTier = await request('tools/call', { name: 'budget_breakdown', arguments: { destinations: ['Tokyo'], tier: 'cheap' } });
  assert.equal(badTier.isError, true, 'an unknown tier should be a tool error');
  console.log(`budget_breakdown: mid $${breakdown.structuredContent.total}, budget $${budgetTier.structuredContent.total}, ${breakdown.structuredContent.categories.map((c) => `${c.name} ${c.percent}%`).join(', ')}`);

  const suggest = await request('tools/call', { name: 'suggest_trip', arguments: { month: 'April', days: 7, travellers: 2, budget: 2500, region: 'Japan' } });
  assert.ok(!suggest.isError, suggest.content?.[0]?.text);
  assert.equal(suggest.structuredContent.kind, 'suggest');
  assert.ok(suggest.structuredContent.destinations.length > 0 && suggest.structuredContent.destinations.length <= 5);
  assert.ok(suggest.structuredContent.destinations.every((d) => d.country === 'Japan' && d.budgetFit === true && d.bestMonth === true));
  assert.match(suggest.content[0].text, /^Where to go in April for 7 days \(2 travellers, mid tier, budget \$2,500, region Japan\):/);
  const badSuggest = await request('tools/call', { name: 'suggest_trip', arguments: { month: 'Smarch' } });
  assert.equal(badSuggest.isError, true, 'an unknown month should be a tool error');
  assert.match(badSuggest.content[0].text, /^Unknown month "Smarch"/);
  console.log(`suggest_trip: ${suggest.structuredContent.destinations.map((d) => `${d.name} ${d.score} ($${d.estimatedCost})`).join(', ')}`);
  const fit = await request('tools/call', { name: 'fit_budget', arguments: { destinations: ['Tokyo', 'Kyoto'], days: 6, travellers: 2, budgetUSD: 1900 } });
  assert.ok(!fit.isError, fit.content?.[0]?.text);
  assert.equal(fit.structuredContent.kind, 'fit');
  assert.equal(fit.structuredContent.fits, false);
  assert.ok(fit.structuredContent.options.length > 0 && fit.structuredContent.options.length <= 5);
  assert.ok(fit.structuredContent.options.some((o) => o.fits), 'at least one option fits the budget');
  assert.match(fit.content[0].text, /^Budget fit: \$1,900 target for 6 days in Tokyo and Kyoto \(2 travellers, balanced tier\)\./);
  const badFit = await request('tools/call', { name: 'fit_budget', arguments: { destinations: ['Tokyo'], budgetUSD: 0 } });
  assert.equal(badFit.isError, true, 'a zero budget should be a tool error');
  assert.match(badFit.content[0].text, /^budgetUSD must be a positive number/);
  console.log(`fit_budget: $${fit.structuredContent.total} vs $${fit.structuredContent.target}, ${fit.structuredContent.options.length} options, ${fit.structuredContent.options.filter((o) => o.fits).length} fit`);
  const check = await request('tools/call', { name: 'check_trip', arguments: { destinations: ['Beijing'], days: 3, startDate: '2026-03-02', pace: 'packed' } });
  assert.ok(!check.isError, check.content?.[0]?.text);
  assert.equal(check.structuredContent.kind, 'check');
  assert.equal(check.structuredContent.ok, false);
  assert.ok(check.structuredContent.issues.some((i) => i.code === 'too-packed' && i.severity === 'warning'));
  assert.equal(check.content[0].text.split('\n')[0], `${check.structuredContent.counts.warnings} warning, ${check.structuredContent.counts.info} info — fix these before booking.`);
  const cleanCheck = await request('tools/call', { name: 'check_trip', arguments: { destinations: ['Rome'], days: 3, startDate: '2026-03-02' } });
  assert.ok(!cleanCheck.isError, cleanCheck.content?.[0]?.text);
  assert.equal(cleanCheck.structuredContent.ok, true);
  assert.equal(cleanCheck.structuredContent.counts.total, 0);
  assert.match(cleanCheck.content[0].text, /^0 warnings, 0 info — the plan works\./);
  const badCheck = await request('tools/call', { name: 'check_trip', arguments: { destinations: ['Atlantis'] } });
  assert.equal(badCheck.isError, true, 'an unknown city should be a tool error for check_trip');
  assert.match(badCheck.content[0].text, /^Not in the TripCanvas dataset yet: Atlantis\./);
  console.log(`check_trip: ${check.structuredContent.counts.warnings} warnings, ${check.structuredContent.counts.info} info on Beijing; clean Rome trip ok ${cleanCheck.structuredContent.ok}`);
  const order = await request('tools/call', { name: 'optimize_order', arguments: { cities: ['Florence', 'Rome', 'Venice'] } });
  assert.ok(!order.isError, order.content?.[0]?.text);
  assert.equal(order.structuredContent.kind, 'order');
  assert.deepEqual(order.structuredContent.bestOrder, ['Rome', 'Florence', 'Venice']);
  assert.equal(order.structuredContent.inputTravelHours, 6.3);
  assert.equal(order.structuredContent.bestTravelHours, 4.6);
  assert.equal(order.structuredContent.savingHours, 1.7);
  assert.equal(order.structuredContent.savingCostUSD, 42);
  assert.equal(order.structuredContent.legs.length, 2);
  assert.match(order.content[0].text, /^Best order for Rome, Florence and Venice \(7 days, 2 travellers, balanced pace, mid tier\):/);
  assert.match(order.content[0].text, /^Saving: 1\.7 h and \$42 \(\$21 per person\)\.$/m);
  const bestOrder = await request('tools/call', { name: 'optimize_order', arguments: { cities: ['Lisbon', 'Madrid', 'Porto'] } });
  assert.match(bestOrder.content[0].text, /Your order is already the best/);
  const badOrder = await request('tools/call', { name: 'optimize_order', arguments: { cities: ['Atlantis', 'Madrid'] } });
  assert.equal(badOrder.isError, true, 'an unknown city should be a tool error');
  assert.match(badOrder.content[0].text, /^Not in the TripCanvas dataset yet: Atlantis/);
  console.log(`optimize_order: ${order.structuredContent.bestOrder.join(' > ')} saves ${order.structuredContent.savingHours} h and $${order.structuredContent.savingCostUSD}; already-best order named`);
  const coll = await request('tools/call', { name: 'collection', arguments: { cities: ['Kyoto', 'Tokyo'], category: 'temple' } });
  assert.ok(!coll.isError, coll.content?.[0]?.text);
  assert.equal(coll.structuredContent.total, 9);
  assert.equal(coll.structuredContent.count, 9);
  assert.equal(coll.structuredContent.sights.length, 9);
  assert.deepEqual(coll.structuredContent.sights.map((s) => s.id).slice(0, 5), ['kyoto-fushimi-inari', 'kyoto-kinkakuji', 'kyoto-kiyomizudera', 'tokyo-meiji-shrine', 'tokyo-sensoji']);
  assert.equal(coll.structuredContent.sights[0].mustSee, true);
  assert.equal(coll.structuredContent.sights[0].price, 0);
  assert.match(coll.content[0].text, /^Temple sights in Kyoto and Tokyo, grouped by city, must-see first \(9\):/);
  const badColl = await request('tools/call', { name: 'collection', arguments: { category: 'castles' } });
  assert.equal(badColl.isError, true, 'an unknown category should be a tool error');
  assert.match(badColl.content[0].text, /^Unknown category "castles"\. Use one of: landmark, museum,/);
  const noneColl = await request('tools/call', { name: 'collection', arguments: { cities: ['Rome'], category: 'museum', free: true } });
  assert.ok(!noneColl.isError, 'no matching sights is not an error');
  assert.match(noneColl.content[0].text, /^No sights match: category museum, free only, in Rome\./);
  console.log(`collection: temple in Kyoto and Tokyo, ${coll.structuredContent.total} sights, ${coll.structuredContent.sights.filter((s) => s.mustSee).length} must-see`);
  const railParis = await request('tools/call', { name: 'rail_options', arguments: { from: 'London', to: 'Paris' } });
  assert.ok(!railParis.isError, railParis.content?.[0]?.text);
  assert.equal(railParis.structuredContent.status, 'ok');
  assert.equal(railParis.structuredContent.totalOneChange, 2);
  assert.deepEqual(railParis.structuredContent.options.map((o) => [o.changes, o.via, o.hours, o.km]), [[0, [], 2.3, 344], [1, ['Brussels'], 4.2, 582], [1, ['Amsterdam'], 8.1, 788]]);
  assert.match(railParis.content[0].text, /^Rail options from London to Paris, direct links first, then one-change routes, fastest first:\n1\. Direct: London to Paris, 2\.3 h, 344 km\. No change of train\./);
  const railMulti = await request('tools/call', { name: 'rail_options', arguments: { from: 'Amsterdam', to: 'Rome' } });
  assert.ok(!railMulti.isError, 'no direct or one-change route is not an error');
  assert.equal(railMulti.structuredContent.status, 'changes-only');
  assert.deepEqual(railMulti.structuredContent.fastest.via, ['Paris', 'Milan']);
  assert.equal(railMulti.structuredContent.fastest.hours, 15.2);
  const railSame = await request('tools/call', { name: 'rail_options', arguments: { from: 'Tokyo', to: 'Tokyo' } });
  assert.ok(!railSame.isError, 'same city is not an error');
  assert.equal(railSame.structuredContent.status, 'same-city');
  assert.match(railSame.content[0].text, /^Same city: both names are Tokyo/);
  const railNone = await request('tools/call', { name: 'rail_options', arguments: { from: 'Tokyo', to: 'Paris' } });
  assert.ok(!railNone.isError, 'no route across networks is not an error');
  assert.equal(railNone.structuredContent.status, 'no-route');
  assert.match(railNone.content[0].text, /^No rail route from Tokyo to Paris in the dataset\./);
  const badRail = await request('tools/call', { name: 'rail_options', arguments: { from: 'Frankfort', to: 'Berlin' } });
  assert.equal(badRail.isError, true, 'an unknown city should be a tool error');
  assert.match(badRail.content[0].text, /^Not in the TripCanvas dataset yet: Frankfort\. Did you mean: Frankfurt\?$/);
  console.log(`rail_options: London to Paris, ${railParis.structuredContent.options.length} options; Amsterdam to Rome fastest ${railMulti.structuredContent.fastest.hours} h with ${railMulti.structuredContent.fastest.changes} changes`);
  const destCmp = await request('tools/call', { name: 'compare_destinations', arguments: { destinations: ['Berlin', 'Tokyo', 'Porto'] } });
  assert.ok(!destCmp.isError, destCmp.content?.[0]?.text);
  assert.deepEqual(destCmp.structuredContent.destinations.map((d) => d.id), ['berlin', 'tokyo', 'porto']);
  assert.equal(destCmp.structuredContent.destinations[0].sightCount, 16);
  assert.equal(destCmp.structuredContent.destinations[0].topSights.length, 3);
  assert.deepEqual(destCmp.structuredContent.fits.cheapestPerDay.names, ['Porto']);
  assert.deepEqual(destCmp.structuredContent.fits.mostSights.names, ['Berlin']);
  assert.match(destCmp.content[0].text, /^Destination comparison: Berlin \(Germany\), Tokyo \(Japan\) and Porto \(Portugal\)\./);
  assert.match(destCmp.content[0].text, /- Cheapest per person per day \(mid tier\): Porto at \$135/);
  const badDestCmp = await request('tools/call', { name: 'compare_destinations', arguments: { destinations: ['Tokyo', 'Atlantis'] } });
  assert.equal(badDestCmp.isError, true, 'an unknown destination should be a tool error');
  assert.match(badDestCmp.content[0].text, /^Not in the TripCanvas dataset yet: Atlantis\. Did you mean: Athens, Lucerne, Tunis\?/);
  const oneDestCmp = await request('tools/call', { name: 'compare_destinations', arguments: { destinations: ['Tokyo'] } });
  assert.equal(oneDestCmp.isError, true, 'one destination should be a tool error');
  assert.match(oneDestCmp.content[0].text, /^At least 2 destinations are needed to compare/);
  const dupDestCmp = await request('tools/call', { name: 'compare_destinations', arguments: { destinations: ['Tokyo', 'tokyo'] } });
  assert.equal(dupDestCmp.isError, true, 'a duplicated destination that leaves one is a tool error');
  assert.match(dupDestCmp.content[0].text, /^Only one destination is left after removing duplicates \(Tokyo\)/);
  console.log(`compare_destinations: ${destCmp.structuredContent.destinations.map((d) => d.name).join(', ')}; cheapest ${destCmp.structuredContent.fits.cheapestPerDay.names.join(' / ')}`);
  const walk = await request('tools/call', { name: 'walking_tour', arguments: { city: 'Rome' } });
  assert.ok(!walk.isError, walk.content?.[0]?.text);
  assert.deepEqual(walk.structuredContent.stops.map((s) => s.id), ['rome-trevi-fountain', 'rome-spanish-steps-pincio', 'rome-pantheon']);
  assert.equal(walk.structuredContent.totals.sights, 3);
  assert.equal(walk.structuredContent.totals.distanceKm, 4.31);
  assert.equal(walk.structuredContent.returnLeg.walkKm, 1.68);
  assert.ok(walk.structuredContent.totals.totalHours <= 3);
  assert.match(walk.content[0].text, /^Walking tour of Rome, Italy: 3 sights, 4\.31 km on foot, 0\.86 h walking \+ 2 h at sights = 2\.86 h of a 3 h budget\./);
  const cappedWalk = await request('tools/call', { name: 'walking_tour', arguments: { city: 'Rome', hours: 12 } });
  assert.equal(cappedWalk.structuredContent.stops.length, 8, 'at most eight stops');
  assert.ok(cappedWalk.structuredContent.leftOut.every((x) => x.reason === 'limit'));
  assert.match(cappedWalk.content[0].text, /6 sights over the 8-sight cap/);
  const tinyWalk = await request('tools/call', { name: 'walking_tour', arguments: { city: 'Kyoto', hours: 0.5 } });
  assert.ok(!tinyWalk.isError, 'a budget too small for any sight is not an error');
  assert.equal(tinyWalk.structuredContent.stops.length, 0);
  assert.match(tinyWalk.content[0].text, /^No sight fits in the 0\.5 h budget for a loop from Kyoto centre\./);
  const badWalk = await request('tools/call', { name: 'walking_tour', arguments: { city: 'Atlantis' } });
  assert.equal(badWalk.isError, true, 'an unknown city should be a tool error');
  assert.match(badWalk.content[0].text, /^Not in the TripCanvas dataset yet: Atlantis/);
  console.log(`walking_tour: Rome 3 h = ${walk.structuredContent.totals.sights} sights, ${walk.structuredContent.totals.distanceKm} km, ${walk.structuredContent.totals.totalHours} h; 12 h capped at ${cappedWalk.structuredContent.stops.length}; tiny budget explains the minimum`);
  const split = await request('tools/call', { name: 'split_costs', arguments: { total: 100, travellers: ['Ana', 'Ben', 'Cy'], paidBy: { Ana: 100 } } });
  assert.ok(!split.isError, split.content?.[0]?.text);
  assert.deepEqual(split.structuredContent.travellers.map((p) => p.shareCents), [3334, 3333, 3333]);
  assert.equal(split.structuredContent.travellers.reduce((n, p) => n + p.shareCents, 0), split.structuredContent.totalCents);
  assert.deepEqual(split.structuredContent.transfers, [{ from: 'Ben', to: 'Ana', cents: 3333 }, { from: 'Cy', to: 'Ana', cents: 3333 }]);
  assert.match(split.content[0].text, /^Split of \$100 among 3 travellers, equal shares:/);
  assert.match(split.content[0].text, /- Ben pays Ana \$33\.33/);
  const splitWeighted = await request('tools/call', { name: 'split_costs', arguments: { categories: [{ name: 'Stay', amount: 600 }, { name: 'Food', amount: 360 }], travellers: 'Ana, Ben and Cy', shares: { Ana: 2 } } });
  assert.ok(!splitWeighted.isError, splitWeighted.content?.[0]?.text);
  assert.deepEqual(splitWeighted.structuredContent.travellers.map((p) => p.shareCents), [48000, 24000, 24000]);
  assert.equal(splitWeighted.structuredContent.transfers.length, 0);
  const badSplit = await request('tools/call', { name: 'split_costs', arguments: { total: 100, travellers: ['Ana', 'Ben'], paidBy: { Ana: 40 } } });
  assert.equal(badSplit.isError, true, 'paidBy that does not add up to the total should be a tool error');
  assert.match(badSplit.content[0].text, /^paidBy adds up to \$40 but the total is \$100/);
  console.log(`split_costs: $${split.structuredContent.totalUSD} among 3, ${split.structuredContent.transfers.length} transfers; weighted $${splitWeighted.structuredContent.totalUSD} at 2:1:1`);
  const phrases = await request('tools/call', { name: 'phrasebook', arguments: { destination: 'Kyoto' } });
  assert.ok(!phrases.isError, phrases.content?.[0]?.text);
  assert.equal(phrases.structuredContent.covered, true);
  assert.equal(phrases.structuredContent.languages[0].code, 'ja');
  assert.equal(phrases.structuredContent.languages[0].phrases.length, 13);
  assert.match(phrases.content[0].text, /^Essential phrases for Kyoto, Japan: Japanese \(日本語\), 13 phrases\./);
  const noPhrases = await request('tools/call', { name: 'phrasebook', arguments: { destination: 'Thimphu' } });
  assert.ok(!noPhrases.isError, 'no phrasebook entry is not an error');
  assert.equal(noPhrases.structuredContent.covered, false);
  assert.deepEqual(noPhrases.structuredContent.notCovered, ['Dzongkha']);
  assert.match(noPhrases.content[0].text, /^No phrasebook entry for Thimphu, Bhutan yet/);
  const dayPlan = await request('tools/call', { name: 'day_plan', arguments: { destinations: ['Rome'], days: 3, startDate: '2027-05-03', day: 2 } });
  assert.ok(!dayPlan.isError, dayPlan.content?.[0]?.text);
  assert.equal(dayPlan.structuredContent.mode, 'trip-day');
  assert.equal(dayPlan.structuredContent.day, 2);
  assert.equal(dayPlan.structuredContent.weekday, 'Tuesday');
  assert.equal(dayPlan.structuredContent.date, '2027-05-04');
  assert.equal(dayPlan.structuredContent.stops[0].arrive, '09:00');
  assert.ok(dayPlan.structuredContent.stops[1].leg, 'the second stop carries its leg');
  assert.deepEqual(dayPlan.structuredContent.meals.map((m) => m.meal), ['lunch', 'dinner']);
  assert.match(dayPlan.content[0].text, /^Day 2 of 3 in Rome, Italy, Tue 2027-05-04: /);
  assert.match(dayPlan.content[0].text, /Lunch 12:40-13:40/);
  const mondayFlorence = await request('tools/call', { name: 'day_plan', arguments: { city: 'Florence', date: '2027-05-03' } });
  assert.ok(!mondayFlorence.isError, mondayFlorence.content?.[0]?.text);
  assert.deepEqual(mondayFlorence.structuredContent.dropped.map((d) => d.name), ['Uffizi Gallery', "Galleria dell'Accademia"]);
  assert.ok(mondayFlorence.structuredContent.stops.every((s) => s.category));
  assert.match(mondayFlorence.content[0].text, /Dropped because closed: Uffizi Gallery, usually closed on Mondays/);
  const badDayPlan = await request('tools/call', { name: 'day_plan', arguments: { city: 'Atlantis' } });
  assert.equal(badDayPlan.isError, true, 'an unknown city should be a tool error');
  assert.match(badDayPlan.content[0].text, /^Not in the TripCanvas dataset yet: Atlantis/);
  const lateDay = await request('tools/call', { name: 'day_plan', arguments: { destinations: ['Rome'], days: 3, startDate: '2027-05-03', day: 4 } });
  assert.equal(lateDay.isError, true, 'a day outside the trip should be a tool error');
  assert.match(lateDay.content[0].text, /^day 4 is not in this trip: it has 3 days/);
  console.log(`day_plan: Rome day 2 ${dayPlan.structuredContent.stops.length} sights with ${dayPlan.structuredContent.meals.length} meal slots; Florence Monday drops ${mondayFlorence.structuredContent.dropped.length} closed sights`);
  const gaps = await request('tools/call', { name: 'plan_gaps', arguments: { destinations: ['Rome'], days: 3, startDate: '2027-05-03' } });
  assert.ok(!gaps.isError, gaps.content?.[0]?.text);
  assert.equal(gaps.structuredContent.kind, 'plan-gaps');
  assert.equal(gaps.structuredContent.counts.total, 1);
  assert.deepEqual(gaps.structuredContent.gaps.map((g) => g.code), ['unplanned-time']);
  assert.equal(gaps.structuredContent.unplannedMinutes, 205);
  assert.match(gaps.content[0].text, /^1 gap in 3 days — 1 day with gaps: 1 unplanned-time \(3 h 25 m\)\./);
  const tokyoGaps = await request('tools/call', { name: 'plan_gaps', arguments: { destinations: ['Tokyo'], days: 3, startDate: '2027-05-03' } });
  assert.ok(!tokyoGaps.isError, tokyoGaps.content?.[0]?.text);
  assert.ok(tokyoGaps.structuredContent.gaps.some((g) => g.code === 'closed-sight' && g.sight === 'Tokyo National Museum'));
  assert.ok(tokyoGaps.structuredContent.gaps.some((g) => g.code === 'unplanned-time' && g.day === 1 && g.minutes === 115));
  assert.ok(tokyoGaps.structuredContent.gaps.some((g) => g.code === 'ends-early' && g.day === 1));
  const cleanGaps = await request('tools/call', { name: 'plan_gaps', arguments: { destinations: ['Berlin'], days: 3, pace: 'packed', startDate: '2027-05-03' } });
  assert.ok(!cleanGaps.isError, cleanGaps.content?.[0]?.text);
  assert.equal(cleanGaps.structuredContent.counts.total, 0);
  assert.match(cleanGaps.content[0].text, /^0 gaps in 3 days — the plan has no holes to fill\./);
  const badGaps = await request('tools/call', { name: 'plan_gaps', arguments: { destinations: ['Atlantis'] } });
  assert.equal(badGaps.isError, true, 'an unknown city should be a tool error for plan_gaps');
  assert.match(badGaps.content[0].text, /^Not in the TripCanvas dataset yet: Atlantis\./);
  console.log(`plan_gaps: Rome 3 days ${gaps.structuredContent.counts.total} gap (${gaps.structuredContent.unplannedMinutes} min unplanned); Tokyo 3 days ${tokyoGaps.structuredContent.counts.total} gaps; Berlin packed clean ${cleanGaps.structuredContent.counts.total === 0}`);
  const badPhrases = await request('tools/call', { name: 'phrasebook', arguments: { destination: 'Atlantis' } });
  assert.equal(badPhrases.isError, true, 'an unknown destination should be a tool error');
  console.log(`phrasebook: Kyoto, Japan ${phrases.structuredContent.languages[0].phrases.length} phrases; Thimphu, Bhutan no entry (${noPhrases.structuredContent.notCovered.join(', ')})`);
  // Country names and everyday interest words work on the built server too.
  const country = await request('tools/call', {
    name: 'plan_trip',
    arguments: { destinations: 'Vietnam and Korea', days: 8, interests: 'temples and street food' },
  });
  assert.ok(!country.isError, country.content?.[0]?.text);
  assert.deepEqual(country.structuredContent.cities.map((c) => c.name), ['Hanoi', 'Seoul']);
  assert.deepEqual(country.structuredContent.request.interests, ['temple', 'food']);
  assert.match(country.content[0].text, /"Vietnam" is a country, so the plan uses Hanoi/, 'country resolution should be explained');
  // An unknown place inside a known country is reported, with that country's cities as suggestions.
  const nap = await request('tools/call', { name: 'plan_trip', arguments: { destinations: ['Bologna, Italy'] } });
  assert.equal(nap.isError, true);
  assert.match(nap.content[0].text, /Did you mean: .*Rome/, 'suggestions should name the country\'s cities');
  // An interest that matches nothing is said, not dropped.
  const odd = await request('tools/call', { name: 'plan_trip', arguments: { destinations: ['Rome'], days: 2, interests: 'food, quidditch' } });
  assert.ok(!odd.isError);
  assert.match(odd.content[0].text, /No sights are tagged "quidditch"/);
  // The train option prices the trip and keeps the flight as the alternative.
  const rail = await request('tools/call', {
    name: 'plan_trip',
    arguments: { destinations: ['Madrid', 'Paris'], days: 6, travelMode: 'train' },
  });
  assert.ok(!rail.isError);
  assert.equal(rail.structuredContent.legs[0].mode, 'train');
  assert.equal(rail.structuredContent.legs[0].alternatives?.[0]?.mode, 'flight');
  console.log(`plan_trip (train): ${rail.content[0].text.split('\n')[1]}`);

  // Text-only hosts must still be told when to leave for a day trip.
  const lisbon = await request('tools/call', { name: 'plan_trip', arguments: { destinations: ['Lisbon'], days: 4 } });
  assert.ok(!lisbon.isError);
  assert.match(lisbon.content[0].text, /Sintra.*Day trip: leave Lisbon by about \d\d:\d\d/, 'the day-trip note should be in the text summary');
  assert.ok(!lisbon.content[0].text.includes('=>') && !lisbon.content[0].text.includes('${'), 'plan text contains code');

  const explore = await request('tools/call', {
    name: 'explore_destinations',
    arguments: { month: 10, interests: ['food', 'history'], maxDailyUSD: 150, limit: 5 },
  });
  assert.equal(explore.structuredContent.kind, 'explore');
  assert.ok(explore.structuredContent.results.length > 0);
  // The text summary must be real rows: one numbered line per result, naming it, with no code in it.
  const exploreLines = explore.content[0].text.split('\n');
  const first = explore.structuredContent.results[0];
  assert.ok(exploreLines[1].startsWith(`1. ${first.name}, ${first.country}.`), `unexpected explore text: ${exploreLines[1]}`);
  assert.ok(!explore.content[0].text.includes('=>') && !explore.content[0].text.includes('${'), 'explore text contains code');
  assert.equal((exploreLines[1].match(/\/day per person/g) ?? []).length, 1, 'the daily cost should be stated once');
  console.log(`explore_destinations: ${explore.structuredContent.results.map((r) => r.name).join(', ')}`);

  const dest = await request('tools/call', { name: 'get_destination', arguments: { name: 'Lisboa' } });
  assert.ok(!dest.isError);
  assert.ok(dest.content[0].text.startsWith('Lisbon, Portugal:'), 'get_destination text should be a readable brief');
  assert.ok(dest.content[0].text.includes('Sights:') && !dest.content[0].text.trimStart().startsWith('{'));
  console.log(`get_destination: ${dest.structuredContent.destination.name}`);

  // Hostile input (round 3): 'constructor' reached Object.prototype and came back as the exception's
  // text ("alias.split is not a function"); 3000 unknown interests came back in a 1.9 MB answer.
  for (const [name, args] of [
    ['get_destination', { name: 'constructor' }],
    ['plan_trip', { destinations: ['Rome', 'constructor'] }],
  ]) {
    const r = await request('tools/call', { name, arguments: args });
    assert.equal(r.isError, true, `${name} constructor should be a tool error`);
    assert.match(r.content[0].text, /^Not in the TripCanvas dataset yet: constructor\./, r.content[0].text);
  }
  // Round 4: every tool's input has size limits. Round 3's flood (3000 interests of 200+ characters)
  // is now refused at validation, naming the field and the limit, without echoing the input...
  const flood = Array.from({ length: 3000 }, (_, i) => `nope${i}${'x'.repeat(200)}\u0000‮`);
  for (const [name, args] of [
    ['plan_trip', { destinations: ['Lisbon'], interests: flood }],
    ['explore_destinations', { interests: flood }],
    ['get_destination', { name: 'x'.repeat(5_000_000) }],
  ]) {
    const t0 = performance.now();
    const r = await request('tools/call', { name, arguments: args });
    const ms = performance.now() - t0;
    assert.equal(r.isError, true, `${name}: oversized input should be refused`);
    assert.match(r.content[0].text, /^Input validation error: Invalid arguments for tool \w+: (interests: at most 40 items|name: at most 200 characters)$/, r.content[0].text);
    assert.ok(ms < 2000, `${name}: refused in ${ms.toFixed(0)} ms`);
  }
  // ...and inside the limits the engine still reads 24 interests, says what it left out and echoes
  // no control characters.
  const forty = Array.from({ length: 40 }, (_, i) => `nope${i}${'x'.repeat(190)}\u0000‮`);
  for (const [name, args] of [
    ['plan_trip', { destinations: ['Lisbon'], interests: forty }],
    ['explore_destinations', { interests: forty }],
  ]) {
    const r = await request('tools/call', { name, arguments: args });
    assert.ok(!r.isError, name);
    const size = JSON.stringify(r).length;
    assert.ok(size < 40_000, `${name}: ${size} bytes for 40 unknown interests`);
    assert.doesNotMatch(r.content[0].text, /[\u0000‮]/, `${name}: control characters echoed`);
    assert.match(r.content[0].text, /Only the first 24 interests were read; 16 more were left out\./);
  }
  console.log('hostile input: prototype names are unknown places, oversized input refused at validation, 40 interests answered in under 40 kB, no control characters echoed');

  const ics = await request('tools/call', {
    name: 'export_trip',
    arguments: { destinations: ['Tokyo', 'Kyoto'], days: 6, startDate: '2027-04-05', format: 'ics' },
  });
  assert.ok(!ics.isError, 'export_trip should succeed');
  assert.ok(ics.structuredContent.text.startsWith('BEGIN:VCALENDAR'));
  const noDate = await request('tools/call', {
    name: 'export_trip',
    arguments: { destinations: ['Tokyo'], days: 2, format: 'ics' },
  });
  assert.equal(noDate.isError, true, 'a calendar without dates should be a tool error');
  console.log(`export_trip: ${ics.structuredContent.filename}, ${ics.structuredContent.text.split('BEGIN:VEVENT').length - 1} events`);

  // The map formats: right file name and MIME type, a start date not needed, coordinates as lon,lat.
  const exportTool = tools.find((t) => t.name === 'export_trip');
  assert.deepEqual(exportTool.inputSchema.properties.format.enum, ['markdown', 'ics', 'kml', 'gpx', 'geojson', 'csv', 'html', 'json']);
  const maps = {};
  for (const [format, mime, ext] of [
    ['kml', 'application/vnd.google-earth.kml+xml', '.kml'],
    ['gpx', 'application/gpx+xml', '.gpx'],
    ['geojson', 'application/geo+json', '.geojson'],
  ]) {
    const r = await request('tools/call', { name: 'export_trip', arguments: { destinations: ['Tokyo', 'Kyoto'], days: 4, format } });
    assert.ok(!r.isError, `export_trip ${format} should succeed without a start date`);
    assert.equal(r.structuredContent.mimeType, mime);
    assert.ok(r.structuredContent.filename.endsWith(ext), r.structuredContent.filename);
    assert.equal(r.content[0].text, r.structuredContent.text);
    maps[format] = r.structuredContent.text;
  }
  assert.ok(maps.kml.includes('<kml xmlns="http://www.opengis.net/kml/2.2">') && maps.kml.includes('<LineString>'));
  assert.ok(maps.gpx.includes('xmlns="http://www.topografix.com/GPX/1/1"') && maps.gpx.includes('<rte>'));
  const geo = JSON.parse(maps.geojson);
  assert.equal(geo.type, 'FeatureCollection');
  const tokyo = geo.features.find((f) => f.properties.kind === 'city' && f.properties.name === 'Tokyo');
  assert.ok(tokyo.geometry.coordinates[0] > 100 && tokyo.geometry.coordinates[1] < 40, 'GeoJSON positions are [lon, lat]');
  console.log(`export_trip maps: kml ${maps.kml.length} B, gpx ${maps.gpx.length} B, geojson ${maps.geojson.length} B`);

  // CSV: a header row and one row per stop, CRLF, no start date needed.
  const csv = await request('tools/call', {
    name: 'export_trip',
    arguments: { destinations: ['Tokyo', 'Kyoto'], days: 4, format: 'csv' },
  });
  assert.ok(!csv.isError, 'export_trip csv should succeed without a start date');
  assert.equal(csv.structuredContent.mimeType, 'text/csv');
  assert.ok(csv.structuredContent.filename.endsWith('.csv'), csv.structuredContent.filename);
  assert.equal(csv.content[0].text, csv.structuredContent.text);
  const csvLines = csv.structuredContent.text.split('\r\n').filter(Boolean);
  assert.equal(csvLines[0], 'day,date,city,country,start time,end time,sight id,sight name,category,mustSee');
  assert.ok(csvLines.length > 1, 'at least one stop row');
  assert.ok(csvLines.every((l) => l.split(',').length >= 10 || l.includes('"')), 'ten columns per row');
  assert.ok(!/[^\r]\n/.test(csv.structuredContent.text), 'CSV is CRLF only');
  console.log(`export_trip csv: ${csv.structuredContent.filename}, ${csvLines.length - 1} stops`);

  // HTML: one self-contained printable page, no start date needed, no scripts or external resources.
  const html = await request('tools/call', {
    name: 'export_trip',
    arguments: { destinations: ['Tokyo', 'Kyoto'], days: 4, format: 'html' },
  });
  assert.ok(!html.isError, 'export_trip html should succeed without a start date');
  assert.equal(html.structuredContent.mimeType, 'text/html');
  assert.ok(html.structuredContent.filename.endsWith('.html'), html.structuredContent.filename);
  assert.equal(html.content[0].text, html.structuredContent.text);
  const page = html.structuredContent.text;
  assert.ok(page.startsWith('<!doctype html>') && page.endsWith('</html>\n'));
  assert.ok(!/<script/i.test(page) && !/https?:\/\//i.test(page), 'no scripts and no web addresses');
  assert.equal((page.match(/<section class="day"/g) ?? []).length, 4, 'one section per day');
  assert.ok(page.includes('Senso-ji') || page.includes('Fushimi Inari'), 'a known sight on the page');
  console.log(`export_trip html: ${html.structuredContent.filename}, ${page.length} chars, 4 days`);

  // JSON trip file: versioned, deterministic, and import_trip re-plans the same trip through plan_trip.
  const jsonArgs = { destinations: ['Tokyo', 'Kyoto'], days: 4, startDate: '2027-04-05', format: 'json' };
  const jf = await request('tools/call', { name: 'export_trip', arguments: jsonArgs });
  assert.ok(!jf.isError, jf.content?.[0]?.text);
  assert.equal(jf.structuredContent.mimeType, 'application/json');
  assert.ok(jf.structuredContent.filename.endsWith('.json'), jf.structuredContent.filename);
  assert.equal(jf.content[0].text, jf.structuredContent.text);
  const jfFile = JSON.parse(jf.structuredContent.text);
  assert.deepEqual(Object.keys(jfFile), ['format', 'version', 'request', 'summary', 'checksum']);
  assert.equal(jfFile.format, 'tripcanvas-trip');
  assert.equal(jfFile.version, 1);
  assert.deepEqual(jfFile.request, { destinations: ['Tokyo', 'Kyoto'], days: 4, startDate: '2027-04-05' });
  assert.match(jfFile.checksum, /^sha256:[0-9a-f]{64}$/);
  assert.equal(jfFile.summary.totalDays, 4);
  assert.equal(jfFile.summary.startDate, '2027-04-05');
  assert.deepEqual(jfFile.summary.cities.map((c) => c.id), ['tokyo', 'kyoto']);
  const jfAgain = await request('tools/call', { name: 'export_trip', arguments: jsonArgs });
  assert.equal(jfAgain.content[0].text, jf.structuredContent.text, 'export_trip json is deterministic');
  const plan4 = await request('tools/call', { name: 'plan_trip', arguments: { destinations: ['Tokyo', 'Kyoto'], days: 4, startDate: '2027-04-05' } });
  const imported = await request('tools/call', { name: 'import_trip', arguments: { file: jf.structuredContent.text } });
  assert.ok(!imported.isError, imported.content?.[0]?.text);
  const { imported: importedMeta, ...importedTrip } = imported.structuredContent;
  assert.deepEqual(importedTrip, plan4.structuredContent, 'import_trip returns the plan_trip trip exactly');
  assert.equal(importedMeta.format, 'tripcanvas-trip');
  assert.equal(importedMeta.version, 1);
  assert.equal(importedMeta.checksum, jfFile.checksum);
  assert.deepEqual(importedMeta.request, jfFile.request);
  assert.ok(imported.content[0].text.startsWith('Imported TripCanvas trip file (tripcanvas-trip v1, checksum verified, '));
  assert.ok(imported.content[0].text.endsWith(plan4.content[0].text), 'import text ends with the plan_trip summary');
  const tampered = await request('tools/call', { name: 'import_trip', arguments: { file: jf.structuredContent.text.replace('"days": 4', '"days": 5') } });
  assert.equal(tampered.isError, true, 'a tampered trip file should be a tool error');
  assert.match(tampered.content[0].text, /^Checksum mismatch/);
  const notTrip = await request('tools/call', { name: 'import_trip', arguments: { file: 'not a trip file' } });
  assert.equal(notTrip.isError, true);
  assert.match(notTrip.content[0].text, /^The trip file is not valid JSON/);
  console.log(`export_trip json -> import_trip: ${jf.structuredContent.filename}, ${jf.structuredContent.text.length} chars, checksum ${jfFile.checksum.slice(0, 15)}..., imported ${importedMeta.bytes} bytes`);

  const starters = await request('tools/call', { name: 'starter_itineraries', arguments: {} });
  assert.ok(!starters.isError, starters.content?.[0]?.text);
  assert.equal(starters.structuredContent.kind, 'starter-itineraries');
  assert.equal(starters.structuredContent.total, 9);
  assert.equal(starters.structuredContent.count, 9);
  assert.deepEqual(starters.structuredContent.itineraries[0].plan, { destinations: ['Tokyo', 'Kyoto', 'Osaka'], days: 8 });
  assert.match(starters.content[0].text, /^TripCanvas starter itineraries \(9\):\n1\. Classic Japan \(japan-first-trip\) — 8 days, Asia: Tokyo → Kyoto → Osaka, Japan\./);
  const oneStarter = await request('tools/call', { name: 'starter_itineraries', arguments: { region: 'Europe', maxDays: 8 } });
  assert.ok(!oneStarter.isError, oneStarter.content?.[0]?.text);
  assert.deepEqual(oneStarter.structuredContent.itineraries.map((s) => s.id), ['central-europe-by-rail']);
  const badStarter = await request('tools/call', { name: 'starter_itineraries', arguments: { id: 'atlantis' } });
  assert.equal(badStarter.isError, true, 'an unknown starter id should be a tool error');
  assert.match(badStarter.content[0].text, /^No starter itinerary "atlantis"\. Available: /);
  console.log(`starter_itineraries: ${starters.structuredContent.count} starters, first ${starters.structuredContent.itineraries[0].name}`);

  const { prompts } = await request('prompts/list', {});
  assert.deepEqual(prompts.map((p) => p.name).sort(), ['plan-a-trip', 'starter-trip', 'where-to-go']);
  const prompt = await request('prompts/get', { name: 'plan-a-trip', arguments: { destinations: 'Tokyo, Kyoto', days: '6' } });
  assert.match(prompt.messages[0].content.text, /plan_trip/);
  const starterPrompt = await request('prompts/get', { name: 'starter-trip', arguments: { itinerary: 'japan-first-trip' } });
  assert.match(starterPrompt.messages[0].content.text, /starter_itineraries/);
  assert.match(starterPrompt.messages[0].content.text, /plan_trip/);
  console.log(`prompts: ${prompts.map((p) => p.name).join(', ')}`);

  const { resources } = await request('resources/list', {});
  assert.ok(resources.some((r) => r.uri === VIEW), 'view resource must be listed');
  const read = await request('resources/read', { uri: VIEW });
  const item = read.contents[0];
  assert.equal(item.mimeType, 'text/html;profile=mcp-app');
  assert.ok(item.text.length > 50_000, 'view should be the built single-file app');
  // Budget: 347 kB on 2026-12-12 (was 386 kB before the land outline was packed); this leaves
  // room for features but catches the outline going back to JSON (+32 kB) or a stray dependency.
  assert.ok(item.text.length < 370_000, `view is ${item.text.length} bytes; keep it under the size budget`);
  assert.ok(!/<script[^>]+src="https?:/i.test(item.text) && !/<link[^>]+href="https?:/i.test(item.text), 'the view must not load external assets');
  console.log(`resource: ${item.mimeType}, ${(item.text.length / 1024).toFixed(0)} kB`);

  // The same server over Streamable HTTP, stateless, as a web host would call it, on a port the
  // OS picks (a fixed port could reach a stale server left by another run and pass on its answers).
  const { startServer } = await import('./free-port.mjs');
  const { child: http, port, url } = await startServer(join(root, 'backend', 'dist', 'index.js'));
  try {
    const res = await fetch(`${url}/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 99, method: 'tools/call', params: { name: 'explore_destinations', arguments: { region: 'asia', limit: 2 } } }),
    });
    const body = await res.text();
    const data = body.split('\n').find((l) => l.startsWith('data: '));
    const msg = JSON.parse(data ? data.slice(6) : body);
    assert.equal(msg.result.structuredContent.results.length, 2, 'HTTP tool call failed');
    // Stateless: no server stream (GET) and no session to end (DELETE) -> 405, which clients
    // accept; a 404 made the SDK client report "Failed to open SSE stream" on every connection.
    for (const method of ['GET', 'DELETE']) {
      const r = await fetch(`${url}/mcp`, { method, headers: { Accept: 'text/event-stream' } });
      await r.text();
      assert.equal(r.status, 405, `${method} /mcp should answer 405, got ${r.status}`);
      assert.equal(r.headers.get('allow'), 'POST', `${method} /mcp should name POST in Allow`);
    }
    // The MCP SDK's own client connects, lists the tools and calls one without reporting errors.
    const { Client, StreamableHTTPClientTransport } = await import('@modelcontextprotocol/client');
    const errors = [];
    const client = new Client({ name: 'tripcanvas-smoke', version: '0' });
    client.onerror = (e) => errors.push(e.message);
    await client.connect(new StreamableHTTPClientTransport(new URL(`${url}/mcp`)));
    const listed = await client.listTools();
    const called = await client.callTool({ name: 'explore_destinations', arguments: { limit: 1 } });
    // The client opens its server stream in the background after the handshake: give it a moment.
    await new Promise((r) => setTimeout(r, 300));
    await client.close();
    assert.equal(listed.tools.length, 25, 'the SDK client should list twenty-five tools');
    assert.ok(!called.isError, 'the SDK client tool call failed');
    assert.deepEqual(errors, [], 'the SDK client reported errors');
    // fetch() silently drops a custom Host header, so the check goes through node:http.
    const { request } = await import('node:http');
    const blockedStatus = await new Promise((resolve, reject) => {
      const req = request({ host: '127.0.0.1', port, path: '/health', headers: { Host: 'evil.example.com' } }, (r) => {
        r.resume();
        resolve(r.statusCode);
      });
      req.on('error', reject);
      req.end();
    });
    assert.equal(blockedStatus, 403, 'foreign Host header should be rejected');
    // A malformed or oversized body gets a JSON-RPC error, not Express's HTML page (which carries
    // the stack and local paths outside production).
    for (const [what, body, status, code] of [
      ['malformed JSON', '{bad', 400, -32700],
      ['a body over 100 kB', JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: { pad: 'x'.repeat(150_000) } }), 413, -32600],
    ]) {
      const r = await fetch(`${url}/mcp`, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' }, body });
      const text = await r.text();
      assert.equal(r.status, status, `${what} should answer ${status}, got ${r.status}`);
      assert.equal(JSON.parse(text).error?.code, code, `${what} should get JSON-RPC error ${code}: ${text.slice(0, 120)}`);
      if (status === 413) assert.match(JSON.parse(text).error.message, /the limit is 100 kB/, text);
    }
    // Size limits over HTTP: a request at every schema limit at once fits the 100 kB body cap and is
    // planned; one field over its limit gets the same validation error as over stdio.
    const callHttp = async (args) => {
      const r = await fetch(`${url}/mcp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'plan_trip', arguments: args } }),
      });
      const t = await r.text();
      const line = t.split('\n').find((l) => l.startsWith('data: '));
      return { status: r.status, msg: JSON.parse(line ? line.slice(6) : t) };
    };
    const pad = (s, n) => s + ' '.repeat(n - s.length);
    const maximal = {
      destinations: Array.from({ length: 12 }, (_, i) => ({ query: pad(['Rome', 'Florence', 'Venice', 'Paris'][i % 4], 200), days: 1 })),
      interests: Array.from({ length: 40 }, (_, i) => pad(`food${i}`, 200)),
      excludePois: Array.from({ length: 200 }, (_, i) => pad(`p${i}`, 200)),
      startDate: pad('2027-05-01', 200),
    };
    const atLimit = await callHttp(maximal);
    assert.equal(atLimit.status, 200, `a request at every limit should fit the body cap, got ${atLimit.status}`);
    assert.ok(!atLimit.msg.result.isError, atLimit.msg.result.content?.[0]?.text);
    const over = await callHttp({ ...maximal, interests: [...maximal.interests, 'food'] });
    assert.equal(over.msg.result.isError, true, 'an oversized field over HTTP should be refused');
    assert.match(over.msg.result.content[0].text, /interests: at most 40 items/);
    // A second server on a taken port must fail loudly, not print "listening" and exit 0.
    const clash = spawn(process.execPath, [join(root, 'backend', 'dist', 'index.js'), '--http', '--port', String(port)], { stdio: ['ignore', 'ignore', 'pipe'] });
    let clashErr = '';
    clash.stderr.on('data', (d) => (clashErr += d));
    const clashCode = await new Promise((resolve) => clash.once('exit', resolve));
    assert.equal(clashCode, 1, `a server on a taken port should exit 1, got ${clashCode}: ${clashErr}`);
    assert.ok(!/listening/.test(clashErr), `a server on a taken port claimed to listen: ${clashErr}`);
    console.log('http transport: tool call ok, GET/DELETE 405, SDK client clean, foreign Host rejected, bad bodies get JSON-RPC errors, size limits hold, port clash exits 1');
  } finally {
    http.kill();
  }

  console.log('\nSMOKE OK');
  child.kill();
  process.exit(0);
} catch (e) {
  console.error(`\nSMOKE FAILED: ${e.message}`);
  child.kill();
  process.exit(1);
}
