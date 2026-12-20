// Reordering days and stops (round 10), behind the `reorder` switch (`reorderEnabled()` in
// ui/config.ts, off by default). Two halves:
//  - `planMove()` is pure: it turns "move this stop or day" into the `order` a re-plan sends to
//    `plan_trip`, plus the words for screen readers and for the model once the new plan lands.
//  - `stopMover()` / `dayMover()` build the controls every layout places: Earlier / Later buttons
//    (44 px touch targets, Alt+Up / Alt+Down on them too) and a drag grip for pointer and touch.
// The server re-plans every move, so times, travel and the budget always come from the engine.
import type { DayOrder, Trip } from '../../../backend/src/types';
import { h } from './dom';
import type { MoveRequest, ThemeActions } from './types';

/** What a move asks the server for, and what to say when the new plan is on screen. */
export interface PlannedMove {
  /** The whole `order` to send with the trip's request. */
  order: DayOrder[];
  /** For screen readers once the new plan lands, read from it (times may have changed). */
  announce(next: Trip): string;
  /** First words of the note to the model (`ui/update-model-context`). */
  note: string;
  /** For a day move: the day number it lands on, so focus can follow it (stops are matched by name). */
  focusDay?: number;
}

const ordinal = (n: number): string => {
  const s = n % 100 >= 11 && n % 100 <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
  return `${n}${s}`;
};

function moved<T>(list: T[], from: number, to: number): T[] {
  const out = list.slice();
  const [x] = out.splice(from, 1);
  out.splice(to, 0, x);
  return out;
}

/**
 * The order a move asks for, or undefined when there is nothing to move (an index out of range,
 * a day in another city). It starts from what the trip shows; a sight the last plan could not fit
 * (it is in the echoed `order` but on no day) stays listed after the shown ones, so a move never
 * drops it from the traveller's order.
 */
export function planMove(t: Trip, m: MoveRequest): PlannedMove | undefined {
  const day = t.days.find((d) => d.day === m.day);
  if (!day) return undefined;
  const city = day.destinationId;
  const days = t.days.filter((d) => d.destinationId === city);
  const di = days.indexOf(day);
  const echoed = t.request.order?.find((o) => o.city === city);
  const shown = new Set(days.flatMap((d) => d.stops.map((s) => s.poiId)));
  let groups = days.map((d, i) => {
    const unfit = echoed && echoed.days.length === days.length ? echoed.days[i].filter((id) => !shown.has(id)) : [];
    return [...d.stops.map((s) => s.poiId), ...unfit];
  });
  const others = (t.request.order ?? []).filter((o) => o.city !== city);
  if (m.kind === 'stop') {
    const n = day.stops.length;
    if (m.from < 0 || m.from >= n || m.to < 0 || m.to >= n || m.from === m.to) return undefined;
    const stop = day.stops[m.from];
    groups = groups.map((g, i) => (i === di ? [...moved(g.slice(0, n), m.from, m.to), ...g.slice(n)] : g));
    return {
      order: [...others, { city, days: groups }],
      note: `The user moved ${stop.name} from the ${ordinal(m.from + 1)} to the ${ordinal(m.to + 1)} stop of day ${day.day} in ${day.city}, and the times were re-planned.`,
      announce: (next) => {
        const now = next.days.find((d) => d.day === day.day);
        const at = now?.stops.findIndex((s) => s.poiId === stop.poiId) ?? -1;
        if (!now || at < 0) return `${stop.name} no longer fits on day ${day.day}; see the notes.`;
        return `Moved ${stop.name} to stop ${at + 1} of ${now.stops.length} on day ${day.day}, now at ${now.stops[at].start}.`;
      },
    };
  }
  const dj = days.findIndex((d) => d.day === m.to);
  if (dj < 0 || dj === di) return undefined;
  groups = moved(groups, di, dj);
  return {
    order: [...others, { city, days: groups }],
    note: `The user moved day ${day.day} (${day.title}) to day ${m.to} in ${day.city}, and the days were re-planned in that order.`,
    announce: (next) => {
      const now = next.days.find((d) => d.day === m.to);
      return `Moved day ${day.day} to day ${m.to} of ${day.city}${now ? `: ${now.title}` : ''}.`;
    },
    focusDay: m.to,
  };
}

// ---------- a move made while the last one is still re-planning ----------

