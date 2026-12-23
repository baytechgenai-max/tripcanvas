import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { allDestinations } from '../src/data.js';
import { haversineKm } from '../src/engine/geo.js';
import { planTrip, TRAIN_DEFAULT_MAX_HOURS, TRAIN_MAX_HOURS } from '../src/engine/planner.js';
import { FALLBACK_DETOUR, RAIL_LINKS, RAIL_LINKS_VERIFIED, RAIL_NETWORK, RAIL_NODES, railLinkKey, railRoute, STATION_HOURS, trainTrip, UNVERIFIED_RAIL_LINKS } from '../src/engine/rail.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

// Rail times used to be the straight line at 170 km/h, so a train that detours through a hub looked
// as fast as a direct one: Edinburgh to Amsterdam showed a 4.4 h train. These tests pin the graph
// model that replaced it. Reference durations are approximate fastest typical timetable times; the
// direct ones follow the sourced links (data/sources/2026-12-21-rail.json).

test('Edinburgh to Amsterdam goes through London and takes about 9-10 hours, so it flies by default', () => {
  const t = planTrip({ destinations: ['Edinburgh', 'Amsterdam'], days: 6 });
  const leg = t.legs[0];
  assert.equal(leg.mode, 'flight', 'a 9 h train should not beat a 3 h flight by default (it was a 4.4 h train)');
  const alt = leg.alternatives?.[0];
  assert.equal(alt?.mode, 'train');
  assert.deepEqual(alt?.via, ['London']);
  assert.ok(alt!.hours >= 9 && alt!.hours <= 10, `train ${alt!.hours} h`);
  // Asked for the train, the trip takes it and says where it changes.
  const rail = planTrip({ destinations: ['Edinburgh', 'Amsterdam'], days: 6, travelMode: 'train' });
  assert.equal(rail.legs[0].mode, 'train');
  assert.deepEqual(rail.legs[0].via, ['London']);
  assert.equal(rail.legs[0].hours, alt!.hours);
  assert.equal(rail.legs[0].alternatives?.[0]?.mode, 'flight');
  assert.equal(rail.legs[0].alternatives?.[0]?.via, undefined, 'a flight has no changes');
  assert.ok(!rail.warnings.some((w) => w.startsWith('No practical train')));
});

test('time on the rails matches approximate timetables for direct and connecting trips', () => {
  // [from, to, approximate fastest timetable hours including changes, where it changes]
  const reference: Array<[string, string, number, string[]]> = [
    ['tokyo', 'kyoto', 2.2, []], // Nozomi 2h15 (Wikivoyage, Kyoto)
    ['seoul', 'busan', 2.3, []], // KTX 2h18 (Wikipedia, KTX)
    ['beijing', 'shanghai', 4.5, []], // G trains 4h20-4h50
    ['london', 'paris', 2.3, []], // Eurostar 2h16
    ['edinburgh', 'london', 4.4, []], // LNER about 4h20
    ['lisbon', 'porto', 2.9, []], // Alfa Pendular about 2h50
    ['edinburgh', 'amsterdam', 9.2, ['London']], // via London, about 9 h
    ['madrid', 'paris', 10, ['Barcelona']], // via Barcelona, about 10 h
    ['paris', 'rome', 11.2, ['Milan']], // via Milan, about 11 h
    ['munich', 'rome', 9.5, ['Verona']], // via Verona: 5.4 h, a change, Verona-Rome 3 h 21 min (Seat61, 2027)
    ['amsterdam', 'copenhagen', 10.9, ['Hamburg']], // via Hamburg, about 10-11 h
    ['zurich', 'geneva', 2.9, []], // IC 1, 2h53 (Seat61, 2027)
    ['lucerne', 'geneva', 3.1, []], // direct IR 15, 3 h 07 (Swiss timetable, 2027); 3.7 h when it changed at Bern
    ['interlaken', 'zurich', 2, []], // direct IC 81, 1 h 57 (Swiss timetable, 2027)
    ['geneva', 'milan', 4.4, []], // direct Eurocity 17:09-21:31, 4 h 22 (Seat61, 2027)
    ['bern', 'milan', 3.2, []], // direct Eurocity, 3 h 12 (Wikivoyage, Switzerland)
    ['basel', 'interlaken', 2, []], // direct IC 61, 1 h 58 (Swiss timetable, 2027)
    ['zurich', 'lugano', 1.9, []], // direct EC 151, 1 h 55 (Swiss timetable, 2027)
    ['paris', 'interlaken', 5.8, ['Basel']], // Paris-Basel 3.1 h (Seat61), a change, Basel-Interlaken 2 h (Swiss timetable)
    ['zermatt', 'zurich', 4.1, ['Visp']], // Zermatt-Visp 1.2 h, a change, Visp-Zurich 2.1 h (Swiss timetable, 2027)
    ['taipei', 'kaohsiung', 1.6, []], // THSR 95 min (Wikivoyage, Taiwan); Seat61 1h40 limited-stop
    ['taipei', 'hualien', 2, []], // TRA Puyuma / Tze Chiang express, 2 to 3 h (Wikivoyage, Hualien)
    ['taichung', 'kaohsiung', 0.8, []], // THSR as little as 45 min (Wikivoyage, Taichung)
    ['tainan', 'kaohsiung', 0.5, []], // TRA about 30 min (Wikivoyage, Kaohsiung)
    ['hong-kong', 'beijing', 8.2, []], // G79/G80 daytime trains, 8 h 10 min (Wikivoyage, Hong Kong)
    ['hong-kong', 'shanghai', 8.5, []], // G99/G100 daytime trains, 8.5 h (Wikivoyage, Hong Kong)
    ['mumbai', 'jaipur', 16.9, []], // 12955/12956 Superfast Express, 16 h 55 min (Wikipedia)
    ['mumbai', 'delhi', 15.5, []], // 12951/12952 Tejas Rajdhani, 15 h 32 min (Wikipedia)
    ['delhi', 'jaipur', 3.5, []], // 20977 Vande Bharat, 3 h 32 min (Wikipedia, New Delhi-Jaipur main line)
    ['casablanca', 'rabat', 0.8, []], // Al Boraq 50 min (Wikipedia, Rail transport in Morocco); TNR and Al Atlas about 1 h
    ['casablanca', 'fez', 3.5, []], // 3.5 h from Casablanca (Wikivoyage, Fez)
    ['rabat', 'fez', 2.8, []], // 2 h 45 min (Wikivoyage, Fez)
    ['casablanca', 'marrakech', 2.7, []], // 2 h 39 min (Wikivoyage, Morocco)
    ['rabat', 'marrakech', 4, []], // about 4 h (Wikivoyage, Rabat)
    ['fez', 'marrakech', 7, ['Casablanca']], // 7 h direct trains via Casablanca Voyageurs (Wikivoyage, Fez); the graph changes there
    ['hanoi', 'hue', 12.5, []], // SE3 Hanoi 19:20 -> Hue 07:50, 12 h 30 min (Seat61 2027 southbound)
    ['hanoi', 'hoi-an', 15.1, []], // SE3 Hanoi 19:20 -> Da Nang 10:28, 15 h 08 min (Seat61 2027)
    ['hanoi', 'ho-chi-minh-city', 32.4, ['Hoi An']], // via Da Nang (Hoi An's node): 15.1 h + a change + 16.5 h; the direct SE1 is 32 h 45 min
    ['hue', 'hoi-an', 2.5, []], // SE2 Da Nang 13:21 -> Hue 15:49, 2 h 28 min; Wikivoyage Da Nang: "around 2½ hr"
    ['hue', 'ho-chi-minh-city', 19.2, []], // SE2 Saigon 20:35 -> Hue 15:49, 19 h 14 min (Seat61 2027)
    ['hoi-an', 'ho-chi-minh-city', 16.5, []], // SE2 Saigon 20:35 -> Da Nang 13:06, 16 h 31 min (Seat61 2027)
    ['berlin', 'vienna', 8, []], // direct ICE 92/93 and Berlin-Prague-Vienna Railjet, 8 h (Wikivoyage, Vienna)
    ['frankfurt', 'vienna', 6.5, []], // Railjet Express, 6.5 h, six daily (Wikivoyage, Vienna)
    ['berlin', 'budapest', 11, []], // one direct train via Brno, Prague and Dresden, 11 h (Wikivoyage, Budapest)
    ['florence', 'naples', 2.8, []], // direct Frecciarossa, 2 h 50 min (Wikivoyage, Florence)
    ['seville', 'valencia', 3.8, []], // direct AVE avoiding Madrid, 3 h 50 min (Wikipedia, High-speed rail in Spain)
    ['tokyo', 'hiroshima', 3.8, []], // Nozomi about 3 h 45 min (Wikivoyage, Hiroshima); Seat61 table 4 h 01 min
    ['kyoto', 'hiroshima', 1.6, []], // Nozomi 1 h 36 min (Seat61, Japan)
    ['milan', 'naples', 4.1, []], // direct Italo 4 h 08 min; Trenitalia "from 4 h 20 minutes"
    ['venice', 'naples', 5, []], // direct Italo 4 h 59 min
    ['berlin', 'paris', 7.8, []], // direct ICE 3, Berlin Hbf 07:05 -> Paris Gare de l'Est 14:50, 7 h 45 min (Seat61, 2027)
    ['berlin', 'copenhagen', 7.1, []], // direct ComfortJet, Copenhagen 06:13 -> Berlin Hbf 13:21, 7 h 08 min (Seat61, 2027)
    ['berlin', 'basel', 7.3, []], // direct ICE every 2 h, 7 h 20 min centre to centre (Seat61, 2027)
    ['berlin', 'bern', 8.5, []], // direct ICE with 0 changes, 8 h 27 min (Seat61, 2027)
    ['copenhagen', 'prague', 11.2, []], // direct ComfortJet, 06:13 -> Prague Hlavni 17:25, 11 h 12 min (Seat61, 2027)
    ['hamburg', 'prague', 5.7, []], // direct ComfortJet, Hamburg Hbf 09:34 -> Prague Holesovice 15:15, 5 h 41 min (Seat61, 2027)
  ];
  for (const [a, b, hours, via] of reference) {
    const r = railRoute(a, b)!;
    assert.ok(r, `${a}-${b} has no route`);
    assert.ok(Math.abs(r.hours - hours) <= 0.3, `${a}-${b}: ${r.hours} h on the rails, expected about ${hours} h`);
    assert.deepEqual(r.via, via, `${a}-${b} changes at ${r.via.join(', ')}`);
    assert.equal(railRoute(b, a)!.hours, r.hours, `${a}-${b} is not symmetric`);
  }
});

