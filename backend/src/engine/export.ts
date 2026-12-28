import type { DayPlan, Trip } from '../types.js';
import { plain } from './echo.js';
import { PlanError } from './planner.js';
import { tripToGeoJson, tripToGpx, tripToKml } from './maps.js';
import { DISCLAIMER, trainTimesNote } from './provenance.js';
import { tripToJsonFile, type TripFileRequest } from './tripfile.js';

export { tripToGeoJson, tripToGpx, tripToKml } from './maps.js';
export { TRIP_FILE_FORMAT, TRIP_FILE_VERSION, tripToJsonFile } from './tripfile.js';

/**
 * Every format `export_trip` writes: documents (markdown, csv, html), a calendar (ics), maps (kml,
 * gpx, geojson) and the portable JSON trip file (json) that `import_trip` reopens.
 */
export const EXPORT_FORMATS = ['markdown', 'ics', 'kml', 'gpx', 'geojson', 'csv', 'html', 'json'] as const;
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

/**
 * One line of export text (a heading, a table cell, a bullet): control and reordering marks are
 * dropped and white space collapsed (`plain`), then the Markdown marks are backslash-escaped, so
 * typed `<script>`, `<img ...>` or `[x](javascript:...)` shows as text in any viewer.
 */
const mdLine = (s: string): string => mdText(plain(s));

/** A block (a note, a blurb, a tip): every line escaped with `mdLine`, the line breaks kept. */
const mdBlock = (s: string): string =>
  s
    .replace(/\r\n|\r/g, '\n')
    .split('\n')
    .map(mdLine)
    .join('\n');

