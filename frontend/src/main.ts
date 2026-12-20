// The shared base comes first, so each theme's scoped sheet (imported by its module through the
// registry) follows it in the bundle.
import './style.css';
import { App, applyDocumentTheme, applyHostFonts, applyHostStyleVariables } from '@modelcontextprotocol/ext-apps';
import type { McpUiHostContext } from '@modelcontextprotocol/ext-apps';
import { Globe } from './globe';
import { isAutomatic, rememberTheme, reorderEnabled, resolveTheme } from './ui/config';
import { h, money } from './ui/dom';
import { kindOf, markOf, pickFocus } from './ui/focus';
import { describeLeg } from './ui/legs';
import { liveArgs } from './ui/live';
import type { FocusItem, FocusMark } from './ui/focus';
import { readModel } from './ui/model';
import { holdMove, mergeHeld, planMove, resolveHeld } from './ui/reorder';
import type { HeldMove, PlannedMove } from './ui/reorder';
import { DEFAULT_THEME_ID, themeById, themeInfos } from './ui/registry';
import type { MoveRequest, ThemeActions, ViewModel } from './ui/types';

// ---------- layout ----------
// The globe, the panel and the toast are shared by every theme: themes only own the panel's
// children. The globe, the MCP client, toasts and focus handling stay in this module.

const root = document.getElementById('app')!;
const canvas = h('canvas', {
  class: 'globe',
  // A role, so screen readers announce the name; "application" hands them the arrow keys.
  role: 'application',
  'aria-roledescription': 'globe',
  'aria-label': 'Globe showing the trip. Arrow keys rotate it, plus and minus zoom, N and P step through the cities.',
}) as HTMLCanvasElement;
const panel = h('div', { class: 'panel' });
const toastEl = h('div', { class: 'toast', role: 'status' });
// Names the city the N / P keys landed on, for screen readers (the ring on the globe shows it).
const globeStatus = h('p', { class: 'sr-only', role: 'status' });
// Says where a moved stop or day landed, once the re-planned trip is on screen (reorder switch).
const moveStatus = h('p', { class: 'sr-only', role: 'status', id: 'move-status' });
root.append(canvas, panel, toastEl, globeStatus, moveStatus);
/** The reorder switch, read once: off by default (ui/config.ts). */
const reorder = reorderEnabled();

const globe = new Globe(canvas);
const app = new App({ name: 'TripCanvas', version: '0.1.0' });
// The SDK catches an exception thrown in a handler (ontoolresult, ...) and passes it here; without
// this line it disappears without a trace. `npm run check:app` reads the console for it.
app.onerror = (e) => console.error(e);
const embedded = window.parent !== window;

// ---------- before the first result ----------
// A host shows the view as soon as the model calls a tool, so the first result is usually on its
// way: hold its place with the outline of an itinerary instead of an empty paragraph. The caption
// is a live region, so screen readers hear what is happening; the blocks themselves are hidden
// from them. Standalone (no host) the outline stays still, because nothing is coming.

const HINT = 'Ask for a trip, for example: plan 7 days in Tokyo and Kyoto in April, around $3,000, and we love food.';
const caption = h('p', { class: 'empty sk-caption', role: 'status' }, embedded ? 'Waiting for the trip…' : HINT);
const skeleton = h(
  'div',
  { class: embedded ? 'skeleton live' : 'skeleton', 'aria-hidden': 'true' },
  h('div', { class: 'sk sk-title' }),
  h('div', { class: 'sk sk-line' }),
  h('div', { class: 'sk-row' }, h('span', { class: 'sk sk-pill' }), h('span', { class: 'sk sk-pill' }), h('span', { class: 'sk sk-pill' })),
  h('div', { class: 'sk sk-card' }),
  h('div', { class: 'sk sk-card' }),
);
panel.append(
  // A heading for assistive tech only. It is not an <h1>: tests and hosts read a visible h1 as
  // "a result has rendered", and the theme's own h1 replaces this with the panel's children.
  h('div', { class: 'sr-only', role: 'heading', 'aria-level': '1' }, 'TripCanvas trip planner'),
  caption,
  skeleton,
);
if (embedded) panel.setAttribute('aria-busy', 'true');