test('detours that used to look like short trains are now long, or not offered at all', () => {
  // Straight-line times before the change: Lisbon-Madrid 3.5 h, Lisbon-Seville 2.3 h, Munich-Venice 2.3 h.
  const madrid = planTrip({ destinations: ['Lisbon', 'Madrid'], days: 6 }).legs[0];
  assert.equal(madrid.mode, 'flight', 'no through train Lisbon-Madrid');
  assert.ok(madrid.alternatives![0].hours >= 10);
  const seville = planTrip({ destinations: ['Lisbon', 'Seville'], days: 6, travelMode: 'train' });
  assert.equal(seville.legs[0].mode, 'flight');
  assert.equal(seville.legs[0].alternatives, undefined, 'a 14 h rail trip is not a day trip option');
  assert.ok(seville.warnings.some((w) => w.startsWith('No practical train for Lisbon to Seville')));
  // The direct Munich-Venice train takes 9 h (Wikivoyage, Munich), so the route changes at Verona.
  const venice = planTrip({ destinations: ['Munich', 'Venice'], days: 6, travelMode: 'train' }).legs[0];
  assert.equal(venice.mode, 'train');
  assert.deepEqual(venice.via, ['Verona']);
  assert.ok(venice.hours >= 7.5 && venice.hours <= 8.5, `Munich-Venice ${venice.hours} h (via Verona, about 7.4 h on the rails)`);
});

test('the default mode follows door-to-door train time and the train is an option only within a day', () => {
  const rail = allDestinations().filter((d) => RAIL_NETWORK[d.countryCode]);
  for (const a of rail) {
    for (const b of rail) {
      if (a.id >= b.id) continue;
      const leg = planTrip({ destinations: [a.id, b.id], days: 4, optimizeRoute: false }).legs[0];
      const km = haversineKm(a, b);
      const train = trainTrip(a, b, km);
      const where = `${a.id}-${b.id}`;
      if (leg.mode === 'train') assert.ok(leg.hours <= TRAIN_DEFAULT_MAX_HOURS, `${where}: a ${leg.hours} h train leads`);
      const altTrain = leg.alternatives?.find((x) => x.mode === 'train');
      if (altTrain) assert.ok(altTrain.hours <= TRAIN_MAX_HOURS, `${where}: a ${altTrain.hours} h train is offered`);
      if (train && km >= 150 && train.hours > TRAIN_MAX_HOURS) assert.equal(leg.alternatives, undefined, `${where}: no alternative expected`);
      for (const t of [leg, ...(leg.alternatives ?? [])]) {
        if (t.mode !== 'train') assert.equal(t.via, undefined, `${where}: ${t.mode} with a via`);
        // Nothing on the network beats about 320 km/h on average over the straight line.
        else assert.ok(km / (t.hours - STATION_HOURS) <= 320, `${where}: ${t.hours} h is implausibly fast for ${Math.round(km)} km`);
      }
    }
  }
});

test('every shipped rail city is on the rail graph, at its dataset location', () => {
  const byNetwork = new Map<string, string[]>();
  for (const d of allDestinations()) {
    const net = RAIL_NETWORK[d.countryCode];
    if (net) byNetwork.set(net, [...(byNetwork.get(net) ?? []), d.id]);
  }
  for (const d of allDestinations()) {
    const net = RAIL_NETWORK[d.countryCode];
    if (!net || byNetwork.get(net)!.length < 2) continue; // a city alone on its network needs no links
    const node = RAIL_NODES[d.id];
    assert.ok(node, `${d.id} is in a rail country but not on the rail graph: add it to RAIL_NODES and RAIL_LINKS`);
    // 30 km, not 25: Hoi An has no station of its own, and its node is Da Nang station, 25.2 km from
    // the old town straight line (30 km by road), where the Reunification Express stops.
    assert.ok(haversineKm(node, d) <= 30, `${d.id}: rail node is ${Math.round(haversineKm(node, d))} km from the dataset point`);
    for (const other of byNetwork.get(net)!) {
      if (other !== d.id) assert.ok(railRoute(d.id, other), `${d.id} cannot reach ${other} by rail`);
    }
  }
  // The floor catches a slipped decimal, not a slow line: the slowest real link, Lucerne-Interlaken over
  // the Brunig pass (metre gauge, rack sections), covers its 53 km straight line at about 29 km/h.
  for (const [a, b, hours] of RAIL_LINKS) {
    assert.ok(RAIL_NODES[a] && RAIL_NODES[b], `link ${a}-${b} names an unknown node`);
    const km = haversineKm(RAIL_NODES[a], RAIL_NODES[b]);
    assert.ok(hours > 0 && km / hours <= 320 && km / hours >= 25, `link ${a}-${b}: ${hours} h for ${Math.round(km)} km`);
  }
});

