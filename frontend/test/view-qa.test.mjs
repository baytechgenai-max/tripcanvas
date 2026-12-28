// QA hardening (round 39): a rendered and source audit of the view in every layout, for the
// things the browser checks (layout, a11y, e2e) cannot hold cheaply in `npm test`:
//  - every control the layouts draw has an accessible name, buttons are type="button", the radio
//    groups keep one tab stop and one checked option, navs/groups/tables are labelled, and nothing
//    focusable sits inside an aria-hidden subtree;
//  - one h1 per view, no skipped heading levels (day headings stay h2 in Compact, outside <summary>);
//  - a 20-day trip across the dataset's longest city names renders every day and stop, with a
//    remove button named "Remove <sight>" for each; the reorder switch's movers are named too;
//  - the empty explore and suggest results say why they are empty, keep their filters and picker,
//    and offer no plan button;
//  - `resultSummary()` what a filter re-query announces to a screen reader (and the one line a
//    comparison result announces: both trips and the headline difference), the round-39 text-only
//    tools ignored with no announcement, and the shell owning every live region (none in a theme);
//  - Tab order (round 40): the picker and one stop per switch group first, closed Compact days out
//    of the order until opened, a comparison with the picker as its only stop, no dialogs;
//  - the stylesheets: long text wraps, the switch pills scroll instead of widening a narrow frame,
//    the remove × keeps AA text contrast (no opacity on .x), the must-see toggle `.pin` shared by
//    every layout is a 44 px target, takes the secondary-text token at full opacity and has a
//    forced-colour rule for its pressed state; forced-colour rules exist, and every
//    animation/transition has a `prefers-reduced-motion: reduce` stand-in.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { FakeElement } from './fake-dom.mjs';

const src = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
const { themes } = await import('../src/ui/registry.ts');
const { describeLeg, exploreSubtitle } = await import('../src/ui/legs.ts');
const { money } = await import('../src/ui/dom.ts');
const { readModel } = await import('../src/ui/model.ts');
const { resultSummary } = await import('../src/ui/announce.ts');
const { planTrip } = await import('../../backend/src/engine/planner.ts');
const { exploreDestinations } = await import('../../backend/src/engine/search.ts');
const { suggestTrip } = await import('../../backend/src/engine/suggest.ts');
const { compareTrips } = await import('../../backend/src/engine/compare.ts');
const { railOptions } = await import('../../backend/src/engine/railoptions.ts');
const { walkingTour } = await import('../../backend/src/engine/walk.ts');
const { splitCosts } = await import('../../backend/src/engine/split.ts');
const { phrasebook } = await import('../../backend/src/engine/phrasebook.ts');
const { compareDestinations } = await import('../../backend/src/engine/comparedestinations.ts');
const { starterItineraries } = await import('../../backend/src/engine/starters.ts');
const { compareHeadline, COMPARE_SUBTITLE } = await import('../src/ui/compare.ts');
const { allDestinations } = await import('../../backend/src/data.ts');

const dests = allDestinations();
const plain = (v) => JSON.parse(JSON.stringify(v));
const model = (data) => {
  const m = readModel(plain(data));
  assert.ok(m && !('error' in m), `sample did not pass readModel: ${m?.error}`);
  return m;
};

const samples = {
  long: model(
    planTrip({
      destinations: ['Bandar Seri Begawan', 'Antigua Guatemala', 'Washington, D.C.', 'Ho Chi Minh City', 'Luxembourg City', 'Rio de Janeiro'],
      days: 20,
      startDate: '2027-07-01',
      travelers: 6,
      style: 'luxury',
      interests: ['food', 'history'],
    }),
  ),
  trip: model(planTrip({ destinations: ['Tokyo', 'Kyoto'], days: 5, startDate: '2027-04-05', budgetUSD: 2500 })),
  explore: model(exploreDestinations({ month: 10, interests: ['food', 'history'], limit: 6 }, dests)),
  nothing: model(exploreDestinations({ month: 1, interests: ['nightlife', 'wellness'], maxDailyUSD: 1, limit: 6 }, dests)),
  suggest: model(suggestTrip({ month: 4, days: 7, travellers: 2, budget: 2500, interests: ['food'] }, dests)),
  none: model(suggestTrip({ month: 4, days: 7, region: 'Oceania', interests: ['luxury'] }, dests)),
  compare: model(
    compareTrips(
      { destinations: ['Tokyo', 'Kyoto'], days: 6, startDate: '2027-04-12', interests: ['food'], mustSee: ['Fushimi Inari Taisha'] },
      { destinations: ['Lisbon', 'Porto'], days: 5, month: 5, travellers: 3, budgetUSD: 2500 },
    ),
  ),
};

assert.equal(samples.long.trip.totalDays, 20);
assert.equal(samples.nothing.explore.results.length, 0);
assert.equal(samples.none.suggest.destinations.length, 0);

// A trip with no cities and no days: readModel accepts it (both lists may be empty), and a host or
// a future server could send one. Every layout must draw its heading, budget and picker.
const emptyTrip = model({
  ...samples.trip.trip,
  totalDays: 0,
  cities: [],
  days: [],
  legs: [],
  tips: [],
  warnings: [],
  request: { ...samples.trip.trip.request, destinations: [], excludePois: [], order: undefined },
  totals: { distanceKm: 0, co2Kg: 0, stops: 0, walkKm: 0 },
  budget: {
    ...samples.trip.trip.budget,
    total: 0,
    perPerson: 0,
    perPersonPerDay: 0,
    breakdown: { stay: 0, food: 0, localTransport: 0, activities: 0, intercity: 0 },
    byCity: [],
    alternatives: { budget: 0, mid: 0, luxury: 0 },
    limit: undefined,
    fits: undefined,
    delta: undefined,
  },
});