/**
 * A move that arrives while a call is in flight, kept by what moves and how far rather than by
 * index: the plan it was made on is about to be replaced, and an index from it can name a
 * different stop or day in the next one. Two quick Alt+Down presses on one stop must move that
 * stop twice, not move it once and then move its new neighbour back.
 */
export interface HeldMove {
  kind: 'stop' | 'day';
  /** The stop's poiId, or the day's city and stops (a day changes number when it moves). */
  key: string;
  /** How many places later (negative: earlier). */
  delta: number;
  /** For the status line when the move no longer applies. */
  label: string;
}

const dayKey = (d: Trip['days'][number]): string => `${d.destinationId}:${d.stops.map((s) => s.poiId).sort().join(',')}`;

/** What a move asks for, read against the plan the visitor saw when they made it. */
export function holdMove(t: Trip, m: MoveRequest): HeldMove | undefined {
  const day = t.days.find((d) => d.day === m.day);
  if (!day) return undefined;
  if (m.kind === 'stop') {
    const s = day.stops[m.from];
    if (!s || m.to === m.from) return undefined;
    return { kind: 'stop', key: s.poiId, delta: m.to - m.from, label: s.name };
  }
  const days = t.days.filter((d) => d.destinationId === day.destinationId);
  const to = days.findIndex((d) => d.day === m.to);
  const delta = to - days.indexOf(day);
  if (to < 0 || delta === 0) return undefined;
  return { kind: 'day', key: dayKey(day), delta, label: `day ${day.day}` };
}

/** A second move of the same item adds up (three quick presses move it three places); another item replaces it. */
export function mergeHeld(prev: HeldMove | undefined, next: HeldMove): HeldMove {
  return prev && prev.kind === next.kind && prev.key === next.key ? { ...prev, delta: prev.delta + next.delta } : next;
}

/**
 * The held move as a request on the plan now on screen, or undefined when it no longer applies
 * (the stop is gone, the day cannot be told apart from another, or the item is already at the end).
 */
export function resolveHeld(t: Trip, held: HeldMove): MoveRequest | undefined {
  if (held.kind === 'stop') {
    const day = t.days.find((d) => d.stops.some((s) => s.poiId === held.key));
    if (!day) return undefined;
    const from = day.stops.findIndex((s) => s.poiId === held.key);
    const to = Math.max(0, Math.min(day.stops.length - 1, from + held.delta));
    return to === from ? undefined : { kind: 'stop', day: day.day, from, to };
  }
  const found = t.days.filter((d) => dayKey(d) === held.key);
  if (found.length !== 1) return undefined;
  const days = t.days.filter((d) => d.destinationId === found[0].destinationId);
  const at = days.indexOf(found[0]);
  const to = Math.max(0, Math.min(days.length - 1, at + held.delta));
  return to === at ? undefined : { kind: 'day', day: found[0].day, to: days[to].day };
}

// ---------- the controls ----------

/** Alt+Up / Alt+Down on a mover button move the item too (Up and Down alone keep scrolling). */
function moveKeys(earlier: () => void, later: () => void): (e: KeyboardEvent) => void {
  return (e) => {
    if (!e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === 'ArrowUp') earlier();
    else if (e.key === 'ArrowDown') later();
    else return;
    e.preventDefault();
  };
}

/**
 * A drag grip for pointer and touch. The grip belongs to an item carrying `data-drag-group`; while
 * it is dragged the item follows the pointer, the item it would land next to is marked
 * (`data-drop="before" | "after"`), and on release `drop(index)` gets the new index among the
 * items of the same group. Escape or a cancelled pointer puts it back. Hidden from screen readers:
 * the Earlier / Later buttons beside it do the same from the keyboard.
 */
