// Must-see stops in the view (round 31): a stop flagged `mustSee` carries a "Must-see" chip in
// every layout; an ordinary stop does not. The layout contract (stop rows, chips) is unchanged.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FakeElement } from './fake-dom.mjs';

const { themes } = await import('../src/ui/registry.ts');
const { describeLeg } = await import('../src/ui/legs.ts');
const { planTrip } = await import('../../backend/src/engine/planner.ts');

function render(theme, trip) {
  const actions = {
    plan() {},
    explore() {},
    replan() {},
    exportTrip() {},
    requestFullscreen() {},
    setTheme() {},
    focusCity() {},
    scrollTo() {},
    can: () => false,
    describeLeg,
    themes: themes.map(({ id, name, description }) => ({ id, name, description })),
    currentTheme: theme.id,
  };
  const panel = new FakeElement('div');
  theme.render(panel, { kind: 'trip', trip }, actions);
  return panel;
}

for (const theme of themes) {
  test(`${theme.id}: must-see stops are marked and ordinary stops are not`, () => {
    const trip = planTrip({ destinations: ['Rome'], days: 2, mustSee: ['Colosseum', 'Aventine Hill and the Orange Garden'] });
    const panel = render(theme, trip);
    const rows = [...panel.all()].filter((el) => el.tagName === 'LI' && String(el.className).split(' ').includes('stop'));
    const planned = trip.days.flatMap((d) => d.stops);
    assert.equal(rows.length, planned.length, `${theme.id}: one row per stop`);
    planned.forEach((s, i) => {
      const marked = rows[i].textContent.includes('Must-see');
      assert.equal(marked, Boolean(s.mustSee), `${theme.id}: ${s.name} marked=${marked}`);
    });
    assert.equal(rows.filter((r) => r.textContent.includes('Must-see')).length, 2, `${theme.id}: two must-see stops`);
  });
}
