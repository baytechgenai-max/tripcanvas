// Pinning stops as must-see from the view (round 48): every stop has a toggle next to Remove.
// Pinning adds the stop's sight id to plan_trip's `mustSee` and re-plans on the server; unpinning
// takes it out. A pinned stop shows the Must-see chip and the server keeps it. Removing a pinned
// stop also unpins it (the server lets a must-see win over excludePois, so the stop would come
// back otherwise). The pure half turns a toggle into the patch, the announcement and the note for
// the model; the DOM half checks the control in every layout.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FakeElement } from './fake-dom.mjs';

const { themes } = await import('../src/ui/registry.ts');
const { describeLeg } = await import('../src/ui/legs.ts');
const { atPinLimit, isPinned, MAX_MUST_SEE, pinnedIds, pinToggle, planPin, removePatch, stopButtons } = await import('../src/ui/mustsee.ts');
const { planTrip } = await import('../../backend/src/engine/planner.ts');

const trip = planTrip({ destinations: ['Tokyo', 'Kyoto'], days: 6, startDate: '2027-04-12', interests: ['food'] });
const allStops = (t) => t.days.flatMap((d) => d.stops);

test('planPin: pinning a stop sends its sight id in mustSee and the server flags it must-see', () => {
  const stop = trip.days[1].stops[0];
  assert.equal(isPinned(trip, stop), false);
  assert.deepEqual(pinnedIds(trip), []);
  const plan = planPin(trip, stop);
  assert.ok(plan);
  assert.equal(plan.kind, 'pin');
  assert.deepEqual(plan.patch, { mustSee: [stop.poiId] });
  const next = planTrip({ ...trip.request, ...plan.patch });
  const now = next.days.find((d) => d.stops.some((s) => s.poiId === stop.poiId));
  const at = now.stops.find((s) => s.poiId === stop.poiId);
  assert.equal(at.mustSee, true, 'the server flags the pinned stop');
  assert.equal(isPinned(next, at), true);
  assert.deepEqual(next.request.mustSee, [stop.poiId]);
  assert.equal(plan.announce(next), `Pinned ${stop.name} as a must-see; it is on day ${now.day} at ${at.start}.`);
  assert.ok(plan.note.includes(`pinned ${stop.name} as a must-see`), plan.note);
  assert.ok(plan.note.includes(`[${JSON.stringify(stop.name)}]`), `note names the new mustSee: ${plan.note}`);
  assert.match(plan.note, /request\.mustSee/);
});

test('planPin: unpinning takes the stop out of mustSee; an existing must-see is kept when another is pinned', () => {
  const base = planTrip({ destinations: ['Tokyo', 'Kyoto'], days: 6, startDate: '2027-04-12', mustSee: ['Fushimi Inari Taisha'] });
  assert.equal(base.request.mustSee.length, 1);
  const pinnedStop = allStops(base).find((s) => s.mustSee);
  assert.ok(pinnedStop);
  const other = base.days[1].stops.find((s) => !s.mustSee && s.poiId !== pinnedStop.poiId);
  const add = planPin(base, other);
  assert.deepEqual(add.patch.mustSee.slice().sort(), [pinnedStop.poiId, other.poiId].sort());
  const both = planTrip({ ...base.request, ...add.patch });
  assert.equal(allStops(both).filter((s) => s.mustSee).length, 2, 'both are must-see');
  assert.ok(add.note.includes(JSON.stringify(other.name)) && add.note.includes(JSON.stringify(pinnedStop.name)), add.note);

  const plan = planPin(both, allStops(both).find((s) => s.poiId === other.poiId));
  assert.deepEqual(plan.patch, { mustSee: [pinnedStop.poiId] });
  const after = planTrip({ ...both.request, ...plan.patch });
  assert.equal(allStops(after).find((s) => s.poiId === other.poiId).mustSee, undefined);
  assert.equal(allStops(after).find((s) => s.poiId === pinnedStop.poiId).mustSee, true);
  assert.equal(plan.announce(after), `Unpinned ${other.name}; it is no longer a must-see.`);
  assert.match(plan.note, /unpinned/);
  assert.ok(plan.note.includes(`[${JSON.stringify(pinnedStop.name)}]`), plan.note);

  // Unpinning the last one sends an empty list.
  const last = planPin(after, allStops(after).find((s) => s.poiId === pinnedStop.poiId));
  assert.deepEqual(last.patch, { mustSee: [] });
  assert.match(last.note, /request\.mustSee is now empty|\[\]/);
});

