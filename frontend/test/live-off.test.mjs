// Live adapters off = the view as it was (round 10). A trip carries `live` only when the server's
// weather or exchange-rate adapters are switched on; without it every layout must render exactly
// what it rendered before the live card existed. The snapshot was recorded from main at 58a296d,
// before the live card landed (refreshed 2026-12-21: the explore result's match count changed with
// the 20 new cities; again 2026-12-23: the budget card now names the party, `party of N`, and
// nothing else changed; again 2026-12-24 for round 35: one more export button, `Spreadsheet
// (.csv)`, in every trip layout and nothing else; again 2026-12-26 for round 39: Classic's cost
// bar is aria-hidden like Timeline's and Compact's, and nothing else; again 2026-12-28 for round
// 48: every stop's Remove button is now in a .stopctl group next to the new must-see toggle
// button.pin, in all three layouts, and nothing else). Refresh it (only when a
// layout or the dataset changes on purpose) with:
//   UPDATE_SNAPSHOTS=1 node --import tsx --test frontend/test/live-off.test.mjs
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { FakeElement } from './fake-dom.mjs';

// Dates are formatted in the reader's locale; pin it so the snapshot reads the same on every runner.
const RealDTF = Intl.DateTimeFormat;
Intl.DateTimeFormat = function DateTimeFormat(locale, options) {
  return new RealDTF(locale ?? 'en-US', { timeZone: 'UTC', ...options });
};

const { themes } = await import('../src/ui/registry.ts');
const { describeLeg } = await import('../src/ui/legs.ts');
const { planTrip } = await import('../../backend/src/engine/planner.ts');
const { exploreDestinations } = await import('../../backend/src/engine/search.ts');
const { allDestinations } = await import('../../backend/src/data.ts');

const SNAPSHOT = join(dirname(fileURLToPath(import.meta.url)), 'snapshots', 'live-off-dom.json');

const TRIPS = [
  { destinations: ['Tokyo', 'Kyoto'], days: 6, startDate: '2027-04-12', interests: ['food'] },
  { destinations: 'Lisbon and Porto', month: 5, travelers: 3, budgetUSD: 2500 },
  { destinations: ['Paris', 'London', 'Edinburgh'], days: 9, travelMode: 'train', startDate: '2027-06-01', style: 'luxury' },
];

function actionsFor(theme) {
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
    can: (f) => f !== 'reorder',
    describeLeg,
    themes: themes.map(({ id, name, description }) => ({ id, name, description })),
    currentTheme: theme.id,
  };
}

/** The rendered tree as text: tag, class, attributes, inline style and text, depth first. */
function serialize(node, depth = 0) {
  if (typeof node === 'string') return `${' '.repeat(depth)}"${node}"`;
  const attrs = [...node.attrs].map(([k, v]) => `${k}=${JSON.stringify(v)}`).join(' ');
  const style = Object.keys(node.style).length ? ` style=${JSON.stringify(node.style)}` : '';
  const head = `${' '.repeat(depth)}<${node.tagName.toLowerCase()}${node.className ? `.${node.className.replace(/ /g, '.')}` : ''}${attrs ? ` ${attrs}` : ''}${style}>`;
  return [head, ...node.children.map((c) => serialize(c, depth + 1))].join('\n');
}

function renderAll() {
  const out = {};
  const models = [
    ...TRIPS.map((args) => ({ kind: 'trip', trip: planTrip(args) })),
    { kind: 'explore', explore: exploreDestinations({ month: 10, interests: ['food', 'history'], limit: 5 }, allDestinations()) },
  ];
  for (const theme of themes) {
    models.forEach((model, i) => {
      const panel = new FakeElement('div');
      theme.render(panel, model, actionsFor(theme));
      out[`${theme.id}/${i}`] = serialize(panel);
    });
  }
  return out;
}

test('with no live values, every layout renders byte-identical DOM to the snapshot from before the live card', () => {
  const now = renderAll();
  if (process.env.UPDATE_SNAPSHOTS === '1' || !existsSync(SNAPSHOT)) {
    writeFileSync(SNAPSHOT, `${JSON.stringify(now, null, 1)}\n`);
    return;
  }
  const was = JSON.parse(readFileSync(SNAPSHOT, 'utf8'));
  assert.deepEqual(Object.keys(now).sort(), Object.keys(was).sort());
  for (const key of Object.keys(was)) {
    if (now[key] === was[key]) continue;
    const a = now[key].split('\n');
    const b = was[key].split('\n');
    const i = a.findIndex((line, j) => line !== b[j]);
    assert.fail(`${key} changed at line ${i + 1}:\n  was: ${b[i]}\n  now: ${a[i]}`);
  }
});
