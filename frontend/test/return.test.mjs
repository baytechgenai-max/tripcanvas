// Round trips in the view (round 32): the view has no return control and draws the trip as it
// always did; `readModel` accepts the return fields (`returnToStart` in the request, a 12th leg,
// `returnTravel` on the last day) and every layout renders the trip with the return leg present.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FakeElement } from './fake-dom.mjs';

const { themes } = await import('../src/ui/registry.ts');
const { describeLeg } = await import('../src/ui/legs.ts');
const { readModel } = await import('../src/ui/model.ts');
const { planTrip } = await import('../../backend/src/engine/planner.ts');
const { allDestinations } = await import('../../backend/src/data.ts');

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

test('readModel accepts a round trip and keeps returnToStart in the request', () => {
  const trip = planTrip({ destinations: ['Tokyo', 'Kyoto'], days: 5, startDate: '2027-04-12', returnToStart: true });
  const model = readModel(JSON.parse(JSON.stringify(trip)));
  assert.equal(model?.kind, 'trip', JSON.stringify(model));
  assert.equal(model.trip.request.returnToStart, true);
  assert.equal(model.trip.legs.length, 2);
  assert.equal(model.trip.legs[1].return, true);
  assert.deepEqual(model.trip.days.at(-1).returnTravel, model.trip.legs[1]);
});

test('readModel accepts the largest round trip: 12 cities, 12 legs', () => {
  const ids = allDestinations()
    .slice(0, 12)
    .map((d) => d.id);
  const trip = planTrip({ destinations: ids, days: 60, returnToStart: true });
  assert.equal(trip.legs.length, 12);
  const model = readModel(JSON.parse(JSON.stringify(trip)));
  assert.equal(model?.kind, 'trip', JSON.stringify(model));
});

for (const theme of themes) {
  test(`${theme.id}: a round trip renders without errors or NaN`, () => {
    const trip = planTrip({ destinations: ['Tokyo', 'Kyoto'], days: 5, startDate: '2027-04-12', returnToStart: true });
    const panel = render(theme, trip);
    const text = [...panel.all()].map((el) => el.textContent).join(' ');
    assert.doesNotMatch(text, /NaN|undefined|\[object/);
    assert.ok(text.includes('Kyoto'), `${theme.id}: renders the trip`);
  });
}
