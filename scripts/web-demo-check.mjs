#!/usr/bin/env node
// Checks the static web demo (scripts/build-web-demo.mjs) the way a visitor gets it:
//   1. the leak scan (no local paths, secrets, source maps or personal identifiers) and size budgets;
//   2. the folder served as static files with its own _headers (so the CSP is enforced), opened in
//      headless Chrome: the MCP server in the page lists its twenty-five tools, the starter trip renders in
//      headless Chrome: the MCP server in the page lists every tool, the starter trip renders in
//      the real view, the presets, Explore, Suggest (cards, a card's plan button and a refused call),
//      Compare (the side-by-side table, highlighted differences, a malformed result ignored)
//      and a typed trip work, a switch inside the view re-plans
//      through the in-page server and updates the model's context, and nothing at all is fetched
//      from anywhere but the page's own folder (no CSP violations, no page errors); a share link
//      (view.html#t=...) plans the trip it names, and a bad token falls back to the starter trip.
// Usage: npm run web:build && npm run web:check [-- <dir>] [--url <deployed site>] [--shot <file.png>]
//   --url runs step 2 against a deployed copy instead of a local server (step 1 still scans <dir>).
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, resolve, sep, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { chromium } from 'playwright-core';
import { scanForLeaks } from './web-demo/leaks.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args.splice(i, 2)[1] : undefined;
};
const remote = opt('--url');
const shot = opt('--shot');
const dir = resolve(args[0] ?? join(root, '.web-demo'));
if (!existsSync(join(dir, 'index.html'))) {
  console.error(`No web demo in ${dir}. Run: npm run build && npm run web:build`);
  process.exit(1);
}

// ---------- 1. what would be published ----------
const leaks = scanForLeaks(dir);
assert.deepEqual(leaks, [], `the web demo would publish things it must not: ${JSON.stringify(leaks, null, 1)}`);
const gz = (f) => gzipSync(readFileSync(join(dir, f))).length / 1024;
// Budgets with headroom over today's sizes (gzip: host.js ~157 kB = SDK client + server + zod 36 +
// the engine and host; dataset-index.js ~21 kB; the largest data chunk ~11 kB; view.html ~103). The
// dataset was one file of 164 kB (170 kB budget) until it was split: the index is what every visitor
// loads, a chunk (the cities of one country) only what a trip needs, so each has its own budget, and
// what a visitor downloads to see the starter trip (host.js + index + the starter's chunk) has one too.
// The first load was 200 kB until round 31 added `compare_trips` and `mustSee` to the server in
// host.js (202.2 kB; host.js itself 164.7 kB of its 175 kB budget): the ceiling is 205 kB now, and
// 210 kB after round 32 added `day_trips` to the server in host.js (first load 205.0 kB; host.js
// 167.4 kB of its 175 kB budget), and 215 kB after round 33 added `find_sight` (first load 208.3 kB;
// host.js 170.7 kB of its 175 kB budget).
// 167.4 kB of its 175 kB budget); the ceiling stays 210 kB after round 33 added `packing_list`
// (first load 208.5 kB; host.js 170.9 kB of its 175 kB budget), and stays 215 kB after round 34
// added `best_months` (first load 211.5 kB; host.js 173.9 kB of its 175 kB budget).
// host.js 170.7 kB of its 175 kB budget). Round 33's `packing_list` kept the 215 kB ceiling (first
// load 208.5 kB; host.js 170.9 kB), and round 34's `budget_breakdown` stays within it (first load
// 210.8 kB of 215; host.js 173.3 kB of 175). Round 35 added `nearby_sights` and the CSV export
// format: host.js is about 176 kB, so its own budget is 182 kB now; the first-load ceiling stays
// 215 kB (first load about 213 kB). Round 36 added `suggest_trip` to the server in host.js:
// host.js is 182.7 kB, so its own budget is 188 kB and the first-load ceiling is 220 kB (216.6 kB).
// Round 37 added `fit_budget` to the server in host.js: host.js is 181.6 kB, so its own budget is
// 194 kB and the first-load ceiling is 226 kB (219.2 kB). Round 38 added `check_trip`, `optimize_order`, `collection` and the
// `html` export format: host.js is 190.8 kB (under 194 kB) and the first load is 228.3 kB, so the first-load ceiling is 232 kB.
// Round 39 added `phrasebook` (its table data/phrases.json, 20 kB gzipped, ships inside host.js),
// `rail_options`, `compare_destinations`, `walking_tour` and `split_costs`: together host.js is
// 223.7 kB and the first load is 261.9 kB, so host.js gets 228 kB and the first-load ceiling 266 kB.
// Round 40 added `day_plan` to the server in host.js: host.js is 228.8 kB and the first load is
// 267.0 kB, so host.js gets 233 kB and the first-load ceiling 271 kB.
// Round 47 added starter_itineraries with its small bundled table: host.js is 232.2 kB (under 233 kB)
// and the first load 270.3 kB (under the 271 kB ceiling), so the budgets stay. Round 47 also added
// `plan_gaps` (its day layout and check come from the server code already in host.js): host.js is
// 235.0 kB and the first load 273.2 kB, so host.js gets 238 kB and the first-load ceiling 276 kB.
// Round 48 added the JSON trip file and `import_trip` (`tripfile.ts`: the strict file reader and
// the pure-JS sha256): host.js is 239.7 kB and the first load 278.0 kB, so host.js gets 243 kB and
// the first-load ceiling 282 kB.
const budgets = { 'host.js': 243, 'dataset-index.js': 30, 'view.html': 115, 'index.html': 6 };
const CHUNK_BUDGET = 16; // one country's chunk: the largest is ~11 kB (the USA, 9 cities); a country that outgrows this wants splitting
const chunkFiles = readdirSync(join(dir, 'chunks')).filter((f) => f.endsWith('.js'));
assert.ok(chunkFiles.length >= 10, `expected the data chunks in ${join(dir, 'chunks')}, found ${chunkFiles.length}`);
for (const [f, max] of Object.entries(budgets)) assert.ok(gz(f) <= max, `${f} is ${gz(f).toFixed(1)} kB gzipped, over the ${max} kB budget`);
for (const f of chunkFiles) assert.ok(gz(`chunks/${f}`) <= CHUNK_BUDGET, `chunks/${f} is ${gz(`chunks/${f}`).toFixed(1)} kB gzipped, over the ${CHUNK_BUDGET} kB budget`);
// First load: what the page fetches to show the starter trip (Tokyo, Kyoto, Osaka): host.js, the index and the Japan chunk.
const starterChunk = readFileSync(join(dir, 'index.html'), 'utf8').match(/<link rel="modulepreload" href="(chunks\/[^"?]+\.js)\?v=[0-9a-f]+">/)?.[1];
assert.ok(starterChunk, "index.html should preload the starter trip's chunk");
const firstLoad = gz('host.js') + gz('dataset-index.js') + gz(starterChunk);
assert.ok(firstLoad <= 282, `first load (host.js + index + ${starterChunk}) is ${firstLoad.toFixed(1)} kB gzipped, over the 282 kB budget`);
assert.equal(
  readFileSync(join(dir, 'view.html'), 'utf8'),
  readFileSync(join(root, 'frontend', 'dist', 'index.html'), 'utf8'),
  'view.html should be the built view, byte for byte (the same resource a chat host gets)',
);
const allChunks = chunkFiles.reduce((n, f) => n + gz(`chunks/${f}`), 0);
const biggest = chunkFiles.map((f) => [f, gz(`chunks/${f}`)]).sort((x, y) => y[1] - x[1])[0];
console.log(`published files: no leaks; gzip host.js ${gz('host.js').toFixed(1)} kB, dataset-index.js ${gz('dataset-index.js').toFixed(1)} kB, ${chunkFiles.length} chunks ${allChunks.toFixed(1)} kB (largest ${biggest[0]} ${biggest[1].toFixed(1)}), view.html ${gz('view.html').toFixed(1)} kB, index.html ${gz('index.html').toFixed(1)} kB; first load ${firstLoad.toFixed(1)} kB`);

