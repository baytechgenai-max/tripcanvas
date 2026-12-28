#!/usr/bin/env node
// Checks the view for horizontal overflow at phone, tablet and desktop widths, in light and dark,
// for every preview page in every UI layout (scripts/themes.mjs) plus the placeholder shown before
// the first result, and checks which layout the narrow-host rule picks at each width.
// Usage: npm run build && npm run preview && node scripts/layout-check.mjs [screenshotDir]
//   screenshotDir: also save a viewport screenshot of every case at 320, 390 and 1100 px, plus a
//   second one of the `rail` page scrolled to its first train change ("…-via.png")
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';
import { themes } from './themes.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const shots = process.argv[2] ? resolve(process.argv[2]) : undefined;
if (shots) mkdirSync(shots, { recursive: true });

// `pinned` is the Japan trip with two stops pinned as must-see (pressed toggles, Must-see chips);
// `over` is an over-budget trip with a removed stop (badge, budget warning, Undo button);
// `rail` has trains that change ("via London"), the longest journey text; `long` is a 20-day trip
// with the dataset's longest city names and a large budget; `nothing` and `none` are the empty
// explore and suggest states.
const pages = ['trip', 'pinned', 'explore', 'suggest', 'compare', 'world', 'over', 'rail', 'long', 'nothing', 'none'];
const widths = [320, 390, 768, 1100];
// Classic opens the plain preview page; every other layout opens its variant page (which sets the
// theme hook) and also passes ?theme=<id>, the highest-priority way to choose a theme.
const cases = pages.flatMap((page) =>
  themes.map((theme) => {
    const file = join(root, '.preview', `${page}${theme.suffix}.html`);
    return { page, theme: theme.id, file, url: pathToFileURL(file).href + theme.query };
  }),
);
// The reorder switch on (`&reorder=on`): Earlier / Later buttons and grips on every stop and day,
// every day opened, in every layout. Every other case runs with the switch off (its default) and
// must show none of them.
for (const page of ['trip', 'over', 'rail']) {
  for (const theme of themes) {
    const file = join(root, '.preview', `${page}${theme.suffix}.html`);
    cases.push({ page: `${page}+mv`, theme: theme.id, file, url: `${pathToFileURL(file).href}${theme.query}&reorder=on`, reorder: true });
  }
}
// The placeholder shown before the first tool result belongs to no layout.
const emptyFile = join(root, '.preview', 'empty.html');
cases.push({ page: 'empty', theme: 'shell', file: emptyFile, url: pathToFileURL(emptyFile).href, placeholder: true });
// The narrow-host rule: with no ?theme= and nothing configured, the plain trip page must open in
// Timeline at 480 px or less and in Classic above that (frontend/src/ui/config.ts).
const autoUrl = pathToFileURL(join(root, '.preview', 'trip.html')).href;
const NARROW_MAX = 480;
for (const c of cases) {
  if (!existsSync(c.file)) {
    console.error('Preview pages not found. Run: npm run preview');
    process.exit(1);
  }
}

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const problems = [];