function actionsFor(themeId, { reorder = false } = {}) {
  return {
    plan() {},
    explore() {},
    replan() {},
    move() {},
    exportTrip() {},
    requestFullscreen() {},
    setTheme() {},
    focusCity() {},
    scrollTo() {},
    can: (feature) => (feature === 'reorder' ? reorder : true),
    describeLeg,
    themes: themes.map(({ id, name, description }) => ({ id, name, description })),
    currentTheme: themeId,
  };
}

function renderIn(theme, m, opts) {
  const panel = new FakeElement('div');
  theme.render(panel, m, actionsFor(theme.id, opts));
  return panel;
}

const all = (panel) => [...panel.all()];
const hasClass = (el, cls) => el.className.split(/\s+/).includes(cls);
const textOf = (panel) => panel.textContent;
const pick = (panel, fn) => all(panel).filter(fn);

const MODELS = ['long', 'trip', 'explore', 'nothing', 'suggest', 'none', 'compare'];

// ---------- accessible names and roles ----------

for (const theme of themes) {
  test(`${theme.id}: every control has an accessible name and the right role`, () => {
    for (const name of MODELS) {
      const panel = renderIn(theme, samples[name]);
      const where = `${theme.id} ${name}`;
      for (const el of all(panel)) {
        const label = el.getAttribute('aria-label');
        if (label !== null) assert.ok(label.trim().length > 0, `${where}: empty aria-label on ${el.tagName}.${el.className}`);
        if (el.tagName === 'BUTTON') {
          assert.equal(el.getAttribute('type'), 'button', `${where}: button without type=button: ${el.textContent}`);
          assert.ok(((label ?? el.textContent) ?? '').trim().length > 0, `${where}: button without a name: class=${el.className}`);
        }
        if (el.tagName === 'SELECT') assert.ok((label ?? '').trim().length > 0, `${where}: select without aria-label: class=${el.className}`);
        if (el.tagName === 'NAV') assert.ok((label ?? '').trim().length > 0, `${where}: nav without aria-label`);
        if (el.tagName === 'SECTION' && label !== null) assert.ok(label.trim().length > 0, `${where}: section with empty aria-label`);
        if (el.tagName === 'A') assert.fail(`${where}: unexpected link`);
        const tab = el.getAttribute('tabindex');
        if (tab !== null) assert.ok(Number(tab) <= 0, `${where}: positive tabindex ${tab} on ${el.tagName}`);
        if (el.getAttribute('role') === 'radiogroup') {
          assert.ok((label ?? '').trim().length > 0, `${where}: radiogroup without a label`);
          const radios = el.children.filter((c) => c instanceof FakeElement);
          assert.ok(radios.length >= 2, `${where}: a radiogroup with ${radios.length} options`);
          let checked = 0;
          let stops = 0;
          for (const r of radios) {
            assert.equal(r.tagName, 'BUTTON', `${where}: radio is not a button`);
            assert.equal(r.getAttribute('role'), 'radio');
            assert.ok(['true', 'false'].includes(r.getAttribute('aria-checked')), `${where}: radio without aria-checked`);
            if (r.getAttribute('aria-checked') === 'true') checked++;
            if (r.getAttribute('tabindex') === '0') stops++;
            assert.ok(((r.getAttribute('aria-label') ?? r.textContent) ?? '').trim().length > 0, `${where}: radio without a name`);
          }
          assert.equal(checked, 1, `${where}: ${checked} checked options in "${label}"`);
          assert.equal(stops, 1, `${where}: ${stops} tab stops in "${label}"`);
        }
        if (el.getAttribute('role') === 'group') assert.ok((label ?? '').trim().length > 0, `${where}: unlabelled group`);
      }
      // Nothing focusable is hidden from assistive tech (cost bar, drag grips, timeline markers).
      const walk = (el, hidden) => {
        const h = hidden || el.getAttribute('aria-hidden') === 'true';
        if (h) assert.ok(!['BUTTON', 'SELECT', 'SUMMARY', 'A', 'INPUT', 'TEXTAREA'].includes(el.tagName), `${where}: ${el.tagName} inside aria-hidden`);
        for (const c of el.children) if (c instanceof FakeElement) walk(c, h);
      };
      walk(panel, false);
    }
  });

  test(`${theme.id}: one h1 per view and no skipped heading levels`, () => {
    for (const name of MODELS) {
      const panel = renderIn(theme, samples[name]);
      const headings = pick(panel, (e) => /^H[1-6]$/.test(e.tagName));
      const h1s = headings.filter((e) => e.tagName === 'H1');
      assert.equal(h1s.length, 1, `${theme.id} ${name}: ${h1s.length} h1 elements`);
      assert.ok(h1s[0].textContent.trim().length > 0, `${theme.id} ${name}: empty h1`);
      let level = 0;
      for (const h of headings) {
        const next = Number(h.tagName[1]);
        assert.ok(next <= level + 1, `${theme.id} ${name}: heading level jumps from h${level} to h${next} ("${h.textContent}")`);
        assert.ok(h.textContent.trim().length > 0, `${theme.id} ${name}: empty ${h.tagName}`);
        level = next;
      }
      // Compact folds a day into <details>; its heading must stay outside <summary>.
      const headingInSummary = (el, inSummary) => {
        const s = inSummary || el.tagName === 'SUMMARY';
        if (s && /^H[1-6]$/.test(el.tagName)) return true;
        return el.children.some((c) => c instanceof FakeElement && headingInSummary(c, s));
      };
      assert.equal(headingInSummary(panel, false), false, `${theme.id} ${name}: a heading sits inside <summary>`);
    }
  });

  test(`${theme.id}: the cost bar is hidden from assistive tech and the legend carries its figures`, () => {
    const panel = renderIn(theme, samples.trip);
    const bar = pick(panel, (e) => hasClass(e, 'bar'));
    assert.equal(bar.length, 1, `${theme.id}: one cost bar`);
    assert.equal(bar[0].getAttribute('aria-hidden'), 'true');
    // Compact has no legend dots: its breakdown line names the same parts in text.
    const legend = pick(panel, (e) => hasClass(e, 'legend') || hasClass(e, 'cp-breakdown')).map((e) => e.textContent).join(' ');
    for (const part of ['Stay ', 'Food ', 'Local transport ', 'Activities ']) assert.ok(legend.includes(part), `${theme.id}: legend misses ${part}`);
  });

  test(`${theme.id}: a 20-day trip over the longest city names shows every day, city and stop`, () => {
    const t = samples.long.trip;
    const panel = renderIn(theme, samples.long);
    assert.equal(textOf(panel).includes(t.title), true, `${theme.id}: title missing`);
    const h2 = pick(panel, (e) => e.tagName === 'H2' && hasClass(e, 'cardtitle'));
    assert.equal(h2.length, 20, `${theme.id}: ${h2.length} day headings for a 20-day trip`);
    h2.forEach((h, i) => assert.ok(h.textContent.startsWith(`Day ${i + 1} · `), `${theme.id}: heading ${i + 1} reads "${h.textContent}"`));
    // The tips card is a section.day too, so count the sections that carry a day heading.
    const days = pick(panel, (e) => e.tagName === 'SECTION' && hasClass(e, 'day') && pick(e, (c) => c.tagName === 'H2' && hasClass(c, 'cardtitle')).length === 1);
    assert.equal(days.length, 20, `${theme.id}: ${days.length} day sections`);
    for (const city of t.cities) {
      assert.ok(h2.some((h) => h.textContent.includes(city.name)), `${theme.id}: no day heading names ${city.name}`);
    }
    // Each stop has its own remove button, named for the sight, and the count matches the plan.
    const stops = pick(panel, (e) => e.tagName === 'LI' && hasClass(e, 'stop'));
    assert.equal(stops.length, t.totals.stops, `${theme.id}: ${stops.length} stop items for ${t.totals.stops} stops`);
    const remove = pick(panel, (e) => e.tagName === 'BUTTON' && hasClass(e, 'x'));
    assert.equal(remove.length, t.totals.stops, `${theme.id}: ${remove.length} remove buttons`);
    for (const b of remove) assert.match(b.getAttribute('aria-label') ?? '', /^Remove .+/, `${theme.id}: remove button unnamed`);
    for (const d of t.days) for (const s of d.stops) assert.ok(textOf(panel).includes(s.name), `${theme.id}: stop ${s.name} missing`);
    // The budget switch shows the five-figure prices as text (the part that overflowed at 320 px).
    const radios = pick(panel, (e) => e.getAttribute('role') === 'radio').map((e) => e.textContent);
    assert.ok(radios.includes(`Luxury ${money(t.budget.alternatives.luxury)}`), `${theme.id}: luxury price missing`);
  });

  test(`${theme.id}: the reorder controls are named, grouped and start disabled at the ends`, () => {
    const panel = renderIn(theme, samples.long, { reorder: true });
    const buttons = pick(panel, (e) => e.tagName === 'BUTTON' && (e.getAttribute('data-move-stop') || e.getAttribute('data-move-day')));
    assert.ok(buttons.length > 20, `${theme.id}: only ${buttons.length} mover buttons`);
    for (const b of buttons) {
      assert.match(b.getAttribute('aria-label') ?? '', /^Move .+ (earlier|later)$/, `${theme.id}: mover "${b.getAttribute('aria-label')}"`);
      assert.equal(b.getAttribute('type'), 'button');
      assert.match(b.getAttribute('title') ?? '', /^Move (earlier|later)$/, `${theme.id}: mover title`);
    }
    const grips = pick(panel, (e) => hasClass(e, 'grip'));
    assert.ok(grips.length > 10, `${theme.id}: ${grips.length} grips`);
    for (const g of grips) assert.equal(g.getAttribute('aria-hidden'), 'true', `${theme.id}: grip must be hidden from screen readers`);
    const groups = pick(panel, (e) => hasClass(e, 'mv-day'));
    assert.ok(groups.length > 5, `${theme.id}: ${groups.length} day mover groups`);
    for (const g of groups) {
      assert.equal(g.getAttribute('role'), 'group');
      assert.match(g.getAttribute('aria-label') ?? '', /^Day \d+ order$/);
    }
    // In each stop's mover, the first stop cannot go earlier and the last cannot go later.
    for (const list of pick(panel, (e) => e.tagName === 'UL' && hasClass(e, 'stops'))) {
      const items = list.children.filter((c) => c instanceof FakeElement && c.tagName === 'LI');
      if (items.length < 2) continue;
      const first = pick(items[0], (e) => e.getAttribute('data-dir') === 'up')[0];
      const last = pick(items[items.length - 1], (e) => e.getAttribute('data-dir') === 'down')[0];
      assert.ok(first?.attrs.has('disabled'), `${theme.id}: the first stop's Earlier button should be disabled`);
      assert.ok(last?.attrs.has('disabled'), `${theme.id}: the last stop's Later button should be disabled`);
    }
  });
}