/** Names what the model asked for, from the tool's arguments, while the result is on its way. */
function describeInput(args: Record<string, unknown> | undefined): string {
  const list = Array.isArray(args?.destinations) ? (args.destinations as unknown[]) : [];
  const names = list
    .map((d) => (typeof d === 'string' ? d : typeof d === 'object' && d && 'query' in d ? String((d as { query: unknown }).query) : ''))
    .filter(Boolean);
  if (!names.length) return args && ('month' in args || 'interests' in args || 'region' in args) ? 'Finding destinations…' : 'Planning…';
  const shown = names.length > 4 ? [...names.slice(0, 3), `${names.length - 3} more`] : names;
  const where = shown.length > 1 ? `${shown.slice(0, -1).join(', ')} and ${shown.at(-1)}` : shown[0];
  const days = typeof args?.days === 'number' && args.days > 0 ? `${args.days} day${args.days === 1 ? '' : 's'} in ` : '';
  return `Planning ${days}${where}…`;
}

/** What the current layout draws. The last tool result wins, whichever view it belongs to. */
let current: ViewModel | undefined;
/**
 * The chosen layout; the id is normalised so a stale value resolves to a real theme. An automatic
 * pick (the narrow-host rule or the default) is measured again at the first paint, when the
 * host has sized the frame, and then kept: the layout never flips under the visitor mid-trip.
 */
let themeChoice = resolveTheme(DEFAULT_THEME_ID);
let themeId = themeById(themeChoice.id).id;
let themeSettled = !isAutomatic(themeChoice.source);
let busy = false;
/**
 * The last request made while another was in flight. Only the newest is kept and it runs when the
 * current one lands, so two quick arrow presses in a switch end on the second choice instead of
 * dropping it. A re-plan is queued as its patch and applied to the plan on screen at that point.
 */
let queued: (() => void) | undefined;
/**
 * A move made while a call was in flight (keyboard only: the busy panel takes no pointer input),
 * kept by item and distance, not index, so it applies to the plan that lands (ui/reorder.ts).
 */
let held: HeldMove | undefined;
let toastTimer = 0;
let fullscreen = false;

function toast(message: string): void {
  toastEl.textContent = message;
  toastEl.classList.add('show');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toastEl.classList.remove('show'), 3500);
}

/**
 * Scroll to a day or an explore card. With `moveFocus` (the city strip, through the theme action)
 * keyboard focus follows to the card's heading, the way an in-page link works, so Tab continues
 * from the city that was picked instead of from the strip. A globe pick only scrolls: the globe
 * keeps focus so its arrow keys keep working.
 */
function scrollTo(id: string, moveFocus = false): void {
  const target = document.getElementById(id);
  if (!target) return;
  // A layout that folds its cards (Compact's days) opens the one the visitor jumped to.
  const fold = target.querySelector<HTMLDetailsElement>(':scope > details');
  if (fold && !fold.open) fold.open = true;
  const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  target.scrollIntoView({ behavior: still ? 'auto' : 'smooth', block: 'start' });
  if (!moveFocus) return;
  const heading = target.querySelector<HTMLElement>('h2, h3') ?? target;
  heading.setAttribute('tabindex', '-1');
  heading.focus({ preventScroll: true });
}

// ---------- server round trips ----------

function textOf(result: { content?: unknown }): string {
  const blocks = Array.isArray(result.content) ? (result.content as Array<{ type?: string; text?: string }>) : [];
  return blocks.find((b) => b.type === 'text')?.text ?? 'Something went wrong.';
}

// Re-rendering replaces the panel, so remember which control had focus and give focus back to it,
// or to the control that took its place (ui/focus.ts decides which).
const FOCUSABLE = 'button, select, summary';

/** The accessible name, else the first word of the text. A <summary> is matched by position only. */
const controlKey = (el: HTMLElement): string | undefined =>
  el.tagName === 'SUMMARY' ? undefined : (el.getAttribute('aria-label') ?? el.textContent?.trim().split(/[\s$]/)[0]);

function focusables(): { els: HTMLElement[]; items: FocusItem[] } {
  const els = [...panel.querySelectorAll<HTMLElement>(FOCUSABLE)];
  const items = els.map((el) => ({
    key: controlKey(el),
    kind: kindOf(el.tagName, el.getAttribute('class') ?? ''),
    // Not rendered (inside a closed <details>) or disabled: cannot take focus.
    usable: !el.hasAttribute('disabled') && el.getClientRects().length > 0,
  }));
  return { els, items };
}

