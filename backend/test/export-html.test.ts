// Printable HTML export (round 38): `export_trip` format `html` (and `plan --html`) returns one
// self-contained page for the trip — inline CSS, no scripts, no external resources, every
// user-controlled string escaped. The page is the same pure function the CLI has returned since
// round 29 (`tripToHtml`), now also as a tool format and a view button.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { EXPORT_FORMATS, exportTrip, htmlEsc, tripToHtml } from '../src/engine/export.js';
import { planTrip } from '../src/engine/planner.js';
import { DISCLAIMER } from '../src/engine/provenance.js';
import { createServer } from '../src/server.js';

const GOLDEN = join(dirname(fileURLToPath(import.meta.url)), 'golden', 'cli-plan-kyoto.html');
const KYOTO_ARGS = { destinations: ['Kyoto'], days: 2, startDate: '2027-04-12' } as const;

const trip = planTrip({ destinations: ['Tokyo', 'Kyoto'], days: 5, startDate: '2027-04-05' });

const money = (n: number): string => `$${Math.round(n).toLocaleString('en-US')}`;

const VOID = new Set(['meta', 'link', 'br', 'hr', 'img', 'input']);

/**
 * A strict little HTML reader: every tag is a real tag from a fixed set (so an unescaped `<` in
 * text would fail), every non-void element is closed in order, and the document has exactly one
 * html, head, body and main. Returns the tags in source order.
 */
function parseHtmlDocument(text: string): Array<{ tag: string; closing: boolean }> {
  assert.ok(text.startsWith('<!doctype html>\n'), 'starts with the doctype');
  assert.ok(text.trimEnd().endsWith('</html>'), 'ends with </html>');
  const body = text.trimEnd();
  const tags: Array<{ tag: string; closing: boolean }> = [];
  const stack: string[] = [];
  const allowed = new Set(['html', 'head', 'body', 'main', 'title', 'style', 'meta', 'header', 'section', 'h1', 'h2', 'h3', 'p', 'span', 'strong', 'ol', 'ul', 'li', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'footer']);
  for (let i = 0; i < body.length; i++) {
    const c = body[i]!;
    if (c === '<') {
      if (body.startsWith('<!doctype html>', i)) {
        i += '<!doctype html>'.length - 1;
        continue;
      }
      const end = body.indexOf('>', i);
      assert.ok(end > i, `unterminated tag at ${i}`);
      const raw = body.slice(i + 1, end);
      const closing = raw.startsWith('/');
      const name = (closing ? raw.slice(1) : raw).trim().split(/[\s/]/)[0]!.toLowerCase();
      assert.ok(allowed.has(name), `unknown tag <${raw.slice(0, 40)}>`);
      assert.ok(!raw.includes('<'), `a stray < inside a tag: ${raw.slice(0, 40)}`);
      tags.push({ tag: name, closing });
      if (closing) {
        assert.equal(stack.pop(), name, `</${name}> closes the open element`);
      } else if (!VOID.has(name)) {
        assert.ok(!raw.endsWith('/'), `void-style close on <${name}>`);
        stack.push(name);
      }
      i = end;
    } else if (c === '>') {
      assert.fail(`a stray > in text at ${i}`);
    }
  }
  assert.deepEqual(stack, [], 'every element is closed');
  for (const name of ['html', 'head', 'body', 'main', 'title', 'style']) {
    assert.equal(tags.filter((t) => t.tag === name && !t.closing).length, 1, `exactly one <${name}>`);
  }
  return tags;
}

async function connect() {
  const server = createServer();
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'html-test', version: '0' });
  await Promise.all([server.connect(a), client.connect(b)]);
  return { client, close: () => client.close() };
}

test('exportTrip html: file name, MIME type and the self-contained page, no start date needed', () => {
  assert.ok(EXPORT_FORMATS.includes('html'), 'html is an export format');
  const file = exportTrip(trip, 'html');
  assert.equal(file.filename, '5-days-in-tokyo-kyoto.html');
  assert.equal(file.mimeType, 'text/html');
  assert.equal(file.text, tripToHtml(trip));
  // No start date needed, and an undated page carries no dates at all.
  const undated = exportTrip(planTrip({ destinations: ['Kyoto'], days: 2 }), 'html');
  assert.equal(undated.filename, '2-days-in-kyoto.html');
  assert.equal(undated.mimeType, 'text/html');
  assert.ok(!/\d{4}-\d{2}-\d{2}/.test(undated.text), 'no date on an undated trip');
  // Pure: the same trip gives the same bytes, call after call.
  assert.equal(exportTrip(trip, 'html').text, file.text);
});