test('cities on a network but off the graph fall back to a stretched straight line', () => {
  const a = { id: 'test-a', countryCode: 'FR' };
  const b = { id: 'test-b', countryCode: 'DE' };
  const t = trainTrip(a, b, 340)!;
  assert.equal(t.timetabled, false);
  assert.equal(t.km, 340 * FALLBACK_DETOUR);
  assert.equal(t.hours, Math.round(((340 * FALLBACK_DETOUR) / 170 + STATION_HOURS) * 10) / 10);
  assert.equal(trainTrip(a, { id: 'test-c', countryCode: 'US' }, 340), undefined, 'no shared network, no train');
  assert.equal(trainTrip({ id: 'seoul', countryCode: 'KR' }, { id: 'tokyo', countryCode: 'JP' }, 1159), undefined);
});

test('a train-mode arrival day is timed by the train, not by the flight it replaced', () => {
  // Before: arrival days were always timed with the auto-mode leg, so after a 10.6 h train from
  // Madrid the Louvre was booked at 13:50 (the flight's arrival), and any arrival was capped at 16:00.
  const t = planTrip({ destinations: ['Madrid', 'Paris', 'Rome'], days: 10, travelMode: 'train' });
  for (const d of t.days.filter((x) => x.travel)) {
    const leg = d.travel!;
    assert.equal(leg.mode, 'train');
    const arrives = 8 + leg.hours; // journeys leave at 08:00
    for (const s of d.stops) {
      const [h, m] = s.start.split(':').map(Number);
      assert.ok(h + m / 60 >= arrives, `${d.city}: ${s.name} at ${s.start}, but the train gets in about ${arrives.toFixed(1)}`);
    }
    // More than a working day on the rails leaves no daytime sights.
    if (leg.hours > 8) assert.ok(d.stops.every((s) => s.start >= '18:00'), `${d.city}: daytime stop after a ${leg.hours} h train`);
  }
});

// The durations are sourced, not live (see the header of rail.ts and data/SCHEMA.md, "Rail
// timetable"); this test only keeps the graph's shape sane.
test('the rail graph is sane: links positive, listed once, symmetric, inside one network, each network connected', () => {
  // Hubs are not destinations, so their country is given here; destination nodes use the dataset's.
  const HUB_COUNTRY: Record<string, string> = { verona: 'IT', frankfurt: 'DE', hamburg: 'DE', vigo: 'ES', tsuruga: 'JP', visp: 'CH', taichung: 'TW', tainan: 'TW', kaohsiung: 'TW', hualien: 'TW', delhi: 'IN' };
  const country = new Map(allDestinations().map((d) => [d.id, d.countryCode]));
  const networkOf = (id: string): string => {
    const cc = country.get(id) ?? HUB_COUNTRY[id];
    assert.ok(cc, `rail node ${id} is neither a destination nor a known hub: add it to HUB_COUNTRY`);
    const net = RAIL_NETWORK[cc];
    assert.ok(net, `rail node ${id} (${cc}) is in no rail network`);
    return net;
  };

  // Every link: a real, positive, finite duration between two different known nodes, listed once
  // (a-b and b-a would be two figures for one service), and inside a single network.
  const seen = new Set<string>();
  const linked = new Set<string>();
  for (const [a, b, hours] of RAIL_LINKS) {
    assert.ok(RAIL_NODES[a] && RAIL_NODES[b], `link ${a}-${b} names an unknown node`);
    assert.notEqual(a, b, `link ${a}-${b} goes nowhere`);
    assert.ok(Number.isFinite(hours) && hours > 0, `link ${a}-${b}: ${hours} h is not a positive duration`);
    const pair = [a, b].sort().join('|');
    assert.ok(!seen.has(pair), `link ${a}-${b} is listed twice (in one direction or the other)`);
    seen.add(pair);
    assert.equal(networkOf(a), networkOf(b), `link ${a}-${b} joins two networks`);
    linked.add(a).add(b);
  }
  for (const id of Object.keys(RAIL_NODES)) assert.ok(linked.has(id), `rail node ${id} has no link`);

  // Each network is one connected piece: a breadth-first walk from any node reaches every other.
  const byNetwork = new Map<string, string[]>();
  for (const id of Object.keys(RAIL_NODES)) byNetwork.set(networkOf(id), [...(byNetwork.get(networkOf(id)) ?? []), id]);
  for (const [net, nodes] of byNetwork) {
    const reached = new Set([nodes[0]]);
    for (const queue = [nodes[0]]; queue.length; ) {
      const at = queue.shift()!;
      for (const [a, b] of RAIL_LINKS) {
        const next = a === at ? b : b === at ? a : undefined;
        if (next && !reached.has(next)) reached.add(next) && queue.push(next);
      }
    }
    assert.deepEqual(nodes.filter((n) => !reached.has(n)), [], `the ${net} rail network is not connected from ${nodes[0]}`);
  }

  // Routes are symmetric: the same time, length and changes (reversed) in both directions.
  const ids = Object.keys(RAIL_NODES);
  let pairs = 0;
  for (const a of ids) {
    for (const b of ids) {
      if (a >= b || networkOf(a) !== networkOf(b)) continue;
      const there = railRoute(a, b);
      const back = railRoute(b, a);
      assert.ok(there && back, `${a} and ${b} share a network but have no route`);
      assert.ok(there.hours > 0, `${a} to ${b}: ${there.hours} h`);
      assert.equal(back.hours, there.hours, `${a}-${b}: ${there.hours} h one way, ${back.hours} h back`);
      assert.ok(Math.abs(back.km - there.km) < 1e-6, `${a}-${b}: ${there.km} km one way, ${back.km} km back`);
      assert.deepEqual([...back.via].reverse(), there.via, `${a}-${b}: changes differ by direction`);
      pairs++;
    }
  }
  const expected = [...byNetwork.values()].reduce((n, nodes) => n + (nodes.length * (nodes.length - 1)) / 2, 0);
  assert.equal(pairs, expected, 'every pair of nodes on a network should have been checked');
  assert.ok(pairs >= 250, `the graph should hold a few hundred pairs, got ${pairs}`);
});

