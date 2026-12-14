// Journey text, including where a train changes ("via London"). The wording lives in one place,
// `describeLeg()` in frontend/src/ui/legs.ts, which the app hands every layout as
// `ThemeActions.describeLeg`. This file checks the wording, that a direct leg reads exactly as it
// did before changes were shown (so trips without changes render unchanged), and that every
// registered layout takes its journey text from the action instead of building its own.
// The e2e's "train changes" step checks the same text in a real browser in all three layouts.
import assert from 'node:assert/strict';
import { test } from 'node:test';
// A small DOM stand-in (no DOM library is installed), and `.css` imports resolved to nothing.
import { FakeElement } from './fake-dom.mjs';

const { describeLeg, viaText } = await import('../src/ui/legs.ts');
const { themes } = await import('../src/ui/registry.ts');
const { planTrip } = await import('../../backend/src/engine/planner.ts');

const leg = (over = {}) => ({
  fromId: 'a',
  toId: 'b',
  from: 'Tokyo',
  to: 'Kyoto',
  distanceKm: 370,
  mode: 'train',
  hours: 2.7,
  costUSD: 95,
  co2Kg: 3,
  ...over,
});

test('a direct leg reads exactly as before changes were shown', () => {
  const t = describeLeg(leg({ alternatives: [{ mode: 'flight', hours: 2.9, costUSD: 120, co2Kg: 80 }] }));
  assert.equal(t.chip, 'Train from Tokyo · 2.7 h · $95 per person');
  assert.equal(t.alt, 'or Flight 2.9 h · $120');
  assert.equal(t.short, 'Train from Tokyo');
  assert.equal(t.via, undefined);
  assert.equal(describeLeg(leg({ mode: 'flight' })).alt, undefined, 'no alternative, no alt text');
});

test('a train with a change names it in words, in the chip and the digest', () => {
  const t = describeLeg(leg({ from: 'Edinburgh', to: 'Amsterdam', hours: 9.7, costUSD: 210, via: ['London'] }));
  assert.equal(t.chip, 'Train from Edinburgh via London · 9.7 h · $210 per person');
  assert.equal(t.short, 'Train from Edinburgh via London');
  assert.equal(t.via, 'via London');
});

test('an alternative train with changes names them too', () => {
  const t = describeLeg(
    leg({ mode: 'flight', from: 'Edinburgh', hours: 3.3, costUSD: 180, alternatives: [{ mode: 'train', hours: 9.7, costUSD: 210, co2Kg: 9, via: ['London'] }] }),
  );
  assert.equal(t.chip, 'Flight from Edinburgh · 3.3 h · $180 per person');
  assert.equal(t.alt, 'or Train via London · 9.7 h · $210');
});

test('several changes are listed in order; empty or blank entries count as none', () => {
  assert.equal(viaText(['Milan', 'Verona']), 'via Milan, Verona');
  assert.equal(viaText([]), '');
  assert.equal(viaText(undefined), '');
  assert.equal(viaText([' ', '']), '');
  assert.equal(describeLeg(leg({ via: [] })).chip, 'Train from Tokyo · 2.7 h · $95 per person');
});

/** Actions for a render: `describeLeg` is the real one, wrapped to record every call. */
function actionsFor(themeId, calls) {
  return {
    plan() {},
    explore() {},
    replan() {},
    exportTrip() {},
    requestFullscreen() {},
    setTheme() {},
    focusCity() {},
    scrollTo() {},
    can: () => true,
    describeLeg: (l) => {
      const t = describeLeg(l);
      calls.push(t);
      return t;
    },
    themes: themes.map(({ id, name, description }) => ({ id, name, description })),
    currentTheme: themeId,
  };
}

// Edinburgh -> Amsterdam changes in London and Paris -> Madrid in Barcelona (backend/src/engine/rail.ts).
const railTrip = planTrip({ destinations: ['Edinburgh', 'Amsterdam', 'Paris', 'Madrid'], days: 10, startDate: '2027-05-03', optimizeRoute: false, travelMode: 'train' });
const autoTrip = planTrip({ destinations: ['Edinburgh', 'Amsterdam'], days: 5, startDate: '2027-05-03' });

test('the sample trips have the changes this file expects', () => {
  assert.deepEqual(railTrip.legs.map((l) => l.via ?? []), [['London'], [], ['Barcelona']]);
  assert.equal(autoTrip.legs[0].mode, 'flight');
  assert.deepEqual(autoTrip.legs[0].alternatives?.[0].via, ['London']);
});

for (const theme of themes) {
  test(`${theme.id}: every arrival shows the journey text from describeLeg, changes included`, () => {
    for (const trip of [railTrip, autoTrip]) {
      const calls = [];
      const panel = new FakeElement('div');
      theme.render(panel, { kind: 'trip', trip }, actionsFor(theme.id, calls));
      const chips = [...panel.all()].filter((e) => /(^| )chip( |$)/.test(e.className) && !/(^| )alt( |$)/.test(e.className));
      const alts = [...panel.all()].filter((e) => /(^| )chip alt( |$)/.test(e.className));
      const travel = (e) => chips.includes(e) || alts.includes(e);
      const shown = [...panel.all()].filter((e) => e.className === 'travel').flatMap((t) => t.children.filter(travel).map((c) => c.textContent));
      const legs = trip.days.filter((d) => d.travel).map((d) => describeLeg(d.travel));
      assert.ok(calls.length >= legs.length, `${theme.id} should ask describeLeg for every arrival`);
      assert.deepEqual(shown, legs.flatMap((t) => [t.chip, ...(t.alt ? [t.alt] : [])]), `${theme.id} should show exactly the described text`);
    }
    const text = (trip) => {
      const panel = new FakeElement('div');
      theme.render(panel, { kind: 'trip', trip }, actionsFor(theme.id, []));
      return panel.textContent;
    };
    const rail = text(railTrip);
    assert.ok(rail.includes('Train from Edinburgh via London ·'), `${theme.id}: the London change should be in words`);
    assert.ok(rail.includes('Train from Paris via Barcelona ·'), `${theme.id}: the Barcelona change should be in words`);
    assert.ok(text(autoTrip).includes('or Train via London ·'), `${theme.id}: the alternative's change should be in words`);
  });
}
