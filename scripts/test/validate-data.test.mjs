// Checks for scripts/validate-data.mjs: the schema rules, the cross-file checks (duplicate ids
// and names, country consistency, sights of two cities on the same spot) and the verification-log
// checks (missing/unknown/duplicate entries, dates, statuses, sources, corrected notes).
// Each test builds its own small dataset in a temp root with the real data/vocabulary.json;
// data/destinations is only read, never written.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { KNOWN_SHARED_SIGHTS, SHARED_SIGHT_KM, validateDataset } from '../validate-data.mjs';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const TODAY = '2026-12-26';
const roots = [];
after(() => {
  for (const r of roots) rmSync(r, { recursive: true, force: true });
});

function haversineKm(a, b) {
  const R = 6371;
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

function makeRoot() {
  const dir = mkdtempSync(join(tmpdir(), 'tripcanvas-validate-'));
  roots.push(dir);
  mkdirSync(join(dir, 'data', 'destinations'), { recursive: true });
  mkdirSync(join(dir, 'data', 'verification'), { recursive: true });
  cpSync(join(repoRoot, 'data', 'vocabulary.json'), join(dir, 'data', 'vocabulary.json'));
  return dir;
}

const CLIMATE = { avgHighC: Array(12).fill(20), rainyDays: Array(12).fill(5) };
const COSTS = {
  budget: { stay: 40, food: 15, transport: 5, activities: 5 },
  mid: { stay: 90, food: 30, transport: 10, activities: 15 },
  luxury: { stay: 250, food: 80, transport: 25, activities: 40 },
};
const round4 = (n) => Math.round(n * 1e4) / 1e4;

function makePoi(destId, n, over = {}) {
  return {
    id: `${destId}-sight-${n}`,
    name: `Sight ${n} of ${destId}`,
    lat: 10,
    lon: 20,
    category: 'museum',
    durationHours: 1.5,
    costUSD: 5,
    bestTime: 'morning',
    tags: ['culture'],
    blurb: `A small museum numbered ${n} in ${destId}.`,
    ...over,
  };
}

function poisAround(destId, lat, lon, overrides = {}) {
  return Array.from({ length: 6 }, (_, i) =>
    makePoi(destId, i + 1, { lat: round4(lat + 0.001 * (i + 1)), lon: round4(lon + 0.001 * (i + 1)), ...(overrides[i] ?? {}) }),
  );
}

function makeCity(over = {}) {
  const id = over.id ?? 'testville';
  const lat = over.lat ?? 10;
  const lon = over.lon ?? 20;
  const { pois, ...rest } = over;
  return {
    id,
    name: 'Testville',
    country: 'Testland',
    countryCode: 'TL',
    region: 'europe',
    lat,
    lon,
    timezone: 'Europe/Vienna',
    currency: 'EUR',
    languages: ['Testish'],
    airport: 'TST',
    tagline: 'A test city for the validator.',
    tags: ['culture', 'food', 'history'],
    bestMonths: [5, 6],
    climate: structuredClone(CLIMATE),
    dailyCostUSD: structuredClone(COSTS),
    minDays: 2,
    idealDays: 3,
    tips: ['Wear comfortable shoes.', 'Book museums ahead.'],
    ...rest,
    pois: pois ?? poisAround(id, lat, lon),
  };
}

function makeLog(dests) {
  return dests.flatMap((d) => d.pois.map((p) => ({ id: p.id, checked: '2026-12-20', status: 'confirmed', source: 'https://example.org/source', note: '' })));
}

function writeDataset(root, fileBase, dests, log) {
  writeFileSync(join(root, 'data', 'destinations', fileBase), JSON.stringify(dests, null, 2));
  writeFileSync(join(root, 'data', 'verification', fileBase), JSON.stringify(log ?? makeLog(dests), null, 2));
}

function run(root, extra = {}) {
  return validateDataset({ rootDir: root, today: TODAY, ...extra });
}

function has(errors, needle) {
  return errors.some((e) => (needle instanceof RegExp ? needle.test(e) : e.includes(needle)));
}

function assertOk(result) {
  assert.deepEqual(result.errors, []);
}

function assertError(result, needle) {
  assert.ok(has(result.errors, needle), `expected an error matching ${needle}, got:\n${result.errors.join('\n')}`);
}

// --- A clean dataset and the schema rules ---

test('a valid dataset passes and the counts add up', () => {
  const root = makeRoot();
  const city = makeCity();
  writeDataset(root, 'a.json', [city]);
  const r = run(root);
  assertOk(r);
  assert.deepEqual(r.notes, []);
  assert.equal(r.destCount, 1);
  assert.equal(r.poiCount, 6);
  assert.equal(r.fileCount, 1);
});

test('the real dataset passes every check (only the reviewed shared sights are notes)', () => {
  const r = validateDataset({ today: TODAY });
  assertOk(r);
  assert.ok(r.destCount >= 198, `destinations: ${r.destCount}`);
  for (const n of r.notes) assert.match(n, /known shared sight/);
});

test('every reviewed shared sight is still a real pair within the distance limit', () => {
  // Keeps KNOWN_SHARED_SIGHTS honest: a resolved duplicate should drop its entry there.
  const destDir = join(repoRoot, 'data', 'destinations');
  const dests = readdirSync(destDir)
    .filter((f) => f.endsWith('.json'))
    .flatMap((f) => JSON.parse(readFileSync(join(destDir, f), 'utf8')));
  const byId = new Map();
  for (const d of dests) for (const p of d.pois) byId.set(p.id, { d, p });
  for (const k of KNOWN_SHARED_SIGHTS) {
    assert.equal(k.ids.length, 2, JSON.stringify(k));
    const [a, b] = k.ids.map((id) => byId.get(id));
    assert.ok(a && b, `missing sight in KNOWN_SHARED_SIGHTS: ${k.ids.join(', ')}`);
    assert.notEqual(a.d.id, b.d.id, `${k.ids.join(', ')} are now in one city; remove the entry`);
    const dist = haversineKm(a.p, b.p);
    assert.ok(dist < SHARED_SIGHT_KM, `${k.ids.join(', ')} are ${Math.round(dist * 1000)} m apart; remove the entry`);
    assert.ok(k.reason && k.reason.length > 10, 'each entry says why the pair is kept');
  }
});

test('destination fields: required fields, formats, tags, costs, climate, days, tips', () => {
  const root = makeRoot();
  const city = makeCity({
    name: '',
    country: undefined,
    countryCode: 'tl',
    currency: 'eur',
    region: 'atlantis',
    timezone: 'Asia Tokyo',
    languages: [],
    airport: 'tst',
    tagline: '',
    tags: ['culture', 'food', 'history', 'culture'],
    bestMonths: [13],
    climate: undefined,
    dailyCostUSD: { budget: { stay: 0, food: 15, transport: 5, activities: 5 }, mid: { stay: 20, food: 1, transport: 1, activities: 1 }, luxury: { stay: 30, food: 80, transport: 25, activities: 40 } },
    minDays: 0,
    idealDays: 20,
    tips: ['only one tip'],
  });
  writeDataset(root, 'a.json', [city]);
  const r = run(root);
  for (const needle of [
    'name missing',
    'country missing',
    'countryCode must be ISO 3166-1 alpha-2',
    'currency must be an ISO 4217 code',
    'region must be one of',
    'timezone must be an IANA zone',
    'languages missing',
    'airport must be an IATA code',
    'tagline missing or longer than 100 chars',
    'tags: duplicate tags',
    'bestMonths must be a non-empty list of months 1-12',
    'climate missing',
    'dailyCostUSD.budget.stay must be a positive number',
    'dailyCostUSD tiers must increase: budget < mid < luxury',
    'minDays must be an integer >= 1',
    'idealDays must be an integer between minDays and 14',
    'tips must be 2-4 strings of at most 160 chars',
  ]) {
    assertError(r, needle);
  }
  // Every failure names the file and the record.
  for (const e of r.errors) assert.match(e, /^a\.json > \[0\] testville: /);
});

test('destination missing climate, dailyCostUSD, pois and tips says so by name', () => {
  const root = makeRoot();
  const city = makeCity();
  delete city.climate;
  delete city.dailyCostUSD;
  delete city.pois;
  delete city.tips;
  writeFileSync(join(root, 'data', 'destinations', 'a.json'), JSON.stringify([city], null, 2));
  writeFileSync(join(root, 'data', 'verification', 'a.json'), '[]');
  const r = run(root);
  for (const needle of ['climate missing', 'dailyCostUSD missing', 'pois missing or not an array', 'tips must be 2-4 strings']) assertError(r, needle);
});

test('POI fields: required fields and ranges are reported against the sight', () => {
  const root = makeRoot();
  const pois = poisAround('testville', 10, 20);
  pois[0] = { ...pois[0], name: undefined, blurb: undefined };
  pois[1] = { ...pois[1], category: 'casino', bestTime: 'midnight', durationHours: 0.25, costUSD: -1, tags: [] };
  pois[2] = { ...pois[2], closedDays: [0, 1, 2, 3, 4, 5, 6] };
  pois[3] = { ...pois[3], startTime: '23:30', durationHours: 2 };
  writeDataset(root, 'a.json', [makeCity({ pois })]);
  const r = run(root);
  for (const needle of [
    "testville > pois[0] testville-sight-1: name missing",
    "testville > pois[0] testville-sight-1: blurb missing",
    "testville > pois[1] testville-sight-2: unknown category 'casino'",
    "testville > pois[1] testville-sight-2: unknown bestTime 'midnight'",
    "testville > pois[1] testville-sight-2: durationHours must be 0.5-8",
    "testville > pois[1] testville-sight-2: costUSD must be >= 0",
    "testville > pois[1] testville-sight-2: tags must have 1-5 entries",
    "testville > pois[2] testville-sight-3: closedDays must be 1-6 distinct weekdays",
    "testville > pois[3] testville-sight-4: startTime plus durationHours must end by midnight",
  ]) {
    assertError(r, needle);
  }
});

test('a sight more than 90 km from its city centre fails', () => {
  const root = makeRoot();
  const pois = poisAround('testville', 10, 20);
  pois[0] = { ...pois[0], lat: 12, lon: 20 };
  writeDataset(root, 'a.json', [makeCity({ pois })]);
  const r = run(root);
  assertError(r, /testville-sight-1: is 222 km from the city centre \(max 90\)/);
});

test('poi ids must be kebab-case under their city and short lists are refused', () => {
  const root = makeRoot();
  const pois = poisAround('testville', 10, 20);
  pois[0] = { ...pois[0], id: 'Other_City-Thing' };
  pois[1] = { ...pois[1], id: 'elsewhere-sight' };
  writeDataset(root, 'a.json', [makeCity({ pois })]);
  const r = run(root);
  assertError(r, "pois[0] Other_City-Thing: id must be kebab-case");
  assertError(r, "pois[1] elsewhere-sight: id must start with 'testville-'");

  const root2 = makeRoot();
  writeDataset(root2, 'a.json', [makeCity({ pois: poisAround('testville', 10, 20).slice(0, 5) })]);
  assertError(run(root2), 'pois: needs at least 6 (has 5)');
});

// --- Duplicate ids and names ---

test('duplicate destination ids fail and name both places', () => {
  const root = makeRoot();
  const a = makeCity({ id: 'twin-town', name: 'Twin Town' });
  const b = makeCity({ id: 'twin-town', name: 'Other Town' });
  writeDataset(root, 'a.json', [a]);
  writeDataset(root, 'b.json', [b]);
  const r = run(root);
  assertError(r, "b.json > [0] twin-town: duplicate destination id (also at a.json > [0] twin-town)");
});

test('destination names are unique ignoring case and spacing, and so are aliases against names', () => {
  const root = makeRoot();
  const a = makeCity({ id: 'north-town', name: 'North Town', countryCode: 'TL', country: 'Testland' });
  const b = makeCity({ id: 'south-town', name: '  north   town ', country: 'Testland', countryCode: 'TL', lat: 40 });
  writeDataset(root, 'a.json', [a, b]);
  const r = run(root);
  assertError(r, /south-town: name '  north   town ' collides with destination 'north-town' \(name 'North Town'\) at a\.json > \[0\] north-town/);
});

test('an alias of one city may not be the name or alias of another', () => {
  const root = makeRoot();
  const a = makeCity({ id: 'alpha', name: 'Alpha', aliases: ['Capital City'] });
  const b = makeCity({ id: 'beta', name: 'Capital City', lat: 40, aliases: ['Beta'] });
  const c = makeCity({ id: 'gamma', name: 'Gamma', lat: 60, aliases: ['beta'] });
  writeDataset(root, 'a.json', [a, b, c]);
  const r = run(root);
  assertError(r, "beta: name 'Capital City' collides with destination 'alpha' (alias 'Capital City') at a.json > [0] alpha");
  assertError(r, "gamma: alias 'beta' collides with destination 'beta' (alias 'Beta') at a.json > [1] beta");
});

test('duplicate aliases of one city fail, but accented and plain spellings may both be kept', () => {
  const root = makeRoot();
  const ok = makeCity({ id: 'quebec', name: 'Quebec', aliases: ['Quebec', 'Québec'], lat: 10 });
  const ok2 = makeCity({ id: 'benin', name: 'Benin', aliases: ['Benin', 'Bénin'], lat: 40, country: 'Testland', countryCode: 'TL' });
  writeDataset(root, 'ok.json', [ok, ok2]);
  assertOk(run(root));

  const root2 = makeRoot();
  const bad = makeCity({ id: 'quebec', name: 'Quebec', aliases: ['Old Quebec', 'old  quebec'] });
  writeDataset(root2, 'a.json', [bad]);
  assertError(run(root2), "aliases: duplicate alias 'old  quebec'");
});

test('a sight name repeated inside one city fails; the same name in another city is fine', () => {
  const root = makeRoot();
  const poisA = poisAround('alpha', 10, 20);
  poisA[1] = { ...poisA[1], name: poisA[0].name.toUpperCase() };
  const poisB = poisAround('beta', 45, 20);
  poisB[3] = { ...poisB[3], name: 'Sight 1 of alpha' };
  writeDataset(root, 'a.json', [makeCity({ id: 'alpha', name: 'Alpha', pois: poisA }), makeCity({ id: 'beta', name: 'Beta', lat: 45, lon: 20, pois: poisB })]);
  const r = run(root);
  assertError(r, "duplicate sight name 'SIGHT 1 OF ALPHA' in alpha (also at alpha-sight-1)");
  assert.equal(r.errors.length, 1, r.errors.join('\n'));
});

test('duplicate poi ids fail even when the names differ', () => {
  const root = makeRoot();
  const pois = poisAround('testville', 10, 20);
  pois[2] = { ...pois[2], id: pois[1].id, name: 'Another museum' };
  writeDataset(root, 'a.json', [makeCity({ pois })]);
  const r = run(root);
  assertError(r, /pois\[2\] testville-sight-2: duplicate poi id \(also at a\.json > \[0\] testville > pois\[1\] testville-sight-2\)/);
});

// --- Coordinate precision and range ---

test('coordinates with more than 4 decimal places are refused, on cities and on sights', () => {
  const root = makeRoot();
  const pois = poisAround('testville', 10, 20);
  pois[0] = { ...pois[0], lat: 39.92444, lon: 116.38306 };
  writeDataset(root, 'a.json', [makeCity({ lat: 10.00001, lon: 20, pois })]);
  const r = run(root);
  assertError(r, 'testville > pois[0] testville-sight-1: lat 39.92444 has more than 4 decimal places');
  assertError(r, 'testville > pois[0] testville-sight-1: lon 116.38306 has more than 4 decimal places');
  assertError(r, 'a.json > [0] testville: lat 10.00001 has more than 4 decimal places');
});

test('coordinates outside the world, non-numeric, missing, or 0,0 are refused', () => {
  const root = makeRoot();
  const pois = poisAround('testville', 10, 20);
  pois[0] = { ...pois[0], lat: 91 };
  pois[1] = { ...pois[1], lon: -181 };
  pois[2] = { ...pois[2], lat: '10.5' };
  pois[3] = { ...pois[3], lat: undefined, lon: undefined };
  pois[4] = { ...pois[4], lat: 0, lon: 0 };
  writeDataset(root, 'a.json', [makeCity({ pois })]);
  const r = run(root);
  assertError(r, 'testville-sight-1: lat must be a number between -90 and 90 (got 91)');
  assertError(r, 'testville-sight-2: lon must be a number between -180 and 180 (got -181)');
  assertError(r, 'testville-sight-3: lat must be a number between -90 and 90 (got "10.5")');
  assertError(r, 'testville-sight-4: lat must be a number between -90 and 90 (got nothing)');
  assertError(r, 'testville-sight-4: lon must be a number between -180 and 180 (got nothing)');
  assertError(r, 'testville-sight-5: lat/lon is 0, 0 (the null island)');

  const root2 = makeRoot();
  writeDataset(root2, 'a.json', [makeCity({ lat: -91, lon: 200, pois: poisAround('testville', 10, 20) })]);
  const r2 = run(root2);
  assertError(r2, 'testville: lat must be a number between -90 and 90 (got -91)');
  assertError(r2, 'testville: lon must be a number between -180 and 180 (got 200)');
  assert.ok(!has(r2.errors, 'from the city centre'), 'no distance error when the centre itself is out of range');
});

// --- Sights too close across different cities ---

test('sights of two different cities within 100 m fail, naming both; 200 m apart is fine', () => {
  const root = makeRoot();
  const a = makeCity({ id: 'alpha', name: 'Alpha', lat: 47.05, lon: 8.05, pois: poisAround('alpha', 47.05, 8.05) });
  const b = makeCity({ id: 'beta', name: 'Beta', lat: 47.02, lon: 8.02, pois: poisAround('beta', 47.02, 8.02) });
  a.pois[0] = { ...a.pois[0], lat: 47.0, lon: 8.0 };
  b.pois[0] = { ...b.pois[0], lat: 47.0005, lon: 8.0005 }; // about 67 m from alpha-sight-1
  writeDataset(root, 'a.json', [a, b]);
  const r = run(root);
  assertError(r, /sights too close across cities: 'alpha-sight-1' \(Alpha\) and 'beta-sight-1' \(Beta\) are \d+ m apart/);
  assert.ok(r.notes.every((n) => !n.includes('alpha-sight-1')));

  const root2 = makeRoot();
  const a2 = makeCity({ id: 'alpha', name: 'Alpha', lat: 47.05, lon: 8.05, pois: poisAround('alpha', 47.05, 8.05) });
  const b2 = makeCity({ id: 'beta', name: 'Beta', lat: 47.02, lon: 8.02, pois: poisAround('beta', 47.02, 8.02) });
  a2.pois[0] = { ...a2.pois[0], lat: 47.0, lon: 8.0 };
  b2.pois[0] = { ...b2.pois[0], lat: 47.002, lon: 8.002 }; // about 270 m from alpha-sight-1
  writeDataset(root2, 'a.json', [a2, b2]);
  assertOk(run(root2));
});

test('a reviewed shared sight is reported as a note, not an error', () => {
  const root = makeRoot();
  const pa = poisAround('geneva', 46.2044, 6.1432);
  const pb = poisAround('lausanne', 46.5205, 6.6322);
  // Chillon Castle is listed as a day trip under both Geneva and Lausanne.
  pa[0] = { ...pa[0], id: 'geneva-chillon', name: 'Chillon Castle', lat: 46.4142, lon: 6.9275 };
  pb[0] = { ...pb[0], id: 'lausanne-chillon-castle', name: 'Chillon Castle', lat: 46.4142, lon: 6.9275 };
  writeDataset(root, 'a.json', [
    makeCity({ id: 'geneva', name: 'Geneva', country: 'Switzerland', countryCode: 'CH', lat: 46.2044, lon: 6.1432, pois: pa }),
    makeCity({ id: 'lausanne', name: 'Lausanne', country: 'Switzerland', countryCode: 'CH', lat: 46.5205, lon: 6.6322, pois: pb }),
  ]);
  const r = run(root);
  assertOk(r);
  assert.equal(r.notes.length, 1);
  assert.match(r.notes[0], /'geneva-chillon' \(Geneva\) and 'lausanne-chillon-castle' \(Lausanne\) are 0 m apart.*known shared sight: Chillon Castle/);
});

// --- Country consistency ---

test('a country name and its code must match across files', () => {
  const root = makeRoot();
  const a = makeCity({ id: 'alpha', name: 'Alpha', country: 'Testland', countryCode: 'TL' });
  const b = makeCity({ id: 'beta', name: 'Beta', lat: 40, country: 'Otherland', countryCode: 'TL' });
  const c = makeCity({ id: 'gamma', name: 'Gamma', lat: 60, country: 'Testland', countryCode: 'TZ' });
  writeDataset(root, 'a.json', [a, b]);
  writeDataset(root, 'b.json', [c]);
  const r = run(root);
  assertError(r, "beta: country 'Otherland' does not match 'Testland' used for TL at a.json > [0] alpha");
  assertError(r, "gamma: countryCode 'TZ' does not match 'TL' used for Testland at a.json > [0] alpha");
});

// --- Verification logs ---

test('a destination file needs its matching log and one entry for every sight', () => {
  const root = makeRoot();
  const city = makeCity();
  writeFileSync(join(root, 'data', 'destinations', 'a.json'), JSON.stringify([city], null, 2));
  let r = run(root);
  assertError(r, 'data/verification/a.json: missing log for data/destinations/a.json (6 sights)');

  const log = makeLog([city]).slice(0, 5);
  writeFileSync(join(root, 'data', 'verification', 'a.json'), JSON.stringify(log, null, 2));
  r = run(root);
  assert.equal(r.errors.length, 1, r.errors.join('\n'));
  assertError(r, "data/verification/a.json: no verification entry for 'testville-sight-6' (expected in data/verification/a.json)");
});

test('an orphan verification file fails in a full run', () => {
  const root = makeRoot();
  writeDataset(root, 'a.json', [makeCity()]);
  writeFileSync(join(root, 'data', 'verification', 'ghost.json'), '[]');
  const r = run(root);
  assert.equal(r.errors.length, 1, r.errors.join('\n'));
  assertError(r, 'data/verification/ghost.json: no matching destination file');
});

test('log entries for unknown ids, another file\'s sight, or repeated ids fail', () => {
  const root = makeRoot();
  const a = makeCity({ id: 'alpha', name: 'Alpha', lat: 10, lon: 20 });
  const b = makeCity({ id: 'beta', name: 'Beta', lat: 45, lon: 20 });
  const logA = makeLog([a]);
  logA.push({ id: 'nowhere-sight', checked: '2026-12-20', status: 'confirmed', source: 'https://example.org/x', note: '' });
  logA.push({ id: 'beta-sight-1', checked: '2026-12-20', status: 'confirmed', source: 'https://example.org/x', note: '' });
  logA.push({ ...logA[0] });
  writeDataset(root, 'a.json', [a], logA);
  writeDataset(root, 'b.json', [b], makeLog([b]));
  const r = run(root);
  assertError(r, "data/verification/a.json: [6] nowhere-sight: unknown sight id 'nowhere-sight' (not in data/destinations)");
  assertError(r, "data/verification/a.json: [7] beta-sight-1: 'beta-sight-1' belongs to data/destinations/b.json");
  assertError(r, "data/verification/a.json: [8] alpha-sight-1: duplicate verification entry for 'alpha-sight-1' (also at [0])");
  assert.equal(r.errors.length, 3, r.errors.join('\n'));
});

test('status and source must agree: confirmed and corrected need a source, unconfirmed needs a note', () => {
  const root = makeRoot();
  const city = makeCity();
  const log = makeLog([city]);
  log[0] = { id: log[0].id, checked: '2026-12-20', status: 'checked', note: '' };
  log[1] = { id: log[1].id, checked: '2026-12-20', status: 'confirmed', note: '' };
  log[2] = { id: log[2].id, checked: '2026-12-20', status: 'unconfirmed', note: 'Searched Wikipedia and OSM; no object matched.' };
  log[3] = { id: log[3].id, checked: '2026-12-20', status: 'unconfirmed', note: '' };
  log[4] = { id: log[4].id, checked: '2026-12-20', status: 'confirmed', source: 'https://', note: '' };
  log[5] = { id: log[5].id, checked: '2026-12-20', status: 'confirmed', source: 'Wikipedia: Sight 6', note: 42 };
  writeDataset(root, 'a.json', [city], log);
  const r = run(root);
  assertError(r, 'status must be one of confirmed, corrected, unconfirmed (got "checked")');
  assertError(r, 'source is required for a checked entry');
  assertError(r, "testville-sight-2: source is required for a confirmed entry");
  assert.ok(!has(r.errors, 'testville-sight-3'), 'unconfirmed with a note and no source is valid');
  assertError(r, "testville-sight-4: an unconfirmed entry must say in note what was searched");
  assertError(r, 'testville-sight-5: source is not a valid URL ("https://")');
  assertError(r, 'testville-sight-6: note must be a string');
  assert.ok(!has(r.errors, 'Wikipedia: Sight 6'), 'a plain-text citation (older logs) is still accepted');
});

test('checked must be a real date in the past or today', () => {
  const root = makeRoot();
  const city = makeCity();
  const log = makeLog([city]);
  log[0].checked = '2026-02-30';
  log[1].checked = '26-12-2026';
  log[2].checked = '2999-01-01';
  log[3].checked = '2026-12-26'; // today is allowed
  writeDataset(root, 'a.json', [city], log);
  const r = run(root);
  assertError(r, 'testville-sight-1: checked must be a real date YYYY-MM-DD (got "2026-02-30")');
  assertError(r, 'testville-sight-2: checked must be a real date YYYY-MM-DD (got "26-12-2026")');
  assertError(r, 'testville-sight-3: checked 2999-01-01 is in the future (today is 2026-12-26)');
  assert.equal(r.errors.length, 3, r.errors.join('\n'));
});

test('a corrected entry must record old and new points, and the new point must be the file point', () => {
  const root = makeRoot();
  const city = makeCity({ lat: 46.4, lon: 6.9 });
  const log = makeLog([city]);
  log[0] = { ...log[0], status: 'corrected', note: 'Moved to the Wikipedia point.' };
  log[1] = { ...log[1], status: 'corrected', note: 'lat/lon 46.401, 6.901 -> 46.4500, 6.9500. Wikipedia gives 46.45, 6.95.' };
  log[2] = { ...log[2], status: 'corrected', note: `lat/lon ${city.pois[2].lat}, ${city.pois[2].lon} -> ${city.pois[2].lat}, ${city.pois[2].lon}. Nothing moved.` };
  log[3] = { ...log[3], status: 'corrected', note: `lat/lon 46.3000, 6.8000 -> ${city.pois[3].lat}, ${city.pois[3].lon}. Rounded up from a 5-decimal source point.` };
  writeDataset(root, 'a.json', [city], log);
  const r = run(root);
  assertError(r, "testville-sight-1: corrected entry must record the move in note as 'lat/lon <oldLat>, <oldLon> -> <newLat>, <newLon>'");
  assertError(r, `testville-sight-2: note's new point 46.4500, 6.9500 is not the file point ${city.pois[1].lat}, ${city.pois[1].lon}`);
  assertError(r, "testville-sight-3: note's old and new points are the same (under 10 m apart)");
  assert.ok(!has(r.errors, 'testville-sight-4'), 'a matching old -> new note is valid');
  assert.equal(r.errors.length, 3, r.errors.join('\n'));
});

test('a 4-decimal file point matches a note quoting the 5-decimal source it was rounded from', () => {
  const root = makeRoot();
  const pois = poisAround('testville', 39.9, 116.4);
  pois[0] = { ...pois[0], lat: 39.9244, lon: 116.3831 };
  const city = makeCity({ lat: 39.9, lon: 116.4, pois });
  const log = makeLog([city]);
  log[0] = { ...log[0], status: 'corrected', note: 'lat/lon 39.9255, 116.389 -> 39.9244, 116.3831. Wikipedia gives 39.92444, 116.38306.' };
  writeDataset(root, 'a.json', [city], log);
  assertOk(run(root));
});

// --- The phrasebook table (data/phrases.json) ---

const PHRASE_IDS = ['hello', 'please', 'thank_you', 'yes', 'no', 'excuse_me', 'sorry', 'goodbye', 'how_much', 'where_is', 'help', 'water', 'food'];

/** A small valid phrasebook for the Testland city makeCity() builds. */
function makePhraseBook(over = {}) {
  const phrases = Object.fromEntries(PHRASE_IDS.map((id) => [id, { local: `local ${id}`, romanization: `roman-${id}` }]));
  return {
    version: 1,
    note: 'A small offline traveller phrase table, for tests.',
    phrases: PHRASE_IDS.map((id) => ({ id, english: `English ${id}` })),
    languages: { tt: { name: 'Testish', nativeName: 'Testish', script: 'Latin', phrases } },
    countries: { Testland: { languages: ['tt'] } },
    ...over,
  };
}

function writePhrases(root, book) {
  writeFileSync(join(root, 'data', 'phrases.json'), JSON.stringify(book, null, 2));
}

/** A temp root with one Testland city and the given phrasebook written to data/phrases.json. */
function phraseRoot(book) {
  const root = makeRoot();
  writeDataset(root, 'a.json', [makeCity()]);
  writePhrases(root, book);
  return root;
}

test('phrases.json: a valid table passes and is summarised', () => {
  const r = run(phraseRoot(makePhraseBook()));
  assertOk(r);
  assert.equal(r.phraseSummary, ', a phrasebook of 1 languages in 1 of 1 countries (0 with no entry)');

  // No phrases.json in a temp root: the phrasebook check is skipped, the dataset still validates.
  const plain = makeRoot();
  writeDataset(plain, 'a.json', [makeCity()]);
  const skipped = run(plain);
  assertOk(skipped);
  assert.equal(skipped.phraseSummary, '');
});

test('phrases.json: phrase text, language fields and the phrase list must be clean and complete', () => {
  const mod = (fn) => {
    const book = makePhraseBook();
    fn(book);
    return run(phraseRoot(book));
  };
  // Round 40: these were accepted by the validator while the phrasebook test refused them.
  assertError(mod((b) => { b.languages.tt.phrases.hello.local = ' local hello'; }), /language tt\.hello: local and romanization/);
  assertError(mod((b) => { b.languages.tt.phrases.hello.romanization = 'roman\nhello'; }), /language tt\.hello: local and romanization/);
  assertError(mod((b) => { b.languages.tt.phrases.hello.local = 'local\u0000hello'; }), /language tt\.hello: local and romanization/);
  assertError(mod((b) => { b.languages.tt.phrases.hello.note = '  spaced note '; }), /language tt\.hello: note/);
  assertError(mod((b) => { b.languages.tt.name = ' Testish '; }), /language tt: name, nativeName and script/);
  assertError(mod((b) => { b.languages.tt.script = 'Latin\n'; }), /language tt: name, nativeName and script/);
  // The phrase keys must be the 13 ids in the table's order, not just the same set.
  assertError(mod((b) => {
    const { hello, ...rest } = b.languages.tt.phrases;
    b.languages.tt.phrases = { ...rest, hello };
  }), /language tt: needs exactly 13 phrases in order/);
  assertError(mod((b) => { delete b.languages.tt.phrases.water; }), /language tt: needs exactly 13 phrases in order/);
  assertError(mod((b) => { b.note = '   '; }), /note must say what the table is/);
});

test('phrases.json: country entries must be honest about gaps and must not repeat or contradict languages', () => {
  const mod = (fn) => {
    const book = makePhraseBook();
    fn(book);
    return run(phraseRoot(book));
  };
  assertOk(run(phraseRoot(makePhraseBook())));
  // A country with no entry must name the languages it lacks (the phrasebook test requires it).
  assertError(mod((b) => { b.countries.Testland = { languages: [], note: 'No phrases here yet.' }; }),
    /country Testland: a country with no entry must name the languages it lacks in notCovered/);
  // Repeated language codes, in and out of notCovered.
  assertError(mod((b) => { b.countries.Testland.languages = ['tt', 'tt']; }), /country Testland: languages repeats "tt"/);
  assertError(mod((b) => { b.countries.Testland.notCovered = ['Romansh', 'Romansh']; }), /country Testland: notCovered repeats "Romansh"/);
  // notCovered naming a language that is shown (the engine would silently drop the claim).
  assertError(mod((b) => { b.countries.Testland.notCovered = ['testish']; }), /country Testland: notCovered lists "testish" but Testish is shown/);
  // notCovered and the country note must be clean.
  assertError(mod((b) => { b.countries.Testland.notCovered = [' Romansh ']; }), /country Testland: notCovered/);
  assertError(mod((b) => { b.countries.Testland.notCovered = ['Romansh\n']; }), /country Testland: notCovered/);
  assertError(mod((b) => { b.countries.Testland.note = '  Spaced note. '; }), /country Testland: note/);
  // A partial country that names its missing language is fine.
  const partial = makePhraseBook();
  partial.countries.Testland = { languages: ['tt'], notCovered: ['Romansh'] };
  assertOk(run(phraseRoot(partial)));
});

// --- The starter itineraries table (data/starter-itineraries.json) ---

/** A small valid starter-itineraries table for the Testland city makeCity() builds. */
function makeStarters(over = {}) {
  return {
    version: 1,
    note: 'Ready-made starter itineraries, for tests.',
    itineraries: [
      {
        id: 'testland-week',
        name: 'A week in Testland',
        pitch: 'One city, a few days and a short pitch.',
        region: 'europe',
        destinations: ['testville'],
        days: 4,
      },
    ],
    ...over,
  };
}

function writeStarters(root, table) {
  writeFileSync(join(root, 'data', 'starter-itineraries.json'), JSON.stringify(table, null, 2));
}

/** A temp root with one Testland city and the given starter-itineraries table. */
function starterRoot(table) {
  const root = makeRoot();
  writeDataset(root, 'a.json', [makeCity()]);
  writeStarters(root, table);
  return root;
}

test('starter-itineraries.json: a valid table passes and is summarised', () => {
  const r = run(starterRoot(makeStarters()));
  assertOk(r);
  assert.equal(r.starterSummary, ', 1 starter itineraries');
  // No starter-itineraries.json in a temp root: the check is skipped, the dataset still validates.
  const plain = makeRoot();
  writeDataset(plain, 'a.json', [makeCity()]);
  const skipped = run(plain);
  assertOk(skipped);
  assert.equal(skipped.starterSummary, '');
});

test('starter-itineraries.json: every destination must be a real city in the table region with enough days', () => {
  const mod = (fn) => {
    const table = makeStarters();
    fn(table);
    return run(starterRoot(table));
  };
  // An invented city is refused (the table may never name a city the dataset lacks).
  assertError(mod((t) => { t.itineraries[0].destinations = ['testville', 'atlantis']; }), /destination "atlantis" is not a city id in data\/destinations/);
  assertError(mod((t) => { t.itineraries[0].destinations = ['testville', 'testville']; }), /destination 'testville' is listed twice/);
  assertError(mod((t) => { t.itineraries[0].destinations = []; }), /destinations must list 1-12 city ids/);
  assertError(mod((t) => { t.itineraries[0].destinations = 7; }), /destinations must list 1-12 city ids/);
  // A city outside the starter's region.
  assertError(mod((t) => { t.itineraries[0].region = 'asia'; }), /destination 'testville' is in europe, not asia/);
  assertError(mod((t) => { t.itineraries[0].region = 'mars'; }), /region must be one of/);
  // Days: whole, 1-60, and at least the cities' minDays (2 for Testville).
  assertError(mod((t) => { t.itineraries[0].days = 1; }), /days 1 is fewer than the destinations' minimum of 2/);
  assertError(mod((t) => { t.itineraries[0].days = 61; }), /days must be a whole number from 1 to 60/);
  assertError(mod((t) => { t.itineraries[0].days = 4.5; }), /days must be a whole number from 1 to 60/);
  assertError(mod((t) => { delete t.itineraries[0].days; }), /days must be a whole number from 1 to 60/);
});

test('starter-itineraries.json: ids, names and text must be clean and unique', () => {
  const mod = (fn) => {
    const table = makeStarters();
    fn(table);
    return run(starterRoot(table));
  };
  assertError(mod((t) => { t.version = 2; }), /version must be 1/);
  assertError(mod((t) => { t.note = '  '; }), /note must say what the table is/);
  assertError(mod((t) => { t.itineraries = []; }), /itineraries must be a non-empty list/);
  assertError(mod((t) => { t.itineraries[0].id = 'Test Land!'; }), /id must be kebab-case/);
  assertError(mod((t) => { t.itineraries[0].name = ' Padded '; }), /name is required, trimmed and one line/);
  assertError(mod((t) => { t.itineraries[0].pitch = 'two\nlines'; }), /pitch is required, trimmed and one line/);
  assertError(mod((t) => { t.itineraries[0].pitch = ''; }), /pitch is required, trimmed and one line/);
  assertError(mod((t) => {
    t.itineraries.push({ ...t.itineraries[0], name: 'Another week' });
  }), /duplicate id 'testland-week'/);
  assertError(mod((t) => {
    t.itineraries.push({ ...t.itineraries[0], id: 'another-week', name: 'A week in TESTLAND' });
  }), /duplicate name 'A week in TESTLAND'/);
  assertError(mod((t) => { t.itineraries[0] = 'not an object'; }), /not an object/);
});

// --- The command line ---

test('CLI: the real dataset validates and a broken file exits 1 with the record named', () => {
  const cli = join(repoRoot, 'scripts', 'validate-data.mjs');
  const ok = spawnSync(process.execPath, [cli], { cwd: repoRoot, encoding: 'utf8' });
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /OK: \d+ destinations, \d+ points of interest in \d+ file\(s\)(?:, a phrasebook of .*)?(?:, \d+ starter itineraries)?\./);

  const tmp = mkdtempSync(join(tmpdir(), 'tripcanvas-validate-cli-'));
  roots.push(tmp);
  const city = makeCity();
  city.pois[0].lat = 95;
  const badFile = join(tmp, 'bad.json');
  writeFileSync(badFile, JSON.stringify([city], null, 2));
  const bad = spawnSync(process.execPath, [cli, badFile], { cwd: repoRoot, encoding: 'utf8' });
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /bad\.json > \[0\] testville > pois\[0\] testville-sight-1: lat must be a number between -90 and 90 \(got 95\)/);
  assert.match(bad.stderr, /FAILED: 1 problem\(s\) in 1 file\(s\)\./);

  const goodFile = join(tmp, 'good.json');
  writeFileSync(goodFile, JSON.stringify([makeCity()], null, 2));
  const good = spawnSync(process.execPath, [cli, goodFile], { cwd: repoRoot, encoding: 'utf8' });
  assert.equal(good.status, 0, good.stderr);
  assert.match(good.stdout, /OK: 1 destinations, 6 points of interest in 1 file\(s\)\./);
});

test('CLI: duplicate ids across two given files exit 1', () => {
  const cli = join(repoRoot, 'scripts', 'validate-data.mjs');
  const tmp = mkdtempSync(join(tmpdir(), 'tripcanvas-validate-cli-'));
  roots.push(tmp);
  const a = join(tmp, 'one.json');
  const b = join(tmp, 'two.json');
  writeFileSync(a, JSON.stringify([makeCity({ id: 'twin', name: 'Twin One' })], null, 2));
  writeFileSync(b, JSON.stringify([makeCity({ id: 'twin', name: 'Twin Two' })], null, 2));
  const res = spawnSync(process.execPath, [cli, a, b], { cwd: repoRoot, encoding: 'utf8' });
  assert.equal(res.status, 1);
  assert.match(res.stderr, /duplicate destination id/);
  assert.match(res.stderr, /FAILED: \d+ problem\(s\) in 2 file\(s\)\./);
});