test('the page has the title, dates, summary figures, day-by-day plan, budget breakdown and footer', () => {
  const page = exportTrip(trip, 'html').text;
  assert.ok(page.includes('<title>5 days in Tokyo &amp; Kyoto - TripCanvas itinerary</title>'), 'title in <title>');
  assert.ok(page.includes('<h1>5 days in Tokyo &amp; Kyoto</h1>'), 'title as h1 (cities and days)');
  assert.ok(page.includes('2027-04-05 to 2027-04-09'), 'start and end dates');
  // Summary figures: total, per person, and the hours travelling between cities.
  assert.ok(page.includes(`<strong>${money(trip.budget.total)}</strong> total, ${money(trip.budget.perPerson)} per person,`), 'total and per person');
  const hours = Math.round((trip.legs.reduce((n, l) => n + l.hours, 0) + Number.EPSILON) * 10) / 10;
  assert.ok(hours > 0 && page.includes(`about ${hours} h travelling between cities`), `travel hours ${hours}`);
  // The day-by-day plan: every day with its city, date, sight times, names, categories and notes.
  assert.equal((page.match(/<section class="day" id="day-\d+">/g) ?? []).length, trip.days.length, 'one section per day');
  for (const d of trip.days) {
    assert.ok(page.includes(`<section class="day" id="day-${d.day}">`), `day ${d.day} section`);
    assert.ok(page.includes(`Day ${d.day} — ${htmlEsc(d.city)}`), `day ${d.day} heading`);
    assert.ok(page.includes(`<span class="day-date">(${d.date})</span>`), `day ${d.day} date`);
    if (d.note) assert.ok(page.includes(`<p class="note">${htmlEsc(d.note)}</p>`), `day ${d.day} note`);
    for (const s of d.stops) {
      assert.ok(page.includes(`<span class="time">${s.start}–${s.end}</span>`), `${s.name} time`);
      assert.ok(page.includes(`<strong class="name">${htmlEsc(s.name)}</strong>`), `${s.name} name`);
      assert.ok(page.includes(`<span class="category">${htmlEsc(s.category)}</span>`), `${s.name} category`);
      assert.ok(page.includes(`<p class="blurb">${htmlEsc(s.blurb)}</p>`), `${s.name} blurb`);
    }
  }
  // Budget breakdown by category.
  for (const [name, value] of [['Stay', trip.budget.breakdown.stay], ['Food', trip.budget.breakdown.food], ['Local transport', trip.budget.breakdown.localTransport], ['Activities', trip.budget.breakdown.activities], ['Between cities', trip.budget.breakdown.intercity]] as const) {
    if (value > 0) assert.ok(page.includes(`<tr><td>${name}</td><td class="num">${money(value)}</td></tr>`), `budget row ${name}`);
  }
  assert.ok(page.includes(`<p class="by-city">By city: `), 'by city');
  // Footer with the data-quality note; tips.
  assert.ok(page.includes('<footer>') && page.includes('<p class="disclaimer">' + htmlEsc(DISCLAIMER) + '</p>'));
  for (const tip of trip.tips) assert.ok(page.includes(`<li>${htmlEsc(tip)}</li>`), `tip: ${tip.slice(0, 30)}`);
});

