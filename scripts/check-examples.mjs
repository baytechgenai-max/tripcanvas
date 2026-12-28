#!/usr/bin/env node
// Keeps docs/EXAMPLES.md honest: replays the documented tool calls against the built server and
// fails if the page no longer shows what the server returns.
// Usage: npm run build && node scripts/check-examples.mjs
import { spawn, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const doc = readFileSync(join(root, 'docs', 'EXAMPLES.md'), 'utf8');

// The trip file docs/EXAMPLES.md prints for two days in Kyoto (two-space indent, final newline),
// passed to import_trip below.
const jsonTripFile = `${JSON.stringify({
  format: 'tripcanvas-trip',
  version: 1,
  request: { destinations: ['Kyoto'], days: 2, startDate: '2027-04-12' },
  summary: {
    title: '2 days in Kyoto',
    totalDays: 2,
    travelers: 2,
    pace: 'balanced',
    budgetTier: 'mid',
    startDate: '2027-04-12',
    endDate: '2027-04-13',
    totalCostUSD: 570,
    cities: [{ id: 'kyoto', name: 'Kyoto', country: 'Japan', days: 2 }],
    days: [
      { day: 1, date: '2027-04-12', city: 'Kyoto', stops: 4 },
      { day: 2, date: '2027-04-13', city: 'Kyoto', stops: 4 },
    ],
  },
  checksum: 'sha256:6becc13e31c6562b74e5e185c53097be7eeeffdf10b0713f403f69fec52761e3',
}, null, 2)}\n`;

// Each documented example: the call, and how many leading lines of its text the page shows.
const examples = [
  { name: 'plan_trip', arguments: { destinations: ['Lisbon'], days: 4, startDate: '2027-05-10', travelers: 2, interests: ['food'], budgetUSD: 2000 } },
  { name: 'plan_trip', arguments: { destinations: ['Madrid', 'Paris', 'Rome'], days: 10, travelMode: 'train' }, lines: 14 },
  { name: 'explore_destinations', arguments: { month: 10, interests: ['food', 'history'], maxDailyUSD: 120, limit: 5 } },
  { name: 'explore_destinations', arguments: { fromCity: 'Berlin', maxHours: 11, limit: 5 }, lines: 6 },
  { name: 'export_trip', arguments: { destinations: ['Kyoto'], days: 2, startDate: '2027-04-12', format: 'markdown' }, lines: 13 },
  { name: 'export_trip', arguments: { destinations: ['Kyoto'], days: 2, startDate: '2027-04-12', format: 'kml' }, lines: 24 },
  { name: 'export_trip', arguments: { destinations: ['Kyoto'], days: 2, startDate: '2027-04-12', format: 'gpx' }, lines: 8 },
  { name: 'export_trip', arguments: { destinations: ['Kyoto'], days: 2, startDate: '2027-04-12', format: 'geojson' }, lines: 19 },
  { name: 'export_trip', arguments: { destinations: ['Kyoto'], days: 2, startDate: '2027-04-12', format: 'csv' }, lines: 9 },
  { name: 'get_destination', arguments: { name: 'Kyoto' }, lines: 8 },
  { name: 'compare_trips', arguments: { a: { destinations: ['Tokyo', 'Kyoto'], days: 6, month: 4 }, b: { destinations: ['Lisbon', 'Porto'], days: 5, month: 5 } }, lines: 18 },
  { name: 'day_trips', arguments: { city: 'Florence', maxHours: 3 }, lines: 5 },
  { name: 'find_sight', arguments: { query: 'Sacre Coeur' }, lines: 3 },
  { name: 'nearby_sights', arguments: { city: 'Kyoto', limit: 5 }, lines: 8 },
  { name: 'packing_list', arguments: { destinations: ['Tokyo', 'Kyoto'], days: 6, month: 4 }, lines: 8 },
  { name: 'best_months', arguments: { cities: ['Tokyo', 'Kyoto'], months: [4, 5, 10, 11] }, lines: 8 },
  { name: 'budget_breakdown', arguments: { destinations: ['Tokyo', 'Kyoto'], days: 6, month: 4 }, lines: 14 },
  { name: 'suggest_trip', arguments: { month: 'April', days: 7, travellers: 2, budget: 2500, region: 'Japan' }, lines: 9 },
  { name: 'fit_budget', arguments: { destinations: ['Tokyo', 'Kyoto'], days: 6, travellers: 2, budgetUSD: 1900 }, lines: 9 },
  { name: 'check_trip', arguments: { destinations: ['Beijing'], days: 3, startDate: '2026-03-02', pace: 'packed' }, lines: 4 },
  { name: 'optimize_order', arguments: { cities: ['Florence', 'Rome', 'Venice'] }, lines: 8 },
  { name: 'collection', arguments: { cities: ['Kyoto', 'Tokyo'], category: 'temple' }, lines: 14 },
  { name: 'rail_options', arguments: { from: 'London', to: 'Paris' }, lines: 5 },
  { name: 'compare_destinations', arguments: { destinations: ['Berlin', 'Tokyo', 'Porto'] }, lines: 17 },
  { name: 'day_plan', arguments: { destinations: ['Rome'], days: 3, startDate: '2027-05-03', day: 2 }, lines: 16 },
  { name: 'day_plan', arguments: { city: 'Florence', date: '2027-05-03' }, lines: 18 },
  { name: 'walking_tour', arguments: { city: 'Rome' }, lines: 9 },
  { name: 'split_costs', arguments: { total: 100, travellers: ['Ana', 'Ben', 'Cy'], paidBy: { Ana: 100 } }, lines: 8 },
  { name: 'phrasebook', arguments: { destination: 'Kyoto' }, lines: 16 },
  { name: 'phrasebook', arguments: { destination: 'Thimphu' }, lines: 3 },
  { name: 'plan_gaps', arguments: { destinations: ['Rome'], days: 3, startDate: '2027-05-03' }, lines: 3 },
  { name: 'plan_gaps', arguments: { destinations: ['Tokyo'], days: 3, startDate: '2027-05-03' }, lines: 9 },
  { name: 'starter_itineraries', arguments: {}, lines: 10 },
  { name: 'starter_itineraries', arguments: { id: 'japan-first-trip' }, lines: 5 },
  { name: 'import_trip', arguments: { file: jsonTripFile }, lines: 4 },
];

const child = spawn(process.execPath, [join(root, 'backend', 'dist', 'index.js')], { stdio: ['pipe', 'pipe', 'inherit'] });
let buf = '';
let nextId = 1;
const pending = new Map();
child.stdout.on('data', (chunk) => {
  buf += chunk;
  let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i).trim();
    buf = buf.slice(i + 1);
    if (!line) continue;
    const msg = JSON.parse(line);
    const p = pending.get(msg.id);
    if (!p) continue;
    pending.delete(msg.id);
    if (msg.error) p.reject(new Error(JSON.stringify(msg.error)));
    else p.resolve(msg.result);
  }
});
const send = (m) => child.stdin.write(`${JSON.stringify(m)}\n`);
const request = (method, params) =>
  new Promise((res, rej) => {
    const id = nextId++;
    const timer = setTimeout(() => rej(new Error(`timeout waiting for ${method}`)), 10_000);
    pending.set(id, { resolve: (v) => (clearTimeout(timer), res(v)), reject: (e) => (clearTimeout(timer), rej(e)) });
    send({ jsonrpc: '2.0', id, method, params });
  });

