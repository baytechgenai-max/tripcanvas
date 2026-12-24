// The suggest_trip view (round 37): a result from suggest_trip becomes destination cards in every
// layout, with the name and country, the reason, the estimated cost, the budget fit when a budget
// was given, the top sights and a "Plan this trip" button that plans that destination with the
// suggest call's days, party, month, interests and budget. Malformed suggest payloads are turned
// away by readModel instead of crashing a layout; a refused plan call asks for the trip in words.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FakeElement } from './fake-dom.mjs';

const { themes } = await import('../src/ui/registry.ts');
const { describeLeg } = await import('../src/ui/legs.ts');
const { readModel } = await import('../src/ui/model.ts');
const { budgetFitText, sightsLine, suggestPlanArgs, suggestSubtitle } = await import('../src/ui/suggest.ts');
const { exploreAsk, refusedText } = await import('../src/ui/refused.ts');
const { suggestTrip } = await import('../../backend/src/engine/suggest.ts');

const sample = suggestTrip({ month: 4, days: 7, travellers: 2, budget: 2500, interests: ['food'] });
const noBudget = suggestTrip({ month: 10, days: 5, travellers: 3 });
const overBudget = suggestTrip({ month: 4, days: 7, travellers: 2, budget: 100 });
const plain = (v) => JSON.parse(JSON.stringify(v));

function actionsFor(themeId, log) {
  return {
    plan: (args) => log.push(['plan', args]),
    explore: (args) => log.push(['explore', args]),
    replan() {},
    move() {},
    exportTrip() {},
    requestFullscreen() {},
    setTheme() {},
    focusCity: (lat, lon) => log.push(['focusCity', lat, lon]),
    scrollTo: (id) => log.push(['scrollTo', id]),
    can: () => true,
    describeLeg,
    themes: themes.map(({ id, name, description }) => ({ id, name, description })),
    currentTheme: themeId,
  };
}

const cardsOf = (panel) => [...panel.all()].filter((e) => e.tagName === 'SECTION' && e.getAttribute('id')?.startsWith('s-'));
const headingOf = (panel) => [...panel.all()].find((e) => e.tagName === 'H1')?.textContent;

test('a real suggest_trip result passes readModel and keeps its fields', () => {
  const m = readModel(plain(sample));
  assert.equal(m?.kind, 'suggest');
  assert.ok(!('error' in m));
  assert.deepEqual(m.suggest.query, sample.query);
  assert.equal(m.suggest.destinations.length, sample.destinations.length);
  assert.deepEqual(m.suggest.destinations[0], sample.destinations[0]);
  assert.ok(m.suggest.destinations.every((d) => typeof d.lat === 'number' && typeof d.lon === 'number'), 'coordinates reach the view for the globe');
});

test('a suggest result without a budget has budgetFit null and still passes', () => {
  const m = readModel(plain(noBudget));
  assert.equal(m?.kind, 'suggest');
  assert.ok(m.suggest.destinations.every((d) => d.budgetFit === null));
  assert.equal(m.suggest.query.budget, undefined);
});

