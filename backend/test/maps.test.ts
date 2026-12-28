// Map exports (KML, GPX, GeoJSON): golden files for a fixed three-city trip, XML well-formedness,
// the schema essentials of each format, escaping, and a 500-case fuzz over random trips.
// Refresh the golden files, only when an export changes on purpose, with:
//   UPDATE_GOLDEN=1 node --import tsx --test backend/test/maps.test.ts
// The Markdown and iCalendar goldens beside them pin those two formats byte for byte.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { allDestinations } from '../src/data.js';
import { EXPORT_FORMATS, exportTrip, tripToGeoJson, tripToGpx, tripToIcs, tripToKml, tripToMarkdown } from '../src/engine/export.js';
import { PlanError, planTrip } from '../src/engine/planner.js';
import type { PlanInput } from '../src/engine/planner.js';
import { xmlText } from '../src/engine/maps.js';
import { DISCLAIMER, trainTimesNote } from '../src/engine/provenance.js';
import type { Trip } from '../src/types.js';
import { mapsTrip } from './maps-fixture.js';
import { badXmlChar, kid, kids, parseXml } from './xml-check.js';
import type { XmlNode } from './xml-check.js';

const GOLDEN = join(dirname(fileURLToPath(import.meta.url)), 'golden');
const trip: Trip = mapsTrip;

/**
 * The two sentences that quote the dataset's verification counts (how many sights and train times
 * are sourced) change whenever the dataset is checked further: the goldens hold a marker instead,
 * so they move only when an export does.
 */
function stable(text: string): string {
  return text.split(DISCLAIMER).join('{DISCLAIMER}').split(trainTimesNote(trip.legs) ?? '\0').join('{TRAIN-TIMES-NOTE}');
}

/** Compare with a golden file (line endings normalised: a Windows checkout may have changed them). */
function golden(name: string, text: string): void {
  const actual = stable(text);
  const file = join(GOLDEN, name);
  if (process.env.UPDATE_GOLDEN) {
    mkdirSync(GOLDEN, { recursive: true });
    writeFileSync(file, actual);
    return;
  }
  assert.ok(existsSync(file), `${name} is missing: run with UPDATE_GOLDEN=1`);
  assert.equal(actual, readFileSync(file, 'utf8').replace(/\r\n/g, '\n'), `${name} changed: review it, then refresh with UPDATE_GOLDEN=1`);
}

test('golden files: the fixed three-city trip in every format', () => {
  golden('trip.kml', tripToKml(trip));
  golden('trip.gpx', tripToGpx(trip));
  golden('trip.geojson', tripToGeoJson(trip));
  // Markdown and iCalendar are as they were before the map formats existed.
  golden('trip.md', tripToMarkdown(trip));
  golden('trip.ics', tripToIcs(trip).replace(/\r\n/g, '\n'));
});

// ---------- the XML check itself ----------

test('the XML check accepts well-formed documents and rejects broken ones', () => {
  assert.equal(parseXml('<?xml version="1.0" encoding="UTF-8"?>\n<a x="1"><b>t &amp; &#x41; &#66;</b><c/></a>\n').children.length, 2);
  for (const bad of [
    '<a><b></a></b>',
    '<a>',
    '<a></a><b></b>',
    '<a x=1></a>',
    '<a x="1" x="2"/>',
    '<a>1 & 2</a>',
    '<a>&nbsp;</a>',
    '<a x="<"/>',
    '<a>\u0001</a>',
    '<a>\ud800</a>',
    'text<a/>',
    '<a/>text',
    '<a>]]></a>',
    '<1a/>',
    '<a x="1"y="2"/>',
  ]) {
    assert.throws(() => parseXml(bad), Error, JSON.stringify(bad));
  }
});

// ---------- helpers over the parsed documents ----------

const inRange = (lat: number, lon: number): boolean => Number.isFinite(lat) && Number.isFinite(lon) && lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180;

