#!/usr/bin/env node
// Records the README demo clip from the static web demo (npm run web:build), scripted, in headless Chrome.
//   npm run build && npm run web:build
//   node scripts/record-clip.mjs [.web-demo] [/tmp/tripcanvas-clip]
//   sh scripts/cut-clip.sh /tmp/tripcanvas-clip/session.webm docs/screenshots <start> <end>   (printed at the end)
// It serves the folder on 127.0.0.1 (not file://), opens the page in the installed Chrome (channel
// "chrome", headless, throwaway profile) at 1280x720 with Playwright's recordVideo, then: types a
// trip into the form (the form stands in for the AI model), plans it, scrolls to the itinerary and
// switches the budget tier inside the view. Nothing on the real screen is captured.
// Writes <out>/session.webm and <out>/marks.json (seconds into the recording where the clip starts and ends).
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { chromium } from 'playwright-core';

const dir = resolve(process.argv[2] ?? '.web-demo');
const out = resolve(process.argv[3] ?? '/tmp/tripcanvas-clip');
if (!existsSync(join(dir, 'index.html'))) {
  console.error(`No web demo in ${dir}. Run: npm run build && npm run web:build`);
  process.exit(1);
}
mkdirSync(out, { recursive: true });
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.txt': 'text/plain' };
const web = createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const file = normalize(join(dir, path === '/' ? 'index.html' : path));
  if (!file.startsWith(dir + sep) || !existsSync(file) || !statSync(file).isFile()) return void res.writeHead(404).end();
  res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file));
});
await new Promise((r) => web.listen(0, '127.0.0.1', r));

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const context = await browser.newContext({
  viewport: { width: 1280, height: 720 },
  recordVideo: { dir: out, size: { width: 1280, height: 720 } },
  colorScheme: 'light',
});
const page = await context.newPage();
page.setDefaultTimeout(30_000);
const t0 = Date.now();
const now = () => (Date.now() - t0) / 1000;
const view = page.frameLocator('#view');
const notBusy = async () => {
  const frame = page.frames().find((f) => f.parentFrame() === page.mainFrame());
  await frame.waitForFunction(() => !document.getElementById('app').classList.contains('busy'));
};
const scrollTo = async (top) => {
  await page.evaluate((y) => window.scrollTo({ top: y, behavior: 'smooth' }), top);
  await page.waitForTimeout(900);
};

await page.goto(`http://127.0.0.1:${web.address().port}/`);
await view.locator('h1', { hasText: /^8 days: Tokyo/ }).waitFor();
await notBusy();
await page.waitForTimeout(1200); // the starter trip settles on the globe
const start = now();

// "Plan a trip": a new request, as a model would send it.
await page.locator('#dest').fill('');
await page.locator('#dest').pressSequentially('Lisbon, Barcelona, Rome', { delay: 45 });
await page.locator('#days').fill('9');
await page.locator('button[type=submit]').click();
await view.locator('h1', { hasText: /Lisbon/ }).waitFor();
await notBusy();
await page.waitForTimeout(2600); // the globe turns from Japan to Europe and draws the route

// The itinerary and the budget, then a tier switch inside the view (it re-plans through the server).
const viewTop = await page.evaluate(() => document.getElementById('view').getBoundingClientRect().top + window.scrollY);
await scrollTo(viewTop + 150);
await page.waitForTimeout(700);
for (const tier of ['Luxury', 'Budget']) {
  await view.locator('.seg button', { hasText: tier }).click();
  await view.locator('.seg button.on', { hasText: tier }).waitFor();
  await notBusy();
  await page.waitForTimeout(1300);
}
await scrollTo(viewTop + 520); // day by day
await page.waitForTimeout(1300);
const end = now();

writeFileSync(join(out, 'marks.json'), JSON.stringify({ start: +start.toFixed(2), end: +end.toFixed(2) }) + '\n');
const video = page.video();
await page.close();
await video.saveAs(join(out, 'session.webm'));
await video.delete();
await Promise.race([context.close().then(() => browser.close()), new Promise((r) => setTimeout(r, 15_000))]);
web.close();
console.log(`saved ${join(out, 'session.webm')}; clip ${start.toFixed(1)} s to ${end.toFixed(1)} s`);
console.log(`next: sh scripts/cut-clip.sh ${join(out, 'session.webm')} docs/screenshots ${start.toFixed(2)} ${end.toFixed(2)}`);
process.exit(0);