test('planPin: stops at the 12 must-see cap; a 13th sight cannot be pinned until one is unpinned', () => {
  const wide = planTrip({ destinations: ['Rome', 'Florence'], days: 8 });
  const ids = [...new Set(allStops(wide).map((s) => s.poiId))].slice(0, MAX_MUST_SEE);
  assert.equal(ids.length, 12);
  const full = planTrip({ ...wide.request, mustSee: ids });
  assert.equal(new Set(full.request.mustSee).size, 12, 'the server echoed 12 must-sees');
  assert.equal(atPinLimit(full), true);
  const free = allStops(full).find((s) => !s.mustSee);
  assert.ok(free, 'a stop that is not pinned');
  assert.equal(planPin(full, free), undefined, 'no 13th pin');
  // Unpinning one is still allowed while at the cap.
  const pinned = allStops(full).find((s) => s.mustSee);
  const unpin = planPin(full, pinned);
  assert.ok(unpin);
  assert.equal(unpin.pin, false);
  assert.equal(unpin.patch.mustSee.length, 11);
  assert.equal(planPin(trip, trip.days[0].stops[0]).pin, true);
});

test('removePatch: removing a pinned stop also unpins it, so the must-see does not bring it back', () => {
  const base = planTrip({ destinations: ['Tokyo', 'Kyoto'], days: 6, startDate: '2027-04-12', mustSee: ['Fushimi Inari Taisha'] });
  const pinnedStop = allStops(base).find((s) => s.mustSee);
  const plain = allStops(base).find((s) => !s.mustSee);
  assert.deepEqual(removePatch(base, plain), { excludePois: [plain.poiId] });
  const patch = removePatch(base, pinnedStop);
  assert.deepEqual(patch, { excludePois: [pinnedStop.poiId], mustSee: [] });
  const removed = planTrip({ ...base.request, ...patch });
  assert.equal(allStops(removed).some((s) => s.poiId === pinnedStop.poiId), false, 'the pinned stop is really gone');
  assert.ok(!allStops(removed).some((s) => s.mustSee), 'nothing is left must-see');
  // Removing a plain stop keeps the pinned one.
  const keep = planTrip({ ...base.request, ...removePatch(base, plain) });
  assert.equal(allStops(keep).some((s) => s.poiId === pinnedStop.poiId && s.mustSee), true);
});

test('planPin: a must-see listed by name (an older echo) is matched and unpinned by name too', () => {
  const base = planTrip({ destinations: ['Rome'], days: 3, startDate: '2027-04-12', mustSee: ['Colosseum'] });
  const stop = allStops(base).find((s) => s.mustSee);
  assert.ok(stop);
  const asName = { ...base, request: { ...base.request, mustSee: [stop.name] } };
  assert.equal(isPinned(asName, stop), true);
  const plan = planPin(asName, stop);
  assert.ok(plan);
  assert.equal(plan.pin, false);
  assert.deepEqual(plan.patch, { mustSee: [] });
  const after = planTrip({ ...base.request, ...plan.patch });
  assert.equal(allStops(after).some((s) => s.mustSee), false);
});

