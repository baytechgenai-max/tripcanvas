import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { allDestinations } from '../src/data.js';
import { exportTrip } from '../src/engine/export.js';
import { planTrip } from '../src/engine/planner.js';
import { DATA_QUALITY, DISCLAIMER, TOTAL_SIGHTS, trainTimes, trainTimesNote, tripDataQuality, VERIFIED_SIGHTS } from '../src/engine/provenance.js';
import { RAIL_LINKS, RAIL_LINKS_VERIFIED, UNVERIFIED_RAIL_LINKS } from '../src/engine/rail.js';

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
  assert.deepEqual(DATA_QUALITY, {
    estimates: true,
    verifiedSights: VERIFIED_SIGHTS,
    totalSights: TOTAL_SIGHTS,
    railTimesVerified: false,
    railLinksVerified: RAIL_LINKS.length - UNVERIFIED_RAIL_LINKS.length,
    railLinksTotal: RAIL_LINKS.length,
  });
  assert.ok(DISCLAIMER.includes(`${VERIFIED_SIGHTS} of ${TOTAL_SIGHTS} sights and ${RAIL_LINKS_VERIFIED} of ${RAIL_LINKS.length} train connections`));
});

test('a trip says whether its own train times are sourced', () => {
  // London-Paris cites Eurostar's published time: the one train time in the trip is verified.
  const sourced = planTrip({ destinations: ['London', 'Paris'], days: 4 });
  assert.equal(sourced.legs[0].mode, 'train');
  assert.deepEqual(tripDataQuality(sourced.legs).trainTimes, { total: 1, verified: 1 });
  assert.equal(tripDataQuality(sourced.legs).railTimesVerified, true);
  assert.equal(trainTimesNote(sourced.legs), 'The train time is taken from a published journey time.');
  // Paris-Milan has no published time: the train offered beside the flight is an estimate.
  const milan = planTrip({ destinations: ['Paris', 'Venice'], days: 4, travelMode: 'train' });
  assert.equal(milan.legs[0].mode, 'train');
  assert.deepEqual(milan.legs[0].via, ['Milan']);
  assert.deepEqual(trainTimes(milan.legs), { total: 1, verified: 0, unverified: ['Paris to Venice'] });
  assert.equal(tripDataQuality(milan.legs).railTimesVerified, false);
  assert.match(trainTimesNote(milan.legs)!, /^Train times: 0 of 1 are taken from published journey times; Paris to Venice is an estimate\.$/);
  // No train at all: nothing to vouch for, so the flag stays false and the text says nothing.
  const flight = planTrip({ destinations: ['Tokyo', 'Seoul'], days: 4 });
  assert.equal(tripDataQuality(flight.legs).railTimesVerified, false);
  assert.deepEqual(tripDataQuality(flight.legs).trainTimes, { total: 0, verified: 0 });
  assert.equal(trainTimesNote(flight.legs), undefined);
});

test('the Markdown export ends with the data note', () => {
  const md = exportTrip(planTrip({ destinations: ['Kyoto'], days: 2 }), 'markdown').text;
  assert.ok(md.trimEnd().endsWith(`_${DISCLAIMER}_`));
});
