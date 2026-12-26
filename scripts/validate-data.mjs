#!/usr/bin/env node
// Validates data/destinations/*.json against the TripCanvas schema (see data/SCHEMA.md).
// Usage: node scripts/validate-data.mjs [file ...]   (no files: every destination file)
// Exit: 0 valid, 1 invalid data, 2 bad usage or a file that could not be read.
import { readFileSync, readdirSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const USAGE = `Usage: node scripts/validate-data.mjs [file ...]

Validates data/destinations/*.json against the schema in data/SCHEMA.md; with file arguments,
only those files. Exit: 0 valid, 1 invalid data or JSON that does not parse, 2 bad usage or a
file that could not be read.`;

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dir = join(root, 'data', 'destinations');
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
const vocab = JSON.parse(readFileSync(join(root, 'data', 'vocabulary.json'), 'utf8'));
const files = rawArgs.length
  ? rawArgs.map((f) => resolve(f))
  : readdirSync(dir)
      .filter((f) => f.endsWith('.json'))
      .sort()
      .map((f) => join(dir, f));

const errors = [];
const unreadable = [];
const seenDest = new Map();
const seenPoi = new Map();
let destCount = 0;
let poiCount = 0;

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isStr = (v, max = 400) => typeof v === 'string' && v.trim().length > 0 && v.length <= max;
const isInt = (v) => Number.isInteger(v);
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
  for (const t of tags) if (!vocab.tags.includes(t)) err(`${label}: unknown tag '${t}'`);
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

function checkPoi(p, d, where) {
  const err = (m) => errors.push(`${where}: ${m}`);
  if (!p || typeof p !== 'object') return err('not an object');
  if (!isStr(p.id, 80) || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(p.id)) err('id must be kebab-case');
  else if (!p.id.startsWith(`${d.id}-`)) err(`id must start with '${d.id}-'`);
  else if (seenPoi.has(p.id)) err(`duplicate poi id (also at ${seenPoi.get(p.id)})`);
  else seenPoi.set(p.id, where);
  if (!isStr(p.name, 80)) err('name missing');
  if (!isNum(p.lat) || Math.abs(p.lat) > 90) err('lat invalid');
  if (!isNum(p.lon) || Math.abs(p.lon) > 180) err('lon invalid');
  if (isNum(p.lat) && isNum(p.lon) && isNum(d.lat) && isNum(d.lon)) {
    const dist = km(p, d);
    if (dist > 90) err(`is ${Math.round(dist)} km from the city centre (max 90) - check coordinates`);
  }
  if (!vocab.poiCategories.includes(p.category)) err(`unknown category '${p.category}'`);
  if (!isNum(p.durationHours) || p.durationHours < 0.5 || p.durationHours > 8) err('durationHours must be 0.5-8');
  if (!isNum(p.costUSD) || p.costUSD < 0) err('costUSD must be >= 0');
  if (!vocab.timesOfDay.includes(p.bestTime)) err(`unknown bestTime '${p.bestTime}'`);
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
}

function checkDest(d, where) {
  const err = (m) => errors.push(`${where}: ${m}`);
  if (!d || typeof d !== 'object') return err('not an object');
  if (!isStr(d.id, 40) || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(d.id)) err('id must be kebab-case');
  else if (seenDest.has(d.id)) err(`duplicate destination id (also at ${seenDest.get(d.id)})`);
  else seenDest.set(d.id, where);
  for (const k of ['name', 'country']) if (!isStr(d[k], 60)) err(`${k} missing`);
  if (!/^[A-Z]{2}$/.test(d.countryCode ?? '')) err('countryCode must be ISO 3166-1 alpha-2');
  if (!/^[A-Z]{3}$/.test(d.currency ?? '')) err('currency must be an ISO 4217 code');
  if (!vocab.regions.includes(d.region)) err(`region must be one of ${vocab.regions.join(', ')}`);
  if (!isNum(d.lat) || Math.abs(d.lat) > 90) err('lat invalid');
  if (!isNum(d.lon) || Math.abs(d.lon) > 180) err('lon invalid');
  if (!isStr(d.timezone, 60) || !d.timezone.includes('/')) err('timezone must be an IANA zone');
  if (!Array.isArray(d.languages) || !d.languages.length || !d.languages.every((l) => isStr(l, 40))) err('languages missing');
  if (d.aliases !== undefined && !(Array.isArray(d.aliases) && d.aliases.every((a) => isStr(a, 60)))) err('aliases must be strings');
  if (d.airport !== undefined && !/^[A-Z]{3}$/.test(d.airport)) err('airport must be an IATA code');
  if (!isStr(d.tagline, 100)) err('tagline missing or longer than 100 chars');
  checkTags(d.tags, 3, 8, err, 'tags');
  if (!Array.isArray(d.bestMonths) || !d.bestMonths.length || !d.bestMonths.every((m) => isInt(m) && m >= 1 && m <= 12)) {
    err('bestMonths must be a non-empty list of months 1-12');
  }
  const c = d.climate ?? {};
  if (!Array.isArray(c.avgHighC) || c.avgHighC.length !== 12 || !c.avgHighC.every((v) => isNum(v) && v > -40 && v < 55)) {
    err('climate.avgHighC must be 12 plausible numbers');
  }
  if (!Array.isArray(c.rainyDays) || c.rainyDays.length !== 12 || !c.rainyDays.every((v) => isNum(v) && v >= 0 && v <= 31)) {
    err('climate.rainyDays must be 12 numbers between 0 and 31');
  }
  const cost = d.dailyCostUSD ?? {};
  const b = checkTier(cost.budget, 'budget', err);
  const m = checkTier(cost.mid, 'mid', err);
  const l = checkTier(cost.luxury, 'luxury', err);
  if (b && m && l && !(b < m && m < l)) err('dailyCostUSD tiers must increase: budget < mid < luxury');
  if (d.nightlyFeeUSD !== undefined && !(isNum(d.nightlyFeeUSD) && d.nightlyFeeUSD > 0)) err('nightlyFeeUSD must be a positive number');
  if (!isInt(d.minDays) || d.minDays < 1) err('minDays must be an integer >= 1');
  if (!isInt(d.idealDays) || d.idealDays < (d.minDays ?? 1) || d.idealDays > 14) err('idealDays must be an integer between minDays and 14');
  if (!Array.isArray(d.pois) || d.pois.length < 6) err('needs at least 6 pois');
  else {
    d.pois.forEach((p, i) => checkPoi(p, d, `${where} > pois[${i}] ${p?.id ?? ''}`));
    poiCount += d.pois.length;
  }
  if (!Array.isArray(d.tips) || d.tips.length < 2 || d.tips.length > 4 || !d.tips.every((t) => isStr(t, 160))) {
    err('tips must be 2-4 strings of at most 160 chars');
  }
}

for (const file of files) {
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
  json.forEach((d, i) => checkDest(d, `${label} > [${i}] ${d?.id ?? ''}`));
  destCount += json.length;
}

if (unreadable.length) {
  console.error(unreadable.map((e) => `  x ${e}`).join('\n'));
  console.error(`\nFAILED: ${unreadable.length} file(s) could not be read.`);
  process.exit(2);
}
if (errors.length) {
  console.error(errors.map((e) => `  x ${e}`).join('\n'));
  console.error(`\nFAILED: ${errors.length} problem(s) in ${files.length} file(s).`);
  process.exit(1);
}
console.log(`OK: ${destCount} destinations, ${poiCount} points of interest in ${files.length} file(s).`);
