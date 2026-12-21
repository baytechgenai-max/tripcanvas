import type { Trip } from '../types.js';
import { PlanError } from './planner.js';
import { tripToGeoJson, tripToGpx, tripToKml } from './maps.js';
import { DISCLAIMER, trainTimesNote } from './provenance.js';

export { tripToGeoJson, tripToGpx, tripToKml } from './maps.js';

/** Every format `export_trip` writes: documents (markdown), a calendar (ics) and maps (kml, gpx, geojson). */
export const EXPORT_FORMATS = ['markdown', 'ics', 'kml', 'gpx', 'geojson'] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];

export interface ExportFile {
  filename: string;
  mimeType: string;
  text: string;
}

const money = (n: number): string => `$${Math.round(n).toLocaleString('en-US')}`;
/** A single ticket price: totals are rounded, but $3.50 should not read as $4. */
const price = (n: number): string => (Number.isInteger(n) ? money(n) : `$${n.toFixed(2)}`);
const MODE = { flight: 'Flight', train: 'Train', drive: 'Drive' } as const;

function slug(s: string): string {
  return (
    s
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'trip'
  );
}

// ---------- Markdown ----------

/** Plain text for a Markdown line: emphasis, code, link, HTML and table marks are backslash-escaped. */
export const mdText = (s: string): string => s.replace(/[\\`*_[\]<>|]/g, (c) => `\\${c}`);

export function tripToMarkdown(t: Trip): string {
  const b = t.budget;
  const out: string[] = [`# ${t.title}`, ''];
  const facts = [
    t.startDate && t.endDate ? `${t.startDate} to ${t.endDate}` : null,
    `${t.travelers} traveler${t.travelers === 1 ? '' : 's'}`,
    `${t.pace} pace`,
    `${b.tier} budget`,
    t.legs.length ? `about ${Math.round(t.totals.co2Kg)} kg CO2e between cities` : null,
  ].filter(Boolean);
  out.push(facts.join(' · '), '');

  out.push('## Budget', '');
  out.push(`**${money(b.total)}** total, ${money(b.perPerson)} per person, ${money(b.perPersonPerDay)} per person per day.`, '');
  out.push('| Item | Estimate |', '|---|---:|');
  const rows: Array<[string, number]> = [
    ['Stay', b.breakdown.stay],
    ['Food', b.breakdown.food],
    ['Local transport', b.breakdown.localTransport],
    ['Activities', b.breakdown.activities],
    ['Between cities', b.breakdown.intercity],
  ];
  for (const [name, value] of rows) if (value > 0) out.push(`| ${name} | ${money(value)} |`);
  out.push('');
  if (b.byCity.length > 1) out.push(`By city: ${b.byCity.map((c) => `${c.name} ${money(c.total)}`).join(', ')}.`, '');

  out.push('## Itinerary', '');
  for (const d of t.days) {
    out.push(`### Day ${d.day} - ${d.city}: ${d.title}${d.date ? ` (${d.date})` : ''}`, '');
    if (d.travel) {
      const alt = d.travel.alternatives?.[0];
      const other = alt ? ` (${MODE[alt.mode].toLowerCase()} would be ${alt.hours} h${alt.via?.length ? ` via ${alt.via.join(', ')}` : ''}, ${money(alt.costUSD)})` : '';
      const via = d.travel.via?.length ? ` via ${d.travel.via.join(', ')}` : '';
      out.push(`_${MODE[d.travel.mode]} from ${d.travel.from}${via}: about ${d.travel.hours} h, ${money(d.travel.costUSD)} per person${other}._`, '');
    }
    if (d.note) out.push(d.note, '');
    for (const s of d.stops) {
      const cost = s.costUSD > 0 ? price(s.costUSD) : 'free';
      out.push(`- **${s.start}-${s.end}** ${s.name} (${cost}): ${s.blurb}`);
    }
    if (d.stops.length) out.push('');
  }

  if (t.warnings.length) {
    out.push('## Notes', '');
    // Warnings quote what the caller typed ('No sights are tagged "<img ...>"'), so they are
    // escaped: a typed link or HTML tag shows as text wherever the Markdown is rendered.
    for (const w of t.warnings) out.push(`- ${mdText(w)}`);
    out.push('');
  }
  if (t.tips.length) {
    out.push('## Good to know', '');
    for (const tip of t.tips) out.push(`- ${tip}`);
    out.push('');
  }
  const trains = trainTimesNote(t.legs);
  if (trains) out.push(`_${trains}_`, '');
  out.push(`_${DISCLAIMER}_`, '');
  return out.join('\n');
}

// ---------- iCalendar (RFC 5545) ----------

/**
 * TEXT value escaping (RFC 5545 3.3.11). Any line break (CRLF, LF or a bare CR) becomes \n, and other
 * control characters, which the format does not allow in TEXT, are dropped: a bare CR or NUL went
 * out raw before, and stricter readers take a bare CR as the end of the line.
 */
const esc = (s: string): string =>
  s
    .replace(/[\\;,]/g, (c) => `\\${c}`)
    .replace(/\r\n|\r|\n/g, '\\n')
    .replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '');

