// The compare_trips view (round 38): a result from compare_trips becomes a side-by-side table in
// every layout — both trips' cities, days, sights, inter-city travel hours, total and per-person
// cost for the three budget tiers, first-city best months and must-see sights — with the A-minus-B
// differences highlighted (signed cells and a "Lower" tag on the cheaper side of each price row)
// and the headline differences listed under the table. Malformed payloads are turned away by
// readModel instead of crashing a layout; an older result without mustSee still renders.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FakeElement } from './fake-dom.mjs';

const { themes } = await import('../src/ui/registry.ts');
const { describeLeg } = await import('../src/ui/legs.ts');
const { readModel } = await import('../src/ui/model.ts');
const { compareTrips, compareSummary } = await import('../../backend/src/engine/compare.ts');
const { money } = await import('../src/ui/dom.ts');
const {
  COMPARE_SUBTITLE,
  COMPARE_TIER_LABELS,
  compareClimates,
  compareHeadline,
  compareRows,
  compareTable,
  compareVerdicts,
  mustSeeOf,
  signedHours,
  signedMoney,
  signedNumber,
} = await import('../src/ui/compare.ts');

const A = { destinations: ['Tokyo', 'Kyoto'], days: 6, startDate: '2027-04-12', interests: ['food'], mustSee: ['Fushimi Inari Taisha'] };
const B = { destinations: ['Lisbon', 'Porto'], days: 5, month: 5, travellers: 3, budgetUSD: 2500, mustSee: ['Belem Tower'] };
const sample = compareTrips(A, B);
const tie = compareTrips({ destinations: ['Rome'], days: 3 }, { destinations: ['Rome'], days: 3, style: 'mid' });
const plain = (v) => JSON.parse(JSON.stringify(v));

function actionsFor(themeId) {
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
    can: () => true,
    describeLeg,
    themes: themes.map(({ id, name, description }) => ({ id, name, description })),
    currentTheme: themeId,
  };
}

const headingOf = (panel) => [...panel.all()].find((e) => e.tagName === 'H1')?.textContent;
const tableOf = (panel) => [...panel.all()].find((e) => e.tagName === 'TABLE');
const rowOf = (panel, key) => [...panel.all()].find((e) => e.tagName === 'TR' && e.getAttribute('data-row') === key);
const cellsOf = (row) => row.children.filter((c) => c instanceof FakeElement);
const cellOf = (row, cls) => cellsOf(row).find((c) => c.className.split(' ').includes(cls));

test('a real compare_trips result passes readModel and keeps its fields', () => {
  const m = readModel(plain(sample));
  assert.equal(m?.kind, 'comparison');
  assert.ok(!('error' in m));
  assert.deepEqual(m.comparison.a, sample.a);
  assert.deepEqual(m.comparison.b, sample.b);
  assert.deepEqual(m.comparison.differences, sample.differences);
  assert.deepEqual(m.comparison.a.mustSee, ['Fushimi Inari Taisha']);
  assert.deepEqual(m.comparison.b.mustSee, ['Belem Tower']);
});

test('an older comparison without mustSee still passes (backward compatible)', () => {
  const old = plain(sample);
  delete old.a.mustSee;
  delete old.b.mustSee;
  const m = readModel(old);
  assert.equal(m?.kind, 'comparison');
  assert.ok(!('error' in m));
  assert.deepEqual(mustSeeOf(m.comparison.a), []);
  assert.deepEqual(mustSeeOf(m.comparison.b), []);
});

