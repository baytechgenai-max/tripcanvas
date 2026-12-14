// Shared by the view tests that render a layout: just enough DOM for `h()` and the themes
// (attributes, children, listeners, dataset, style), installed as globals on import, and a loader
// hook that resolves `.css` imports to an empty module (Vite bundles them; Node only needs them to
// load). No DOM library is installed and tests run offline, so this stays deliberately small.
import { register } from 'node:module';

register(
  'data:text/javascript,' +
    encodeURIComponent(
      `export async function load(url, context, next) {
        if (url.endsWith('.css')) return { format: 'module', source: '', shortCircuit: true };
        return next(url, context);
      }`,
    ),
);

export class FakeNode {}
export class FakeElement extends FakeNode {
  constructor(tag) {
    super();
    this.tagName = tag.toUpperCase();
    this.attrs = new Map();
    this.className = '';
    this.children = [];
    this.dataset = {};
    this.style = {};
    /** Listeners by event type, so a test can fire them. */
    this.listeners = {};
  }
  setAttribute(k, v) {
    this.attrs.set(k, String(v));
  }
  getAttribute(k) {
    return this.attrs.has(k) ? this.attrs.get(k) : null;
  }
  removeAttribute(k) {
    this.attrs.delete(k);
  }
  addEventListener(type, fn) {
    (this.listeners[type] ??= []).push(fn);
  }
  /** Call every listener for `type` with a minimal event. */
  fire(type, event = {}) {
    for (const fn of this.listeners[type] ?? []) fn({ type, target: this, ...event });
  }
  append(...kids) {
    this.children.push(...kids);
  }
  replaceChildren(...kids) {
    this.children = kids;
  }
  querySelector() {
    return null;
  }
  querySelectorAll() {
    return [];
  }
  closest() {
    return null;
  }
  get textContent() {
    return this.children.map((c) => (typeof c === 'string' ? c : c.textContent)).join('');
  }
  /** Every element below this one, depth first. */
  *all() {
    for (const c of this.children) {
      if (c instanceof FakeElement) {
        yield c;
        yield* c.all();
      }
    }
  }
}
globalThis.Node = FakeNode;
globalThis.document = { activeElement: null, createElement: (tag) => new FakeElement(tag) };
