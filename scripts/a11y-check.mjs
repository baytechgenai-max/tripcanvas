#!/usr/bin/env node
// Accessibility scan of the preview pages with axe-core, in light and dark at phone width,
// for every UI layout (scripts/themes.mjs) and the placeholder shown before the first result,
// plus a forced-colours check that chosen switches stay distinguishable.
// Usage: npm run build && npm run preview && node scripts/a11y-check.mjs
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';
import { themes } from './themes.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const axePath = join(root, 'node_modules', 'axe-core', 'axe.min.js');
// `pinned` is the Japan trip with two stops pinned as must-see (pressed toggles, Must-see chips);
// `over` is an over-budget trip with a removed stop (badge, budget warning, Undo button);
// `rail` has trains that change ("via London"), the longest journey text; `long` is a 20-day trip
// with the dataset's longest city names and a large budget; `nothing` and `none` are the empty
// explore and suggest states.
const pages = ['trip', 'pinned', 'explore', 'suggest', 'compare', 'world', 'over', 'rail', 'long', 'nothing', 'none'];
// Classic opens the plain preview page; every other layout opens its variant page (which sets the
// theme hook) and also passes ?theme=<id>, the highest-priority way to choose a theme.
const cases = pages.flatMap((page) =>
  themes.map((theme) => {
    const file = join(root, '.preview', `${page}${theme.suffix}.html`);
    return { page, theme: theme.id, file, url: pathToFileURL(file).href + theme.query };
  }),
);
// The reorder switch on (`&reorder=on`): its buttons, grips and drag groups in every layout, with
// every day opened so Compact's folded movers are scanned too.
for (const page of ['trip', 'over']) {
  for (const theme of themes) {
    const file = join(root, '.preview', `${page}${theme.suffix}.html`);
    cases.push({ page: `${page}+mv`, theme: theme.id, file, url: `${pathToFileURL(file).href}${theme.query}&reorder=on`, reorder: true });
  }
}
// The placeholder shown before the first tool result, which belongs to no layout.
const emptyFile = join(root, '.preview', 'empty.html');
cases.push({ page: 'empty', theme: 'shell', file: emptyFile, url: pathToFileURL(emptyFile).href, placeholder: true });
for (const c of cases) {
  if (!existsSync(c.file)) {
    console.error('Preview pages not found. Run: npm run preview');
    process.exit(1);
  }
}

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const violations = [];

/** axe over every case in one colour scheme; returns its report lines and violations. */
async function axeScheme(scheme) {
  const out = [];
  const found = [];
  const context = await browser.newContext({ viewport: { width: 390, height: 1400 }, colorScheme: scheme });
  const page = await context.newPage();
  for (const c of cases) {
    await page.goto(c.url);
    if (c.placeholder) {
      await page.waitForSelector('.skeleton');
    } else {
      await page.waitForSelector('h1');
      // Guard the coverage: if the theme never applied, the case would silently scan classic twice.
      await page
        .waitForFunction((t) => document.querySelector('.panel')?.getAttribute('data-theme-id') === t, c.theme, { timeout: 5000 })
        .catch(() => {
          throw new Error(`Expected data-theme-id="${c.theme}" on .panel, but the page never applied it: ${c.url}`);
        });
    }
    // The scan reads the DOM, not the globe, so it need not wait for the globe to settle: fonts in
    // and one rendered frame are enough (nothing in a preview page transitions or animates).
    if (c.reorder) {
      const n = await page.evaluate(() => {
        for (const d of document.querySelectorAll('.panel details')) d.open = true;
        return document.querySelectorAll('.panel .mv').length;
      });
      if (!n) throw new Error(`No reorder controls with the switch on: ${c.url}`);
    }
    await page.evaluate(() => document.fonts.ready.then(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))));
    await page.addScriptTag({ path: axePath });
    const result = await page.evaluate(async () =>
      // Contrast on a canvas backdrop is already checked by hand; axe cannot see through it.
      window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'best-practice'], rules: { 'color-contrast': { enabled: true } } }),
    );
    for (const v of result.violations) {
      found.push({
        page: c.page,
        theme: c.theme,
        scheme,
        id: v.id,
        impact: v.impact,
        help: v.help,
        nodes: v.nodes.slice(0, 3).map((n) => n.target.join(' ')),
      });
    }
    out.push(
      `${result.violations.length === 0 ? 'ok ' : 'BAD'} ${c.page.padEnd(7)} ${c.theme.padEnd(8)} ${scheme.padEnd(5)} ${result.violations.map((v) => `${v.id}(${v.nodes.length})`).join(' ') || 'no violations'}`,
    );
  }
  await context.close();
  return { out, found };
}

