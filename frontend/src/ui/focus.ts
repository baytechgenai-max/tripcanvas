// Where keyboard focus goes after the panel is re-rendered. Every re-plan and every layout switch
// replaces the panel's children, so the focused control is destroyed; main.ts records a mark for
// it before the render and asks `pickFocus` which new control should take focus after it.
//
// The choice is pure (descriptors in, an index out) so it is unit-tested without a DOM
// (frontend/test/focus.test.mjs); the e2e checks the real thing in all three layouts.

/** A focusable control in the panel, as far as the choice is concerned. */
export interface FocusItem {
  /** Accessible name or first word of the text: stable across a re-render ("Luxury $5,210" → "Luxury"). */
  key?: string;
  /** Element name plus its classes without state classes, e.g. "button.x" or "button.ghost". */
  kind: string;
  /** Rendered and enabled: a control inside a closed <details> or a disabled one cannot take focus. */
  usable: boolean;
}

/** What was focused before the render: its key, its kind, and its position among controls of that kind. */
export interface FocusMark {
  key?: string;
  kind: string;
  index: number;
}

/** Classes that only say what state a control is in, not what it is. */
const STATE_CLASSES = new Set(['on']);

export function kindOf(tag: string, className: string): string {
  const classes = className.split(/\s+/).filter((c) => c && !STATE_CLASSES.has(c));
  return [tag.toLowerCase(), ...classes].join('.');
}

export function markOf(items: FocusItem[], focused: number): FocusMark | undefined {
  const item = items[focused];
  if (!item) return undefined;
  const index = items.slice(0, focused).filter((x) => x.kind === item.kind).length;
  return { key: item.key, kind: item.kind, index };
}

/**
 * The control to focus after a render, as an index into `items`, or -1 when nothing fits (main.ts
 * then focuses the panel's heading, so focus never falls back to the document body).
 *
 * 1. The same control, matched by key: a tier, pace or layout switch, a "+ day" stepper, a filter.
 *    If it is now disabled, the nearest usable control after it (or before it).
 * 2. Otherwise a control of the same kind at the same position: after removing a stop, the stop
 *    that took its place (or the one before it when the removed stop was the last one visible);
 *    after "Undo", the button now first in the actions row; "Full screen" becomes "Exit full screen".
 */
export function pickFocus(items: FocusItem[], mark: FocusMark | undefined): number {
  if (!mark) return -1;
  if (mark.key) {
    const same = items.findIndex((x) => x.key === mark.key);
    if (same >= 0 && items[same].usable) return same;
    // Still there but disabled ("One day fewer" at one day): its neighbour, the "+ day" beside it.
    if (same >= 0) {
      for (let j = same + 1; j < items.length; j++) if (items[j].usable) return j;
      for (let j = same - 1; j >= 0; j--) if (items[j].usable) return j;
    }
  }
  const peers = items.map((x, i) => ({ x, i })).filter(({ x }) => x.kind === mark.kind);
  if (!peers.length) return -1;
  const start = Math.min(mark.index, peers.length - 1);
  for (let j = start; j >= 0; j--) if (peers[j].x.usable) return peers[j].i;
  for (let j = start + 1; j < peers.length; j++) if (peers[j].x.usable) return peers[j].i;
  return -1;
}
