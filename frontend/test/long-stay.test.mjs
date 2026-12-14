// The day steppers on a long stay (review, 2026-12-13). Every layout capped a city's days at 30
// when it re-planned: "One day fewer" on a 45-day Tokyo asked for 30 days, and "+1 day" on a
// 31-day Rome asked for 30, so a one-day step cut the trip by two weeks. A step moves one day.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FakeElement } from './fake-dom.mjs';

const { themes } = await import('../src/ui/registry.ts');
const { describeLeg } = await import('../src/ui/legs.ts');
const { planTrip } = await import('../../backend/src/engine/planner.ts');

function render(theme, trip) {
  const patches = [];
  const actions = {
    plan() {},
    explore() {},
    replan: (p) => patches.push(p),
    exportTrip() {},
    requestFullscreen() {},
    setTheme() {},
    focusCity() {},
    scrollTo() {},
    can: () => true,
    describeLeg,
    themes: themes.map(({ id, name, description }) => ({ id, name, description })),
    currentTheme: theme.id,
  };
  const panel = new FakeElement('div');
  theme.render(panel, { kind: 'trip', trip }, actions);
  return { panel, patches };
}

const byLabel = (panel, label) => [...panel.all()].filter((el) => el.tagName === 'BUTTON' && el.getAttribute('aria-label') === label);

for (const theme of themes) {
  test(`${theme.id}: a day step on a 45-day stay asks for 44 or 46 days`, () => {
    const trip = planTrip({ destinations: ['Tokyo'], days: 45 });
    assert.equal(trip.totalDays, 45);
    for (const [label, want] of [
      ['One day fewer in Tokyo', 44],
      ['One more day in Tokyo', 46],
    ]) {
      const buttons = byLabel(render(theme, trip).panel, label);
      assert.ok(buttons.length, `${theme.id}: no "${label}" button`);
      for (const b of buttons) {
        const { panel, patches } = render(theme, trip);
        byLabel(panel, label)[buttons.indexOf(b)].fire('click');
        assert.deepEqual(patches.at(-1)?.destinations, [{ query: 'tokyo', days: want }], `${theme.id}: "${label}"`);
      }
    }
  });
}
