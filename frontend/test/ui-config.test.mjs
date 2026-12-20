// The theme seam is the newest part of the view and the one hosts can configure, so its
// precedence rules get their own tests. `config.ts` touches window/document only when called,
// which lets these run in Node with a small stub.
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { DEFAULT_NARROW_RULE, isAutomatic, narrowRule, rememberTheme, reorderEnabled, resolveTheme, resolveThemeId } from '../src/ui/config.ts';

const KEY = 'tripcanvas.ui.theme';
let store;

function install({ search = '', saved, meta, injected, width, narrowMeta, narrowInjected, reorderMeta, reorderInjected, throwOnGet = false, throwOnSet = false } = {}) {
  store = new Map();
  if (saved !== undefined) store.set(KEY, saved);
  globalThis.window = {
    location: { search },
    innerWidth: width,
    localStorage: {
      getItem(key) {
        if (throwOnGet) throw new Error('storage blocked');
        return store.get(key) ?? null;
      },
      setItem(key, value) {
        if (throwOnSet) throw new Error('storage blocked');
        store.set(key, value);
      },
    },
  };
  if (injected !== undefined) globalThis.window.TRIPCANVAS_UI_THEME = injected;
  if (narrowInjected !== undefined) globalThis.window.TRIPCANVAS_UI_NARROW = narrowInjected;
  if (reorderInjected !== undefined) globalThis.window.TRIPCANVAS_UI_REORDER = reorderInjected;
  globalThis.document = {
    querySelector: (selector) => {
      if (meta !== undefined && selector.includes('tripcanvas-ui-theme')) return { content: meta };
      if (narrowMeta !== undefined && selector.includes('tripcanvas-ui-narrow')) return { content: narrowMeta };
      if (reorderMeta !== undefined && selector.includes('tripcanvas-ui-reorder')) return { content: reorderMeta };
      return null;
    },
  };
}

beforeEach(() => install());

test('the URL overrides every other source and is not persisted', () => {
  install({ search: '?theme=timeline', saved: 'classic', meta: 'classic', injected: 'classic' });
  assert.equal(resolveThemeId('classic'), 'timeline');
  assert.equal(store.get(KEY), 'classic');
});

test('a saved choice outranks the meta tag and the window hook', () => {
  install({ saved: 'timeline', meta: 'classic', injected: 'classic' });
  assert.equal(resolveThemeId('classic'), 'timeline');
});

test('the meta tag outranks the window hook', () => {
  install({ meta: 'timeline', injected: 'classic' });
  assert.equal(resolveThemeId('classic'), 'timeline');
});

test('the window hook is the last override before the default', () => {
  install({ injected: 'timeline' });
  assert.equal(resolveThemeId('classic'), 'timeline');
});

test('with nothing configured the built-in default wins', () => {
  install();
  assert.equal(resolveThemeId('classic'), 'classic');
  assert.equal(resolveThemeId('timeline'), 'timeline');
});

test('an empty ?theme= is ignored rather than selecting nothing', () => {
  install({ search: '?theme=', meta: 'timeline' });
  assert.equal(resolveThemeId('classic'), 'timeline');
});

test('unrelated query parameters leave the choice alone', () => {
  install({ search: '?days=7&theme=timeline', saved: 'classic' });
  assert.equal(resolveThemeId('classic'), 'timeline');
});

test('blocked storage falls through to the configured default', () => {
  install({ meta: 'timeline', throwOnGet: true });
  assert.equal(resolveThemeId('classic'), 'timeline');
});

test('rememberTheme stores the choice under the documented key', () => {
  install();
  rememberTheme('timeline');
  assert.equal(store.get(KEY), 'timeline');
});

test('rememberTheme never throws when storage is blocked', () => {
  install({ throwOnSet: true });
  assert.doesNotThrow(() => rememberTheme('timeline'));
});

// ---------- the narrow-host rule (step 5) ----------

test('a narrow frame with nothing configured gets the narrow layout', () => {
  install({ width: 360 });
  assert.deepEqual(resolveTheme('classic'), { id: 'timeline', source: 'narrow' });
  install({ width: DEFAULT_NARROW_RULE.maxWidth });
  assert.equal(resolveThemeId('classic'), 'timeline', 'the limit itself counts as narrow');
});

test('a wide frame keeps the built-in default', () => {
  install({ width: DEFAULT_NARROW_RULE.maxWidth + 1 });
  assert.deepEqual(resolveTheme('classic'), { id: 'classic', source: 'default' });
});

test('an unknown width (0 or missing) never triggers the narrow pick', () => {
  install({ width: 0 });
  assert.equal(resolveThemeId('classic'), 'classic');
  install();
  assert.equal(resolveThemeId('classic'), 'classic');
});

