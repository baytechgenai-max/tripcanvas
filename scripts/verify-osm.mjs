#!/usr/bin/env node
// Checks the sights still unverified against OpenStreetMap (Nominatim search), as a second source
// after the Wikipedia/Wikidata pass, and with --write records the results in data/verification/.
//
//   node scripts/verify-osm.mjs                       fetch (cached) and print what it would record
//   node scripts/verify-osm.mjs --write               also update the verification logs
//   node scripts/verify-osm.mjs --ids a,b             only these sight ids
//   node scripts/verify-osm.mjs --review              print each decision with its note
//   node scripts/verify-osm.mjs --offline             decide from the cache only, no requests
//   node scripts/verify-osm.mjs --evidence out.json   save the evidence each decision used
//   node scripts/verify-osm.mjs --recheck --ids a,b   look up sights that are already verified (read-only),
//                                                     as a second opinion on an older record
//
// Nominatim usage policy (https://operations.osmfoundation.org/policies/nominatim/): at most one
// request per second, one at a time, a descriptive User-Agent, results cached, no bulk geocoding.
// This script makes at most three searches per sight, 1.1 s apart, and caches every response in
// $TMPDIR/tripcanvas-osm-cache (override with --cache DIR), so a rerun makes no requests.
// The decision logic is in scripts/verify/osm-match.mjs and is tested offline on recorded
// responses. OSM data is (c) OpenStreetMap contributors, available under the ODbL 1.0.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decideOsm, osmQueries } from './verify/osm-match.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = join(root, 'data', 'destinations');
const logDir = join(root, 'data', 'verification');
const arg = (name) => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const cacheDir = arg('--cache') || join(tmpdir(), 'tripcanvas-osm-cache');
const onlyIds = arg('--ids')?.split(',');
const WRITE = process.argv.includes('--write');
const OFFLINE = process.argv.includes('--offline');
const RECHECK = process.argv.includes('--recheck');
if (RECHECK && (WRITE || !onlyIds)) throw new Error('--recheck is read-only and needs --ids');
const UA = 'TripCanvas-data-verifier/0.1 (offline travel dataset coordinate check; sequential, cached, max 1 request per second)';
const MIN_GAP_MS = 1100;
// Reviewed: OSM objects a person found are not the sight ({ "<id>": { "osm": ["node/1"], "why" } }, beside the Wikipedia titles).
const rejections = JSON.parse(readFileSync(join(root, 'scripts', 'verify', 'rejections.json'), 'utf8'));
const NOMINATIM = 'https://nominatim.openstreetmap.org/search?format=jsonv2&namedetails=1&extratags=1&addressdetails=1&limit=10&q=';