// Forced colours (Windows High Contrast and the like) replace author backgrounds and text
// colours, which is how every layout marks the chosen tier/pace/mode and the pressed filter
// chips. axe does not emulate the mode, and computed styles still report the author colours, so
// compare pixels: in each group of switches, the most common colour (the fill) of a chosen one
// must differ from that of an unchosen one (WCAG 1.4.1, use of colour).
async function forcedColours() {
  const out = [];
  const found = [];
  const context = await browser.newContext({ viewport: { width: 390, height: 1400 }, forcedColors: 'active' });
  const page = await context.newPage();
  const reader = await context.newPage();
  const fill = (png) =>
    reader.evaluate(async (src) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      const cv = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height });
      const g = cv.getContext('2d');
      g.drawImage(img, 0, 0);
      const px = g.getImageData(0, 0, img.width, img.height).data;
      const n = new Map();
      for (let i = 0; i < px.length; i += 4) {
        const k = `${px[i]},${px[i + 1]},${px[i + 2]}`;
        n.set(k, (n.get(k) ?? 0) + 1);
      }
      return [...n].sort((a, b) => b[1] - a[1])[0][0];
    }, `data:image/png;base64,${png.toString('base64')}`);
  for (const c of cases.filter((x) => x.page === 'trip' || x.page === 'explore' || x.page === 'pinned')) {
    await page.goto(c.url);
    await page.waitForSelector('h1');
    await page.waitForFunction((t) => document.querySelector('.panel')?.getAttribute('data-theme-id') === t, c.theme, { timeout: 5000 });
    let groups = 0;
    const bad = [];
    for (const attr of ['aria-checked', 'aria-pressed']) {
      const ons = page.locator(`.panel [${attr}='true']`);
      for (let i = 0; i < (await ons.count()); i++) {
        const on = ons.nth(i);
        // Skip switches the layout keeps out of sight (a folded section, a scrolled-away pill).
        const off = on.locator(`xpath=../*[@${attr}='false']`).filter({ visible: true }).first();
        if (!(await on.isVisible()) || !(await off.count())) continue;
        groups++;
        const [a, b] = [await fill(await on.screenshot()), await fill(await off.screenshot())];
        if (a === b) bad.push(`"${(await on.textContent()).trim()}" and "${(await off.textContent()).trim()}" are both ${a}`);
      }
    }
    // Must-see toggles (round 48): a pressed star keeps its own Highlight / HighlightText pair, so
    // its fill differs from an unpressed star's, the way a chosen switch differs from the rest.
    const pressedPin = page.locator('.panel .pin[aria-pressed="true"]').filter({ visible: true }).first();
    const plainPin = page.locator('.panel .pin[aria-pressed="false"]').filter({ visible: true }).first();
    if ((await pressedPin.count()) && (await plainPin.count())) {
      groups++;
      const [a, b] = [await fill(await pressedPin.screenshot()), await fill(await plainPin.screenshot())];
      if (a === b) bad.push(`pressed and unpressed must-see toggles are both ${a}`);
    }
    const ok = groups > 0 && bad.length === 0;
    if (!ok) {
      found.push({ page: c.page, theme: c.theme, scheme: 'forced-colors', id: 'forced-colors-state', impact: 'serious', help: groups ? 'a chosen switch looks the same as the others' : 'no switch group found to check', nodes: bad.slice(0, 3) });
    }
    out.push(`${ok ? 'ok ' : 'BAD'} ${c.page.padEnd(7)} ${c.theme.padEnd(8)} forced colours: ${groups} chosen switches, ${bad.length} filled like the rest`);
  }
  await context.close();
  return { out, found };
}

try {
  // The three passes run side by side, each in its own context (about twice as fast as one after
  // another); their reports are printed in a fixed order.
  for (const { out, found } of await Promise.all([axeScheme('light'), axeScheme('dark'), forcedColours()])) {
    for (const line of out) console.log(line);
    violations.push(...found);
  }
} finally {
  await browser.close();
}

if (violations.length) {
  console.error('\nViolations:');
  for (const v of violations) console.error(`  ${v.page}/${v.theme}/${v.scheme}: ${v.id} (${v.impact}) ${v.help}\n    ${v.nodes.join('\n    ')}`);
  process.exit(1);
}
console.log('\nA11Y OK');
