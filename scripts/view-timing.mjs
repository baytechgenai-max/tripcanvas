#!/usr/bin/env node
// View timings in headless Chrome: first contentful paint of the empty view, the globe's first
// frame, first render of a 40-day / 12-city trip, a live layout switch in each direction, and the
// main-thread time a settled view costs per second: that trip (the globe's marching route), an
// explore list (nothing moves) and the trip under reduced motion (nothing moves either), and the
// empty view spinning its globe while it waits for a first result.
// Pass several builds to compare them; runs alternate between builds (A, B, A, B, ...) so machine
// load hits both alike.
//
// Usage (after `npm run build`):
//   node --import tsx scripts/view-timing.mjs [--runs 7] [build.html ...]
// With no build given it measures frontend/dist/index.html. Prints medians (min-max).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';
import { allDestinations } from '../backend/src/data.ts';
import { planTrip } from '../backend/src/engine/planner.ts';
import { exploreDestinations } from '../backend/src/engine/search.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const ri = args.indexOf('--runs');
const runs = ri >= 0 ? Number(args.splice(ri, 2)[1]) : 7;
const builds = (args.length ? args : [join(root, 'frontend', 'dist', 'index.html')]).map((p) => resolve(p));
const workDir = join(root, '.ui-snapshot', 'timing');
mkdirSync(workDir, { recursive: true });

const world = planTrip({
  destinations: ['Lisbon', 'Reykjavik', 'New York', 'Mexico City', 'Cusco', 'Rio de Janeiro', 'Cape Town', 'Dubai', 'Beijing', 'Sydney', 'Queenstown', 'Paris'],
  days: 40,
  startDate: '2027-02-01',
  optimizeRoute: false,
});
const explore = exploreDestinations({ month: 10, interests: ['food', 'history'], limit: 6 }, allDestinations());
const json = JSON.stringify(world).replace(/</g, '\\u003c');
const exploreJson = JSON.stringify(explore).replace(/</g, '\\u003c');

// One page per build; the trip is handed over by the test, so render time can be measured.
const pages = builds.map((file, i) => {
  const html = readFileSync(file, 'utf8');
  const at = html.lastIndexOf('</body>');
  const out = join(workDir, `build-${i}.html`);
  writeFileSync(out, html.slice(0, at) + `<script>window.__trip = ${json}; window.__explore = ${exploreJson};</script>` + html.slice(at));
  return { label: `${basename(dirname(file))}/${basename(file)}`, url: pathToFileURL(out).href, size: html.length, samples: {} };
});

const nextFrame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));

const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  for (let run = 0; run < runs; run++) {
    for (const p of pages) {
      const context = await browser.newContext({ viewport: { width: 800, height: 900 } });
      // The globe's first frame starts with its first clearRect on any canvas (since loop 5 the
      // land is drawn on an offscreen layer first), measured from the start of navigation.
      await context.addInitScript(() => {
        const clear = CanvasRenderingContext2D.prototype.clearRect;
        CanvasRenderingContext2D.prototype.clearRect = function (...a) {
          if (window.__globeFirst === undefined) window.__globeFirst = performance.now();
          return clear.apply(this, a);
        };
      });
      const page = await context.newPage();
      const cdp = await context.newCDPSession(page);
      await cdp.send('Performance.enable');
      await page.goto(`${p.url}?theme=classic`);
      const m = await page.evaluate(async (nf) => {
        const nextFrame = new Function(`return (${nf})()`);
        const fcp = await new Promise((r) => {
          new PerformanceObserver((list) => {
            const e = list.getEntries().find((x) => x.name === 'first-contentful-paint');
            if (e) r(e.startTime);
          }).observe({ type: 'paint', buffered: true });
          setTimeout(() => r(NaN), 2000);
        });
        const panel = document.querySelector('.panel');
        let t = performance.now();
        window.tripcanvas.render(window.__trip);
        await nextFrame();
        const render = performance.now() - t;
        const pick = (id) => {
          const sel = panel.querySelector('select[aria-label="UI theme"]');
          if (![...sel.options].some((o) => o.value === id)) return false;
          sel.value = id;
          sel.dispatchEvent(new Event('change', { bubbles: true }));
          return true;
        };
        t = performance.now();
        pick('timeline');
        await nextFrame();
        const toTimeline = performance.now() - t;
        t = performance.now();
        const hasCompact = pick('compact');
        await nextFrame();
        const toCompact = hasCompact ? performance.now() - t : NaN;
        t = performance.now();
        pick('classic');
        await nextFrame();
        const toClassic = performance.now() - t;
        return { fcp, globeFirst: window.__globeFirst ?? NaN, render, toTimeline, toCompact, toClassic, days: panel.querySelectorAll('section.day').length };
      }, nextFrame.toString());
      // Let the globe settle, then measure two seconds of main-thread work (ms per second).
      const busy = async () => (await cdp.send('Performance.getMetrics')).metrics.find((x) => x.name === 'TaskDuration').value;
      const settled = async () => {
        await page.waitForTimeout(2500);
        const t0 = await busy();
        await page.waitForTimeout(2000);
        return ((await busy()) - t0) * 500;
      };
      m.settled = await settled();
      await page.evaluate(() => window.tripcanvas.render(window.__explore));
      m.settledExplore = await settled();
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.evaluate(() => window.tripcanvas.render(window.__trip));
      m.settledStill = await settled();
      // Before any result the globe spins while the view waits (a fresh page, motion allowed).
      await page.emulateMedia({ reducedMotion: 'no-preference' });
      await page.goto(`${p.url}?theme=classic`);
      m.waiting = await settled();
      for (const [k, v] of Object.entries(m)) (p.samples[k] ??= []).push(v);
      await context.close();
    }
  }
} finally {
  await browser.close();
}

const stat = (xs) => {
  if (xs.some(Number.isNaN)) return 'n/a (not in this build)';
  const s = [...xs].sort((a, b) => a - b);
  return `${s[Math.floor(s.length / 2)].toFixed(1)} ms (${s[0].toFixed(1)}-${s.at(-1).toFixed(1)})`;
};
for (const p of pages) {
  console.log(`\n${p.label}  ${(p.size / 1000).toFixed(1)} kB, ${runs} runs, ${p.samples.days[0]} cards`);
  console.log(`  empty view FCP        ${stat(p.samples.fcp)}`);
  console.log(`  globe first frame     ${stat(p.samples.globeFirst)}`);
  console.log(`  40-day first render   ${stat(p.samples.render)}`);
  console.log(`  switch -> timeline    ${stat(p.samples.toTimeline)}`);
  console.log(`  switch -> compact     ${stat(p.samples.toCompact)}`);
  console.log(`  switch -> classic     ${stat(p.samples.toClassic)}`);
  console.log(`  settled, main thread  ${stat(p.samples.settled).replace(/ ms/g, ' ms/s')}`);
  console.log(`  settled explore       ${stat(p.samples.settledExplore).replace(/ ms/g, ' ms/s')}`);
  console.log(`  settled, reduced mo.  ${stat(p.samples.settledStill).replace(/ ms/g, ' ms/s')}`);
  console.log(`  waiting (spinning)    ${stat(p.samples.waiting).replace(/ ms/g, ' ms/s')}`);
}
