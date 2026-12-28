// Map exports: KML, GPX and GeoJSON. Pure functions of a Trip, no I/O and no clock: every
// coordinate comes straight from the dataset (the stop's own lat/lon), nothing is looked up.
//
// Specifications these files follow:
//  - KML 2.2: OGC 07-147r2, https://docs.ogc.org/is/12-007r2/12-007r2.html (namespace
//    http://www.opengis.net/kml/2.2). <coordinates> are "longitude,latitude[,altitude]" tuples in
//    WGS84, separated by whitespace (section 16.10); a colour is aabbggrr hex (section 16.15);
//    Feature children keep the schema order name, description, styleUrl, ExtendedData, geometry.
//  - GPX 1.1: https://www.topografix.com/GPX/1/1/ and the schema gpx.xsd (namespace
//    http://www.topografix.com/GPX/1/1). Order inside gpx: metadata, wpt*, rte*, trk*; inside a
//    waypoint: name, cmt, desc, src, link, sym, type. lat is -90..90 and lon is -180 inclusive to
//    180 exclusive, as plain decimals (no exponent).
//  - GeoJSON: RFC 7946, https://www.rfc-editor.org/rfc/rfc7946. Positions are [longitude, latitude]
//    in WGS84 (section 3.1.1), a LineString has two or more positions (section 3.1.4), a Feature
//    has "geometry" and "properties" (section 3.2). Members beyond the standard ones ("name",
//    "description" on the collection) are foreign members, which section 6.1 allows.
//  - XML 1.0 (fifth edition) section 2.2: the characters a document may contain, section 2.4: the
//    five predefined entities. Both KML and GPX are XML, so text is escaped with them and the
//    characters XML forbids are dropped.
import type { DayPlan, PlannedStop, Trip, TripCity } from '../types.js';
import { DISCLAIMER } from './provenance.js';

const money = (n: number): string => `$${Math.round(n).toLocaleString('en-US')}`;
/** A single ticket price: totals are rounded, but $3.50 should not read as $4. */
const price = (n: number): string => (Number.isInteger(n) ? money(n) : `$${n.toFixed(2)}`);
const MODE = { flight: 'Flight', train: 'Train', drive: 'Drive' } as const;
const WEEKDAYS = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'];

// ---------- shared ----------

/** A coordinate pair the map formats can carry: finite, on the globe. */
const validPoint = (lat: number, lon: number): boolean =>
  Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;

/** Plain decimal text for a coordinate: GPX allows no exponent, so a tiny value is written out. */
function dec(n: number): string {
  const s = String(n);
  if (!/e/i.test(s)) return s;
  const fixed = n.toFixed(8).replace(/0+$/, '').replace(/\.$/, '');
  return fixed === '-0' ? '0' : fixed;
}

/** One line of text: characters XML forbids dropped, every run of white space (a line break too) one space. */
const oneLine = (s: string): string => s.replace(XML_BAD, '').replace(/\s+/g, ' ').trim();

/** The weekday a closing note is about, so a stop planned twice is told apart. */
function closingNote(t: Trip, d: DayPlan, s: PlannedStop): string | undefined {
  const day = d.date ? WEEKDAYS[new Date(`${d.date}T00:00:00Z`).getUTCDay()] : undefined;
  const lead = `${s.name} is usually closed on `;
  return t.warnings.find((w) => w.startsWith(lead) && (day === undefined || w.startsWith(`${lead}${day}`)));
}

/** One stop, with everything a map pin needs to say. */
interface MapStop {
  day: DayPlan;
  /** 1-based position inside its day. */
  order: number;
  stop: PlannedStop;
  closed?: string;
}

interface MapDay {
  day: DayPlan;
  stops: MapStop[];
  /** Stops with usable coordinates, in visit order: the points of the day's route. */
  points: MapStop[];
}

function mapDays(t: Trip): MapDay[] {
  return t.days.map((day) => {
    const stops = day.stops.map((stop, i) => ({ day, order: i + 1, stop, closed: closingNote(t, day, stop) }));
    return { day, stops, points: stops.filter((m) => validPoint(m.stop.lat, m.stop.lon)) };
  });
}

const dayTitle = (d: DayPlan): string => `Day ${d.day} - ${d.city}: ${d.title}${d.date ? ` (${d.date})` : ''}`;
const costText = (s: PlannedStop): string => (s.costUSD > 0 ? `about ${price(s.costUSD)} per person` : 'free');

