// Pinning stops as must-see from the view (round 48). Every stop carries a toggle next to the
// Remove button: pinning sends the sight id in plan_trip's `mustSee` (up to 12) and re-plans on the
// server, which keeps the sight on a day and flags its stop `mustSee: true` (the "Must-see" chip
// every layout already shows); unpinning takes it out again. Removing a pinned stop also unpins it:
// the planner lets a must-see win over `excludePois`, so the stop would come back otherwise.
//
// Two halves, like ui/reorder.ts: `planPin()` / `removePatch()` are pure (the patch, the words for
// screen readers and the note for the model), and `pinToggle()` / `stopButtons()` build the
// controls every layout puts at the end of each stop.
import type { PlannedStop, Trip } from '../../../backend/src/types';
import { h } from './dom';
import type { ThemeActions } from './types';

/** The planner's limit on must-see sights (`MAX_MUST_SEE` in backend/src/engine/planner.ts). */
export const MAX_MUST_SEE = 12;

/** What a pin toggle asks the server for, and what to say once the new plan lands. */
export interface PlannedPin {
  kind: 'pin' | 'unpin';
  /** The sight the toggle belongs to, so a press made while another call is in flight is read
   *  again against the plan that lands (it toggles that sight, whatever the in-flight call did). */
  poiId: string;
  /** The `mustSee` list to send with the trip's request. */
  patch: { mustSee: string[] };
  /** True when the toggle pinned the stop, false when it unpinned it. */
  pin: boolean;
  /** For screen readers once the new plan lands, read from it (day and time may have changed). */
  announce(next: Trip): string;
  /** The note for the model (`ui/update-model-context`), read at the time of the press. */
  note: string;
}

/** The must-see list the trip's echoed request carries: sight ids once planned (or names from an
 *  older echo / share link). */
export const pinnedIds = (t: Trip): string[] =>
  Array.isArray(t.request.mustSee) ? t.request.mustSee.filter((x): x is string => typeof x === 'string') : [];

const sameText = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Whether the sight is listed in the echoed mustSee: by id, or by name from an older echo. */
function listed(ids: string[], stop: Pick<PlannedStop, 'poiId' | 'name'>): boolean {
  return ids.some((x) => x === stop.poiId || sameText(x, stop.name));
}

/** A stop is pinned when the plan flagged it or the request lists it. */
export const isPinned = (t: Trip, stop: Pick<PlannedStop, 'poiId' | 'name' | 'mustSee'>): boolean =>
  stop.mustSee === true || listed(pinnedIds(t), stop);

/** The cap is reached and the stop is not already pinned: its toggle is disabled. */
export const atPinLimit = (t: Trip): boolean => new Set(pinnedIds(t)).size >= MAX_MUST_SEE;

const without = (ids: string[], stop: Pick<PlannedStop, 'poiId' | 'name'>): string[] =>
  ids.filter((x) => x !== stop.poiId && !sameText(x, stop.name));

/** The names the trip shows for a mustSee list: a sight on a day by its name, else the raw text. */
function namesOf(t: Trip, ids: string[]): string[] {
  const stops = t.days.flatMap((d) => d.stops);
  return ids.map((x) => stops.find((s) => s.poiId === x)?.name ?? stops.find((s) => sameText(s.name, x))?.name ?? x);
}

const quoted = (names: string[]): string => (names.length ? `[${names.map((n) => JSON.stringify(n)).join(', ')}]` : 'empty');

/** Where a sight is planned in `next`, or undefined when it is not on any day. */
function findStop(next: Trip, poiId: string): { day: number; start: string } | undefined {
  for (const d of next.days) {
    const s = d.stops.find((x) => x.poiId === poiId);
    if (s) return { day: d.day, start: s.start };
  }
  return undefined;
}

/**
 * What pinning or unpinning `stop` asks the server for, or undefined when the sight is already
 * pinned and unpinning is the press (never undefined) — only a stop that cannot be pinned (the
 * 12 must-see cap is reached) gives undefined. Callers read `pin` for the direction.
 */