test('every link has its source in the rail record, and the record matches the graph', () => {
  const record = JSON.parse(readFileSync(join(root, 'data', 'sources', '2026-12-21-rail.json'), 'utf8')) as {
    summary: { links: number; matches: number; corrected: number; unverified: number };
    links: Array<{ from: string; to: string; hours: number; status: string; source?: { url: string; quote: string; hours: number } }>;
  };
  const byKey = new Map(record.links.map((l) => [railLinkKey(l.from, l.to), l]));
  assert.equal(record.links.length, RAIL_LINKS.length, 'one record per link');
  const unverified = new Set(UNVERIFIED_RAIL_LINKS.map(([a, b]) => railLinkKey(a, b)));
  for (const [a, b, hours] of RAIL_LINKS) {
    const rec = byKey.get(railLinkKey(a, b));
    assert.ok(rec, `${a}-${b} has no record in data/sources/2026-12-21-rail.json`);
    assert.equal(rec.hours, hours, `${a}-${b}: the graph says ${hours} h, the record ${rec.hours} h`);
    if (rec.status === 'unverified') assert.ok(unverified.has(railLinkKey(a, b)), `${a}-${b} is unverified in the record but not in UNVERIFIED_RAIL_LINKS`);
    else {
      assert.ok(!unverified.has(railLinkKey(a, b)), `${a}-${b} has a source but is listed as unverified`);
      const src = rec.source;
      assert.ok(src && src.url.startsWith('https://') && src.quote, `${a}-${b}: no source`);
      // Matches are within 15 minutes or 10% of the source; corrections take the source's figure.
      assert.ok(Math.abs(hours - src.hours) <= Math.max(0.25, 0.1 * src.hours) + 1e-9, `${a}-${b}: ${hours} h is off the source's ${src.hours} h`);
    }
  }
  assert.equal(RAIL_LINKS_VERIFIED, record.summary.matches + record.summary.corrected);
  assert.equal(UNVERIFIED_RAIL_LINKS.length, record.summary.unverified);
});

test('the rail record keeps every other statement with its revision, and the not-carried Hanoi-Saigon SE1', () => {
  const record = JSON.parse(readFileSync(join(root, 'data', 'sources', '2026-12-21-rail.json'), 'utf8')) as {
    notCarried?: Array<{
      from: string;
      to: string;
      hours: number;
      status: string;
      reason: string;
      source: { url: string; quote: string; hours: number };
      otherStatements?: Array<{ url: string; quote: string; revision?: number; revisionTime?: string }>;
    }>;
    links: Array<{
      from: string;
      to: string;
      source?: { url: string };
      otherStatements?: Array<{ url: string; quote: string; revision?: number; revisionTime?: string }>;
    }>;
  };
  // Every other statement, on a link or on a service that was not carried, says where it came from: a URL
  // and the quoted statement, and for a wiki page the revision and its timestamp, so a quote can be re-read.
  for (const entry of [...record.links, ...(record.notCarried ?? [])]) {
    for (const s of entry.otherStatements ?? []) {
      assert.ok(s.url.startsWith('https://') && s.quote.length > 10, `${entry.from}-${entry.to}: other statement without a url or quote`);
      if (/wikivoyage\.org|wikipedia\.org/.test(s.url)) {
        assert.ok(Number.isInteger(s.revision) && s.revision! > 0, `${entry.from}-${entry.to}: ${s.url} has no revision`);
        assert.match(s.revisionTime ?? '', /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/, `${entry.from}-${entry.to}: ${s.url} has no revisionTime`);
      }
    }
  }
  // Every service recorded as not carried must really be slower than the graph's route for its pair,
  // otherwise a direct link would be chosen and leaving it out would be wrong.
  for (const n of record.notCarried ?? []) {
    const via = railRoute(n.from, n.to);
    assert.ok(via, `not-carried ${n.from}-${n.to} has no route in the graph`);
    assert.ok(n.hours > via.hours, `the not-carried ${n.from}-${n.to} (${n.hours} h) should be slower than the graph's ${via.hours} h`);
  }
  // Hanoi-Ho Chi Minh City: the direct SE1 is 32 h 45 min, slower than the graph's route via Hoi An (Da Nang),
  // so it is not a link. The record keeps its Seat61 row and the older cross-checks the r25 pass read (the r25
  // log says they are recorded; an r26 QA pass found the record did not hold them).
  const direct = record.notCarried?.find((n) => n.from === 'hanoi' && n.to === 'ho-chi-minh-city');
  assert.ok(direct, 'the direct Hanoi-Ho Chi Minh City SE1 is recorded under notCarried');
  assert.equal(direct.status, 'not carried');
  assert.equal(direct.hours, 32.75, 'SE1 Hanoi 21:45 day 1 to Saigon 06:30 day 3 is 32 h 45 min');
  assert.equal(direct.source.url, 'https://www.seat61.com/vietnam.htm');
  assert.match(direct.source.quote, /SE1 Hanoi depart 21:45 day 1; Saigon arrive 06:30 day 3/);
  const via = railRoute('hanoi', 'ho-chi-minh-city')!;
  assert.deepEqual(via.via, ['Hoi An']);
  assert.ok(direct.hours > via.hours, `the not-carried direct SE1 (${direct.hours} h) should be slower than the route via Hoi An (${via.hours} h)`);
  const statements = direct.otherStatements ?? [];
  for (const [page, revision] of [
    ['Ho Chi Minh City', 5468515],
    ['Hanoi', 5451557],
    ['Vietnam', 5466157],
    ['North%E2%80%93South_railway_(Vietnam)', 1392689414],
  ] as const) {
    const s = statements.find((x) => x.url.includes(page));
    assert.ok(s, `the record holds the ${page} cross-check`);
    assert.equal(s.revision, revision, `${page}: revision`);
    assert.ok(s.quote.length > 20, `${page}: quote`);
  }
  // Berlin-Zurich: the direct ICE takes 8 h 34 min, slower than the graph's route via Munich (4.0 + a change
  // + 3.5 = 8.25 h, 8.3 h), so a direct 8.6 h link could never be chosen and it is not carried.
  const bz = record.notCarried?.find((n) => n.from === 'berlin' && n.to === 'zurich');
  assert.ok(bz, 'the direct Berlin-Zurich ICE is recorded under notCarried');
  assert.equal(bz.status, 'not carried');
  assert.equal(bz.hours, 8.57);
  assert.equal(bz.source.url, 'https://www.seat61.com/international-trains/trains-from-Berlin.htm');
  assert.match(bz.source.quote, /Berlin to Zurich 8h34/);
  const bzVia = railRoute('berlin', 'zurich')!;
  assert.deepEqual(bzVia.via, ['Munich']);
  assert.ok(bz.hours > bzVia.hours, `the not-carried direct Berlin-Zurich ICE (${bz.hours} h) should be slower than the route via Munich (${bzVia.hours} h)`);
  // Hamburg-Stockholm: the direct Snalltaget day train takes 11 h 29 min, slower than the graph's route
  // via Copenhagen (4.8 + a change + 5.0 = 10.55 h, 10.6 h), so a direct 11.5 h link could never be chosen.
  const hs = record.notCarried?.find((n) => n.from === 'hamburg' && n.to === 'stockholm');
  assert.ok(hs, 'the direct Hamburg-Stockholm Snalltaget day train is recorded under notCarried');
  assert.equal(hs.status, 'not carried');
  assert.equal(hs.hours, 11.48);
  assert.equal(hs.source.url, 'https://www.seat61.com/international-trains/trains-from-Hamburg.htm');
  assert.match(hs.source.quote, /leaving Hamburg Hbf at 09:48, arriving Malmö Central 15:50 & Stockholm Central 21:17/);
  const hsVia = railRoute('hamburg', 'stockholm')!;
  assert.deepEqual(hsVia.via, ['Copenhagen']);
  assert.ok(hs.hours > hsVia.hours, `the not-carried direct Hamburg-Stockholm train (${hs.hours} h) should be slower than the route via Copenhagen (${hsVia.hours} h)`);
  // The five carried Vietnamese links are the Seat61-derived Reunification Express times.
  const vn = record.links.filter((l) => ['hanoi', 'hue', 'hoi-an', 'ho-chi-minh-city'].includes(l.from) && ['hanoi', 'hue', 'hoi-an', 'ho-chi-minh-city'].includes(l.to));
  assert.equal(vn.length, 5);
  for (const l of vn) assert.equal(l.source?.url, 'https://www.seat61.com/vietnam.htm', `${l.from}-${l.to}: source`);
});

