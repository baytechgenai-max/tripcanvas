// Party size on the budget card (round 30): the total is for the whole group, the per-person figure
// is that total divided by the party, and the card says which party it divided by; a solo traveller
// needs no label, since per person and total are the same number.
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

/** The budget card's text, whichever element of the layout carries it. */
function budgetText(panel) {
  const card = [...panel.all()].find((el) => String(el.className).split(' ').includes('budget'));
  assert.ok(card, 'the layout renders a .budget card');
  return card.textContent;
}

const usd = (n) => `$${Math.round(n).toLocaleString('en-US')}`;

for (const theme of themes) {
  test(`${theme.id}: the budget names the party it divides between`, () => {
    const one = planTrip({ destinations: ['Rome'], days: 3, travellers: 1 });
    const four = planTrip({ destinations: ['Rome'], days: 3, travellers: 4 });
    const solo = budgetText(render(theme, one));
    const group = budgetText(render(theme, four));

    // The party total and its per-person split, both on the card.
    assert.ok(group.includes(usd(four.budget.total)), `${theme.id}: the group total\n${group}`);
    assert.ok(group.includes(`${usd(four.budget.perPerson)} per person`), `${theme.id}: the per-person split\n${group}`);
    assert.ok(group.includes('party of 4'), `${theme.id}: the party size\n${group}`);
    assert.equal((group.match(/party of 4/g) ?? []).length, 1, `${theme.id}: said once\n${group}`);

    // For one traveller the per-person figure is the total, so the label would say nothing.
    assert.ok(solo.includes(`${usd(one.budget.perPerson)} per person`), `${theme.id}: solo per person\n${solo}`);
    assert.doesNotMatch(solo, /party of/, `${theme.id}: no party label for one\n${solo}`);

    // The per-person figure is the total divided by the party, not the total itself.
    assert.notEqual(four.budget.perPerson, four.budget.total);
    // Compact's one-line budget leaves the daily figure out on purpose; the other two show it.
    if (theme.id !== 'compact') assert.ok(group.includes(usd(four.budget.perPersonPerDay)), `${theme.id}: per person per day\n${group}`);
  });
}
