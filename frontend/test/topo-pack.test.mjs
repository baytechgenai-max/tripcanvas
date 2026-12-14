// The packed land outline (frontend/src/topo-pack.ts, used by frontend/vite.config.ts): the arcs
// must come back exactly, or the globe would draw different coastlines.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { packArcs, unpackArcs } from '../src/topo-pack.ts';

const land = JSON.parse(readFileSync(createRequire(import.meta.url).resolve('world-atlas/land-110m.json'), 'utf8'));

test('the bundled land arcs round-trip exactly and pack to well under half their JSON', () => {
  const packed = packArcs(land.arcs);
  assert.deepEqual(unpackArcs(packed), land.arcs);
  assert.ok(packed.length < JSON.stringify(land.arcs).length / 2, `packed ${packed.length} chars`);
  // Safe inside a JS string literal as it is: nothing to escape.
  assert.match(packed, /^[A-Za-z0-9_-]*$/);
});

test('edge values round-trip: zero, signs, large magnitudes, empty and one-point arcs', () => {
  const arcs = [[], [[0, 0]], [[1, -1], [-2, 2], [31, -32], [32, 33]], [[99999, -99999], [2 ** 40, -(2 ** 40)]]];
  assert.deepEqual(unpackArcs(packArcs(arcs)), arcs);
  assert.deepEqual(unpackArcs(''), []);
});

test('packing refuses points that are not quantized integer pairs', () => {
  assert.throws(() => packArcs([[[0.5, 1]]]), /integer/);
  assert.throws(() => packArcs([[[1, 2, 3]]]), /integer/);
});

test('unpacking refuses characters outside the alphabet', () => {
  assert.throws(() => unpackArcs('C"'), /bad character/);
});
