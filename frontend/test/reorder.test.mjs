// Reordering days and stops (round 10), behind the reorder switch. With the switch off every
// layout renders exactly what it did before; with it on, every stop and day gets Earlier / Later
// buttons (and a drag grip), and a move turns into the `order` the re-plan sends to the server.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FakeElement } from './fake-dom.mjs';

const { themes } = await import('../src/ui/registry.ts');
const { describeLeg } = await import('../src/ui/legs.ts');
const { planMove } = await import('../src/ui/reorder.ts');
const { planTrip } = await import('../../backend/src/engine/planner.ts');

const trip = planTrip({ destinations: ['Tokyo', 'Kyoto'], days: 6, startDate: '2027-04-12', interests: ['food'] });

function render(theme, t, reorder) {
  const moves = [];
  const patches = [];
  const actions = {
    plan() {},
    explore() {},
    replan: (p) => patches.push(p),
    move: (m) => moves.push(m),
    exportTrip() {},
    requestFullscreen() {},
    setTheme() {},
    focusCity() {},
    scrollTo() {},
    can: (f) => (f === 'reorder' ? reorder : true),
    describeLeg,
    themes: themes.map(({ id, name, description }) => ({ id, name, description })),
    currentTheme: theme.id,
  };
  const panel = new FakeElement('div');
  theme.render(panel, { kind: 'trip', trip: t }, actions);
  return { panel, moves, patches };
}

const buttons = (panel, label) => [...panel.all()].filter((el) => el.tagName === 'BUTTON' && el.getAttribute('aria-label') === label);
const disabled = (el) => el.getAttribute('disabled') !== null;

for (const theme of themes) {
  test(`${theme.id}: with the switch off nothing reorder-related is drawn`, () => {
    const { panel } = render(theme, trip, false);
    const all = [...panel.all()];
    assert.equal(all.filter((el) => /\b(mv|grip)\b/.test(el.className)).length, 0);
    assert.equal(all.filter((el) => el.getAttribute('data-drag-group') !== null).length, 0);
    assert.equal(all.filter((el) => /^Move /.test(el.getAttribute('aria-label') ?? '')).length, 0);
    // And the stops and days carry exactly the classes and attributes they always had.
    assert.ok(all.filter((el) => el.tagName === 'LI' && el.className === 'stop').every((el) => el.attrs.size === 0));
    // Turning it on adds to the tree; nothing else in it changes order or text.
    const on = render(theme, trip, true).panel;
    const strip = (el) => (typeof el === 'string' ? el : /\b(mv|grip)\b/.test(el.className) ? '' : `${el.tagName}${el.children.map(strip).join('')}`);
    assert.equal(strip(on), strip(panel));
  });

  test(`${theme.id}: with the switch on every stop and day can move earlier and later`, () => {
    const { panel, moves } = render(theme, trip, true);
    for (const d of trip.days) {
      d.stops.forEach((s, i) => {
        if (d.stops.length < 2) return;
        const [up] = buttons(panel, `Move ${s.name} earlier`);
        const [down] = buttons(panel, `Move ${s.name} later`);
        assert.ok(up && down, `${theme.id}: day ${d.day} ${s.name}`);
        assert.equal(disabled(up), i === 0);
        assert.equal(disabled(down), i === d.stops.length - 1);
        if (i > 0) {
          up.fire('click');
          assert.deepEqual(moves.at(-1), { kind: 'stop', day: d.day, from: i, to: i - 1 });
        }
        if (i < d.stops.length - 1) {
          // Alt+Down on either button moves it too; Down alone is left to the page.
          let prevented = false;
          up.fire('keydown', { key: 'ArrowDown', altKey: true, ctrlKey: false, metaKey: false, preventDefault: () => (prevented = true) });
          assert.ok(prevented);
          assert.deepEqual(moves.at(-1), { kind: 'stop', day: d.day, from: i, to: i + 1 });
          const n = moves.length;
          down.fire('keydown', { key: 'ArrowDown', altKey: false, ctrlKey: false, metaKey: false, preventDefault() {} });
          assert.equal(moves.length, n);
        }
      });
    }
    for (const c of trip.cities) {
      const days = trip.days.filter((d) => d.destinationId === c.id);
      days.forEach((d, i) => {
        const [up] = buttons(panel, `Move day ${d.day} earlier`);
        const [down] = buttons(panel, `Move day ${d.day} later`);
        assert.ok(up && down, `${theme.id}: day ${d.day}`);
        assert.equal(up.getAttribute('data-move-day'), String(d.day));
        assert.equal(disabled(up), i === 0);
        assert.equal(disabled(down), i === days.length - 1);
        if (i < days.length - 1) {
          down.fire('click');
          assert.deepEqual(moves.at(-1), { kind: 'day', day: d.day, to: days[i + 1].day });
        }
      });
    }
    // Drag groups: one per day's stops, one per city's days.
    const groups = [...panel.all()].map((el) => el.getAttribute('data-drag-group')).filter(Boolean);
    for (const c of trip.cities) assert.ok(groups.includes(`days-${c.id}`), c.id);
    assert.ok(groups.includes('stops-2'));
    // Every mover control is a button (or the hidden grip): no new focus stops of other kinds.
    for (const el of [...panel.all()].filter((x) => x.className.includes('grip'))) assert.equal(el.getAttribute('aria-hidden'), 'true');
  });
}

