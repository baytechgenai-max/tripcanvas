import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { allDestinations } from '../src/data.js';
import { exportTrip } from '../src/engine/export.js';
import { planTrip } from '../src/engine/planner.js';
import { DATA_QUALITY, DISCLAIMER, TOTAL_SIGHTS, VERIFIED_SIGHTS } from '../src/engine/provenance.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

/** Counts verified sights the way scripts/verification-status.mjs does: per id, any confirmed or corrected entry. */
function verifiedInLogs(): number {
  const dataDir = join(root, 'data', 'destinations');
  const logDir = join(root, 'data', 'verification');
  let verified = 0;
  for (const file of readdirSync(dataDir).filter((f) => f.endsWith('.json'))) {
    const ids = new Set<string>(JSON.parse(readFileSync(join(dataDir, file), 'utf8')).flatMap((d: { pois: { id: string }[] }) => d.pois.map((p) => p.id)));
    const logPath = join(logDir, file);
    if (!existsSync(logPath)) continue;
    const log: { id: string; status: string }[] = JSON.parse(readFileSync(logPath, 'utf8'));
    verified += new Set(log.filter((e) => ids.has(e.id) && e.status !== 'unconfirmed').map((e) => e.id)).size;
  }
  return verified;
}

test('the shipped data note matches the dataset and the verification logs', () => {
  assert.equal(TOTAL_SIGHTS, allDestinations().reduce((n, d) => n + d.pois.length, 0), 'update TOTAL_SIGHTS in provenance.ts');
  assert.equal(VERIFIED_SIGHTS, verifiedInLogs(), 'update VERIFIED_SIGHTS in provenance.ts (npm run verification)');
  assert.deepEqual(DATA_QUALITY, { estimates: true, verifiedSights: VERIFIED_SIGHTS, totalSights: TOTAL_SIGHTS, railTimesVerified: false });
  assert.ok(DISCLAIMER.includes(`${VERIFIED_SIGHTS} of ${TOTAL_SIGHTS} sights`));
  assert.ok(DISCLAIMER.includes('all train times, are unverified estimates'));
});

test('the Markdown export ends with the data note', () => {
  const md = exportTrip(planTrip({ destinations: ['Kyoto'], days: 2 }), 'markdown').text;
  assert.ok(md.trimEnd().endsWith(`_${DISCLAIMER}_`));
});
