// The export buttons in every layout: the calendar, Markdown, the CSV spreadsheet, the printable
// HTML page and the three map files (KML, GPX, GeoJSON), in one order and in the same words, each calling the one `exportTrip`
// action with its format (the one download path in main.ts). Built through `h`, so no innerHTML: a
// throwing setter would fail the test if one were used.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FakeElement } from './fake-dom.mjs';

for (const prop of ['innerHTML', 'outerHTML']) {
  Object.defineProperty(FakeElement.prototype, prop, {
    configurable: true,
    get: () => '',
    set() {
      throw new Error(`${prop} was set`);
    },
  });
}

const { themes } = await import('../src/ui/registry.ts');
const { describeLeg } = await import('../src/ui/legs.ts');
const { EXPORT_BUTTONS } = await import('../src/ui/dom.ts');
const { planTrip } = await import('../../backend/src/engine/planner.ts');

const trip = JSON.parse(JSON.stringify(planTrip({ destinations: ['Tokyo', 'Kyoto', 'Osaka'], days: 6, startDate: '2027-04-05' })));

test('the export buttons are one list of seven formats with the words the docs give', () => {
  assert.deepEqual(
    EXPORT_BUTTONS.map((b) => [b.format, b.label]),
    [
      ['ics', 'Calendar (.ics)'],
      ['markdown', 'Markdown'],
      ['csv', 'Spreadsheet (.csv)'],
      ['html', 'Printable page (.html)'],
      ['kml', 'Map (.kml)'],
      ['gpx', 'Route (.gpx)'],
      ['geojson', 'GeoJSON'],
    ],
  );
  for (const b of EXPORT_BUTTONS) assert.ok(b.title.length > 10, b.format);
});

for (const theme of themes) {
  test(`${theme.id}: seven export buttons, each asks for its own format`, () => {
    const asked = [];
    const actions = {
      plan() {}, explore() {}, replan() {}, requestFullscreen() {}, setTheme() {}, focusCity() {}, scrollTo() {},
      exportTrip: (f) => asked.push(f),
      can: () => true,
      describeLeg,
      themes: themes.map(({ id, name, description }) => ({ id, name, description })),
      currentTheme: theme.id,
    };
    const panel = new FakeElement('div');
    theme.render(panel, { kind: 'trip', trip }, actions);
    const row = [...panel.all()].find((e) => e.className === 'actions');
    assert.ok(row, 'an actions row');
    const buttons = row.children.filter((c) => c instanceof FakeElement && c.tagName === 'BUTTON' && EXPORT_BUTTONS.some((b) => b.label === c.textContent));
    assert.deepEqual(buttons.map((b) => b.textContent), EXPORT_BUTTONS.map((b) => b.label));
    for (const b of buttons) {
      assert.equal(b.className, 'ghost');
      assert.equal(b.getAttribute('type'), 'button');
      assert.ok((b.getAttribute('title') ?? '').length > 10, `${b.textContent} has a title`);
      b.fire('click');
    }
    assert.deepEqual(asked, ['ics', 'markdown', 'csv', 'html', 'kml', 'gpx', 'geojson']);
  });
}
