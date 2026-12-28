#!/usr/bin/env node
// Validates data/destinations/*.json against the TripCanvas schema (see data/SCHEMA.md),
// checks them against each other (unique ids and names, country consistency, sights from two
// cities sitting on top of each other), and checks the verification logs
// data/verification/<file>.json against the sights they describe (one entry per sight, fields
// and dates, and a corrected entry's note naming the old and new point the file now carries).
// Usage: node scripts/validate-data.mjs [file ...]
// Exit: 0 valid, 1 invalid data, 2 bad usage or a file that could not be read.
import { existsSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const USAGE = `Usage: node scripts/validate-data.mjs [file ...]

Validates data/destinations/*.json against the schema in data/SCHEMA.md; with file arguments,
only those files. Exit: 0 valid, 1 invalid data or JSON that does not parse, 2 bad usage or a
file that could not be read.`;

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DEST_DIR = ['data', 'destinations'];
const VERIF_DIR = ['data', 'verification'];
const MAX_DECIMALS = 4;
const MAX_POI_KM = 90;
// A 4-decimal file point is its source point rounded, so it sits at most 0.00005 degrees per axis
// (about 5.5 m of latitude) from the point the note quotes.
const ROUNDING_TOL_DEG = 0.00011;
const VERIFICATION_STATUSES = ['confirmed', 'corrected', 'unconfirmed'];
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const CORRECTED_MOVE = /lat\/lon\s+(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)\s*->\s*(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/;

// Sights in two different cities closer than this are almost certainly one place listed twice or
// a coordinate slip (the same place is allowed to be a day trip from two cities, but must be
// said so here).
export const SHARED_SIGHT_KM = 0.1;
// Pairs reviewed and kept as shared day trips: they are reported as notes and not as errors, and
// any other pair within SHARED_SIGHT_KM fails. Added in round 39 (logs/2026-12-26-r39-trip-qa-data.md);
// remove an entry once the data no longer has the pair.
export const KNOWN_SHARED_SIGHTS = [
  {
    ids: ['geneva-chillon', 'lausanne-chillon-castle'],
    reason: 'Chillon Castle is a day trip listed under both Geneva and Lausanne',
  },
  {
    ids: ['kyoto-nara-park-todaiji', 'nara-todai-ji'],
    reason: 'Nara Park and Todai-ji is a Kyoto day trip; Nara lists its own nara-todai-ji',
  },
];

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isStr = (v, max = 400) => typeof v === 'string' && v.trim().length > 0 && v.length <= max;
const isInt = (v) => Number.isInteger(v);
const fold = (s) => String(s).normalize('NFKD').replace(/\p{M}/gu, '').trim().toLowerCase().replace(/\s+/g, ' ');
// Case and spacing only: accented and unaccented spellings are both kept on purpose in aliases.
const sameText = (s) => String(s).trim().toLowerCase().replace(/\s+/g, ' ');
const isIsoDate = (s) => {
  if (typeof s !== 'string' || !ISO_DATE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};
const atMostFourDecimals = (n) => {
  const scale = 10 ** MAX_DECIMALS;
  return Math.abs(n - Math.round(n * scale) / scale) < 1e-9;
};
const km = (a, b) => {
  const R = 6371;
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};

function checkTags(tags, min, max, err, label) {
  if (!Array.isArray(tags) || tags.length < min || tags.length > max) {
    err(`${label} must have ${min}-${max} entries`);
    return;
  }
  for (const t of tags) if (!vocabOf.tags.includes(t)) err(`${label}: unknown tag '${t}'`);
  if (new Set(tags).size !== tags.length) err(`${label}: duplicate tags`);
}

function checkTier(tier, name, err) {
  if (!tier || typeof tier !== 'object') {
    err(`dailyCostUSD.${name} missing`);
    return 0;
  }
  let total = 0;
  for (const k of ['stay', 'food', 'transport', 'activities']) {
    if (!isNum(tier[k]) || tier[k] <= 0) err(`dailyCostUSD.${name}.${k} must be a positive number`);
    else total += tier[k];
  }
  return total;
}

function checkCoords(entity, what, err) {
  const latOk = isNum(entity.lat) && entity.lat >= -90 && entity.lat <= 90;
  const lonOk = isNum(entity.lon) && entity.lon >= -180 && entity.lon <= 180;
  const show = (v) => (v === undefined ? 'nothing' : JSON.stringify(v));
  if (!latOk) err(`${what}lat must be a number between -90 and 90 (got ${show(entity.lat)})`);
  if (!lonOk) err(`${what}lon must be a number between -180 and 180 (got ${show(entity.lon)})`);
  if (latOk && !atMostFourDecimals(entity.lat)) err(`${what}lat ${entity.lat} has more than ${MAX_DECIMALS} decimal places`);
  if (lonOk && !atMostFourDecimals(entity.lon)) err(`${what}lon ${entity.lon} has more than ${MAX_DECIMALS} decimal places`);
  if (latOk && lonOk && entity.lat === 0 && entity.lon === 0) err(`${what}lat/lon is 0, 0 (the null island)`);
  return latOk && lonOk;
}

// Per-run state. validateDataset() resets it, so tests can call it repeatedly.
let vocabOf;

/**
 * Validates destination files and, for files inside <rootDir>/data/destinations, their
 * verification logs.
 * @param {{ rootDir?: string, files?: string[], today?: string }} [options]
 *   files: absolute file paths (default: every *.json in data/destinations).
 *   today: YYYY-MM-DD used to reject future `checked` dates (default: today).
 * @returns {{ errors: string[], notes: string[], destCount: number, poiCount: number, fileCount: number }}
 */
export function validateDataset({ rootDir = root, files, today } = {}) {
  const dataDir = join(rootDir, ...DEST_DIR);
  const verifDir = join(rootDir, ...VERIF_DIR);
  vocabOf = JSON.parse(readFileSync(join(rootDir, 'data', 'vocabulary.json'), 'utf8'));
  const fullDataset = !files;
  const list = fullDataset
    ? readdirSync(dataDir)
        .filter((f) => f.endsWith('.json'))
        .sort()
        .map((f) => join(dataDir, f))
    : files.map((f) => resolve(f));
  const todayIso = today ?? new Date().toISOString().slice(0, 10);

  const errors = [];
  const unreadable = [];
  const notes = [];
  const seenDest = new Map();
  const seenPoi = new Map();
  const seenLabels = new Map(); // folded destination name/alias -> owner
  const seenSightNames = new Map(); // "<dest id>|<folded sight name>" -> sight id
  const poiById = new Map(); // sight id -> { file, where, cityId, cityName, poi }
  const loaded = []; // { file, where, d }
  const loadedFiles = new Set();
  let destCount = 0;
  let poiCount = 0;

  function registerLabels(d, where, err) {
    const labels = [];
    if (isStr(d.name, 60)) labels.push({ kind: 'name', text: d.name });
    if (Array.isArray(d.aliases)) for (const a of d.aliases) if (isStr(a, 60)) labels.push({ kind: 'alias', text: a });
    for (const { kind, text } of labels) {
      const key = fold(text);
      const prev = seenLabels.get(key);
      if (prev && prev.id !== d.id) {
        err(`${kind} '${text}' collides with destination '${prev.id}' (${prev.kind} '${prev.text}') at ${prev.where}`);
      } else if (!prev) seenLabels.set(key, { id: d.id, kind, text, where });
    }
  }

  function checkPoi(p, d, where, file) {
    const err = (m) => errors.push(`${where}: ${m}`);
    if (!p || typeof p !== 'object' || Array.isArray(p)) return err('not an object');
    if (!isStr(p.id, 80) || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(p.id)) err('id must be kebab-case');
    else if (!p.id.startsWith(`${d.id}-`)) err(`id must start with '${d.id}-'`);
    else if (seenPoi.has(p.id)) err(`duplicate poi id (also at ${seenPoi.get(p.id)})`);
    else seenPoi.set(p.id, where);
    if (!isStr(p.name, 80)) err('name missing');
    else {
      const key = `${d.id}|${fold(p.name)}`;
      if (seenSightNames.has(key)) err(`duplicate sight name '${p.name}' in ${d.id} (also at ${seenSightNames.get(key)})`);
      else seenSightNames.set(key, p.id ?? where);
    }
    const coordsOk = checkCoords(p, '', err);
    if (coordsOk && isNum(d.lat) && isNum(d.lon) && Math.abs(d.lat) <= 90 && Math.abs(d.lon) <= 180) {
      const dist = km(p, d);
      if (dist > MAX_POI_KM) err(`is ${Math.round(dist)} km from the city centre (max ${MAX_POI_KM}) - check coordinates`);
    }
    if (!vocabOf.poiCategories.includes(p.category)) err(`unknown category '${p.category}'`);
    if (!isNum(p.durationHours) || p.durationHours < 0.5 || p.durationHours > 8) err('durationHours must be 0.5-8');
    if (!isNum(p.costUSD) || p.costUSD < 0) err('costUSD must be >= 0');
    if (!vocabOf.timesOfDay.includes(p.bestTime)) err(`unknown bestTime '${p.bestTime}'`);
    if (p.startTime !== undefined && !/^([01]\d|2[0-3]):[0-5]\d$/.test(p.startTime)) err('startTime must be HH:MM');
    else if (p.startTime !== undefined && isNum(p.durationHours)) {
      // The planner keeps a day inside one calendar date, so a fixed start must also finish by midnight.
      const [h, m] = p.startTime.split(':').map(Number);
      if (h + m / 60 + p.durationHours > 24) err('startTime plus durationHours must end by midnight');
    }
    if (p.closedDays !== undefined) {
      const ok = Array.isArray(p.closedDays) && p.closedDays.length > 0 && p.closedDays.length < 7 && p.closedDays.every((x) => isInt(x) && x >= 0 && x <= 6) && new Set(p.closedDays).size === p.closedDays.length;
      if (!ok) err('closedDays must be 1-6 distinct weekdays, 0 = Sunday to 6 = Saturday');
    }
    checkTags(p.tags, 1, 5, err, 'tags');
    if (p.neighborhood !== undefined && !isStr(p.neighborhood, 60)) err('neighborhood must be a short string');
    if (!isStr(p.blurb, 140)) err('blurb missing or longer than 140 chars');
    if (isStr(p.id, 80) && !poiById.has(p.id)) {
      poiById.set(p.id, { file, where, cityId: d.id, cityName: d.name, poi: p });
    }
  }

  function checkDest(d, where, file) {
    const err = (m) => errors.push(`${where}: ${m}`);
    if (!d || typeof d !== 'object' || Array.isArray(d)) return err('not an object');
    if (!isStr(d.id, 40) || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(d.id)) err('id must be kebab-case');
    else if (seenDest.has(d.id)) err(`duplicate destination id (also at ${seenDest.get(d.id)})`);
    else seenDest.set(d.id, where);
    for (const k of ['name', 'country']) if (!isStr(d[k], 60)) err(`${k} missing`);
    registerLabels(d, where, err);
    if (!/^[A-Z]{2}$/.test(d.countryCode ?? '')) err('countryCode must be ISO 3166-1 alpha-2');
    if (!/^[A-Z]{3}$/.test(d.currency ?? '')) err('currency must be an ISO 4217 code');
    if (!vocabOf.regions.includes(d.region)) err(`region must be one of ${vocabOf.regions.join(', ')}`);
    checkCoords(d, '', err);
    if (!isStr(d.timezone, 60) || !/^[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+)+$/.test(d.timezone)) {
      err('timezone must be an IANA zone');
    } else {
      try {
        new Intl.DateTimeFormat('en', { timeZone: d.timezone }).format();
      } catch {
        err(`timezone '${d.timezone}' is not a known IANA zone`);
      }
    }
    if (!Array.isArray(d.languages) || !d.languages.length || !d.languages.every((l) => isStr(l, 40))) {
      err('languages missing');
    } else {
      const seen = new Set();
      for (const l of d.languages) {
        const k = sameText(l);
        if (seen.has(k)) err(`languages: duplicate '${l}'`);
        seen.add(k);
      }
    }
    if (d.aliases !== undefined && !(Array.isArray(d.aliases) && d.aliases.every((a) => isStr(a, 60)))) {
      err('aliases must be strings');
    } else if (Array.isArray(d.aliases)) {
      const seen = new Set();
      for (const a of d.aliases) {
        const k = sameText(a);
        if (seen.has(k)) err(`aliases: duplicate alias '${a}'`);
        seen.add(k);
      }
    }
    if (d.airport !== undefined && !/^[A-Z]{3}$/.test(d.airport)) err('airport must be an IATA code');
    if (!isStr(d.tagline, 100)) err('tagline missing or longer than 100 chars');
    checkTags(d.tags, 3, 8, err, 'tags');
    if (!Array.isArray(d.bestMonths) || !d.bestMonths.length || !d.bestMonths.every((m) => isInt(m) && m >= 1 && m <= 12)) {
      err('bestMonths must be a non-empty list of months 1-12');
    } else if (new Set(d.bestMonths).size !== d.bestMonths.length) {
      err('bestMonths: duplicate month');
    }
    const c = d.climate;
    if (!c || typeof c !== 'object' || Array.isArray(c)) {
      err('climate missing');
    } else {
      if (!Array.isArray(c.avgHighC) || c.avgHighC.length !== 12 || !c.avgHighC.every((v) => isNum(v) && v > -40 && v < 55)) {
        err('climate.avgHighC must be 12 plausible numbers');
      }
      if (!Array.isArray(c.rainyDays) || c.rainyDays.length !== 12 || !c.rainyDays.every((v) => isNum(v) && v >= 0 && v <= 31)) {
        err('climate.rainyDays must be 12 numbers between 0 and 31');
      }
    }
    const cost = d.dailyCostUSD;
    if (!cost || typeof cost !== 'object' || Array.isArray(cost)) {
      err('dailyCostUSD missing');
    } else {
      const b = checkTier(cost.budget, 'budget', err);
      const m = checkTier(cost.mid, 'mid', err);
      const l = checkTier(cost.luxury, 'luxury', err);
      if (b && m && l && !(b < m && m < l)) err('dailyCostUSD tiers must increase: budget < mid < luxury');
    }
    if (d.nightlyFeeUSD !== undefined && !(isNum(d.nightlyFeeUSD) && d.nightlyFeeUSD > 0)) err('nightlyFeeUSD must be a positive number');
    if (!isInt(d.minDays) || d.minDays < 1) err('minDays must be an integer >= 1');
    if (!isInt(d.idealDays) || d.idealDays < (d.minDays ?? 1) || d.idealDays > 14) err('idealDays must be an integer between minDays and 14');
    if (!Array.isArray(d.pois)) err('pois missing or not an array');
    else if (d.pois.length < 6) err(`pois: needs at least 6 (has ${d.pois.length})`);
    else {
      d.pois.forEach((p, i) => checkPoi(p, d, `${where} > pois[${i}] ${p?.id ?? ''}`, file));
      poiCount += d.pois.length;
    }
    if (!Array.isArray(d.tips) || d.tips.length < 2 || d.tips.length > 4 || !d.tips.every((t) => isStr(t, 160))) {
      err('tips must be 2-4 strings of at most 160 chars');
    }
  }

  // 1. Schema and per-file checks.
  for (const file of list) {
    const label = basename(file);
    let text;
    try {
      text = readFileSync(file, 'utf8');
    } catch (e) {
      // Not checkable at all (missing file, a folder, no permission): a usage error, not bad data.
      unreadable.push(`${label}: cannot read file - ${e.message}`);
      continue;
    }
    let json;
    try {
      json = JSON.parse(text);
    } catch (e) {
      errors.push(`${label}: cannot parse JSON - ${e.message}`);
      continue;
    }
    if (!Array.isArray(json)) {
      errors.push(`${label}: top level must be an array of destinations`);
      continue;
    }
    loadedFiles.add(file);
    json.forEach((d, i) => {
      checkDest(d, `${label} > [${i}] ${d?.id ?? ''}`, file);
      if (d && typeof d === 'object') loaded.push({ file, where: `${label} > [${i}] ${d?.id ?? ''}`, d });
    });
    destCount += json.length;
  }

  // 2. A country name and its code must mean the same thing in every file.
  const codeName = new Map();
  const nameCode = new Map();
  for (const { where, d } of loaded) {
    if (!/^[A-Z]{2}$/.test(d.countryCode ?? '') || !isStr(d.country, 60)) continue;
    const prevCode = codeName.get(d.countryCode);
    if (prevCode && prevCode.country !== d.country) {
      errors.push(`${where}: country '${d.country}' does not match '${prevCode.country}' used for ${d.countryCode} at ${prevCode.where}`);
    } else if (!prevCode) codeName.set(d.countryCode, { country: d.country, where });
    const prevName = nameCode.get(fold(d.country));
    if (prevName && prevName.code !== d.countryCode) {
      errors.push(`${where}: countryCode '${d.countryCode}' does not match '${prevName.code}' used for ${d.country} at ${prevName.where}`);
    } else if (!prevName) nameCode.set(fold(d.country), { code: d.countryCode, where });
  }

  // 3. Sights of different cities sitting on top of each other (grid of ~1 km cells, 3x3 neighbours).
  // Walked in file order (loaded is ordered by file), so the reported pair is deterministic.
  const cellDeg = 0.01;
  const cells = new Map();
  for (const entry of loaded) {
    for (const p of entry.d.pois ?? []) {
      if (!p || !isNum(p.lat) || !isNum(p.lon)) continue;
      const cur = { id: p.id, lat: p.lat, lon: p.lon, cityId: entry.d.id, cityName: entry.d.name };
      const cx = Math.floor(p.lat / cellDeg);
      const cy = Math.floor(p.lon / cellDeg);
      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          const near = cells.get(`${cx + dx},${cy + dy}`);
          if (!near) continue;
          for (const q of near) {
            if (q.cityId === entry.d.id) continue;
            const dist = km(q, cur);
            if (dist >= SHARED_SIGHT_KM) continue;
            const [a, b] = q.id < cur.id ? [q, cur] : [cur, q];
            const pairIds = [a.id, b.id].sort().join('|');
            const known = KNOWN_SHARED_SIGHTS.find((k) => [...k.ids].sort().join('|') === pairIds);
            const line = `sights too close across cities: '${a.id}' (${a.cityName}) and '${b.id}' (${b.cityName}) are ${Math.round(dist * 1000)} m apart - the same place listed twice or a coordinate slip`;
            if (known) notes.push(`${line}; known shared sight: ${known.reason}`);
            else errors.push(`${line}; if it is really a day trip from both cities, add it to KNOWN_SHARED_SIGHTS in scripts/validate-data.mjs with the reason`);
          }
        }
      }
      const key = `${cx},${cy}`;
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push(cur);
    }
  }

  // 4. Verification logs for the dataset files that were read.
  const real = (p) => {
    try {
      return realpathSync(p);
    } catch {
      return resolve(p);
    }
  };
  const dataDirReal = real(dataDir);
  if (fullDataset) {
    const names = new Set(list.map((f) => basename(f)));
    for (const f of readdirSync(verifDir).filter((x) => x.endsWith('.json'))) {
      if (!names.has(f)) errors.push(`data/verification/${f}: no matching destination file`);
    }
  }
  for (const file of list) {
    if (!loadedFiles.has(file)) continue;
    if (real(dirname(file)) !== dataDirReal) continue; // a file outside the dataset has no log to check
    checkVerificationFile(file, loaded, poiById, verifDir, todayIso, errors);
  }

  function checkVerificationFile(file, entries, byId, logDir, todayIso, out) {
    const name = basename(file);
    const where = `data/verification/${name}`;
    const err = (m) => out.push(`${where}: ${m}`);
    const logPath = join(logDir, name);
    const filePois = [];
    for (const e of entries) if (e.file === file) for (const p of e.d.pois ?? []) if (p && isStr(p.id, 80)) filePois.push(p);
    if (!existsSync(logPath)) return err(`missing log for data/destinations/${name} (${filePois.length} sights)`);
    let log;
    try {
      log = JSON.parse(readFileSync(logPath, 'utf8'));
    } catch (e) {
      return err(`cannot parse JSON - ${e.message}`);
    }
    if (!Array.isArray(log)) return err('top level must be an array');
    const seen = new Map();
    log.forEach((e, i) => {
      const tag = `[${i}] ${e && typeof e === 'object' ? (e.id ?? '') : ''}`.trim();
      const eerr = (m) => err(`${tag}: ${m}`);
      if (!e || typeof e !== 'object' || Array.isArray(e)) return eerr('not an object');
      let owner;
      if (!isStr(e.id, 80)) eerr('id missing');
      else {
        owner = byId.get(e.id);
        if (!owner) eerr(`unknown sight id '${e.id}' (not in data/destinations)`);
        else if (owner.file !== file) eerr(`'${e.id}' belongs to data/destinations/${basename(owner.file)}`);
        if (seen.has(e.id)) eerr(`duplicate verification entry for '${e.id}' (also at [${seen.get(e.id)}])`);
        else seen.set(e.id, i);
      }
      if (!isIsoDate(e.checked)) eerr(`checked must be a real date YYYY-MM-DD (got ${e.checked === undefined ? 'nothing' : JSON.stringify(e.checked)})`);
      else if (e.checked > todayIso) eerr(`checked ${e.checked} is in the future (today is ${todayIso})`);
      if (!VERIFICATION_STATUSES.includes(e.status)) eerr(`status must be one of ${VERIFICATION_STATUSES.join(', ')} (got ${JSON.stringify(e.status)})`);
      if (e.source !== undefined && typeof e.source !== 'string') eerr('source must be a string');
      else if (typeof e.source === 'string' && /^\s*https?:\/\//i.test(e.source)) {
        let valid = false;
        try {
          const u = new URL(e.source);
          valid = /^https?:$/.test(u.protocol) && !!u.hostname;
        } catch {
          valid = false;
        }
        if (!valid) eerr(`source is not a valid URL (${JSON.stringify(e.source)})`);
      }
      if (e.status !== 'unconfirmed' && !isStr(e.source, 2000)) eerr(`source is required for a ${e.status ?? 'checked'} entry`);
      if (e.note !== undefined && typeof e.note !== 'string') eerr('note must be a string');
      const note = typeof e.note === 'string' ? e.note : '';
      if (e.status === 'corrected') {
        const m = CORRECTED_MOVE.exec(note);
        if (!m) {
          eerr("corrected entry must record the move in note as 'lat/lon <oldLat>, <oldLon> -> <newLat>, <newLon>'");
        } else {
          const oldPt = { lat: Number(m[1]), lon: Number(m[2]) };
          const newPt = { lat: Number(m[3]), lon: Number(m[4]) };
          const p = owner?.poi;
          if (p && isNum(p.lat) && isNum(p.lon) && (Math.abs(p.lat - newPt.lat) > ROUNDING_TOL_DEG || Math.abs(p.lon - newPt.lon) > ROUNDING_TOL_DEG)) {
            eerr(`note's new point ${m[3]}, ${m[4]} is not the file point ${p.lat}, ${p.lon}`);
          }
          if (km(oldPt, newPt) < 0.01) eerr("note's old and new points are the same (under 10 m apart)");
        }
      } else if (e.status === 'unconfirmed' && !note.trim()) {
        eerr('an unconfirmed entry must say in note what was searched');
      }
    });
    for (const id of new Set(filePois.map((p) => p.id))) {
      if (!seen.has(id)) err(`no verification entry for '${id}' (expected in data/verification/${name})`);
    }
  }


  // The phrasebook table (data/phrases.json) is checked on a full run: every language carries the
  // 13 phrases in order with clean, one-line local script and romanisation, and its country list
  // is exactly the dataset's (round 40: trimmed text, control characters, repeated codes, a gap
  // with no notCovered, a notCovered language that is also shown, and the top-level note are now
  // checked too, matching the phrasebook test). Runs for any full-run root that has the file, so
  // the check can be tested on a temp dataset.
  const PHRASE_IDS = ['hello', 'please', 'thank_you', 'yes', 'no', 'excuse_me', 'sorry', 'goodbye', 'how_much', 'where_is', 'help', 'water', 'food'];
  const plainText = (v, max = 400) => isStr(v, max) && v === v.trim() && !/[\r\n\t\u0000-\u001f]/.test(v);
  let phraseSummary = '';
  const phrasesFile = join(rootDir, 'data', 'phrases.json');
  if (fullDataset && (rootDir === root || existsSync(phrasesFile))) {
    const perr = (m) => errors.push(`phrases.json: ${m}`);
    let book;
    try {
      book = JSON.parse(readFileSync(phrasesFile, 'utf8'));
    } catch (e) {
      perr(`cannot parse JSON - ${e.message}`);
    }
    if (book) {
      if (!book || typeof book !== 'object' || book.version !== 1) perr('version must be 1');
      if (!isStr(book.note, 400)) perr('note must say what the table is');
      if (!Array.isArray(book.phrases) || book.phrases.map((p) => p?.id).join(',') !== PHRASE_IDS.join(',')) {
        perr(`phrases must list ${PHRASE_IDS.join(', ')} in order`);
      }
      const langs = book.languages && typeof book.languages === 'object' ? book.languages : {};
      const used = new Set();
      for (const [code, lang] of Object.entries(langs)) {
        if (!plainText(lang?.name, 60) || !plainText(lang?.nativeName, 80) || !plainText(lang?.script, 80)) perr(`language ${code}: name, nativeName and script are required, trimmed and one line`);
        const keys = Object.keys(lang?.phrases ?? {});
        if (keys.join(',') !== PHRASE_IDS.join(',')) perr(`language ${code}: needs exactly ${PHRASE_IDS.length} phrases in order (${PHRASE_IDS.join(', ')})`);
        for (const id of PHRASE_IDS) {
          const p = lang?.phrases?.[id];
          if (!p || !plainText(p.local, 200) || !plainText(p.romanization, 200)) perr(`language ${code}.${id}: local and romanization are required, trimmed and one line`);
          if (p && p.note !== undefined && !plainText(p.note, 300)) perr(`language ${code}.${id}: note must be a non-empty, trimmed, one-line string`);
        }
      }
      const countries = book.countries && typeof book.countries === 'object' ? book.countries : {};
      const datasetCountries = new Set();
      for (const e of loaded) if (e && e.d && typeof e.d.country === 'string') datasetCountries.add(e.d.country);
      for (const c of datasetCountries) if (!countries[c]) perr(`country "${c}" from the destinations is missing`);
      for (const [c, entry] of Object.entries(countries)) {
        if (!datasetCountries.has(c)) perr(`country "${c}" is not in the destinations`);
        if (!Array.isArray(entry?.languages)) {
          perr(`country ${c}: languages must be an array`);
          continue;
        }
        if (!entry.languages.length && !isStr(entry.note, 400)) perr(`country ${c}: a country with no entry needs a note saying why`);
        const seenCodes = new Set();
        for (const code of entry.languages) {
          if (seenCodes.has(code)) perr(`country ${c}: languages repeats "${code}"`);
          seenCodes.add(code);
          if (!langs[code]) perr(`country ${c}: unknown language "${code}"`);
          used.add(code);
        }
        const shown = entry.languages.map((code) => langs[code]?.name).filter((n) => typeof n === 'string');
        if (!entry.languages.length && !(Array.isArray(entry.notCovered) && entry.notCovered.length)) {
          perr(`country ${c}: a country with no entry must name the languages it lacks in notCovered`);
        }
        if (entry.notCovered !== undefined) {
          if (!(Array.isArray(entry.notCovered) && entry.notCovered.length && entry.notCovered.every((x) => plainText(x, 60)))) {
            perr(`country ${c}: notCovered must be non-empty, trimmed, one-line strings`);
          } else {
            const seen = new Set();
            for (const x of entry.notCovered) {
              const key = x.toLowerCase();
              if (seen.has(key)) perr(`country ${c}: notCovered repeats "${x}"`);
              seen.add(key);
              const same = shown.find((n) => n.toLowerCase() === key);
              if (same) perr(`country ${c}: notCovered lists "${x}" but ${same} is shown`);
            }
          }
        }
        if (entry.note !== undefined && !plainText(entry.note, 400)) perr(`country ${c}: note must be a non-empty, trimmed, one-line string`);
      }
      for (const code of Object.keys(langs)) if (!used.has(code)) perr(`language ${code} is not used by any country`);
      const total = Object.keys(countries).length;
      const covered = Object.values(countries).filter((x) => Array.isArray(x?.languages) && x.languages.length).length;
      phraseSummary = `, a phrasebook of ${Object.keys(langs).length} languages in ${covered} of ${total} countries (${total - covered} with no entry)`;
    }
  }


  // The starter itineraries table (data/starter-itineraries.json) is checked on a full run: every
  // destination must be a city id in data/destinations (never an invented city), in the starter's
  // region, listed once, with whole days from 1 to 60 and at least the cities' minimum days; ids
  // and names are unique and the text is clean. Runs for any full-run root that has the file.
  let starterSummary = '';
  const startersFile = join(rootDir, 'data', 'starter-itineraries.json');
  if (fullDataset && (rootDir === root || existsSync(startersFile))) {
    const serr = (m) => errors.push(`starter-itineraries.json: ${m}`);
    let table;
    try {
      table = JSON.parse(readFileSync(startersFile, 'utf8'));
    } catch (e) {
      serr(`cannot parse JSON - ${e.message}`);
    }
    if (table) {
      if (!table || typeof table !== 'object' || Array.isArray(table) || table.version !== 1) serr('version must be 1');
      if (!isStr(table.note, 400)) serr('note must say what the table is');
      if (!Array.isArray(table.itineraries) || !table.itineraries.length) {
        serr('itineraries must be a non-empty list');
      } else {
        const cityById = new Map();
        for (const e of loaded) if (e && e.d && typeof e.d.id === 'string') cityById.set(e.d.id, e.d);
        const ids = new Set();
        const names = new Set();
        table.itineraries.forEach((it, i) => {
          const tag = `[${i}] ${it && typeof it === 'object' && typeof it.id === 'string' ? it.id : ''}`.trim();
          const ierr = (m) => serr(`${tag}: ${m}`);
          if (!it || typeof it !== 'object' || Array.isArray(it)) return ierr('not an object');
          if (!plainText(it.id, 60) || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(it.id)) ierr('id must be kebab-case');
          else if (ids.has(it.id)) ierr(`duplicate id '${it.id}'`);
          else ids.add(it.id);
          if (!plainText(it.name, 60)) ierr('name is required, trimmed and one line');
          else if (names.has(fold(it.name))) ierr(`duplicate name '${it.name}'`);
          else names.add(fold(it.name));
          if (!plainText(it.pitch, 220)) ierr('pitch is required, trimmed and one line');
          if (!vocabOf.regions.includes(it.region)) ierr(`region must be one of ${vocabOf.regions.join(', ')}`);
          let minDays = 0;
          if (!Array.isArray(it.destinations) || !it.destinations.length || it.destinations.length > 12) {
            ierr('destinations must list 1-12 city ids');
          } else {
            const seenCities = new Set();
            for (const id of it.destinations) {
              const city = typeof id === 'string' ? cityById.get(id) : undefined;
              if (!city) {
                ierr(`destination ${JSON.stringify(id)} is not a city id in data/destinations`);
                continue;
              }
              if (seenCities.has(id)) ierr(`destination '${id}' is listed twice`);
              seenCities.add(id);
              if (city.region !== it.region) ierr(`destination '${id}' is in ${city.region}, not ${it.region}`);
              if (isInt(city.minDays)) minDays += city.minDays;
            }
          }
          if (!isInt(it.days) || it.days < 1 || it.days > 60) ierr('days must be a whole number from 1 to 60');
          else if (it.days < minDays) ierr(`days ${it.days} is fewer than the destinations' minimum of ${minDays}`);
        });
        starterSummary = `, ${table.itineraries.length} starter itineraries`;
      }
    }
  }
  return { errors, unreadable, notes, destCount, poiCount, phraseSummary, starterSummary, fileCount: list.length };
}

function main() {
  const rawArgs = process.argv.slice(2);
  if (rawArgs.includes('-h') || rawArgs.includes('--help')) {
    console.log(USAGE);
    process.exit(0);
  }
  const badFlag = rawArgs.find((a) => a.startsWith('-'));
  if (badFlag) {
    console.error(`validate-data: unknown option "${badFlag}"\n\n${USAGE}`);
    process.exit(2);
  }
  const files = rawArgs.length ? rawArgs.map((f) => resolve(f)) : undefined;
  const result = validateDataset({ files });
  for (const n of result.notes) console.log(`  note  ${n}`);
  if (result.unreadable.length) {
    console.error(result.unreadable.map((e) => `  x ${e}`).join('\n'));
    console.error(`\nFAILED: ${result.unreadable.length} file(s) could not be read.`);
    process.exit(2);
  }
  if (result.errors.length) {
    console.error(result.errors.map((e) => `  x ${e}`).join('\n'));
    console.error(`\nFAILED: ${result.errors.length} problem(s) in ${result.fileCount} file(s).`);
    process.exit(1);
  }
  console.log(`OK: ${result.destCount} destinations, ${result.poiCount} points of interest in ${result.fileCount} file(s)${result.phraseSummary}${result.starterSummary}.`);
}

const direct = (() => {
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
})();
if (direct) main();