export function planPin(t: Trip, stop: Pick<PlannedStop, 'poiId' | 'name' | 'mustSee'>): PlannedPin | undefined {
  const cur = pinnedIds(t);
  const pinned = isPinned(t, stop);
  if (!pinned && atPinLimit(t)) return undefined;
  const rest = without(cur, stop);
  const nextIds = pinned ? rest : [...rest, stop.poiId];
  const pin = !pinned;
  const before = findStop(t, stop.poiId);
  const seen = new Set(t.days.flatMap((d) => d.stops.map((s) => s.poiId)));
  const stopNames = new Map(t.days.flatMap((d) => d.stops.map((s) => [s.poiId, s.name] as const)));
  const list = quoted(namesOf(t, nextIds));
  const note = pin
    ? `The user pinned ${stop.name} as a must-see; the trip's request.mustSee is now ${list} (pass it back to plan_trip to keep it).`
    : `The user unpinned ${stop.name}; the trip's request.mustSee is now ${list} (pass it back to plan_trip to keep it).`;
  return {
    kind: pin ? 'pin' : 'unpin',
    poiId: stop.poiId,
    patch: { mustSee: nextIds },
    pin,
    note,
    announce(next: Trip): string {
      const now = findStop(next, stop.poiId);
      const after = new Set(next.days.flatMap((d) => d.stops.map((s) => s.poiId)));
      const out = [...seen].filter((id) => id !== stop.poiId && !after.has(id)).map((id) => stopNames.get(id) ?? id);
      const left = out.length ? ` Left out of the plan: ${out.join(', ')}.` : '';
      const where = now ? `day ${now.day} at ${now.start}` : '';
      const moved = now && (!before || before.day !== now.day || before.start !== now.start);
      if (pin) {
        if (!now) return `Pinned ${stop.name} as a must-see, but it no longer fits in the plan; see the notes.${left}`;
        return `Pinned ${stop.name} as a must-see; ${moved ? 'it moved to' : 'it is on'} ${where}.${left}`;
      }
      if (!now) return `Unpinned ${stop.name}; it is no longer a must-see and left the plan.${left}`;
      return `Unpinned ${stop.name}; it is no longer a must-see${moved ? ` and moved to ${where}` : ''}.${left}`;
    },
  };
}

/**
 * The patch the Remove button sends for `stop`: `excludePois` gains the sight, and a pinned stop
 * is taken out of `mustSee` in the same call (the planner keeps a must-see even when it is also in
 * `excludePois`).
 */
export function removePatch(t: Trip, stop: Pick<PlannedStop, 'poiId' | 'name' | 'mustSee'>): Record<string, unknown> {
  const patch: Record<string, unknown> = { excludePois: [...t.request.excludePois, stop.poiId] };
  if (isPinned(t, stop)) patch.mustSee = without(pinnedIds(t), stop);
  return patch;
}

// ---------- the controls ----------

/**
 * The must-see toggle for a stop: `button.pin`, pressed when the sight is pinned. Its accessible
 * name ("Must-see: <sight>") does not change with the state, so after a re-plan focus finds the
 * same control again (ui/focus.ts); aria-pressed says whether it is pinned. At the 12 must-see cap
 * an unpinned stop's toggle is disabled and its title says why. 44 by 44 px on every screen.
 */
export function pinToggle(t: Trip, stop: PlannedStop, actions: Pick<ThemeActions, 'replan'>): HTMLElement {
  const pinned = isPinned(t, stop);
  const full = !pinned && atPinLimit(t);
  return h(
    'button',
    {
      type: 'button',
      class: 'pin',
      'aria-label': `Must-see: ${stop.name}`,
      'aria-pressed': String(pinned),
      title: full ? `Up to ${MAX_MUST_SEE} must-see sights` : pinned ? 'Unpin from must-see' : 'Pin as must-see',
      disabled: full,
      'data-pin': stop.poiId,
      onclick: () => {
        const plan = planPin(t, stop);
        if (plan) actions.replan(plan.patch, plan);
      },
    },
    pinned ? '★' : '☆',
  );
}

/**
 * The two controls at the end of a stop: the must-see toggle and the Remove button, in a
 * `.stopctl` group that every layout places as the stop's last column. Every layout uses this so
 * the Remove button and the toggle read and behave the same everywhere.
 */
export function stopButtons(t: Trip, stop: PlannedStop, actions: Pick<ThemeActions, 'replan'>): HTMLElement {
  return h(
    'div',
    { class: 'stopctl' },
    pinToggle(t, stop, actions),
    h(
      'button',
      {
        type: 'button',
        class: 'x',
        title: 'Remove from plan',
        'aria-label': `Remove ${stop.name}`,
        onclick: () => actions.replan(removePatch(t, stop)),
      },
      '×',
    ),
  );
}