// ---------- empty states ----------

for (const theme of themes) {
  test(`${theme.id}: an explore filter with no matches says so and keeps its filters`, () => {
    const panel = renderIn(theme, samples.nothing);
    const text = textOf(panel);
    assert.ok(text.includes('No destinations match those filters.'), `${theme.id}: missing the no-match line`);
    assert.equal(pick(panel, (e) => hasClass(e, 'cta')).length, 0, `${theme.id}: no plan buttons without results`);
    assert.equal(pick(panel, (e) => e.tagName === 'SELECT' && e.getAttribute('aria-label') === 'Month').length, 1, `${theme.id}: month filter`);
    assert.equal(pick(panel, (e) => e.tagName === 'SELECT' && e.getAttribute('aria-label') === 'Region').length, 1, `${theme.id}: region filter`);
    assert.equal(pick(panel, (e) => e.getAttribute('aria-label') === 'Travel style').length, 1, `${theme.id}: travel style switch`);
    assert.equal(pick(panel, (e) => e.tagName === 'SELECT' && e.getAttribute('aria-label') === 'UI theme').length, 1, `${theme.id}: layout picker`);
    assert.ok(text.includes('planning estimates from an offline dataset'), `${theme.id}: disclaimer`);
  });

  test(`${theme.id}: a suggest query that matches nothing shows the server's note, not a blank page`, () => {
    const panel = renderIn(theme, samples.none);
    const text = textOf(panel);
    const note = samples.none.suggest.notes[0];
    assert.ok(note.startsWith('No destination matches those filters'), 'the fixture should carry the no-match note');
    assert.ok(text.includes(note), `${theme.id}: server note missing`);
    assert.ok(text.includes('Where to go in April'), `${theme.id}: h1 missing`);
    assert.equal(pick(panel, (e) => hasClass(e, 'cta')).length, 0, `${theme.id}: no plan buttons without destinations`);
    assert.equal(pick(panel, (e) => e.getAttribute('aria-label') === 'UI theme').length, 1, `${theme.id}: layout picker`);
  });

  test(`${theme.id}: a trip with no cities and no days renders its empty itinerary instead of throwing`, () => {
    // Classic threw on `last.name` while building its "+1 day in <city>" button; the panel stayed
    // blank. Every layout draws the heading, facts, budget and picker, and offers no day controls.
    const panel = renderIn(theme, emptyTrip);
    assert.equal(pick(panel, (e) => e.tagName === 'H1').length, 1, `${theme.id}: one h1`);
    assert.ok(textOf(panel).includes('0 stops'), `${theme.id}: facts line`);
    assert.equal(
      pick(panel, (e) => e.tagName === 'SECTION' && hasClass(e, 'day') && pick(e, (c) => c.tagName === 'H2' && hasClass(c, 'cardtitle')).length > 0).length,
      0,
      `${theme.id}: no day cards`,
    );
    assert.equal(pick(panel, (e) => e.tagName === 'BUTTON' && /^\+1 day in /.test(e.textContent)).length, 0, `${theme.id}: no "+1 day" button without a city`);
    assert.equal(pick(panel, (e) => e.tagName === 'BUTTON' && /^One (more|day fewer) /.test(e.getAttribute('aria-label') ?? '')).length, 0, `${theme.id}: no day stepper without a city`);
    assert.equal(pick(panel, (e) => e.tagName === 'SELECT' && e.getAttribute('aria-label') === 'UI theme').length, 1, `${theme.id}: layout picker`);
  });
}

