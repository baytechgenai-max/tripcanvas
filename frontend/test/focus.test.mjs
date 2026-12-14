// Where focus goes after the panel is re-rendered (frontend/src/ui/focus.ts). Each case below is
// one of the keyboard flows checked live in scripts/e2e-host.mjs ("keyboard flow" step).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { kindOf, markOf, pickFocus } from '../src/ui/focus.ts';

const item = (kind, key, usable = true) => ({ kind, key, usable });
/** Re-render: the old focus index, the new list, and the label of the control that gets focus. */
function after(before, focused, now) {
  const i = pickFocus(now, markOf(before, focused));
  return i < 0 ? null : (now[i].key ?? `${now[i].kind}#${now.slice(0, i).filter((x) => x.kind === now[i].kind).length}`);
}

test('kindOf drops state classes and keeps the ones that say what a control is', () => {
  assert.equal(kindOf('BUTTON', 'ghost mini on'), 'button.ghost.mini');
  assert.equal(kindOf('BUTTON', 'on'), 'button');
  assert.equal(kindOf('SELECT', ''), 'select');
});

test('a tier or pace switch keeps focus on the button that was pressed, whose label changed', () => {
  const tiers = (on) => ['Budget', 'Mid', 'Luxury'].map((k) => item(on === k ? 'button' : 'button', k));
  assert.equal(after(tiers('Mid'), 0, tiers('Budget')), 'Budget');
  assert.equal(after([item('button', 'Relaxed'), item('button', 'Packed')], 1, [item('button', 'Relaxed'), item('button', 'Packed')]), 'Packed');
});

test('a layout switch keeps focus on the picker, wherever the new layout puts it', () => {
  const classic = [item('button', 'Budget'), item('select', 'UI theme'), item('button.x', 'Remove A')];
  const compact = [item('select', 'UI theme'), item('button', 'Budget'), item('button.x', 'Remove A')];
  assert.equal(after(classic, 1, compact), 'UI theme');
});

test('removing a stop moves focus to the stop that took its place', () => {
  const before = [item('button.ghost', 'Calendar'), item('button.x', 'Remove A'), item('button.x', 'Remove B'), item('button.x', 'Remove C')];
  // The re-render adds an Undo button before the stops: positions among all controls shift, among stops they do not.
  const now = [item('button.ghost', 'Undo'), item('button.ghost', 'Calendar'), item('button.x', 'Remove A'), item('button.x', 'Remove C')];
  assert.equal(after(before, 2, now), 'Remove C');
});

test('removing the last visible stop moves focus back to the one before it, not into a closed day', () => {
  const before = [item('button.x', 'Remove A'), item('button.x', 'Remove B'), item('button.x', 'Remove D', false)];
  const now = [item('button.x', 'Remove A'), item('button.x', 'Remove D', false)];
  assert.equal(after(before, 1, now), 'Remove A');
});

test('when no earlier stop is visible, focus moves forward to the next visible one', () => {
  const before = [item('button.x', 'Remove A'), item('button.x', 'Remove B', false), item('button.x', 'Remove C')];
  const now = [item('button.x', 'Remove B', false), item('button.x', 'Remove C')];
  assert.equal(after(before, 0, now), 'Remove C');
});

test('Undo disappears after use: focus goes to the button now first in its row', () => {
  const before = [item('button.ghost', 'Undo'), item('button.ghost', 'One more day in Osaka'), item('button.ghost', 'Calendar')];
  const now = [item('button.ghost', 'One more day in Osaka'), item('button.ghost', 'Calendar')];
  assert.equal(after(before, 0, now), 'One more day in Osaka');
});

test('"Full screen" becoming "Exit full screen" keeps focus on that button', () => {
  const before = [item('button.ghost', 'Calendar'), item('button.ghost', 'Markdown'), item('button.ghost', 'Full')];
  const now = [item('button.ghost', 'Calendar'), item('button.ghost', 'Markdown'), item('button.ghost', 'Exit')];
  assert.equal(after(before, 2, now), 'Exit');
});

test('a "+ day" stepper keeps focus, and a disabled match is skipped', () => {
  const before = [item('button.ghost.mini', 'One day fewer in Kyoto'), item('button.ghost.mini', 'One more day in Kyoto')];
  assert.equal(after(before, 1, before), 'One more day in Kyoto');
  // "One day fewer" becomes disabled at one day: focus stays among the steppers instead of being lost.
  const now = [item('button.ghost.mini', 'One day fewer in Kyoto', false), item('button.ghost.mini', 'One more day in Kyoto')];
  assert.equal(after(before, 0, now), 'One more day in Kyoto');
  // With more cities, the neighbour is the same city's "+ day", not another city's stepper.
  const steppers = (kyotoFewer) => [
    item('button.ghost.mini', 'One day fewer in Tokyo'),
    item('button.ghost.mini', 'One more day in Tokyo'),
    item('button.ghost.mini', 'One day fewer in Kyoto', kyotoFewer),
    item('button.ghost.mini', 'One more day in Kyoto'),
  ];
  assert.equal(after(steppers(true), 2, steppers(false)), 'One more day in Kyoto');
});

test('nothing alike after the render (an explore card became a trip): no pick, main.ts focuses the h1', () => {
  const explore = [item('select', 'Month'), item('button.cta', 'Plan 4 days in Kyoto')];
  const trip = [item('button', 'Budget'), item('select', 'UI theme')];
  assert.equal(after(explore, 1, trip), null);
  assert.equal(pickFocus(trip, undefined), -1);
});

test('a disclosure summary is matched by position, since its text is not a name', () => {
  const before = [item('summary', undefined), item('summary', undefined), item('button.x', 'Remove A')];
  assert.equal(after(before, 1, before), 'summary#1');
});
