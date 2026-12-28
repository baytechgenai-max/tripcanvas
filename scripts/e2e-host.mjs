#!/usr/bin/env node
// End-to-end test of the view inside a real MCP Apps host bridge, in headless Chrome.
// The view's tool calls go: iframe -> AppBridge -> this runner -> the built MCP server over HTTP.
// Usage: npm run build && node scripts/e2e-host.mjs [screenshot.png] [demo.png]
//   screenshot.png: the test host after the export steps; demo.png: the browser demo (`npm run
//   demo`) with its Japan preset, at 1200 x 900 and 2x, as in docs/screenshots/demo.png.
// TRIPCANVAS_E2E_VIEW=<file.html> runs the same steps against another view build (A/B evidence).
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import { startServer } from './free-port.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const shot = process.argv[2];
const demoShot = process.argv[3];

const bundle = await build({
  entryPoints: [join(root, 'scripts', 'e2e', 'host.ts')],
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  write: false,
  logLevel: 'silent',
});
const hostJs = bundle.outputFiles[0].text;
const viewHtml = readFileSync(process.env.TRIPCANVAS_E2E_VIEW ?? join(root, 'frontend', 'dist', 'index.html'), 'utf8');
const hostHtml =
  '<!doctype html><meta charset="utf-8"><title>TripCanvas test host</title>' +
  '<body style="margin:0;background:#1e1d1b"><iframe id="view" style="width:100%;height:1400px;border:0"></iframe>' +
  '<script type="module" src="/host.js"></script></body>';

// The built server, reading the data snapshot that was bundled with it, on a port the OS picks
// (fixed ports collided when two runs overlapped).
// TRIPCANVAS_LIVE is cleared: this server is the default, offline one (section 10 starts a live one).
const { child: mcp, url: MCP_URL } = await startServer(join(root, 'backend', 'dist', 'index.js'), {
  env: { ...process.env, TRIPCANVAS_LIVE: '', TRIPCANVAS_DATA_DIR: join(root, 'backend', 'assets', 'data', 'destinations') },
});

// Section 10: a stand-in for Open-Meteo and Frankfurter on this machine, and a second built server
// with its live adapters switched on and pointed at it. Nothing in the e2e reaches the internet.
const upstreamLog = [];
const upstream = createServer((req, res) => {
  const u = new URL(req.url, 'http://upstream');
  upstreamLog.push(u.pathname);
  const range = () => {
    const out = [];
    for (let t = Date.parse(`${u.searchParams.get('start_date')}T00:00:00Z`); t <= Date.parse(`${u.searchParams.get('end_date')}T00:00:00Z`); t += 86_400_000) out.push(new Date(t).toISOString().slice(0, 10));
    return out;
  };
  const send = (body) => res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
  if (u.pathname === '/forecast' || u.pathname === '/archive') {
    const time = range();
    send({ daily: { time, temperature_2m_max: time.map(() => 18), temperature_2m_min: time.map(() => 9), precipitation_sum: time.map(() => 0), precipitation_probability_max: time.map(() => 10) } });
  } else if (u.pathname === '/fx') {
    send({ amount: 1, base: 'USD', date: '2026-12-18', rates: { EUR: 0.93, JPY: 150, GBP: 0.79 } });
  } else res.writeHead(404).end();
});
await new Promise((r) => upstream.listen(0, '127.0.0.1', r));
const UP = `http://127.0.0.1:${upstream.address().port}`;
const { child: liveMcp, url: LIVE_URL } = await startServer(join(root, 'backend', 'dist', 'index.js'), {
  env: {
    ...process.env,
    TRIPCANVAS_DATA_DIR: join(root, 'backend', 'assets', 'data', 'destinations'),
    TRIPCANVAS_LIVE: 'weather,fx',
    TRIPCANVAS_OPEN_METEO_FORECAST_URL: `${UP}/forecast`,
    TRIPCANVAS_OPEN_METEO_ARCHIVE_URL: `${UP}/archive`,
    TRIPCANVAS_FRANKFURTER_URL: `${UP}/fx`,
  },
});

