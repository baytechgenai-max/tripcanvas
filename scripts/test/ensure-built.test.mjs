// `npm run check:app` right after `npm ci` in a fresh clone: its pre-script builds the server when
// backend/dist is missing or older than its sources, and does nothing when CI has just built it.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildReason, OUTPUTS } from '../ensure-built.mjs';

test('buildReason: missing outputs, a source newer than the build, and a current build', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ensure-built-'));
  const put = (rel, seconds) => {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), 'x');
    utimesSync(join(dir, rel), seconds, seconds);
  };
  try {
    put('backend/src/server.ts', 1000);
    put('data/destinations/kyoto.json', 1000);
    assert.match(buildReason(dir), /backend\/dist\/index\.js and backend\/assets\/view\.html not found/);
    for (const f of OUTPUTS) put(f, 2000);
    assert.equal(buildReason(dir), '');
    put('data/destinations/kyoto.json', 3000);
    assert.equal(buildReason(dir), 'data/destinations changed since the last build');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('check:app and check:app:package build first; CI builds before them, so nothing builds twice', () => {
  const pkg = JSON.parse(readFileSync(fileURLToPath(new URL('../../package.json', import.meta.url)), 'utf8'));
  assert.equal(pkg.scripts['precheck:app'], 'node scripts/ensure-built.mjs');
  assert.equal(pkg.scripts['precheck:app:package'], 'node scripts/ensure-built.mjs');
});
