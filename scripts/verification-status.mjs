#!/usr/bin/env node
// Reports how much of the dataset has been checked against an outside source.
// Logs live in data/verification/<file>.json: [{ id, checked, status, source, note }].
// Usage: node scripts/verification-status.mjs [--strict]   (--strict fails on malformed logs)
// Duplicate ids are merged (a checked entry beats an unconfirmed one, then the latest date wins).
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = join(root, 'data', 'destinations');
const logDir = join(root, 'data', 'verification');
const STATUSES = ['confirmed', 'corrected', 'unconfirmed'];
const rank = (entry) => (entry.status === 'unconfirmed' ? 0 : 1);
const better = (a, b) => (rank(a) - rank(b) || String(a.checked).localeCompare(String(b.checked))) > 0;

function merge(entries) {
  const byId = new Map();
  for (const entry of entries) if (!byId.has(entry.id) || better(entry, byId.get(entry.id))) byId.set(entry.id, entry);
  return [...byId.values()];
}

const fix = process.argv.includes('--fix');
const problems = [];
const totals = { pois: 0, confirmed: 0, corrected: 0, unconfirmed: 0 };
const rows = [];

for (const file of readdirSync(dataDir).filter((f) => f.endsWith('.json')).sort()) {
  const dests = JSON.parse(readFileSync(join(dataDir, file), 'utf8'));
  const ids = new Set(dests.flatMap((d) => d.pois.map((p) => p.id)));
  const count = { confirmed: 0, corrected: 0, unconfirmed: 0 };
  const logPath = join(logDir, file);
  if (existsSync(logPath)) {
    let log = [];
    try {
      log = JSON.parse(readFileSync(logPath, 'utf8'));
      if (!Array.isArray(log)) throw new Error('top level must be an array');
    } catch (e) {
      problems.push(`${file}: cannot read log - ${e.message}`);
      log = [];
    }
    const merged = merge(log.filter((x) => x && ids.has(x.id)));
    for (const entry of log) if (entry && !ids.has(entry.id)) problems.push(`${file}: log entry for unknown id '${entry?.id}'`);
    if (merged.length !== log.filter((x) => x && ids.has(x.id)).length) {
      if (fix) writeFileSync(logPath, `${JSON.stringify(merged, null, 1)}\n`);
      console.log(`${fix ? 'fixed' : 'note '}  ${file}: merged ${log.length - merged.length} duplicate log entries`);
    }
    for (const entry of merged) {
      if (!STATUSES.includes(entry.status)) problems.push(`${file}: '${entry.id}' has unknown status '${entry.status}'`);
      else count[entry.status]++;
      if (entry.status !== 'unconfirmed' && !entry.source) problems.push(`${file}: '${entry.id}' has no source`);
    }
  }
  const verified = count.confirmed + count.corrected;
  rows.push(`${file.padEnd(26)} ${String(verified).padStart(3)} / ${String(ids.size).padStart(3)} verified  (${count.corrected} corrected, ${count.unconfirmed} unconfirmed)`);
  totals.pois += ids.size;
  for (const k of STATUSES) totals[k] += count[k];
}

if (process.argv.includes('--list')) {
  // Print the ids still to check, file by file, so a verification pass can work straight down the list.
  const list = [];
  for (const file of readdirSync(dataDir).filter((f) => f.endsWith('.json')).sort()) {
    const ids = JSON.parse(readFileSync(join(dataDir, file), 'utf8')).flatMap((d) => d.pois.map((p) => p.id));
    const logPath = join(logDir, file);
    const log = existsSync(logPath) ? merge(JSON.parse(readFileSync(logPath, 'utf8')).filter((x) => x?.id)) : [];
    const done = new Set(log.filter((x) => x.status !== 'unconfirmed').map((x) => x.id));
    const open = ids.filter((id) => !done.has(id));
    if (open.length) list.push(`${file}: ${open.length} left\n  ${open.join(' ')}`);
  }
  console.log(`\n${list.join('\n')}`);
}

console.log(rows.join('\n'));
const verified = totals.confirmed + totals.corrected;
console.log(`\nTOTAL ${verified} / ${totals.pois} points of interest verified against an outside source (${Math.round((100 * verified) / totals.pois)}%), ${totals.corrected} corrected.`);
if (problems.length) {
  console.error(`\n${problems.map((p) => `  x ${p}`).join('\n')}`);
  if (process.argv.includes('--strict')) process.exit(1);
}
