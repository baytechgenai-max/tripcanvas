// Colour tokens in style.css, checked on the source:
//  - every fill/ink pair a theme puts text on meets WCAG AA (4.5:1) in light and dark, so a badge
//    or a pressed button cannot regress below AA without failing `npm test` (axe only sees what the
//    preview fixtures happen to show);
//  - the two dark blocks (the prefers-color-scheme one and the host's data-theme="dark") stay
//    identical, so a token changed in one cannot drift from the other.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'style.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

/** The custom properties declared directly inside the first block that follows `marker`. */
function block(marker) {
  const at = css.indexOf(marker);
  assert.ok(at >= 0, `style.css has no ${marker} block`);
  const open = css.indexOf('{', at + marker.length);
  let depth = 0;
  let end = open;
  for (; end < css.length; end++) {
    if (css[end] === '{') depth++;
    if (css[end] === '}' && --depth === 0) break;
  }
  const body = css.slice(open + 1, end);
  // Inside @media the declarations sit one level deeper, in `:root:not(...) { ... }`.
  const inner = body.includes('{') ? body.slice(body.indexOf('{') + 1, body.lastIndexOf('}')) : body;
  return Object.fromEntries([...inner.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
}

const light = block(':root {');
const darkMedia = block('@media (prefers-color-scheme: dark)');
const darkHost = block(":root[data-theme='dark']");
const dark = { ...light, ...darkHost };

function luminance(hex) {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  assert.ok(m, `expected a #rrggbb colour, got ${hex}`);
  const [r, g, b] = [0, 2, 4].map((i) => {
    const c = parseInt(m[1].slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

test('the contrast helper matches known WCAG values', () => {
  assert.equal(contrast('#000000', '#ffffff').toFixed(1), '21.0');
  assert.equal(contrast('#e03131', '#ffffff').toFixed(2), '4.51');
});

const pairs = [
  ['--accent', '--accent-ink'],
  ['--good', '--good-ink'],
  ['--bad', '--bad-ink'],
  ['--fb-bg', '--fb-fg'],
  ['--fb-bg', '--fb-fg2'],
  ['--fb-bg2', '--fb-fg2'],
];
for (const [scheme, tokens] of [
  ['light', light],
  ['dark', dark],
]) {
  for (const [fill, ink] of pairs) {
    test(`${scheme}: ${ink} on ${fill} meets WCAG AA`, () => {
      const ratio = contrast(tokens[fill], tokens[ink]);
      assert.ok(ratio >= 4.5, `${ink} ${tokens[ink]} on ${fill} ${tokens[fill]} is ${ratio.toFixed(2)}:1, below 4.5:1`);
    });
  }
}

test('the two dark blocks declare the same tokens', () => {
  assert.deepEqual(darkMedia, darkHost);
});