// ---------- what a filter re-query announces ----------

test('resultSummary says what an explore or suggest result now lists', () => {
  assert.equal(resultSummary(samples.explore), exploreSubtitle(samples.explore.explore));
  assert.match(resultSummary(samples.explore), /^Top 6 of \d+ matches$/);
  assert.equal(resultSummary(samples.nothing), 'No destinations match those filters.');
  assert.equal(resultSummary(samples.suggest), 'Suggested 5 destinations for April: ' + samples.suggest.suggest.destinations.map((d) => d.name).join(', ') + '.');
  assert.equal(resultSummary(samples.none), samples.none.suggest.notes[0]);
  // A trip has its own heading and focused control; moves have #move-status.
  assert.equal(resultSummary(samples.trip), '');
  assert.equal(resultSummary(samples.long), '');
});

test('resultSummary announces a comparison: both trips and the headline difference, once', () => {
  const r = samples.compare.comparison;
  const text = resultSummary(samples.compare);
  // The same figures the table and the verdict list show, in one polite line.
  assert.equal(text, `Trip comparison of ${r.a.title} (A) and ${r.b.title} (B). ${compareHeadline(r)[0]}`);
  assert.ok(text.includes(r.a.title) && text.includes(r.b.title), 'names both trips');
  assert.match(text, /Cheaper per person per day \(mid tier\): [AB], /, 'leads with who is cheaper per day');
  assert.notEqual(text, 'Trip comparison', 'more than the h1 alone, which a reader never hears on a replaced DOM');
  assert.ok(!text.includes(COMPARE_SUBTITLE), 'does not repeat the subtitle word for word');
  assert.ok(!/[\r\n]/.test(text));
  // Every view result kind has one announcement (or deliberately none, a trip); none is silent
  // when it replaces the panel with no focused control to carry it.
  for (const name of ['explore', 'nothing', 'suggest', 'none', 'compare']) assert.ok(resultSummary(samples[name]).length > 0, `${name} must be announced`);
  assert.deepEqual(MODELS.filter((name) => !resultSummary(samples[name])), ['long', 'trip'], 'only the two trips are silent');
  assert.equal(new Set(MODELS.filter((name) => resultSummary(samples[name])).map((name) => resultSummary(samples[name]))).size, MODELS.length - 2, 'no two view results share a line');
});