test('Taiwan and Hong Kong are on the rail graph: THSR and TRA from Taipei, High Speed Rail from West Kowloon', () => {
  // Only Taipei is a Taiwan destination so far, so the other Taiwanese cities are hubs on the graph
  // (not destinations) and a route from Taipei runs over the sourced links to them.
  assert.equal(RAIL_NETWORK.TW, 'taiwan');
  assert.equal(RAIL_NETWORK.HK, RAIL_NETWORK.CN, 'Hong Kong High Speed Rail joins the mainland network');
  const kaohsiung = railRoute('taipei', 'kaohsiung')!;
  assert.equal(kaohsiung.hours, 1.6);
  assert.equal(kaohsiung.verified, true);
  assert.deepEqual(kaohsiung.via, []);
  assert.equal(railRoute('taipei', 'hualien')!.hours, 2);
  assert.equal(railRoute('taipei', 'tainan')!.hours, 1.8);
  // Hong Kong to the mainland: the daytime trains take 8 h 10 min to Beijing and 8½ hr to Shanghai.
  const beijing = planTrip({ destinations: ['Hong Kong', 'Beijing'], days: 6 }).legs[0];
  assert.equal(beijing.mode, 'flight', '8.7 h door to door by train is longer than the flight');
  assert.equal(beijing.alternatives?.[0]?.mode, 'train');
  assert.equal(beijing.alternatives?.[0]?.hours, 8.7);
  const shanghai = planTrip({ destinations: ['Hong Kong', 'Shanghai'], days: 6, travelMode: 'train' }).legs[0];
  assert.equal(shanghai.mode, 'train');
  assert.equal(shanghai.hours, 9);
  assert.equal(shanghai.via, undefined, 'a direct G99/G100');
  // Taiwan is still its own network: no train across the Taiwan Strait.
  assert.equal(trainTrip({ id: 'taipei', countryCode: 'TW' }, { id: 'shanghai', countryCode: 'CN' }, 680), undefined);
});

test('India is on the rail graph: Rajdhani and Vande Bharat links from Mumbai and Jaipur, with New Delhi as a hub', () => {
  // Mumbai and Jaipur are the Indian destinations; New Delhi is a hub on the graph (not a destination
  // yet), so the network is Mumbai-Jaipur direct, Mumbai-New Delhi and New Delhi-Jaipur.
  assert.equal(RAIL_NETWORK.IN, 'india');
  const mj = railRoute('mumbai', 'jaipur')!;
  assert.equal(mj.hours, 16.9);
  assert.equal(mj.verified, true);
  assert.deepEqual(mj.via, [], 'the direct 12955/12956 takes 16.9 h; via New Delhi is 15.5 + 0.75 + 3.5 = 19.75 h');
  assert.equal(railRoute('mumbai', 'delhi')!.hours, 15.5);
  assert.equal(railRoute('delhi', 'jaipur')!.hours, 3.5);
  // New Delhi-Jaipur is a same-day train: 4.0 h door to door, inside the 7-hour threshold that leads by train.
  const dj = trainTrip({ id: 'delhi', countryCode: 'IN' }, { id: 'jaipur', countryCode: 'IN' }, 240)!;
  assert.equal(dj.hours, 4);
  assert.equal(dj.timetabled, true);
  // Mumbai-Jaipur and Mumbai-New Delhi are long: 17.4 h and 16 h door to door, beyond the 12-hour limit,
  // so a trip flies by default, is offered no train, and asked for the train warns instead of booking one.
  const mjTrip = planTrip({ destinations: ['Mumbai', 'Jaipur'], days: 6 });
  assert.equal(mjTrip.legs[0].mode, 'flight');
  assert.equal(mjTrip.legs[0].alternatives, undefined, 'a 17.4 h train is not offered beside a flight');
  const mjRail = planTrip({ destinations: ['Mumbai', 'Jaipur'], days: 6, travelMode: 'train' });
  assert.equal(mjRail.legs[0].mode, 'flight');
  assert.ok(mjRail.warnings.some((w) => w.startsWith('No practical train for Mumbai to Jaipur')));
  // The Rajdhani leg itself is the sourced 15.5 h, so Mumbai-New Delhi is 16 h door to door, also beyond 12 h.
  const md = railRoute('mumbai', 'delhi')!;
  assert.ok(md.hours + STATION_HOURS > TRAIN_MAX_HOURS, `Mumbai-New Delhi ${md.hours + STATION_HOURS} h door to door`);
  // India is its own network: no train to China or anywhere else.
  assert.equal(trainTrip({ id: 'mumbai', countryCode: 'IN' }, { id: 'shanghai', countryCode: 'CN' }, 4500), undefined);
});

test('Morocco is on the rail graph: four ONCF destinations, five sourced links from Casablanca and Rabat', () => {
  // All four Moroccan destinations are on ONCF's network, so all four are nodes of the morocco network.
  assert.equal(RAIL_NETWORK.MA, 'morocco');
  const cr = railRoute('casablanca', 'rabat')!;
  assert.equal(cr.hours, 0.8);
  assert.equal(cr.verified, true);
  assert.deepEqual(cr.via, []);
  assert.equal(railRoute('casablanca', 'fez')!.hours, 3.5);
  assert.equal(railRoute('rabat', 'fez')!.hours, 2.8);
  assert.equal(railRoute('casablanca', 'marrakech')!.hours, 2.7);
  assert.equal(railRoute('rabat', 'marrakech')!.hours, 4);
  // Fez-Marrakech: the direct trains run via Casablanca Voyageurs, and the graph changes there too:
  // 3.5 h + a change + 2.7 h = 6.95 h, 7.0 h, the 7 h the guides state.
  const fm = railRoute('fez', 'marrakech')!;
  assert.equal(fm.hours, 7);
  assert.equal(fm.verified, true);
  assert.deepEqual(fm.via, ['Casablanca']);
  // Every pair is a train inside the 12-hour limit, and five of the six lead by train (1.3 to 4.5 h door to
  // door); Fez-Marrakech at 7.5 h door to door is past the 7-hour train-leads threshold, so it flies by
  // default and the train is offered beside the flight.
  const casa = planTrip({ destinations: ['Casablanca', 'Fez'], days: 4 }).legs[0];
  assert.equal(casa.mode, 'train');
  assert.equal(casa.hours, 4);
  const cm = planTrip({ destinations: ['Casablanca', 'Marrakech'], days: 4 }).legs[0];
  assert.equal(cm.mode, 'train');
  assert.equal(cm.hours, 3.2);
  const rf = planTrip({ destinations: ['Rabat', 'Fez'], days: 4 }).legs[0];
  assert.equal(rf.mode, 'train');
  assert.equal(rf.hours, 3.3);
  const rm = planTrip({ destinations: ['Rabat', 'Marrakech'], days: 4 }).legs[0];
  assert.equal(rm.mode, 'train');
  assert.equal(rm.hours, 4.5);
  const fmTrip = planTrip({ destinations: ['Fez', 'Marrakech'], days: 4 }).legs[0];
  assert.equal(fmTrip.mode, 'flight', '7.5 h door to door is past the 7-hour threshold');
  assert.equal(fmTrip.alternatives?.[0]?.mode, 'train');
  assert.equal(fmTrip.alternatives?.[0]?.hours, 7.5);
  assert.deepEqual(fmTrip.alternatives?.[0]?.via, ['Casablanca']);
  // Morocco is its own network: no train across the Strait of Gibraltar to Lisbon or Madrid.
  assert.equal(trainTrip({ id: 'casablanca', countryCode: 'MA' }, { id: 'lisbon', countryCode: 'PT' }, 560), undefined);
  assert.equal(trainTrip({ id: 'rabat', countryCode: 'MA' }, { id: 'madrid', countryCode: 'ES' }, 760), undefined);
});