/** One width and scheme in its own browser context; returns its report lines and failures. */
async function checkCombo(scheme, width) {
  const out = [];
  const bad = [];
  const context = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: scheme, deviceScaleFactor: 2 });
  const page = await context.newPage();
  for (const c of cases) {
    await page.goto(c.url);
    if (c.placeholder) {
      await page.waitForSelector('.skeleton');
    } else {
      await page.waitForSelector('h1');
      // Guard the coverage: if the theme never applied, the case would silently check classic twice.
      await page
        .waitForFunction((t) => document.querySelector('.panel')?.getAttribute('data-theme-id') === t, c.theme, { timeout: 5000 })
        .catch(() => {
          throw new Error(`Expected data-theme-id="${c.theme}" on .panel, but the page never applied it: ${c.url}`);
        });
    }
    const movers = await page.evaluate((open) => {
      // Compact folds days: open them all, so every mover is laid out and measured.
      if (open) for (const d of document.querySelectorAll('.panel details')) d.open = true;
      return document.querySelectorAll('.panel .mv').length;
    }, Boolean(c.reorder));
    if (c.reorder ? movers === 0 : movers > 0) {
      out.push(`BAD ${c.page.padEnd(7)} ${c.theme.padEnd(8)} ${scheme.padEnd(5)} ${String(width).padStart(4)}px  ${movers} reorder controls with the switch ${c.reorder ? 'on' : 'off'}`);
      bad.push(`${c.page} ${c.theme} ${scheme} ${width}px: reorder controls ${c.reorder ? 'missing' : 'shown with the switch off'}`);
      continue;
    }
    // Overflow is a property of the panel's layout, which is final once fonts are in and a
    // frame has run; only a screenshot needs the globe to have eased onto the trip.
    if (shots) await page.waitForTimeout(1200);
    else await page.evaluate(() => document.fonts.ready.then(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))));
    const report = await page.evaluate(() => {
      const vw = document.documentElement.clientWidth;
      // Chips inside a horizontal scroller are meant to extend past the edge.
      const inScroller = (el) => {
        for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
          if (/(auto|scroll)/.test(getComputedStyle(p).overflowX)) return true;
        }
        return false;
      };
      const wide = [];
      for (const el of document.querySelectorAll('#app *')) {
        if (inScroller(el)) continue;
        const r = el.getBoundingClientRect();
        if (r.width > 0 && (r.right > vw + 0.5 || r.left < -0.5)) {
          wide.push(`${el.tagName.toLowerCase()}.${el.className || '-'} [${Math.round(r.left)}..${Math.round(r.right)}]`);
        }
      }
      // Reorder controls and the must-see toggle are touch targets: at least 44 by 44 px wherever
      // they are shown.
      const small = [...document.querySelectorAll('.panel .mv button, .panel .grip, .panel .pin')]
        .map((el) => el.getBoundingClientRect())
        .filter((r) => r.width > 0 && (r.width < 43.5 || r.height < 43.5))
        .map((r) => `target ${Math.round(r.width)}x${Math.round(r.height)}`);
      return { vw, scrollWidth: document.documentElement.scrollWidth, wide: [...wide.slice(0, 6), ...small.slice(0, 3)] };
    });
    const ok = report.scrollWidth <= report.vw && report.wide.length === 0;
    out.push(
      `${ok ? 'ok ' : 'BAD'} ${c.page.padEnd(7)} ${c.theme.padEnd(8)} ${scheme.padEnd(5)} ${String(width).padStart(4)}px  scrollWidth=${report.scrollWidth}${ok ? '' : `  ${report.wide.join('; ')}`}`,
    );
    if (!ok) bad.push(`${c.page} ${c.theme} ${scheme} ${width}px`);
    // Phone widths and the desktop width; docs/screenshots/*-compact-* come from here.
    if (shots && width !== 768) {
      await page.screenshot({ path: join(shots, `${c.page}-${c.theme}-${scheme}-${width}.png`) });
      // The train change is below the fold: centre the first visible "via" text and shoot again.
      if (c.page === 'rail') {
        const found = await page.evaluate(() => {
          const walk = document.createTreeWalker(document.querySelector('.panel'), NodeFilter.SHOW_TEXT);
          for (let n = walk.nextNode(); n; n = walk.nextNode()) {
            const el = n.parentElement;
            if (/ via /.test(n.textContent) && el.getClientRects().length) {
              el.scrollIntoView({ block: 'center' });
              return true;
            }
          }
          return false;
        });
        if (!found) bad.push(`${c.page} ${c.theme} ${scheme} ${width}px: no visible "via" text`);
        await page.waitForTimeout(300);
        await page.screenshot({ path: join(shots, `${c.page}-${c.theme}-${scheme}-${width}-via.png`) });
      }
    }
  }
  if (scheme === 'light') {
    await page.goto(autoUrl);
    await page.waitForSelector('h1');
    const got = await page.evaluate(() => {
      const p = document.querySelector('.panel');
      return `${p?.getAttribute('data-theme-id')}/${p?.getAttribute('data-theme-source')}`;
    });
    const want = width <= NARROW_MAX ? 'timeline/narrow' : 'classic/default';
    const ok = got === want;
    out.push(`${ok ? 'ok ' : 'BAD'} auto-pick ${String(width).padStart(4)}px  ${got}${ok ? '' : `  (expected ${want})`}`);
    if (!ok) bad.push(`auto-pick ${width}px: ${got}, expected ${want}`);
  }
  await context.close();
  return { out, bad };
}

try {
  // The eight width/scheme combinations run four at a time (each in its own context), about twice
  // as fast as one after another; the report is printed in the same fixed order as before.
  const combos = ['light', 'dark'].flatMap((scheme) => widths.map((width) => ({ scheme, width })));
  const results = new Array(combos.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      while (next < combos.length) {
        const i = next++;
        results[i] = await checkCombo(combos[i].scheme, combos[i].width);
      }
    }),
  );
  for (const { out, bad } of results) {
    for (const line of out) console.log(line);
    problems.push(...bad);
  }
} finally {
  await browser.close();
}

if (problems.length) {
  console.error(`\nLAYOUT FAILED in ${problems.length} case(s):\n  ${problems.join('\n  ')}`);
  process.exit(1);
}
console.log(`\nLAYOUT OK: ${cases.length * widths.length * 2} overflow cases (${cases.filter((c) => c.reorder).length * widths.length * 2} with the reorder switch on, 44 px targets), ${widths.length} auto-pick cases`);