/** Fold a content line so no physical line is longer than 75 bytes. */
function fold(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let bytes = 0;
  for (const ch of line) {
    const n = Buffer.byteLength(ch);
    if (bytes + n > 75) {
      out.push(cur);
      cur = ' ';
      bytes = 1;
    }
    cur += ch;
    bytes += n;
  }
  out.push(cur);
  return out;
}

const compactDate = (isoDate: string): string => isoDate.replace(/-/g, '');
const compactTime = (hhmm: string): string => `${hhmm.replace(':', '')}00`;

function nextDay(isoDate: string): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/**
 * One event per stop, plus an all-day event per journey between cities. Times are floating
 * local times, so 09:00 in Kyoto shows as 09:00 wherever the calendar is opened.
 */
export function tripToIcs(t: Trip): string {
  const stamp = `${compactDate(t.startDate ?? '1970-01-01')}T000000Z`;
  const lines: string[] = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//TripCanvas//Trip export//EN', 'CALSCALE:GREGORIAN', `X-WR-CALNAME:${esc(t.title)}`];
  for (const d of t.days) {
    if (!d.date) continue;
    const date = compactDate(d.date);
    if (d.travel) {
      lines.push(
        'BEGIN:VEVENT',
        `UID:${t.id}-travel-${d.day}@tripcanvas`,
        `DTSTAMP:${stamp}`,
        `DTSTART;VALUE=DATE:${date}`,
        `DTEND;VALUE=DATE:${compactDate(nextDay(d.date))}`,
        `SUMMARY:${esc(`${MODE[d.travel.mode]}: ${d.travel.from} to ${d.travel.to}`)}`,
        `DESCRIPTION:${esc(
          `About ${d.travel.hours} h door to door${d.travel.via?.length ? ` via ${d.travel.via.join(', ')}` : ''}, ${d.travel.distanceKm} km.${
            d.travel.alternatives?.[0] ? ` Alternative: ${MODE[d.travel.alternatives[0].mode].toLowerCase()}, ${d.travel.alternatives[0].hours} h.` : ''
          } Estimate only: no ticket is booked.`,
        )}`,
        'TRANSP:TRANSPARENT',
        'END:VEVENT',
      );
    }
    for (const s of d.stops) {
      const cost = s.costUSD > 0 ? `About ${price(s.costUSD)} per person.` : 'Free.';
      lines.push(
        'BEGIN:VEVENT',
        `UID:${t.id}-${s.poiId}@tripcanvas`,
        `DTSTAMP:${stamp}`,
        `DTSTART:${date}T${compactTime(s.start)}`,
        `DTEND:${date}T${compactTime(s.end)}`,
        `SUMMARY:${esc(s.name)}`,
        `LOCATION:${esc([s.name, s.neighborhood, d.city].filter(Boolean).join(', '))}`,
        `GEO:${s.lat};${s.lon}`,
        `DESCRIPTION:${esc(`${s.blurb} ${cost}`)}`,
        'END:VEVENT',
      );
    }
  }
  lines.push('END:VCALENDAR');
  return `${lines.flatMap(fold).join('\r\n')}\r\n`;
}

export function exportTrip(t: Trip, format: ExportFormat): ExportFile {
  // Map files need no dates: they are places and an order, so they work for a trip with no start date.
  if (format === 'kml') return { filename: `${slug(t.title)}.kml`, mimeType: 'application/vnd.google-earth.kml+xml', text: tripToKml(t) };
  if (format === 'gpx') return { filename: `${slug(t.title)}.gpx`, mimeType: 'application/gpx+xml', text: tripToGpx(t) };
  if (format === 'geojson') return { filename: `${slug(t.title)}.geojson`, mimeType: 'application/geo+json', text: tripToGeoJson(t) };
  if (format === 'ics') {
    if (!t.startDate) throw new PlanError('A calendar export needs a start date. Pass startDate as YYYY-MM-DD.');
    return { filename: `${slug(t.title)}.ics`, mimeType: 'text/calendar', text: tripToIcs(t) };
  }
  return { filename: `${slug(t.title)}.md`, mimeType: 'text/markdown', text: tripToMarkdown(t) };
}
