// Exporters and the CLI under hostile trip data (round 49 security slice). The HTML export already
// escaped every field (round 47); these tests hold the other exporters to the same rule and pin
// four real gaps found by probing: (1) the Markdown export wrote the title, city, day, note, sight,
// travel and tips text raw, so a trip field carrying `<script>` or `[x](javascript:...)` went out
// as live Markdown HTML; (2) a CSV cell starting with `=`, `+`, `-`, `@`, a tab or a CR was written
// as typed, so a spreadsheet reads it as a formula; (3) the calendar export interpolated dates and
// the trip id without checking them: a bad day date made addDays throw a RangeError and a trip id
// with a line break put its own lines into the file; (4) the HTML and GPX exports wrote the day
// number and other numbers raw, so a non-numeric value could leave its attribute or element.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import ICAL from 'ical.js';
import { exportTrip, htmlEsc, tripToCsv, tripToHtml, tripToIcs, tripToMarkdown } from '../src/engine/export.js';
import { tripToGeoJson, tripToGpx, tripToKml } from '../src/engine/maps.js';
import { PlanError, planTrip } from '../src/engine/planner.js';

const trip = planTrip({ destinations: ['Tokyo', 'Kyoto'], days: 4, startDate: '2027-04-05' });

/** Every string field of the trip set to hostile text: tags, quotes, a Markdown link, a CDATA end, NUL and bidi. */
const HOSTILE = `<script>alert("x&y")</script> 'q' "><svg onload=alert(1)> [x](javascript:alert(1)) ![i](http://e/x.png) ]]> \u0000\u202e`;
function hostileTrip() {
  const t = structuredClone(trip);
  t.title = `Trip ${HOSTILE}`;
  t.days[0]!.city = `City <b>${HOSTILE}</b>`;
  t.days[0]!.title = `Theme & ${HOSTILE}`;
  t.days[0]!.note = `Note <iframe src=x> ${HOSTILE}`;
  t.days[0]!.stops[0]!.name = `<img src=x onerror=alert(1)> ${HOSTILE}`;
  t.days[0]!.stops[0]!.category = `<script>cat</script>`;
  t.days[0]!.stops[0]!.blurb = `Blurb ${HOSTILE}`;
  t.days[0]!.stops[0]!.start = `<b>09</b>`;
  t.days[0]!.stops[0]!.end = `<i>10</i>`;
  const d = t.days[1]!;
  d.travel = {
    fromId: 'a', toId: 'b', from: `From ${HOSTILE}`, to: `To ${HOSTILE}`, distanceKm: 1, mode: 'train', hours: 1, costUSD: 10, co2Kg: 1,
    via: [`Via <i>${HOSTILE}</i>`],
    alternatives: [{ mode: 'flight', hours: 1, costUSD: 20, co2Kg: 2, via: ['Alt <i>x</i>'] }],
  };
  t.warnings.push(`Warning ${HOSTILE}`);
  t.tips.push(`Tip ${HOSTILE}`);
  t.cities[0]!.name = `CityN ${HOSTILE}`;
  t.cities[0]!.tagline = `Tag ${HOSTILE}`;
  return t;
}

/** No unescaped `<`: every `<` in the Markdown is preceded by a backslash (and a backslash before that is doubled). */
function assertNoLiveHtml(md: string) {
  for (let i = 0; i < md.length; i++) {
    if (md[i] !== '<') continue;
    let slashes = 0;
    for (let j = i - 1; j >= 0 && md[j] === '\\'; j--) slashes++;
    assert.equal(slashes % 2, 1, `unescaped "<" at ${i}: ${JSON.stringify(md.slice(Math.max(0, i - 30), i + 30))}`);
  }
  assert.ok(!/\]\(/.test(md.replace(/\\\]/g, '')), 'no unescaped Markdown link: [x](javascript:...) stays text');
}