let rpcId = 0;
async function mcpCall(params, server = MCP_URL) {
  const res = await fetch(`${server}/mcp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: ++rpcId, method: 'tools/call', params }),
  });
  const text = await res.text();
  const line = text.split('\n').find((l) => l.startsWith('data: '));
  const msg = JSON.parse(line ? line.slice(6) : text);
  if (msg.error) throw new Error(msg.error.message ?? JSON.stringify(msg.error));
  return msg.result;
}

const web = createServer(async (req, res) => {
  try {
    if (req.method === 'POST' && req.url === '/call') {
      let body = '';
      for await (const chunk of req) body += chunk;
      // A host page opened with ?live=on talks to the live server (section 10).
      const live = new URL(req.headers.referer ?? base, base).searchParams.get('live') === 'on';
      const result = await mcpCall(JSON.parse(body), live ? LIVE_URL : MCP_URL);
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(result));
    } else if (req.url.split('?')[0] === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(hostHtml);
    } else if (req.url === '/host.js') {
      res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8' }).end(hostJs);
    } else if (req.url.split('?')[0] === '/view.html') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(viewHtml);
    } else if (req.url === '/favicon.ico') {
      res.writeHead(204).end();
    } else {
      res.writeHead(404).end();
    }
  } catch (e) {
    res.writeHead(500).end(String(e));
  }
});
await new Promise((r) => web.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${web.address().port}`;

let browser;
let code = 0;
/** Page-level errors, kept outside the try so a timeout can report them. */
let pageErrors;
try {
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await browser.newPage({ viewport: { width: 800, height: 1400 } });
  page.setDefaultTimeout(10_000);
  pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(String(e)));
  // The view must be fully offline: anything that is not this test server is a failure.
  const external = [];
  page.on('request', (r) => {
    const url = r.url();
    if (!url.startsWith(base) && !url.startsWith('data:') && !url.startsWith('blob:')) external.push(url);
  });
  page.on('websocket', (ws) => external.push(ws.url()));
  page.on('console', (m) => {
    if (m.type() === 'error') pageErrors.push(m.text());
  });

  // 8. The globe, on the view opened standalone (no host; the test hands it results) with reduced
  //    motion, in every layout: a click picks the pin where it is drawn (Osaka is drawn nudged off
  //    Kyoto; clicks on the outer part of its pin used to pick Kyoto or nothing), N and P step through the cities and announce
  //    them while focus stays on the globe, a jump opens Compact's folded day, keys with Ctrl or
  //    Meta are left to the browser, keyboard focus on an explore card turns the globe to it, and
  //    a settled globe draws no frames.
  //    It needs nothing from the host page, so it runs in its own context alongside steps 0-7
  //    (round 3: e2e 18 -> ~13 s) and reports in its place at the end.
  const globeSection = (async () => {
    const trip = (await mcpCall({ name: 'plan_trip', arguments: { destinations: ['Tokyo', 'Kyoto', 'Osaka'], days: 8, startDate: '2027-04-05' } })).structuredContent;
    const explore = (await mcpCall({ name: 'explore_destinations', arguments: { month: 10, interests: ['food'], limit: 5 } })).structuredContent;
    const ctx = await browser.newContext({ viewport: { width: 800, height: 900 }, reducedMotion: 'reduce' });
    // Count draws on the globe's canvas (its clearRect starts every frame), and animation frames
    // asked for: a settled globe should not even keep a frame loop ticking.
    await ctx.addInitScript(() => {
      window.__draws = 0;
      window.__frames = 0;
      const raf = window.requestAnimationFrame;
      window.requestAnimationFrame = function (cb) {
        window.__frames++;
        return raf.call(window, cb);
      };
      const clear = CanvasRenderingContext2D.prototype.clearRect;
      CanvasRenderingContext2D.prototype.clearRect = function (...a) {
        if (this.canvas.classList?.contains('globe')) window.__draws++;
        return clear.apply(this, a);
      };
    });
    const missed = [];
    const want = (ok, message) => ok || missed.push(message);
    const lines = [];
    try {
      for (const id of ['classic', 'timeline', 'compact']) {
        const sp = await ctx.newPage();
        sp.setDefaultTimeout(10_000);
        sp.on('pageerror', (e) => pageErrors.push(String(e)));
        await sp.goto(`${base}/view.html?theme=${id}`);
        await sp.waitForFunction(() => Boolean(window.tripcanvas));
        await sp.evaluate((t) => window.tripcanvas.render(t), trip);
        await sp.waitForFunction(() => window.tripcanvas.pins().length === 3);
        await sp.waitForTimeout(100);
        // Reduced motion: the globe jumps to the trip, so it is settled at once and stops drawing.
        const [d0, f0] = await sp.evaluate(() => [window.__draws, window.__frames]);
        await sp.waitForTimeout(500);
        const [d1, f1] = await sp.evaluate(() => [window.__draws, window.__frames]);
        const idle = d1 - d0;
        const ticks = f1 - f0;
        want(idle === 0, `${id}: a settled globe under reduced motion should draw nothing, drew ${idle} frames in 500 ms`);
        want(ticks === 0, `${id}: a settled globe should ask for no animation frames, asked for ${ticks} in 500 ms`);

        // Click Osaka where it is drawn, 6 px out from its centre on the side away from Kyoto.
        const pins = await sp.evaluate(() => window.tripcanvas.pins());
        const osaka = pins.find((p) => p.label === 'Osaka');
        const kyoto = pins.find((p) => p.label === 'Kyoto');
        const apart = Math.hypot(osaka.x - kyoto.x, osaka.y - kyoto.y) || 1;
        const at = { x: osaka.x + (6 * (osaka.x - kyoto.x)) / apart, y: osaka.y + (6 * (osaka.y - kyoto.y)) / apart };
        await sp.locator('canvas.globe').click({ position: at });
        await sp.waitForTimeout(100);
        const top = (sel) => sp.evaluate((s) => Math.round(document.querySelector(s)?.getBoundingClientRect().top ?? NaN), sel);
        // Scrolled to: at the top less the theme's scroll-margin-top (Timeline keeps 150 px clear
        // for its sticky header), or as far as the page goes. `atTop` alone for "not scrolled to".
        const place = (sel) =>
          sp.evaluate((s) => {
            const el = document.querySelector(s);
            const t = el?.getBoundingClientRect().top ?? NaN;
            const atTop = Math.abs(t - (parseFloat(getComputedStyle(el).scrollMarginTop) || 0)) <= 2;
            const end = window.scrollY >= document.documentElement.scrollHeight - window.innerHeight - 1;
            return { atTop, shown: atTop || (end && t >= -2) };
          }, sel);
        const shown = async (sel) => (await place(sel)).shown;
        const osakaTop = await top('#city-osaka');
        const kyotoTop = await top('#city-kyoto');
        want((await shown('#city-osaka')) && !(await place('#city-kyoto')).atTop, `${id}: clicking Osaka's pin should scroll to Osaka's first day, it is at ${osakaTop} px (Kyoto at ${kyotoTop} px)`);
        if (id === 'compact') want(await sp.evaluate(() => document.querySelector('#city-osaka details').open), 'compact: a pick should open the folded day');

        // N and P from the keyboard.
        await sp.evaluate(() => window.scrollTo(0, 0));
        const globe = sp.locator('canvas.globe');
        await globe.focus();
        const status = () => sp.evaluate(() => document.querySelector('#app > p.sr-only[role="status"]')?.textContent ?? '');
        await globe.press('n');
        await sp.waitForTimeout(100);
        // After the click, Osaka (3) is picked, so N wraps to Tokyo (1) and P goes back to Osaka.
        const s1 = await status();
        const tokyoTop = await top('#city-tokyo');
        const tokyoShown = await shown('#city-tokyo');
        await globe.press('p');
        await sp.waitForTimeout(100);
        const s2 = await status();
        const stillOnGlobe = await sp.evaluate(() => document.activeElement?.classList.contains('globe'));
        want(s1 === 'Tokyo, city 1 of 3' && tokyoShown, `${id}: N should step to Tokyo and show it, got "${s1}" at ${tokyoTop} px`);
        want(s2 === 'Osaka, city 3 of 3', `${id}: P should step back to Osaka, got "${s2}"`);
        want(stillOnGlobe, `${id}: focus should stay on the globe while stepping`);
        if (id === 'compact') want(await sp.evaluate(() => document.querySelector('#city-tokyo details').open), 'compact: N should open the folded day');

        // Browser shortcuts pass through.
        const passed = await sp.evaluate(() => {
          const c = document.querySelector('canvas.globe');
          return ['-', '=', 'ArrowLeft'].map((key) => {
            const e = new KeyboardEvent('keydown', { key, ctrlKey: key !== 'ArrowLeft', metaKey: key === 'ArrowLeft', bubbles: true, cancelable: true });
            c.dispatchEvent(e);
            return e.defaultPrevented;
          });
        });
        want(passed.every((x) => !x), `${id}: Ctrl/Meta keys on the globe should be left to the browser, prevented: ${JSON.stringify(passed)}`);

        // A right press opens the context menu, and on macOS the menu takes the release, so the
        // globe never sees a pointerup: moving the mouse afterwards, with no button down, must not
        // turn it (it used to follow the bare mouse until the next click).
        const ghost = await sp.evaluate(async () => {
          // On screen, or the globe would not draw either way.
          window.scrollTo(0, 0);
          await new Promise((res) => setTimeout(res, 150));
          const c = document.querySelector('canvas.globe');
          const r = c.getBoundingClientRect();
          const at = { clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, pointerType: 'mouse', pointerId: 1, isPrimary: true, bubbles: true };
          c.dispatchEvent(new PointerEvent('pointerdown', { ...at, button: 2, buttons: 2 }));
          const d0 = window.__draws;
          c.dispatchEvent(new PointerEvent('pointermove', { ...at, clientX: at.clientX + 60, button: -1, buttons: 0 }));
          await new Promise((res) => setTimeout(res, 150));
          return window.__draws - d0;
        });
        want(ghost === 0, `${id}: after a right press, moving the mouse with no button down should not turn the globe, it drew ${ghost} frames`);

        // Explore: keyboard focus on a card turns the globe to its city. Take the city farthest from
        // the centre (or hidden behind the globe) at the start. A pin can sit up to 13 px off its
        // true spot when a neighbour was drawn first (nudge), so that is the tolerance.
        // The globe only draws while it is on screen, so look at it with the page at the top.
        // The mouse is still where it clicked Osaka: park it off the panel, or whichever card the
        // re-render or a scroll puts under it gets a real mouseenter and turns the globe as well.
        await sp.mouse.move(2, 2);
        await sp.evaluate((r) => window.tripcanvas.render(r), explore);
        await sp.evaluate(() => window.scrollTo(0, 0));
        await sp.waitForTimeout(150);
        const offCentre = (name) =>
          sp.evaluate((n) => {
            const c = document.querySelector('canvas.globe').getBoundingClientRect();
            const p = window.tripcanvas.pins().find((x) => x.label === n);
            return p ? Math.round(Math.hypot(p.x - c.width / 2, p.y - c.height / 2)) : Infinity;
          }, name);
        const far = [];
        for (const [i, r] of explore.results.entries()) far.push([await offCentre(r.name), i]);
        const [away, pick] = far.sort((a, b) => b[0] - a[0])[0];
        const name = explore.results[pick].name;
        await sp.locator('button.cta').nth(pick).focus();
        await sp.evaluate(() => window.scrollTo(0, 0));
        // The globe resumes drawing a frame or two after it is back on screen (slower under load).
        await sp
          .waitForFunction(
            (n) => {
              const c = document.querySelector('canvas.globe').getBoundingClientRect();
              const p = window.tripcanvas.pins().find((x) => x.label === n);
              return p && Math.hypot(p.x - c.width / 2, p.y - c.height / 2) <= 13;
            },
            name,
            { timeout: 3000 },
          )
          .catch(() => undefined);
        const centred = await offCentre(name);
        want(away > 13 && centred <= 13, `${id}: focusing ${name}'s card should centre its pin, it went from ${away} to ${centred} px off`);
        lines.push(`${id}: idle ${idle} draws, ${ticks} frames; click Osaka -> #city-osaka at ${osakaTop} px (Kyoto ${kyotoTop}); N -> "${s1}", P -> "${s2}"; Ctrl/Meta passed; right press then bare move: ${ghost} draws; ${name} card focus -> pin ${away === Infinity ? 'hidden' : `${away} px`} -> ${centred} px from centre`);
        await sp.close();
      }

      // 8b. No stale frame when the environment changes under a settled globe (review 2026-12-13):
      //   - the OS colour scheme flips with no host theme: the globe takes the new colours, the
      //     same pixels as a page opened in that scheme (it kept the old ones);
      //   - reduced motion is switched on while the route marches: the route stops at rest. Chrome
      //     does not fire `change` on a MediaQueryList whose `matches` was read after the switch,
      //     and the frame loop reads it every frame, so the globe often missed the event and froze
      //     mid-march. The page here gets a reduced-motion query that flips without an event.
      const still = async (opts) => {
        const c = await browser.newContext({ viewport: { width: 800, height: 900 }, reducedMotion: 'reduce', colorScheme: 'light', ...opts });
        const p = await c.newPage();
        p.on('pageerror', (e) => pageErrors.push(String(e)));
        await p.goto(`${base}/view.html?theme=classic`);
        await p.waitForFunction(() => Boolean(window.tripcanvas));
        await p.evaluate((t) => window.tripcanvas.render(t), trip);
        await p.waitForFunction(() => window.tripcanvas.pins().length === 3);
        await p.waitForTimeout(200);
        return { c, p };
      };
      const pixels = (p) => p.evaluate(() => document.querySelector('canvas.globe').toDataURL());
      {
        const light = await still();
        await light.p.emulateMedia({ colorScheme: 'dark' });
        const dark = await still({ colorScheme: 'dark' });
        const darkPixels = await pixels(dark.p);
        const ok = await light.p.waitForFunction((w) => document.querySelector('canvas.globe').toDataURL() === w, darkPixels, { timeout: 2000 }).then(() => true, () => false);
        want(ok, 'after the colour scheme flips to dark, the globe should draw what a dark page draws');
        await dark.c.close();
        await light.c.close();
        lines.push(`stale frames: colour scheme flip ${ok ? 'redrawn' : 'STALE'}`);
      }
      {
        const c = await browser.newContext({ viewport: { width: 800, height: 900 } });
        await c.addInitScript(() => {
          const real = window.matchMedia.bind(window);
          const fake = { media: '(prefers-reduced-motion: reduce)', matches: false, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} };
          window.matchMedia = (q) => (q === fake.media ? fake : real(q));
          // Flip the setting the way Chrome does to a list that was read meanwhile: no event.
          window.__reduce = () => {
            fake.matches = true;
          };
          window.__offsets = [];
          const stroke = CanvasRenderingContext2D.prototype.stroke;
          CanvasRenderingContext2D.prototype.stroke = function (...a) {
            if (this.canvas.classList?.contains('globe') && this.getLineDash().length) window.__offsets.push(this.lineDashOffset);
            return stroke.apply(this, a);
          };
        });
        const p = await c.newPage();
        p.on('pageerror', (e) => pageErrors.push(String(e)));
        await p.goto(`${base}/view.html?theme=classic`);
        await p.waitForFunction(() => Boolean(window.tripcanvas));
        await p.evaluate((t) => window.tripcanvas.render(t), trip);
        await p.waitForFunction(() => window.__offsets.filter((o) => o !== 0).length >= 2, null, { timeout: 5000 });
        // Settled: the turn and zoom onto the trip are over and only the dashes move (an easing
        // step would jump under reduced motion and draw anyway, hiding the bug).
        for (let i = 0, prev = ''; i < 40; i++) {
          const now = JSON.stringify(await p.evaluate(() => window.tripcanvas.pins()));
          if (now === prev) break;
          prev = now;
          await p.waitForTimeout(250);
        }
        await p.evaluate(() => window.__reduce());
        await p.waitForTimeout(500);
        const [last, after] = await p.evaluate(async () => {
          const n = window.__offsets.length;
          await new Promise((r) => setTimeout(r, 300));
          return [window.__offsets.at(-1), window.__offsets.length - n];
        });
        want(last === 0 && after === 0, `reduced motion switched on: the route should come to rest (dash offset 0) and stop, last offset ${last}, ${after} more frames`);
        lines.push(`stale frames: reduced motion on mid-march -> last dash offset ${last}, ${after} frames after`);
        await c.close();
      }
    } finally {
      await ctx.close();
    }
    assert.deepEqual(missed, [], 'globe interaction');
    return `globe (standalone, reduced motion):\n  ${lines.join('\n  ')}`;
  })();
  // Handled here so a failure in the main flow first does not leave it unhandled; awaited below.
  globeSection.catch(() => undefined);


  await page.goto(`${base}/`);
  await page.waitForFunction(() => Boolean(window.host));
  await page.evaluate(() => window.host.ready);
  console.log('handshake: ui/initialize completed');

  const view = page.frames().find((f) => f.url().endsWith('/view.html'));
  assert.ok(view, 'view iframe not found');
  const notBusy = () => view.waitForFunction(() => !document.getElementById('app').classList.contains('busy'));

  // 0. Before any result the view holds the itinerary's place, then names what the model asked for.
  await view.waitForSelector('.skeleton.live');
  assert.equal(await view.locator('.panel').getAttribute('aria-busy'), 'true', 'the panel should be marked busy while waiting');
  assert.equal(await view.locator('h1').count(), 0, 'the placeholder must not look like a result');
  await page.evaluate(() => window.host.input({ destinations: ['Tokyo', 'Kyoto', 'Osaka'], days: 8 }));
  await view.waitForFunction(() => document.querySelector('.sk-caption')?.textContent === 'Planning 8 days in Tokyo, Kyoto and Osaka…');
  console.log(`placeholder: skeleton + "${await view.textContent('.sk-caption')}"`);

  // 1. The model calls plan_trip; the host pushes input and result into the view.
  await page.evaluate(() =>
    window.host.show('plan_trip', { destinations: ['Tokyo', 'Kyoto', 'Osaka'], days: 8, startDate: '2027-04-05', budgetUSD: 4000 }),
  );
  await view.waitForSelector('h1');
  const title = await view.textContent('h1');
  assert.ok(title.includes('Tokyo'), `unexpected title: ${title}`);
  const dayCards = await view.locator('section.day').count();
  assert.ok(dayCards >= 8, `expected at least 8 day cards, got ${dayCards}`);
  const theme = await view.evaluate(() => document.documentElement.getAttribute('data-theme'));
  assert.equal(await view.locator('.skeleton').count(), 0, 'the placeholder should be gone once the trip renders');
  assert.equal(await view.locator('.panel').getAttribute('aria-busy'), null, 'the panel should no longer be busy');
  // 800 px is wider than the narrow-host limit, so nothing configured means the default layout.
  assert.equal(await view.locator('.panel').getAttribute('data-theme-source'), 'default');
  // The reorder switch is off unless the page asks for it (section 9 turns it on).
  assert.equal(await view.locator('.mv, .grip, [data-drag-group]').count(), 0, 'no reorder controls with the switch off');
  // The live adapters are off by default: no live card, and the offline server reached nothing.
  assert.equal(await view.locator('.livecard').count(), 0, 'no live card from the default server');
  console.log(`plan_trip rendered: "${title}", ${dayCards} cards, host theme applied: ${theme}`);

  // 2. Switching tier in the UI re-plans through the host and updates the model context.
  const before = await view.textContent('.budget .total');
  await view.locator('.seg button', { hasText: 'Luxury' }).click();
  // The switch shows the choice at once; the total follows when the re-plan comes back.
  await page.waitForFunction(() => window.host.calls.length >= 1);
  await notBusy();
  await view.waitForFunction(() => document.querySelector('.seg button.on')?.textContent?.startsWith('Luxury'));
  const after = await view.textContent('.budget .total');
  // The panel was re-rendered; keyboard focus must come back to the control that was used.
  const focusedText = await view.evaluate(() => document.activeElement?.textContent ?? '');
  assert.ok(focusedText.startsWith('Luxury'), `focus should return to the tier button, got "${focusedText}"`);
  assert.notEqual(after, before, 'total should change with the tier');
  let calls = await page.evaluate(() => window.host.calls);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].name, 'plan_trip');
  assert.equal(calls[0].arguments.style, 'luxury');
  await page.waitForFunction(() => window.host.contexts.length >= 1);
  const contexts = await page.evaluate(() => window.host.contexts);
  assert.ok(contexts[0].content[0].text.includes('luxury'), 'model context should mention the new tier');
  console.log(`tier switch: ${before} -> ${after}; model context: ${contexts[0].content[0].text}`);

  // 2b. The globe is keyboard-operable and repaints.
  const canvas = view.locator('canvas.globe');
  await canvas.focus();
  const shotOf = async () => (await canvas.screenshot()).toString('base64');
  const globeBefore = await shotOf();
  await canvas.press('ArrowRight');
  await canvas.press('ArrowRight');
  await view.waitForTimeout(600);
  const globeRotated = await shotOf();
  assert.notEqual(globeRotated, globeBefore, 'arrow keys should rotate the globe');
  await canvas.press('+');
  await view.waitForTimeout(600);
  assert.notEqual(await shotOf(), globeRotated, 'plus should zoom the globe');
  console.log('globe: keyboard rotation and zoom repaint');

  // 3. Removing a stop re-plans with that sight excluded.
  await view.locator('button.x').first().click();
  await page.waitForFunction(() => window.host.calls.length >= 2);
  await notBusy();
  calls = await page.evaluate(() => window.host.calls);
  assert.equal(calls[1].arguments.excludePois.length, 1);
  const gone = calls[1].arguments.excludePois[0];
  console.log(`remove stop: re-planned without ${gone}`);

  // 3a2. The city strip jumps to each city.
  assert.equal(await view.locator('.citystrip button').count(), 3);
  await view.locator('.citystrip button', { hasText: 'Kyoto' }).click();
  await view.waitForTimeout(400);
  console.log(`city strip: ${(await view.locator('.citystrip button').allTextContents()).join(' | ')}`);

  // 3b. Export goes through the server tool and the host's download channel.
  await view.locator('button.ghost', { hasText: 'Markdown' }).click();
  await page.waitForFunction(() => window.host.downloads.length >= 1);
  await view.locator('button.ghost', { hasText: 'Calendar' }).click();
  await page.waitForFunction(() => window.host.downloads.length >= 2);
  const downloads = await page.evaluate(() => window.host.downloads);
  const [md, ics] = downloads.map((d) => d.contents[0].resource);
  assert.ok(md.text.startsWith('# 8 days'), 'markdown export should start with the title');
  assert.ok(md.uri.endsWith('.md'));
  assert.ok(ics.text.startsWith('BEGIN:VCALENDAR'), 'calendar export should be iCalendar');
  assert.equal(ics.mimeType, 'text/calendar');
  assert.ok(!md.text.includes('Senso-ji'), 'the export should reflect the removed stop');
  console.log(`export: ${md.uri} (${md.text.length} chars), ${ics.uri} (${ics.text.split('BEGIN:VEVENT').length - 1} events)`);
  // The spreadsheet and map files go through the same download path, with their own MIME types and extensions.
  const downloadsBefore = downloads.length;
  for (const [label, ext, mime, start] of [
    ['Spreadsheet (.csv)', '.csv', 'text/csv', 'day,date,city,country,start time,end time,sight id,sight name,category,mustSee'],
    ['Printable page (.html)', '.html', 'text/html', '<!doctype html>'],
    ['Map (.kml)', '.kml', 'application/vnd.google-earth.kml+xml', '<?xml'],
    ['Route (.gpx)', '.gpx', 'application/gpx+xml', '<?xml'],
    ['GeoJSON', '.geojson', 'application/geo+json', '{'],
  ]) {
    const n = await page.evaluate(() => window.host.downloads.length);
    await view.locator('button.ghost', { hasText: label }).click();
    await page.waitForFunction((k) => window.host.downloads.length > k, n);
    const file = (await page.evaluate(() => window.host.downloads.at(-1))).contents[0].resource;
    assert.ok(file.uri.endsWith(ext), `${label}: ${file.uri}`);
    assert.equal(file.mimeType, mime);
    assert.ok(file.text.startsWith(start), `${label} should start with ${start}`);
    assert.ok(!file.text.includes('Senso-ji'), `${label} should reflect the removed stop`);
  }
  console.log(`export files: ${downloadsBefore} + 5 files saved (csv, html, kml, gpx, geojson)`);
  // 3b2. Exporting through the tool itself (what the model would call) gives the same document.
  const viaTool = await page.evaluate(() => window.host.show('export_trip', { destinations: ['Kyoto'], days: 2, format: 'markdown' }));
  assert.equal(viaTool, false);
  const mdFrame = await view.textContent('h1');
  assert.ok(await view.locator('section.day').count() >= 2);
  console.log(`export_trip through the model path: view shows "${mdFrame || 'markdown text'}"`);

  // 3a. A removal can be undone from the view, after the exports were checked.
  await view.locator('.actions button', { hasText: 'Undo' }).click();
  await page.waitForFunction(() => window.host.calls.at(-1).arguments.excludePois?.length === 0);
  await notBusy();
  assert.ok((await view.textContent('.panel')).includes('Senso-ji'), 'the removed stop should be back');
  console.log('undo removals: restored the removed stop');

  // 3a3. Pinning a stop as must-see re-plans with mustSee and the server flags its stop; unpinning
  //      takes it back out. The live region says so and the model is told where it is kept.
  {
    const row = (label) => view.locator(`button.pin[aria-label="${label}"]`).locator('xpath=ancestor::li[contains(@class,"stop")]');
    const pin = view.locator('button.pin').first();
    const pinLabel = await pin.getAttribute('aria-label');
    const pinName = pinLabel.replace(/^Must-see: /, '');
    assert.equal(await pin.getAttribute('aria-pressed'), 'false');
    assert.ok(!(await row(pinLabel).textContent()).includes('Must-see'), 'an ordinary stop has no Must-see chip');
    let n0 = await page.evaluate(() => window.host.calls.length);
    await pin.click();
    await page.waitForFunction((k) => window.host.calls.length > k, n0);
    await notBusy();
    const pinCall = (await page.evaluate(() => window.host.calls)).at(-1);
    assert.equal(pinCall.name, 'plan_trip');
    assert.equal(pinCall.arguments.mustSee.length, 1, 'the pin sends the sight id in mustSee');
    await view.waitForFunction((l) => document.querySelector(`button.pin[aria-label="${l}"]`)?.getAttribute('aria-pressed') === 'true', pinLabel);
    assert.ok((await row(pinLabel).textContent()).includes('Must-see'), 'the pinned stop shows the Must-see chip');
    await view.waitForFunction(() => /^Pinned .+ as a must-see/.test(document.getElementById('move-status').textContent));
    const pinnedSaid = await view.evaluate(() => document.getElementById('move-status').textContent);
    assert.ok(pinnedSaid.startsWith(`Pinned ${pinName} as a must-see`), `pin status names the stop: ${pinnedSaid}`);
    await page.waitForFunction((t) => (window.host.contexts.at(-1)?.content?.[0]?.text ?? '').includes(t), pinName);
    const pinCtx = await page.evaluate(() => window.host.contexts.at(-1).content[0].text);
    assert.ok(pinCtx.includes(pinName) && pinCtx.includes('request.mustSee'), `model context should name the pinned sight and mustSee: ${pinCtx}`);
    // Unpin: mustSee is emptied again and the chip goes.
    n0 = await page.evaluate(() => window.host.calls.length);
    await view.locator(`button.pin[aria-label="${pinLabel}"]`).click();
    await page.waitForFunction((k) => window.host.calls.length > k, n0);
    await notBusy();
    const unpinCall = (await page.evaluate(() => window.host.calls)).at(-1);
    assert.deepEqual(unpinCall.arguments.mustSee, [], 'unpinning sends an empty mustSee');
    await view.waitForFunction((l) => document.querySelector(`button.pin[aria-label="${l}"]`)?.getAttribute('aria-pressed') === 'false', pinLabel);
    assert.ok(!(await row(pinLabel).textContent()).includes('Must-see'), 'the chip goes after unpinning');
    await view.waitForFunction(() => /^Unpinned /.test(document.getElementById('move-status').textContent));
    const unpinnedSaid = await view.evaluate(() => document.getElementById('move-status').textContent);
    assert.ok(unpinnedSaid.startsWith(`Unpinned ${pinName}; it is no longer a must-see`), `unpin status: ${unpinnedSaid}`);
    console.log(`must-see: pin "${pinName}" -> "${pinnedSaid}" -> unpin -> "${unpinnedSaid}"`);
  }

  // 3c. Adding a day to the first city re-plans with the new split.
  await view.locator('button.mini', { hasText: '+ day' }).first().click();
  await view.waitForFunction(() => document.querySelector('h1')?.textContent?.startsWith('9 days'));
  await notBusy();
  calls = await page.evaluate(() => window.host.calls);
  const lastPlan = calls.filter((c) => c.name === 'plan_trip').at(-1);
  assert.equal(lastPlan.arguments.destinations[0].days, 4, 'the first city should now have 4 days');
  console.log(`add a day: "${await view.textContent('h1')}"`);

  // 3c2. The whole-trip button adds a day to the last city, with no "days add up" warning.
  const beforeTrip = await view.textContent('h1');
  const priorPlan = (await page.evaluate(() => window.host.calls)).filter((c) => c.name === 'plan_trip').at(-1);
  const lastDays = priorPlan.arguments.destinations.at(-1).days;
  await view.locator('.actions button', { hasText: '+1 day in' }).click();
  await view.waitForFunction(() => /^10 days/.test(document.querySelector('h1')?.textContent ?? ''), null, { timeout: 10_000 });
  await notBusy();
  const tripCalls = (await page.evaluate(() => window.host.calls)).filter((c) => c.name === 'plan_trip');
  const added = tripCalls.at(-1);
  assert.equal(added.arguments.destinations.at(-1).days, lastDays + 1, 'the last city should gain a day');
  assert.ok(!(await view.textContent('.warn')).includes('add up to'), 'no warning about totals');
  console.log(`whole trip: ${beforeTrip} -> ${await view.textContent('h1')}`);

  // 3d. Full screen, when the host offers it, and a refused download.
  await view.locator('button.ghost', { hasText: 'Full screen' }).click();
  await page.waitForFunction(() => window.host.displayRequests.length >= 1);
  await view.waitForFunction(() => document.querySelector('.actions')?.textContent?.includes('Exit full screen'));
  await view.locator('button.ghost', { hasText: 'Exit full screen' }).click();
  await page.waitForFunction(() => window.host.displayRequests.length >= 2);
  const modes = (await page.evaluate(() => window.host.displayRequests)).map((r) => r.mode).join(',');
  assert.equal(modes, 'fullscreen,inline');
  console.log(`full screen: requested ${modes}`);

  // A host can change the display mode on its own too (Esc, its own close button, opening the view
  // full screen): the view follows hostContext.displayMode instead of keeping a stale button and a
  // full-screen layout after the host has gone inline.
  await page.evaluate(() => window.host.setContext({ displayMode: 'fullscreen' }));
  await view.waitForFunction(
    () =>
      document.getElementById('app').classList.contains('fs') &&
      document.querySelector('.panel')?.dataset.fs === 'true' &&
      document.querySelector('.actions')?.textContent?.includes('Exit full screen'),
  );
  await page.evaluate(() => window.host.setContext({ displayMode: 'inline' }));
  await view.waitForFunction(
    () =>
      !document.getElementById('app').classList.contains('fs') &&
      document.querySelector('.panel')?.dataset.fs === 'false' &&
      !document.querySelector('.actions')?.textContent?.includes('Exit full screen'),
  );
  console.log('full screen: follows the host context (host set fullscreen, then inline)');

  await page.evaluate(() => (window.HOST_DENY_DOWNLOAD = true));
  await view.locator('button.ghost', { hasText: 'Markdown' }).click();
  // A previous export may still be showing its own toast, so wait for this text.
  await view.waitForFunction(() => /cancelled/i.test(document.querySelector('.toast')?.textContent ?? ''), null, { timeout: 5000 });
  await page.evaluate(() => (window.HOST_DENY_DOWNLOAD = false));
  console.log('denied download: toast shown');

  if (shot) await page.screenshot({ path: shot });

  // 3e. The train switch asks the server for rail, and the model hears about it.
  const beforeTrain = await page.evaluate(() => window.host.calls.length);
  await view.locator('.seg button', { hasText: 'By train' }).click();
  await page.waitForFunction((n) => window.host.calls.length >= n + 1, beforeTrain);
  await notBusy();
  const trainCall = (await page.evaluate(() => window.host.calls)).at(-1);
  assert.equal(trainCall.name, 'plan_trip');
  assert.equal(trainCall.arguments.travelMode, 'train');
  const trainText = (await page.evaluate(() => window.host.contexts)).at(-1).content[0].text;
  assert.ok(trainText.includes('by train'), `model context should mention the train: ${trainText}`);
  const trainChip = await view.locator('.travel .chip').first().textContent();
  assert.ok(/Train/.test(trainChip), `arrival should show a train, got "${trainChip}"`);
  console.log(`train switch: "${trainChip}"; model context: ${trainText}`);

  // 3f. Layout switching: the same trip renders in either shipped theme.
  const panel = view.locator('.panel');
  await view.waitForFunction(() => document.querySelector('.panel')?.getAttribute('data-theme-id') === 'classic');
  assert.equal(await panel.getAttribute('data-theme-id'), 'classic', 'the default layout should be classic');
  await view.locator('select[aria-label="UI theme"]').selectOption('timeline');
  await view.waitForFunction(() => document.querySelector('.panel')?.getAttribute('data-theme-id') === 'timeline');
  const timelineTitle = await view.textContent('h1');
  assert.ok(timelineTitle.includes('Tokyo'), `unexpected title in the timeline layout: ${timelineTitle}`);
  const timelineDays = await view.locator('section.day').count();
  assert.ok(timelineDays >= 8, `expected at least 8 day cards in the timeline layout, got ${timelineDays}`);
  const timelineChip = await view.locator('.travel .chip').first().textContent();
  assert.ok(/Train/.test(timelineChip), `the timeline arrival should show the train, got "${timelineChip}"`);
  // Compact: one-line days that open on demand, and a re-plan keeps the days that were open.
  await view.locator('select[aria-label="UI theme"]').selectOption('compact');
  await view.waitForFunction(() => document.querySelector('.panel')?.getAttribute('data-theme-id') === 'compact');
  assert.ok((await view.textContent('h1')).includes('Tokyo'), 'compact should show the same trip');
  const compactDays = await view.locator('section.day h2.cardtitle').count();
  assert.ok(compactDays >= 8, `expected at least 8 day cards in the compact layout, got ${compactDays}`);
  assert.deepEqual(await view.locator('details[data-day][open]').evaluateAll((ds) => ds.map((d) => d.dataset.day)), ['1'], 'only day 1 starts open');
  await view.locator('details[data-day="3"] > summary').click();
  const beforeRemove = (await page.evaluate(() => window.host.calls)).length;
  await view.locator('details[data-day="3"] button.x').first().click();
  await page.waitForFunction((n) => window.host.calls.length > n, beforeRemove);
  await notBusy();
  const stillOpen = await view.locator('details[data-day][open]').evaluateAll((ds) => ds.map((d) => d.dataset.day));
  assert.deepEqual(stillOpen, ['1', '3'], `days opened before a re-plan should stay open, got ${stillOpen}`);
  await view.locator('.actions button', { hasText: 'Undo' }).click();
  await page.waitForFunction(() => window.host.calls.at(-1).arguments.excludePois?.length === 0);
  await notBusy();
  await view.locator('select[aria-label="UI theme"]').selectOption('classic');
  await view.waitForFunction(() => document.querySelector('.panel')?.getAttribute('data-theme-id') === 'classic');
  assert.equal(await panel.getAttribute('data-theme-id'), 'classic', 'switching back should restore the classic layout');
  const classicTitle = await view.textContent('h1');
  assert.ok(classicTitle.includes('Tokyo'), `unexpected title after switching back: ${classicTitle}`);
  console.log(`layout switch: classic -> timeline (${timelineDays} cards, "${timelineChip}") -> compact (${compactDays} days, open days kept across a re-plan) -> classic`);

  // 3g. Keyboard flow in every layout: each control is used with Enter or Space only, and after
  //     every re-render focus must land on the control that was used, or on its stand-in, never on
  //     the document body. Covers the layout picker, tier and pace switches, a "+ day" stepper,
  //     removing a stop and undoing it, the full-screen toggle and the city strip.
  const focused = () =>
    view.evaluate(() => {
      const a = document.activeElement;
      if (!a || a === document.body || !document.querySelector('.panel').contains(a)) return { where: a?.tagName?.toLowerCase() ?? 'none' };
      return {
        where: 'panel',
        tag: a.tagName.toLowerCase(),
        label: a.getAttribute('aria-label') ?? '',
        text: a.textContent.trim(),
        pressed: a.getAttribute('aria-pressed'),
        checked: a.getAttribute('aria-checked'),
        group: a.closest('.seg')?.getAttribute('aria-label') ?? '',
        cls: a.getAttribute('class') ?? '',
        card: a.closest('section.day')?.id ?? '',
      };
    });
  const keyReplan = async (locator, key = 'Enter') => {
    const n = await page.evaluate(() => window.host.calls.length);
    await locator.press(key);
    await page.waitForFunction((k) => window.host.calls.length > k, n);
    await notBusy();
    return focused();
  };
  const keyboard = [];
  const arrowLog = [];
  // Collect every miss across the three layouts, then fail once with the full list.
  const misses = [];
  const check = (ok, message) => ok || misses.push(message);
  for (const id of ['timeline', 'compact', 'classic']) {
    const picker = view.locator('select[aria-label="UI theme"]');
    await picker.focus();
    await picker.selectOption(id);
    await view.waitForFunction((t) => document.querySelector('.panel')?.getAttribute('data-theme-id') === t, id);
    let f = await focused();
    check(f.label === 'UI theme', `${id}: focus should stay on the layout picker after a switch, got ${JSON.stringify(f)}`);

    // Tier: Space on another tier, then Enter back. The labels carry prices that change.
    const tier = (name) => view.locator('.seg[aria-label="Budget tier"] button', { hasText: name });
    const onTier = (await view.locator('.seg[aria-label="Budget tier"] button.on').textContent()).split(' ')[0];
    const otherTier = onTier === 'Budget' ? 'Mid' : 'Budget';
    f = await keyReplan(tier(otherTier), ' ');
    check(f.text?.startsWith(otherTier) && f.checked === 'true', `${id}: focus should stay on the checked tier ${otherTier}, got ${JSON.stringify(f)}`);
    f = await keyReplan(tier(onTier));
    check(f.text?.startsWith(onTier) && f.checked === 'true', `${id}: focus should return with the tier ${onTier}, got ${JSON.stringify(f)}`);

    // Pace.
    const pace = (name) => view.locator('.seg[aria-label="Pace"] button', { hasText: name });
    f = await keyReplan(pace('Packed'));
    check(f.text === 'Packed' && f.checked === 'true', `${id}: focus should stay on Packed, got ${JSON.stringify(f)}`);
    f = await keyReplan(pace('Balanced'));
    check(f.text === 'Balanced', `${id}: focus should stay on Balanced, got ${JSON.stringify(f)}`);

    // Arrow keys inside the tier and pace radio groups: one tab stop per group, arrows move and
    // select (each move re-plans), Home/End jump, and focus survives every re-render.
    for (const [group, names] of [['Budget tier', ['Budget', 'Mid', 'Luxury']], ['Pace', ['Relaxed', 'Balanced', 'Packed']]]) {
      const stops = await view.locator(`.seg[aria-label="${group}"] button[tabindex="0"]`).count();
      const role = await view.locator(`.seg[aria-label="${group}"]`).getAttribute('role');
      check(stops === 1 && role === 'radiogroup', `${id}: ${group} should be a radiogroup with one tab stop, got role ${role} and ${stops}`);
      const start = (await view.locator(`.seg[aria-label="${group}"] button[aria-checked="true"]`).textContent()).split(' ')[0];
      const at = (name) => names.indexOf(name);
      const expectAfter = { ArrowRight: (i) => (i + 1) % 3, ArrowLeft: (i) => (i + 2) % 3, Home: () => 0, End: () => 2 };
      let cur = at(start);
      const seq = [];
      for (const key of cur === 0 ? ['End', 'ArrowRight', 'ArrowLeft', 'Home'] : ['Home', 'ArrowLeft', 'ArrowRight', 'End']) {
        const want = names[expectAfter[key](cur)];
        f = await keyReplan(view.locator(`.seg[aria-label="${group}"] button[aria-checked="true"]`), key);
        check(f.group === group && f.text?.startsWith(want) && f.checked === 'true', `${id}: ${key} in ${group} should check and focus ${want}, got ${JSON.stringify(f)}`);
        cur = at(want);
        seq.push(`${key}->${want}`);
      }
      // Back to where the flow started, so the steps below see the same plan.
      if (names[cur] !== start) await keyReplan(view.locator(`.seg[aria-label="${group}"] button`, { hasText: start }), ' ');
      arrowLog.push(`${id} ${group}: ${seq.join(', ')}`);
    }

    // "+ day" in a city, then back: the stepper keeps focus.
    const more = view.locator('button[aria-label="One more day in Kyoto"]');
    if (id === 'compact') await view.locator('#city-kyoto details > summary').press('Enter');
    f = await keyReplan(more);
    check(f.label === 'One more day in Kyoto', `${id}: focus should stay on "+ day", got ${JSON.stringify(f)}`);
    f = await keyReplan(view.locator('button[aria-label="One day fewer in Kyoto"]'));
    check(f.label === 'One day fewer in Kyoto', `${id}: focus should stay on "− day", got ${JSON.stringify(f)}`);

    // Must-see pin with Enter, then unpin with Space: the toggle keeps its name, so focus stays on
    // it across the re-plan, the live region names the stop and the model is told.
    const pinLbl = await view.locator('button.pin').first().getAttribute('aria-label');
    f = await keyReplan(view.locator('button.pin').first(), 'Enter');
    check(f.where === 'panel' && f.label === pinLbl && f.pressed === 'true', `${id}: after pinning focus should stay on "${pinLbl}" pressed, got ${JSON.stringify(f)}`);
    check(
      (await view.evaluate(() => document.getElementById('move-status').textContent)).startsWith(`Pinned ${pinLbl.replace(/^Must-see: /, '')} as a must-see`),
      `${id}: pinning should be announced in #move-status`,
    );
    f = await keyReplan(view.locator(`button.pin[aria-label="${pinLbl}"]`), ' ');
    check(f.where === 'panel' && f.label === pinLbl && f.pressed === 'false', `${id}: after unpinning focus should stay on "${pinLbl}", got ${JSON.stringify(f)}`);
    check(
      (await view.evaluate(() => document.getElementById('move-status').textContent)).startsWith(`Unpinned ${pinLbl.replace(/^Must-see: /, '')}; it is no longer a must-see`),
      `${id}: unpinning should be announced in #move-status`,
    );

    // Remove a stop: focus moves to the stop that took its place, not to the body.
    const firstX = view.locator('button.x').first();
    const removedLabel = await firstX.getAttribute('aria-label');
    f = await keyReplan(firstX);
    check(f.where === 'panel' && /(^| )x( |$)/.test(f.cls) && f.label !== removedLabel, `${id}: after removing "${removedLabel}" focus should be on another stop's remove button, got ${JSON.stringify(f)}`);
    const afterRemove = f.label;
    // Undo: the button disappears with its own click; focus goes to the button now first in the row.
    f = await keyReplan(view.locator('.actions button', { hasText: 'Undo' }));
    check(f.where === 'panel' && f.tag === 'button' && f.cls === 'ghost', `${id}: after Undo focus should stay in the actions row, got ${JSON.stringify(f)}`);
    const afterUndo = f.text;

    // Full screen and back: the label changes, focus stays on the button.
    const nReq = await page.evaluate(() => window.host.displayRequests.length);
    await view.locator('.actions button', { hasText: 'Full screen' }).press('Enter');
    await page.waitForFunction((k) => window.host.displayRequests.length > k, nReq);
    await view.waitForFunction(() => document.activeElement?.textContent === 'Exit full screen', null, { timeout: 5000 }).catch(() => undefined);
    f = await focused();
    check(f.text === 'Exit full screen', `${id}: focus should stay on the full-screen button, got ${JSON.stringify(f)}`);
    await view.locator('.actions button', { hasText: 'Exit full screen' }).press('Enter');
    await view.waitForFunction(() => document.querySelector('.actions')?.textContent?.includes('Full screen') && !document.querySelector('.actions').textContent.includes('Exit'));

    // City strip: Enter jumps to the city and focus follows to its first day's heading.
    await view.locator('.citystrip button', { hasText: 'Osaka' }).press('Enter');
    await view.waitForFunction(() => document.activeElement?.closest('section.day')?.id === 'city-osaka', null, { timeout: 5000 }).catch(() => undefined);
    f = await focused();
    check(f.card === 'city-osaka' && f.tag === 'h2', `${id}: the city strip should move focus to Osaka's first day, got ${JSON.stringify(f)}`);
    keyboard.push(`${id}: picker, tier, pace, +/- day kept focus; remove -> "${afterRemove}"; undo -> "${afterUndo}"; full screen kept; strip -> ${(f.text ?? f.where).slice(0, 24)}`);
  }
  // A re-plan that fails after an arrow key: the switch goes back to the plan that is really shown,
  // and focus stays in the group.
  {
    const checkedTier = () => view.evaluate(() => document.querySelector('.seg[aria-label="Budget tier"] button[aria-checked="true"]')?.textContent?.split(' ')[0]);
    const was = await checkedTier();
    await page.evaluate(() => (window.HOST_FAIL_CALLS = true));
    const f = await keyReplan(view.locator('.seg[aria-label="Budget tier"] button[aria-checked="true"]'), 'ArrowRight');
    await page.evaluate(() => (window.HOST_FAIL_CALLS = false));
    await view.waitForSelector('.toast.show');
    const now = await checkedTier();
    check(now === was, `after a failed re-plan the tier should go back to ${was}, got ${now}`);
    check(f.group === 'Budget tier', `after a failed re-plan focus should stay in the tier group, got ${JSON.stringify(f)}`);
    arrowLog.push(`failed re-plan: tier back to ${now}, focus on ${f.text?.split(' ')[0]} in ${f.group}`);
  }
  // A layout switch made with the keyboard while a re-plan is held: the panel keeps saying
  // aria-busy until the call lands (a re-render used to clear it early). The hold is 1500 ms so
  // the layout switch still finishes inside it on a busy machine (400 ms timed out under load).
  {
    await page.evaluate(() => (window.HOST_DELAY_MS = 1500));
    const n0 = await page.evaluate(() => window.host.calls.length);
    await view.locator('.seg[aria-label="Budget tier"] button[aria-checked="false"]').first().click();
    await page.waitForFunction((k) => window.host.calls.length > k, n0);
    await view.waitForFunction(() => document.getElementById('app').classList.contains('busy'));
    const other = (await view.locator('.panel').getAttribute('data-theme-id')) === 'timeline' ? 'compact' : 'timeline';
    await view.locator('select[aria-label="UI theme"]').selectOption(other);
    await view.waitForFunction((t) => document.querySelector('.panel')?.dataset.themeId === t, other);
    assert.equal(await view.locator('.panel').getAttribute('aria-busy'), 'true', 'a re-render during a call keeps aria-busy');
    await notBusy();
    await page.evaluate(() => (window.HOST_DELAY_MS = 0));
    console.log(`aria-busy: kept across a layout switch (${other}) while the re-plan was in flight`);
  }
  assert.deepEqual(misses, [], 'keyboard focus was lost or misplaced');
  console.log(`keyboard flow:\n  ${keyboard.join('\n  ')}`);
  console.log(`arrow keys:\n  ${arrowLog.join('\n  ')}`);

  // 3h. Train changes are shown in words in every layout: the train taken (train mode) names its
  //     change, and so does a train offered as the alternative to a flight (auto mode).
  {
    const chipsOf = (sel) => view.locator(sel).allTextContents();
    const seen = [];
    await page.evaluate(() =>
      window.host.show('plan_trip', { destinations: ['Edinburgh', 'Amsterdam', 'Paris', 'Madrid'], days: 10, startDate: '2027-05-03', optimizeRoute: false, travelMode: 'train' }),
    );
    await view.waitForFunction(() => /Edinburgh/.test(document.querySelector('h1')?.textContent ?? ''));
    await notBusy();
    for (const id of ['classic', 'timeline', 'compact']) {
      await view.locator('select[aria-label="UI theme"]').selectOption(id);
      await view.waitForFunction((t) => document.querySelector('.panel')?.getAttribute('data-theme-id') === t, id);
      const chips = await chipsOf('.travel .chip:not(.alt)');
      assert.ok(chips.some((c) => c.startsWith('Train from Edinburgh via London · ')), `${id}: the London change should be shown, got ${JSON.stringify(chips)}`);
      assert.ok(chips.some((c) => c.startsWith('Train from Paris via Barcelona · ')), `${id}: the Barcelona change should be shown, got ${JSON.stringify(chips)}`);
      assert.ok(chips.some((c) => /^Train from Amsterdam · /.test(c)), `${id}: a direct train should name no change, got ${JSON.stringify(chips)}`);
      seen.push(`${id}: "${chips[0]}"`);
    }
    await page.evaluate(() => window.host.show('plan_trip', { destinations: ['Edinburgh', 'Amsterdam'], days: 5, startDate: '2027-05-03' }));
    await view.waitForFunction(() => /Amsterdam/.test(document.querySelector('h1')?.textContent ?? '') && !/Paris/.test(document.querySelector('h1')?.textContent ?? ''));
    await notBusy();
    for (const id of ['compact', 'timeline', 'classic']) {
      await view.locator('select[aria-label="UI theme"]').selectOption(id);
      await view.waitForFunction((t) => document.querySelector('.panel')?.getAttribute('data-theme-id') === t, id);
      const alts = await chipsOf('.travel .chip.alt');
      assert.ok(alts.some((c) => c.startsWith('or Train via London · ')), `${id}: the alternative's change should be shown, got ${JSON.stringify(alts)}`);
      if (id === 'classic') seen.push(`alternative: "${alts[0]}"`);
    }
    console.log(`train changes:\n  ${seen.join('\n  ')}`);
  }

  // 3i. A chat app that refuses the view's calls (DeepSeek Harness with dsh-mcp-apps does by
  //     default). In every layout a tier switch says the chat app refused, that nothing changed and
  //     what to ask for instead, in the toast (a live region); the switch goes back to the tier
  //     that is really planned; a second press made while the first call was held is dropped with
  //     it, not sent. Then a host that does not pass calls on (-32601), an export, an explore
  //     filter and an explore card's plan button.
  {
    const refusedLog = [];
    const tierOn = () => view.evaluate(() => document.querySelector('.seg[aria-label="Budget tier"] button[aria-checked="true"]')?.textContent?.split(' ')[0]);
    const callsNow = () => page.evaluate(() => window.host.calls.length);
    const clearToast = () => view.evaluate(() => (document.querySelector('.toast').textContent = ''));
    const toastSays = async (re) => {
      await view.waitForFunction((src) => new RegExp(src).test(document.querySelector('.toast.show')?.textContent ?? ''), re.source, { timeout: 5000 });
      const role = await view.evaluate(() => document.querySelector('.toast').getAttribute('role'));
      assert.equal(role, 'status', 'the toast is a live region');
      return view.evaluate(() => document.querySelector('.toast').textContent);
    };
    const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const head = 'The chat app did not let this view call TripCanvas, so nothing changed';
    const tail = ", or allow this app's tool calls in the chat app's settings (DeepSeek Harness: allowAppToolCalls: allow).";
    await page.evaluate(() => {
      window.HOST_REFUSE_CALLS = 'Tool "{name}" is not permitted for this session';
      window.HOST_DELAY_MS = 300;
    });
    try {
      for (const id of ['classic', 'timeline', 'compact']) {
        await view.locator('select[aria-label="UI theme"]').selectOption(id);
        await view.waitForFunction((t) => document.querySelector('.panel')?.getAttribute('data-theme-id') === t, id);
        const was = await tierOn();
        const title = await view.textContent('h1');
        const days = await view.locator('section.day h2.cardtitle').allTextContents();
        await clearToast();
        const n0 = await callsNow();
        const target = view.locator('.seg[aria-label="Budget tier"] button[aria-checked="false"]').first();
        const label = (await target.textContent()).trim().split(' ')[0];
        await target.click();
        await page.waitForFunction((n) => window.host.calls.length > n, n0);
        // A second choice while the first is held: it waits, and must be dropped with the refusal.
        assert.ok(await view.evaluate(() => Boolean(document.activeElement?.closest('.seg[aria-label="Budget tier"]'))), `${id}: focus stays in the tier group`);
        await view.evaluate(() => document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })));
        const text = await toastSays(new RegExp(`^${esc(head)} \\(Tool "plan_trip" is not permitted for this session\\)\\. Ask in the chat instead, for example "re-plan with the ${label} tier"${esc(tail)}$`));
        await notBusy();
        await view.waitForTimeout(600);
        assert.equal(await callsNow(), n0 + 1, `${id}: the press made while the refused call was held is dropped, not sent`);
        assert.equal(await tierOn(), was, `${id}: the tier goes back to ${was}`);
        assert.equal(await view.textContent('h1'), title, `${id}: the trip is unchanged`);
        assert.deepEqual(await view.locator('section.day h2.cardtitle').allTextContents(), days, `${id}: the days are unchanged`);
        assert.equal(await view.locator('.panel').getAttribute('aria-busy'), null, `${id}: not busy after the refusal`);
        refusedLog.push(`${id}: ${label} refused, tier back to ${was}, held press dropped`);
        if (id === 'classic') refusedLog.push(`message: ${text}`);
      }
      // The rest in Classic, the layout the steps after this one start from.
      await view.locator('select[aria-label="UI theme"]').selectOption('classic');
      await view.waitForFunction(() => document.querySelector('.panel')?.getAttribute('data-theme-id') === 'classic');
      // A host that does not pass the view's calls on at all: JSON-RPC -32601.
      await page.evaluate(() => {
        window.HOST_REFUSE_CALLS = 'Method not found';
        window.HOST_REFUSE_CODE = -32601;
        window.HOST_DELAY_MS = 0;
      });
      const paceWas = await view.evaluate(() => document.querySelector('.seg[aria-label="Pace"] button[aria-checked="true"]')?.textContent);
      await clearToast();
      const pace = view.locator('.seg[aria-label="Pace"] button[aria-checked="false"]').first();
      const paceLabel = (await pace.textContent()).trim();
      await pace.click();
      await toastSays(new RegExp(`^${esc(head)} \\(Method not found\\)\\. Ask in the chat instead, for example "re-plan at a ${paceLabel} pace"`));
      await notBusy();
      assert.equal(await view.evaluate(() => document.querySelector('.seg[aria-label="Pace"] button[aria-checked="true"]')?.textContent), paceWas, 'the pace goes back');
      refusedLog.push(`-32601: ${paceLabel} pace refused, pace back to ${paceWas}`);
      // An export the chat app refuses.
      await page.evaluate(() => {
        window.HOST_REFUSE_CALLS = 'Tool "{name}" is not permitted for this session';
        window.HOST_REFUSE_CODE = undefined;
      });
      const downloads0 = await page.evaluate(() => window.host.downloads.length);
      await clearToast();
      await view.locator('button.ghost', { hasText: 'Markdown' }).click();
      await toastSays(new RegExp(`^${esc(head)} \\(Tool "export_trip" is not permitted for this session\\)\\. Ask in the chat instead, for example "export the trip as Markdown"${esc(tail)}$`));
      assert.equal(await page.evaluate(() => window.host.downloads.length), downloads0, 'nothing is saved');
      refusedLog.push('export: refused, nothing saved');
      // Explore: a filter and a card's plan button.
      await page.evaluate(() => window.host.show('explore_destinations', { month: 10, interests: ['food'], limit: 5 }));
      await view.waitForFunction(() => document.querySelector('h1')?.textContent === 'Where to go');
      await notBusy();
      const region = view.locator('select[aria-label="Region"]');
      const regionWas = await region.inputValue();
      await clearToast();
      await region.selectOption('europe');
      await toastSays(new RegExp(`Ask in the chat instead, for example "show where to go in Europe in \\S+"`));
      await notBusy();
      assert.equal(await region.inputValue(), regionWas, 'the region filter goes back');
      const cta = view.locator('button.cta').first();
      const ctaLabel = await cta.getAttribute('aria-label');
      await clearToast();
      await cta.click();
      await toastSays(new RegExp(`Ask in the chat instead, for example "${esc(ctaLabel.replace(/^Plan/, 'plan'))}"`));
      await notBusy();
      assert.equal(await view.textContent('h1'), 'Where to go', 'the explore list stays');
      refusedLog.push(`explore: Europe filter refused (back to "${regionWas}"), "${ctaLabel}" refused, list stays`);
    } finally {
      await page.evaluate(() => {
        window.HOST_REFUSE_CALLS = undefined;
        window.HOST_REFUSE_CODE = undefined;
        window.HOST_DELAY_MS = 0;
      });
    }
    console.log(`refused by the chat app:\n  ${refusedLog.join('\n  ')}`);
  }

  // 4. Explore, then plan straight from a card.
  await page.evaluate(() => window.host.show('explore_destinations', { month: 10, interests: ['food'], limit: 5 }));
  await view.waitForFunction(() => document.querySelector('h1')?.textContent === 'Where to go');
  assert.equal(await view.locator('button.cta').count(), 5);
  // 4a2. An interest that matches nothing is explained in the view, not dropped silently.
  await page.evaluate(() => window.host.show('explore_destinations', { interests: ['food', 'quidditch'], limit: 3 }));
  await notBusy();
  await view.waitForFunction(() => [...document.querySelectorAll('ul.warn li')].some((li) => /quidditch/.test(li.textContent ?? '')), null, { timeout: 5000 });
  console.log(`explore note: "${await view.locator('ul.warn li').first().textContent()}"`);
  // Back to the October list for the remaining checks.
  await page.evaluate(() => window.host.show('explore_destinations', { month: 10, interests: ['food'], limit: 5 }));
  await view.waitForFunction(() => document.querySelector('h1')?.textContent === 'Where to go');
  await notBusy();
  // 4b. Filters in the explore view re-query the server.
  await view.locator('select[aria-label="Region"]').selectOption('europe');
  await page.waitForFunction(() => window.host.calls.some((c) => c.name === 'explore_destinations' && c.arguments.region === 'europe'));
  await notBusy();
  await view.locator('button.mini', { hasText: 'history' }).click();
  await page.waitForFunction(() => window.host.calls.some((c) => c.name === 'explore_destinations' && c.arguments.interests?.includes('history')));
  await notBusy();
  assert.equal(await view.locator('button.cta').count(), 5);
  assert.equal(await view.locator('select[aria-label="Region"]').inputValue(), 'europe');
  // 4c. Switching travel style re-prices the cards.
  const midPrice = await view.locator('section.day .chip').first().textContent();
  await view.locator('.filters .seg button', { hasText: 'Budget' }).click();
  await page.waitForFunction(() => window.host.calls.some((c) => c.name === 'explore_destinations' && c.arguments.style === 'budget'));
  await notBusy();
  const budgetPrice = await view.locator('section.day .chip').first().textContent();
  assert.notEqual(budgetPrice, midPrice, 'prices should change with the travel style');
  console.log(`explore style: first card ${midPrice} (mid) -> ${budgetPrice} (budget)`);
  console.log(`explore filters: Europe + history -> ${(await view.locator('section.day h2').allTextContents()).join('; ')}`);
  // With the keyboard: the card's button is gone after the trip renders, so focus starts at its title.
  await view.locator('button.cta').first().press('Enter');
  await view.waitForFunction(() => /days? in /.test(document.querySelector('h1')?.textContent ?? ''));
  await notBusy();
  assert.equal(await view.evaluate(() => document.activeElement?.tagName), 'H1', 'focus should move to the new trip title, not the document body');
  console.log(`explore -> plan: "${await view.textContent('h1')}" (focus on its title)`);

  // 4d. Explore in every layout, with the keyboard only. Calls are held in flight (HOST_DELAY_MS)
  //     so a second arrow press arrives while the first request is pending: the view must end on
  //     the second choice (it used to drop it and fall back to the first). Then an interest chip
  //     keeps focus and its new state, and a card's plan button plans that city, where two quick
  //     arrow presses in the tier switch land the same way.
  {
    const explored = [];
    const missed = [];
    const want = (ok, message) => ok || missed.push(message);
    const settle = async () => {
      await page.waitForFunction(() => true);
      await notBusy();
    };
    const checked = (group) => view.evaluate((g) => document.querySelector(`.seg[aria-label="${g}"] button[aria-checked="true"]`)?.textContent?.split(' ')[0], group);
    const activeText = () => view.evaluate(() => document.activeElement?.textContent?.trim().split(' ')[0] ?? '');
    /** Two arrow presses with the first call still in flight; returns the calls they caused. */
    const doubleArrow = async (group) => {
      const n = await page.evaluate(() => window.host.calls.length);
      await page.evaluate(() => (window.HOST_DELAY_MS = 400));
      const start = view.locator(`.seg[aria-label="${group}"] button[aria-checked="true"]`);
      await start.press('ArrowRight');
      await view.evaluate(() => document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })));
      await page.waitForFunction((k) => window.host.calls.length >= k + 2, n, { timeout: 5000 }).catch(() => undefined);
      await page.evaluate(() => (window.HOST_DELAY_MS = 0));
      await view.waitForTimeout(100);
      await notBusy();
      return (await page.evaluate(() => window.host.calls)).slice(n);
    };
    for (const id of ['classic', 'timeline', 'compact']) {
      await page.evaluate(() => window.host.show('explore_destinations', { month: 10, interests: ['food'], limit: 5, style: 'mid' }));
      await view.waitForFunction(() => document.querySelector('h1')?.textContent === 'Where to go');
      await settle();
      await view.locator('select[aria-label="UI theme"]').selectOption(id);
      await view.waitForFunction((t) => document.querySelector('.panel')?.getAttribute('data-theme-id') === t, id);

      // Travel style: Mid -> ArrowRight (Luxury, in flight) -> ArrowRight (Budget, waits) = Budget.
      const styleCalls = await doubleArrow('Travel style');
      const styles = styleCalls.filter((c) => c.name === 'explore_destinations').map((c) => c.arguments.style);
      const nowStyle = await checked('Travel style');
      want(styles.at(-1) === 'budget' && nowStyle === 'Budget', `${id}: two quick arrows in Travel style should end on Budget, got calls ${JSON.stringify(styles)} and "${nowStyle}" checked`);
      want((await activeText()) === 'Budget', `${id}: focus should be on Budget after both re-queries, got "${await activeText()}"`);

      // An interest chip, with Enter: the re-query keeps focus on it, now pressed.
      if (id === 'compact') await view.locator('details.cp-interests > summary').press('Enter');
      const chip = view.locator('.filters button.mini', { hasText: 'history' });
      await chip.press('Enter');
      await page.waitForFunction(() => window.host.calls.at(-1)?.arguments?.interests?.includes('history'));
      await settle();
      const chipState = await view.evaluate(() => ({ text: document.activeElement?.textContent, pressed: document.activeElement?.getAttribute('aria-pressed') }));
      want(chipState.text === 'history' && chipState.pressed === 'true', `${id}: focus should stay on the "history" chip, now pressed, got ${JSON.stringify(chipState)}`);

      // Plan from the second card with Enter.
      const cta = view.locator('button.cta').nth(1);
      const label = await cta.getAttribute('aria-label');
      const city = /in (.+)$/.exec(label)[1];
      await cta.press('Enter');
      await view.waitForFunction((c) => (document.querySelector('h1')?.textContent ?? '').includes(c), city);
      await settle();
      const planCall = (await page.evaluate(() => window.host.calls)).at(-1);
      want(planCall.name === 'plan_trip' && planCall.arguments.style === 'budget' && planCall.arguments.interests.includes('history'), `${id}: planning from a card should carry the filters, got ${JSON.stringify(planCall.arguments)}`);
      want((await view.evaluate(() => document.activeElement?.tagName)) === 'H1', `${id}: focus should move to the new trip's title`);

      // Tier on the new trip: Budget -> ArrowRight (Mid, in flight) -> ArrowRight (Luxury, waits).
      const tierCalls = await doubleArrow('Budget tier');
      const tiers = tierCalls.map((c) => c.arguments.style);
      const nowTier = await checked('Budget tier');
      want(tiers.at(-1) === 'luxury' && nowTier === 'Luxury', `${id}: two quick arrows in the tier switch should end on Luxury, got calls ${JSON.stringify(tiers)} and "${nowTier}" checked`);
      explored.push(`${id}: style ${styles.join(' -> ')}; history chip kept focus; planned ${city}; tier ${tiers.join(' -> ')}`);
    }
    await view.locator('select[aria-label="UI theme"]').selectOption('classic');
    await view.waitForFunction(() => document.querySelector('.panel')?.getAttribute('data-theme-id') === 'classic');
    assert.deepEqual(missed, [], 'explore keyboard flow');
    console.log(`explore by keyboard:\n  ${explored.join('\n  ')}`);
  }

  // 5. A tool error surfaces as a toast instead of breaking the view.
  const isError = await page.evaluate(() => window.host.show('plan_trip', { destinations: ['Atlantis'] }));
  assert.equal(isError, true);
  await view.waitForSelector('.toast.show');
  const toast = await view.textContent('.toast');
  assert.ok(toast.includes('Atlantis'), `unexpected toast: ${toast}`);
  console.log(`error path: toast "${toast.slice(0, 70)}..."`);

  // 5b. Malformed results (round 3): the view used to throw inside the layout on a missing field
  //     or a null day. Now the result is turned away with a toast and the trip on screen stays.
  const shownTitle = await view.textContent('h1');
  const shownDays = await view.locator('section.day').count();
  const malformed = [
    { kind: 'trip' },
    { kind: 'trip', title: 'x', days: [null] },
    { kind: 'explore', query: {}, results: Array.from({ length: 5000 }, () => ({ id: 'x' })) },
  ];
  for (const m of malformed) {
    await view.evaluate(() => document.querySelector('.toast')?.classList.remove('show'));
    await page.evaluate((sc) => window.host.result(sc), m);
    await view.waitForFunction(() => document.querySelector('.toast.show')?.textContent.includes('could not be shown'));
    assert.equal(await view.textContent('h1'), shownTitle, 'a malformed result must not replace the trip');
    assert.equal(await view.locator('section.day').count(), shownDays);
  }
  console.log(`malformed results: ${malformed.length} turned away with a toast, "${shownTitle}" kept`);

  assert.deepEqual(pageErrors, [], 'the page logged errors');
  assert.deepEqual(external, [], 'the view made a network request');
  console.log('network: no requests left the test server');

  // 6. The browser demo (a form where the model would be) works the same way. PORT=0 lets the OS
  //    pick the page's port and the demo picks its own MCP port, so parallel runs cannot collide;
  //    the demo prints the URL it got.
  const demo = spawn(process.execPath, [join(root, 'scripts', 'demo.mjs')], {
    env: { ...process.env, PORT: '0', MCP_PORT: '' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  try {
    const demoUrl = await new Promise((resolveUrl, rejectUrl) => {
      let out = '';
      const timer = setTimeout(() => rejectUrl(new Error(`demo server did not start: ${out}`)), 15_000);
      const read = (chunk) => {
        out += chunk;
        const m = /TripCanvas demo: (http:\/\/\S+)/.exec(out);
        if (m) {
          clearTimeout(timer);
          resolveUrl(m[1]);
        }
      };
      demo.stdout.on('data', read);
      demo.stderr.on('data', read);
      demo.once('exit', (c) => {
        clearTimeout(timer);
        rejectUrl(new Error(`demo exited with code ${c}: ${out}`));
      });
    });
    const demoPage = await browser.newPage(demoShot ? { viewport: { width: 1200, height: 900 }, deviceScaleFactor: 2 } : { viewport: { width: 900, height: 1000 } });
    await demoPage.goto(`${demoUrl}/`);
    await demoPage.waitForFunction(() => window.host);
    // Wait for the view's handshake: before it, the iframe may not have navigated yet.
    await demoPage.evaluate(() => window.host.ready);
    const demoView = demoPage.frames().find((f) => f.url().endsWith('/view.html'));
    assert.ok(demoView, 'demo view iframe not found');
    await demoView.waitForSelector('h1');
    await demoPage.click('#japan');
    // "8 days in Japan" must plan 8 days (it planned the ideal 12 until 2026-12-11).
    await demoView.waitForFunction(() => /^8 days: Tokyo/.test(document.querySelector('h1')?.textContent ?? ''), null, { timeout: 15_000 });
    // The form's day count is set right after the view updates, so wait for it rather than reading it once.
    await demoPage.waitForFunction(() => document.getElementById('days').value !== '', null, { timeout: 15_000 });
    console.log(`demo: ${await demoView.textContent('h1')} (form preset)`);
    if (demoShot) {
      await demoPage.waitForTimeout(2500); // let the globe settle on the trip
      await demoPage.screenshot({ path: demoShot });
    }
    await demoPage.close();
  } finally {
    demo.kill();
  }
  // 7. A narrow host: the view picks the narrow layout by itself, and an explicit choice still wins,
  //    including after a reload (the choice is remembered, the automatic pick is not).
  const narrowCtx = await browser.newContext({ viewport: { width: 400, height: 1000 } });
  try {
    const narrow = await narrowCtx.newPage();
    narrow.setDefaultTimeout(10_000);
    const openNarrow = async () => {
      await narrow.goto(`${base}/`);
      await narrow.waitForFunction(() => Boolean(window.host));
      await narrow.evaluate(() => window.host.ready);
      const v = narrow.frames().find((f) => f.url().endsWith('/view.html'));
      await narrow.evaluate(() => window.host.show('plan_trip', { destinations: ['Kyoto'], days: 2 }));
      await v.waitForSelector('h1');
      return v;
    };
    let nv = await openNarrow();
    const auto = await nv.evaluate(() => `${document.querySelector('.panel').dataset.themeId}/${document.querySelector('.panel').dataset.themeSource}`);
    assert.equal(auto, 'timeline/narrow', `a 400 px frame should open in the narrow layout, got ${auto}`);
    await nv.locator('select[aria-label="UI theme"]').selectOption('classic');
    await nv.waitForFunction(() => document.querySelector('.panel')?.getAttribute('data-theme-id') === 'classic');
    nv = await openNarrow();
    const chosen = await nv.evaluate(() => `${document.querySelector('.panel').dataset.themeId}/${document.querySelector('.panel').dataset.themeSource}`);
    assert.equal(chosen, 'classic/saved', `the visitor's choice should beat the narrow pick after a reload, got ${chosen}`);
    console.log(`narrow host (400 px): ${auto} -> picked classic -> reload ${chosen}`);
  } finally {
    await narrowCtx.close();
  }

  // 9. Reordering days and stops, with the switch on (`/?reorder=on`, which the host passes to the
  //    view), in every layout: a stop moved by keyboard (Enter, then Alt+Down), a day moved by
  //    keyboard with focus following it to its new number, a stop dragged with the mouse (Classic)
  //    and a day dragged by touch (Timeline). Each move re-plans through the server with `order`,
  //    keeps the budget, announces where the item landed and tells the model; a failed move leaves
  //    the plan as it was.
  const reorderCtx = await browser.newContext({ viewport: { width: 800, height: 1400 }, hasTouch: true });
  try {
    const rp = await reorderCtx.newPage();
    rp.setDefaultTimeout(10_000);
    rp.on('pageerror', (e) => pageErrors.push(`reorder: ${e}`));
    await rp.goto(`${base}/?reorder=on`);
    await rp.waitForFunction(() => Boolean(window.host));
    await rp.evaluate(() => window.host.ready);
    const rv = rp.frames().find((f) => new URL(f.url()).pathname === '/view.html');
    assert.ok(rv, 'reorder view iframe not found');
    assert.equal(new URL(rv.url()).searchParams.get('reorder'), 'on', 'the host should pass ?reorder= to the view');
    const idle = () => rv.waitForFunction(() => !document.getElementById('app').classList.contains('busy'));
    await rp.evaluate(() => window.host.show('plan_trip', { destinations: ['Tokyo', 'Kyoto'], days: 6, startDate: '2027-04-12' }));
    await rv.waitForSelector('h1');
    /** The stops of day `n`, by name, as the view shows them. */
    const stopsOf = (n) =>
      rv.evaluate((day) => {
        const h2 = [...document.querySelectorAll('section.day h2.cardtitle')].find((x) => x.textContent.startsWith(`Day ${day} ·`));
        return [...(h2?.closest('section.day')?.querySelectorAll('li.stop .name') ?? [])].map((x) => x.firstChild.textContent);
      }, n);
    const lastCall = () => rp.evaluate(() => window.host.calls.at(-1));
    const said = () => rv.evaluate(() => document.getElementById('move-status').textContent);
    const callCount = () => rp.evaluate(() => window.host.calls.length);
    /** Wait for the move's re-plan to land and the announcement to name it. */
    const landed = async (n0, re) => {
      await rp.waitForFunction((n) => window.host.calls.length > n, n0);
      await idle();
      await rv.waitForFunction((src) => new RegExp(src).test(document.getElementById('move-status').textContent), re.source);
    };
    const lines = [];
    const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    for (const id of ['classic', 'timeline', 'compact']) {
      await rv.locator('select[aria-label="UI theme"]').selectOption(id);
      await rv.waitForFunction((t) => document.querySelector('.panel')?.dataset.themeId === t, id);
      // Compact folds days: open them all for this section.
      await rv.evaluate(() => document.querySelectorAll('.panel details').forEach((d) => (d.open = true)));
      const budget = await rv.evaluate(() => document.querySelector('.budget .total, .tl-total, .cp-total')?.textContent ?? '');
      // a) Day 2's second stop, one earlier, by keyboard.
      const before = await stopsOf(2);
      assert.ok(before.length >= 2, `${id}: day 2 needs two stops, got ${before.join(', ')}`);
      let n0 = await callCount();
      await rv.locator(`button[aria-label="Move ${before[1]} earlier"]`).focus();
      await rp.keyboard.press('Enter');
      await landed(n0, new RegExp(`^Moved ${esc(before[1])} to stop 1 of`));
      const call = await lastCall();
      assert.equal(call.name, 'plan_trip');
      assert.equal(call.arguments.order?.length, 1, `${id}: the move sends an order`);
      assert.deepEqual((await stopsOf(2)).slice(0, 2), [before[1], before[0]], `${id}: day 2 after the move`);
      // Focus stays on the moved stop; at the top, its "earlier" button is off and "later" has it.
      assert.equal(await rv.evaluate(() => document.activeElement?.getAttribute('aria-label')), `Move ${before[1]} later`);
      const ctx = await rp.evaluate(() => window.host.contexts.at(-1).content[0].text);
      assert.match(ctx, new RegExp(`moved ${esc(before[1])} from the 2nd to the 1st stop of day 2`));
      assert.match(ctx, /request\.order/);
      // b) Alt+Down on the focused button moves it back.
      n0 = await callCount();
      await rp.keyboard.press('Alt+ArrowDown');
      await landed(n0, new RegExp(`^Moved ${esc(before[1])} to stop 2 of`));
      assert.deepEqual((await stopsOf(2)).slice(0, 2), before.slice(0, 2), `${id}: Alt+Down moved it back`);
      // c) Day 2 one later by keyboard: focus follows it to day 3.
      const day2 = await stopsOf(2);
      const day3 = await stopsOf(3);
      n0 = await callCount();
      await rv.locator('button[aria-label="Move day 2 later"]').focus();
      await rp.keyboard.press('Space');
      await landed(n0, /^Moved day 2 to day 3 of Tokyo/);
      assert.deepEqual([...(await stopsOf(3))].sort(), [...day2].sort(), `${id}: day 2's stops are now on day 3`);
      assert.deepEqual([...(await stopsOf(2))].sort(), [...day3].sort(), `${id}: day 3's stops are now on day 2`);
      const focusedDay = await rv.evaluate(() => document.activeElement?.dataset.moveDay);
      assert.equal(focusedDay, '3', `${id}: focus should follow the moved day to day 3`);
      // The budget does not change when days and stops only change order inside a city.
      assert.equal(await rv.evaluate(() => document.querySelector('.budget .total, .tl-total, .cp-total')?.textContent ?? ''), budget, `${id}: budget`);
      lines.push(`${id}: keyboard stop move, Alt+Down, day move (focus on day 3), budget ${budget || 'unchanged'}`);
    }
    // c2) Two quick Alt+Down presses on one stop while the first move is still re-planning (the
    //     host holds each call): the stop moves two places. A move made while busy used to be
    //     queued by index, so the second press moved the stop's new neighbour back and the day
    //     ended as it started. Meanwhile the panel is aria-busy and the status line says the
    //     move waits for the current one.
    await rv.locator('select[aria-label="UI theme"]').selectOption('classic');
    await rv.waitForFunction(() => document.querySelector('.panel')?.dataset.themeId === 'classic');
    {
      const day = await rv.evaluate(() => {
        // A Tokyo day, so the Kyoto drags below start from the plan they always did.
        const s = [...document.querySelectorAll('section.day[data-drag-group="days-tokyo"]')].find((x) => x.querySelectorAll('li.stop[data-drag-group]').length >= 3);
        return s ? Number(/^Day (\d+)/.exec(s.querySelector('h2').textContent)[1]) : 0;
      });
      assert.ok(day > 0, 'a day with three stops');
      const s0 = await stopsOf(day);
      const later = rv.locator(`button[aria-label="Move ${s0[0]} later"]`);
      const id = await later.getAttribute('data-move-stop');
      const n0 = await callCount();
      await rp.evaluate(() => (window.HOST_DELAY_MS = 500));
      await later.focus();
      await rp.keyboard.press('Alt+ArrowDown');
      await rp.keyboard.press('Alt+ArrowDown');
      assert.equal(await rv.locator('.panel').getAttribute('aria-busy'), 'true', 'the panel says it is busy while a move re-plans');
      assert.equal(await said(), `Moving ${s0[0]} once the current change lands.`);
      await rp.waitForFunction((n) => window.host.calls.length >= n + 2, n0);
      await rp.evaluate(() => (window.HOST_DELAY_MS = 0));
      await idle();
      const second = await lastCall();
      const group = second.arguments.order.flatMap((o) => o.days).find((g) => g.includes(id));
      assert.equal(group.indexOf(id), 2, `two presses move ${s0[0]} two places, got ${JSON.stringify(group)}`);
      assert.equal(await rv.locator('.panel').getAttribute('aria-busy'), null, 'not busy once it lands');
      lines.push(`classic: two quick Alt+Down presses while busy moved ${s0[0]} two places on day ${day}`);
    }

    // d) A mouse drag in Classic: day 4's (Kyoto) first stop dragged below its second.
    const kyotoDay = await rv.evaluate(() => {
      const secs = [...document.querySelectorAll('section.day[data-drag-group^="days-kyoto"]')];
      const s = secs.find((x) => x.querySelectorAll('li.stop').length >= 2);
      return s ? Number(/^Day (\d+)/.exec(s.querySelector('h2').textContent)[1]) : 0;
    });
    assert.ok(kyotoDay > 0, 'a Kyoto day with two stops');
    const k0 = await stopsOf(kyotoDay);
    const gripBox = async (selector, index) => {
      const box = await rv.locator(selector).nth(index).boundingBox();
      assert.ok(box, selector);
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    };
    const stopSel = `li.stop[data-drag-group="stops-${kyotoDay}"]`;
    await rv.locator(stopSel).first().evaluate((el) => el.scrollIntoView({ block: 'center' }));
    const from = await gripBox(`${stopSel} .grip`, 0);
    const target = await rv.locator(stopSel).nth(1).boundingBox();
    let n0 = await callCount();
    await rp.mouse.move(from.x, from.y);
    await rp.mouse.down();
    await rp.mouse.move(from.x, from.y + 10, { steps: 2 });
    await rp.mouse.move(from.x, target.y + target.height * 0.8, { steps: 6 });
    assert.equal(await rv.locator('[data-drop="after"]').count(), 1, 'the drop target is marked while dragging');
    await rp.mouse.up();
    await landed(n0, new RegExp(`^Moved ${esc(k0[0])} to stop 2 of`));
    assert.deepEqual((await stopsOf(kyotoDay)).slice(0, 2), [k0[1], k0[0]], 'mouse drag moved the stop');
    lines.push(`classic: mouse drag moved ${k0[0]} below ${k0[1]} on day ${kyotoDay}`);
    // e) A touch drag in Timeline: Kyoto's last day dragged above the day before it.
    await rv.locator('select[aria-label="UI theme"]').selectOption('timeline');
    await rv.waitForFunction(() => document.querySelector('.panel')?.dataset.themeId === 'timeline');
    const kyotoDays = await rv.evaluate(() =>
      [...document.querySelectorAll('section.day[data-drag-group^="days-kyoto"] h2')].map((h) => Number(/^Day (\d+)/.exec(h.textContent)[1])),
    );
    assert.ok(kyotoDays.length >= 2, 'Kyoto has two days');
    const daySel = 'section.day[data-drag-group^="days-kyoto"]';
    const lastStops = await stopsOf(kyotoDays.at(-1));
    // The day before it at the top of the frame, so the grip and the drop point are both on screen.
    const prev = kyotoDays.length - 2;
    await rv.locator(daySel).nth(prev).evaluate((el) => el.scrollIntoView({ block: 'start' }));
    const tStart = await gripBox(`${daySel} .mv-day .grip`, kyotoDays.length - 1);
    const firstBox = await rv.locator(daySel).nth(prev).boundingBox();
    assert.ok(firstBox.y >= 0 && tStart.y < 1400, `the drag runs on screen (from ${tStart.y} to ${firstBox.y})`);
    const cdp = await reorderCtx.newCDPSession(rp);
    const touch = (type, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: tStart.x, y }] });
    n0 = await callCount();
    await touch('touchStart', tStart.y);
    for (let i = 1; i <= 8; i++) await touch('touchMove', tStart.y + ((firstBox.y + 5 - tStart.y) * i) / 8);
    await touch('touchEnd');
    await landed(n0, new RegExp(`^Moved day ${kyotoDays.at(-1)} to day ${kyotoDays[prev]} of Kyoto`));
    assert.deepEqual([...(await stopsOf(kyotoDays[prev]))].sort(), [...lastStops].sort(), 'touch drag moved the day');
    // The journey to Kyoto stays on Kyoto's first day, whichever day sits there now.
    const travelDay = await rv.evaluate(() => {
      const t = document.querySelector('section.day .travel');
      return t ? /^Day (\d+)/.exec(t.closest('section.day').querySelector('h2').textContent)[1] : '';
    });
    assert.equal(Number(travelDay), kyotoDays[0], 'travel stays on the first Kyoto day');
    lines.push(`timeline: touch drag moved day ${kyotoDays.at(-1)} to day ${kyotoDays[prev]}; travel stays on day ${travelDay}`);
    // f) A move the host refuses leaves the plan as it was.
    await rp.evaluate(() => (window.HOST_FAIL_CALLS = true));
    const kept = await stopsOf(kyotoDays[prev]);
    n0 = await callCount();
    const up = rv.locator('.mv button[data-move-stop][data-dir=up]:not([disabled])').first();
    await up.click();
    await rp.waitForFunction((n) => window.host.calls.length > n, n0);
    await idle();
    assert.deepEqual(await stopsOf(kyotoDays[prev]), kept, 'a refused move changes nothing');
    await rp.evaluate(() => (window.HOST_FAIL_CALLS = false));
    lines.push('refused move: plan unchanged');
    // g) The chat app refuses a move while a second one is held (two quick Alt+Down presses): the
    //    held move is dropped, not sent; the status line no longer promises it; the toast says what
    //    to ask for; and the next move afterwards moves one place, not two.
    {
      const day = await rv.evaluate(() => {
        const s = [...document.querySelectorAll('section.day')].find((x) => x.querySelectorAll('li.stop[data-drag-group]').length >= 2);
        return s ? Number(/^Day (\d+)/.exec(s.querySelector('h2').textContent)[1]) : 0;
      });
      assert.ok(day > 0, 'a day with two stops');
      const s0 = await stopsOf(day);
      n0 = await callCount();
      await rp.evaluate(() => {
        window.HOST_REFUSE_CALLS = 'Tool "{name}" is not permitted for this session';
        window.HOST_DELAY_MS = 500;
      });
      await rv.locator(`button[aria-label="Move ${s0[0]} later"]`).focus();
      await rp.keyboard.press('Alt+ArrowDown');
      await rp.keyboard.press('Alt+ArrowDown');
      assert.equal(await said(), `Moving ${s0[0]} once the current change lands.`);
      await rv.waitForFunction((src) => new RegExp(src).test(document.querySelector('.toast.show')?.textContent ?? ''), `Ask in the chat instead, for example "move ${esc(s0[0])} to stop 2 on day ${day}"`);
      await idle();
      await rv.waitForTimeout(800);
      assert.equal(await callCount(), n0 + 1, 'the held move is dropped with the refused one');
      assert.deepEqual(await stopsOf(day), s0, 'a refused move changes nothing');
      assert.equal(await said(), '', 'the status line no longer says the held move is coming');
      await rp.evaluate(() => {
        window.HOST_REFUSE_CALLS = undefined;
        window.HOST_DELAY_MS = 0;
      });
      n0 = await callCount();
      await rv.locator(`button[aria-label="Move ${s0[0]} later"]`).focus();
      await rp.keyboard.press('Enter');
      await landed(n0, new RegExp(`^Moved ${esc(s0[0])} to stop 2 of`));
      await rv.waitForTimeout(400);
      assert.equal(await callCount(), n0 + 1, 'no stale held move runs after the refusal');
      lines.push(`refused move with one held: held dropped, toast says "move ${s0[0]} to stop 2 on day ${day}", next move moves one place`);
    }
    console.log(`reorder (switch on):\n  ${lines.join('\n  ')}`);
  } finally {
    await reorderCtx.close();
  }

  // 9b. A phone at 390 px wide with touch (round 48): in every layout the must-see toggle is a
  //     44 px target, a tap pins and unpins without horizontal overflow (the Must-see chip fits
  //     in the stop row), Enter and Space pin and unpin with focus kept on the toggle and
  //     #move-status (role=status) announcing it, and the model hears where the sight is kept.
  //     Then the trip file through the host: export_trip json -> import_trip shows the reopened
  //     trip in the view (its must-see chip included), and a damaged file is an error result
  //     that leaves the trip on screen.
  const mobileCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, deviceScaleFactor: 2 });
  try {
    const mp = await mobileCtx.newPage();
    mp.setDefaultTimeout(15_000);
    mp.on('pageerror', (e) => pageErrors.push(`mobile: ${e}`));
    await mp.goto(`${base}/`);
    await mp.waitForFunction(() => Boolean(window.host));
    await mp.evaluate(() => window.host.ready);
    const mo = mp.frames().find((f) => new URL(f.url()).pathname === '/view.html');
    assert.ok(mo, 'mobile view iframe not found');
    const mIdle = () => mo.waitForFunction(() => !document.getElementById('app').classList.contains('busy'));
    const mCalls = () => mp.evaluate(() => window.host.calls.length);
    const mStatus = () => mo.evaluate(() => document.getElementById('move-status').textContent);
    const mFocused = () =>
      mo.evaluate(() => {
        const a = document.activeElement;
        return {
          where: a && document.querySelector('.panel').contains(a) ? 'panel' : 'other',
          label: a?.getAttribute('aria-label') ?? '',
          pressed: a?.getAttribute('aria-pressed'),
          cls: a?.getAttribute('class') ?? '',
        };
      });
    const mMetrics = () =>
      mo.evaluate(() => {
        const vw = document.documentElement.clientWidth;
        const pins = Array.from(document.querySelectorAll('.panel .pin'))
          .filter((el) => el.getClientRects().length)
          .map((el) => {
            const r = el.getBoundingClientRect();
            return [Math.round(r.width), Math.round(r.height)];
          });
        return {
          vw,
          sw: document.documentElement.scrollWidth,
          pins,
          chips: document.querySelectorAll('.panel .chip.must').length,
          status: document.getElementById('move-status').textContent,
          statusRole: document.getElementById('move-status').getAttribute('role'),
        };
      });
    const mDrawn = () =>
      mp
        .evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(undefined)))))
        .then(() => mo.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(undefined))))));
    const mLines = [];
    await mp.evaluate(() => window.host.show('plan_trip', { destinations: ['Tokyo', 'Kyoto', 'Osaka'], days: 8, startDate: '2027-04-05' }));
    await mo.waitForSelector('h1');
    await mIdle();
    assert.equal(await mo.evaluate(() => document.querySelector('.panel')?.dataset.themeId), 'timeline', '390 px should start in Timeline');
    for (const id of ['timeline', 'compact', 'classic']) {
      await mo.locator('select[aria-label="UI theme"]').selectOption(id);
      await mo.waitForFunction((t) => document.querySelector('.panel')?.dataset.themeId === t, id);
      // Compact folds days: open them all so every stop's toggle is laid out and tappable.
      await mo.evaluate(() => document.querySelectorAll('.panel details').forEach((d) => (d.open = true)));
      let m = await mMetrics();
      assert.ok(m.sw <= m.vw, `${id} at 390 px: horizontal overflow (${m.sw} > ${m.vw})`);
      assert.ok(m.pins.length > 0 && m.pins.every(([w, h]) => w >= 44 && h >= 44), `${id}: every .pin is at least 44 px, got ${JSON.stringify(m.pins.slice(0, 4))}`);
      assert.equal(m.chips, 0, `${id}: no Must-see chip before pinning`);
      // A touch tap pins the first stop; the chip appears, the toggle says pressed, the live region
      // names the day and time, the model is told, and the row still fits 390 px.
      const firstPin = mo.locator('button.pin').first();
      const pinLbl = await firstPin.getAttribute('aria-label');
      const pinName = pinLbl.replace(/^Must-see: /, '');
      let n0 = await mCalls();
      await firstPin.scrollIntoViewIfNeeded();
      await mDrawn();
      await firstPin.tap();
      await mp.waitForFunction((k) => window.host.calls.length > k, n0);
      await mIdle();
      const pinCall = await mp.evaluate(() => window.host.calls.at(-1));
      assert.equal(pinCall.name, 'plan_trip');
      assert.equal(pinCall.arguments.mustSee.length, 1, `${id}: the tap sends the sight id in mustSee`);
      await mo.waitForFunction((l) => document.querySelector(`button.pin[aria-label="${l}"]`)?.getAttribute('aria-pressed') === 'true', pinLbl);
      m = await mMetrics();
      assert.ok(m.sw <= m.vw, `${id} at 390 px: the pinned row overflows (${m.sw} > ${m.vw})`);
      assert.equal(m.chips, 1, `${id}: the pinned stop shows its Must-see chip`);
      assert.equal(m.statusRole, 'status', `${id}: #move-status is a status region`);
      assert.ok(m.status.startsWith(`Pinned ${pinName} as a must-see`), `${id}: the live region says "${m.status}"`);
      const pinnedSaid = m.status;
      const ctxText = await mp.evaluate(() => window.host.contexts.at(-1)?.content?.[0]?.text ?? '');
      assert.ok(ctxText.includes(pinName) && ctxText.includes('request.mustSee'), `${id}: the model context names ${pinName} and request.mustSee`);
      // A second tap unpins it: the chip goes and the live region says so.
      n0 = await mCalls();
      await mo.locator(`button.pin[aria-label="${pinLbl}"]`).tap();
      await mp.waitForFunction((k) => window.host.calls.length > k, n0);
      await mIdle();
      await mo.waitForFunction((l) => document.querySelector(`button.pin[aria-label="${l}"]`)?.getAttribute('aria-pressed') === 'false', pinLbl);
      const unpinnedSaid = await mStatus();
      assert.ok(unpinnedSaid.startsWith(`Unpinned ${pinName}; it is no longer a must-see`), `${id}: unpin status "${unpinnedSaid}"`);
      assert.equal((await mMetrics()).chips, 0, `${id}: the chip goes after unpinning`);
      // Keyboard at 390 px: Enter pins, Space unpins; focus stays on the toggle, whose name never
      // changes, and both are announced.
      n0 = await mCalls();
      await mo.locator(`button.pin[aria-label="${pinLbl}"]`).focus();
      await mo.locator(`button.pin[aria-label="${pinLbl}"]`).press('Enter');
      await mp.waitForFunction((k) => window.host.calls.length > k, n0);
      await mIdle();
      let f = await mFocused();
      assert.equal(f.where, 'panel', `${id}: focus left the panel after Enter`);
      assert.equal(f.label, pinLbl, `${id}: focus should stay on the toggle after Enter, got ${JSON.stringify(f)}`);
      assert.equal(f.pressed, 'true', `${id}: aria-pressed after Enter`);
      assert.ok((await mStatus()).startsWith(`Pinned ${pinName} as a must-see`), `${id}: Enter is announced`);
      n0 = await mCalls();
      await mo.locator(`button.pin[aria-label="${pinLbl}"]`).press(' ');
      await mp.waitForFunction((k) => window.host.calls.length > k, n0);
      await mIdle();
      f = await mFocused();
      assert.equal(f.label, pinLbl, `${id}: focus should stay on the toggle after Space, got ${JSON.stringify(f)}`);
      assert.equal(f.pressed, 'false', `${id}: aria-pressed after Space`);
      assert.ok((await mStatus()).startsWith(`Unpinned ${pinName}; it is no longer a must-see`), `${id}: Space is announced`);
      mLines.push(`${id}: tap -> "${pinnedSaid}" -> tap -> "${unpinnedSaid}"; Enter/Space kept focus on "${pinLbl}"; pins ${m.pins.length}, 44 px, no overflow at 390 px`);
    }
    // The trip file through the host: a JSON export reopens in the view, a damaged file is an
    // error result that leaves the trip on screen (the view is told, not crashed).
    const fileArgs = { destinations: ['Tokyo', 'Kyoto'], days: 5, startDate: '2027-04-05', mustSee: ['Fushimi Inari Taisha'] };
    const exportedJson = await mp.evaluate((a) => window.host.showJson('export_trip', { ...a, format: 'json' }), fileArgs);
    assert.equal(exportedJson.isError, undefined, JSON.stringify(exportedJson).slice(0, 200));
    const tripFile = exportedJson.content[0].text;
    assert.match(tripFile, /"format": "tripcanvas-trip"/);
    const badImport = await mp.evaluate(() => window.host.show('import_trip', { file: '{"format":"tripcanvas-trip","version":1}' }));
    assert.equal(badImport, true, 'a damaged trip file is an error result');
    await mo.waitForSelector('.toast.show');
    assert.match(await mo.evaluate(() => document.querySelector('.toast').textContent), /Missing field in the trip file/);
    const h1Before = await mo.evaluate(() => document.querySelector('h1')?.textContent ?? '');
    assert.match(h1Before, /^8 days/, 'a failed import leaves the trip on screen');
    const goodImport = await mp.evaluate((text) => window.host.show('import_trip', { file: text }), tripFile);
    assert.equal(goodImport, false, 'the exported file imports');
    await mo.waitForFunction(() => /^5 days in Tokyo/.test(document.querySelector('h1')?.textContent ?? ''));
    await mIdle();
    assert.ok((await mo.evaluate(() => document.querySelector('.panel')?.textContent ?? '')).includes('Must-see'), 'the imported trip shows its Must-see chip');
    assert.ok(!(await mp.evaluate(() => window.host.calls)).some((c) => c.name === 'import_trip'), 'import_trip is the host\'s call, not one the view makes');
    mLines.push('import_trip through the host: exported file reopened in the view with its must-see chip; a damaged file toasted "Missing field in the trip file" and left the trip up');
    console.log(`phone 390 px (touch) + trip file:\n  ${mLines.join('\n  ')}`);
  } finally {
    await mobileCtx.close();
  }

  // 10. Live adapters (off by default), switched on in a second built server that talks to a local
  //     stand-in for Open-Meteo and Frankfurter. The live values reach the view only through the
  //     tool result: the page itself requests nothing outside this test server, every layout shows
  //     the Live card, and a re-plan from the view keeps the currency the model asked for.
  const liveCtx = await browser.newContext({ viewport: { width: 800, height: 1400 } });
  try {
    const lp = await liveCtx.newPage();
    lp.setDefaultTimeout(10_000);
    lp.on('pageerror', (e) => pageErrors.push(`live: ${e}`));
    const outside = [];
    lp.on('request', (r) => {
      if (!r.url().startsWith(base) && !r.url().startsWith('data:') && !r.url().startsWith('blob:')) outside.push(r.url());
    });
    await lp.goto(`${base}/?live=on`);
    await lp.waitForFunction(() => Boolean(window.host));
    await lp.evaluate(() => window.host.ready);
    const lv = lp.frames().find((f) => new URL(f.url()).pathname === '/view.html');
    assert.ok(lv, 'live view iframe not found');
    const startDate = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
    const before = upstreamLog.length;
    await lp.evaluate((d) => window.host.show('plan_trip', { destinations: ['Tokyo', 'Kyoto'], days: 4, startDate: d, currency: 'GBP' }), startDate);
    await lv.waitForSelector('.livecard');
    assert.deepEqual(upstreamLog.slice(before).sort(), ['/forecast', '/forecast', '/fx'], 'the server fetched the forecast per city and the rates once');
    const lines = [];
    for (const id of ['classic', 'timeline', 'compact']) {
      await lv.locator('select[aria-label="UI theme"]').selectOption(id);
      await lv.waitForFunction((t) => document.querySelector('.panel')?.dataset.themeId === t, id);
      const card = await lv.locator('.livecard').textContent();
      assert.match(card, /^Live /, `${id}: the card is marked Live`);
      assert.match(card, /Tokyo · forecast · highs 18°C, lows 9°C/, `${id}: ${card}`);
      assert.match(card, /≈ [\d,.]+ GBP in all · 1 USD = 0\.79 GBP/, `${id}: ${card}`);
      assert.match(card, /≈ [\d,.]+ JPY in all/, `${id}: ${card}`);
      assert.match(card, /Weather data by Open-Meteo\.com \(CC BY 4\.0.*fetched \d{4}-\d\d-\d\d \d\d:\d\d UTC\./, `${id}: ${card}`);
      assert.equal(await lv.locator('.livecard').count(), 1);
      lines.push(`${id}: live card shown`);
    }
    // A re-plan from the view keeps the currency, and is answered from the server's cache.
    const n0 = await lp.evaluate(() => window.host.calls.length);
    const up0 = upstreamLog.length;
    await lv.locator('.seg button', { hasText: 'Luxury' }).first().click();
    await lp.waitForFunction((n) => window.host.calls.length > n, n0);
    await lv.waitForFunction(() => !document.getElementById('app').classList.contains('busy'));
    const call = await lp.evaluate(() => window.host.calls.at(-1));
    assert.equal(call.arguments.currency, 'GBP', 're-plan keeps the currency');
    assert.equal(call.arguments.style, 'luxury');
    await lv.waitForSelector('.livecard');
    assert.equal(upstreamLog.length, up0, 'the re-plan was served from the server\'s cache');
    assert.deepEqual(outside, [], `the view made outside requests: ${outside.join(', ')}`);
    lines.push('re-plan keeps GBP, served from cache; no request left the test server');
    console.log(`live adapters (switched on):\n  ${lines.join('\n  ')}`);
  } finally {
    await liveCtx.close();
  }

  console.log(await globeSection);

  console.log('\nE2E OK');
} catch (e) {
  console.error(`\nE2E FAILED: ${e.stack ?? e}`);
  // A timeout usually means the view logged something useful on the way: show it.
  if (pageErrors?.length) console.error(`page errors:\n  ${pageErrors.join('\n  ')}`);
  code = 1;
} finally {
  await browser?.close().catch(() => undefined);
  web.close();
  upstream.close();
  mcp.kill();
  liveMcp.kill();
}
process.exit(code);