function focusMark(): FocusMark | undefined {
  const el = document.activeElement;
  if (!(el instanceof HTMLElement) || !panel.contains(el)) return undefined;
  const { els, items } = focusables();
  return markOf(items, els.indexOf(el));
}

function restoreFocus(mark: FocusMark | undefined): void {
  if (!mark) return;
  const { els, items } = focusables();
  const i = pickFocus(items, mark);
  if (i >= 0) {
    // The same control stays where it was; a stand-in may be a little further down.
    els[i].focus({ preventScroll: items[i].key === mark.key });
    return;
  }
  // Nothing like the old control is left (say, a plan button on an explore card that became a
  // trip): start from the new view's heading rather than dropping focus on the document body.
  const heading = panel.querySelector<HTMLElement>('h1');
  if (!heading) return;
  heading.setAttribute('tabindex', '-1');
  heading.focus();
}

const callPlan = (args: Record<string, unknown>, done?: PlannedMove): Promise<void> => callTool('plan_trip', args, done);

/**
 * Redraw the last good result after a call that did not land, so a switch that already showed the
 * new choice (an arrow key in a tier or pace group selects as it moves) goes back to the truth.
 */
function resync(): void {
  const focused = focusMark();
  renderPanel();
  restoreFocus(focused);
}

/** Put focus on a moved day's button in the same direction, or the other one at an end of the list. */
function focusMovedDay(day: number, dir: string | undefined): void {
  const pick = (d: string | undefined) =>
    panel.querySelector<HTMLButtonElement>(`button[data-move-day="${day}"]${d ? `[data-dir="${d}"]` : ''}:not([disabled])`);
  (pick(dir) ?? pick(undefined))?.focus();
}

async function callTool(name: string, args: Record<string, unknown>, done?: PlannedMove): Promise<void> {
  if (busy) {
    queued = () => void callTool(name, args, done);
    return;
  }
  if (!embedded) {
    toast('Open this view inside an MCP Apps host to re-plan.');
    resync();
    return;
  }
  busy = true;
  root.classList.add('busy');
  // Says "wait" to assistive tech too: the panel is dimmed and takes no clicks until this lands.
  panel.setAttribute('aria-busy', 'true');
  try {
    const res = await app.callServerTool({ name, arguments: args });
    if (res.isError) {
      toast(textOf(res));
      resync();
      return;
    }
    // Read focus now rather than when the call started: the keyboard may have moved on meanwhile
    // (a second arrow press in the same switch), and the old panel is still in place until render.
    const focused = focusMark();
    const dir = document.activeElement instanceof HTMLElement ? document.activeElement.dataset.dir : undefined;
    if (!render(res.structuredContent)) {
      resync();
      return;
    }
    restoreFocus(focused);
    const t = current && current.kind === 'trip' ? current.trip : undefined;
    // A moved day changes number, so its buttons are found by the day it landed on, not by name.
    if (done?.focusDay !== undefined && focused) focusMovedDay(done.focusDay, dir);
    if (t && done) moveStatus.textContent = done.announce(t);
    if (t) {
      // Keep the model in sync with what the user changed in the UI.
      const moved = done
        ? `${done.note} Their order of days and stops is in the trip's request.order: pass it back to plan_trip to keep it. `
        : '';
      const text = `${moved}The user adjusted the plan in the TripCanvas view. Current plan: ${t.title}, ${t.budget.tier} budget, ${t.pace} pace${t.request.travelMode === 'train' ? ', by train between cities' : ''}, estimated total ${money(t.budget.total)}.`;
      app.updateModelContext({ content: [{ type: 'text', text }] }).catch(() => undefined);
    }
  } catch (e) {
    toast(e instanceof Error ? e.message : String(e));
    resync();
  } finally {
    busy = false;
    root.classList.remove('busy');
    panel.removeAttribute('aria-busy');
    const next = queued;
    queued = undefined;
    // A held move that a newer request replaced is dropped with it.
    if (next !== moveHeld) held = undefined;
    next?.();
  }
}

