// The Wikipedia/Wikidata matcher (scripts/verify/match.mjs) on evidence recorded from the real APIs
// on 2026-12-15 (scripts/test/fixtures/verify-evidence.json, written by
// `node scripts/verify-wikidata.mjs --evidence`). No network: this replays the decisions.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { candidatePoint, correction, decide, decimals, distanceM, looksLikeGcj02, namesMatch, samePlace, toleranceClass, tokens, TOLERANCE_M, wrongKind } from '../verify/match.mjs';

const fixtures = JSON.parse(readFileSync(new URL('./fixtures/verify-evidence.json', import.meta.url), 'utf8'));
const byId = new Map(fixtures.map((f) => [f.poi.id, f]));
const ev = (id) => {
  const f = byId.get(id);
  assert.ok(f, `fixture ${id} is recorded`);
  return structuredClone(f);
};

test('names match across accents, plurals, word order noise and the city name', () => {
  assert.deepEqual(tokens('Széchenyi Baths'), ['szechenyi', 'bath']);
  assert.ok(namesMatch('Szechenyi Thermal Bath', 'Széchenyi thermal bath', 'Budapest'));
  assert.ok(namesMatch('Blue Mosque', 'Blue Mosque, Istanbul', 'Istanbul'));
  assert.ok(namesMatch('Edinburgh Castle', 'Edinburgh Castle', 'Edinburgh'));
  assert.ok(namesMatch("St Mary's Cathedral", "St Mary's Cathedral, Sydney", 'Sydney'));
});

test('a match on generic words alone is not a match', () => {
  assert.ok(!namesMatch('Central Market', 'Central Market Hall of Riga', 'Athens'));
  assert.ok(!namesMatch('Old Town', 'Old Town Square', 'Prague'));
  assert.ok(!namesMatch('Gondola Ride', 'Tow boat ride', 'Venice'));
});

test('a page about the place a sight is named after, or named after the sight, is not the sight', () => {
  assert.ok(!namesMatch('Mercado de Coyoacan', 'Coyoacán', 'Mexico City'));
  assert.ok(!namesMatch('Coconut Grove', 'Coconut Grove Playhouse', 'Miami'));
  assert.ok(namesMatch('Coconut Grove', 'Coconut Grove, Miami', 'Miami'));
});

test('pages of the wrong kind, the city itself and far namesakes never confirm a sight', () => {
  const poi = { id: 't-x', name: 'Palermo Soho', lat: -34.5885, lon: -58.43, category: 'neighborhood' };
  const dest = { name: 'Buenos Aires', lat: -34.6037, lon: -58.3816, countryCode: 'AR' };
  const base = { poi, dest, retrieved: '2026-12-15' };
  const station = { title: 'Palermo (Buenos Aires Underground)', lat: -34.5885, lon: -58.4301, description: 'Buenos Aires Underground station' };
  assert.equal(wrongKind({ name: 'Hoa Lo Prison' }, { description: 'prison used for prisoners of war' }), false, 'free-text descriptions only reject on telling words');
  assert.equal(wrongKind(poi, station), true);
  assert.equal(decide({ ...base, candidates: [station] }).status, 'unconfirmed');
  const city = { title: 'Buenos Aires', lat: -34.5885, lon: -58.4301, via: 'title', redirectFrom: 'Palermo Soho' };
  assert.equal(decide({ ...base, candidates: [city] }).status, 'unconfirmed');
  const namesake = { title: 'Palermo Soho', lat: 38.1157, lon: 13.3615 }; // in Sicily
  const far = decide({ ...base, candidates: [namesake] });
  assert.equal(far.reason, 'far-from-city');
  assert.equal(far.entry.status, 'unconfirmed');
});

test('a coarse source point (2 decimals) neither confirms nor corrects', () => {
  assert.equal(decimals(31.21), 2);
  assert.equal(decimals(121.4647), 4);
  const coarse = { title: 'Colaba Causeway', lat: 18.91, lon: 72.81 };
  assert.equal(candidatePoint(coarse).lowPrecision, true);
  assert.equal(candidatePoint({ title: 'Ein Bokek', lat: 31.2, lon: 35.3625 }).lowPrecision, undefined, 'trailing zeros are not coarseness');
  const finer = candidatePoint({ ...coarse, wikidata: { lat: 18.9152, lon: 72.8258 } });
  assert.equal(finer.from, 'Wikidata P625');
  const poi = { id: 't-c', name: 'Colaba Causeway', lat: 18.9208, lon: 72.8305, category: 'market' };
  const r = decide({ poi, dest: { name: 'Mumbai', lat: 19.076, lon: 72.8777, countryCode: 'IN' }, retrieved: '2026-12-15', candidates: [coarse] });
  assert.equal(r.reason, 'low-precision');
  assert.throws(() => correction(r, poi, '2026-12-15', 'x'), /too coarse/);
});