/** "lon,lat,alt" tuples separated by white space. */
function kmlTuples(text: string): Array<{ lon: number; lat: number }> {
  return text
    .trim()
    .split(/\s+/)
    .map((t) => {
      const [lon, lat, alt, extra] = t.split(',').map(Number);
      assert.equal(extra, undefined, `too many parts in ${t}`);
      assert.ok(alt === undefined || Number.isFinite(alt), t);
      return { lon, lat };
    });
}

const folders = (kml: XmlNode): XmlNode[] => kids(kid(kml, 'Document'), 'Folder');

// ---------- KML ----------

test('KML: OGC 2.2 structure, a Folder per day, numbered Placemarks, a LineString per day', () => {
  const kml = parseXml(tripToKml(trip));
  assert.equal(kml.name, 'kml');
  assert.equal(kml.attrs.xmlns, 'http://www.opengis.net/kml/2.2');
  const doc = kid(kml, 'Document');
  assert.equal(kid(doc, 'name').text, trip.title);
  assert.match(kid(doc, 'description').text, /2027-05-10 to 2027-05-14 · 2 travelers · balanced pace · mid budget/);
  assert.match(kid(doc, 'description').text, /planning estimates/);

  const fs = folders(kml);
  assert.equal(fs.length, 1 + trip.days.length, 'the cities, then one Folder per day');
  assert.equal(kid(fs[0], 'name').text, 'Cities');
  assert.deepEqual(kids(fs[0], 'Placemark').map((p) => kid(p, 'name').text), ['Lisbon', 'Madrid', 'Paris']);

  // Styles: every styleUrl points at a Style that exists; a Style has a KML colour (aabbggrr).
  const styles = new Map(kids(doc, 'Style').map((s) => [s.attrs.id, s]));
  for (const s of [...styles.values()].filter((x) => x.attrs.id !== 'city')) {
    assert.match(kid(kid(s, 'IconStyle'), 'color').text, /^[0-9a-f]{8}$/);
    assert.match(kid(kid(s, 'LineStyle'), 'color').text, /^[0-9a-f]{8}$/);
  }
  trip.days.forEach((d, i) => {
    const f = fs[i + 1];
    assert.equal(kid(f, 'name').text, `Day ${d.day} - ${d.city}: ${d.title} (${d.date})`);
    const marks = kids(f, 'Placemark');
    const pins = marks.filter((p) => p.children.some((c) => c.name === 'Point'));
    assert.equal(pins.length, d.stops.length);
    pins.forEach((p, k) => {
      const s = d.stops[k];
      assert.equal(kid(p, 'name').text, `${k + 1}. ${s.name}`);
      const [pt] = kmlTuples(kid(kid(p, 'Point'), 'coordinates').text);
      assert.deepEqual(pt, { lon: s.lon, lat: s.lat }, 'KML coordinates are lon,lat');
      assert.ok(styles.has(kid(p, 'styleUrl').text.slice(1)));
      // Schema order inside a Placemark: name, description, styleUrl, ExtendedData, geometry.
      assert.deepEqual(p.children.map((c) => c.name), ['name', 'description', 'styleUrl', 'ExtendedData', 'Point']);
      const desc = kid(p, 'description').text;
      assert.ok(desc.includes(`${s.start}-${s.end} (${s.durationHours} h)`), desc);
      assert.ok(desc.includes(s.costUSD > 0 ? `about $` : 'free'), desc);
      assert.ok(desc.includes(s.blurb), desc);
    });
    const lines = marks.filter((p) => p.children.some((c) => c.name === 'LineString'));
    if (d.stops.length >= 2) {
      assert.equal(lines.length, 1, `day ${d.day}: one route`);
      const ls = kid(lines[0], 'LineString');
      const pts = kmlTuples(kid(ls, 'coordinates').text);
      assert.deepEqual(pts, d.stops.map((s) => ({ lon: s.lon, lat: s.lat })), 'route in visit order');
      assert.equal(styles.get(kid(lines[0], 'styleUrl').text.slice(1))?.name, 'Style');
    } else assert.equal(lines.length, 0, `day ${d.day}: a LineString needs two points`);
  });
  // The closing note and the journey are in the text.
  const all = tripToKml(trip);
  assert.ok(all.includes('Prado Museum is usually closed on Wednesdays'));
  assert.ok(!all.includes('Reina Sofia is usually closed'), 'a note for another weekday is left out');
  assert.ok(all.includes('Train from Lisbon to Madrid via Badajoz: about 10.5 h, $95 per person.'));
  // Each day has its own colour while there are colours to give.
  const colours = new Set(
    fs.slice(1).flatMap((f) => kids(f, 'Placemark').slice(0, 1).map((p) => kid(kid(styles.get(kid(p, 'styleUrl').text.slice(1))!, 'LineStyle'), 'color').text)),
  );
  assert.ok(colours.size >= 4);
});