/** Re-plan from the echoed request, so a patch never has to restate the whole trip. */
function replan(patch: Record<string, unknown>): void {
  if (busy) {
    // Applied to whatever plan is on screen when the current call lands, not the one now.
    queued = () => replan(patch);
    return;
  }
  if (current?.kind === 'trip') void callPlan({ ...current.trip.request, ...liveArgs(current.trip), ...patch });
}

/** Re-plan with a stop or a day moved (the reorder switch); waits like a re-plan when busy. */
function move(m: MoveRequest): void {
  if (current?.kind !== 'trip') return;
  if (busy) {
    // Read against the plan the visitor sees now; applied to the one that lands (see `held`).
    const h = holdMove(current.trip, m);
    if (!h) return;
    held = mergeHeld(held, h);
    queued = moveHeld;
    moveStatus.textContent = `Moving ${h.label} once the current change lands.`;
    return;
  }
  held = undefined;
  const planned = planMove(current.trip, m);
  if (planned) void callPlan({ ...current.trip.request, ...liveArgs(current.trip), order: planned.order }, planned);
}

/** Run the held move on the plan now on screen, or say why it no longer applies. */
function moveHeld(): void {
  const h = held;
  held = undefined;
  if (!h || current?.kind !== 'trip') return;
  const m = resolveHeld(current.trip, h);
  if (m) move(m);
  else moveStatus.textContent = `Did not move ${h.label}: it cannot go further that way in the new plan.`;
}

async function exportTrip(format: 'ics' | 'markdown'): Promise<void> {
  const t = current?.kind === 'trip' ? current.trip : undefined;
  if (!t) return;
  if (!embedded) {
    toast('Open this view inside an MCP Apps host to export.');
    return;
  }
  if (format === 'ics' && !t.startDate) {
    toast('Tell the assistant your start date to export a calendar.');
    return;
  }
  if (!app.getHostCapabilities()?.downloadFile) {
    toast('This host cannot save files. Ask the assistant to export the trip instead.');
    return;
  }
  try {
    const res = await app.callServerTool({
      name: 'export_trip',
      arguments: { ...t.request, style: t.budget.tier, format },
    });
    if (res.isError) {
      toast(textOf(res));
      return;
    }
    const file = res.structuredContent as { filename: string; mimeType: string; text: string } | undefined;
    if (!file) return;
    const saved = await app.downloadFile({
      contents: [{ type: 'resource', resource: { uri: `file:///${file.filename}`, mimeType: file.mimeType, text: file.text } }],
    });
    toast(saved.isError ? 'Download cancelled.' : `Saved ${file.filename}`);
  } catch (e) {
    toast(e instanceof Error ? e.message : String(e));
  }
}

async function toggleFullscreen(): Promise<void> {
  try {
    const res = await app.requestDisplayMode({ mode: fullscreen ? 'inline' : 'fullscreen' });
    fullscreen = res.mode === 'fullscreen';
    root.classList.toggle('fs', fullscreen);
    // Re-draw with the new mode so the button label and any layout follow it. Only the panel
    // changes: re-fitting the globe here would throw away the view the visitor had set up.
    // "Full screen" becomes "Exit full screen": focus follows it to the same spot.
    const focused = focusMark();
    renderPanel();
    restoreFocus(focused);
  } catch (e) {
    toast(e instanceof Error ? e.message : String(e));
  }
}

// ---------- themes ----------

function buildActions(): ThemeActions {
  return {
    plan: (args) => void callPlan(args),
    explore: (args) => void callTool('explore_destinations', args),
    replan,
    move,
    exportTrip: (format) => void exportTrip(format),
    requestFullscreen: () => void toggleFullscreen(),
    setTheme: (id) => {
      if (!themeInfos.some((t) => t.id === id)) return;
      const focused = focusMark();
      rememberTheme(id);
      themeId = id;
      themeChoice = { id, source: 'saved' };
      themeSettled = true;
      // Switch in place: the globe keeps its rotation and zoom, only the panel changes layout.
      renderPanel();
      // The picker was just replaced along with the panel; keep the keyboard there.
      restoreFocus(focused);
    },
    focusCity: (lat, lon) => globe.focus(lat, lon),
    scrollTo: (id) => scrollTo(id, true),
    describeLeg,
    can: (feature) => {
      if (feature === 'reorder') return reorder;
      if (feature === 'fullscreen') return Boolean(embedded && app.getHostContext()?.availableDisplayModes?.includes('fullscreen'));
      return Boolean(embedded && app.getHostCapabilities()?.downloadFile);
    },
    themes: themeInfos,
    currentTheme: themeId,
  };
}

