// The OpenStreetMap matcher (scripts/verify/osm-match.mjs) on Nominatim responses recorded on
// 2026-12-15 (scripts/test/fixtures/osm-evidence.json, written by
// `node scripts/verify-osm.mjs --evidence`). No network: this replays the decisions.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { decideOsm, kindFits, osmKindLabel, osmNames, osmQueries, osmUrl } from '../verify/osm-match.mjs';

const fixtures = JSON.parse(readFileSync(new URL('./fixtures/osm-evidence.json', import.meta.url), 'utf8'));
const ev = (id) => {
  const f = fixtures.find((x) => x.poi.id === id);
  assert.ok(f, `fixture ${id} is recorded`);
  return structuredClone(f);
};

test('a same-named object of a fitting kind near the file point confirms, citing the OSM object and the date', () => {
  const r = decideOsm(ev('melbourne-hosier-lane'));
  assert.equal(r.status, 'confirmed');
  assert.match(r.entry.source, /^https:\/\/www\.openstreetmap\.org\/(node|way|relation)\/\d+$/);
  assert.equal(r.entry.checked, '2026-12-15');
  assert.match(r.entry.note, /ODbL/);
  // Two other Hosier Lanes are in the recording (one 33 km out in Mickleham); the nearest in tolerance wins.
  assert.ok(r.distance < 100);
  assert.equal(decideOsm(ev('auckland-mission-bay')).status, 'confirmed');
});

test('no record is written without a retrieved date', () => {
  const e = ev('melbourne-hosier-lane');
  e.retrieved = '';
  assert.throws(() => decideOsm(e), /retrieved date missing/);
});

test('alternative names count, and the note gives the primary one', () => {
  const r = decideOsm(ev('jaipur-galta-ji'));
  assert.equal(r.status, 'confirmed');
  assert.match(r.entry.note, /'Galtaji' \(also named 'Monkey Temple'\)/);
  assert.deepEqual(osmNames({ name: 'A', namedetails: { name: 'A', 'name:en': 'B', alt_name: 'C;D' } }), ['A', 'B', 'C', 'D']);
});

test('a same-named object of the wrong kind never confirms', () => {
  // A booking office, a service road to the fort, a bay (the water, not the beach), a name with an extra word.
  for (const id of ['queenstown-shotover-jet', 'jaipur-jaigarh-fort', 'dubrovnik-lapad-bay', 'bali-ubud-art-market', 'rio-de-janeiro-jardim-botanico'])
    assert.equal(decideOsm(ev(id)).status, 'unconfirmed', id);
  assert.equal(kindFits('beach', 'place', 'suburb'), false);
  assert.equal(kindFits('beach', 'natural', 'bay'), false);
  assert.equal(kindFits('museum', 'highway', 'bus_stop'), false);
  assert.equal(kindFits('landmark', 'railway', 'station'), false);
  assert.equal(kindFits('nature', 'water', 'lake'), true);
});

test('a suburb or town named like the sight does not stand in for it', () => {
  // The audit's Palermo Soho case, as OSM would put it: the whole barrio "Palermo" is not its corner.
  const e = { poi: { id: 't-soho', name: 'Palermo Soho', category: 'neighborhood', lat: -34.5885, lon: -58.43 }, dest: { name: 'Buenos Aires', lat: -34.6037, lon: -58.3816, countryCode: 'AR' }, retrieved: '2026-12-15' };
  const barrio = { osm_type: 'relation', osm_id: 1, lat: '-34.5800', lon: '-58.4250', category: 'place', type: 'suburb', name: 'Palermo', namedetails: { name: 'Palermo' } };
  assert.equal(decideOsm({ ...e, results: [barrio] }).status, 'unconfirmed');
  assert.match(decideOsm({ ...e, results: [barrio] }).entry.note, /suburb around the sight/);
  // And a beach is never confirmed by the suburb named after it (Mission Bay).
  const m = ev('auckland-mission-bay');
  m.results = [{ ...m.results[0], category: 'place', type: 'suburb', name: 'Mission Bay', namedetails: { name: 'Mission Bay' } }];
  assert.equal(decideOsm(m).status, 'unconfirmed');
});

test('the tolerance class follows the object only when it is the sight itself', () => {
  const lake = decideOsm(ev('queenstown-lake-hayes'));
  assert.equal(lake.status, 'confirmed');
  assert.equal(lake.tolerance, 3000);
  assert.equal(osmKindLabel('place', 'island'), 'island');
  assert.equal(decideOsm(ev('auckland-waiheke-island')).reason, 'outside-tolerance', 'an island centroid 6.4 km away is outside even 3 km');
  // The mountain-bike trail is another trail on the same ridge, and 1 km off.
  assert.notEqual(decideOsm(ev('hong-kong-dragons-back')).status, 'confirmed');
});

test('mainland China points shifted east like GCJ-02 are flagged, not confirmed', () => {
  const r = decideOsm(ev('shanghai-nanjing-road'));
  assert.equal(r.reason, 'gcj02');
  assert.equal(r.entry.status, 'unconfirmed');
});

test('a reviewed rejection shuts an object out; a far namesake does not count', () => {
  const venice = ev('venice-gondola-ride');
  assert.equal(decideOsm({ ...venice, rejected: [] }).status, 'confirmed', 'without the review the generic node would confirm');
  assert.equal(decideOsm({ ...venice, rejected: ['node/11951742170'] }).status, 'unconfirmed');
  const far = ev('seville-rinconcillo');
  far.results = far.results.map((r) => ({ ...r, lat: String(Number(r.lat) + 1.5) })); // about 165 km north
  assert.equal(decideOsm(far).status, 'unconfirmed');
});

test('queries try the name and each bracketed part, with the city, at most three', () => {
  const q = osmQueries({ name: 'Galta Ji (Monkey Temple)' }, { name: 'Jaipur' });
  assert.deepEqual(q, ['Galta Ji (Monkey Temple), Jaipur', 'Galta Ji, Jaipur', 'Monkey Temple, Jaipur']);
  assert.equal(osmUrl({ osm_type: 'way', osm_id: 1 }), 'https://www.openstreetmap.org/way/1');
});