test('the page is one html document, with no script and no external resource reference', () => {
  const page = exportTrip(trip, 'html').text;
  const tags = parseHtmlDocument(page);
  assert.ok(tags.length > 50, 'a real document');
  assert.ok(!/<script/i.test(page), 'no script tag');
  assert.ok(!/https?:\/\//i.test(page), 'no http:// or https://');
  assert.ok(!/\ssrc\s*=/i.test(page), 'no src=');
  assert.ok(!/<link\b/i.test(page), 'no <link>');
  assert.ok(!/@import|url\(/i.test(page), 'no @import or url() in the CSS');
  assert.ok(!/javascript:/i.test(page), 'no javascript: URL');
  assert.equal((page.match(/<style>/g) ?? []).length, 1, 'one inline <style> block');
  assert.match(page, /<style>[\s\S]*@media print \{[\s\S]*<\/style>/, 'a print stylesheet');
  // No <img>, <iframe>, <object>, <embed>, <video> or <audio>: nothing to fetch.
  assert.ok(!/<(img|iframe|object|embed|video|audio)\b/i.test(page), 'no embedded media');
});

test('every user-controlled string is escaped: a <script> in a destination, interest or trip field never injects', async () => {
  assert.equal(htmlEsc(`<>&"'`), '&lt;&gt;&amp;&quot;&#39;');
  // Through the tool: an interest typed as HTML comes back as text in the warning.
  const { client, close } = await connect();
  try {
    const interest = '<script>alert("interest")</script>';
    const res = (await client.callTool({
      name: 'export_trip',
      arguments: { ...KYOTO_ARGS, format: 'html', interests: [interest] },
    })) as { isError?: boolean; content: Array<{ text: string }> };
    assert.equal(res.isError, undefined);
    const page = res.content[0]!.text;
    parseHtmlDocument(page);
    assert.ok(!/<script/i.test(page), 'the interest script is not a tag');
    assert.ok(page.includes(`No sights are tagged &quot;${htmlEsc(interest.replace(/&/g, '&'))}&quot;`), 'the interest shows as escaped text');
    // A destination name carrying a tag: the plan still resolves the city and the tag never appears as markup.
    const dest = (await client.callTool({
      name: 'export_trip',
      arguments: { destinations: ['Kyoto<script>alert(1)</script>'], days: 2, format: 'html' },
    })) as { isError?: boolean; content: Array<{ text: string }> };
    if (!dest.isError) {
      const p = dest.content[0]!.text;
      parseHtmlDocument(p);
      assert.ok(!/<script/i.test(p));
    }
  } finally {
    await close();
  }
  // A hostile trip in every field: title, city, theme, note, sight name/category/blurb, travel, warnings, tips.
  const nasty = `<script>alert("x&y")</script> 'quoted'`;
  const t = structuredClone(trip);
  t.title = `Trip ${nasty}`;
  t.days[0]!.city = `City <b>${nasty}</b>`;
  t.days[0]!.title = `Theme & ${nasty}`;
  t.days[0]!.note = 'Note <iframe src=x>';
  t.days[0]!.stops[0]!.name = '<img src=x onerror=alert(1)>';
  t.days[0]!.stops[0]!.category = '<script>cat</script>';
  t.days[0]!.stops[0]!.blurb = `Blurb ${nasty}`;
  t.days[1]!.travel = {
    fromId: 'a', toId: 'b', from: `From ${nasty}`, to: 'To', distanceKm: 1, mode: 'train', hours: 1, costUSD: 10, co2Kg: 1,
    via: [`Via <i>${nasty}</i>`],
    alternatives: [{ mode: 'flight', hours: 1, costUSD: 20, co2Kg: 2, via: ['Alt <i>x</i>'] }],
  };
  t.warnings.push(`Warning ${nasty}`);
  t.tips.push(`Tip ${nasty}`);
  const page = tripToHtml(t);
  parseHtmlDocument(page);
  const esc = htmlEsc(nasty);
  for (const tag of ['<script', '<img', '<iframe', '<b>', '<i>']) assert.ok(!page.toLowerCase().includes(tag), `no raw ${tag}`);
  assert.ok(page.includes(`<title>Trip ${esc} - TripCanvas itinerary</title>`));
  assert.ok(page.includes(`<h1>Trip ${esc}</h1>`));
  assert.ok(page.includes(`Day 1 — City &lt;b&gt;${esc}&lt;/b&gt;: Theme &amp; ${esc}`));
  assert.ok(page.includes('<p class="note">Note &lt;iframe src=x&gt;</p>'));
  assert.ok(page.includes(`<span class="category">&lt;script&gt;cat&lt;/script&gt;</span>`));
  assert.ok(page.includes(`<p class="blurb">Blurb ${esc}</p>`));
  assert.ok(page.includes(`<li>Warning ${esc}</li>`));
  assert.ok(page.includes(`<li>Tip ${esc}</li>`));
});

test('a day with no stops still renders its section and the rest of the trip is untouched', () => {
  const t = structuredClone(trip);
  t.days[1]!.stops = [];
  const page = exportTrip(t, 'html').text;
  parseHtmlDocument(page);
  assert.ok(page.includes('<section class="day" id="day-2">'), 'the empty day has its section');
  const day2 = page.slice(page.indexOf('<section class="day" id="day-2">'), page.indexOf('<section class="day" id="day-3">'));
  assert.ok(day2.includes('<p class="day-meta">0 sights'), 'says 0 sights');
  assert.ok(!day2.includes('<ol class="stops">'), 'no empty stop list');
  assert.ok(day2.includes(`Day 2 — ${htmlEsc(t.days[1]!.city)}`), 'the day is still named');
  const stopsLeft = t.days.reduce((n, d) => n + d.stops.length, 0);
  assert.equal((page.match(/<li class="stop">/g) ?? []).length, stopsLeft, 'every other stop is still listed');
  // A trip where every day is empty still exports as a page (no error, no stop list).
  const none = structuredClone(trip);
  for (const d of none.days) d.stops = [];
  const bare = exportTrip(none, 'html');
  parseHtmlDocument(bare.text);
  assert.equal((bare.text.match(/<li class="stop">/g) ?? []).length, 0);
  assert.equal((bare.text.match(/<section class="day" id="day-\d+">/g) ?? []).length, none.days.length);
});

test('golden: export_trip format=html returns the same page as the CLI golden fixture', () => {
  const file = exportTrip(planTrip({ destinations: 'Kyoto', days: 2, startDate: '2027-04-12' }), 'html');
  if (process.env.UPDATE_GOLDEN) writeFileSync(GOLDEN, file.text.replace(/\r\n/g, '\n'));
  assert.equal(file.text.replace(/\r\n/g, '\n'), readFileSync(GOLDEN, 'utf8').replace(/\r\n/g, '\n'));
});

test('tool: export_trip format=html lists the format and returns the page in text and structuredContent', async () => {
  const { client, close } = await connect();
  try {
    const tool = (await client.listTools()).tools.find((t) => t.name === 'export_trip')!;
    const props = tool.inputSchema.properties as Record<string, { enum?: string[]; description?: string }>;
    assert.deepEqual(props.format?.enum, ['markdown', 'ics', 'kml', 'gpx', 'geojson', 'csv', 'html', 'json']);
    assert.match(props.format?.description ?? '', /html for a self-contained printable page/);
    assert.match(tool.description ?? '', /printable HTML page/);
    const res = (await client.callTool({
      name: 'export_trip',
      arguments: { destinations: ['Kyoto'], days: 2, startDate: '2027-04-12', format: 'html' },
    })) as { isError?: boolean; content: Array<{ text: string }>; structuredContent: Record<string, unknown> };
    assert.equal(res.isError, undefined);
    const expected = tripToHtml(planTrip({ destinations: ['Kyoto'], days: 2, startDate: '2027-04-12' }));
    assert.equal(res.content[0]!.text, expected);
    assert.equal(res.structuredContent.kind, 'export');
    assert.equal(res.structuredContent.format, 'html');
    assert.equal(res.structuredContent.filename, '2-days-in-kyoto.html');
    assert.equal(res.structuredContent.mimeType, 'text/html');
    assert.equal(res.structuredContent.text, expected);
    assert.ok(res.structuredContent.dataQuality);
    // No start date: the page still carries the title, a known sight and a budget figure.
    const undated = (await client.callTool({
      name: 'export_trip',
      arguments: { destinations: ['Tokyo'], days: 2, format: 'html' },
    })) as { isError?: boolean; content: Array<{ text: string }> };
    assert.equal(undated.isError, undefined);
    const page = undated.content[0]!.text;
    assert.ok(page.includes('<h1>2 days in Tokyo</h1>'));
    assert.ok(page.includes('Senso-ji Temple'), 'a known sight');
    assert.ok(page.includes('<strong>$'), 'a budget figure');
  } finally {
    await close();
  }
});
