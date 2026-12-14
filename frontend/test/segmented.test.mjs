// The tier, pace, mode and travel-style switches (`segmented()` in frontend/src/ui/dom.ts) follow
// the WAI-ARIA radio group pattern: one tab stop (roving tabindex), arrows move and select, Home and
// End jump to the ends. The e2e's "arrow keys" step drives the same thing in a real browser in all
// three layouts; this file checks the logic and the markup with a minimal stand-in for the DOM.
import assert from 'node:assert/strict';
import { test } from 'node:test';

// Just enough DOM for `h()`: elements with attributes, classes, children, listeners and focus.
class FakeNode {}
class FakeElement extends FakeNode {
  constructor(tag) {
    super();
    this.tagName = tag.toUpperCase();
    this.attrs = new Map();
    this.className = '';
    this.children = [];
    this.listeners = {};
  }
  setAttribute(k, v) {
    this.attrs.set(k, String(v));
  }
  getAttribute(k) {
    return this.attrs.has(k) ? this.attrs.get(k) : null;
  }
  addEventListener(type, fn) {
    (this.listeners[type] ??= []).push(fn);
  }
  append(...kids) {
    this.children.push(...kids);
  }
  get textContent() {
    return this.children.map((c) => (typeof c === 'string' ? c : c.textContent)).join('');
  }
  focus() {
    globalThis.document.activeElement = this;
  }
  /** Fire an event; returns true when a listener called preventDefault. */
  fire(type, init = {}) {
    let prevented = false;
    const e = { type, target: this, altKey: false, ctrlKey: false, metaKey: false, ...init, preventDefault: () => (prevented = true) };
    for (const fn of this.listeners[type] ?? []) fn(e);
    return prevented;
  }
}
globalThis.Node = FakeNode;
globalThis.document = { activeElement: null, createElement: (tag) => new FakeElement(tag) };

const { radioKeyTarget, segmented } = await import('../src/ui/dom.ts');

const TIERS = [
  { value: 'budget', text: 'Budget $1,200' },
  { value: 'mid', text: 'Mid $2,400' },
  { value: 'luxury', text: 'Luxury $5,100' },
];

/** A tier group starting at `current`, recording every pick. */
function group(current = 'mid') {
  const picks = [];
  const el = segmented('Budget tier', TIERS, current, (v) => picks.push(v));
  const buttons = el.children;
  const state = () => buttons.map((b) => `${b.textContent.split(' ')[0]}:${b.getAttribute('aria-checked')}/${b.getAttribute('tabindex')}${b.className === 'on' ? '/on' : ''}`);
  return { el, buttons, picks, state };
}

test('radioKeyTarget: arrows move and wrap, Home and End jump, other keys are ignored', () => {
  assert.equal(radioKeyTarget('ArrowRight', 0, 3), 1);
  assert.equal(radioKeyTarget('ArrowDown', 1, 3), 2);
  assert.equal(radioKeyTarget('ArrowRight', 2, 3), 0, 'wraps from the last to the first');
  assert.equal(radioKeyTarget('ArrowLeft', 2, 3), 1);
  assert.equal(radioKeyTarget('ArrowUp', 0, 3), 2, 'wraps from the first to the last');
  assert.equal(radioKeyTarget('Home', 2, 3), 0);
  assert.equal(radioKeyTarget('End', 0, 3), 2);
  for (const key of ['Enter', ' ', 'Tab', 'a', 'PageDown']) assert.equal(radioKeyTarget(key, 1, 3), undefined, key);
  assert.equal(radioKeyTarget('ArrowRight', 0, 1), 0, 'a single option stays put');
  assert.equal(radioKeyTarget('ArrowRight', 0, 0), undefined);
});

test('the group is a labelled radiogroup with one tab stop, on the checked option', () => {
  const { el, buttons, state } = group('mid');
  assert.equal(el.getAttribute('role'), 'radiogroup');
  assert.equal(el.getAttribute('aria-label'), 'Budget tier');
  assert.equal(el.className, 'seg');
  for (const b of buttons) {
    assert.equal(b.getAttribute('role'), 'radio');
    assert.equal(b.getAttribute('type'), 'button');
    assert.equal(b.getAttribute('aria-pressed'), null, 'radios use aria-checked, not aria-pressed');
  }
  assert.deepEqual(state(), ['Budget:false/-1', 'Mid:true/0/on', 'Luxury:false/-1']);
  // A value that matches no option still leaves exactly one tab stop: the first option.
  const odd = segmented('Pace', TIERS, 'nope', () => undefined);
  assert.deepEqual(odd.children.map((b) => b.getAttribute('tabindex')), ['0', '-1', '-1']);
});

test('arrow keys move focus and select; Home and End jump; each move re-plans once', () => {
  const { buttons, picks, state } = group('mid');
  assert.equal(buttons[1].fire('keydown', { key: 'ArrowRight' }), true, 'the arrow does not scroll the page');
  assert.equal(document.activeElement, buttons[2]);
  assert.deepEqual(state(), ['Budget:false/-1', 'Mid:false/-1', 'Luxury:true/0/on']);
  buttons[2].fire('keydown', { key: 'ArrowRight' });
  assert.equal(document.activeElement, buttons[0], 'wraps to the first');
  buttons[0].fire('keydown', { key: 'End' });
  assert.equal(document.activeElement, buttons[2]);
  buttons[2].fire('keydown', { key: 'Home' });
  assert.equal(document.activeElement, buttons[0]);
  buttons[0].fire('keydown', { key: 'ArrowUp' });
  assert.equal(document.activeElement, buttons[2], 'Up wraps to the last');
  buttons[2].fire('keydown', { key: 'ArrowLeft' });
  assert.equal(document.activeElement, buttons[1]);
  assert.deepEqual(picks, ['luxury', 'budget', 'luxury', 'budget', 'luxury', 'mid']);
  assert.deepEqual(state(), ['Budget:false/-1', 'Mid:true/0/on', 'Luxury:false/-1']);
});

test('keys that are not for the group, and modified arrows, are left alone', () => {
  const { buttons, picks, state } = group('budget');
  const before = state();
  for (const init of [{ key: 'Tab' }, { key: 'Enter' }, { key: 'ArrowRight', altKey: true }, { key: 'ArrowLeft', metaKey: true }, { key: 'Home', ctrlKey: true }]) {
    assert.equal(buttons[0].fire('keydown', init), false, JSON.stringify(init));
  }
  assert.deepEqual(picks, []);
  assert.deepEqual(state(), before);
});

test('a click (or Space/Enter, which click a button) selects; the checked option does not re-plan', () => {
  const { buttons, picks, state } = group('budget');
  buttons[0].fire('click');
  assert.deepEqual(picks, [], 'clicking the current choice is a no-op');
  buttons[2].fire('click');
  assert.deepEqual(picks, ['luxury']);
  assert.deepEqual(state(), ['Budget:false/-1', 'Mid:false/-1', 'Luxury:true/0/on']);
  // Home on the first option when it is already checked moves nothing and plans nothing.
  const g = group('budget');
  g.buttons[0].fire('keydown', { key: 'Home' });
  assert.deepEqual(g.picks, []);
});
