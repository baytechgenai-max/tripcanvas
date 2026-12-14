#!/usr/bin/env node
// Render-equivalence check for CSS refactors: records, for every element in the panel (and its
// ::before/::after), the full computed style and its box, plus a pixel hash of the panel, in
// every registered layout at phone and tablet width, light and dark. A later run compares the
// current build against that record, using the same frozen trip data, so data edits elsewhere in
// the repo cannot cause a diff.
//
// Usage (after `npm run build`):
//   node --import tsx scripts/ui-snapshot.mjs save    [record.json]   # record the current build
//   node --import tsx scripts/ui-snapshot.mjs compare [record.json]   # fail on any difference
// Options: --html <file> snapshots another build (default frontend/dist/index.html);
//          --themes a,b limits the layouts compared (default: every layout in the record);
//          --skip <text> leaves out elements whose path contains <text> (and the pixel hash);
//          --fixtures-from <record> (save) reuses that record's trip data instead of planning anew,
//          to re-baseline an old record under a new browser.
//   node scripts/ui-snapshot.mjs probe   [record.json]   # rules a layout with no CSS inherits
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';
import { themes } from './themes.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args.splice(i, 2)[1] : undefined;
};
const htmlPath = resolve(opt('--html') ?? join(root, 'frontend', 'dist', 'index.html'));
const onlyThemes = opt('--themes')?.split(',');
const skip = opt('--skip');
const fixturesFrom = opt('--fixtures-from');
const [mode = 'compare', recordArg] = args;
// The current baseline. Records are tied to a browser build (Chrome 159 draws <select> 4 px wider
// than the Chrome that made the retired 12-11 `record.json`) and to the raster path (below).
const DEFAULT_RECORD = join(root, '.ui-snapshot', 'record-2026-12-12-cpu.json');
const recordPath = resolve(recordArg ?? DEFAULT_RECORD);
// Pixels are rasterized on the CPU. On the GPU path (macOS) the same page, same DOM and same
// boxes now and then came out 1-2 levels different in a few dozen anti-aliased rounded-corner
// pixels: 11 of 2880 captures, spread over 10 cases (so about 1 run in 8 failed with no change in
// the build). On the CPU path: 0 of 3240 (logs/2026-12-12-optimize.md, round 2).
const RASTER = 'cpu';
const launchArgs = ['--disable-gpu'];
const workDir = join(root, '.ui-snapshot', 'pages');
mkdirSync(workDir, { recursive: true });

const widths = [320, 768];
const schemes = ['light', 'dark'];

async function freshFixtures() {
  // Imported only when recording, so `compare` never depends on the engine or the dataset.
  const { allDestinations } = await import('../backend/src/data.ts');
  const { planTrip } = await import('../backend/src/engine/planner.ts');
  const { exploreDestinations } = await import('../backend/src/engine/search.ts');
  return {
    trip: planTrip({ destinations: ['Tokyo', 'Kyoto', 'Osaka'], days: 8, startDate: '2027-04-05', interests: ['food'], budgetUSD: 4000 }),
    explore: exploreDestinations({ month: 10, interests: ['food', 'history'], limit: 6 }, allDestinations()),
    world: planTrip({
      destinations: ['Lisbon', 'Reykjavik', 'New York', 'Mexico City', 'Cusco', 'Rio de Janeiro', 'Cape Town', 'Dubai', 'Beijing', 'Sydney', 'Queenstown', 'Paris'],
      days: 40,
      startDate: '2027-02-01',
      optimizeRoute: false,
    }),
  };
}

/** Runs in the page: one entry per element and generated box, styles interned per case. */
function capture() {
  const panel = document.querySelector('.panel');
  const styles = [];
  const index = new Map();
  const intern = (cs) => {
    let s = '';
    for (let i = 0; i < cs.length; i++) s += `${cs[i]}:${cs.getPropertyValue(cs[i])};`;
    let n = index.get(s);
    if (n === undefined) {
      n = styles.length;
      styles.push(s);
      index.set(s, n);
    }
    return n;
  };
  const els = [];
  const walk = (el, path) => {
    const r = el.getBoundingClientRect();
    const box = [r.x, r.y + window.scrollY, r.width, r.height].map((v) => Math.round(v * 100) / 100).join(',');
    els.push([path, box, intern(getComputedStyle(el))]);
    for (const pseudo of ['::before', '::after']) {
      const cs = getComputedStyle(el, pseudo);
      if (cs.content && cs.content !== 'none' && cs.content !== 'normal') els.push([path + pseudo, '', intern(cs)]);
    }
    [...el.children].forEach((c, i) => walk(c, `${path}>${c.tagName.toLowerCase()}${c.className ? `.${String(c.className).trim().replace(/\s+/g, '.')}` : ''}:${i}`));
  };
  walk(panel, 'panel');
  return { styles, els };
}