test('planPin announcements: a stop that moved, and one that left the plan', () => {
  const stop = trip.days[2].stops[0];
  const plan = planPin(trip, stop);
  // Pin moved the stop to another day and time.
  const moved = {
    ...trip,
    days: trip.days.map((d) => ({ ...d, stops: d.stops.filter((s) => s.poiId !== stop.poiId) })),
  };
  moved.days[0].stops = [stop, ...moved.days[0].stops];
  assert.equal(plan.announce(moved), `Pinned ${stop.name} as a must-see; it moved to day 1 at ${stop.start}.`);
  // Pin dropped another stop from the plan (a full day): the announcement names it.
  const other = trip.days[0].stops.find((s) => s.poiId !== stop.poiId);
  const dropped = { ...trip, days: trip.days.map((d) => ({ ...d, stops: d.stops.filter((s) => s.poiId !== other.poiId) })) };
  assert.equal(plan.announce(dropped), `Pinned ${stop.name} as a must-see; it is on day 3 at ${stop.start}. Left out of the plan: ${other.name}.`);
  // The pinned stop itself did not fit: say so instead of pretending it is on a day.
  const gone = { ...trip, days: trip.days.map((d) => ({ ...d, stops: d.stops.filter((s) => s.poiId !== stop.poiId) })) };
  assert.ok(plan.announce(gone).startsWith(`Pinned ${stop.name} as a must-see, but it no longer fits in the plan`));
  // Unpinning: when the sight left the plan, or moved, say that.
  const pinnedTrip = planTrip({ ...trip.request, mustSee: [stop.poiId] });
  const pinnedStop = allStops(pinnedTrip).find((s) => s.poiId === stop.poiId);
  const unpin = planPin(pinnedTrip, pinnedStop);
  assert.ok(unpin.announce(gone).startsWith(`Unpinned ${stop.name}; it is no longer a must-see and left the plan`));
  assert.equal(unpin.announce(moved), `Unpinned ${stop.name}; it is no longer a must-see and moved to day 1 at ${stop.start}.`);
});

// ---------- the control in every layout ----------