test('Vietnam is on the rail graph: the North-South railway from Hanoi to Ho Chi Minh City, with Hoi An at Da Nang station', () => {
  // Hanoi, Hue, Hoi An and Ho Chi Minh City are all destinations. Hoi An has no station, so its node
  // is Da Nang station, which Seat61's timetable labels "Danang (for Hoi An)"; the links are the
  // fastest direct Reunification Express trains in Seat61's 2027 timetable, either direction.
  assert.equal(RAIL_NETWORK.VN, 'vietnam');
  const hh = railRoute('hanoi', 'hue')!;
  assert.equal(hh.hours, 12.5);
  assert.equal(hh.verified, true);
  assert.deepEqual(hh.via, []);
  assert.equal(railRoute('hanoi', 'hoi-an')!.hours, 15.1);
  assert.equal(railRoute('hue', 'hoi-an')!.hours, 2.5);
  assert.equal(railRoute('hue', 'ho-chi-minh-city')!.hours, 19.2);
  assert.equal(railRoute('hoi-an', 'ho-chi-minh-city')!.hours, 16.5);
  // Hanoi-Ho Chi Minh City changes at Hoi An (Da Nang station): 15.1 + 0.75 + 16.5 = 32.35 h,
  // 32.4 h, just under the direct SE1's 32 h 45 min (Seat61 2027), so the direct link is not carried.
  const hc = railRoute('hanoi', 'ho-chi-minh-city')!;
  assert.equal(hc.hours, 32.4);
  assert.equal(hc.verified, true);
  assert.deepEqual(hc.via, ['Hoi An']);
  assert.equal(railRoute('hanoi', 'ho-chi-minh-city')!.hours + STATION_HOURS, 32.9);
  // Hue-Hoi An is the one same-day train: 2.5 h on the rails, 3.0 h door to door, inside the
  // 7-hour threshold that offers the train; the 2 h drive is quicker, so auto mode drives and
  // offers the train beside it, and train mode takes it.
  const hueHoiAn = planTrip({ destinations: ['Hue', 'Hoi An'], days: 4 }).legs[0];
  assert.equal(hueHoiAn.mode, 'drive');
  assert.equal(hueHoiAn.hours, 2);
  assert.equal(hueHoiAn.alternatives?.[0]?.mode, 'train');
  assert.equal(hueHoiAn.alternatives?.[0]?.hours, 3);
  assert.equal(planTrip({ destinations: ['Hue', 'Hoi An'], days: 4, travelMode: 'train' }).legs[0].hours, 3);
  // The long pairs are sleeper trains past the 12-hour train limit: they fly by default, are offered
  // no train, and asked for the train warn instead of booking one.
  const hanoiHue = planTrip({ destinations: ['Hanoi', 'Hue'], days: 4 });
  assert.equal(hanoiHue.legs[0].mode, 'flight');
  assert.equal(hanoiHue.legs[0].alternatives, undefined, 'a 13.0 h train is not offered beside a flight');
  const hanoiHueRail = planTrip({ destinations: ['Hanoi', 'Hue'], days: 4, travelMode: 'train' });
  assert.equal(hanoiHueRail.legs[0].mode, 'flight');
  assert.ok(hanoiHueRail.warnings.some((w) => w.startsWith('No practical train for Hanoi to Hue')));
  const hanoiHcmc = railRoute('hanoi', 'ho-chi-minh-city')!;
  assert.ok(hanoiHcmc.hours + STATION_HOURS > TRAIN_MAX_HOURS, `Hanoi-Ho Chi Minh City ${hanoiHcmc.hours + STATION_HOURS} h door to door`);
  // Vietnam is its own network: no train to China or anywhere else.
  assert.equal(trainTrip({ id: 'hanoi', countryCode: 'VN' }, { id: 'shanghai', countryCode: 'CN' }, 1900), undefined);
  assert.equal(trainTrip({ id: 'ho-chi-minh-city', countryCode: 'VN' }, { id: 'bangkok', countryCode: 'TH' }, 720), undefined);
});

test('Europe has direct links between existing cities: Berlin-Vienna, Frankfurt-Vienna, Berlin-Budapest, Florence-Naples and Seville-Valencia', () => {
  // Five direct services that replace a slower route with a change on the European network.
  const bv = railRoute('berlin', 'vienna')!;
  assert.equal(bv.hours, 8);
  assert.equal(bv.verified, true);
  assert.deepEqual(bv.via, [], 'the direct ICE/Railjet, not 4.0 + a change + 4.0 = 8.75 h via Munich');
  assert.equal(railRoute('frankfurt', 'vienna')!.hours, 6.5);
  assert.deepEqual(railRoute('frankfurt', 'vienna')!.via, []);
  assert.equal(railRoute('berlin', 'budapest')!.hours, 11);
  assert.deepEqual(railRoute('berlin', 'budapest')!.via, []);
  const fn = railRoute('florence', 'naples')!;
  assert.equal(fn.hours, 2.8);
  assert.deepEqual(fn.via, [], 'the direct Frecciarossa, not 1.5 + a change + 1.0 = 3.25 h via Rome');
  const sv = railRoute('seville', 'valencia')!;
  assert.equal(sv.hours, 3.8);
  assert.deepEqual(sv.via, [], 'the direct AVE avoiding Madrid, not 2.3 + a change + 1.6 = 4.65 h via Madrid');
  // Frankfurt-Vienna also shortens the trips into Vienna from Brussels, Amsterdam and London, which now
  // change at Frankfurt instead of going via Munich (or Paris).
  assert.equal(railRoute('brussels', 'vienna')!.hours, 10.3);
  assert.deepEqual(railRoute('brussels', 'vienna')!.via, ['Frankfurt']);
  assert.equal(railRoute('amsterdam', 'vienna')!.hours, 11.3);
  assert.deepEqual(railRoute('amsterdam', 'vienna')!.via, ['Frankfurt']);
  assert.equal(railRoute('london', 'vienna')!.hours, 13);
  assert.deepEqual(railRoute('london', 'vienna')!.via, ['Brussels', 'Frankfurt']);
  // Door to door: Frankfurt-Vienna is 7.0 h, exactly on the train-leads threshold; Florence-Naples 3.3 h
  // and Seville-Valencia 4.3 h lead by train; Berlin-Vienna 8.5 h and Berlin-Budapest 11.5 h fly by
  // default with the direct train offered beside the flight.
  const fv = trainTrip({ id: 'frankfurt', countryCode: 'DE' }, { id: 'vienna', countryCode: 'AT' }, haversineKm(RAIL_NODES.frankfurt, RAIL_NODES.vienna))!;
  assert.equal(fv.hours, 7);
  assert.equal(fv.verified, true);
  const florence = planTrip({ destinations: ['Florence', 'Naples'], days: 4 }).legs[0];
  assert.equal(florence.mode, 'train');
  assert.equal(florence.hours, 3.3);
  assert.equal(florence.via, undefined);
  const seville = planTrip({ destinations: ['Seville', 'Valencia'], days: 4 }).legs[0];
  assert.equal(seville.mode, 'train');
  assert.equal(seville.hours, 4.3);
  assert.equal(seville.via, undefined);
  const berlinVienna = planTrip({ destinations: ['Berlin', 'Vienna'], days: 4 }).legs[0];
  assert.equal(berlinVienna.mode, 'flight', '8.5 h door to door is past the 7-hour train-leads threshold');
  assert.equal(berlinVienna.alternatives?.[0]?.mode, 'train');
  assert.equal(berlinVienna.alternatives?.[0]?.hours, 8.5);
  assert.equal(berlinVienna.alternatives?.[0]?.via, undefined);
  const berlinBudapest = planTrip({ destinations: ['Berlin', 'Budapest'], days: 4 }).legs[0];
  assert.equal(berlinBudapest.mode, 'flight');
  assert.equal(berlinBudapest.alternatives?.[0]?.mode, 'train');
  assert.equal(berlinBudapest.alternatives?.[0]?.hours, 11.5);
  assert.equal(berlinBudapest.alternatives?.[0]?.via, undefined);
});

