// CSV export (round 35): one row per stop, strictly tabular: a header row and one row per stop,
// RFC 4180 quoting (commas, quotes, newlines), CRLF line endings, `mustSee` as true/false.
// A trip with no stops has nothing to put in the table: `exportTrip` says so with a PlanError.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { EXPORT_FORMATS, exportTrip, tripToCsv } from '../src/engine/export.js';
import { PlanError, planTrip } from '../src/engine/planner.js';
import { createServer } from '../src/server.js';
import type { Trip } from '../src/types.js';

const HEADER = 'day,date,city,country,start time,end time,sight id,sight name,category,mustSee';
const COLUMNS = HEADER.split(',');

const trip = planTrip({ destinations: ['Tokyo', 'Kyoto'], days: 5, startDate: '2027-04-05' });

/** A small RFC 4180 reader: quoted fields, doubled quotes, CRLF row ends, CRLF or LF inside quotes. */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\r' && text[i + 1] === '\n') {
      row.push(field);
      field = '';
      rows.push(row);
      row = [];
      i++;
    } else field += c;
  }
  if (field.length || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

const rowFor = (rows: string[][], poiId: string): string[] => {
  const row = rows.find((r) => r[6] === poiId);
  assert.ok(row, `row for ${poiId}`);
  return row;
};

async function connect() {
  const server = createServer();
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'csv-test', version: '0' });
  await Promise.all([server.connect(a), client.connect(b)]);
  return { client, close: () => client.close() };
}

test('the sample trip CSV has the header, one row per stop and CRLF line endings', () => {
  const csv = tripToCsv(trip);
  assert.ok(csv.startsWith(`${HEADER}\r\n`), 'header row first');
  assert.ok(csv.endsWith('\r\n'), 'last row ends with CRLF');
  assert.ok(!/[^\r]\n/.test(csv) && !/\r(?!\n)/.test(csv), 'CRLF everywhere, no bare LF or CR');
  const rows = parseCsv(csv);
  assert.deepEqual(rows[0], COLUMNS);
  const stops = trip.days.flatMap((d) => d.stops);
  assert.equal(stops.length, trip.totals.stops);
  assert.equal(rows.length, 1 + stops.length, 'one row per stop, no summary row');
  let i = 1;
  for (const d of trip.days) {
    const country = trip.cities.find((c) => c.id === d.destinationId)?.country;
    for (const s of d.stops) {
      assert.deepEqual(rows[i], [
        String(d.day),
        d.date!,
        d.city,
        country!,
        s.start,
        s.end,
        s.poiId,
        s.name,
        s.category,
        s.mustSee ? 'true' : 'false',
      ]);
      i++;
    }
  }
  // Spot-check the first and last rows against the plan itself.
  assert.equal(rows[1]![0], '1');
  assert.equal(rows[1]![1], '2027-04-05');
  assert.equal(rows[1]![2], 'Tokyo');
  assert.equal(rows[1]![3], 'Japan');
  assert.equal(rows[rows.length - 1]![0], '5');
  assert.equal(rows[rows.length - 1]![1], '2027-04-09');
  assert.equal(rows[rows.length - 1]![2], 'Kyoto');
  assert.equal(rows[rows.length - 1]![6], stops[stops.length - 1]!.poiId);
  assert.equal(rows[1]![7], 'Senso-ji Temple');
  assert.equal(rows[1]![8], 'temple');
  assert.equal(rows[1]![9], 'false');
});

test('mustSee is true only on the stop the request flagged', () => {
  const flagged = planTrip({ destinations: ['Tokyo'], days: 3, startDate: '2027-04-05', mustSee: ['Senso-ji Temple'] });
  const rows = parseCsv(tripToCsv(flagged));
  const seen = rows.slice(1).filter((r) => r[9] === 'true').map((r) => r[6]);
  assert.deepEqual(seen, ['tokyo-sensoji']);
  for (const r of rows.slice(1)) assert.ok(r[9] === 'true' || r[9] === 'false', `mustSee is true or false: ${r[9]}`);
});

test('RFC 4180 quoting: commas, quotes and line breaks are quoted; quotes are doubled', () => {
  const tricky = structuredClone(trip);
  const day1 = tricky.days[0]!;
  const day2 = tricky.days[1]!;
  day1.stops[0]!.name = 'Museum, "The Best"';
  day1.stops[0]!.category = 'art, culture';
  day1.stops[1]!.name = 'Line one\nLine two';
  day2.stops[0]!.name = 'Quote "only"';
  day2.stops[0]!.category = 'a\rb';
  const csv = tripToCsv(tricky);
  // Raw text: the fields that need quoting are quoted, plain fields are not.
  assert.ok(csv.includes('"Museum, ""The Best"""'));
  assert.ok(csv.includes('"art, culture"'));
  assert.ok(csv.includes('"Line one\r\nLine two"'), 'line breaks inside a field are CRLF and quoted');
  assert.ok(csv.includes('"Quote ""only"""'));
  assert.ok(csv.includes('"a\r\nb"'));
  assert.ok(csv.includes(',tokyo-national-museum,Tokyo National Museum,museum,false\r\n'), 'a plain field is not quoted');
  // Still CRLF-only across the whole file, including inside quoted fields.
  assert.ok(!/[^\r]\n/.test(csv) && !/\r(?!\n)/.test(csv), 'CRLF everywhere');
  const rows = parseCsv(csv);
  assert.equal(rows.length, 1 + tricky.days.flatMap((d) => d.stops).length, 'quoting does not add rows');
  assert.equal(rowFor(rows, 'tokyo-sensoji')[7], 'Museum, "The Best"');
  assert.equal(rowFor(rows, 'tokyo-sensoji')[8], 'art, culture');
  assert.equal(rowFor(rows, 'tokyo-skytree')[7], 'Line one\r\nLine two');
  assert.equal(rowFor(rows, 'tokyo-meiji-shrine')[7], 'Quote "only"');
  assert.equal(rowFor(rows, 'tokyo-meiji-shrine')[8], 'a\r\nb');
});