test('payloads that are not a suggest result are ignored, and malformed ones are named, not thrown', () => {
  for (const v of [undefined, null, 1, 'suggest', [], {}, { kind: 'destination' }, { kind: 'export' }]) assert.equal(readModel(v), undefined);
  const d = sample.destinations[0];
  const cases = [
    [{ kind: 'suggest' }, 'suggest.query'],
    [{ ...plain(sample), query: undefined }, 'suggest.query'],
    [{ ...plain(sample), query: { ...sample.query, interests: 'food' } }, 'suggest.query.interests'],
    [{ ...plain(sample), destinations: undefined }, 'suggest.destinations'],
    [{ ...plain(sample), destinations: [null] }, 'suggest.destinations[0]'],
    [{ ...plain(sample), destinations: [{ ...d, estimatedCost: 'lots' }] }, 'suggest.destinations[0].estimatedCost'],
    [{ ...plain(sample), destinations: [{ ...d, estimatedCost: Number.NaN }] }, 'suggest.destinations[0].estimatedCost'],
    [{ ...plain(sample), destinations: [{ ...d, budgetFit: 'yes' }] }, 'suggest.destinations[0].budgetFit'],
    [{ ...plain(sample), destinations: [{ ...d, lat: undefined }] }, 'suggest.destinations[0].lat'],
    [{ ...plain(sample), destinations: [{ ...d, sights: ['a', 'b', 'c', 'd'] }] }, 'suggest.destinations[0].sights'],
    [{ ...plain(sample), destinations: [{ ...d, cities: ['a', 'b', 'c'] }] }, 'suggest.destinations[0].cities'],
    [{ ...plain(sample), notes: 'oops' }, 'suggest.notes'],
    // Oversized: the DOM stays bounded.
    [{ ...plain(sample), destinations: Array.from({ length: 10_000 }, () => d) }, 'suggest.destinations'],
  ];
  for (const [data, path] of cases) assert.deepEqual(readModel(data), { error: path }, JSON.stringify(data).slice(0, 120));
});

test('the subtitle and plan arguments follow the suggest call', () => {
  assert.equal(suggestSubtitle(sample), '7 days · 2 travellers · mid-tier cost · budget $2,500 · food');
  assert.equal(suggestSubtitle(noBudget), '5 days · 3 travellers · mid-tier cost');
  assert.equal(suggestSubtitle({ ...sample, query: { ...sample.query, region: 'Japan', interests: [] } }), '7 days · 2 travellers · mid-tier cost · budget $2,500 · Japan');
  const d = sample.destinations[0];
  assert.deepEqual(suggestPlanArgs(sample, d), {
    destinations: [d.id],
    days: 7,
    travellers: 2,
    month: 4,
    interests: ['food'],
    style: 'mid',
    budgetUSD: 2500,
  });
  const nd = noBudget.destinations[0];
  const args = suggestPlanArgs(noBudget, nd);
  assert.deepEqual(args, { destinations: [nd.id], days: 5, travellers: 3, month: 10, interests: [], style: 'mid' });
  assert.ok(!('budgetUSD' in args), 'no budget in the request means no budgetUSD');
  assert.equal(budgetFitText(d), 'Within budget');
  assert.equal(budgetFitText(overBudget.destinations[0]), 'Over budget');
  assert.equal(budgetFitText(noBudget.destinations[0]), undefined);
  assert.equal(sightsLine(d), `Top sights: ${d.sights.join(', ')}`);
  assert.equal(sightsLine({ ...d, sights: [] }), undefined);
});

for (const theme of themes) {
  test(`${theme.id}: suggestion cards show name, country, reason, cost, budget fit, top sights and plan their destination`, () => {
    const log = [];
    const panel = new FakeElement('div');
    theme.render(panel, { kind: 'suggest', suggest: plain(sample) }, actionsFor(theme.id, log));
    assert.equal(headingOf(panel), 'Where to go in April', 'the heading names the month');
    assert.ok(panel.textContent.includes(suggestSubtitle(sample)), 'the subtitle carries days, party and budget');
    assert.ok([...panel.all()].some((e) => e.tagName === 'SELECT' && e.getAttribute('aria-label') === 'UI theme'), 'the layout picker is present');
    const cards = cardsOf(panel);
    assert.equal(cards.length, sample.destinations.length, 'one card per suggestion, with the s-<id> the globe scrolls to');
    cards.forEach((card, i) => {
      const d = sample.destinations[i];
      assert.equal(card.getAttribute('id'), `s-${d.id}`);
      const text = card.textContent;
      assert.ok(text.includes(`${d.name}, ${d.country}`), `${theme.id}: ${d.name} names its country`);
      assert.ok(text.includes(d.reason), `${theme.id}: ${d.name} shows its reason`);
      assert.ok(text.includes(`$${Math.round(d.estimatedCost).toLocaleString('en-US')}`), `${theme.id}: ${d.name} shows its estimated cost`);
      assert.ok(text.includes('Within budget'), `${theme.id}: ${d.name} shows the budget fit`);
      assert.ok(text.includes(`Top sights: ${d.sights.join(', ')}`), `${theme.id}: ${d.name} shows its top sights`);
      const chips = [...card.all()].filter((e) => e.className.split(' ').includes('chip'));
      assert.ok(chips.some((e) => e.className.includes('good')), `${theme.id}: a within-budget chip is marked good`);
      for (const type of ['mouseenter', 'focusin']) {
        log.length = 0;
        card.fire(type);
        assert.deepEqual(log, [['focusCity', d.lat, d.lon]], `${theme.id}: ${type} on ${d.name}'s card turns the globe to it`);
      }
      const cta = [...card.all()].find((e) => e.tagName === 'BUTTON' && e.className === 'cta');
      assert.ok(cta, `${theme.id}: ${d.name}'s card needs its plan button`);
      assert.equal(cta.textContent, 'Plan this trip');
      assert.equal(cta.getAttribute('aria-label'), `Plan this trip: 7 days in ${d.name}`);
      log.length = 0;
      cta.fire('click');
      assert.deepEqual(log, [['plan', suggestPlanArgs(sample, d)]], `${theme.id}: ${d.name}'s button plans that destination`);
      assert.deepEqual(log[0][1], { destinations: [d.id], days: 7, travellers: 2, month: 4, interests: ['food'], style: 'mid', budgetUSD: 2500 });
    });
  });
}