test('Markdown export escapes every trip and caller string (no live HTML, links or control marks)', () => {
  const md = tripToMarkdown(hostileTrip());
  assertNoLiveHtml(md);
  assert.doesNotMatch(md, /(?<!\\)<(script|img|svg|iframe|b|i)\b/i, 'no raw tag anywhere in the Markdown');
  assert.doesNotMatch(md, /\u0000|\u202e/, 'control and bidi marks are dropped, not written');
  // The text is still there, escaped, so a reader in a Markdown viewer sees what was typed.
  assert.ok(md.startsWith('# Trip \\<script\\>alert('), JSON.stringify(md.slice(0, 60)));
  assert.match(md, /### Day 1 - City \\<b\\>\\<script\\>/, 'the day heading escapes the city');
  assert.match(md, /_Train from From \\<script\\>/, 'the travel line escapes from/to/via');
  assert.match(md, /- \*\*\\<b\\>09\\<\/b\\>-\\<i\\>10\\<\/i\\>\*\* \\<img src=x onerror=alert\(1\)\\>/, 'the stop line escapes times and name');
  assert.match(md, /Blurb \\<script\\>/, 'the blurb escapes');
  assert.match(md, /- Tip \\<script\\>/, 'tips escape');
  assert.match(md, /- Warning \\<script\\>/, 'warnings escape');
  assert.match(md, /flight would be 1 h via Alt \\<i\\>x\\<\/i\\>, \$20/, 'the alternative route escapes its via list');
  // A normal trip's Markdown is unchanged: no escaped characters sneak into dataset text.
  const plain = tripToMarkdown(trip);
  assert.ok(!plain.includes('\\<') && !plain.includes('\\*') && !plain.includes('\\['), 'plain trips read the same');
});

test('CSV export neutralizes spreadsheet formulas (leading = + - @ tab CR) and keeps RFC 4180 quoting', () => {
  const t = structuredClone(trip);
  const s = t.days[0]!.stops[0]!;
  s.poiId = '=1+1';
  s.name = '=HYPERLINK("http://evil","click")';
  s.category = '@SUM(A1)';
  s.start = '-1+1';
  s.end = '+2';
  t.days[0]!.city = '=cmd|calc';
  t.days[0]!.date = '=D1';
  const csv = tripToCsv(t);
  // Every data cell that began with a formula character now begins with an apostrophe.
  const dataCells = csv.split('\r\n').slice(1).filter(Boolean).map((line) => line.split(','));
  assert.ok(dataCells.length >= 2);
  for (const row of dataCells) for (const cell of row) assert.doesNotMatch(cell.replace(/^"/, ''), /^[=+\-@\t\r]/, JSON.stringify(row));
  assert.ok(csv.includes(`'=cmd|calc`), 'a plain formula cell is prefixed');
  assert.ok(csv.includes(`"'=HYPERLINK(""http://evil"",""click"")"`), 'a formula cell with commas and quotes is still RFC 4180 quoted');
  const plain = tripToCsv(trip);
  assert.ok(plain.includes(',tokyo-sensoji,Senso-ji Temple,temple,false\r\n'), 'a normal trip has no prefix');
  for (const row of plain.split('\r\n').slice(1).filter(Boolean)) for (const cell of row.split(',')) assert.ok(!cell.startsWith("'"), JSON.stringify(cell));
});

test('iCalendar export never throws on hostile dates or ids and keeps them inside their own line', () => {
  // A hostile day date used to reach addDays and throw a RangeError; a hostile start date made the
  // whole calendar carry its own lines; a hostile trip id put lines into the UID property.
  const t = structuredClone(trip);
  t.id = 'trip\r\nX-EVIL:1';
  t.days[0]!.date = '2027-04-05\nDESCRIPTION:evil';
  (t.days[1] as { day: unknown }).day = '2\r\nX-DAY:evil';
  let ics = '';
  assert.doesNotThrow(() => {
    ics = tripToIcs(t);
  });
  for (const line of ics.split('\r\n')) assert.ok(!/^(X-EVIL|X-DAY|DESCRIPTION:evil)/.test(line), `injected line: ${JSON.stringify(line)}`);
  assert.doesNotMatch(ics, /^(X-EVIL|X-DAY|DESCRIPTION:evil)/m, 'no line was added by a hostile value');
  assert.match(ics, /^UID:tripX-EVIL1-day-1@tripcanvas\r$/m, 'the hostile id is cut down to one uid token');
  const cal = new ICAL.Component(ICAL.parse(ics));
  const events = cal.getAllSubcomponents('vevent');
  assert.equal(events.length, trip.days.length, 'every day still has one event');
  const ev1 = new ICAL.Event(events.find((c) => String(c.getFirstPropertyValue('uid')).includes('day-1'))!);
  assert.match(String(ev1.component.getFirstPropertyValue('uid')), /^[A-Za-z0-9._@-]+-day-1@tripcanvas$/);
  assert.equal(String(ev1.component.getFirstPropertyValue('dtstart')), '2027-04-05', 'an unusable day date falls back to the start date');
  assert.doesNotThrow(() => tripToIcs({ ...structuredClone(trip), startDate: '2027-04-05\r\nEND:VEVENT\r\nBEGIN:VEVENT' }));
  // export_trip refuses a calendar whose start date is not a real YYYY-MM-DD date (it threw nothing before).
  const bad = structuredClone(trip);
  bad.startDate = '2027-04-05\r\nX: y';
  assert.throws(() => exportTrip(bad, 'ics'), (e: unknown) => e instanceof PlanError && /start date/i.test((e as Error).message));
  // The plain trip still reads the same.
  const plain = new ICAL.Component(ICAL.parse(tripToIcs(trip)));
  assert.equal(plain.getAllSubcomponents('vevent').length, trip.days.length);
});

test('HTML and map exports escape hostile values in attributes and numeric slots', () => {
  const t = structuredClone(trip);
  (t.days[0] as { day: unknown }).day = '1"><script>alert(1)</script>';
  (t.days[0] as { walkKm: unknown }).walkKm = '1<script>alert(2)</script>';
  (t.days[1] as { day: unknown }).day = '2</number><script>alert(3)</script>';
  const html = tripToHtml(t);
  assert.ok(!/<script/i.test(html), 'no script tag in the HTML page');
  assert.ok(html.includes(`id="day-1&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;"`), 'the day id is escaped');
  assert.ok(!/alert\(1\)"/.test(html.replace(/&quot;/g, '')), 'the quote cannot close the attribute');
  const gpx = tripToGpx(t);
  assert.ok(!/<script/i.test(gpx), 'no script tag in the GPX');
  assert.ok(gpx.includes('&lt;script&gt;alert(3)&lt;/script&gt;'), 'the route number is escaped');
  const kml = tripToKml(t);
  assert.ok(!/<script/i.test(kml), 'no script tag in the KML');
  assert.ok(!/id="dayNaN"/.test(kml) && !/<color>undefined<\/color>/.test(kml), 'a non-numeric day still gets a real day colour');
  const geo = tripToGeoJson(t);
  assert.doesNotThrow(() => JSON.parse(geo));
  // The page stays self-contained and script-free with the hostile trip too.
  assert.ok(!/javascript:alert/i.test(html.replace(/javascript:alert\(1\)(?=<\/)/, '')) || !/<a\b/i.test(html));
  assert.equal(htmlEsc(`"'<>&`), '&quot;&#39;&lt;&gt;&amp;');
});
