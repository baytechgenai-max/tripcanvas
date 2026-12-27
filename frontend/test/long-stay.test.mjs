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

  test(`${theme.id}: a 60-day trip cannot take another day (the buttons are disabled), 59 still can`, () => {
    // The trip cap is 60 days: "+1 day in <city>" in the actions row is hidden at 60, while the day
    // stepper stayed enabled and sent 61 days, which the server refuses with a PlanError toast.
    const full = planTrip({ destinations: ['Tokyo', 'Kyoto'], days: 60 });
    assert.equal(full.totalDays, 60);
    const { panel } = render(theme, full);
    for (const city of full.cities) {
      const more = byLabel(panel, `One more day in ${city.name}`);
      assert.equal(more.length, 1, `${theme.id}: one "One more day in ${city.name}" button`);
      assert.ok(more[0].attrs.has('disabled'), `${theme.id}: ${city.name} cannot take a day on a 60-day trip`);
      assert.equal(byLabel(panel, `One day fewer in ${city.name}`)[0].attrs.has('disabled'), false, `${theme.id}: ${city.name} can still give a day back`);
    }
    assert.equal([...panel.all()].filter((el) => el.tagName === 'BUTTON' && /^\+1 day in /.test(el.textContent)).length, 0, `${theme.id}: the whole-trip "+1 day" button is hidden at 60 days`);
    // One city alone at 60 days is the same edge.
    const oneCity = planTrip({ destinations: ['Tokyo'], days: 60 });
    assert.ok(byLabel(render(theme, oneCity).panel, 'One more day in Tokyo')[0].attrs.has('disabled'), `${theme.id}: a 60-day single city cannot take a day`);
    // At 59 days the next day is still on offer; at one day, "− day" is off.
    const almost = planTrip({ destinations: ['Tokyo', 'Kyoto'], days: 59 });
    assert.equal(byLabel(render(theme, almost).panel, `One more day in ${almost.cities[0].name}`)[0].attrs.has('disabled'), false, `${theme.id}: 59 days can still take one more`);
    const single = planTrip({ destinations: ['Tokyo'], days: 1 });
    assert.ok(byLabel(render(theme, single).panel, 'One day fewer in Tokyo')[0].attrs.has('disabled'), `${theme.id}: a one-day stay cannot drop to zero days`);
    assert.equal(byLabel(render(theme, single).panel, 'One more day in Tokyo')[0].attrs.has('disabled'), false, `${theme.id}: a one-day stay can take another`);
  });
}