test('Japan\'s remaining direct Shinkansen links: Tokyo-Hiroshima and Kyoto-Hiroshima', () => {
  // Two direct Nozomi services that replace slower routes with a change at Osaka.
  const th = railRoute('tokyo', 'hiroshima')!;
  assert.equal(th.hours, 3.8);
  assert.equal(th.verified, true);
  assert.deepEqual(th.via, [], 'the direct Nozomi, not 2.5 + a change + 1.3 = 4.55 h via Osaka');
  const kh = railRoute('kyoto', 'hiroshima')!;
  assert.equal(kh.hours, 1.6);
  assert.equal(kh.verified, true);
  assert.deepEqual(kh.via, [], 'the direct Nozomi, not 0.5 + a change + 1.3 = 2.55 h via Osaka');
  // Kanazawa still changes at Tsuruga: no direct Hokuriku Shinkansen to Kyoto or Osaka since 2024.
  assert.deepEqual(railRoute('kyoto', 'kanazawa')!.via, ['Tsuruga']);
  assert.equal(railRoute('kyoto', 'kanazawa')!.hours, 2.4);
  // Tokyo-Hiroshima: 4.3 h door to door, inside the 7-hour threshold that leads by train, with the flight
  // offered beside it; Kyoto-Hiroshima is 2.1 h door to door and leads by train.
  const tokyo = planTrip({ destinations: ['Tokyo', 'Hiroshima'], days: 4 }).legs[0];
  assert.equal(tokyo.mode, 'train');
  assert.equal(tokyo.hours, 4.3);
  assert.equal(tokyo.via, undefined);
  assert.equal(tokyo.alternatives?.[0]?.mode, 'flight');
  const kyoto = planTrip({ destinations: ['Kyoto', 'Hiroshima'], days: 4 }).legs[0];
  assert.equal(kyoto.mode, 'train');
  assert.equal(kyoto.hours, 2.1);
  assert.equal(kyoto.via, undefined);
  // Straight-line distances the r27 log's door-to-door lines quote.
  assert.equal(tokyo.distanceKm, 681);
  assert.equal(kyoto.distanceKm, 311);
  // Hiroshima-Hakone now goes through Tokyo: 3.8 + a change + 1.4 = 5.95 h, 6.0 h (was 6.7 h via Osaka and Tokyo).
  const hakone = railRoute('hiroshima', 'hakone')!;
  assert.equal(hakone.hours, 6);
  assert.deepEqual(hakone.via, ['Tokyo']);
});

test('Europe gains direct Milan-Naples, Venice-Naples and Berlin-Paris', () => {
  // Three direct services that replace a slower route with a change.
  const mn = railRoute('milan', 'naples')!;
  assert.equal(mn.hours, 4.1);
  assert.equal(mn.verified, true);
  assert.deepEqual(mn.via, [], 'the direct Italo/Frecciarossa, not 3.2 + a change + 1.0 = 4.95 h via Rome');
  const vn = railRoute('venice', 'naples')!;
  assert.equal(vn.hours, 5);
  assert.equal(vn.verified, true);
  assert.deepEqual(vn.via, [], 'the direct Italo/Frecciarossa, not 3.8 + a change + 1.0 = 5.55 h via Rome');
  const bp = railRoute('berlin', 'paris')!;
  assert.equal(bp.hours, 7.8);
  assert.equal(bp.verified, true);
  assert.deepEqual(bp.via, [], 'the direct ICE 3, not 4.1 + a change + 3.8 = 8.65 h via Frankfurt');
  // Milan-Naples also shortens trips into Naples from Zurich, Geneva and Frankfurt, all changing at Milan.
  assert.equal(railRoute('zurich', 'naples')!.hours, 8.2);
  assert.deepEqual(railRoute('zurich', 'naples')!.via, ['Milan']);
  assert.equal(railRoute('geneva', 'naples')!.hours, 9.3);
  assert.deepEqual(railRoute('geneva', 'naples')!.via, ['Milan']);
  assert.equal(railRoute('frankfurt', 'naples')!.hours, 12.8);
  assert.deepEqual(railRoute('frankfurt', 'naples')!.via, ['Zurich', 'Milan']);
  // Door to door: Milan-Naples 4.6 h and Venice-Naples 5.5 h lead by train with the flight beside them;
  // Berlin-Paris 8.3 h is past the 7-hour threshold, so it flies by default with the direct train offered.
  const milan = planTrip({ destinations: ['Milan', 'Naples'], days: 4 }).legs[0];
  assert.equal(milan.mode, 'train');
  assert.equal(milan.hours, 4.6);
  assert.equal(milan.via, undefined);
  assert.equal(milan.alternatives?.[0]?.mode, 'flight');
  const venice = planTrip({ destinations: ['Venice', 'Naples'], days: 4 }).legs[0];
  assert.equal(venice.mode, 'train');
  assert.equal(venice.hours, 5.5);
  assert.equal(venice.via, undefined);
  const berlinParis = planTrip({ destinations: ['Berlin', 'Paris'], days: 4 }).legs[0];
  assert.equal(berlinParis.mode, 'flight');
  assert.equal(berlinParis.alternatives?.[0]?.mode, 'train');
  assert.equal(berlinParis.alternatives?.[0]?.hours, 8.3);
  assert.equal(berlinParis.alternatives?.[0]?.via, undefined);
  assert.equal(milan.distanceKm, 658, 'straight-line Milan-Naples (the r27 log had said 659 km)');
  assert.equal(venice.distanceKm, 535);
  assert.equal(berlinParis.distanceKm, 877, 'straight-line Berlin-Paris (the r27 log had said 875 km)');
  // Berlin-Zurich: the direct ICE is 8 h 34 min, slower than the graph's 8.3 h via Munich, so it is not carried.
  assert.equal(railRoute('berlin', 'zurich')!.hours, 8.3);
  assert.deepEqual(railRoute('berlin', 'zurich')!.via, ['Munich']);
  // Berlin-Basel: Basel is a destination and the graph routes it via Frankfurt in 7.9 h (the direct ICE is
  // 7 h 20 min, 7.3 h, so a later round could add it); Berlin-Interlaken is 10.6 h via Frankfurt and Basel.
  assert.equal(railRoute('berlin', 'basel')!.hours, 7.9);
  assert.deepEqual(railRoute('berlin', 'basel')!.via, ['Frankfurt']);
  assert.equal(railRoute('berlin', 'interlaken')!.hours, 10.6);
  assert.deepEqual(railRoute('berlin', 'interlaken')!.via, ['Frankfurt', 'Basel']);
});

