#!/usr/bin/env node
// Reports how much of the dataset has been checked against an outside source.
// Logs live in data/verification/<file>.json: [{ id, checked, status, source, note }].
// Usage: node scripts/verification-status.mjs [--strict] [--fix] [--list]
// Duplicate ids are merged (a checked entry beats an unconfirmed one, then the latest date wins).
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const USAGE = `Usage: node scripts/verification-status.mjs [--strict] [--fix] [--list]

Reports how much of the dataset has been checked against an outside source.
  --strict  exit 1 when a log is malformed or a file is unreadable (CI)
  --fix     merge duplicate entries in the logs, in place
  --list    also print the sight ids still to check, file by file
  -h, --help
Exit: 0 ok (without --strict, log problems are reported but do not fail), 1 with --strict,
2 for an unknown option.`;

const FLAGS = new Set(['--strict', '--fix', '--list']);
const args = process.argv.slice(2);
if (args.includes('-h') || args.includes('--help')) {
  console.log(USAGE);
  process.exit(0);
}
const badFlag = args.find((a) => !FLAGS.has(a));
if (badFlag) {
  // A typo such as --stirct must not silently run without --strict and exit 0.
  console.error(`verification-status: unknown option "${badFlag}"\n\n${USAGE}`);
  process.exit(2);
}
const strict = args.includes('--strict');
const fix = args.includes('--fix');
const listMode = args.includes('--list');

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

/** A log file read without throwing: a missing file is empty, an unreadable or malformed one a problem. */
function readLog(file) {
  const logPath = join(logDir, file);
  if (!existsSync(logPath)) return { log: [], problem: undefined, exists: false };
  try {
    const log = JSON.parse(readFileSync(logPath, 'utf8'));
    if (!Array.isArray(log)) throw new Error('top level must be an array');
    return { log: log.filter((x) => x && typeof x === 'object'), problem: undefined, exists: true };
  } catch (e) {
    return { log: [], problem: `${file}: cannot read log - ${e.message}`, exists: true };
  }
}

const problems = [];
const totals = { pois: 0, confirmed: 0, corrected: 0, unconfirmed: 0 };
const rows = [];
const dataFiles = readdirSync(dataDir).filter((f) => f.endsWith('.json')).sort();

for (const file of dataFiles) {
  const dests = JSON.parse(readFileSync(join(dataDir, file), 'utf8'));
  const ids = new Set(dests.flatMap((d) => d.pois.map((p) => p.id)));
  const count = { confirmed: 0, corrected: 0, unconfirmed: 0 };
  const logPath = join(logDir, file);
  const { log, problem, exists } = readLog(file);
  if (problem) problems.push(problem);
  if (exists) {
    const merged = merge(log.filter((x) => ids.has(x.id)));
    for (const entry of log) if (!ids.has(entry.id)) problems.push(`${file}: log entry for unknown id '${entry?.id}'`);
    if (merged.length !== log.filter((x) => ids.has(x.id)).length) {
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

if (listMode) {
  // Print the ids still to check, file by file, so a verification pass can work straight down the list.
  const list = [];
  for (const file of dataFiles) {
    const ids = JSON.parse(readFileSync(join(dataDir, file), 'utf8')).flatMap((d) => d.pois.map((p) => p.id));
    const { log } = readLog(file);
    const done = new Set(merge(log.filter((x) => typeof x.id === 'string')).filter((x) => x.status !== 'unconfirmed').map((x) => x.id));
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
  if (strict) process.exit(1);
}