const browser = await chromium.launch({ channel: 'chrome', headless: true, args: launchArgs });
let failed = false;
if (mode === 'probe') {
  // What would a new layout with no stylesheet inherit? Render each fixture, relabel the panel
  // with a theme id nothing is scoped to, and list every CSS rule that still matches inside it.
  try {
    const record = JSON.parse(readFileSync(recordPath, 'utf8'));
    const html = readFileSync(htmlPath, 'utf8');
    const at = html.lastIndexOf('</body>');
    const page = await browser.newPage({ viewport: { width: 390, height: 900 } });
    const seen = new Set();
    for (const [name, data] of Object.entries(record.fixtures)) {
      const file = join(workDir, `${name}.html`);
      writeFileSync(file, html.slice(0, at) + `<script>window.addEventListener('load', () => window.tripcanvas.render(${JSON.stringify(data).replace(/</g, '\\u003c')}));</script>` + html.slice(at));
      await page.goto(`${pathToFileURL(file).href}?theme=classic`);
      await page.waitForSelector('h1');
      const hits = await page.evaluate(() => {
        const panel = document.querySelector('.panel');
        panel.dataset.themeId = 'unstyled-probe';
        const els = [...panel.querySelectorAll('*')];
        const out = [];
        const visit = (rules) => {
          for (const r of rules) {
            if (r.cssRules && r.media) visit(r.cssRules); // @media: include every condition
            else if (r.selectorText && els.some((el) => el.matches(r.selectorText))) out.push(r.selectorText);
          }
        };
        for (const sheet of document.styleSheets) visit(sheet.cssRules);
        return out;
      });
      hits.forEach((s) => seen.add(s));
    }
    console.log(`Rules that reach the panel of a layout that ships no CSS (${seen.size}):`);
    for (const s of seen) console.log(`  ${s}`);
  } finally {
    await browser.close();
  }
  process.exit(0);
}
try {
  const meta = { browser: browser.version(), raster: RASTER };
  const record = mode === 'save' ? { meta, fixtures: fixturesFrom ? JSON.parse(readFileSync(resolve(fixturesFrom), 'utf8')).fixtures : await freshFixtures(), cases: {} } : JSON.parse(readFileSync(recordPath, 'utf8'));
  // Pixel hashes only mean something against a record rasterized the same way.
  const comparePixels = !skip && record.meta?.raster === RASTER;
  if (mode !== 'save') {
    console.log(`record  ${recordPath}: ${record.meta ? `${record.meta.browser}, ${record.meta.raster} raster` : 'no browser or raster noted (made before 12-12)'}; now ${meta.browser}`);
    if (!skip && !comparePixels) console.log('warning: the record holds GPU pixel hashes, so pixels are NOT compared (boxes and styles are); save a new record');
    if (record.meta && record.meta.browser !== meta.browser) console.log('warning: another browser build made this record; a difference may come from the browser, not the build');
  }
  const html = readFileSync(htmlPath, 'utf8');
  const at = html.lastIndexOf('</body>');
  const ids = mode === 'save' ? themes.map((t) => t.id) : [...new Set(Object.keys(record.cases).map((k) => k.split(' ')[1]))];
  const layoutIds = onlyThemes ?? ids;
  let compared = 0;
  const diffs = [];
  // Every page is written once, before any browser context reads it.
  const files = {};
  for (const [name, data] of Object.entries(record.fixtures)) {
    files[name] = join(workDir, `${name}.html`);
    const json = JSON.stringify(data).replace(/</g, '\\u003c');
    writeFileSync(files[name], html.slice(0, at) + `<script>window.addEventListener('load', () => window.tripcanvas.render(${json}));</script>` + html.slice(at));
  }
  // The four width/scheme combinations render side by side, one browser context each (about twice
  // as fast as one after another); results are then compared and printed in a fixed order.
  const combos = schemes.flatMap((scheme) => widths.map((width) => ({ scheme, width })));
  const shots = await Promise.all(
    combos.map(async ({ scheme, width }) => {
      const context = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: scheme, deviceScaleFactor: 1 });
      const page = await context.newPage();
      const out = [];
      for (const name of Object.keys(record.fixtures)) {
        for (const id of layoutIds) {
          await page.goto(`${pathToFileURL(files[name]).href}?theme=${id}`);
          await page.waitForSelector('h1');
          await page.waitForFunction((t) => document.querySelector('.panel')?.getAttribute('data-theme-id') === t, id, { timeout: 5000 });
          await page.evaluate(() => document.fonts.ready);
          const snap = await page.evaluate(capture);
          snap.pixels = createHash('sha256').update(await page.locator('.panel').screenshot({ animations: 'disabled' })).digest('hex').slice(0, 16);
          out.push({ key: `${name} ${id} ${scheme} ${width}`, snap });
        }
      }
      await context.close();
      return out;
    }),
  );
  for (const { key, snap } of shots.flat()) {
    if (mode === 'save') {
      record.cases[key] = snap;
      console.log(`saved   ${key}: ${snap.els.length} boxes, ${snap.styles.length} distinct styles`);
      continue;
    }
    const want = record.cases[key];
    if (!want) {
      console.log(`skip    ${key}: not in the record`);
      continue;
    }
    compared++;
    const problems = [];
    // --skip leaves out a subtree whose content is expected to change (e.g. label.themepick
    // when a layout is added to the picker). Pixels cover the skipped part too, so they are
    // not compared in that mode.
    if (skip) {
      want.els = want.els.filter(([p]) => !p.includes(skip));
      snap.els = snap.els.filter(([p]) => !p.includes(skip));
    }
    if (want.els.length !== snap.els.length) problems.push(`element count ${want.els.length} -> ${snap.els.length}`);
    const n = Math.min(want.els.length, snap.els.length);
    for (let i = 0; i < n && problems.length < 6; i++) {
      const [pw, bw, sw] = want.els[i];
      const [pg, bg, sg] = snap.els[i];
      if (pw !== pg) {
        problems.push(`structure: ${pw} -> ${pg}`);
        break;
      }
      if (bw !== bg) problems.push(`box ${pg}: ${bw} -> ${bg}`);
      // Custom properties are inputs (a new token is not a visual change); their effect is
      // already compared through the real properties that use them.
      const real = (s) => s.split(';').filter((d) => d && !d.startsWith('--')).join(';');
      const a = real(want.styles[sw]);
      const b = real(snap.styles[sg]);
      if (a !== b) {
        const pa = new Map(a.split(';').filter(Boolean).map((d) => [d.slice(0, d.indexOf(':')), d.slice(d.indexOf(':') + 1)]));
        const pb = new Map(b.split(';').filter(Boolean).map((d) => [d.slice(0, d.indexOf(':')), d.slice(d.indexOf(':') + 1)]));
        const changed = [...new Set([...pa.keys(), ...pb.keys()])].filter((k) => pa.get(k) !== pb.get(k));
        problems.push(`style ${pg}: ${changed.slice(0, 5).map((k) => `${k} ${pa.get(k)} -> ${pb.get(k)}`).join('; ')}`);
      }
    }
    if (comparePixels && want.pixels !== snap.pixels) problems.push(`pixels ${want.pixels} -> ${snap.pixels}`);
    console.log(`${problems.length ? 'DIFF' : 'same'}    ${key}: ${snap.els.length} boxes${problems.length ? `\n          ${problems.join('\n          ')}` : ''}`);
    if (problems.length) diffs.push(key);
  }
  if (mode === 'save') {
    mkdirSync(dirname(recordPath), { recursive: true });
    writeFileSync(recordPath, JSON.stringify(record));
    console.log(`\nRecorded ${Object.keys(record.cases).length} cases to ${recordPath}`);
  } else if (diffs.length) {
    console.error(`\nSNAPSHOT DIFF in ${diffs.length} of ${compared} case(s).`);
    failed = true;
  } else {
    console.log(`\nSNAPSHOT SAME: ${compared} case(s) render identically${comparePixels ? '' : ' (boxes and styles only; pixels not compared)'}.`);
  }
} finally {
  await browser.close();
}
process.exit(failed ? 1 : 0);