mkdirSync(cacheDir, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const hkDate = (iso) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Asia/Hong_Kong' });
let last = 0;

async function search(q) {
  const url = NOMINATIM + encodeURIComponent(q);
  const file = join(cacheDir, `${createHash('sha1').update(url).digest('hex')}.json`);
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'));
  if (OFFLINE) throw new Error(`offline: not cached: ${url}`);
  for (let attempt = 1; ; attempt++) {
    const wait = last + MIN_GAP_MS - Date.now();
    if (wait > 0) await sleep(wait);
    last = Date.now();
    const res = await fetch(url, { headers: { 'user-agent': UA, accept: 'application/json' } });
    if (res.ok) {
      const rec = { url, retrieved: new Date().toISOString(), body: await res.json() };
      writeFileSync(file, JSON.stringify(rec));
      return rec;
    }
    // A 429 or 5xx means slow down: wait, and give up after a few tries rather than press on.
    if (attempt >= 4 || (res.status !== 429 && res.status < 500)) throw new Error(`${res.status} for ${url}`);
    const pause = Math.min(300, Number(res.headers.get('retry-after')) || 30 * attempt);
    console.error(`  ${res.status}, waiting ${pause} s`);
    await sleep(pause * 1000);
  }
}

// The sights not verified yet.
const files = readdirSync(dataDir).filter((f) => f.endsWith('.json')).sort();
const open = [];
for (const file of files) {
  const logPath = join(logDir, file);
  const log = existsSync(logPath) ? JSON.parse(readFileSync(logPath, 'utf8')) : [];
  const done = new Set(log.filter((x) => x.status !== 'unconfirmed').map((x) => x.id));
  for (const dest of JSON.parse(readFileSync(join(dataDir, file), 'utf8')))
    for (const poi of dest.pois)
      if ((RECHECK || !done.has(poi.id)) && (!onlyIds || onlyIds.includes(poi.id)))
        open.push({ file, poi, dest: { name: dest.name, lat: dest.lat, lon: dest.lon, countryCode: dest.countryCode } });
}

const results = [];
for (const [i, item] of open.entries()) {
  const queries = osmQueries(item.poi, item.dest);
  const ev = { poi: item.poi, dest: item.dest, queries: [], results: [], retrieved: '', rejected: rejections[item.poi.id]?.osm || [] };
  let result;
  try {
    for (const q of queries) {
      const rec = await search(q);
      ev.queries.push(q);
      ev.results.push(...(rec.body || []));
      if (!ev.retrieved || hkDate(rec.retrieved) > ev.retrieved) ev.retrieved = hkDate(rec.retrieved);
      result = decideOsm(ev);
      if (result.status === 'confirmed') break;
    }
  } catch (e) {
    if (!OFFLINE) throw e;
    continue;
  }
  results.push({ item, ev, result });
  if (i % 20 === 19) console.error(`  ${i + 1}/${open.length}`);
}

if (arg('--evidence')) {
  const keep = (r) => ({ osm_type: r.osm_type, osm_id: r.osm_id, lat: r.lat, lon: r.lon, category: r.category, type: r.type, name: r.name, display_name: r.display_name, namedetails: r.namedetails, extratags: r.extratags });
  writeFileSync(arg('--evidence'), `${JSON.stringify(results.map(({ ev }) => ({ ...ev, results: ev.results.map(keep) })), null, 1)}\n`);
}

const count = { confirmed: 0, review: 0, unconfirmed: 0 };
for (const { result } of results) count[result.status]++;
console.log(`checked ${results.length} sights against OpenStreetMap: ${count.confirmed} confirmed, ${count.review} need review, ${count.unconfirmed} with no matching object`);
if (process.argv.includes('--review'))
  for (const { item, result } of results) console.log(`\n[${result.status}/${result.reason}] ${item.poi.id} (${item.poi.category}) "${item.poi.name}" ${item.poi.lat}, ${item.poi.lon}\n  ${result.entry.note}`);
if (!WRITE) process.exit(0);

// Update the logs in each file's own layout. A confirmation replaces the unconfirmed record; a sight
// OSM does not settle keeps its record, with the OSM finding added to its note.
const oneLine = (e) => `{ ${Object.entries(e).map(([k, v]) => `${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(', ')} }`;
for (const file of files) {
  const mine = results.filter((r) => r.item.file === file);
  if (!mine.length) continue;
  const logPath = join(logDir, file);
  const before = readFileSync(logPath, 'utf8');
  const log = JSON.parse(before);
  const kept = new Map();
  for (const line of before.split('\n')) {
    const body = line.trim().replace(/,$/, '');
    if (!body.startsWith('{')) continue;
    try {
      kept.set(JSON.stringify(JSON.parse(body)), body);
    } catch {}
  }
  for (const { result } of mine) {
    const entry = { ...result.entry };
    const i = log.findIndex((x) => x.id === entry.id);
    const prev = i >= 0 ? log[i] : null;
    if (prev && prev.status !== 'unconfirmed') continue; // never overwrite a checked record
    if (entry.status === 'unconfirmed' && prev?.note) entry.note = `${prev.note} OpenStreetMap check (${entry.checked}): ${entry.note}`;
    else if (prev?.note) entry.note += ` Earlier record (${prev.checked}, unconfirmed): ${prev.note}`;
    if (i >= 0) log[i] = entry;
    else log.push(entry);
  }
  const compact = /\n {2}\{ "id"/.test(before);
  writeFileSync(logPath, compact ? `[\n${log.map((e) => `  ${kept.get(JSON.stringify(e)) || oneLine(e)}`).join(',\n')}\n]\n` : `${JSON.stringify(log, null, 2)}\n`);
}
console.log(`wrote ${results.length} records`);