// ---------- 2. the page in a browser ----------
/** The `/*` block of _headers, the way Cloudflare Pages applies it. */
function pagesHeaders() {
  const lines = readFileSync(join(dir, '_headers'), 'utf8').split('\n');
  const out = {};
  let inAll = false;
  for (const line of lines) {
    if (!line.startsWith(' ')) inAll = line.trim() === '/*';
    else if (inAll && line.includes(':')) out[line.slice(0, line.indexOf(':')).trim()] = line.slice(line.indexOf(':') + 1).trim();
  }
  return out;
}
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.txt': 'text/plain; charset=utf-8' };

let web;
let base = remote?.replace(/\/$/, '');
if (!base) {
  const headers = pagesHeaders();
  assert.match(headers['Content-Security-Policy'] ?? '', /connect-src 'none'/, '_headers should forbid every fetch');
  // The server's optional live adapters (backend/src/live/) are wired in by the Node entry point
  // only; the in-page server must not even carry them.
  for (const f of readdirSync(dir).filter((x) => /\.(js|html)$/.test(x))) {
    const text = readFileSync(join(dir, f), 'utf8');
    for (const host of ['open-meteo.com', 'frankfurter.dev']) assert.ok(!text.includes(host), `${f} carries the live adapter for ${host}`);
  }
  web = createServer((req, res) => {
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const file = normalize(join(dir, path === '/' ? 'index.html' : path));
    if (!file.startsWith(dir + sep) || !existsSync(file) || !statSync(file).isFile() || file.endsWith(`${sep}_headers`)) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { ...headers, 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file));
  });
  await new Promise((r) => web.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${web.address().port}`;
}

let browser;
let code = 0;
const problems = [];
try {
  browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-mock-keychain', '--password-store=basic'] });
  const page = await browser.newPage(shot ? { viewport: { width: 1200, height: 900 }, deviceScaleFactor: 2 } : { viewport: { width: 1000, height: 1000 } });
  page.setDefaultTimeout(20_000);
  page.on('pageerror', (e) => problems.push(`page error: ${e}`));
  page.on('console', (m) => {
    // A CSP violation is reported as a console error ("Refused to ..."); so is any failed load.
    if (m.type() === 'error') problems.push(`console: ${m.text()}`);
  });
  const external = [];
  page.on('request', (r) => {
    const url = r.url();
    if (!url.startsWith(`${base}/`) && !url.startsWith('data:') && !url.startsWith('blob:')) external.push(url);
  });
  page.on('websocket', (ws) => external.push(ws.url()));
  // The dataset is an index plus one chunk per country; the page must get them from its own folder (module
  // scripts, so the CSP needs no connect-src), the index at start and a chunk only for the cities a request needs.
  let datasetRequests = 0;
  const chunkRequests = [];
  page.on('request', (r) => {
    if (r.url() === `${base}/dataset-index.js`) datasetRequests++;
    const m = r.url().match(/^.*\/chunks\/([a-z]+)\.js\?v=[0-9a-f]+$/);
    if (m && r.url().startsWith(`${base}/`)) chunkRequests.push(m[1]);
  });

  const res = await page.goto(`${base}/`);
  assert.equal(res.status(), 200);
  if (remote) {
    const csp = res.headers()['content-security-policy'] ?? '';
    assert.match(csp, /connect-src 'none'/, `the deployed site should send the CSP from _headers, got "${csp}"`);
  }
  await page.waitForFunction(() => window.host && window.HOST_SERVER);
  await page.evaluate(() => window.host.ready);
  const tools = await page.evaluate(async () => (await window.HOST_SERVER.listTools()).tools.map((t) => t.name).sort());
  assert.deepEqual(tools, ['best_months', 'budget_breakdown', 'check_trip', 'collection', 'compare_destinations', 'compare_trips', 'day_plan', 'day_trips', 'explore_destinations', 'export_trip', 'find_sight', 'fit_budget', 'get_destination', 'import_trip', 'nearby_sights', 'optimize_order', 'packing_list', 'phrasebook', 'plan_gaps', 'plan_trip', 'rail_options', 'split_costs', 'starter_itineraries', 'suggest_trip', 'walking_tour']);
  // The phrasebook table rides inside host.js: the tool answers in the page with no extra request.
  const phrases = await page.evaluate(() => window.HOST_CALL({ name: 'phrasebook', arguments: { destination: 'Kyoto' } }));
  assert.equal(phrases.isError, undefined, JSON.stringify(phrases).slice(0, 200));
  assert.equal(phrases.structuredContent.languages[0].code, 'ja');
  assert.equal(phrases.structuredContent.languages[0].phrases.length, 13);
  // The starter itineraries table is bundled too: nine starters, every city resolved from the index.
  const starters = await page.evaluate(() => window.HOST_CALL({ name: 'starter_itineraries', arguments: {} }));
  assert.equal(starters.isError, undefined, JSON.stringify(starters).slice(0, 200));
  assert.equal(starters.structuredContent.itineraries.length, 9);
  assert.deepEqual(starters.structuredContent.itineraries[0].plan, { destinations: ['Tokyo', 'Kyoto', 'Osaka'], days: 8 });
  assert.equal(datasetRequests, 1, 'the page should load dataset-index.js once, from its own folder');
  // Cloudflare Pages answers /view.html with a 308 to /view (its pretty URLs), so match either.
  const view = page.frames().find((f) => f.parentFrame() === page.mainFrame() && /\/view(\.html)?$/.test(new URL(f.url()).pathname));
  assert.ok(view, `the view iframe should load view.html, frames: ${page.frames().map((f) => f.url()).join(', ')}`);
  // A host runs the view in a sandbox with its own (opaque) origin, as MCP Apps hosts do: the view
  // must not reach the host page's DOM or storage. People fork this page as a reference host.
  const sandbox = await page.evaluate(() => document.getElementById('view').getAttribute('sandbox'));
  assert.ok(sandbox !== null && !/allow-same-origin/.test(sandbox), `the view iframe should be sandboxed without allow-same-origin, got ${sandbox}`);
  assert.equal(await view.evaluate(() => window.origin), 'null', 'the sandboxed view should have an opaque origin');
  const h1 = () => view.evaluate(() => document.querySelector('h1')?.textContent ?? '');
  const notBusy = () => view.waitForFunction(() => !document.getElementById('app').classList.contains('busy'));
  const titled = (re) => view.waitForFunction((src) => new RegExp(src).test(document.querySelector('h1')?.textContent ?? ''), re.source);

  // The starter trip from the form, planned by the in-page server on load.
  await titled(/^8 days: Tokyo/);
  await page.waitForFunction(() => /2831 of 2843 sights/.test(document.getElementById('model-text').textContent));
  const meta = await page.textContent('#model-meta');
  assert.match(meta, /^plan_trip: text [\d.]+ kB, structuredContent [\d.]+ kB/);
  console.log(`starter trip: "${await h1()}"; model panel: ${meta}`);
  // Only the starter trip's chunk was fetched (once, though the page preloads it and the server imports it); the other countries' were not.
  assert.deepEqual(chunkRequests, ['jp'], `the starter trip should load only the Japan chunk, got ${chunkRequests.join(', ')}`);
  const chunkState = await page.evaluate(() => window.HOST_SERVER.chunks());
  assert.deepEqual(chunkState.loaded, ['jp']);
  assert.ok(chunkState.all.length >= 10, 'the index should know the other chunks');

  // A switch inside the view: the view calls the server through the host, re-renders, tells the model.
  await notBusy();
  const before = await view.textContent('.budget .total');
  await view.locator('.seg button', { hasText: 'Luxury' }).click();
  await view.waitForFunction(() => document.querySelector('.seg button.on')?.textContent?.startsWith('Luxury'));
  await page.waitForFunction(() => window.host.contexts.length >= 1);
  await notBusy();
  const after = await view.textContent('.budget .total');
  assert.notEqual(after, before, 'the total should follow the tier');
  const calls = await page.evaluate(() => window.host.calls.map((c) => [c.name, c.arguments.style]));
  assert.deepEqual(calls.at(-1), ['plan_trip', 'luxury']);
  await page.waitForFunction(() => /luxury/.test(document.getElementById('context-text').textContent));
  console.log(`view re-plan: ${before} -> ${after}, model context updated`);

  // The presets.
  for (const [id, re] of [['rail', /Madrid/], ['october', /Lisbon/], ['japan', /^8 days: Tokyo/]]) {
    await page.click(`#${id}`);
    await titled(re);
    await page.waitForFunction(() => document.getElementById('status').textContent === '' && document.getElementById('days').value !== '');
    console.log(`preset ${id}: "${await h1()}"`);
  }
  // The rail preset asked for trains: its legs say so in the text the model gets.
  await page.click('#rail');
  await titled(/Madrid/);
  await page.waitForFunction(() => /\[train from/.test(document.getElementById('model-text').textContent));

  // Explore, then a trip typed by the visitor (with a typo the resolver forgives).
  await page.click('#explore');
  await view.waitForFunction(() => document.querySelector('h1')?.textContent === 'Where to go');
  const cards = await view.locator('button.cta').count();
  assert.ok(cards >= 3, `explore should list destinations, got ${cards}`);
  await page.fill('#dest', 'Lisbn, Porto');
  await page.fill('#days', '5');
  await page.fill('#int', 'history');
  await page.click('button[type=submit]');
  await titled(/^5 days\b.*Lisbon/);
  console.log(`explore: ${cards} cards; typed trip: "${await h1()}"; chunks fetched in all: ${[...new Set(chunkRequests)].sort().join(' ')}`);
  assert.equal(new Set(chunkRequests).size, chunkRequests.length, `no chunk should be fetched twice, got ${chunkRequests.join(', ')}`);

  // Suggest: where should I go? Cards render with their reason, cost, budget fit and sights; a
  // card's Plan this trip button plans that destination with the request's days, party and budget;
  // a refused call says so in the toast and leaves the list on screen.
  {
    await page.fill('#start', '2027-04-05');
    await page.fill('#days', '7');
    await page.fill('#trav', '2');
    await page.fill('#budget', '2500');
    await page.fill('#int', 'food');
    await page.click('#suggest');
    await titled(/^Where to go in April$/);
    await notBusy();
    const suggestCards = view.locator('section.day[id^="s-"]');
    const count = await suggestCards.count();
    assert.ok(count >= 1, `suggest should list destinations, got ${count}`);
    const firstCard = suggestCards.first();
    const heading = (await firstCard.locator('h2').textContent()) ?? '';
    const destId = ((await firstCard.getAttribute('id')) ?? '').replace(/^s-/, '');
    const destName = heading.split(',')[0].trim();
    const cardText = (await firstCard.textContent()) ?? '';
    assert.ok(destName && heading.includes(','), `a card names the destination and its country: "${heading}"`);
    assert.match(cardText, /Estimated \$[\d,]+ for 7 days for 2 travellers at mid tier/);
    assert.match(cardText, /(Within budget|Over budget)/, 'a budget fit is shown when a budget was given');
    assert.match(cardText, /Top sights: /);
    const cta = firstCard.locator('button.cta');
    assert.equal(((await cta.textContent()) ?? '').trim(), 'Plan this trip');
    const ctaLabel = (await cta.getAttribute('aria-label')) ?? '';
    assert.equal(ctaLabel, `Plan this trip: 7 days in ${destName}`);
    // Refused by the chat app: the toast says so, asks for the trip in words, and the list stays.
    await page.evaluate(() => { window.HOST_REFUSE_CALLS = 'Tool "{name}" is not permitted for this session'; });
    const refusalToast = () => view.waitForFunction(() => /did not let this view call TripCanvas/.test(document.querySelector('.toast.show')?.textContent ?? ''), null, { timeout: 30_000 });
    await cta.click();
    try {
      await refusalToast();
    } catch {
      // On a loaded CI runner the first click can land before the card is ready to react. HOST_REFUSE_CALLS is
      // still set, so a second click cannot reach the server; the list and the state are the same either way.
      await cta.click();
      await refusalToast();
    }
    const refusedToast = (await view.textContent('.toast')) ?? '';
    assert.ok(refusedToast.includes(`Ask in the chat instead, for example "plan 7 days in ${destName}"`), `refusal asks in words: ${refusedToast}`);
    await notBusy();
    assert.equal(await h1(), 'Where to go in April', 'the suggest list stays after a refused call');
    await page.evaluate(() => { window.HOST_REFUSE_CALLS = undefined; });
    // Then the real plan: the destination, for the same days, party, month, interests and budget.
    await cta.click();
    await titled(new RegExp(`^7 days in ${destName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`));
    await notBusy();
    const planned = await page.evaluate(() => window.host.calls.at(-1));
    assert.equal(planned.name, 'plan_trip');
    assert.deepEqual(planned.arguments.destinations, [destId]);
    assert.equal(planned.arguments.days, 7);
    assert.equal(planned.arguments.travellers, 2);
    assert.equal(planned.arguments.month, 4);
    assert.equal(planned.arguments.style, 'mid');
    assert.equal(planned.arguments.budgetUSD, 2500);
    assert.ok(planned.arguments.interests.includes('food'), `interests carried over: ${JSON.stringify(planned.arguments.interests)}`);
    await page.waitForFunction(() => /adjusted the plan/.test(document.getElementById('context-text').textContent));
    assert.equal(new Set(chunkRequests).size, chunkRequests.length, `no chunk should be fetched twice after suggest, got ${chunkRequests.join(', ')}`);
    console.log(`suggest: ${count} cards; "${ctaLabel}" refused -> list stays; planned "${await h1()}" from card ${destId}`);
  }

  // Compare: two trips side by side. The #compare button asks for the form's trip (A) and the same
  // cities two days fewer on the budget tier (B); the view draws the comparison table (both sides,
  // the three tiers, travel hours, best months, must-see sights) with the differences highlighted,
  // and a malformed comparison sent by the host is ignored (toast, table stays).
  {
    await page.fill('#dest', 'Tokyo, Kyoto');
    await page.fill('#start', '2027-04-05');
    await page.fill('#days', '7');
    await page.fill('#trav', '2');
    await page.fill('#budget', '4000');
    await page.fill('#int', 'food');
    await page.click('#compare');
    await titled(/^Trip comparison$/);
    await notBusy();
    // What the model sees: the compare_trips table of the request the button composed.
    await page.waitForFunction(() => /^compare_trips: text [\d.]+ kB, structuredContent [\d.]+ kB/.test(document.getElementById('model-meta').textContent));
    const compareText = await page.textContent('#model-text');
    assert.match(compareText, /^Trip comparison \(A = 7 days in Tokyo & Kyoto; B = 5 days in Tokyo & Kyoto\)\. Differences are A minus B\./);
    const compareTable = view.locator('table.cmp-table');
    assert.equal(await compareTable.count(), 1, 'the comparison table renders');
    const row = (key) => view.locator(`table.cmp-table tr[data-row="${key}"]`);
    const cell = async (key, cls) => ((await row(key).locator(`td.${cls}`).textContent()) ?? '').replace(/\s*Lower\s*$/, '').replace(/\s+/g, ' ').trim();
    const cols = await compareTable.locator('thead th').allTextContents();
    assert.deepEqual(cols.map((c) => c.trim()), ['Measure', 'Trip A', 'Trip B', 'A minus B']);
    assert.equal(await cell('cities', 'cmp-a'), 'Tokyo, Kyoto', 'Trip A names its cities');
    assert.equal(await cell('cities', 'cmp-b'), 'Tokyo, Kyoto', 'Trip B names its cities');
    assert.equal(await cell('days', 'cmp-a'), '7');
    assert.equal(await cell('days', 'cmp-b'), '5');
    assert.equal(await cell('days', 'cmp-diff'), '+2', 'the day difference is A minus B');
    assert.equal(await row('days').locator('td.cmp-diff.cmp-different').count(), 1);
    for (const key of ['budget-total', 'budget-per-person', 'mid-total', 'mid-per-person', 'luxury-total', 'luxury-per-person']) {
      for (const side of ['cmp-a', 'cmp-b', 'cmp-diff']) assert.match(await cell(key, side), /^[+-]?\$[\d,]+/, `${key} ${side} shows a dollar figure`);
    }
    const midA = await cell('mid-total', 'cmp-a');
    const midB = await cell('mid-total', 'cmp-b');
    assert.notEqual(midA, midB, 'the two mid totals differ');
    const midDiff = await cell('mid-total', 'cmp-diff');
    const cheaper = (v) => Number(v.replace(/[$,]/g, ''));
    assert.equal(midDiff, cheaper(midA) < cheaper(midB) ? `-$${(cheaper(midB) - cheaper(midA)).toLocaleString('en-US')}` : `+$${(cheaper(midA) - cheaper(midB)).toLocaleString('en-US')}`);
    assert.equal(await row('mid-total').locator('td.cmp-lower .cmp-tag').textContent(), 'Lower', 'the cheaper side is tagged Lower');
    assert.equal(await row('mid-total').locator('td.cmp-lower').count(), 1);
    assert.match(await cell('travel', 'cmp-a'), /^\d+(\.\d+)? h/, 'travel hours are shown');
    assert.match(await cell('best-months', 'cmp-a'), /^Tokyo: /);
    assert.match(await cell('best-months', 'cmp-b'), /^Tokyo: /);
    assert.equal(await cell('must-see', 'cmp-a'), 'None requested');
    assert.equal(await cell('must-see', 'cmp-b'), 'None requested');
    const verdicts = await view.locator('ul.cmp-verdicts li').allTextContents();
    assert.equal(verdicts.length, 5, 'five headline differences');
    assert.ok(verdicts.some((v) => /^Cheaper per person per day \(mid tier\): /.test(v)) && verdicts.some((v) => /^Cheaper in total \(mid tier\): /.test(v)));
    // A malformed comparison from the host is ignored: the toast says so and the table stays.
    await page.evaluate(() => window.host.result({ kind: 'comparison', a: { title: 'Broken' }, b: null, differences: {} }));
    await view.waitForFunction(() => /could not be shown/.test(document.querySelector('.toast.show')?.textContent ?? ''));
    await notBusy();
    assert.equal(await h1(), 'Trip comparison', 'the table stays after a malformed comparison');
    assert.equal(await view.locator('table.cmp-table tr[data-row]').count(), 13, 'all rows are still there');
    console.log(`compare: mid total ${midA} vs ${midB} (${midDiff}); cheaper per day and total shown; malformed comparison ignored`);
  }

  // A request the schema refuses comes back as an error the page and the view both show.
  // (The form splits on commas, so this is one 201-character city name: the per-name limit.)
  await page.fill('#dest', 'x'.repeat(201));
  await page.click('button[type=submit]');
  await page.waitForFunction(() => /destinations\.0: at most 200 characters/.test(document.getElementById('model-text').textContent));
  await page.waitForFunction(() => /error/.test(document.getElementById('status').textContent));
  assert.match(await page.textContent('#model-meta'), /^plan_trip \(error\): /);
  console.log('oversized input: refused by the schema, shown as an error');

  // The demo page's own markup (the view is scanned by npm run a11y): axe-core, light and dark.
  for (const scheme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.click('#model summary');
    await page.addScriptTag({ path: join(root, 'node_modules', 'axe-core', 'axe.min.js') });
    const found = await page.evaluate(async () =>
      (await window.axe.run({ include: [['main']], exclude: [['iframe']] }, { runOnly: ['wcag2a', 'wcag2aa', 'best-practice'] })).violations.map(
        (v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
      ),
    );
    await page.click('#model summary');
    assert.deepEqual(found, [], `axe on the demo page (${scheme}): ${found.join('; ')}`);
  }
  await page.emulateMedia({ colorScheme: 'light' });
  console.log('demo page: axe-core, no violations in light or dark');

  // Phones: every control in the page and in the view is a 44 px touch target (links inside a
  // sentence are exempt, WCAG 2.5.8), the globe canvas has a role and a name, and no button's
  // accessible name leaves out its visible text (WCAG 2.5.3, axe label-content-name-mismatch).
  const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  phone.setDefaultTimeout(20_000);
  await phone.goto(`${base}/`);
  await phone.waitForFunction(() => window.host && window.HOST_SERVER);
  const phoneView = () => phone.frames().find((f) => f.parentFrame() === phone.mainFrame() && /\/view(\.html)?$/.test(new URL(f.url()).pathname));
  await phone.waitForFunction(() => document.getElementById('view'));
  let pv;
  for (let i = 0; i < 100 && !pv; i++) { pv = phoneView(); if (!pv) await phone.waitForTimeout(100); }
  await pv.waitForFunction(() => /^8 days: Tokyo/.test(document.querySelector('h1')?.textContent ?? ''));
  await pv.waitForFunction(() => !document.getElementById('app').classList.contains('busy'));
  const smallTargets = () => {
    const out = [];
    for (const el of document.querySelectorAll('a[href], button, input, select, textarea, summary, [role=button], [tabindex]:not([tabindex="-1"])')) {
      const r = el.getBoundingClientRect();
      const st = getComputedStyle(el);
      if (r.width === 0 || r.height === 0 || st.visibility === 'hidden' || el.closest('[hidden]')) continue;
      if (el.tagName === 'A' && st.display === 'inline') continue;
      if (el.tagName === 'INPUT' && el.type === 'file') continue;
      if (el.tagName === 'CANVAS') continue;
      if (r.width < 44 || r.height < 44) out.push(`${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''} "${(el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 24)}" ${Math.round(r.width)}x${Math.round(r.height)}`);
    }
    return out;
  };
  const smallPage = await phone.evaluate(smallTargets);
  const smallView = await pv.evaluate(smallTargets);
  assert.deepEqual([...smallPage, ...smallView.map((x) => `view: ${x}`)], [], 'phone (390 px): controls under 44 px');
  const globe = await pv.evaluate(() => { const c = document.querySelector('canvas.globe'); return c && { role: c.getAttribute('role'), name: c.getAttribute('aria-label') ?? '' }; });
  assert.ok(globe && globe.role && globe.name.length > 10, `the globe canvas needs a role and a name, got ${JSON.stringify(globe)}`);
  await pv.evaluate(readFileSync(join(root, 'node_modules', 'axe-core', 'axe.min.js'), 'utf8'));
  const mismatch = await pv.evaluate(async () =>
    (await window.axe.run(document, { runOnly: ['label-content-name-mismatch'] })).violations.flatMap((v) => v.nodes.map((n) => n.target.join(' '))),
  );
  assert.deepEqual(mismatch, [], `buttons whose name leaves out their visible text: ${mismatch.join(', ')}`);
  // Keyboard at 390 px (round 48): focus the first must-see toggle, Enter pins and Space unpins;
  // the star is 44 px, aria-pressed flips, the live region announces it, focus stays on the
  // toggle, the Must-see chip appears and the row still fits the phone without overflow.
  {
    const ppin = pv.locator('button.pin').first();
    const pl = await ppin.getAttribute('aria-label');
    const pname = pl.replace(/^Must-see: /, '');
    await ppin.focus();
    await ppin.press('Enter');
    await pv.waitForFunction((l) => document.querySelector(`button.pin[aria-label="${l}"]`)?.getAttribute('aria-pressed') === 'true', pl);
    await pv.waitForFunction(() => !document.getElementById('app').classList.contains('busy'));
    const after = await pv.evaluate(() => {
      const pin = document.querySelector('button.pin[aria-pressed="true"]');
      const r = pin.getBoundingClientRect();
      return {
        w: Math.round(r.width),
        h: Math.round(r.height),
        sw: document.documentElement.scrollWidth,
        vw: document.documentElement.clientWidth,
        chips: document.querySelectorAll('.panel .chip.must').length,
        status: document.getElementById('move-status').textContent,
        focused: document.activeElement === pin,
      };
    });
    assert.equal(after.w, 44, `the pinned toggle is ${after.w} px wide`);
    assert.equal(after.h, 44, `the pinned toggle is ${after.h} px tall`);
    assert.ok(after.sw <= after.vw, `phone pinned row overflows: ${after.sw} > ${after.vw}`);
    assert.equal(after.chips, 1, 'the Must-see chip fits at 390 px');
    assert.ok(after.focused, 'focus stays on the toggle after Enter');
    assert.ok(after.status.startsWith(`Pinned ${pname} as a must-see`), after.status);
    await pv.locator(`button.pin[aria-label="${pl}"]`).press(' ');
    await pv.waitForFunction((l) => document.querySelector(`button.pin[aria-label="${l}"]`)?.getAttribute('aria-pressed') === 'false', pl);
    await pv.waitForFunction(() => !document.getElementById('app').classList.contains('busy'));
    const off = await pv.evaluate(() => document.getElementById('move-status').textContent);
    assert.ok(off.startsWith(`Unpinned ${pname}; it is no longer a must-see`), off);
    console.log(`phone (390 px) must-see: Enter pin "${pname}" -> "${after.status}" -> Space unpin "${off}"; 44 px, no overflow`);
  }
  await phone.close();
  console.log('phone (390 px): every control at least 44 px, globe canvas named with a role, labels in names');

  // Reordering days and stops is off on the demo as published, and `?reorder=on` turns it on: the
  // page passes it to the view, a move re-plans through the in-page server, the view says where the
  // stop landed and tells the model, and the new controls are 44 px touch targets too.
  assert.equal(await view.locator('.mv, .grip, [data-drag-group]').count(), 0, 'no reorder controls without ?reorder=on');
  const rp = await browser.newPage({ viewport: { width: 390, height: 844 } });
  rp.setDefaultTimeout(20_000);
  rp.on('pageerror', (e) => problems.push(`page error (reorder): ${e}`));
  await rp.goto(`${base}/?reorder=on`);
  await rp.waitForFunction(() => window.host && window.HOST_SERVER);
  let rv;
  for (let i = 0; i < 100 && !rv; i++) {
    rv = rp.frames().find((f) => f.parentFrame() === rp.mainFrame() && /\/view(\.html)?$/.test(new URL(f.url()).pathname));
    if (!rv) await rp.waitForTimeout(100);
  }
  assert.ok(rv, 'the reorder view iframe');
  await rv.waitForFunction(() => /^8 days: Tokyo/.test(document.querySelector('h1')?.textContent ?? ''));
  await rv.waitForFunction(() => !document.getElementById('app').classList.contains('busy'));
  assert.ok((await rv.locator('.mv button').count()) > 0, '?reorder=on should show the reorder controls');
  assert.deepEqual(await rv.evaluate(smallTargets), [], 'reorder controls under 44 px at 390 px');
  const down = rv.locator('.mv button[data-move-stop][data-dir=down]:not([disabled])').first();
  const stopLabel = await down.getAttribute('aria-label');
  const callsBefore = await rp.evaluate(() => window.host.calls.length);
  // The view is a cross-origin frame (out of process in Chrome) and the button sits below the
  // fold. A click sent in the same instant as the scroll that brings it on screen reaches Chrome
  // before the scrolled picture does; Chrome then routes it by the old picture to the host page's
  // <iframe> element and the view never sees it (about 1 run in 3 here at load 25, any layout, the
  // product included). A person clicks what is already drawn: scroll first, let both documents
  // draw a frame, then click. A click the host page still gets is reported as such, not as a
  // 20 s wait for a tool call.
  await down.scrollIntoViewIfNeeded();
  const drawn = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  await rp.evaluate(drawn);
  await rv.evaluate(drawn);
  await rp.evaluate(() => {
    window.missedClick = '';
    document.addEventListener('click', (e) => { if (e.target.id === 'view') window.missedClick = `${e.clientX},${e.clientY}`; }, { capture: true, once: true });
  });
  await down.click();
  await rp.waitForFunction((n) => window.host.calls.length > n || window.missedClick, callsBefore);
  const missed = await rp.evaluate(() => window.missedClick);
  assert.equal(missed, '', `the click on "${stopLabel}" reached the host page's <iframe> at ${missed}, not the view`);
  await rv.waitForFunction(() => /^Moved /.test(document.querySelector('#move-status')?.textContent ?? ''));
  const order = await rp.evaluate(() => window.host.calls.at(-1).arguments.order);
  assert.ok(Array.isArray(order) && order.length === 1, `the move should send an order, got ${JSON.stringify(order)}`);
  await rp.waitForFunction(() => /request\.order/.test(document.getElementById('context-text').textContent));
  const said = await rv.evaluate(() => document.querySelector('#move-status').textContent);
  await rp.close();
  console.log(`reorder: off by default; ?reorder=on: "${stopLabel}" -> "${said}", model told, controls 44 px`);

  // Pinning a stop as must-see works in the static demo too: the in-page server re-plans with
  // mustSee, flags the stop, the view announces it and tells the model; unpinning takes it back.
  {
    const pp = await browser.newPage({ viewport: { width: 1100, height: 900 } });
    pp.setDefaultTimeout(20_000);
    pp.on('pageerror', (e) => problems.push(`page error (pin): ${e}`));
    await pp.goto(`${base}/`);
    await pp.waitForFunction(() => window.host && window.HOST_SERVER);
    let pv2;
    for (let i = 0; i < 100 && !pv2; i++) {
      pv2 = pp.frames().find((f) => f.parentFrame() === pp.mainFrame() && /\/view(\.html)?$/.test(new URL(f.url()).pathname));
      if (!pv2) await pp.waitForTimeout(100);
    }
    await pv2.waitForFunction(() => /^8 days: Tokyo/.test(document.querySelector('h1')?.textContent ?? ''));
    await pv2.waitForFunction(() => !document.getElementById('app').classList.contains('busy'));
    // The view is a cross-origin sandboxed frame: a click sent in the same instant as the scroll
    // that brings the button on screen is routed by the old picture to the host page's <iframe>
    // element (see the reorder step). Scroll first, let both documents draw, and click again
    // when the host page got the click: a person clicks what is already drawn.
    const clickInView = async (frame, locator) => {
      await locator.scrollIntoViewIfNeeded();
      const drawn = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      for (let attempt = 0; attempt < 4; attempt++) {
        await pp.evaluate(drawn);
        await frame.evaluate(drawn);
        await pp.evaluate(() => {
          window.missedClick = '';
          document.addEventListener('click', (e) => { if (e.target.id === 'view') window.missedClick = `${e.clientX},${e.clientY}`; }, { capture: true, once: true });
        });
        const n = await pp.evaluate(() => window.host.calls.length);
        await locator.click();
        await pp.waitForFunction((k) => window.host.calls.length > k || window.missedClick, n);
        if (!(await pp.evaluate(() => window.missedClick))) return;
        await pp.waitForTimeout(150);
      }
      throw new Error('the click on the must-see toggle reached the host page\'s <iframe> element, not the view, in 4 tries');
    };
    const pin = pv2.locator('button.pin').first();
    const label = await pin.getAttribute('aria-label');
    const name = label.replace(/^Must-see: /, '');
    const before = await pp.evaluate(() => window.host.calls.length);
    await clickInView(pv2, pin);
    await pp.waitForFunction((n) => window.host.calls.length > n, before);
    await pv2.waitForFunction((l) => document.querySelector(`button.pin[aria-label="${l}"]`)?.getAttribute('aria-pressed') === 'true', label);
    const call = await pp.evaluate(() => window.host.calls.at(-1));
    assert.equal(call.name, 'plan_trip');
    assert.equal(call.arguments.mustSee.length, 1, 'the pin sends mustSee to the in-page server');
    await pv2.waitForFunction(() => /^Pinned .+ as a must-see/.test(document.querySelector('#move-status')?.textContent ?? ''));
    const saidPin = await pv2.evaluate(() => document.querySelector('#move-status').textContent);
    assert.ok(saidPin.startsWith(`Pinned ${name} as a must-see`), saidPin);
    await pp.waitForFunction(() => /request\.mustSee/.test(document.getElementById('context-text').textContent));
    await clickInView(pv2, pv2.locator(`button.pin[aria-label="${label}"]`));
    await pv2.waitForFunction((l) => document.querySelector(`button.pin[aria-label="${l}"]`)?.getAttribute('aria-pressed') === 'false', label);
    const saidUnpin = await pv2.evaluate(() => document.querySelector('#move-status').textContent);
    assert.ok(saidUnpin.startsWith(`Unpinned ${name}; it is no longer a must-see`), saidUnpin);
    await pp.close();
    console.log(`must-see: static demo pin "${name}" -> "${saidPin}" -> unpin -> "${saidUnpin}"`);
  }

  // Saving and reopening a trip works in the static demo: export_trip writes the JSON file in the page,
  // import_trip re-plans it with the same engine, and a file whose request carries `mustSee` must load
  // every data chunk first (the planner resolves must-see sights against every city), not fail with a
  // TypeError inside the in-page server. The import runs as the FIRST call of a fresh page (only the
  // starter trip's Japan chunk loaded), which is the only state that can show a missing preload: on the
  // main page earlier steps have loaded every chunk already. A malformed file is a plain error result.
  {
    const args = { destinations: ['Tokyo'], days: 3, startDate: '2027-04-05', mustSee: ['Senso-ji'] };
    const exported = await page.evaluate((a) => window.HOST_CALL({ name: 'export_trip', arguments: { ...a, format: 'json' } }), args);
    assert.equal(exported.isError, undefined, JSON.stringify(exported).slice(0, 300));
    const file = exported.content[0].text;
    assert.match(file, /"format": "tripcanvas-trip"/);
    const ip = await browser.newPage({ viewport: { width: 1100, height: 900 } });
    ip.setDefaultTimeout(20_000);
    ip.on('pageerror', (e) => problems.push(`page error (import): ${e}`));
    await ip.goto(`${base}/`);
    await ip.waitForFunction(() => window.host && window.HOST_SERVER);
    const imported = await ip.evaluate((text) => window.HOST_CALL({ name: 'import_trip', arguments: { file: text } }), file);
    assert.equal(imported.isError, undefined, JSON.stringify(imported).slice(0, 300));
    const planned = await ip.evaluate((a) => window.HOST_CALL({ name: 'plan_trip', arguments: a }), args);
    assert.equal(planned.isError, undefined, JSON.stringify(planned).slice(0, 300));
    const { imported: read, ...reopened } = imported.structuredContent;
    // The trip file carries the request as given (a must-see by name); plan_trip echoes must-see as
    // resolved sight ids, so compare the request with the file and the trip with plan_trip's.
    const saved = JSON.parse(file);
    assert.deepEqual(read.request, saved.request, 'imported.request is the request the file carries');
    assert.deepEqual(read.summary, saved.summary, 'imported.summary is the summary the file carries');
    assert.deepEqual(reopened, planned.structuredContent, 'the imported trip is the plan_trip trip');
    const pinned = reopened.days.flatMap((d) => d.stops).filter((s) => s.mustSee);
    assert.ok(pinned.length === 1 && /Senso/.test(pinned[0].name), `the must-see survives the round trip, got ${JSON.stringify(pinned)}`);
    assert.match(imported.content[0].text, /^Imported TripCanvas trip file \(tripcanvas-trip v1, checksum verified, \d+ bytes\): 3 days in Tokyo\./);
    const bad = await ip.evaluate(() => window.HOST_CALL({ name: 'import_trip', arguments: { file: '{"format":"tripcanvas-trip"}' } }));
    assert.equal(bad.isError, true, 'a malformed file is refused');
    assert.match(bad.content[0].text, /Missing field in the trip file|not valid JSON/);
    // Through the host, the way a model's tool call reaches an open view: a damaged file is an
    // error that is toasted while the trip on screen stays, then the exported file reopens and
    // the view renders the itinerary and the globe, with the must-see chip; the model panel says
    // what was imported. Nothing extra is requested (the CSP and the request log are checked at
    // the end of the run as for every other step).
    let iv;
    for (let i = 0; i < 100 && !iv; i++) {
      iv = ip.frames().find((f) => f.parentFrame() === ip.mainFrame() && /\/view(\.html)?$/.test(new URL(f.url()).pathname));
      if (!iv) await ip.waitForTimeout(100);
    }
    assert.ok(iv, 'the import page view iframe');
    await iv.waitForFunction(() => /^8 days: Tokyo/.test(document.querySelector('h1')?.textContent ?? ''));
    await iv.waitForFunction(() => !document.getElementById('app').classList.contains('busy'));
    const badShow = await ip.evaluate(() => window.host.show('import_trip', { file: '{"format":"tripcanvas-trip","version":1}' }));
    assert.equal(badShow, true, 'a damaged file is an error result through the host');
    await iv.waitForSelector('.toast.show');
    assert.match(await iv.evaluate(() => document.querySelector('.toast').textContent), /Missing field in the trip file/);
    assert.match(await iv.evaluate(() => document.querySelector('h1')?.textContent ?? ''), /^8 days/, 'a failed import leaves the trip on screen');
    const goodShow = await ip.evaluate((text) => window.host.show('import_trip', { file: text }), file);
    assert.equal(goodShow, false, 'the exported file imports through the host');
    await iv.waitForFunction(() => /^3 days in Tokyo/.test(document.querySelector('h1')?.textContent ?? ''));
    await iv.waitForFunction(() => !document.getElementById('app').classList.contains('busy'));
    assert.equal(await iv.locator('.panel .chip.must').count(), 1, 'the imported must-see shows its chip in the view');
    assert.equal(await iv.locator('canvas.globe').count(), 1, 'the globe renders beside the reopened itinerary');
    assert.deepEqual(await iv.locator('section.day h2.cardtitle').count(), 3, 'the reopened itinerary lists its 3 days (Classic draws the tips as a section.day too)');
    assert.match(await ip.evaluate(() => document.getElementById('model-meta').textContent), /^import_trip: /);
    assert.match(await ip.evaluate(() => document.getElementById('model-text').textContent), /^Imported TripCanvas trip file \(tripcanvas-trip v1, checksum verified, \d+ bytes\): 3 days in Tokyo\./);
    await ip.close();
    console.log(`import_trip: static demo reopened "${reopened.title}" with its must-see; a malformed file refused; through the host the reopened trip rendered (3 days, globe, Must-see chip) and a damaged file toasted the error`);
  }
  // A share link (`plan --share`: view.html#t=<token>): the view file hands the token to this page,
  // the host passes it on in the iframe's address and the view plans that trip instead of the
  // starter trip. The token is Lisbon, 4 days from 2027-05-10 for 3, food (backend/src/share.ts).
  const SHARE_TOKEN = 'AXsiYyI6W1sibGlzYm9uIiwiTGlzYm9uIiw0XV0sInMiOiIyMDI3LTA1LTEwIiwibiI6MywiaSI6WyJmb29kIl0sInIiOjB9y4jNjw';
  const viewFrame = () => page.frames().find((f) => f.parentFrame() === page.mainFrame() && /\/view(\.html)?$/.test(new URL(f.url()).pathname));
  {
    const opened = await page.goto(`${base}/view.html#t=${SHARE_TOKEN}`);
    assert.ok(opened && opened.status() < 400, `view.html#t= should open, got ${opened?.status()}`);
    await page.waitForFunction(() => window.host && window.HOST_SERVER);
    await page.evaluate(() => window.host.ready);
    const sv = viewFrame();
    assert.ok(sv, 'the view iframe should load view.html for a share link');
    await sv.waitForFunction(() => /^4 days in Lisbon$/.test(document.querySelector('h1')?.textContent ?? ''));
    await page.waitForFunction(() => /4 days in Lisbon/.test(document.getElementById('model-text').textContent));
    const sharedCalls = await page.evaluate(() => window.host.calls.map((c) => [c.name, c.arguments]));
    assert.equal(sharedCalls.length, 1, `the view should plan the shared trip once, got ${JSON.stringify(sharedCalls)}`);
    assert.equal(sharedCalls[0][0], 'plan_trip');
    assert.deepEqual(sharedCalls[0][1].destinations, [{ query: 'lisbon', days: 4 }]);
    assert.equal(sharedCalls[0][1].travelers, 3);
    assert.equal(sharedCalls[0][1].startDate, '2027-05-10');
    console.log(`share link: view.html#t=... -> "${await sv.evaluate(() => document.querySelector('h1')?.textContent ?? '')}", planned by the view`);

    // A link that does not decode is ignored: the starter trip renders and nothing is reported.
    // (The page root, not index.html: a hash-only change would not reload the page.)
    await page.goto(`${base}/#t=not-a-valid-token`);
    await page.waitForFunction(() => window.host && window.HOST_SERVER);
    await page.evaluate(() => window.host.ready);
    const bv = viewFrame();
    assert.ok(bv, 'the view iframe should load view.html with a bad share token');
    await bv.waitForFunction(() => /^8 days: Tokyo/.test(document.querySelector('h1')?.textContent ?? ''));
    assert.equal(await page.evaluate(() => window.host.sharedTrip), undefined, 'a bad token is not a shared trip');
    assert.equal(await page.evaluate(() => window.host.calls.length), 0, 'the view asks for nothing on a bad token');
    console.log(`bad share token: ignored, starter trip "${await bv.evaluate(() => document.querySelector('h1')?.textContent ?? '')}"`);
  }

  if (shot) {
    await page.fill('#dest', 'Tokyo, Kyoto, Osaka');
    await page.fill('#int', 'food');
    await page.click('#japan');
    await titled(/^8 days: Tokyo/);
    await notBusy();
    await page.waitForTimeout(2500); // let the globe settle on the trip
    await page.screenshot({ path: shot });
    console.log(`screenshot: ${shot}`);
  }

  assert.deepEqual(external, [], `the demo fetched outside its own folder: ${external.join(', ')}`);
  // The oversized request is meant to fail; anything else in the console is a problem.
  assert.deepEqual(problems, [], problems.join('\n'));
  console.log(`web demo OK (${remote ? base : 'local static copy with its _headers'}): no outside requests, no CSP violations, no page errors`);
} catch (e) {
  code = 1;
  console.error(e);
  if (problems.length) console.error(`page problems:\n${problems.join('\n')}`);
} finally {
  await browser?.close();
  web?.close();
}
process.exit(code);
