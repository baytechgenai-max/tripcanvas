// The live card (round 10): weather and exchange rates the server's optional live adapters fetched,
// shown in every layout only when the trip carries them, marked "Live" with source and time.
// The off case (no `live` block: byte-identical DOM) is frontend/test/live-off.test.mjs.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FakeElement } from './fake-dom.mjs';

const { themes } = await import('../src/ui/registry.ts');
const { describeLeg } = await import('../src/ui/legs.ts');
const { liveArgs, liveCard } = await import('../src/ui/live.ts');
const { planTrip } = await import('../../backend/src/engine/planner.ts');

const base = planTrip({ destinations: ['Tokyo', 'Kyoto'], days: 4, startDate: '2026-12-22' });
const live = {
  weather: {
    live: true,
    status: 'partial',
    source: 'Open-Meteo',
    sourceUrl: 'https://open-meteo.com/',
    licence: 'CC BY 4.0 (free for non-commercial use)',
    credit: 'Weather data by Open-Meteo.com',
    fetchedAt: '2026-12-20T12:00:00.000Z',
    cities: [
      { id: 'tokyo', name: 'Tokyo', status: 'ok', kind: 'forecast', days: [{ date: '2026-12-22', highC: 11.6, lowC: 3.2, precipMm: 0, precipChance: 70 }, { date: '2026-12-23', highC: 9, lowC: 2, precipMm: 0 }] },
      { id: 'kyoto', name: 'Kyoto', status: 'unavailable', note: 'api.open-meteo.com did not answer within 4000 ms' },
    ],
  },
  fx: {
    live: true,
    status: 'ok',
    source: 'Frankfurter (European Central Bank reference rates)',
    sourceUrl: 'https://frankfurter.dev/',
    licence: 'ECB',
    credit: 'European Central Bank reference rates, via Frankfurter',
    fetchedAt: '2026-12-20T12:00:00.000Z',
    rateDate: '2026-12-18',
    base: 'USD',
    requested: 'GBP',
    rates: [{ currency: 'GBP', status: 'ok', rate: 0.7891, total: 1234.5, perPerson: 617.25, perPersonPerDay: 154.31 }, { currency: 'JPY', status: 'ok', rate: 150, total: 234000, perPerson: 117000, perPersonPerDay: 29250 }],
  },
};

function render(theme, t) {
  const actions = {
    plan() {}, explore() {}, replan() {}, move() {}, exportTrip() {}, requestFullscreen() {}, setTheme() {}, focusCity() {}, scrollTo() {},
    can: (f) => f !== 'reorder',
    describeLeg,
    themes: themes.map(({ id, name, description }) => ({ id, name, description })),
    currentTheme: theme.id,
  };
  const panel = new FakeElement('div');
  theme.render(panel, { kind: 'trip', trip: t }, actions);
  return panel;
}
const cards = (panel) => [...panel.all()].filter((el) => el.className === 'livecard');

test('every layout shows the live card once, marked Live, with its values, source and time', () => {
  for (const theme of themes) {
    const [card, ...more] = cards(render(theme, { ...base, live }));
    assert.ok(card, `${theme.id}: no live card`);
    assert.equal(more.length, 0);
    assert.equal(card.getAttribute('aria-label'), 'Live values');
    const text = card.textContent;
    assert.match(text, /^Live /);
    assert.match(text, /Tokyo · forecast · highs 9–12°C, lows 2–3°C · rain likely on 1 day/);
    assert.match(text, /Kyoto: weather unavailable \(api\.open-meteo\.com did not answer within 4000 ms\)/);
    assert.match(text, /≈ 1,234.5 GBP in all · 1 USD = 0\.7891 GBP/);
    assert.match(text, /≈ 234,000 JPY in all/);
    assert.match(text, /Weather data by Open-Meteo\.com \(CC BY 4\.0 \(free for non-commercial use\)\), fetched 2026-12-20 12:00 UTC\./);
    assert.match(text, /European Central Bank reference rates, via Frankfurter of 2026-12-18, fetched 2026-12-20 12:00 UTC\./);
  }
});

test('no live block, or one not marked live, renders nothing', () => {
  for (const theme of themes) assert.equal(cards(render(theme, base)).length, 0);
  assert.equal(liveCard(base), null);
  assert.equal(liveCard({ ...base, live: {} }), null);
  assert.equal(liveCard({ ...base, live: { weather: { ...live.weather, live: 'yes' } } }), null);
});

test('hostile live values never throw and never print NaN or undefined', () => {
  const odd = [
    { weather: { live: true, cities: 'x' } },
    { weather: { live: true, cities: [null, 1, { name: 'A', status: 'ok', days: [{ highC: 'hot' }] }, { name: 'B', status: 'ok', kind: 'recent-years', years: ['x'], days: [{ highC: 1, lowC: 0 }] }] } },
    { fx: { live: true, rates: [null, { currency: 'EUR', status: 'ok', total: 'lots' }, { status: 'ok' }], fetchedAt: 'yesterday' } },
    { fx: { live: true, rates: Array.from({ length: 500 }, () => ({ currency: 'EUR', status: 'ok', rate: 1, total: 1 })) } },
  ];
  for (const l of odd) {
    const card = liveCard({ ...base, live: l });
    assert.ok(card);
    assert.doesNotMatch(card.textContent, /NaN|undefined|null|Infinity/);
    assert.ok([...card.all()].filter((el) => el.tagName === 'LI').length <= 32);
  }
});

test('a re-plan keeps the currency the caller asked for, and only that', () => {
  assert.deepEqual(liveArgs(base), {});
  assert.deepEqual(liveArgs({ ...base, live }), { currency: 'GBP' });
  assert.deepEqual(liveArgs({ ...base, live: { fx: { requested: 'not a code' } } }), {});
});