test('round-39 text-only tools have no view: their results are ignored and announce nothing', () => {
  // rail_options, walking_tour, split_costs, phrasebook, compare_destinations and starter_itineraries are plain text
  // tools (no _meta.ui, so no host opens the view for them). If a host ever passes one of their
  // results to the open view, the model gate turns it away and the trip on screen stays; nothing
  // is announced, so the model's own reply is the only thing a screen reader hears.
  const results = [
    railOptions({ from: 'London', to: 'Paris' }),
    walkingTour({ city: 'Rome', hours: 3 }),
    splitCosts({ total: 1200, travellers: ['Ana', 'Ben', 'Cy'] }),
    phrasebook({ destination: 'Kyoto' }),
    compareDestinations({ destinations: ['Tokyo', 'Lisbon'] }),
    starterItineraries({}),
  ];
  for (const r of results) {
    const payload = plain({ ...r, dataQuality: 'test' });
    assert.equal(readModel(payload), undefined, `${r.kind ?? Object.keys(r).slice(0, 2).join('+')} is not a view model`);
  }
  // The four view kinds are still the only ones accepted.
  for (const name of ['trip', 'explore', 'suggest', 'compare']) assert.ok(!('error' in samples[name]));
});

// ---------- keyboard: tab order, dialogs, live regions ----------

// Elements reachable with Tab, depth first in document order. A <details> contributes its
// <summary> but, when closed, hides everything after it (Compact's folded days); radio options
// with tabindex="-1" are reached with the arrow keys instead (one tab stop per group).
function tabStops(panel) {
  const out = [];
  const walk = (el, hidden) => {
    let afterSummary = false;
    for (const c of el.children) {
      if (!(c instanceof FakeElement)) continue;
      const isSummary = el.tagName === 'DETAILS' && c.tagName === 'SUMMARY';
      const hiddenHere = hidden || (el.tagName === 'DETAILS' && afterSummary && !el.attrs.has('open'));
      if (isSummary) afterSummary = true;
      if (!hiddenHere) {
        const native = c.tagName === 'BUTTON' || c.tagName === 'SELECT' || c.tagName === 'SUMMARY';
        if (native ? !c.attrs.has('disabled') && c.getAttribute('tabindex') !== '-1' : c.getAttribute('tabindex') === '0') out.push(c);
      }
      walk(c, hiddenHere);
    }
  };
  walk(panel, false);
  return out;
}

for (const theme of themes) {
  test(`${theme.id}: the trip's Tab order starts with the layout picker and one stop per switch group, then the actions`, () => {
    const panel = renderIn(theme, samples.trip);
    const stops = tabStops(panel);
    const picker = stops.find((e) => e.tagName === 'SELECT' && e.getAttribute('aria-label') === 'UI theme');
    assert.ok(picker, 'the layout picker is a Tab stop');
    const radios = ['Budget tier', 'Pace', 'Between cities'].map((label) => {
      const group = pick(panel, (e) => e.getAttribute('role') === 'radiogroup' && e.getAttribute('aria-label') === label);
      assert.equal(group.length, 1, `${theme.id}: one ${label} group`);
      const checked = group[0].children.find((b) => b.getAttribute('aria-checked') === 'true');
      assert.ok(stops.includes(checked), `${theme.id}: the checked ${label} option is the group's Tab stop`);
      // The other options in the group are not Tab stops.
      for (const b of group[0].children) if (b !== checked) assert.ok(!stops.includes(b));
      return stops.indexOf(checked);
    });
    // The first four stops are the picker and the checked option of each switch group: Classic
    // puts the picker at the end of its controls row, Timeline and Compact above the switches.
    const top = [stops.indexOf(picker), ...radios].sort((a, b) => a - b);
    assert.deepEqual(top, [0, 1, 2, 3], `${theme.id}: top of the tab order is the picker and the three switches`);
    if (theme.id === 'classic') assert.equal(stops.indexOf(picker), 3, 'Classic: the picker closes the controls row');
    else assert.equal(stops.indexOf(picker), 0, `${theme.id}: the picker comes first`);
    assert.ok(radios[0] < radios[1] && radios[1] < radios[2], 'tier, then pace, then travel mode');
    // Every stop has a name, is enabled and is a real control.
    for (const s of stops) {
      assert.ok(['BUTTON', 'SELECT', 'SUMMARY'].includes(s.tagName), `${theme.id}: unexpected Tab stop ${s.tagName}.${s.className}`);
      assert.ok(!s.attrs.has('disabled'));
      assert.ok((s.getAttribute('aria-label') ?? s.textContent).trim().length > 0, `${theme.id}: unnamed Tab stop ${s.tagName}.${s.className}`);
    }
    // The actions row and the city strip follow: +1 day, seven exports, full screen; then each city.
    const actions = pick(panel, (e) => hasClass(e, 'actions'))[0];
    const firstAction = pick(actions, (e) => e.tagName === 'BUTTON')[0];
    assert.ok(stops.indexOf(firstAction) > Math.max(...radios), 'the actions come after the switches');
    const strip = pick(panel, (e) => e.tagName === 'NAV' && hasClass(e, 'citystrip'))[0];
    assert.equal(pick(strip, (e) => e.tagName === 'BUTTON').filter((b) => stops.includes(b)).length, samples.trip.trip.cities.length, 'each city chip is a Tab stop');
  });

  test(`${theme.id}: a comparison has one Tab stop, the layout picker; no dialogs and no extra live regions`, () => {
    const panels = MODELS.map((name) => [name, renderIn(theme, samples[name])]);
    const compare = panels.find(([name]) => name === 'compare')[1];
    const stops = tabStops(compare);
    assert.deepEqual(stops.map((e) => e.tagName), ['SELECT'], `${theme.id}: a comparison has no actions, only the picker`);
    assert.equal(stops[0].getAttribute('aria-label'), 'UI theme');
    for (const [name, panel] of panels) {
      for (const el of all(panel)) {
        assert.notEqual(el.tagName, 'DIALOG');
        assert.ok(!['dialog', 'alertdialog'].includes(el.getAttribute('role') ?? ''), `${theme.id} ${name}: a dialog role`);
        assert.equal(el.getAttribute('aria-modal'), null);
        // The shell (main.ts) owns all five live regions (toast, globe, move, result, placeholder);
        // a theme drawing its own would let one event be announced twice.
        assert.ok(!['status', 'alert', 'log'].includes(el.getAttribute('role') ?? ''), `${theme.id} ${name}: theme live region role=${el.getAttribute('role')}`);
        assert.equal(el.getAttribute('aria-live'), null, `${theme.id} ${name}: theme aria-live`);
      }
    }
  });
}