test('Europe gains direct Berlin-Copenhagen, Berlin-Basel, Berlin-Bern, Copenhagen-Prague and Hamburg-Prague', () => {
  // Five direct services from Seat61's 2027 Berlin, Hamburg and Copenhagen pages that replace a slower
  // route with a change. Four are between destinations; Hamburg is a hub (not a destination), as
  // Frankfurt is, so Hamburg-Prague is a hub link like Frankfurt-Vienna.
  const bc = railRoute('berlin', 'copenhagen')!;
  assert.equal(bc.hours, 7.1);
  assert.equal(bc.verified, true);
  assert.deepEqual(bc.via, [], 'the direct ComfortJet, not 1.8 + a change + 4.8 = 7.35 h via Hamburg');
  const bb = railRoute('berlin', 'basel')!;
  assert.equal(bb.hours, 7.3);
  assert.equal(bb.verified, true);
  assert.deepEqual(bb.via, [], 'the direct ICE, not 4.1 + a change + 3.0 = 7.85 h via Frankfurt');
  const bern = railRoute('berlin', 'bern')!;
  assert.equal(bern.hours, 8.5);
  assert.equal(bern.verified, true);
  assert.deepEqual(bern.via, [], 'the direct ICE with 0 changes, not 9.5 h via Frankfurt and Basel');
  const cp = railRoute('copenhagen', 'prague')!;
  assert.equal(cp.hours, 11.2);
  assert.equal(cp.verified, true);
  assert.deepEqual(cp.via, [], 'the direct ComfortJet, not 4.8 + a change + 5.7 = 11.25 h via Hamburg');
  const hp = railRoute('hamburg', 'prague')!;
  assert.equal(hp.hours, 5.7);
  assert.equal(hp.verified, true);
  assert.deepEqual(hp.via, [], 'the direct ComfortJet, not 1.8 + a change + 4.3 = 6.85 h via Berlin');
  // Berlin-Basel also shortens the Swiss trips out of Berlin, which now change at Basel.
  assert.equal(railRoute('berlin', 'interlaken')!.hours, 10.1);
  assert.deepEqual(railRoute('berlin', 'interlaken')!.via, ['Basel']);
  assert.equal(railRoute('berlin', 'lucerne')!.hours, 9.1);
  assert.deepEqual(railRoute('berlin', 'lucerne')!.via, ['Basel']);
  assert.equal(railRoute('berlin', 'lausanne')!.hours, 10.5);
  assert.deepEqual(railRoute('berlin', 'lausanne')!.via, ['Basel']);
  assert.equal(railRoute('berlin', 'zermatt')!.hours, 12);
  assert.deepEqual(railRoute('berlin', 'zermatt')!.via, ['Basel', 'Visp']);
  // Berlin-Bern shortens Berlin-Geneva (11.75 -> 11.2 h via Bern).
  assert.equal(railRoute('berlin', 'geneva')!.hours, 11.2);
  assert.deepEqual(railRoute('berlin', 'geneva')!.via, ['Bern']);
  // Berlin-Zurich stays 8.3 h via Munich: the direct ICE (8 h 34 min) is slower, so it is still not carried.
  assert.equal(railRoute('berlin', 'zurich')!.hours, 8.3);
  assert.deepEqual(railRoute('berlin', 'zurich')!.via, ['Munich']);
  // Hamburg-Stockholm stays 10.6 h via Copenhagen: the direct Snalltaget day train (11 h 29 min) is slower.
  assert.equal(railRoute('hamburg', 'stockholm')!.hours, 10.6);
  assert.deepEqual(railRoute('hamburg', 'stockholm')!.via, ['Copenhagen']);
  // Door to door (rail time plus 30 min to the stations): Berlin-Copenhagen 7.6 h, Berlin-Basel 7.8 h,
  // Berlin-Bern 9.0 h and Copenhagen-Prague 11.7 h are past the 7-hour threshold, so they fly by default
  // with the direct train offered beside the flight (Copenhagen-Prague inside the 12-hour train limit).
  const berlinCopenhagen = planTrip({ destinations: ['Berlin', 'Copenhagen'], days: 4 }).legs[0];
  assert.equal(berlinCopenhagen.mode, 'flight');
  assert.equal(berlinCopenhagen.alternatives?.[0]?.mode, 'train');
  assert.equal(berlinCopenhagen.alternatives?.[0]?.hours, 7.6);
  assert.equal(berlinCopenhagen.alternatives?.[0]?.via, undefined);
  const berlinBasel = planTrip({ destinations: ['Berlin', 'Basel'], days: 4 }).legs[0];
  assert.equal(berlinBasel.mode, 'flight');
  assert.equal(berlinBasel.alternatives?.[0]?.mode, 'train');
  assert.equal(berlinBasel.alternatives?.[0]?.hours, 7.8);
  assert.equal(berlinBasel.alternatives?.[0]?.via, undefined);
  const berlinBern = planTrip({ destinations: ['Berlin', 'Bern'], days: 4 }).legs[0];
  assert.equal(berlinBern.mode, 'flight');
  assert.equal(berlinBern.alternatives?.[0]?.mode, 'train');
  assert.equal(berlinBern.alternatives?.[0]?.hours, 9);
  assert.equal(berlinBern.alternatives?.[0]?.via, undefined);
  const copenhagenPrague = planTrip({ destinations: ['Copenhagen', 'Prague'], days: 4 }).legs[0];
  assert.equal(copenhagenPrague.mode, 'flight');
  assert.equal(copenhagenPrague.alternatives?.[0]?.mode, 'train');
  assert.equal(copenhagenPrague.alternatives?.[0]?.hours, 11.7);
  assert.equal(copenhagenPrague.alternatives?.[0]?.via, undefined);
  // Asked for the train, each takes the direct service with no change.
  assert.equal(planTrip({ destinations: ['Copenhagen', 'Prague'], days: 4, travelMode: 'train' }).legs[0].via, undefined);
  assert.equal(planTrip({ destinations: ['Berlin', 'Copenhagen'], days: 4, travelMode: 'train' }).legs[0].hours, 7.6);
});

test('a route is verified only when every service on it has a source', () => {
  assert.equal(railRoute('london', 'paris')!.verified, true);
  // Madrid-Lisbon (a rail trip with changes via Badajoz) is timed from Seat61's 2027 timetable.
  assert.equal(railRoute('madrid', 'lisbon')!.verified, true);
  // Edinburgh-Amsterdam changes at London over two sourced links.
  assert.equal(railRoute('edinburgh', 'amsterdam')!.verified, true);
  assert.equal(railRoute('amsterdam', 'edinburgh')!.verified, true);
  // A city on a network but off the graph is timed on the straight line, which is never verified.
  assert.equal(trainTrip({ id: 'test-a', countryCode: 'FR' }, { id: 'test-b', countryCode: 'DE' }, 340)!.verified, false);
});