/** The lines under a stop's name: time, duration, cost, place, the tip, and the closing note. */
function stopLines(m: MapStop): string[] {
  const s = m.stop;
  const lines = [`Day ${m.day.day}, stop ${m.order} in ${m.day.city}${m.day.date ? `, ${m.day.date}` : ''}`, `${s.start}-${s.end} (${s.durationHours} h), ${costText(s)}`];
  if (s.neighborhood) lines.push(s.neighborhood);
  lines.push(s.blurb);
  if (m.closed) lines.push(m.closed);
  return lines;
}

/** What a day's folder (or route) says about getting there and the day itself. */
function dayLines(d: DayPlan): string[] {
  const lines: string[] = [];
  if (d.travel) {
    const via = d.travel.via?.length ? ` via ${d.travel.via.join(', ')}` : '';
    lines.push(`${MODE[d.travel.mode]} from ${d.travel.from} to ${d.travel.to}${via}: about ${d.travel.hours} h, ${money(d.travel.costUSD)} per person.`);
  }
  if (d.note) lines.push(d.note);
  if (d.returnTravel) {
    const via = d.returnTravel.via?.length ? ` via ${d.returnTravel.via.join(', ')}` : '';
    lines.push(`Return: ${MODE[d.returnTravel.mode]} back to ${d.returnTravel.to} from ${d.returnTravel.from}${via}: about ${d.returnTravel.hours} h, ${money(d.returnTravel.costUSD)} per person.`);
  }
  return lines;
}

function tripFacts(t: Trip): string {
  return [
    t.startDate && t.endDate ? `${t.startDate} to ${t.endDate}` : null,
    `${t.travelers} traveler${t.travelers === 1 ? '' : 's'}`,
    `${t.pace} pace`,
    `${t.budget.tier} budget`,
  ]
    .filter(Boolean)
    .join(' · ');
}

function cityLines(t: Trip, c: TripCity): string[] {
  const lines = [`${c.name}, ${c.country}: ${c.tagline}`, `${c.days} day${c.days === 1 ? '' : 's'} in ${c.name}`];
  // On a multi-city trip a city's own tips are the ones the plan prefixes with its name ("Kyoto: ...");
  // on a one-city trip they are all its.
  for (const tip of t.tips) if (t.cities.length === 1 || tip.startsWith(`${c.name}: `)) lines.push(tip);
  return lines;
}

// ---------- XML text ----------

/**
 * XML 1.0 section 2.2 Char: tab, LF, CR, U+0020 to U+D7FF, U+E000 to U+FFFD and the astral planes.
 * The rest (other control characters, U+FFFE and U+FFFF, a lone surrogate) is dropped: a document
 * with one is not well-formed.
 */
const XML_BAD = /[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g;

/** Text or attribute value: the five predefined entities of XML 1.0 section 2.4. */
export const xmlText = (s: string): string =>
  s
    .replace(XML_BAD, '')
    .replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]!);

const el = (tag: string, text: string): string => `<${tag}>${xmlText(text)}</${tag}>`;

// ---------- KML ----------

/** Day colours as KML aabbggrr (alpha, blue, green, red): readable on both a light and a dark map. */
const KML_COLORS = ['ff3c14dc', 'ffe16941', 'ff2e8b57', 'ff0b86f5', 'ffb4309b', 'ffc8a600', 'ff2f4fdb', 'ff5f7a2b'];
/** The same colours as #rrggbb, for GeoJSON properties that map tools read as "stroke" and "marker-color". */
const HEX_COLORS = KML_COLORS.map((c) => `#${c.slice(6, 8)}${c.slice(4, 6)}${c.slice(2, 4)}`);
/** The palette slot for a day number; anything that is not a finite number (a hostile value) gets the first colour. */
const colorIndex = (day: number): number => {
  const n = Number.isFinite(day) ? Math.trunc(day) : 1;
  return (((n - 1) % KML_COLORS.length) + KML_COLORS.length) % KML_COLORS.length;
};

const kmlCoord = (lat: number, lon: number): string => `${dec(lon)},${dec(lat)},0`;

function kmlData(pairs: Array<[string, string | number | undefined]>): string {
  const rows = pairs.filter(([, v]) => v !== undefined).map(([k, v]) => `<Data name="${xmlText(k)}"><value>${xmlText(String(v))}</value></Data>`);
  return rows.length ? `<ExtendedData>${rows.join('')}</ExtendedData>` : '';
}

/**
 * OGC KML 2.2. A Folder per day holds its numbered Placemarks (name "1. Fushimi Inari Taisha"),
 * then one Placemark with a LineString through the day's stops in visit order. One Style per day
 * colour carries both the pin and the route line; city centres sit in their own Folder.
 */