test('payloads that are not a comparison are ignored, and malformed ones are named, not thrown', () => {
  for (const v of [undefined, null, 1, 'comparison', [], {}, { kind: 'destination' }, { kind: 'export' }]) {
    assert.equal(readModel(v), undefined);
  }
  const cases = [
    [{ kind: 'comparison' }, 'comparison.a'],
    [{ ...plain(sample), a: undefined }, 'comparison.a'],
    [{ ...plain(sample), b: null }, 'comparison.b'],
    [{ ...plain(sample), a: { ...sample.a, days: '6' } }, 'comparison.a.days'],
    [{ ...plain(sample), a: { ...sample.a, title: 'x'.repeat(2001) } }, 'comparison.a.title'],
    [{ ...plain(sample), a: { ...sample.a, cities: Array(100).fill('Rome') } }, 'comparison.a.cities'],
    [{ ...plain(sample), a: { ...sample.a, mustSee: Array(100).fill('x') } }, 'comparison.a.mustSee'],
    [{ ...plain(sample), a: { ...sample.a, budget: { ...sample.a.budget, tiers: { ...sample.a.budget.tiers, mid: undefined } } } }, 'comparison.a.budget.tiers.mid'],
    [{ ...plain(sample), a: { ...sample.a, budget: { ...sample.a.budget, tier: 'free' } } }, 'comparison.a.budget.tier'],
    [{ ...plain(sample), a: { ...sample.a, travel: { ...sample.a.travel, legs: [null] } } }, 'comparison.a.travel.legs[0]'],
    [{ ...plain(sample), a: { ...sample.a, travel: { ...sample.a.travel, totalHours: Number.NaN } } }, 'comparison.a.travel.totalHours'],
    [{ ...plain(sample), b: { ...sample.b, firstCity: { ...sample.b.firstCity, bestMonths: 'May' } } }, 'comparison.b.firstCity.bestMonths'],
    [{ ...plain(sample), b: { ...sample.b, firstCity: undefined } }, 'comparison.b.firstCity'],
    [{ ...plain(sample), differences: undefined }, 'comparison.differences'],
    [{ ...plain(sample), differences: { ...sample.differences, cheaperTotal: 'x' } }, 'comparison.differences.cheaperTotal'],
    [{ ...plain(sample), differences: { ...sample.differences, budget: { ...sample.differences.budget, luxury: { total: Number.NaN, perPerson: 0, perPersonPerDay: 0 } } } }, 'comparison.differences.budget.luxury.total'],
    [{ ...plain(sample), a: { ...sample.a, firstCity: { ...sample.a.firstCity, travelMonth: { month: 4, name: 'April', avgHighC: 'warm', rainyDays: 3 } } } }, 'comparison.a.firstCity.travelMonth.avgHighC'],
  ];
  for (const [data, path] of cases) assert.deepEqual(readModel(data), { error: path }, JSON.stringify(data).slice(0, 120));
});

test('the signed formatters read the difference column', () => {
  assert.equal(signedNumber(0), '0');
  assert.equal(signedNumber(7), '+7');
  assert.equal(signedNumber(-2), '-2');
  assert.equal(signedMoney(0), '$0');
  assert.equal(signedMoney(120), '+$120');
  assert.equal(signedMoney(-380), '-$380');
  assert.equal(signedHours(0), '0 h');
  assert.equal(signedHours(0.7), '+0.7 h');
  assert.equal(signedHours(-0.7), '-0.7 h');
  assert.equal(COMPARE_SUBTITLE, 'Differences are A minus B; a negative budget means A is cheaper.');
});

test('the rows carry both sides, the three tiers (total and per person), travel hours, best months and must-see sights', () => {
  const rows = compareRows(sample);
  const by = (key) => rows.find((r) => r.key === key);
  assert.deepEqual(rows.map((r) => r.key), [
    'trip', 'cities', 'days', 'sights', 'travel',
    'budget-total', 'budget-per-person', 'mid-total', 'mid-per-person', 'luxury-total', 'luxury-per-person',
    'best-months', 'must-see',
  ]);
  assert.equal(by('trip').a, sample.a.title);
  assert.equal(by('cities').a, 'Tokyo, Kyoto');
  assert.equal(by('cities').b, 'Lisbon, Porto');
  assert.equal(by('days').a, '6');
  assert.equal(by('days').b, '5');
  assert.equal(by('days').diff, '+1');
  assert.equal(by('sights').diff, signedNumber(sample.differences.sights));
  assert.equal(by('travel').a, '2.7 h');
  assert.equal(by('travel').b, '3.4 h');
  assert.equal(by('travel').aNote, '1 leg: train 2.7 h');
  assert.equal(by('travel').diff, '-0.7 h');
  for (const tier of ['budget', 'mid', 'luxury']) {
    const t = by(`${tier}-total`);
    const p = by(`${tier}-per-person`);
    assert.equal(t.label, `${COMPARE_TIER_LABELS[tier]} total`);
    assert.equal(p.label, `${COMPARE_TIER_LABELS[tier]} per person`);
    assert.equal(t.a, money(sample.a.budget.tiers[tier].total));
    assert.equal(t.b, money(sample.b.budget.tiers[tier].total));
    assert.equal(t.diff, signedMoney(sample.differences.budget[tier].total));
    assert.equal(p.a, money(sample.a.budget.tiers[tier].perPerson));
    assert.equal(p.b, money(sample.b.budget.tiers[tier].perPerson));
    assert.equal(p.diff, signedMoney(sample.differences.budget[tier].perPerson));
    const lower = sample.a.budget.tiers[tier].total < sample.b.budget.tiers[tier].total ? 'a' : sample.a.budget.tiers[tier].total > sample.b.budget.tiers[tier].total ? 'b' : 'tie';
    assert.equal(t.better, lower);
  }
  assert.equal(by('best-months').a, `Tokyo: ${sample.a.firstCity.bestMonthsText}`);
  assert.equal(by('best-months').b, `Lisbon: ${sample.b.firstCity.bestMonthsText}`);
  assert.equal(by('must-see').a, 'Fushimi Inari Taisha');
  assert.equal(by('must-see').b, 'Belem Tower');
});

