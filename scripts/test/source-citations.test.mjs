// Guards the citation record (data/sources/*.json, "where each fact came from") against the
// verification logs for sights a person moved: when a sight is listed in
// scripts/verify/corrections.json, the coordinate the dataset ships must be cited to the source
// the correction was made from, retrieved on or after the day it was checked, not to the old
// page it was moved away from. (A QA pass found two hand corrections, belgrade-zemun and
// beirut-raouche, whose source records still cited the old Wikipedia point 800 m-1.1 km away.)
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const readJson = (rel) => JSON.parse(readFileSync(join(root, rel), 'utf8'));

const corrections = readJson('scripts/verify/corrections.json');
const corrected = new Map();
for (const file of readdirSync(join(root, 'data', 'verification')).filter((f) => f.endsWith('.json'))) {
  for (const e of readJson(join('data', 'verification', file))) if (e.status === 'corrected') corrected.set(e.id, e);
}

test('every corrected sight in a source record cites the source the correction came from', () => {
  const wanted = new Set(corrections.map((c) => c.id));
  let checked = 0;
  for (const file of readdirSync(join(root, 'data', 'sources')).filter((f) => f.endsWith('.json'))) {
    const record = readJson(join('data', 'sources', file));
    for (const [city, c] of Object.entries(record.cities ?? {})) {
      for (const [id, sight] of Object.entries(c.sights ?? {})) {
        if (!wanted.has(id)) continue;
        const log = corrected.get(id);
        assert.ok(log, `${id} is in corrections.json and ${file} but has no corrected verification record`);
        const coords = sight.coordinates;
        assert.ok(coords, `${file}: ${city} ${id} has no coordinates citation`);
        assert.equal(coords.source, log.source, `${file}: ${city} ${id} cites ${coords.source}, but it was corrected from ${log.source}`);
        assert.ok(String(coords.retrieved) >= String(log.checked), `${file}: ${city} ${id} cites a source retrieved ${coords.retrieved}, before the correction of ${log.checked}`);
        checked++;
      }
    }
  }
  assert.ok(checked >= 6, `expected the corrected sights of the sourced cities (6), saw ${checked}`);
});