/** Redraw the panel for the current model and layout, leaving the globe untouched. */
function renderPanel(): void {
  if (!current) return;
  if (!themeSettled) {
    themeChoice = resolveTheme(DEFAULT_THEME_ID);
    themeSettled = true;
    themeId = themeChoice.id;
  }
  const theme = themeById(themeId);
  themeId = theme.id;
  // `data-theme-id` is the hook for a theme's own scoped CSS; `data-fs` carries the display
  // mode, which no action exposes (both layouts label the same full-screen button).
  // `data-theme-source` says why this layout was chosen (url, saved, meta, window, narrow, default).
  panel.dataset.themeId = theme.id;
  panel.dataset.themeSource = themeChoice.source;
  panel.dataset.fs = fullscreen ? 'true' : 'false';
  panel.removeAttribute('aria-busy');
  theme.render(panel, current, buildActions());
}

/** Hand the current model to the chosen theme and point the globe at the same cities. */
function paint(): void {
  if (!current) return;
  if (current.kind === 'trip') {
    const t = current.trip;
    globe.set(t.cities.map((c) => ({ lat: c.lat, lon: c.lon, label: c.name })), true);
    globe.onpick = (i, source) => {
      scrollTo(`city-${t.cities[i].id}`);
      if (source === 'key') globeStatus.textContent = `${t.cities[i].name}, city ${i + 1} of ${t.cities.length}`;
    };
  } else {
    const r = current.explore;
    globe.set(r.results.map((x) => ({ lat: x.lat, lon: x.lon, label: x.name })), false);
    globe.onpick = (i, source) => {
      scrollTo(`x-${r.results[i].id}`);
      if (source === 'key') globeStatus.textContent = `${r.results[i].name}, ${i + 1} of ${r.results.length}`;
    };
  }
  renderPanel();
}

/**
 * Show a tool result. Anything but a trip or an explore list is ignored; a malformed one (see
 * `readModel`) keeps what is on screen and says so, rather than throwing inside a layout and
 * leaving the placeholder spinning. Returns whether the result is now on screen.
 */
function render(data: unknown): boolean {
  const model = readModel(data);
  if (!model) return false;
  if ('error' in model) {
    console.warn(`TripCanvas: result not shown, ${model.error} does not fit`);
    toast('This result could not be shown: it is incomplete or malformed.');
    if (!current) {
      skeleton.classList.remove('live');
      panel.removeAttribute('aria-busy');
      caption.textContent = HINT;
    }
    return false;
  }
  current = model;
  paint();
  return true;
}

// ---------- host wiring ----------

function applyContext(ctx: McpUiHostContext | undefined): void {
  if (!ctx) return;
  if (ctx.theme) applyDocumentTheme(ctx.theme);
  if (ctx.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
  if (ctx.styles?.css?.fonts) applyHostFonts(ctx.styles.css.fonts);
  globe.refresh();
}

app.ontoolinput = (params) => {
  // Only the placeholder narrates the request; once a trip is on screen it stays until the result.
  if (!current) caption.textContent = describeInput(params.arguments as Record<string, unknown> | undefined);
};
app.ontoolcancelled = () => {
  if (current) return;
  skeleton.classList.remove('live');
  panel.removeAttribute('aria-busy');
  caption.textContent = `The request was cancelled. ${HINT}`;
};
app.ontoolresult = (result) => {
  if (result.isError) {
    toast(textOf(result));
    // Nothing to show yet: stop the placeholder from promising a result.
    if (!current) {
      skeleton.classList.remove('live');
      panel.removeAttribute('aria-busy');
      caption.textContent = HINT;
    }
  } else render(result.structuredContent);
};
app.onhostcontextchanged = (ctx) => applyContext(ctx);

if (embedded) {
  app
    .connect()
    .then(() => applyContext(app.getHostContext()))
    .catch((e: unknown) => toast(e instanceof Error ? e.message : String(e)));
} else {
  // Standalone (local preview and tests): feed data with window.tripcanvas.render(...); pins()
  // says where the globe drew each city, so a test can click one.
  (window as unknown as { tripcanvas: unknown }).tripcanvas = { render, pins: () => globe.pins() };
}