test('control characters other than tab and line breaks are dropped, as in the calendar export', () => {
  const t = structuredClone(trip);
  t.days[0]!.stops[0]!.name = 'nul\u0000x\u0007y\tz';
  const csv = tripToCsv(t);
  assert.equal(rowFor(parseCsv(csv), 'tokyo-sensoji')[7], 'nulxy\tz');
  assert.doesNotMatch(csv.replace(/\r\n/g, ''), /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/);
});

test('a trip with no start date keeps the date column and leaves it blank', () => {
  const undated = planTrip({ destinations: ['Kyoto'], days: 2 });
  const csv = tripToCsv(undated);
  assert.ok(csv.startsWith(`${HEADER}\r\n`));
  const rows = parseCsv(csv);
  assert.equal(rows.length, 1 + undated.days.flatMap((d) => d.stops).length);
  for (const r of rows.slice(1)) {
    assert.equal(r[1], '', 'date is blank without a start date');
    assert.equal(r[3], 'Japan');
  }
  // A dated trip with a day missing its own date still gets the date from startDate and day number.
  const derived = structuredClone(trip);
  delete derived.days[1]!.date;
  assert.equal(parseCsv(tripToCsv(derived))[4]![1], '2027-04-06');
});

test('a day with no stops has no row; every other day keeps its number and date', () => {
  const t = structuredClone(trip);
  t.days[1]!.stops = [];
  const rows = parseCsv(tripToCsv(t));
  assert.equal(rows.length, 1 + t.days.flatMap((d) => d.stops).length);
  assert.ok(!rows.slice(1).some((r) => r[0] === '2'), 'no row for the empty day');
  assert.ok(rows.slice(1).some((r) => r[0] === '3' && r[1] === '2027-04-07'), 'day 3 keeps its number and date');
});

test('a trip with no stops: the pure serializer is header only, exportTrip says so', () => {
  const empty: Trip = structuredClone(trip);
  for (const d of empty.days) d.stops = [];
  assert.equal(tripToCsv(empty), `${HEADER}\r\n`, 'strictly tabular: the header and no rows');
  assert.throws(
    () => exportTrip(empty, 'csv'),
    (e: unknown) => e instanceof PlanError && /no stops/i.test((e as Error).message),
    'exportTrip refuses an empty trip with a message',
  );
});

test('exportTrip returns the CSV file name, MIME type and text', () => {
  const file = exportTrip(trip, 'csv');
  assert.equal(file.filename, '5-days-in-tokyo-kyoto.csv');
  assert.equal(file.mimeType, 'text/csv');
  assert.equal(file.text, tripToCsv(trip));
  assert.ok(EXPORT_FORMATS.includes('csv'));
  // No start date needed, unlike a calendar.
  const undated = exportTrip(planTrip({ destinations: ['Kyoto'], days: 2 }), 'csv');
  assert.equal(undated.mimeType, 'text/csv');
  assert.ok(undated.text.startsWith(`${HEADER}\r\n`));
});

test('tool: export_trip format=csv returns the CSV in the text and structuredContent', async () => {
  const { client, close } = await connect();
  try {
    const tools = (await client.listTools()).tools;
    const tool = tools.find((t) => t.name === 'export_trip')!;
    const props = tool.inputSchema.properties as Record<string, { enum?: string[] }>;
    assert.deepEqual(props.format?.enum, ['markdown', 'ics', 'kml', 'gpx', 'geojson', 'csv', 'html', 'json']);
    assert.match(tool.description ?? '', /CSV/);
    const res = (await client.callTool({
      name: 'export_trip',
      arguments: { destinations: ['Tokyo', 'Kyoto'], days: 5, startDate: '2027-04-05', format: 'csv' },
    })) as { isError?: boolean; content: Array<{ text: string }>; structuredContent: Record<string, unknown> };
    assert.equal(res.isError, undefined);
    assert.equal(res.content[0]!.text, tripToCsv(trip));
    assert.equal(res.structuredContent.kind, 'export');
    assert.equal(res.structuredContent.format, 'csv');
    assert.equal(res.structuredContent.filename, '5-days-in-tokyo-kyoto.csv');
    assert.equal(res.structuredContent.mimeType, 'text/csv');
    assert.equal(res.structuredContent.text, tripToCsv(trip));
    assert.ok(res.structuredContent.dataQuality);
  } finally {
    await close();
  }
});