test('planMove: a stop moved within its day, then re-planned by the engine', () => {
  const d = trip.days.find((x, i) => i > 0 && x.destinationId === 'tokyo' && x.stops.length >= 3);
  assert.ok(d);
  const m = planMove(trip, { kind: 'stop', day: d.day, from: 0, to: 2 });
  assert.ok(m);
  const tokyo = m.order.find((o) => o.city === 'tokyo');
  const di = trip.days.filter((x) => x.destinationId === 'tokyo').indexOf(d);
  const want = d.stops.map((s) => s.poiId);
  want.splice(2, 0, want.shift());
  assert.deepEqual(tokyo.days[di], want);
  // The engine plans it in that order, and the announcement reads the new plan.
  const next = planTrip({ ...trip.request, order: m.order });
  assert.deepEqual(next.days.find((x) => x.day === d.day).stops.map((s) => s.poiId), want);
  const moved = d.stops[0];
  const at = next.days.find((x) => x.day === d.day).stops[2];
  assert.equal(m.announce(next), `Moved ${moved.name} to stop 3 of ${d.stops.length} on day ${d.day}, now at ${at.start}.`);
  assert.match(m.note, new RegExp(`moved ${moved.name} from the 1st to the 3rd stop of day ${d.day} in Tokyo`));
  // A second move in another city keeps the first one.
  const k = next.days.find((x) => x.destinationId === 'kyoto' && x.stops.length >= 2);
  const m2 = planMove(next, { kind: 'stop', day: k.day, from: 1, to: 0 });
  assert.deepEqual(m2.order.find((o) => o.city === 'tokyo'), next.request.order.find((o) => o.city === 'tokyo'));
  assert.ok(m2.order.some((o) => o.city === 'kyoto'));
});

test('planMove: a day moved among its city\'s days; focus follows the day number it lands on', () => {
  const kyoto = trip.days.filter((x) => x.destinationId === 'kyoto');
  const last = kyoto.at(-1);
  const m = planMove(trip, { kind: 'day', day: last.day, to: kyoto[0].day });
  assert.ok(m);
  assert.equal(m.focusDay, kyoto[0].day);
  const days = m.order.find((o) => o.city === 'kyoto').days;
  assert.deepEqual(days[0], last.stops.map((s) => s.poiId));
  const next = planTrip({ ...trip.request, order: m.order });
  assert.match(m.announce(next), new RegExp(`^Moved day ${last.day} to day ${kyoto[0].day} of Kyoto`));
  // Not across cities, not onto itself, not out of range.
  assert.equal(planMove(trip, { kind: 'day', day: last.day, to: 1 }), undefined);
  assert.equal(planMove(trip, { kind: 'day', day: last.day, to: last.day }), undefined);
  assert.equal(planMove(trip, { kind: 'stop', day: 1, from: 0, to: 99 }), undefined);
  assert.equal(planMove(trip, { kind: 'stop', day: 99, from: 0, to: 1 }), undefined);
});

test('planMove keeps a sight the last plan could not fit in the traveller\'s order', () => {
  // Everything on Lisbon's first day: some of it runs past midnight and is not shown.
  const base = planTrip({ destinations: ['Lisbon'], days: 3 });
  const all = base.days.flatMap((d) => d.stops.map((s) => s.poiId));
  const t = planTrip({ ...base.request, order: [{ city: 'lisbon', days: [all, [], []] }] });
  const shownFirst = t.days[0].stops.map((s) => s.poiId);
  const unfit = all.filter((id) => !shownFirst.includes(id));
  assert.ok(unfit.length > 0);
  const m = planMove(t, { kind: 'stop', day: 1, from: 1, to: 0 });
  const first = m.order[0].days[0];
  assert.deepEqual(first.slice(shownFirst.length), unfit);
  assert.deepEqual(first.slice(0, 2), [shownFirst[1], shownFirst[0]]);
});