let stale = 0;
let toolHtml = '';
try {
  await request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'check-examples', version: '0.0.0' } });
  send({ jsonrpc: '2.0', method: 'notifications/initialized' });
  for (const ex of examples) {
    const result = await request('tools/call', { name: ex.name, arguments: ex.arguments });
    if (result.isError) throw new Error(`${ex.name} returned an error: ${result.content[0].text}`);
    const lines = result.content[0].text
      .split(/\r?\n/)
      .filter((l) => l.trim() && !l.startsWith('Costs and times') && !l.startsWith('_Costs and times'))
      .slice(0, ex.lines);
    const missing = lines.filter((l) => !doc.includes(l));
    console.log(`${missing.length ? 'STALE' : 'ok   '} ${ex.name}: ${lines.length} lines checked${missing.length ? `, ${missing.length} not on the page` : ''}`);
    for (const l of missing) console.log(`        ${l.slice(0, 160)}`);
    stale += missing.length;
  }
  // export_trip format=html: the same printable page the CLI block below shows.
  const htmlResult = await request('tools/call', {
    name: 'export_trip',
    arguments: { destinations: ['Kyoto'], days: 2, startDate: '2027-04-12', format: 'html' },
  });
  if (htmlResult.isError) throw new Error(`export_trip html returned an error: ${htmlResult.content[0].text}`);
  toolHtml = htmlResult.content[0].text;
} catch (e) {
  console.error(`\nEXAMPLES CHECK FAILED: ${e.message}`);
  child.kill();
  process.exit(1);
}
child.kill();