test('KML: a day whose colour index wraps keeps a valid style reference', () => {
  const long = structuredClone(trip);
  long.days = Array.from({ length: 20 }, (_, i) => ({ ...structuredClone(trip.days[0]), day: i + 1, date: undefined }));
  const kml = parseXml(tripToKml(long));
  const doc = kid(kml, 'Document');
  const ids = new Set(kids(doc, 'Style').map((s) => s.attrs.id));
  for (const m of JSON.stringify(tripToKml(long)).matchAll(/#(day\d+)/g)) assert.ok(ids.has(m[1]), m[1]);
});

// ---------- GPX ----------

test('GPX 1.1: namespace, metadata, a waypoint per stop, a route per day', () => {
  const gpx = parseXml(tripToGpx(trip));
  assert.equal(gpx.name, 'gpx');
  assert.equal(gpx.attrs.version, '1.1');
  assert.equal(gpx.attrs.creator, 'TripCanvas');
  assert.equal(gpx.attrs.xmlns, 'http://www.topografix.com/GPX/1/1');
  assert.equal(gpx.attrs['xsi:schemaLocation'], 'http://www.topografix.com/GPX/1/1 http://www.topografix.com/GPX/1/1/gpx.xsd');
  // Order in gpx.xsd: metadata, wpt*, rte*, trk*, extensions.
  const names = gpx.children.map((c) => c.name);
  assert.equal(names[0], 'metadata');
  const firstRte = names.indexOf('rte');
  assert.ok(names.slice(1, firstRte).every((n) => n === 'wpt') && names.slice(firstRte).every((n) => n === 'rte'));

  const meta = kid(gpx, 'metadata');
  assert.deepEqual(meta.children.map((c) => c.name), ['name', 'desc', 'time', 'bounds']);
  assert.equal(kid(meta, 'name').text, trip.title);
  assert.equal(kid(meta, 'time').text, '2027-05-10T00:00:00Z');
  const stops = trip.days.flatMap((d) => d.stops.map((s, k) => ({ d, s, k })));
  const wpts = kids(gpx, 'wpt');
  assert.equal(wpts.length, stops.length);
  wpts.forEach((w, i) => {
    const { d, s, k } = stops[i];
    assert.equal(Number(w.attrs.lat), s.lat);
    assert.equal(Number(w.attrs.lon), s.lon);
    assert.ok(inRange(Number(w.attrs.lat), Number(w.attrs.lon)) && Number(w.attrs.lon) < 180);
    // wptType order: name, cmt, desc, src, link, sym, type.
    assert.deepEqual(w.children.map((c) => c.name), ['name', 'desc', 'type']);
    assert.equal(kid(w, 'name').text, `D${d.day}-${k + 1} ${s.name}`);
    assert.equal(kid(w, 'type').text, s.category);
    assert.ok(kid(w, 'desc').text.includes(`${s.start}-${s.end}`));
  });
  const b = kid(meta, 'bounds');
  assert.deepEqual(Object.keys(b.attrs).sort(), ['maxlat', 'maxlon', 'minlat', 'minlon']);
  assert.equal(Number(b.attrs.minlon), -9.216);
  assert.equal(Number(b.attrs.maxlon), 2.3450);
  assert.equal(Number(b.attrs.maxlat), 48.8606);

  const rtes = kids(gpx, 'rte');
  const withStops = trip.days.filter((d) => d.stops.length);
  assert.equal(rtes.length, withStops.length, 'a route per day that has stops');
  rtes.forEach((r, i) => {
    const d = withStops[i];
    assert.deepEqual(r.children.map((c) => c.name).filter((n, j, a) => a.indexOf(n) === j), ['name', 'desc', 'number', 'rtept']);
    assert.equal(kid(r, 'number').text, String(d.day));
    assert.deepEqual(kids(r, 'rtept').map((p) => [Number(p.attrs.lat), Number(p.attrs.lon)]), d.stops.map((s) => [s.lat, s.lon]), 'route in visit order');
  });
});

test('GPX: no start date leaves the metadata time out, and the file does not depend on the clock', () => {
  const undated = structuredClone(trip);
  delete undated.startDate;
  delete undated.endDate;
  const text = tripToGpx(undated);
  assert.ok(!text.includes('<time>'));
  assert.equal(parseXml(text).name, 'gpx');
  assert.equal(tripToGpx(trip), tripToGpx(trip));
  // Longitude 180 is outside GPX's [-180, 180): it is written as -180.
  const edge = structuredClone(trip);
  edge.days[0].stops[0].lon = 180;
  assert.ok(tripToGpx(edge).includes('lon="-180"'));
  assert.ok(!/lon="180"/.test(tripToGpx(edge)));
});

// ---------- GeoJSON ----------

interface Feature {
  type: string;
  geometry: { type: string; coordinates: unknown };
  properties: Record<string, unknown>;
}

/** RFC 7946 checks that apply to what the export writes. */
function assertGeoJson(text: string, where: string): { features: Feature[]; name: string } {
  const doc = JSON.parse(text) as { type: string; name: string; features: Feature[]; crs?: unknown; bbox?: unknown };
  assert.equal(doc.type, 'FeatureCollection', where);
  assert.equal(doc.crs, undefined, `${where}: RFC 7946 has no crs member`);
  assert.ok(Array.isArray(doc.features), where);
  const position = (p: unknown): void => {
    assert.ok(Array.isArray(p) && p.length === 2, `${where}: a position is [lon, lat]`);
    const [lon, lat] = p as number[];
    assert.ok(typeof lon === 'number' && typeof lat === 'number' && inRange(lat, lon), `${where}: bad position ${JSON.stringify(p)}`);
  };
  // JSON.stringify writes a NaN as null and a bare NaN is not JSON: neither may appear anywhere.
  assert.ok(!JSON.stringify(doc).includes(':null') && !JSON.stringify(doc).includes('[null') && !JSON.stringify(doc).includes(',null'), `${where}: null in the output`);
  for (const f of doc.features) {
    assert.equal(f.type, 'Feature', where);
    assert.equal(typeof f.properties, 'object', where);
    assert.ok(f.properties && !Array.isArray(f.properties), where);
    if (f.geometry.type === 'Point') position(f.geometry.coordinates);
    else if (f.geometry.type === 'LineString') {
      const c = f.geometry.coordinates as unknown[];
      assert.ok(Array.isArray(c) && c.length >= 2, `${where}: a LineString has two or more positions`);
      c.forEach(position);
    } else assert.fail(`${where}: unexpected geometry ${f.geometry.type}`);
  }
  return doc;
}

test('GeoJSON: RFC 7946 FeatureCollection, [lon, lat], properties per stop, a LineString per day', () => {
  const doc = assertGeoJson(tripToGeoJson(trip), 'fixture');
  assert.equal(doc.name, trip.title);
  const kind = (k: string): Feature[] => doc.features.filter((f) => f.properties.kind === k);
  assert.deepEqual(kind('city').map((f) => f.properties.name), ['Lisbon', 'Madrid', 'Paris']);
  assert.deepEqual(kind('city')[0].geometry.coordinates, [-9.1393, 38.7223]);
  const stops = kind('stop');
  const expected = trip.days.flatMap((d) => d.stops.map((s, k) => ({ d, s, k })));
  assert.equal(stops.length, expected.length);
  stops.forEach((f, i) => {
    const { d, s, k } = expected[i];
    assert.equal(f.geometry.type, 'Point');
    assert.deepEqual(f.geometry.coordinates, [s.lon, s.lat]);
    assert.equal(f.properties.day, d.day);
    assert.equal(f.properties.order, k + 1);
    assert.equal(f.properties.name, s.name);
    assert.equal(f.properties.start, s.start);
    assert.equal(f.properties.end, s.end);
    assert.equal(f.properties.durationHours, s.durationHours);
    assert.equal(f.properties.costUSD, s.costUSD);
    assert.equal(f.properties.date, d.date);
    assert.equal('neighborhood' in f.properties, Boolean(s.neighborhood));
  });
  assert.equal(stops.find((f) => f.properties.name === 'Prado Museum')?.properties.closedNote, trip.warnings[0]);
  const routes = kind('route');
  assert.deepEqual(routes.map((f) => f.properties.day), [1, 3, 5], 'a route for each day with two or more stops');
  routes.forEach((f) => {
    const d = trip.days[(f.properties.day as number) - 1];
    assert.deepEqual(f.geometry.coordinates, d.stops.map((s) => [s.lon, s.lat]));
  });
  // Features are in the order a reader walks them: cities, then each day's stops and its route.
  assert.equal(doc.features.at(-1)?.properties.kind, 'route');
});

test('GeoJSON: coordinates are never rounded, and an invalid coordinate is left out', () => {
  const odd = structuredClone(trip);
  odd.days[0].stops[0].lat = 38.691638;
  odd.days[0].stops[0].lon = -9.216012;
  odd.days[0].stops[1].lat = Number.NaN;
  odd.days[0].stops[2].lon = 181;
  const text = tripToGeoJson(odd);
  assert.ok(text.includes('[-9.216012, 38.691638]'));
  const doc = assertGeoJson(text, 'odd');
  assert.equal(doc.features.filter((f) => f.properties.kind === 'stop' && f.properties.day === 1).length, 1);
  assert.ok(!doc.features.some((f) => f.properties.kind === 'route' && f.properties.day === 1), 'one valid stop gives no LineString');
  // KML and GPX leave the same stops out.
  assert.ok(!/\bNaN\b/.test(tripToKml(odd)) && !/\bNaN\b/.test(tripToGpx(odd)));
  assert.equal(kids(parseXml(tripToGpx(odd)), 'wpt').length, 9 - 2);
});

// ---------- escaping ----------

const NASTY = `A & B <c> "d" 'e' ]]> &amp; &#65;`;

test('escaping: & < > " \' in names are escaped in XML and survive the round trip', () => {
  const t = structuredClone(trip);
  t.title = NASTY;
  t.days[0].stops[0].name = NASTY;
  t.days[0].stops[0].blurb = NASTY;
  t.days[0].stops[0].neighborhood = NASTY;
  t.days[0].city = NASTY;
  t.cities[0].name = NASTY;
  for (const [format, text] of [['kml', tripToKml(t)], ['gpx', tripToGpx(t)]] as const) {
    assert.ok(text.includes('A &amp; B &lt;c&gt; &quot;d&quot; &apos;e&apos; ]]&gt; &amp;amp; &amp;#65;'), format);
    assert.ok(!text.includes('<c>') && !text.includes(']]>'), format);
    const root = parseXml(text);
    const names = JSON.stringify(root);
    assert.ok(names.includes(JSON.stringify(NASTY).slice(1, -1)), `${format}: the name decodes back to what was typed`);
  }
  assert.equal(kid(kid(parseXml(tripToKml(t)), 'Document'), 'name').text, NASTY);
  assert.equal(kid(kid(parseXml(tripToGpx(t)), 'metadata'), 'name').text, NASTY);
  const doc = assertGeoJson(tripToGeoJson(t), 'nasty');
  assert.equal(doc.name, NASTY);
  assert.equal(doc.features.find((f) => f.properties.kind === 'stop')?.properties.name, NASTY);
  // The same name in an attribute value (a Data name) stays one attribute.
  assert.equal(xmlText(`"'<>&`), '&quot;&apos;&lt;&gt;&amp;');
});

test('escaping: control characters, lone surrogates and line breaks cannot break a file', () => {
  const t = structuredClone(trip);
  t.title = 'Line\nbreak\r\n and \u0000nul\u0001 \u001f \ud800 lone \udc00 \ufffe end';
  t.days[0].stops[0].name = 'Two\nlines\tand\u000b a bell\u0007';
  t.days[0].stops[0].blurb = 'Blurb\nwith\r\nbreaks\u0000';
  for (const text of [tripToKml(t), tripToGpx(t)]) {
    assert.equal(badXmlChar(text), undefined);
    parseXml(text);
  }
  assert.equal(kid(kid(parseXml(tripToKml(t)), 'Document'), 'name').text, 'Line break and nul lone end');
  assert.match(tripToKml(t), /<name>1\. Two lines and a bell<\/name>/);
  const doc = assertGeoJson(tripToGeoJson(t), 'control');
  assert.equal(doc.name, 'Line break and nul lone end');
  assert.ok(!/[\ud800-\udbff](?![\udc00-\udfff])/.test(doc.name));
});

// ---------- the tool-level wiring ----------

test('exportTrip: file names, MIME types and extensions for the map formats', () => {
  const kml = exportTrip(trip, 'kml');
  assert.equal(kml.mimeType, 'application/vnd.google-earth.kml+xml');
  assert.match(kml.filename, /^[a-z0-9-]+\.kml$/);
  const gpx = exportTrip(trip, 'gpx');
  assert.equal(gpx.mimeType, 'application/gpx+xml');
  assert.match(gpx.filename, /^[a-z0-9-]+\.gpx$/);
  const gj = exportTrip(trip, 'geojson');
  assert.equal(gj.mimeType, 'application/geo+json');
  assert.match(gj.filename, /^[a-z0-9-]+\.geojson$/);
  assert.equal(kml.filename.replace(/\.kml$/, ''), gpx.filename.replace(/\.gpx$/, ''));
  assert.equal(kml.text, tripToKml(trip));
  assert.deepEqual([...EXPORT_FORMATS], ['markdown', 'ics', 'kml', 'gpx', 'geojson', 'csv', 'html', 'json']);
  // A map needs places, not dates: a trip with no start date exports.
  const undated = planTrip({ destinations: ['Tokyo', 'Kyoto'], days: 3 });
  for (const f of ['kml', 'gpx', 'geojson'] as const) assert.ok(exportTrip(undated, f).text.length > 100, f);
  assert.throws(() => exportTrip(undated, 'ics'), PlanError);
  // The two older formats are unchanged.
  assert.equal(exportTrip(trip, 'markdown').mimeType, 'text/markdown');
  assert.equal(exportTrip(trip, 'ics').mimeType, 'text/calendar');
});

test('a planned trip from the dataset: every stop and city is in each format at its dataset coordinates', () => {
  const t = planTrip({ destinations: ['Tokyo', 'Kyoto', 'Osaka'], days: 7, startDate: '2027-04-05' });
  const stops = t.days.flatMap((d) => d.stops);
  const kml = tripToKml(t);
  assert.equal(kml.split('<Point>').length - 1, stops.length + t.cities.length);
  const gpx = parseXml(tripToGpx(t));
  assert.equal(kids(gpx, 'wpt').length, stops.length);
  assert.equal(kids(gpx, 'rte').reduce((n, r) => n + kids(r, 'rtept').length, 0), stops.length);
  const doc = assertGeoJson(tripToGeoJson(t), 'planned');
  assert.equal(doc.features.filter((f) => f.properties.kind === 'stop').length, stops.length);
  for (const s of stops) assert.ok(kml.includes(`${s.lon},${s.lat},0`), s.name);
});

// ---------- fuzz ----------

/** Small seeded generator (mulberry32), so a failure can be reproduced. */
function rng(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test('500 random trips: KML, GPX and GeoJSON all parse and carry every stop', () => {
  const dests = allDestinations();
  const rand = rng(20261221);
  const int = (n: number): number => Math.floor(rand() * n);
  const pick = <T>(xs: T[]): T => xs[int(xs.length)];
  const tags = ['food', 'history', 'nature', 'art', 'nightlife', 'beach', 'hiking', 'shopping'];
  let planned = 0;
  for (let i = 0; i < 500; i++) {
    const n = 1 + int(5);
    const cities = [...new Set(Array.from({ length: n }, () => pick(dests).id))];
    const input: PlanInput = {
      destinations: cities,
      days: rand() < 0.2 ? undefined : cities.length + int(14),
      travelers: 1 + int(6),
      pace: pick(['relaxed', 'balanced', 'packed'] as const),
      interests: rand() < 0.6 ? [pick(tags), pick(tags)] : [],
      startDate: rand() < 0.5 ? `2027-${String(1 + int(12)).padStart(2, '0')}-${String(1 + int(28)).padStart(2, '0')}` : undefined,
      optimizeRoute: rand() < 0.7,
      travelMode: rand() < 0.4 ? 'train' : undefined,
    };
    const where = `case ${i}: ${JSON.stringify(input)}`;
    let t: Trip;
    try {
      t = planTrip(input);
    } catch (e) {
      assert.ok(e instanceof PlanError, `${where} threw ${e}`);
      continue;
    }
    planned++;
    const stops = t.days.flatMap((d) => d.stops);
    const routes = t.days.filter((d) => d.stops.length >= 2).length;

    const kmlText = tripToKml(t);
    assert.equal(badXmlChar(kmlText), undefined, where);
    const kml = parseXml(kmlText);
    const marks = folders(kml).flatMap((f) => kids(f, 'Placemark'));
    assert.equal(marks.filter((p) => p.children.some((c) => c.name === 'LineString')).length, routes, where);
    assert.equal(marks.filter((p) => p.children.some((c) => c.name === 'Point')).length, stops.length + t.cities.length, where);
    for (const p of marks) {
      const c = kid(p, p.children.some((x) => x.name === 'Point') ? 'Point' : 'LineString');
      for (const pt of kmlTuples(kid(c, 'coordinates').text)) assert.ok(inRange(pt.lat, pt.lon), where);
    }

    const gpxText = tripToGpx(t);
    assert.equal(badXmlChar(gpxText), undefined, where);
    const gpx = parseXml(gpxText);
    assert.equal(kids(gpx, 'wpt').length, stops.length, where);
    assert.equal(kids(gpx, 'rte').length, t.days.filter((d) => d.stops.length).length, where);
    for (const w of kids(gpx, 'wpt')) assert.ok(inRange(Number(w.attrs.lat), Number(w.attrs.lon)) && Number(w.attrs.lon) < 180, where);
    assert.equal(kids(kid(gpx, 'metadata'), 'time').length, t.startDate ? 1 : 0, where);

    const doc = assertGeoJson(tripToGeoJson(t), where);
    assert.equal(doc.features.filter((f) => f.properties.kind === 'stop').length, stops.length, where);
    assert.equal(doc.features.filter((f) => f.properties.kind === 'route').length, routes, where);
  }
  assert.ok(planned > 400, `only ${planned} of 500 cases planned`);
});