test('compact: a closed day stays out of the Tab order until it is opened', () => {
  const theme = themes.find((t) => t.id === 'compact');
  const panel = renderIn(theme, samples.trip);
  const details = pick(panel, (e) => e.tagName === 'DETAILS' && e.getAttribute('data-day') !== null);
  assert.ok(details.length >= 2, 'days are folded in <details>');
  const closed = details.filter((d) => !d.attrs.has('open'));
  assert.ok(closed.length >= 1, 'the later days start closed');
  const before = tabStops(panel);
  for (const d of closed) {
    const summary = d.children.find((c) => c instanceof FakeElement && c.tagName === 'SUMMARY');
    assert.ok(before.includes(summary), 'a closed day is still opened by its summary');
    for (const b of pick(d, (e) => e.tagName === 'BUTTON')) assert.ok(!before.includes(b), 'controls inside a closed day are not Tab stops');
  }
  // Opening a day makes its controls reachable.
  closed[0].setAttribute('open', '');
  const after = tabStops(panel);
  assert.ok(pick(closed[0], (e) => e.tagName === 'BUTTON').some((b) => after.includes(b)), 'opening the day adds its controls to the Tab order');
});

test('the shell owns every live region and writes each from one place', () => {
  const main = readFileSync(join(src, 'main.ts'), 'utf8');
  assert.equal((main.match(/role: 'status'/g) ?? []).length, 5, 'toast, globe, move, result and placeholder captions');
  assert.equal(readFileSync(join(src, 'ui', 'announce.ts'), 'utf8').includes('role'), false, 'announce.ts only returns text');
  assert.equal((main.match(/resultStatus\.textContent = resultSummary\(model\)/g) ?? []).length, 1, 'render writes #result-status once');
  assert.equal((main.match(/resultSummary\(/g) ?? []).length, 1, 'resultSummary is called from one place');
  assert.match(readFileSync(join(src, 'ui', 'reorder.ts'), 'utf8'), /ev\.key !== 'Escape'/, 'Escape only cancels a reorder drag');
});

// ---------- stylesheets ----------

/** A flat rule list: selector, body and the @media condition it sits in (comments already gone). */
function parseCss(css) {
  const rules = [];
  function block(pos, media) {
    let i = pos;
    let prelude = '';
    while (i < css.length) {
      const ch = css[i];
      if (ch === '}') return { i: i + 1 };
      if (ch === '{') {
        const sel = prelude.trim().replace(/\s+/g, ' ');
        prelude = '';
        if (sel.startsWith('@')) {
          const m = /^@media\s+([^{]+)/.exec(sel);
          i = block(i + 1, m ? [...media, m[1].trim().replace(/\s+/g, ' ')] : media).i;
        } else {
          const end = css.indexOf('}', i);
          rules.push({ selector: sel, body: css.slice(i + 1, end), media });
          i = end + 1;
        }
      } else if (ch === ';') {
        prelude = '';
        i++;
      } else {
        prelude += ch;
        i++;
      }
    }
    return { i };
  }
  block(0, []);
  return rules;
}

const sheets = Object.fromEntries(
  ['style.css', ...readdirSync(join(src, 'themes')).filter((f) => f.endsWith('.css')).map((f) => `themes/${f}`)].map((f) => [
    f,
    parseCss(readFileSync(join(src, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')),
  ]),
);
const themeSheets = Object.keys(sheets).filter((f) => f.startsWith('themes/'));

test('the CSS parser splits rules, media blocks and declarations', () => {
  const r = parseCss('a { x: 1 } @media (max-width: 5px) { .b, .c { y: 2 } } @keyframes k { 50% { opacity: .5 } }');
  assert.deepEqual(
    r.map((x) => [x.selector, x.body.trim(), x.media]),
    [
      ['a', 'x: 1', []],
      ['.b, .c', 'y: 2', ['(max-width: 5px)']],
      ['50%', 'opacity: .5', []],
    ],
  );
});

const selectorsOf = (rule) => {
  const out = [];
  let depth = 0;
  let cur = '';
  for (const ch of rule.selector) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) {
      out.push(cur.trim());
      cur = '';
    } else cur += ch;
  }
  out.push(cur.trim());
  return out;
};
const decl = (body, prop) => {
  const m = new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*([^;]+)`, 'i').exec(body);
  return m ? m[1].trim() : undefined;
};

test('every animation and transition is turned off under prefers-reduced-motion: reduce', () => {
  const motion = [];
  const off = new Set(); // "<prop> <selector>" set to none inside a reduce block
  for (const [file, rules] of Object.entries(sheets)) {
    for (const r of rules) {
      const reduced = r.media.some((m) => /prefers-reduced-motion\s*:\s*reduce/.test(m));
      for (const prop of ['animation', 'transition']) {
        const v = decl(r.body, prop);
        if (v === undefined) continue;
        if (reduced) {
          if (v === 'none') for (const s of selectorsOf(r)) off.add(`${prop} ${s}`);
        } else if (v !== 'none') {
          for (const s of selectorsOf(r)) motion.push({ file, prop, sel: s });
        }
      }
    }
  }
  // The busy dim, the toast fade and the live skeleton pulse are the only motion in the view.
  const keys = motion.map((m) => `${m.prop} ${m.sel}`);
  for (const want of ['transition #app.busy .panel', 'transition .toast', 'animation .skeleton.live .sk']) assert.ok(keys.includes(want), `expected the motion rule "${want}"; got ${keys.join(', ')}`);
  for (const m of motion) {
    assert.ok(off.has(`${m.prop} ${m.sel}`), `${m.file}: ${m.sel} has a ${m.prop} with no "${m.prop}: none" under prefers-reduced-motion: reduce`);
  }
  // main.ts and globe.ts read the same setting in script (smooth scroll, spin/easing/dashes).
  assert.match(readFileSync(join(src, 'main.ts'), 'utf8'), /prefers-reduced-motion: reduce/);
  assert.match(readFileSync(join(src, 'globe.ts'), 'utf8'), /prefers-reduced-motion: reduce/);
});

test('focus rings: buttons, selects, disclosure summaries, the globe and focused headings get the shared accent ring', () => {
  const ring = sheets['style.css'].filter((r) => /:focus-visible/.test(r.selector) && /outline\s*:/.test(r.body));
  const covered = new Set(ring.flatMap((r) => selectorsOf(r)));
  for (const s of ['button:focus-visible', 'select:focus-visible', 'summary:focus-visible', '.globe:focus-visible', ".panel [tabindex='-1']:focus-visible"]) {
    assert.ok(covered.has(s), `style.css has no focus ring for ${s}`);
  }
});

test('focus inside scrollers: the switch ring and the city-strip chip ring draw inside, so nothing clips them', () => {
  const seg = sheets['style.css'].find((r) => r.selector === '.seg button:focus-visible');
  assert.equal(decl(seg?.body ?? '', 'outline-offset'), '-2px', 'style.css: .seg button:focus-visible ring');
  const on = sheets['style.css'].find((r) => r.selector === '.seg button.on:focus-visible');
  assert.equal(decl(on?.body ?? '', 'outline-color'), 'var(--accent-ink)', 'the chosen option needs an ink ring on its accent fill');
  for (const file of themeSheets) {
    const r = sheets[file].find((x) => /\.citystrip button:focus-visible$/.test(x.selector));
    assert.equal(decl(r?.body ?? '', 'outline-offset'), '-2px', `${file}: the city strip scrolls; its chip ring must draw inside`);
  }
});

test('the remove × keeps AA text contrast: no opacity dimming in any layout', () => {
  for (const file of themeSheets) {
    const xs = sheets[file].filter((r) => /(^|[\s:>+~,(])\.x(?![-\w])/.test(r.selector) && decl(r.body, 'color') !== undefined);
    assert.ok(xs.length >= 1, `${file}: no .x rule`);
    for (const r of xs) {
      if (/:hover/.test(r.selector)) continue;
      const op = decl(r.body, 'opacity');
      assert.equal(op, undefined, `${file}: .x sets opacity ${op} (the × fell to 2.1:1 light and 2.7:1 dark); use full var(--fg2)`);
      assert.equal(decl(r.body, 'color'), 'var(--fg2)', `${file}: .x should take the secondary text token`);
    }
  }
});

test('long names and narrow screens: wrapping, scrolling pills and a wrapping city strip in every layout', () => {
  // Shared base: long unbroken words (a 2 000-character name from a hostile result) wrap in the panel.
  const panelRule = sheets['style.css'].find((r) => r.selector === '.panel');
  assert.match(decl(panelRule?.body ?? '', 'overflow-wrap') ?? '', /anywhere|break-word/, 'style.css: .panel should wrap long words');
  assert.match(decl(sheets['style.css'].find((r) => r.selector === '.seg button')?.body ?? '', 'white-space') ?? '', /nowrap/, 'style.css: .seg button should not wrap its label');
  for (const file of themeSheets) {
    const rules = sheets[file];
    // Journey chips wrap instead of overflowing a narrow day card.
    const travel = rules.filter((r) => /\.travel\s+\.chip/.test(r.selector));
    assert.ok(travel.some((r) => decl(r.body, 'white-space') === 'normal'), `${file}: .travel .chip should wrap`);
    assert.ok(travel.some((r) => decl(r.body, 'max-width') === '100%'), `${file}: .travel .chip should cap its width at 100%`);
    // The city strip scrolls sideways.
    assert.ok(rules.some((r) => /\.citystrip\b/.test(r.selector) && decl(r.body, 'overflow-x') === 'auto'), `${file}: .citystrip should scroll sideways`);
    // The budget/pace switch pill scrolls inside itself when its five-figure prices exceed a 320 px frame.
    const segScrolls = rules.some((r) => /\.seg\b/.test(r.selector) && decl(r.body, 'overflow-x') === 'auto' && decl(r.body, 'max-width') === '100%');
    const controlsScroll = rules.some((r) => /\.controls\b/.test(r.selector) && decl(r.body, 'overflow-x') === 'auto') && rules.some((r) => /\.seg\b/.test(r.selector) && decl(r.body, 'flex') === 'none');
    assert.ok(segScrolls || controlsScroll, `${file}: the switch pill has no narrow-frame overflow guard`);
    // Scrolling inside the pill only works while its buttons keep their width: a flex item with the
    // default flex-shrink shrinks to fit, and its nowrap label then paints over the next button
    // (Timeline at 320 px: a 60-day luxury trip for 12 travellers). Either the buttons refuse to
    // shrink, or the pill itself is a non-shrinking item of a scrolling row (Compact).
    const buttonsKeepWidth = rules.some((r) => /\.seg\s+button\b/.test(r.selector) && (decl(r.body, 'flex') === 'none' || decl(r.body, 'flex-shrink') === '0'));
    const segKeepsWidth = controlsScroll && rules.some((r) => /\.seg\b(?!\s+button)/.test(r.selector) && decl(r.body, 'flex') === 'none');
    assert.ok(buttonsKeepWidth || segKeepsWidth, `${file}: the switch buttons can shrink, so long price labels would overlap; add flex: none to .seg button`);
  }
});

test('phones: compact counts its disclosure summaries as touch targets too', () => {
  const phone = sheets['themes/compact.css'].filter((r) => r.media.some((m) => /max-width: 520px/.test(m) && /pointer: coarse/.test(m)));
  const covers = phone.filter((r) => decl(r.body, 'min-height') === '44px').flatMap((r) => selectorsOf(r).map((s) => s.split(/\s+/).pop()));
  // Compact folds every day and the Explore interests into <details>; their summaries are buttons too.
  assert.ok(covers.includes('button'), 'compact phone targets: button');
  assert.ok(covers.includes('select'), 'compact phone targets: select');
  assert.ok(covers.includes('summary'), 'compact phone targets: summary');
  const compact = renderIn(themes.find((t) => t.id === 'compact'), samples.explore);
  assert.ok(pick(compact, (e) => e.tagName === 'SUMMARY').length > 0, 'compact explore has a <summary>');
});

test('the must-see toggle .pin is a 44 px target that takes the secondary-text token at full opacity', () => {
  const rules = sheets['style.css'];
  const base = rules.find((r) => r.selector === '.pin');
  assert.ok(base, 'style.css: no .pin rule');
  assert.equal(decl(base.body, 'min-width'), '44px', '.pin should be at least 44 px wide on every screen');
  assert.equal(decl(base.body, 'min-height'), '44px', '.pin should be at least 44 px tall on every screen');
  assert.equal(decl(base.body, 'color'), 'var(--fg2)', '.pin takes the secondary text token (AA in light and dark)');
  assert.equal(decl(base.body, 'opacity'), undefined, '.pin must not dim its icon with opacity');
  // The pressed star takes the accent token, and forced colours keep a system highlight on it.
  const pressed = rules.find((r) => r.selector === ".pin[aria-pressed='true']");
  assert.ok(pressed, 'style.css: no pressed .pin rule');
  assert.equal(decl(pressed.body, 'color'), 'var(--accent)');
  const forced = rules.filter((r) => /forced-colors\s*:\s*active/.test(r.media.join(' ')) && /\.pin\[aria-pressed='true'\]/.test(r.selector));
  assert.ok(forced.some((r) => /forced-color-adjust\s*:\s*none/.test(r.body) && /Highlight\b/.test(r.body)), 'style.css: pressed .pin has no forced-colour Highlight pair');
  // Every stop's controls share one group, stacked so the toggle keeps its size at 320 px.
  const ctl = rules.find((r) => r.selector === '.stopctl');
  assert.ok(ctl, 'style.css: no .stopctl rule');
  assert.equal(decl(ctl.body, 'display'), 'flex');
});

test('forced colours: pressed switches keep a system highlight in every sheet', () => {
  for (const [file, rules] of Object.entries(sheets)) {
    const forced = rules.filter((r) => r.media.some((m) => /forced-colors\s*:\s*active/.test(m)));
    assert.ok(forced.length > 0, `${file}: no @media (forced-colors: active) rule`);
    assert.ok(forced.some((r) => /forced-color-adjust\s*:\s*none/.test(r.body) && /Highlight\b/.test(r.body)), `${file}: pressed state has no system Highlight pair`);
  }
});