export function tripToMarkdown(t: Trip): string {
  const b = t.budget;
  const out: string[] = [`# ${mdLine(t.title)}`, ''];
  const facts = [
    t.startDate && t.endDate ? `${mdLine(t.startDate)} to ${mdLine(t.endDate)}` : null,
    `${mdLine(String(t.travelers))} traveler${t.travelers === 1 ? '' : 's'}`,
    `${mdLine(t.pace)} pace`,
    `${mdLine(b.tier)} budget`,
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
  if (b.byCity.length > 1) out.push(`By city: ${b.byCity.map((c) => `${mdLine(c.name)} ${money(c.total)}`).join(', ')}.`, '');

  out.push('## Itinerary', '');
  for (const d of t.days) {
    out.push(`### Day ${mdLine(String(d.day))} - ${mdLine(d.city)}: ${mdLine(d.title)}${d.date ? ` (${mdLine(d.date)})` : ''}`, '');
    if (d.travel) {
      const alt = d.travel.alternatives?.[0];
      const other = alt ? ` (${MODE[alt.mode].toLowerCase()} would be ${mdLine(String(alt.hours))} h${alt.via?.length ? ` via ${alt.via.map(mdLine).join(', ')}` : ''}, ${money(alt.costUSD)})` : '';
      const via = d.travel.via?.length ? ` via ${d.travel.via.map(mdLine).join(', ')}` : '';
      out.push(`_${MODE[d.travel.mode]} from ${mdLine(d.travel.from)}${via}: about ${mdLine(String(d.travel.hours))} h, ${money(d.travel.costUSD)} per person${other}._`, '');
    }
    if (d.note) out.push(mdBlock(d.note), '');
    for (const s of d.stops) {
      const cost = s.costUSD > 0 ? price(s.costUSD) : 'free';
      out.push(`- **${mdLine(s.start)}-${mdLine(s.end)}** ${mdLine(s.name)}${s.mustSee ? ' (must-see)' : ''} (${cost}): ${mdBlock(s.blurb)}`);
    }
    if (d.stops.length) out.push('');
    if (d.returnTravel) {
      const r = d.returnTravel;
      const alt = r.alternatives?.[0];
      const other = alt ? ` (${MODE[alt.mode].toLowerCase()} would be ${mdLine(String(alt.hours))} h${alt.via?.length ? ` via ${alt.via.map(mdLine).join(', ')}` : ''}, ${money(alt.costUSD)})` : '';
      const via = r.via?.length ? ` via ${r.via.map(mdLine).join(', ')}` : '';
      out.push(`_Return: ${MODE[r.mode]} back to ${mdLine(r.to)} from ${mdLine(r.from)}${via}: about ${mdLine(String(r.hours))} h, ${money(r.costUSD)} per person${other}._`, '');
    }
  }

  if (t.warnings.length) {
    out.push('## Notes', '');
    // Warnings quote what the caller typed ('No sights are tagged "<img ...>"'), and every other
    // field above is escaped the same way: a typed link or HTML tag shows as text everywhere.
    for (const w of t.warnings) out.push(`- ${mdBlock(w)}`);
    out.push('');
  }
  if (t.tips.length) {
    out.push('## Good to know', '');
    for (const tip of t.tips) out.push(`- ${mdBlock(tip)}`);
    out.push('');
  }
  const trains = trainTimesNote(t.legs);
  if (trains) out.push(`_${mdLine(trains)}_`, '');
  out.push(`_${mdLine(DISCLAIMER)}_`, '');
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

/** A real calendar date as YYYY-MM-DD (the same rule the planner and the trip file use). */
function isIsoDate(v: unknown): v is string {
  if (typeof v !== 'string') return false;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const date = new Date(Date.UTC(y, mo - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d;
}

const compactDate = (isoDate: string): string => isoDate.replace(/-/g, '');

/** Add days to a YYYY-MM-DD date in UTC, so local time zones never shift it. */
function addDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * The trip id as one token for a UID: letters, digits and `. _ @ -` only, so nothing in it (a line
 * break, a colon, a space) can end the property line or start another. Planner ids are base-36
 * already, so a real trip's UID is unchanged.
 */
const uidToken = (s: unknown): string => String(s).replace(/[^A-Za-z0-9._@-]+/g, '') || 'trip';

/** The one event title for a day: "Rome, day 2: Ancient Rome". */
export function icsDayTitle(d: Pick<DayPlan, 'city' | 'day' | 'title'>): string {
  const head = `${d.city}, day ${d.day}`;
  return d.title ? `${head}: ${d.title}` : head;
}

/**
 * One all-day event per day of the trip (RFC 5545): the date comes from the trip's start date
 * (the day's own date when set), the title names the city, the day number and the day's theme
 * ("Rome, day 2: Ancient Rome"), and the description carries the plan's own times, sights, travel,
 * costs and notes. The plan only knows days, so no clock-time DTSTART is invented: all-day events
 * use DATE values. UIDs are stable across exports (`<trip id>-day-<n>@tripcanvas`). There is no
 * clock read either: DTSTAMP is the start date at 00:00:00Z (or 1970-01-01 when undated).
 */
export function tripToIcs(t: Trip): string {
  // Only a real YYYY-MM-DD date is ever written into DTSTART/DTEND/DTSTAMP: a hostile value there
  // could add its own lines to the calendar, and a bad day date made addDays throw a RangeError.
  const start = isIsoDate(t.startDate) ? t.startDate : undefined;
  const stamp = `${compactDate(start ?? '1970-01-01')}T000000Z`;
  const tripId = uidToken(t.id);
  const lines: string[] = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//TripCanvas//Trip export//EN', 'CALSCALE:GREGORIAN', `X-WR-CALNAME:${esc(t.title)}`];
  t.days.forEach((d, i) => {
    const n = Number.isSafeInteger(d.day) && d.day >= 1 ? d.day : i + 1;
    const date = isIsoDate(d.date) ? d.date : start ? addDays(start, n - 1) : undefined;
    if (!date) return;
    const desc: string[] = [];
    if (d.travel) {
      const alt = d.travel.alternatives?.[0];
      const via = d.travel.via?.length ? ` via ${d.travel.via.join(', ')}` : '';
      desc.push(
        `${MODE[d.travel.mode]}: ${d.travel.from} to ${d.travel.to}. About ${d.travel.hours} h door to door${via}, ${d.travel.distanceKm} km.${
          alt ? ` Alternative: ${MODE[alt.mode].toLowerCase()}, ${alt.hours} h.` : ''
        } Estimate only: no ticket is booked.`,
      );
    }
    if (d.note) desc.push(d.note);
    for (const s of d.stops) {
      const cost = s.costUSD > 0 ? `About ${price(s.costUSD)} per person.` : 'Free.';
      desc.push(`${s.start}-${s.end} ${s.name}: ${s.blurb} ${cost}`);
    }
    if (d.returnTravel) {
      const r = d.returnTravel;
      const alt = r.alternatives?.[0];
      const via = r.via?.length ? ` via ${r.via.join(', ')}` : '';
      desc.push(
        `Return: ${MODE[r.mode]} back to ${r.to} from ${r.from}. About ${r.hours} h door to door${via}, ${r.distanceKm} km.${
          alt ? ` Alternative: ${MODE[alt.mode].toLowerCase()}, ${alt.hours} h.` : ''
        } Estimate only: no ticket is booked.`,
      );
    }
    lines.push(
      'BEGIN:VEVENT',
      `UID:${tripId}-day-${n}@tripcanvas`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${compactDate(date)}`,
      `DTEND;VALUE=DATE:${compactDate(addDays(date, 1))}`,
      `SUMMARY:${esc(icsDayTitle(d))}`,
      `LOCATION:${esc(d.city)}`,
    );
    if (desc.length) lines.push(`DESCRIPTION:${esc(desc.join('\n'))}`);
    lines.push('END:VEVENT');
  });
  lines.push('END:VCALENDAR');
  return `${lines.flatMap(fold).join('\r\n')}\r\n`;
}

// ---------- Printable HTML ----------

/** HTML escaping for text nodes and attribute values: the five characters that matter, and the control characters HTML forbids. */
export const htmlEsc = (s: string): string =>
  s
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

/** The page's one stylesheet: inline in the file, no web fonts, no external requests, and a light print sheet. */
const HTML_STYLE = `:root { color-scheme: light; }
* { box-sizing: border-box; }
body { margin: 0; padding: 2rem 1.25rem 3rem; background: #fff; color: #1c2530; font: 16px/1.55 system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif; }
main { max-width: 50rem; margin: 0 auto; }
header.trip { border-bottom: 3px solid #1f6f6b; padding-bottom: .9rem; }
.kicker { margin: 0 0 .2rem; color: #1f6f6b; font-size: .8rem; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; }
h1 { margin: 0 0 .35rem; font-size: 2rem; line-height: 1.2; }
.facts { margin: 0; color: #4a5868; }
h2 { margin: 2rem 0 .8rem; padding-bottom: .3rem; border-bottom: 1px solid #d9e1e8; font-size: 1.25rem; }
section.day { margin: 1.5rem 0; padding: 1rem 1.15rem; border: 1px solid #d9e1e8; border-radius: 8px; break-inside: avoid; }
section.day h3 { margin: 0 0 .25rem; font-size: 1.15rem; line-height: 1.3; }
.day-date { color: #4a5868; font-weight: 400; }
.day-meta { margin: 0 0 .6rem; color: #4a5868; font-size: .875rem; }
.travel { margin: .5rem 0; padding: .5rem .7rem; background: #f2f7f6; border-left: 3px solid #1f6f6b; border-radius: 4px; }
.note { margin: .5rem 0; }
ol.stops { list-style: none; margin: .6rem 0 0; padding: 0; }
li.stop { padding: .55rem 0; border-top: 1px solid #e8eef2; break-inside: avoid; }
li.stop:first-child { border-top: 0; }
.stop-head { margin: 0; }
.time { font-variant-numeric: tabular-nums; font-weight: 600; color: #1f6f6b; white-space: nowrap; }
.name { margin: 0 .35rem; }
.category { font-size: .78rem; padding: .05rem .4rem; border-radius: 999px; border: 1px solid #d9e1e8; color: #4a5868; white-space: nowrap; }
.must { font-size: .78rem; font-weight: 700; color: #8a4b00; white-space: nowrap; }
.cost { font-size: .8rem; padding: .05rem .4rem; border-radius: 999px; background: #eef2f5; color: #33414f; white-space: nowrap; }
.cost.free { background: #e7f4ec; color: #1e6b3a; }
.blurb { margin: .2rem 0 0; color: #33414f; }
table { width: 100%; border-collapse: collapse; margin: .5rem 0; }
th, td { text-align: left; padding: .3rem .4rem; border-bottom: 1px solid #e8eef2; }
th.num, td.num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
.total { margin: .5rem 0; font-size: 1.05rem; }
ul.plain { margin: .4rem 0; padding-left: 1.25rem; }
footer { margin-top: 2rem; padding-top: .9rem; border-top: 1px solid #d9e1e8; color: #4a5868; font-size: .875rem; }
footer p { margin: .4rem 0; }
@media print {
  @page { margin: 14mm; }
  body { padding: 0; font-size: 11pt; }
  main { max-width: none; }
  header.trip { border-bottom-color: #000; }
  .kicker, .time { color: #000; }
  section.day { border-color: #999; padding: .6rem .8rem; }
  .travel { background: none; border-left-color: #000; }
  .cost { background: none; padding: 0; }
  h2, section.day h3 { break-after: avoid; }
  li.stop, tr { break-inside: avoid; }
}`;

/**
 * One self-contained, printable HTML page for the trip: no scripts, no external resources, the CSS
 * inline in <head>, and a light print stylesheet. It is a pure function of the trip — no clock is
 * read, so the same trip always gives the same bytes — and every string from the trip or the
 * caller is HTML-escaped before it reaches the page. One <section class="day"> per day carries the
 * city, the day's sights with the plan's own times and costs and the journey between cities; the
 * page also has the cost summary, the warnings and tips, and the same data-quality notes the
 * Markdown export ends with. `exportTrip(t, 'html')`, the MCP tool's `html` format and CLI
 * `plan --html` all return this same page.
 */
export function tripToHtml(t: Trip): string {
  const h = htmlEsc;
  const b = t.budget;
  const out: string[] = [
    '<!doctype html>',
    '<html lang="en">',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${h(t.title)} - TripCanvas itinerary</title>`,
    `<style>\n${HTML_STYLE}\n</style>`,
    '</head>',
    '<body>',
    '<main>',
  ];

  const travelHours = Math.round((t.legs.reduce((n, l) => n + l.hours, 0) + Number.EPSILON) * 10) / 10;
  const facts = [
    t.startDate && t.endDate ? `${h(t.startDate)} to ${h(t.endDate)}` : null,
    `${h(String(t.travelers))} traveler${t.travelers === 1 ? '' : 's'}`,
    `${h(t.pace)} pace`,
    `${h(b.tier)} budget`,
    t.legs.length ? `about ${travelHours} h travelling between cities` : null,
    t.legs.length ? `about ${Math.round(t.totals.co2Kg)} kg CO2e between cities` : null,
  ].filter((x): x is string => x !== null);
  out.push(
    '<header class="trip">',
    '<p class="kicker">TripCanvas itinerary</p>',
    `<h1>${h(t.title)}</h1>`,
    `<p class="facts">${facts.join(' &middot; ')}</p>`,
    '</header>',
  );

  out.push('<section class="budget" id="budget">', '<h2>Budget</h2>');
  out.push(`<p class="total"><strong>${money(b.total)}</strong> total, ${money(b.perPerson)} per person, ${money(b.perPersonPerDay)} per person per day.</p>`);
  const rows: Array<[string, number]> = [
    ['Stay', b.breakdown.stay],
    ['Food', b.breakdown.food],
    ['Local transport', b.breakdown.localTransport],
    ['Activities', b.breakdown.activities],
    ['Between cities', b.breakdown.intercity],
  ];
  out.push('<table>', '<thead><tr><th scope="col">Item</th><th scope="col" class="num">Estimate</th></tr></thead>', '<tbody>');
  for (const [name, value] of rows) if (value > 0) out.push(`<tr><td>${h(name)}</td><td class="num">${money(value)}</td></tr>`);
  out.push('</tbody>', '</table>');
  if (b.byCity.length > 1) out.push(`<p class="by-city">By city: ${b.byCity.map((c) => `${h(c.name)} ${money(c.total)}`).join(', ')}.</p>`);
  out.push('</section>');

  out.push('<section class="itinerary" id="itinerary">', '<h2>Itinerary</h2>');
  for (const d of t.days) {
    // d.day and the other numbers are escaped too: the export is a pure function of the trip, and
    // a value that is not a number (a string with a quote in it) must not leave its attribute.
    const day = h(String(d.day));
    out.push(`<section class="day" id="day-${day}">`);
    const head = `Day ${day} — ${h(d.city)}${d.title ? `: ${h(d.title)}` : ''}`;
    out.push(`<h3>${head}${d.date ? ` <span class="day-date">(${h(d.date)})</span>` : ''}</h3>`);
    const meta = [`${d.stops.length} sight${d.stops.length === 1 ? '' : 's'}`];
    if (d.walkKm > 0) meta.push(`${h(String(d.walkKm))} km walk`);
    if (d.costUSD > 0) meta.push(`${money(d.costUSD)} activities per person`);
    out.push(`<p class="day-meta">${meta.join(' &middot; ')}</p>`);
    if (d.travel) {
      const alt = d.travel.alternatives?.[0];
      const via = d.travel.via?.length ? ` via ${d.travel.via.map(h).join(', ')}` : '';
      const other = alt
        ? ` (${MODE[alt.mode].toLowerCase()} would be ${h(String(alt.hours))} h${alt.via?.length ? ` via ${alt.via.map(h).join(', ')}` : ''}, ${money(alt.costUSD)})`
        : '';
      out.push(
        `<p class="travel"><strong>${MODE[d.travel.mode]}</strong> from ${h(d.travel.from)}${via}: about ${h(String(d.travel.hours))} h, ${money(d.travel.costUSD)} per person${other}.</p>`,
      );
    }
    if (d.note) out.push(`<p class="note">${h(d.note)}</p>`);
    if (d.stops.length) {
      out.push('<ol class="stops">');
      for (const s of d.stops) {
        const cost = s.costUSD > 0 ? price(s.costUSD) : 'free';
        out.push(
          '<li class="stop">',
          `<p class="stop-head"><span class="time">${h(s.start)}–${h(s.end)}</span> <strong class="name">${h(s.name)}</strong>${s.mustSee ? ' <span class="must">Must-see</span>' : ''}${s.category ? ` <span class="category">${h(s.category)}</span>` : ''} <span class="cost${s.costUSD > 0 ? '' : ' free'}">${h(cost)}</span></p>`,
          `<p class="blurb">${h(s.blurb)}</p>`,
          '</li>',
        );
      }
      out.push('</ol>');
    }
    if (d.returnTravel) {
      const r = d.returnTravel;
      const alt = r.alternatives?.[0];
      const via = r.via?.length ? ` via ${r.via.map(h).join(', ')}` : '';
      const other = alt
        ? ` (${MODE[alt.mode].toLowerCase()} would be ${h(String(alt.hours))} h${alt.via?.length ? ` via ${alt.via.map(h).join(', ')}` : ''}, ${money(alt.costUSD)})`
        : '';
      out.push(
        `<p class="travel"><strong>Return: ${MODE[r.mode]}</strong> back to ${h(r.to)} from ${h(r.from)}${via}: about ${h(String(r.hours))} h, ${money(r.costUSD)} per person${other}.</p>`,
      );
    }
    out.push('</section>');
  }
  out.push('</section>');

  if (t.warnings.length) {
    out.push('<section class="notes" id="notes">', '<h2>Notes</h2>', '<ul class="plain">');
    for (const w of t.warnings) out.push(`<li>${h(w)}</li>`);
    out.push('</ul>', '</section>');
  }
  if (t.tips.length) {
    out.push('<section class="tips" id="tips">', '<h2>Good to know</h2>', '<ul class="plain">');
    for (const tip of t.tips) out.push(`<li>${h(tip)}</li>`);
    out.push('</ul>', '</section>');
  }

  const trains = trainTimesNote(t.legs);
  out.push('<footer>');
  if (trains) out.push(`<p class="train-note">${h(trains)}</p>`);
  out.push(`<p class="disclaimer">${h(DISCLAIMER)}</p>`, '</footer>', '</main>', '</body>', '</html>', '');
  return out.join('\n');
}

// ---------- CSV (RFC 4180) ----------

/** The CSV header row: one column per stop field, in this order. */
export const CSV_COLUMNS = ['day', 'date', 'city', 'country', 'start time', 'end time', 'sight id', 'sight name', 'category', 'mustSee'] as const;

/** The lead characters a spreadsheet reads as the start of a formula (=cmd, +1, -1, @SUM, a tab or CR). */
const FORMULA_LEAD = /^[=+\-@\t\r]/;

/**
 * One CSV field (RFC 4180 section 2.6): a field with a comma, a double quote or a line break is
 * wrapped in double quotes and its own quotes are doubled. Line breaks inside a field are written
 * as CRLF like the row separators (so the file is CRLF throughout), and control characters the
 * format does not allow are dropped, as in the calendar export. A field that starts with a
 * spreadsheet formula character (=, +, -, @, a tab or a CR) gets a leading apostrophe first, so
 * Excel, Sheets and LibreOffice show it as text instead of running it as a formula; quoting alone
 * does not stop that. No plain trip or sight value starts with one of those characters.
 */
function csvField(value: string): string {
  let clean = value.replace(/\r\n|\r|\n/g, '\r\n').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '');
  if (FORMULA_LEAD.test(clean)) clean = `'${clean}`;
  return /[",\r\n]/.test(clean) ? `"${clean.replace(/"/g, '""')}"` : clean;
}

/**
 * The itinerary as CSV (RFC 4180): a header row and one row per stop in visit order, with day,
 * date (the day's date when the trip has a startDate, otherwise blank), city, country, start and
 * end time, sight id, sight name, category and mustSee (true or false). Strictly tabular: no
 * summary row and no trailing notes, CRLF row endings, and every field quoted only when it needs
 * to be. A trip with no stops gives the header row alone; `exportTrip` refuses it with a message.
 */
export function tripToCsv(t: Trip): string {
  const rows: string[][] = [[...CSV_COLUMNS]];
  for (const d of t.days) {
    const country = t.cities.find((c) => c.id === d.destinationId)?.country ?? '';
    const date = d.date ?? (t.startDate ? addDays(t.startDate, d.day - 1) : '');
    for (const s of d.stops) {
      rows.push([
        String(d.day),
        date,
        d.city,
        country,
        s.start,
        s.end,
        s.poiId,
        s.name,
        s.category,
        s.mustSee ? 'true' : 'false',
      ]);
    }
  }
  return `${rows.map((r) => r.map(csvField).join(',')).join('\r\n')}\r\n`;
}

/**
 * The itinerary as a file of the requested format. `request` is the plan_trip arguments that
 * produced the trip: the JSON trip file carries them so `import_trip` can plan the same trip
 * again; without them the JSON file rebuilds the request from the trip's echoed request.
 */
export function exportTrip(t: Trip, format: ExportFormat, request?: TripFileRequest): ExportFile {
  // Map files need no dates: they are places and an order, so they work for a trip with no start date.
  if (format === 'json') return { filename: `${slug(t.title)}.json`, mimeType: 'application/json', text: tripToJsonFile(t, request) };
  if (format === 'kml') return { filename: `${slug(t.title)}.kml`, mimeType: 'application/vnd.google-earth.kml+xml', text: tripToKml(t) };
  if (format === 'gpx') return { filename: `${slug(t.title)}.gpx`, mimeType: 'application/gpx+xml', text: tripToGpx(t) };
  if (format === 'geojson') return { filename: `${slug(t.title)}.geojson`, mimeType: 'application/geo+json', text: tripToGeoJson(t) };
  if (format === 'csv') {
    if (!t.days.some((d) => d.stops.length)) throw new PlanError('This trip has no stops to export as CSV.');
    return { filename: `${slug(t.title)}.csv`, mimeType: 'text/csv', text: tripToCsv(t) };
  }
  if (format === 'html') return { filename: `${slug(t.title)}.html`, mimeType: 'text/html', text: tripToHtml(t) };
  if (format === 'ics') {
    if (!isIsoDate(t.startDate)) throw new PlanError('A calendar export needs a start date. Pass startDate as YYYY-MM-DD.');
    return { filename: `${slug(t.title)}.ics`, mimeType: 'text/calendar', text: tripToIcs(t) };
  }
  return { filename: `${slug(t.title)}.md`, mimeType: 'text/markdown', text: tripToMarkdown(t) };
}