export function tripToKml(t: Trip): string {
  const days = mapDays(t);
  const used = [...new Set(days.map((d) => colorIndex(d.day.day)))].sort((a, b) => a - b);
  const o: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<kml xmlns="http://www.opengis.net/kml/2.2">',
    '<Document>',
    el('name', oneLine(t.title)),
    el('description', `${tripFacts(t)}\n${DISCLAIMER}`),
  ];
  for (const i of used) {
    o.push(
      `<Style id="day${i}"><IconStyle><color>${KML_COLORS[i]}</color><scale>1.1</scale></IconStyle><LabelStyle><scale>0.9</scale></LabelStyle><LineStyle><color>${KML_COLORS[i]}</color><width>4</width></LineStyle></Style>`,
    );
  }
  o.push('<Style id="city"><IconStyle><color>ff808080</color><scale>1.3</scale></IconStyle><LabelStyle><scale>1.1</scale></LabelStyle></Style>');

  const cities = t.cities.filter((c) => validPoint(c.lat, c.lon));
  if (cities.length) {
    o.push('<Folder>', el('name', 'Cities'));
    for (const c of cities) {
      o.push(
        '<Placemark>',
        el('name', oneLine(c.name)),
        el('description', cityLines(t, c).join('\n')),
        '<styleUrl>#city</styleUrl>',
        kmlData([['kind', 'city'], ['country', c.country], ['days', c.days]]),
        `<Point><coordinates>${kmlCoord(c.lat, c.lon)}</coordinates></Point>`,
        '</Placemark>',
      );
    }
    o.push('</Folder>');
  }

  for (const md of days) {
    const style = `#day${colorIndex(md.day.day)}`;
    o.push('<Folder>', el('name', oneLine(dayTitle(md.day))));
    const intro = dayLines(md.day);
    if (intro.length) o.push(el('description', intro.join('\n')));
    for (const m of md.points) {
      const s = m.stop;
      o.push(
        '<Placemark>',
        el('name', `${m.order}. ${oneLine(s.name)}`),
        el('description', stopLines(m).join('\n')),
        `<styleUrl>${style}</styleUrl>`,
        kmlData([
          ['kind', 'stop'],
          ['day', m.day.day],
          ['order', m.order],
          ['city', m.day.city],
          ['date', m.day.date],
          ['start', s.start],
          ['end', s.end],
          ['durationHours', s.durationHours],
          ['costUSD', s.costUSD],
          ['category', s.category],
        ]),
        `<Point><coordinates>${kmlCoord(s.lat, s.lon)}</coordinates></Point>`,
        '</Placemark>',
      );
    }
    // A LineString needs two tuples (KML 2.2 section 12.2): a one-stop day has a pin and no route.
    if (md.points.length >= 2) {
      o.push(
        '<Placemark>',
        el('name', `Day ${md.day.day} route`),
        el('description', `${md.points.length} stops in visit order, ${md.day.city}.`),
        `<styleUrl>${style}</styleUrl>`,
        `<LineString><tessellate>1</tessellate><coordinates>${md.points.map((m) => kmlCoord(m.stop.lat, m.stop.lon)).join(' ')}</coordinates></LineString>`,
        '</Placemark>',
      );
    }
    o.push('</Folder>');
  }
  o.push('</Document>', '</kml>');
  return `${o.join('\n')}\n`;
}

// ---------- GPX ----------

/** GPX 1.1 longitude is [-180, 180): the antimeridian itself is written as -180. */
const gpxLon = (lon: number): number => (lon >= 180 ? -180 : lon);
const gpxPoint = (tag: string, m: MapStop, inner: string[]): string =>
  `<${tag} lat="${dec(m.stop.lat)}" lon="${dec(gpxLon(m.stop.lon))}">${inner.join('')}</${tag}>`;
const gpxLabel = (m: MapStop): string => `D${m.day.day}-${m.order} ${oneLine(m.stop.name)}`;

/**
 * GPX 1.1: metadata (name, description, time at the start date, bounds), a waypoint for every stop
 * (name, desc, type = the sight's category) and one route per day with its stops in visit order.
 * The metadata time is the trip's start date at 00:00 UTC, and is left out when the trip has no
 * date: the export never reads the clock, so the same trip always gives the same file.
 */