test('distances and tolerance classes', () => {
  assert.ok(Math.abs(distanceM(0, 0, 0, 1) - 111195) < 5);
  assert.equal(toleranceClass({ name: 'Sydney Opera House', category: 'landmark' }), 'point');
  assert.equal(toleranceClass({ name: 'Bondi Beach', category: 'beach' }), 'area');
  assert.equal(toleranceClass({ name: 'Tijuca National Park', category: 'nature' }), 'large');
  assert.ok(TOLERANCE_M.point < 500, 'the point tolerance stays under the ~500 m GCJ-02 shift');
});

test('the GCJ-02 check fires only for an eastward ~500 m offset in mainland China', () => {
  const src = { lat: 31.2292, lon: 121.4875 };
  assert.ok(looksLikeGcj02('CN', { lat: 31.2272, lon: 121.4921 }, src)); // Yu Garden's old point
  assert.ok(!looksLikeGcj02('JP', { lat: 31.2272, lon: 121.4921 }, src));
  assert.ok(!looksLikeGcj02('CN', { lat: 31.2252, lon: 121.4875 }, src)); // due south
});

test('recorded: well-known sights are confirmed with a Wikipedia URL and the retrieved date', () => {
  for (const id of ['sydney-opera-house', 'edinburgh-castle', 'budapest-szechenyi-baths']) {
    const r = decide(ev(id));
    assert.equal(r.status, 'confirmed', id);
    assert.match(r.entry.source, /^https:\/\/en\.wikipedia\.org\/wiki\//);
    assert.match(r.entry.checked, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(r.distance <= r.tolerance);
  }
});

test('recorded: a name inside a longer local name still matches (Al-Khazneh for "The Treasury (Al-Khazneh)")', () => {
  const r = decide(ev('petra-treasury'));
  assert.equal(r.status, 'confirmed');
  assert.equal(r.candidate.title, 'Al-Khazneh');
});

test('recorded: a reviewed alias names the page and shuts out namesakes, but the distance check still applies', () => {
  const e = ev('munich-hofbrauhaus');
  assert.equal(e.alias, 'Hofbräuhaus am Platzl');
  // The state brewery in Riem, 8.8 km out, is what "Hofbrauhaus" redirects to on Wikipedia.
  e.candidates.push({ title: 'Staatliches Hofbräuhaus in München', lat: 48.1435, lon: 11.6983, via: 'title', redirectFrom: 'Hofbrauhaus' });
  const r = decide(e);
  assert.equal(r.status, 'confirmed');
  assert.equal(r.candidate.title, 'Hofbräuhaus am Platzl');
  assert.match(r.entry.note, /reviewed alias/);
  e.poi.lat += 0.02; // about 2.2 km north: the alias alone must not confirm it
  assert.equal(decide(e).status, 'review');
});

test('recorded: an event article and a building named after a district are turned down', () => {
  const m = decide(ev('jerusalem-mahane-yehuda'));
  assert.equal(m.status, 'confirmed');
  assert.equal(m.candidate.title, 'Mahane Yehuda Market', 'not the bombing articles');
  const g = decide(ev('miami-coconut-grove'));
  assert.notEqual(g.status, 'confirmed', 'the schoolhouse, playhouse and convention center are not the neighbourhood');
  assert.ok(!/Schoolhouse|Playhouse|Convention/.test(g.candidate?.title || ''));
});

test('recorded: a GCJ-02 shift in Shanghai and a coarse source point are flagged, not confirmed', () => {
  assert.equal(decide(ev('shanghai-tianzifang')).reason, 'gcj02');
  // Juhu Beach: the only page is the suburb "Juhu", published to 2 decimals. Since the 2026-12-15 audit
  // the suburb is turned down before its precision is looked at; both rules keep the beach unconfirmed.
  const juhu = ev('mumbai-juhu-beach');
  assert.notEqual(decide(juhu).status, 'confirmed');
  assert.ok(juhu.candidates.some((c) => c.title === 'Juhu' && candidatePoint(c).lowPrecision), 'the suburb point is coarse');
});

test('recorded: the Bou Inania correction moves the sight onto the source point', () => {
  const e = ev('fez-bou-inania-madrasa');
  const r = decide(e);
  assert.equal(r.reason, 'outside-tolerance');
  const fixed = correction(r, e.poi, e.retrieved, 'Reviewed.');
  assert.deepEqual([fixed.lat, fixed.lon], [34.0619, -4.9828]);
  assert.equal(fixed.entry.source, 'https://en.wikipedia.org/wiki/Bou_Inania_Madrasa');
});

test('recorded: a sight with no page of its own stays unconfirmed, with no source', () => {
  const r = decide(ev('venice-gondola-ride'));
  assert.equal(r.status, 'unconfirmed');
  assert.equal(r.entry.status, 'unconfirmed');
  assert.equal(r.entry.source, '');
});

test('recorded: a named page outside the tolerance is never written as verified', () => {
  const e = ev('sydney-opera-house');
  e.poi.lat -= 0.01; // move the file point about 1.1 km south
  const r = decide(e);
  assert.equal(r.status, 'review');
  assert.equal(r.entry.status, 'unconfirmed');
  assert.equal(r.entry.source, '');
  assert.match(r.entry.note, /outside the 400 m tolerance/);
});

test('no verified record without a retrieved date', () => {
  const e = ev('sydney-opera-house');
  delete e.retrieved;
  assert.throws(() => decide(e), /retrieved date/);
  const r = decide(ev('sydney-opera-house'));
  assert.throws(() => correction(r, e.poi, undefined, 'x'), /retrieved date/);
});

test('a reviewed correction cites the source and records old -> new', () => {
  const e = ev('sydney-opera-house');
  e.poi.lat = -33.8668;
  const r = decide(e);
  const fixed = correction(r, e.poi, e.retrieved, 'Reviewed.');
  assert.equal(fixed.entry.status, 'corrected');
  assert.match(fixed.entry.source, /^https:\/\//);
  assert.match(fixed.entry.note, /^lat\/lon -33\.8668, 151\.2153 -> -33\.8568, 151\.2151\./);
});

// Regressions from the independent audit of 2026-12-15 (reviews/2026-12-15-data-verification-audit.md):
// each of these was written as "confirmed" by the first run. The fixtures are the evidence that run used.

test('audit: a barrio is not the corner of it the sight names ("Palermo, Buenos Aires" for "Palermo Soho")', () => {
  const r = decide(ev('buenos-aires-palermo-soho'));
  assert.notEqual(r.status, 'confirmed');
  assert.notEqual(r.candidate?.title, 'Palermo, Buenos Aires');
});

test('audit: the suburb "Mount Eden" is not the volcano "Maungawhau (Mount Eden)"', () => {
  const e = ev('auckland-mount-eden');
  const r = decide(e);
  assert.equal(r.status, 'confirmed');
  assert.equal(r.candidate.title, 'Maungawhau / Mount Eden');
  e.candidates = e.candidates.filter((c) => c.title !== 'Maungawhau / Mount Eden');
  assert.notEqual(decide(e).status, 'confirmed', 'the suburb page alone must not confirm the volcano');
});

test('audit: a Wikidata point whose stated precision is about 1 km cannot confirm (Wynyard Quarter, Taejongdae)', () => {
  for (const id of ['auckland-viaduct-harbour', 'busan-taejongdae']) {
    const r = decide(ev(id));
    assert.equal(r.reason, 'low-precision', id);
    assert.equal(r.entry.source, '', id);
  }
  assert.equal(candidatePoint({ title: 'x', wikidata: { lat: -36.8412, lon: 174.756, precision: 0.0112 } }).lowPrecision, true);
  assert.equal(candidatePoint({ title: 'x', wikidata: { lat: -36.8412, lon: 174.756, precision: 0.0001 } }).lowPrecision, false);
});

test('audit: a suburb is not a street named after it ("Ponsonby, New Zealand" for "Ponsonby Road")', () => {
  assert.notEqual(decide(ev('auckland-ponsonby-road')).status, 'confirmed');
});

test('audit: a containing village or island does not lend its 3 km tolerance to a viewpoint on it', () => {
  // Both were reviewed aliases pointing at the larger place; the aliases are withdrawn, but even with
  // the alias the sight keeps the tolerance of what it is (a viewpoint: 400 m).
  const n = decide(ev('kathmandu-nagarkot'));
  assert.equal(n.status, 'review');
  assert.equal(n.tolerance, TOLERANCE_M.point);
  const v = decide(ev('dubai-the-view-at-the-palm'));
  assert.equal(v.status, 'review');
  assert.equal(v.tolerance, TOLERANCE_M.point);
  // A page that is the sight itself still sets the class: Wanaka the town, Kahlenberg the mountain.
  assert.equal(toleranceClass({ name: 'Kahlenberg', category: 'viewpoint' }, 'Kahlenberg', ['mountain']), 'large');
  assert.ok(samePlace('Torquay and Bells Beach', 'Bells Beach', 'Melbourne'));
  assert.ok(!samePlace('Palm Jumeirah and The View at The Palm', 'Palm Jumeirah', 'Dubai', { parts: false }));
  assert.ok(!samePlace('Nagarkot Viewpoint', 'Nagarkot', 'Kathmandu'));
});

test('audit: a bay is not the beach on its shore ("English Bay, Vancouver" for "English Bay Beach")', () => {
  assert.notEqual(decide(ev('vancouver-english-bay-beach')).status, 'confirmed');
});

test('audit: a page a person rejected for a sight never confirms it (scripts/verify/rejections.json)', () => {
  const rejections = JSON.parse(readFileSync(new URL('../verify/rejections.json', import.meta.url), 'utf8'));
  for (const id of ['rio-de-janeiro-jardim-botanico', 'vancouver-granville-island-public-market']) {
    const e = ev(id);
    assert.equal(decide(e).status, 'confirmed', `${id}: the first run's evidence confirms it`);
    assert.ok(rejections[id]?.why, `${id}: the rejection says why`);
    assert.notEqual(decide({ ...e, rejected: rejections[id].titles }).status, 'confirmed', id);
  }
});