test('the headline differences match the plain-text table', () => {
  const lines = compareHeadline(sample);
  assert.equal(lines.length, 5);
  const text = compareSummary(sample);
  for (const line of lines) assert.ok(text.includes(line), `the text table has "${line}"`);
  assert.ok(lines.some((l) => /^Cheaper per person per day \(mid tier\): [AB], /.test(l)));
  assert.ok(lines.some((l) => /^Cheaper in total \(mid tier\): [AB], /.test(l)));
  assert.ok(lines.includes('Inter-city travel time: B has 0.7 h more (3.4 h vs 2.7 h).'));
  assert.ok(lines.includes('Sights: A has more, 22 vs 15 (+7).'));
  assert.ok(lines.includes('Length: A is longer, 6 days vs 5.'));
  const tieLines = compareHeadline(tie);
  assert.ok(tieLines.some((l) => /^Cheaper per person per day \(mid tier\): tie at \$/.test(l)));
  assert.ok(tieLines.some((l) => /^Cheaper in total \(mid tier\): tie at \$/.test(l)));
  assert.ok(tieLines.includes('Inter-city travel time: tie at 0 h.'));
  assert.ok(tieLines.some((l) => /^Sights: tie at \d+\.$/.test(l)));
  assert.ok(!tieLines.some((l) => l.startsWith('Length:')), 'equal lengths add no length line, as in the text table');
});