export function tripToGpx(t: Trip): string {
  const days = mapDays(t);
  const all = days.flatMap((d) => d.points);
  const o: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<gpx version="1.1" creator="TripCanvas" xmlns="http://www.topografix.com/GPX/1/1" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="http://www.topografix.com/GPX/1/1 http://www.topografix.com/GPX/1/1/gpx.xsd">',
    '<metadata>',
    el('name', oneLine(t.title)),
    el('desc', `${tripFacts(t)}\n${DISCLAIMER}`),
  ];
  if (t.startDate) o.push(el('time', `${t.startDate}T00:00:00Z`));
  if (all.length) {
    const lats = all.map((m) => m.stop.lat);
    const lons = all.map((m) => gpxLon(m.stop.lon));
    o.push(`<bounds minlat="${dec(Math.min(...lats))}" minlon="${dec(Math.min(...lons))}" maxlat="${dec(Math.max(...lats))}" maxlon="${dec(Math.max(...lons))}"/>`);
  }
  o.push('</metadata>');
  for (const m of all) {
    o.push(gpxPoint('wpt', m, [el('name', gpxLabel(m)), el('desc', stopLines(m).join('\n')), el('type', oneLine(m.stop.category))]));
  }
  for (const md of days) {
    if (!md.points.length) continue;
    o.push('<rte>', el('name', oneLine(dayTitle(md.day))), el('desc', [...dayLines(md.day), `${md.points.length} stops in visit order.`].join('\n')), el('number', String(md.day.day)));
    for (const m of md.points) o.push(gpxPoint('rtept', m, [el('name', gpxLabel(m)), el('type', oneLine(m.stop.category))]));
    o.push('</rte>');
  }
  o.push('</gpx>');
  return `${o.join('\n')}\n`;
}

// ---------- GeoJSON ----------

type Position = [number, number];
interface GeoFeature {
  type: 'Feature';
  geometry: { type: 'Point'; coordinates: Position } | { type: 'LineString'; coordinates: Position[] };
  properties: Record<string, string | number | boolean>;
}

/** Drop the properties that are undefined, so a stop with no neighbourhood has no such key. */
function props(p: Record<string, string | number | boolean | undefined>): Record<string, string | number | boolean> {
  return Object.fromEntries(Object.entries(p).filter(([, v]) => v !== undefined)) as Record<string, string | number | boolean>;
}

/** RFC 7946 puts no restriction on text, but a lone surrogate is not valid Unicode in JSON text: drop it. */
const jsonText = (s: string): string => s.replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '');

/**
 * RFC 7946 FeatureCollection: a Point per city centre (kind "city"), a Point per stop (kind "stop",
 * properties day, order, name, start, end, durationHours, costUSD, category, city, date,
 * neighborhood, blurb, poiId, and closedNote when the sight is usually closed that day) and a
 * LineString per day with two or more stops (kind "route"). Positions are [longitude, latitude]
 * exactly as the dataset has them. "stroke" and "marker-color" follow the simplestyle convention
 * that geojson.io, GitHub and Mapbox tools read, in the same day colours as the KML.
 */
export function tripToGeoJson(t: Trip): string {
  const features: GeoFeature[] = [];
  for (const c of t.cities) {
    if (!validPoint(c.lat, c.lon)) continue;
    features.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [c.lon, c.lat] },
      properties: props({ kind: 'city', name: oneLine(c.name), country: c.country, countryCode: c.countryCode, days: c.days, tagline: c.tagline }),
    });
  }
  for (const md of mapDays(t)) {
    const color = HEX_COLORS[colorIndex(md.day.day)];
    for (const m of md.points) {
      const s = m.stop;
      features.push({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [s.lon, s.lat] },
        properties: props({
          kind: 'stop',
          day: m.day.day,
          order: m.order,
          name: oneLine(s.name),
          city: m.day.city,
          date: m.day.date,
          start: s.start,
          end: s.end,
          durationHours: s.durationHours,
          costUSD: s.costUSD,
          category: s.category,
          neighborhood: s.neighborhood,
          blurb: s.blurb,
          poiId: s.poiId,
          closedNote: m.closed,
          'marker-color': color,
        }),
      });
    }
    if (md.points.length >= 2) {
      features.push({
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: md.points.map((m): Position => [m.stop.lon, m.stop.lat]) },
        properties: props({ kind: 'route', day: md.day.day, name: `Day ${md.day.day} route`, city: md.day.city, date: md.day.date, stops: md.points.length, stroke: color, 'stroke-width': 4 }),
      });
    }
  }
  // The description (with the estimates note) comes last, so the first lines of the file are the first features.
  const collection = { type: 'FeatureCollection', name: oneLine(t.title), features, description: `${tripFacts(t)}. ${DISCLAIMER}` };
  const text = JSON.stringify(collection, (_k, v: unknown) => (typeof v === 'string' ? jsonText(v) : v), 2);
  // A position on one line: [lon, lat] reads as a pair, not as two lines of a long list.
  return `${text.replace(/\[\s+(-?[\d.eE+-]+),\s+(-?[\d.eE+-]+)\s+\]/g, '[$1, $2]')}\n`;
}