for (const theme of themes) {
  test(`${theme.id}: over-budget suggestions are marked over, and notes are shown`, () => {
    const panel = new FakeElement('div');
    theme.render(panel, { kind: 'suggest', suggest: plain(overBudget) }, actionsFor(theme.id, []));
    const cards = cardsOf(panel);
    assert.ok(cards.length > 0);
    assert.ok(cards.every((c) => c.textContent.includes('Over budget') && !c.textContent.includes('Within budget')));
    for (const c of cards) assert.ok([...c.all()].some((e) => e.className.includes('bad')), `${theme.id}: an over-budget chip is marked bad`);
    const notes = [...panel.all()].filter((e) => e.className === 'warn');
    assert.ok(notes.length >= 1, `${theme.id}: the over-budget note is shown`);
    assert.match(notes[0].textContent, /Nothing fits/);
  });

  test(`${theme.id}: no budget means no fit chip, and an empty result shows its note without cards`, () => {
    const panel = new FakeElement('div');
    theme.render(panel, { kind: 'suggest', suggest: plain(noBudget) }, actionsFor(theme.id, []));
    assert.equal(cardsOf(panel).length, noBudget.destinations.length);
    assert.ok(!panel.textContent.includes('Within budget') && !panel.textContent.includes('Over budget'), 'no fit chip without a budget');

    const empty = new FakeElement('div');
    theme.render(
      empty,
      {
        kind: 'suggest',
        suggest: {
          kind: 'suggest',
          query: { month: 4, monthName: 'April', days: 7, travellers: 2, interests: ['beach'] },
          destinations: [],
          notes: ['No destination matches those filters; try a wider region or fewer interests.'],
        },
      },
      actionsFor(theme.id, []),
    );
    assert.equal(cardsOf(empty).length, 0);
    assert.equal(headingOf(empty), 'Where to go in April');
    assert.ok(empty.textContent.includes('No destination matches those filters'), 'the note explains the empty list');
  });
}

test('a refused plan from a suggestion card asks for the trip in words', () => {
  const d = sample.destinations[0];
  const args = suggestPlanArgs(sample, d);
  const ask = exploreAsk('plan_trip', args, d.name);
  assert.equal(ask, `plan 7 days in ${d.name}`);
  const err = Object.assign(new Error('Tool "plan_trip" is not permitted for this session'), { code: -32603 });
  const text = refusedText(err, ask);
  assert.match(text, /^The chat app did not let this view call TripCanvas, so nothing changed/);
  assert.ok(text.includes(`Ask in the chat instead, for example "plan 7 days in ${d.name}"`), text);
  assert.match(text, /allow this app's tool calls in the chat app's settings/);
});