for (const theme of themes) {
  test(`${theme.id}: the compare view shows both trips side by side with the differences highlighted`, () => {
    const panel = new FakeElement('div');
    theme.render(panel, { kind: 'comparison', comparison: plain(sample) }, actionsFor(theme.id));
    assert.equal(headingOf(panel), 'Trip comparison');
    assert.ok(panel.textContent.includes(COMPARE_SUBTITLE), 'the subtitle explains the A-minus-B differences');
    assert.ok([...panel.all()].some((e) => e.tagName === 'SELECT' && e.getAttribute('aria-label') === 'UI theme'), 'the layout picker is present');

    const table = tableOf(panel);
    assert.ok(table, 'a table renders');
    assert.equal(table.className, 'cmp-table');
    const cols = [...table.all()].filter((e) => e.tagName === 'TH' && e.getAttribute('scope') === 'col').map((e) => e.textContent);
    assert.deepEqual(cols, ['Measure', 'Trip A', 'Trip B', 'A minus B']);
    assert.equal([...table.all()].find((e) => e.tagName === 'CAPTION')?.className, 'sr-only', 'the table has a caption for screen readers');

    const cities = rowOf(panel, 'cities');
    assert.equal(cellOf(cities, 'cmp-a').textContent, 'Tokyo, Kyoto');
    assert.equal(cellOf(cities, 'cmp-b').textContent, 'Lisbon, Porto');
    assert.equal(cellOf(rowOf(panel, 'days'), 'cmp-diff').textContent, '+1');
    assert.ok(cellOf(rowOf(panel, 'days'), 'cmp-diff').className.includes('cmp-different'));

    const travel = rowOf(panel, 'travel');
    assert.equal(cellOf(travel, 'cmp-a').textContent, '2.7 h1 leg: train 2.7 h');
    assert.equal(cellOf(travel, 'cmp-b').textContent, '3.4 h1 leg: train 3.4 h');
    assert.equal(cellOf(travel, 'cmp-diff').textContent, '-0.7 h');

    for (const tier of ['budget', 'mid', 'luxury']) {
      for (const kind of ['total', 'per-person']) {
        const row = rowOf(panel, `${tier}-${kind}`);
        const a = sample.a.budget.tiers[tier][kind === 'total' ? 'total' : 'perPerson'];
        const b = sample.b.budget.tiers[tier][kind === 'total' ? 'total' : 'perPerson'];
        assert.ok(cellOf(row, 'cmp-a').textContent.startsWith(money(a)), `${theme.id}: ${tier} ${kind} A`);
        assert.ok(cellOf(row, 'cmp-b').textContent.startsWith(money(b)), `${theme.id}: ${tier} ${kind} B`);
        const diff = cellOf(row, 'cmp-diff');
        if (a === b) {
          assert.equal(diff.textContent, '$0');
          assert.ok(diff.className.includes('cmp-same'));
          assert.ok(!cellOf(row, 'cmp-a').className.includes('cmp-lower') && !cellOf(row, 'cmp-b').className.includes('cmp-lower'), 'a tie marks neither side lower');
        } else {
          assert.equal(diff.textContent, a < b ? `-${money(b - a)}` : `+${money(a - b)}`);
          assert.ok(diff.className.includes('cmp-different'));
          const lower = cellOf(row, a < b ? 'cmp-a' : 'cmp-b');
          assert.ok(lower.className.includes('cmp-lower'));
          assert.ok(lower.textContent.endsWith('Lower'), 'the cheaper side says Lower in words, not only in colour');
          assert.ok(!cellOf(row, a < b ? 'cmp-b' : 'cmp-a').className.includes('cmp-lower'));
        }
      }
    }

    const months = rowOf(panel, 'best-months');
    assert.ok(cellOf(months, 'cmp-a').textContent.includes(sample.a.firstCity.bestMonthsText));
    assert.ok(cellOf(months, 'cmp-b').textContent.includes(sample.b.firstCity.bestMonthsText));
    const must = rowOf(panel, 'must-see');
    assert.equal(cellOf(must, 'cmp-a').textContent, 'Fushimi Inari Taisha');
    assert.equal(cellOf(must, 'cmp-b').textContent, 'Belem Tower');

    const verdicts = [...panel.all()].find((e) => e.className === 'cmp-verdicts');
    assert.ok(verdicts, 'the headline differences are listed under the table');
    assert.deepEqual(verdicts.children.map((li) => li.textContent), compareHeadline(sample));
    const climate = [...panel.all()].find((e) => e.className === 'cmp-climate');
    assert.ok(climate, 'the first-city climate notes are shown');
    assert.ok(climate.textContent.includes(`Trip A: ${sample.a.firstCity.note}`));
    assert.ok(climate.textContent.includes(`Trip B: ${sample.b.firstCity.note}`));
    assert.ok(!/NaN|undefined|\[object/.test(panel.textContent));
    assert.equal([...panel.all()].filter((e) => e.tagName === 'BUTTON').length, 0, 'a comparison has no actions');
  });

  test(`${theme.id}: a tie marks no side lower, and an older result without mustSee renders`, () => {
    const tiePanel = new FakeElement('div');
    theme.render(tiePanel, { kind: 'comparison', comparison: plain(tie) }, actionsFor(theme.id));
    assert.equal(rowOf(tiePanel, 'days').children.length, 4);
    assert.equal(cellOf(rowOf(tiePanel, 'days'), 'cmp-diff').textContent, '0');
    assert.ok(cellOf(rowOf(tiePanel, 'days'), 'cmp-diff').className.includes('cmp-same'));
    assert.equal([...tiePanel.all()].filter((e) => e.className.includes('cmp-lower')).length, 0);
    assert.ok([...tiePanel.all()].find((e) => e.className === 'cmp-verdicts').textContent.includes('tie'));
    const tieMust = rowOf(tiePanel, 'must-see');
    assert.equal(cellOf(tieMust, 'cmp-a').textContent, 'None requested');
    assert.equal(cellOf(tieMust, 'cmp-b').textContent, 'None requested');

    const old = plain(sample);
    delete old.a.mustSee;
    const panel = new FakeElement('div');
    theme.render(panel, readModel(old), actionsFor(theme.id));
    assert.equal(headingOf(panel), 'Trip comparison');
    assert.equal(cellOf(rowOf(panel, 'must-see'), 'cmp-a').textContent, 'None requested');
    assert.ok(cellOf(rowOf(panel, 'must-see'), 'cmp-b').textContent.includes('Belem Tower'));
  });
}

test('the shared builders render with text nodes only', () => {
  const table = compareTable(compareRows(sample));
  assert.equal(table.tagName, 'TABLE');
  const ul = compareVerdicts(compareHeadline(sample));
  assert.equal(ul.tagName, 'UL');
  const climate = compareClimates(sample);
  assert.equal(climate.tagName, 'UL');
  assert.equal(climate.children.length, 2);
});