// The CLI block: `plan ... --ics -` prints the same calendar to stdout, with no MCP client.
{
  const cli = spawnSync(process.execPath, [join(root, 'backend', 'dist', 'index.js'), 'plan', 'Kyoto', '--days', '2', '--start-date', '2027-04-12', '--ics', '-'], { encoding: 'utf8' });
  if (cli.status !== 0) throw new Error(`plan --ics - exited ${cli.status}: ${cli.stderr}`);
  const lines = cli.stdout.split('\r\n').slice(0, 15);
  const missing = lines.filter((l) => l && !doc.includes(l));
  console.log(`${missing.length ? 'STALE' : 'ok   '} plan --ics -: ${lines.length} lines checked${missing.length ? `, ${missing.length} not on the page` : ''}`);
  for (const l of missing) console.log(`        ${l.slice(0, 160)}`);
  stale += missing.length;
}

// The CSV: `plan ... --csv -` prints the same spreadsheet to stdout. Rows end in CRLF.
{
  const cli = spawnSync(process.execPath, [join(root, 'backend', 'dist', 'index.js'), 'plan', 'Kyoto', '--days', '2', '--start-date', '2027-04-12', '--csv', '-'], { encoding: 'utf8' });
  if (cli.status !== 0) throw new Error(`plan --csv - exited ${cli.status}: ${cli.stderr}`);
  const lines = cli.stdout.split('\r\n').slice(0, 10);
  const missing = lines.filter((l) => l && !doc.includes(l));
  console.log(`${missing.length ? 'STALE' : 'ok   '} plan --csv -: ${lines.length} lines checked${missing.length ? `, ${missing.length} not on the page` : ''}`);
  for (const l of missing) console.log(`        ${l.slice(0, 160)}`);
  stale += missing.length;
}

// The printable page: `plan ... --html -` prints it to stdout. The inline <style> block is the
// same on every export, so it is shortened to one line in docs/EXAMPLES.md and here.
{
  const cli = spawnSync(process.execPath, [join(root, 'backend', 'dist', 'index.js'), 'plan', 'Kyoto', '--days', '2', '--start-date', '2027-04-12', '--html', '-'], { encoding: 'utf8' });
  if (cli.status !== 0) throw new Error(`plan --html - exited ${cli.status}: ${cli.stderr}`);
  const short = cli.stdout.replace(/<style>[\s\S]*?<\/style>\n/, '<style>…</style>\n');
  const lines = short.split('\n').slice(0, 22);
  const missing = lines.filter((l) => l && !doc.includes(l));
  console.log(`${missing.length ? 'STALE' : 'ok   '} plan --html -: ${lines.length} lines checked${missing.length ? `, ${missing.length} not on the page` : ''}`);
  for (const l of missing) console.log(`        ${l.slice(0, 160)}`);
  stale += missing.length;
  // The MCP tool's html format returns the same page for the same trip as the CLI.
  if (toolHtml !== cli.stdout) {
    console.log('        export_trip html differs from plan --html -');
    stale += 1;
  } else {
    console.log(`ok   export_trip html: same page as plan --html - (${lines.length} lines checked)`);
  }
}

// The share link: `plan ... --share` prints the link and nothing else. Its token depends on the
// trip, so the whole line is on the page and checked like the other CLI blocks.
{
  const cli = spawnSync(process.execPath, [join(root, 'backend', 'dist', 'index.js'), 'plan', 'Kyoto', '--days', '2', '--start-date', '2027-04-12', '--share'], { encoding: 'utf8' });
  if (cli.status !== 0) throw new Error(`plan --share exited ${cli.status}: ${cli.stderr}`);
  const line = cli.stdout.trim();
  if (!/^https:\/\/tripcanvas-30u\.pages\.dev\/view\.html#t=[A-Za-z0-9_-]+$/.test(line)) {
    throw new Error(`plan --share printed something that is not a share link: ${line}`);
  }
  const missing = doc.includes(line) ? [] : [line];
  console.log(`${missing.length ? 'STALE' : 'ok   '} plan --share: 1 line checked${missing.length ? ', not on the page' : ''}`);
  for (const l of missing) console.log(`        ${l.slice(0, 160)}`);
  stale += missing.length;
}
if (stale) {
  console.error('\nEXAMPLES STALE: update docs/EXAMPLES.md with the output above.');
  process.exit(1);
}
console.log('\nEXAMPLES OK');
