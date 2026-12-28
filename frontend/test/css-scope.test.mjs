// Style isolation between layouts, checked on the source files:
//  - every rule in themes/<id>.css is scoped to that theme's panel, so it cannot style another layout;
//  - style.css (the shared base) styles only tokens, page chrome, focus rings and the shared
//    components from ui/dom.ts, ui/reorder.ts, ui/mustsee.ts and ui/live.ts, so a new layout inherits none of Classic's (or any theme's) look;
//  - every theme module is registered in the app and in scripts/themes.mjs (preview, layout, a11y).
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { themes as scriptThemes } from '../../scripts/themes.mjs';

const src = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
const themeDir = join(src, 'themes');

/** Selectors of every style rule, including rules nested in @media. Comments are dropped. */
function selectors(css) {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const out = [];
  let prelude = '';
  for (const ch of text) {
    if (ch === '{') {
      const p = prelude.trim();
      if (p && !p.startsWith('@')) out.push(...splitTopLevel(p));
      prelude = '';
    } else if (ch === '}' || ch === ';') {
      prelude = '';
    } else {
      prelude += ch;
    }
  }
  return out.map((s) => s.trim().replace(/\s+/g, ' '));
}

function splitTopLevel(list) {
  const parts = [];
  let depth = 0;
  let cur = '';
  for (const ch of list) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) {
      parts.push(cur);
      cur = '';
    } else cur += ch;
  }
  parts.push(cur);
  return parts;
}

const themeIds = readdirSync(themeDir)
  .filter((f) => f.endsWith('.ts'))
  .map((f) => f.slice(0, -3));

test('the selector parser sees rules inside @media and splits only top-level commas', () => {
  assert.deepEqual(selectors('/* x { } */ a, b:where(.c, .d) { x: 1 } @media print { .e { y: 2 } }'), ['a', 'b:where(.c, .d)', '.e']);
});

for (const file of readdirSync(themeDir).filter((f) => f.endsWith('.css'))) {
  const id = file.slice(0, -4);
  test(`themes/${file}: every rule is scoped to .panel[data-theme-id="${id}"]`, () => {
    const scope = new RegExp(`^(:where\\()?\\.panel\\[data-theme-id=(['"]?)${id}\\2\\]\\)?(?=[\\s.:\\[>~+]|$)`);
    const list = selectors(readFileSync(join(themeDir, file), 'utf8'));
    assert.ok(list.length > 0);
    const loose = list.filter((s) => !scope.test(s));
    assert.deepEqual(loose, [], `unscoped selectors in themes/${file}`);
    // A theme must not reach other themes' panels or the shared chrome.
    const reaching = list.filter(
      (s) =>
        [...s.matchAll(/data-theme-id=(['"]?)([\w-]+)\1/g)].some((m) => m[2] !== id) ||
        /:root|(^|[\s>~+(])(body|html)\b|#app|\.globe|\.toast/.test(s),
    );
    assert.deepEqual(reaching, [], `themes/${file} styles something outside its panel`);
  });

  test(`themes/${file} takes its colours from the tokens (literal colours only in print rules)`, () => {
    // A literal colour skips the dark scheme and the host's palette: that is how the dark "over
    // budget" badge fell to 4.18:1. Paper is always white, so print rules may name colours.
    let text = readFileSync(join(themeDir, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    for (let at = text.indexOf('@media print'); at >= 0; at = text.indexOf('@media print')) {
      let depth = 0;
      let end = text.indexOf('{', at);
      for (; end < text.length; end++) {
        if (text[end] === '{') depth++;
        if (text[end] === '}' && --depth === 0) break;
      }
      text = text.slice(0, at) + text.slice(end + 1);
    }
    const literals = text.match(/#[0-9a-f]{3,8}\b|\b(rgba?|hsla?)\(/gi) ?? [];
    assert.deepEqual(literals, [], `themes/${file} uses literal colours: add or reuse a token in style.css`);
  });

  test(`themes/${file} is imported by its own theme module only`, () => {
    const importers = readdirSync(themeDir)
      .filter((f) => f.endsWith('.ts'))
      .filter((f) => readFileSync(join(themeDir, f), 'utf8').includes(`'./${file}'`));
    assert.deepEqual(importers, [`${id}.ts`]);
  });
}

test('style.css styles only tokens, chrome, focus rings and the shared ui/dom.ts components', () => {
  // Classes main.ts or ui/dom.ts put in the document for every theme. Anything else is a theme's.
  const shared = new Set(['globe', 'toast', 'show', 'busy', 'fs', 'panel', 'seg', 'on', 'themepick', 'empty', 'sr-only', 'skeleton', 'live', 'sk', 'sk-line', 'sk-title', 'sk-row', 'sk-pill', 'sk-card', 'mv', 'grip', 'dragging', 'pin', 'stopctl', 'livecard', 'livehead', 'livebadge', 'livelist', 'livesrc']);
  const list = selectors(readFileSync(join(src, 'style.css'), 'utf8'));
  const foreign = list.filter((s) => (s.match(/\.[\w-]+/g) ?? []).some((c) => !shared.has(c.slice(1))));
  assert.deepEqual(foreign, [], 'style.css styles classes a theme owns: move these rules into themes/<id>.css');
  // Bare element selectors would reach into every theme's markup; only page-level ones are allowed
  // (`button` appears only in the print rule that keeps every control off paper; the focus rings
  // are shared chrome and cover Compact's <summary> disclosures too).
  const elements = list.filter((s) => /^[a-z][\w-]*(\s|$)/.test(s) && !/^(body|a|button)$/.test(s) && !/^(button|select|summary):focus-visible$/.test(s));
  assert.deepEqual(elements, [], 'style.css styles theme markup by element');
});

test('every theme module is registered in the app and in scripts/themes.mjs', () => {
  const registry = readFileSync(join(src, 'ui', 'registry.ts'), 'utf8');
  for (const id of themeIds) {
    const module = readFileSync(join(themeDir, `${id}.ts`), 'utf8');
    assert.match(module, new RegExp(`id: '${id}'`), `themes/${id}.ts should declare id '${id}'`);
    assert.ok(registry.includes(`'../themes/${id}'`), `ui/registry.ts does not import themes/${id}`);
  }
  assert.deepEqual(
    scriptThemes.map((t) => t.id).sort(),
    [...themeIds].sort(),
    'scripts/themes.mjs must list the same layouts as frontend/src/themes',
  );
});