test('an explicit user choice beats the narrow pick: the URL and a saved choice', () => {
  install({ width: 320, search: '?theme=classic' });
  assert.deepEqual(resolveTheme('classic'), { id: 'classic', source: 'url' });
  install({ width: 320, saved: 'classic' });
  assert.deepEqual(resolveTheme('classic'), { id: 'classic', source: 'saved' });
});

test("the embedder's configured default beats the narrow pick: meta tag and window hook", () => {
  install({ width: 320, meta: 'classic' });
  assert.deepEqual(resolveTheme('classic'), { id: 'classic', source: 'meta' });
  install({ width: 320, injected: 'classic' });
  assert.deepEqual(resolveTheme('classic'), { id: 'classic', source: 'window' });
});

test('blocked storage still reaches the narrow pick', () => {
  install({ width: 320, throwOnGet: true });
  assert.equal(resolveThemeId('classic'), 'timeline');
});

test('the width can be passed in, for callers that measure the frame themselves', () => {
  install({ width: 1000 });
  assert.equal(resolveThemeId('classic', 300), 'timeline');
  assert.equal(resolveThemeId('classic', 900), 'classic');
});

test('the narrow rule can be switched off', () => {
  for (const off of ['off', 'OFF', 'none', 'false']) {
    install({ width: 320, narrowMeta: off });
    assert.equal(narrowRule(), null, off);
    assert.equal(resolveThemeId('classic'), 'classic', off);
  }
  install({ width: 320, narrowInjected: false });
  assert.equal(resolveThemeId('classic'), 'classic');
});

test('the narrow rule takes a theme, a width, or both', () => {
  install({ width: 600, narrowMeta: 'timeline 640' });
  assert.deepEqual(narrowRule(), { theme: 'timeline', maxWidth: 640 });
  assert.equal(resolveThemeId('classic'), 'timeline');
  install({ width: 380, narrowMeta: '360px' });
  assert.deepEqual(narrowRule(), { theme: 'timeline', maxWidth: 360 });
  assert.equal(resolveThemeId('classic'), 'classic', '380 px is wider than the configured 360 px');
  install({ width: 320, narrowInjected: 'compact' });
  assert.deepEqual(resolveTheme('classic'), { id: 'compact', source: 'narrow' });
  install({ width: 320, narrowInjected: { theme: 'compact', maxWidth: 400 } });
  assert.deepEqual(narrowRule(), { theme: 'compact', maxWidth: 400 });
});

test('the meta tag outranks the window hook for the narrow rule too', () => {
  install({ width: 320, narrowMeta: 'off', narrowInjected: 'timeline' });
  assert.equal(narrowRule(), null);
});

test('an unreadable narrow config keeps the default rule', () => {
  install({ width: 320, narrowInjected: { theme: 42, maxWidth: -5 } });
  assert.deepEqual(narrowRule(), DEFAULT_NARROW_RULE);
  install({ width: 320, narrowMeta: '   ' });
  assert.deepEqual(narrowRule(), DEFAULT_NARROW_RULE);
});

test('only the narrow pick and the default are automatic', () => {
  assert.deepEqual(
    ['url', 'saved', 'meta', 'window', 'narrow', 'default'].map(isAutomatic),
    [false, false, false, false, true, true],
  );
});

// The reorder switch (round 10): off unless the URL, the host page or the embedder turns it on.
test('the reorder switch is off by default', () => {
  install();
  assert.equal(reorderEnabled(), false);
  install({ search: '?theme=classic', meta: 'compact', narrowMeta: 'off' });
  assert.equal(reorderEnabled(), false);
});

test('the reorder switch: URL, then meta tag, then window hook', () => {
  for (const on of ['on', 'true', '1', 'yes', 'ON']) {
    install({ search: `?reorder=${on}` });
    assert.equal(reorderEnabled(), true, on);
  }
  install({ reorderMeta: 'on' });
  assert.equal(reorderEnabled(), true);
  install({ reorderInjected: true });
  assert.equal(reorderEnabled(), true);
  install({ reorderInjected: 'on' });
  assert.equal(reorderEnabled(), true);
  // A higher source turns it off again; an unreadable value is skipped.
  install({ search: '?reorder=off', reorderMeta: 'on', reorderInjected: true });
  assert.equal(reorderEnabled(), false);
  install({ reorderMeta: 'off', reorderInjected: true });
  assert.equal(reorderEnabled(), false);
  install({ search: '?reorder=maybe', reorderMeta: 'nonsense', reorderInjected: 1 });
  assert.equal(reorderEnabled(), false);
  install({ search: '?reorder=maybe', reorderInjected: 'yes' });
  assert.equal(reorderEnabled(), true);
});
