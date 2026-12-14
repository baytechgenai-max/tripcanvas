#!/usr/bin/env node
// Renders tricky trips through the real engine into standalone preview pages for a visual check.
// Usage: npm run build && node --import tsx scripts/preview-extremes.mjs [screenshotDir]
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { allDestinations } from '../backend/src/data.ts';
import { planTrip } from '../backend/src/engine/planner.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = resolve(process.argv[2] ?? join(root, '.preview-extremes'));
const html = readFileSync(join(root, 'frontend', 'dist', 'index.html'), 'utf8');
const dests = allDestinations();
const byId = (id) => dests.find((d) => d.id === id);
const ids = dests.map((d) => d.id);

const cases = {
  'world-10': {
    destinations: ['lisbon', 'reykjavik', 'new-york', 'mexico-city', 'cusco', 'rio-de-janeiro', 'cape-town', 'dubai', 'beijing', 'sydney', 'queenstown', 'paris'],
    days: 40,
    optimizeRoute: false,
  },
  'single-city': { destinations: ['kyoto'], days: 5 },
  'antimeridian': { destinations: ['san-francisco', 'tokyo', 'queenstown', 'sydney'], days: 14 },
  'long-route': { destinations: [ids[0], ids[11], ids[23], ids[35], ids[47]], days: 20 },
};

mkdirSync(out, { recursive: true });
const at = html.lastIndexOf('</body>');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  for (const [name, input] of Object.entries(cases)) {
    const trip = planTrip(input);
    const json = JSON.stringify(trip).replace(/</g, '\\u003c');
    const file = join(out, `${name}.html`);
    writeFileSync(file, html.slice(0, at) + `<script>window.addEventListener('load', () => window.tripcanvas.render(${json}));</script>` + html.slice(at));
    const page = await browser.newPage({ viewport: { width: 800, height: 560 }, deviceScaleFactor: 2 });
    await page.goto(`file://${file}`);
    await page.waitForSelector('h1');
    await page.waitForTimeout(1500);
    await page.screenshot({ path: join(out, `${name}.png`) });
    await page.close();
    console.log(`${name}: ${trip.title} (${trip.cities.length} cities, ${trip.totalDays} days)`);
  }
} finally {
  await browser.close();
}
