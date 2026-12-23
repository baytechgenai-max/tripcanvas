// The explore view in every registered layout: each card turns the globe to its city both on hover
// and when keyboard focus enters it (its plan button), and the plan button plans that city with the
// filters on screen. Before 2026-12-11 (loop 5) only hover moved the globe, so keyboard users never
// saw the city they were on. The e2e's "globe" step checks the same in a real browser.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FakeElement } from './fake-dom.mjs';

const { themes } = await import('../src/ui/registry.ts');
const { describeLeg } = await import('../src/ui/legs.ts');
const { exploreDestinations } = await import('../../backend/src/engine/search.ts');
const { allDestinations } = await import('../../backend/src/data.ts');

const result = exploreDestinations({ month: 10, interests: ['food', 'history'], style: 'budget', limit: 5 }, allDestinations());

function actionsFor(themeId, log) {
  return {
    plan: (args) => log.push(['plan', args]),
    explore: (args) => log.push(['explore', args]),
    replan() {},
    exportTrip() {},
    requestFullscreen() {},
    setTheme() {},
    focusCity: (lat, lon) => log.push(['focusCity', lat, lon]),
    scrollTo() {},
    can: () => true,
    describeLeg,
    themes: themes.map(({ id, name, description }) => ({ id, name, description })),
    currentTheme: themeId,
  };
}

test('the sample has several results', () => {
  assert.ok(result.results.length >= 3);
});

for (const theme of themes) {
  test(`${theme.id}: an explore card turns the globe on hover and on keyboard focus, and plans its city`, () => {
    const log = [];
    const panel = new FakeElement('div');
    theme.render(panel, { kind: 'explore', explore: result }, actionsFor(theme.id, log));
    const cards = [...panel.all()].filter((e) => e.tagName === 'SECTION' && e.getAttribute('id')?.startsWith('x-'));
    assert.equal(cards.length, result.results.length, 'one card per result, with the x-<id> the globe scrolls to');
    cards.forEach((card, i) => {
      const x = result.results[i];
      assert.equal(card.getAttribute('id'), `x-${x.id}`);
      for (const type of ['mouseenter', 'focusin']) {
        log.length = 0;
        card.fire(type);
        assert.deepEqual(log, [['focusCity', x.lat, x.lon]], `${theme.id}: ${type} on ${x.name}'s card should turn the globe to it`);
      }
      const cta = [...card.all()].find((e) => e.tagName === 'BUTTON' && e.className === 'cta');
      assert.ok(cta, `${theme.id}: ${x.name}'s card needs its plan button`);
      log.length = 0;
      cta.fire('click');
      assert.deepEqual(log, [['plan', { destinations: [x.id], days: x.idealDays, month: 10, interests: result.query.interests, style: 'budget' }]]);
    });
  });
}

test('reach mode: the subtitle and every card name the train from the start city', () => {
  const reach = exploreDestinations({ fromCity: 'Berlin', maxHours: 12, limit: 24 }, allDestinations());
  assert.ok(reach.results.some((x) => x.id === 'interlaken'));
  for (const theme of themes) {
    const panel = new FakeElement('div');
    theme.render(panel, { kind: 'explore', explore: reach }, actionsFor(theme.id, []));
    const text = panel.textContent;
    assert.match(text, /Reachable from Berlin by train within 12 h door to door: \d+ of \d+ cities/);
    assert.match(text, /7\.3 h by train from Berlin, direct · 7\.8 h door to door/);
    assert.match(text, /10\.1 h by train from Berlin, via Basel · 10\.6 h door to door/);
  }
});