function render(theme, t) {
  const calls = [];
  const actions = {
    plan() {},
    explore() {},
    replan: (patch, done) => calls.push({ patch, done }),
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
  const panel = new FakeElement('div');
  theme.render(panel, { kind: 'trip', trip: t }, actions);
  return { panel, calls };
}

const buttonsWith = (panel, cls) => [...panel.all()].filter((el) => el.tagName === 'BUTTON' && String(el.className).split(' ').includes(cls));

for (const theme of themes) {
  test(`${theme.id}: every stop has a must-see toggle named for the sight, next to Remove`, () => {
    const { panel, calls } = render(theme, trip);
    const rows = [...panel.all()].filter((el) => el.tagName === 'LI' && String(el.className).split(' ').includes('stop'));
    const stops = allStops(trip);
    assert.equal(rows.length, stops.length);
    rows.forEach((row, i) => {
      const s = stops[i];
      const inRow = [...row.all()].filter((el) => el.tagName === 'BUTTON');
      const pin = inRow.find((b) => String(b.className).split(' ').includes('pin'));
      const x = inRow.find((b) => String(b.className).split(' ').includes('x'));
      assert.ok(pin && x, `${theme.id}: ${s.name} needs pin and remove buttons`);
      assert.equal(pin.getAttribute('type'), 'button');
      assert.equal(pin.getAttribute('aria-label'), `Must-see: ${s.name}`);
      assert.equal(pin.getAttribute('aria-pressed'), 'false');
      assert.equal(pin.getAttribute('title'), 'Pin as must-see');
      assert.equal(pin.getAttribute('disabled'), null);
      assert.equal(pin.textContent, '☆');
      assert.equal(x.getAttribute('aria-label'), `Remove ${s.name}`);
      // The two controls share the stop's control group.
      const ctl = [...row.all()].find((el) => String(el.className).split(' ').includes('stopctl'));
      assert.ok(ctl, `${theme.id}: stop controls sit in .stopctl`);
      assert.ok([...ctl.all()].includes(pin) && [...ctl.all()].includes(x));
      // The toggle sends the sight id in mustSee and the words for the screen reader / model.
      pin.fire('click');
      const call = calls.at(-1);
      assert.deepEqual(call.patch, { mustSee: [s.poiId] });
      assert.equal(typeof call.done.announce, 'function');
      assert.ok(call.done.announce(planTrip({ ...trip.request, ...call.patch })).startsWith(`Pinned ${s.name} as a must-see`));
      assert.match(call.done.note, /request\.mustSee/);
    });
  });

  test(`${theme.id}: a pinned stop shows a pressed toggle, and pressing it or Remove sends the right patch`, () => {
    const base = planTrip({ destinations: ['Tokyo', 'Kyoto'], days: 6, startDate: '2027-04-12', mustSee: ['Fushimi Inari Taisha'] });
    const { panel, calls } = render(theme, base);
    const pinned = allStops(base).find((s) => s.mustSee);
    const plain = allStops(base).find((s) => !s.mustSee);
    const pinOf = (name) => buttonsWith(panel, 'pin').find((b) => b.getAttribute('aria-label') === `Must-see: ${name}`);
    const p = pinOf(pinned.name);
    assert.ok(p);
    assert.equal(p.getAttribute('aria-pressed'), 'true');
    assert.equal(p.getAttribute('title'), 'Unpin from must-see');
    assert.equal(p.textContent, '★');
    // The Must-see chip is on its stop, in the same layout as before.
    const row = [...panel.all()].find((el) => el.tagName === 'LI' && [...el.all()].includes(p));
    assert.ok(row.textContent.includes('Must-see'));
    p.fire('click');
    assert.deepEqual(calls.at(-1).patch, { mustSee: [] });
    assert.equal(calls.at(-1).done.pin, false);
    // Removing the pinned stop unpins it in the same patch; a plain stop's Remove does not.
    const xOf = (name) => buttonsWith(panel, 'x').find((b) => b.getAttribute('aria-label') === `Remove ${name}`);
    xOf(pinned.name).fire('click');
    assert.deepEqual(calls.at(-1).patch, { excludePois: [pinned.poiId], mustSee: [] });
    assert.equal(calls.at(-1).done, undefined);
    xOf(plain.name).fire('click');
    assert.deepEqual(calls.at(-1).patch, { excludePois: [plain.poiId] });
    assert.equal(plain.mustSee, undefined);
  });

  test(`${theme.id}: at the 12 must-see cap the unpinned toggles are disabled and say why`, () => {
    const wide = planTrip({ destinations: ['Rome', 'Florence'], days: 8 });
    const ids = [...new Set(allStops(wide).map((s) => s.poiId))].slice(0, 12);
    const full = planTrip({ ...wide.request, mustSee: ids });
    const { panel, calls } = render(theme, full);
    const pins = buttonsWith(panel, 'pin');
    assert.equal(pins.length, allStops(full).length);
    for (const pin of pins) {
      const name = pin.getAttribute('aria-label').replace(/^Must-see: /, '');
      const stop = allStops(full).find((s) => s.name === name);
      if (stop.mustSee) {
        assert.equal(pin.getAttribute('disabled'), null, `${theme.id}: a pinned stop can still be unpinned`);
        assert.equal(pin.getAttribute('aria-pressed'), 'true');
      } else {
        assert.notEqual(pin.getAttribute('disabled'), null, `${theme.id}: ${name} cannot be pinned at the cap`);
        assert.equal(pin.getAttribute('title'), 'Up to 12 must-see sights');
        pin.fire('click');
        assert.equal(calls.length, 0, `${theme.id}: a disabled toggle sends nothing`);
      }
    }
  });
}

test('pinToggle keeps its accessible name across the toggle, so focus stays on it after a re-plan', () => {
  const actions = { replan() {} };
  const stop = trip.days[0].stops[0];
  const off = pinToggle(trip, stop, actions);
  const on = pinToggle(planTrip({ ...trip.request, mustSee: [stop.poiId] }), { ...stop, mustSee: true }, actions);
  assert.equal(off.getAttribute('aria-label'), on.getAttribute('aria-label'));
  assert.equal(off.className, on.className);
  assert.equal(off.getAttribute('aria-pressed'), 'false');
  assert.equal(on.getAttribute('aria-pressed'), 'true');
  assert.deepEqual([...stopButtons(trip, stop, actions).all()].map((e) => e.className), ['pin', 'x']);
});
