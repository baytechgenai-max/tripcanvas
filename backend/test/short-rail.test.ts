import assert from 'node:assert/strict';
import test from 'node:test';
import { allDestinations } from '../src/data.js';
import { haversineKm } from '../src/engine/geo.js';
import { planTrip, SHORT_LEG_KM } from '../src/engine/planner.js';
import { railRoute, STATION_HOURS, trainTrip } from '../src/engine/rail.js';
import type { Destination } from '../src/types.js';

// Every leg under SHORT_LEG_KM used to be a drive, even when the traveller asked for the train and a
// sourced train ran: Zurich to Lucerne (0.7 h on the Swiss timetable) read as a drive in train mode.
// A sourced train now counts on a short leg; a straight-line guess still does not.

const dests = allDestinations();
const byId = new Map(dests.map((d) => [d.id, d]));
const leg = (a: string, b: string, travelMode?: 'auto' | 'train') =>
  planTrip({ destinations: [a, b], days: 4, optimizeRoute: false, ...(travelMode ? { travelMode } : {}) }).legs[0];

/** Door to door by train: the sourced time plus getting to and from the stations. */
const doorToDoor = (h: number): number => Math.round((h + STATION_HOURS) * 10) / 10;

test('train mode: Zurich to Lucerne takes the sourced 0.7 h train, with the drive as the alternative', () => {
  assert.equal(railRoute('zurich', 'lucerne')?.hours, 0.7, 'the sourced Zurich-Lucerne link');
  const l = leg('Zurich', 'Lucerne', 'train');
  assert.equal(l.mode, 'train', 'it was a drive');
  assert.equal(l.hours, doorToDoor(0.7));
  assert.equal(l.via, undefined, 'a direct train');
  assert.equal(l.alternatives?.length, 1);
  assert.equal(l.alternatives?.[0].mode, 'drive');
  assert.equal(l.alternatives?.[0].hours, 0.9);
});

test('train mode: Zurich and Bern to Interlaken go by train; Zurich now takes the direct IC 81', () => {
  const zi = leg('Zurich', 'Interlaken', 'train');
  assert.equal(zi.mode, 'train');
  assert.equal(zi.via, undefined, 'the direct IC 81, 1 h 57 on the 2027 timetable');
  assert.equal(zi.hours, doorToDoor(2)); // 2.5 h door to door against 3.1 h when it changed at Bern
  assert.equal(zi.alternatives?.[0].mode, 'drive');
  assert.equal(zi.hours, trainTrip(byId.get('zurich')!, byId.get('interlaken')!, haversineKm(byId.get('zurich')!, byId.get('interlaken')!))!.hours);
  const bi = leg('Bern', 'Interlaken', 'train');
  assert.equal(bi.mode, 'train');
  assert.equal(bi.hours, doorToDoor(railRoute('bern', 'interlaken')!.hours));
});

test('train mode: every sourced short connection between two destinations is taken by train', () => {
  let short = 0;
  for (let i = 0; i < dests.length; i++) {
    for (let j = i + 1; j < dests.length; j++) {
      const a = dests[i];
      const b = dests[j];
      const km = haversineKm(a, b);
      if (km >= SHORT_LEG_KM) continue;
      const t = trainTrip(a, b, km);
      if (!t?.timetabled || !t.verified) continue;
      short++;
      const l = leg(a.id, b.id, 'train');
      assert.equal(l.mode, 'train', `${a.name} to ${b.name}`);
      assert.equal(l.hours, t.hours, `${a.name} to ${b.name}`);
    }
  }
  // Kyoto, Osaka, Nara, Tokyo-Hakone and the Swiss cities: 12 pairs on 2026-12-22.
  assert.ok(short >= 12, `${short} short sourced pairs`);
});

test('auto mode: a short hop takes whichever is quicker; the drive stays where it is quicker', () => {
  // Drive quicker on paper: unchanged mode and figures, the train now offered beside it.
  const zl = leg('Zurich', 'Lucerne');
  assert.equal(zl.mode, 'drive');
  assert.equal(zl.hours, 0.9);
  assert.equal(zl.costUSD, 11);
  assert.equal(zl.alternatives?.[0].mode, 'train');
  assert.equal(zl.alternatives?.[0].hours, doorToDoor(0.7));
  assert.equal(leg('Bern', 'Interlaken').mode, 'drive');
  // The sourced train is quicker (Bern-Zurich 1.4 h against a 1.8 h drive) or level (Kyoto-Osaka).
  const bz = leg('Bern', 'Zurich');
  assert.equal(bz.mode, 'train');
  assert.equal(bz.alternatives?.[0].mode, 'drive');
  assert.equal(leg('Kyoto', 'Osaka').mode, 'train');
  // No mode given is auto.
  assert.deepEqual(leg('Bern', 'Zurich', 'auto'), bz);
});

test('a short leg with no train link stays a drive with no alternative, in either mode', () => {
  for (const m of ['auto', 'train'] as const) {
    // Bratislava is outside the rail networks; Helsinki and Tallinn are across the sea.
    for (const [a, b] of [['Vienna', 'Bratislava'], ['Helsinki', 'Tallinn']]) {
      const l = leg(a, b, m);
      assert.equal(l.mode, 'drive', `${a} to ${b} (${m})`);
      assert.equal(l.alternatives, undefined, `${a} to ${b} (${m})`);
    }
  }
});

test('a short leg in a rail country but off the timetable graph stays a drive: a straight-line guess is no train', () => {
  const kyoto = byId.get('kyoto')!;
  const near: Destination = { ...kyoto, id: 'kyoto-east', name: 'Kyoto East', lat: kyoto.lat + 0.3, lon: kyoto.lon + 0.3 };
  const km = haversineKm(kyoto, near);
  assert.ok(km < SHORT_LEG_KM);
  assert.equal(trainTrip(kyoto, near, km)?.timetabled, false, 'the fallback guess');
  const l = planTrip({ destinations: ['kyoto', 'kyoto-east'], days: 4, optimizeRoute: false, travelMode: 'train' }, [...dests, near]).legs[0];
  assert.equal(l.mode, 'drive');
  assert.equal(l.alternatives, undefined);
});

test('a train mode trip through Switzerland has no drives and costs and times each leg by rail', () => {
  const t = planTrip({ destinations: ['Zurich', 'Lucerne', 'Interlaken', 'Bern'], days: 8, optimizeRoute: false, travelMode: 'train', startDate: '2027-06-07' });
  assert.deepEqual(t.legs.map((l) => l.mode), ['train', 'train', 'train']);
  const byRail = t.legs.reduce((s, l) => s + l.costUSD, 0) * t.travelers;
  assert.ok(Math.abs(t.budget.breakdown.intercity - byRail) <= t.legs.length * t.travelers, `${t.budget.breakdown.intercity} against ${byRail}`);
  // The arrival day is timed with the leg taken: the day on which the train arrives carries it.
  assert.deepEqual(t.days.filter((d) => d.travel).map((d) => d.travel!.mode), ['train', 'train', 'train']);
  assert.ok(!t.warnings.some((w) => /No practical train/.test(w)));
});