function grip(drop: (to: number) => void): HTMLElement {
  const el = h('span', { class: 'grip', 'aria-hidden': 'true', title: 'Drag to move' }, '⠿');
  el.addEventListener('pointerdown', (e: PointerEvent) => {
    if (e.button !== 0) return;
    const item = el.closest<HTMLElement>('[data-drag-group]');
    const scope = item?.closest('.panel') ?? item?.parentElement;
    if (!item || !scope) return;
    const group = item.dataset.dragGroup;
    const items = [...scope.querySelectorAll<HTMLElement>('[data-drag-group]')].filter((x) => x.dataset.dragGroup === group);
    const from = items.indexOf(item);
    if (from < 0 || items.length < 2) return;
    e.preventDefault();
    // Keep the moves coming to the grip when the pointer leaves it (a synthetic pointer has no capture).
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      // Moves over the grip itself still work.
    }
    const mids = items.map((x) => {
      const r = x.getBoundingClientRect();
      return r.top + r.height / 2;
    });
    const y0 = e.clientY;
    let to = from;
    item.classList.add('dragging');
    const mark = (): void => {
      items.forEach((x, i) => {
        if (i === to && to !== from) x.dataset.drop = to < from ? 'before' : 'after';
        else delete x.dataset.drop;
      });
    };
    const move = (ev: PointerEvent): void => {
      item.style.transform = `translateY(${ev.clientY - y0}px)`;
      to = from;
      mids.forEach((mid, i) => {
        if (i < from && ev.clientY < mid) to = Math.min(to, i);
        if (i > from && ev.clientY > mid) to = Math.max(to, i);
      });
      mark();
    };
    const end = (commit: boolean): void => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', cancel);
      window.removeEventListener('keydown', esc, true);
      item.classList.remove('dragging');
      item.style.transform = '';
      items.forEach((x) => delete x.dataset.drop);
      if (commit && to !== from) drop(to);
    };
    const up = (): void => end(true);
    const cancel = (): void => end(false);
    const esc = (ev: KeyboardEvent): void => {
      if (ev.key !== 'Escape') return;
      ev.preventDefault();
      end(false);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', cancel);
    window.addEventListener('keydown', esc, true);
  });
  return el;
}

/** Earlier / Later buttons; an end of the list disables its button (focus moves to the other one). */
function buttons(label: string, at: number, count: number, go: (to: number) => void, data: Record<string, string>): HTMLElement[] {
  const earlier = (): void => {
    if (at > 0) go(at - 1);
  };
  const later = (): void => {
    if (at < count - 1) go(at + 1);
  };
  const keys = moveKeys(earlier, later);
  return [
    h('button', { type: 'button', 'aria-label': `Move ${label} earlier`, title: 'Move earlier', disabled: at === 0, 'data-dir': 'up', ...data, onclick: earlier, onkeydown: keys }, '↑'),
    h('button', { type: 'button', 'aria-label': `Move ${label} later`, title: 'Move later', disabled: at === count - 1, 'data-dir': 'down', ...data, onclick: later, onkeydown: keys }, '↓'),
  ];
}

/**
 * The controls to move stop `index` of a day: put them inside the stop's `li`, which must carry
 * `stopDrag(d.day)` so the grip finds its neighbours. Null when the switch is off or the day has
 * one stop.
 */
export function stopMover(actions: ThemeActions, day: Trip['days'][number], index: number): HTMLElement | null {
  if (!actions.can('reorder') || day.stops.length < 2) return null;
  const s = day.stops[index];
  const go = (to: number): void => actions.move({ kind: 'stop', day: day.day, from: index, to });
  return h('div', { class: 'mv' }, grip(go), ...buttons(s.name, index, day.stops.length, go, { 'data-move-stop': s.poiId }));
}

/** Props for a stop's `li` when the switch is on: the drag group of its day. */
export const stopDrag = (actions: ThemeActions, day: number): Record<string, string> =>
  actions.can('reorder') ? { 'data-drag-group': `stops-${day}` } : {};

/**
 * The controls to move a day among its city's days: put them in the day's `section.day`, which
 * must carry `dayDrag(...)`. Null when the switch is off or the city has one day.
 */
export function dayMover(actions: ThemeActions, t: Trip, day: Trip['days'][number]): HTMLElement | null {
  if (!actions.can('reorder')) return null;
  const days = t.days.filter((d) => d.destinationId === day.destinationId);
  if (days.length < 2) return null;
  const at = days.indexOf(day);
  const go = (to: number): void => actions.move({ kind: 'day', day: day.day, to: days[to].day });
  return h(
    'div',
    { class: 'mv mv-day', role: 'group', 'aria-label': `Day ${day.day} order` },
    grip(go),
    ...buttons(`day ${day.day}`, at, days.length, go, { 'data-move-day': String(day.day) }),
  );
}

/** Props for a day's `section.day` when the switch is on: the drag group of its city. */
export const dayDrag = (actions: ThemeActions, day: Trip['days'][number]): Record<string, string> =>
  actions.can('reorder') ? { 'data-drag-group': `days-${day.destinationId}` } : {};
