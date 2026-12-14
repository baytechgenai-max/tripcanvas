// Pin geometry for the globe (frontend/src/globe-pins.ts): overlapping cities are drawn apart, a
// click picks the pin where it is drawn, and N / P step through the cities with wrap-around.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nudge, pickPin, PICK_RADIUS, stepPin } from '../src/globe-pins.ts';

/** Draw pins the way Globe.draw does: each nudged clear of those already drawn. */
function drawAll(points, r = 9) {
  const pins = [];
  points.forEach(([x, y, label], index) => {
    const [nx, ny] = nudge([x, y], pins, r);
    pins.push({ index, x: nx, y: ny, r, label });
  });
  return pins;
}

// Kyoto and Osaka in the 8-day Japan sample are about 6 px apart on screen at the fitted zoom.
const truth = [
  [400, 140, 'Tokyo'],
  [353, 152, 'Kyoto'],
  [349, 156, 'Osaka'],
];

test('overlapping pins are drawn apart, at least two radii plus one pixel', () => {
  const pins = drawAll(truth);
  const [, kyoto, osaka] = pins;
  assert.deepEqual([kyoto.x, kyoto.y], [353, 152], 'the first pin drawn stays put');
  assert.ok(Math.hypot(osaka.x - kyoto.x, osaka.y - kyoto.y) >= 2 * 9 + 1 - 1e-9);
});

test('a click picks the pin where it is drawn, including its outer edge', () => {
  const pins = drawAll(truth);
  const osaka = pins[2];
  const kyoto = pins[1];
  const away = Math.hypot(osaka.x - kyoto.x, osaka.y - kyoto.y);
  const ux = (osaka.x - kyoto.x) / away;
  const uy = (osaka.y - kyoto.y) / away;
  for (const d of [0, 4, 8]) assert.equal(pickPin(pins, osaka.x + ux * d, osaka.y + uy * d), 2, `${d} px out from Osaka's drawn centre`);
  assert.equal(pickPin(pins, kyoto.x, kyoto.y), 1);
  assert.equal(pickPin(pins, 400, 140), 0);
  // Hit-testing the true positions instead (what the globe did before) gets Osaka's edge wrong.
  const atTruth = truth.map(([x, y, label], index) => ({ index, x, y, r: 9, label }));
  assert.notEqual(pickPin(atTruth, osaka.x + ux * 8, osaka.y + uy * 8), 2);
});

test('a click away from every pin picks nothing', () => {
  const pins = drawAll(truth);
  assert.equal(pickPin(pins, 10, 10), -1);
  assert.equal(pickPin(pins, 400 + PICK_RADIUS + 1, 140), -1);
  assert.equal(pickPin([], 0, 0), -1);
});

test('N and P step through the cities and wrap', () => {
  assert.equal(stepPin(undefined, 3, 1), 0, 'N with nothing picked starts at the first city');
  assert.equal(stepPin(undefined, 3, -1), 2, 'P with nothing picked starts at the last city');
  assert.equal(stepPin(0, 3, 1), 1);
  assert.equal(stepPin(2, 3, 1), 0);
  assert.equal(stepPin(0, 3, -1), 2);
  assert.equal(stepPin(7, 3, 1), 0, 'a stale index starts again');
  assert.equal(stepPin(undefined, 0, 1), -1, 'no cities, nothing to pick');
});
