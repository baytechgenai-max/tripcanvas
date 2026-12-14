// Hostile and extreme input (optimize round 3, 2026-12-12). Five of these six tests failed on the
// code before that round (the sixth covers the new `echo.ts` helpers): prototype keys reached
// Object.prototype, typed text was echoed back without a bound (a 1.9 MB answer for 3000 short
// unknown interests) and with NUL or a right-to-left override in it, unknown sight ids rode along
// in the echoed request, typed links and HTML went into the Markdown notes as is, and an
// iCalendar TEXT value let a bare CR or NUL through.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import ICAL from 'ical.js';
import { allDestinations } from '../src/data.js';
import { clip, echoList } from '../src/engine/echo.js';
import { exportTrip, tripToIcs, tripToMarkdown } from '../src/engine/export.js';
import { PlanError, planTrip } from '../src/engine/planner.js';
import { exploreDestinations, resolveDestination } from '../src/engine/search.js';

const dests = allDestinations();
const timed = <T>(f: () => T): [T, number] => {
  const t0 = performance.now();
  const v = f();
  return [v, performance.now() - t0];
};

test('object-prototype names are ordinary unknown words', () => {
  for (const w of ['constructor', 'Constructor', 'hasOwnProperty', 'toString', 'valueOf', '__proto__']) {
    // 'constructor' reached COUNTRY_ALIASES' prototype and threw "alias.split is not a function".
    assert.doesNotThrow(() => resolveDestination(w, dests), w);
    try {
      planTrip({ destinations: ['Rome', w] });
    } catch (e) {
      assert.ok(e instanceof PlanError, `${w}: ${e}`);
    }
    const t = planTrip({ destinations: ['Rome'], interests: [w] });
    const x = exploreDestinations({ interests: [w] }, dests);
    // 'constructor' was read through INTEREST_SYNONYMS as Object itself: 'No sights are tagged "function Object() { [native code] }"'.
    for (const text of [...t.warnings, ...(x.notes ?? [])]) assert.doesNotMatch(text, /function Object|\[object|native code/, `${w}: ${text}`);
    assert.ok(t.request.interests.every((i) => typeof i === 'string'), w);
  }
});

test('typed text is echoed back bounded and plain', () => {
  const junk = Array.from({ length: 3000 }, (_, i) => `nope${i} ${'x'.repeat(20_000)}`);
  const [t, ms] = timed(() => planTrip({ destinations: ['Lisbon'], interests: junk }));
  const warning = t.warnings.find((w) => w.includes('No sights are tagged'));
  assert.ok(warning && warning.length < 600, `the warning is ${warning?.length} characters (60 MB before round 3)`);
  assert.match(warning, /and 19 more/);
  assert.ok(t.warnings.some((w) => w.startsWith('Only the first 24 interests were read; 2976 more')));
  assert.ok(JSON.stringify(t).length < 30_000, `trip JSON ${JSON.stringify(t).length}`);
  // The size checks above are the real guard (the round-3 bug produced a 60 MB warning). The time bound
  // only catches a pathological blow-up: 300 ms failed on loaded machines and a CI runner (431 ms).
  assert.ok(ms < 2000, `${ms.toFixed(0)} ms`);

  const [x, xms] = timed(() => exploreDestinations({ interests: junk.join(', ') }, dests));
  assert.ok(JSON.stringify(x).length < 30_000, `explore JSON ${JSON.stringify(x).length}`);
  assert.ok(x.query.interests.length <= 24 && x.query.interests.every((i) => i.length <= 64));
  assert.ok(xms < 2000, `${xms.toFixed(0)} ms`);

  // Twelve long unknown destinations: the error names five, each cut short.
  try {
    planTrip({ destinations: Array.from({ length: 12 }, (_, i) => `Atlantis${i} ${'y'.repeat(50_000)}`) });
    assert.fail('should not plan');
  } catch (e) {
    assert.ok(e instanceof PlanError);
    assert.ok(e.message.length < 600, `error is ${e.message.length} characters`);
    assert.match(e.message, /and 7 more/);
  }

  // Control characters and reordering marks never come back.
  const t2 = planTrip({ destinations: ['Lisbon'], interests: ['nul\u0000here', 'rtl\u202eevil', 'line\nbreak'] });
  const all = JSON.stringify([t2.warnings, t2.request]);
  assert.doesNotMatch(all, /\\u0000|\u202e|\\n/);
  assert.match(t2.warnings.join(' '), /"nul here", "rtl evil", "line break"/);
});

test('unknown sight ids are not carried in the echoed request', () => {
  const real = dests.find((d) => d.id === 'lisbon')!.pois[0].id;
  const t = planTrip({ destinations: ['Lisbon'], excludePois: [real, ...Array.from({ length: 20_000 }, (_, i) => `fake-${i}`)] });
  assert.deepEqual(t.request.excludePois, [real]);
  assert.ok(t.days.every((d) => d.stops.every((s) => s.poiId !== real)));
});

test('clip and echoList', () => {
  assert.equal(clip('Tokyo'), 'Tokyo');
  assert.equal(clip('  a \t\r\n b  '), 'a b');
  assert.equal(clip('x'.repeat(41)), `${'x'.repeat(39)}…`);
  assert.equal(clip('😀'.repeat(50)).length, 39 * 2 + 1, 'cut on code points, never inside a pair');
  assert.equal(clip(`${' '.repeat(10_000)}Tokyo`), '…', 'a long run of padding is cut, not scanned');
  assert.equal(echoList(['a', 'b']), '"a", "b"');
  assert.equal(echoList(['a', 'b', 'c'], { max: 2, quote: false }), 'a, b and 1 more');
});

test('Markdown export: typed text in the notes is escaped', () => {
  const t = planTrip({ destinations: ['Rome'], interests: ['<img src=x onerror=alert(1)>', '[x](javascript:alert(1))', '`a` *b* _c_ | d'] });
  const notes = tripToMarkdown(t).split('\n').filter((l) => l.includes('No sights are tagged'));
  assert.equal(notes.length, 1);
  assert.match(notes[0], /\\<img src=x onerror=alert\(1\)\\>/);
  assert.match(notes[0], /\\\[x\\\]\(javascript:alert\(1\)\)/);
  assert.match(notes[0], /\\`a\\` \\\*b\\\* \\_c\\_ \\\| d/);
  assert.doesNotMatch(notes[0], /[^\\]<img|[^\\]\[x\]/);
});

test('iCalendar: hostile names stay inside their value (independent parser)', () => {
  const trip = planTrip({ destinations: ['Tokyo', 'Kyoto'], days: 3, startDate: '2027-04-05' });
  const names = ['A\rB', 'A\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nSUMMARY:evil', 'nul\u0000x\u0007y', 'semi;comma,back\\slash', '😀'.repeat(40)];
  for (const name of names) {
    const t = structuredClone(trip);
    t.days[0].stops[0].name = name;
    t.title = name;
    const ics = tripToIcs(t);
    // RFC 5545: no control characters in TEXT (a bare CR or NUL went out raw), lines of 75 bytes at most.
    assert.doesNotMatch(ics.replace(/\r\n/g, ''), /[\x00-\x08\x0a-\x1f\x7f]/, JSON.stringify(name));
    for (const line of ics.split('\r\n')) assert.ok(Buffer.byteLength(line) <= 75);
    const cal = new ICAL.Component(ICAL.parse(ics));
    const events = cal.getAllSubcomponents('vevent').map((c) => new ICAL.Event(c));
    assert.equal(events.length, t.totals.stops + t.legs.length, `${JSON.stringify(name)}: no event added or lost`);
    const ev = events.find((e) => e.uid === `${t.id}-${t.days[0].stops[0].poiId}@tripcanvas`)!;
    const expected = name.replace(/\r\n|\r|\n/g, '\n').replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '');
    assert.equal(ev.summary, expected);
  }
  assert.equal(exportTrip(trip, 'ics').mimeType, 'text/calendar');
});
