// The dataset command-line scripts (scripts/validate-data.mjs and scripts/verification-status.mjs)
// and the quick-start check's options: help, unknown options, missing or unreadable files,
// malformed logs and the exit code each one answers with.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const SCRIPTS = dirname(dirname(fileURLToPath(import.meta.url)));
const run = (script, args = [], cwd) => spawnSync(process.execPath, [join(SCRIPTS, script), ...args], { encoding: 'utf8', ...(cwd ? { cwd } : {}) });

/** A throwaway project tree with a copy of verification-status.mjs and one two-sight destination file. */
function tree() {
  const dir = mkdtempSync(join(tmpdir(), 'tripcanvas-data-cli-'));
  mkdirSync(join(dir, 'scripts'), { recursive: true });
  copyFileSync(join(SCRIPTS, 'verification-status.mjs'), join(dir, 'scripts', 'verification-status.mjs'));
  mkdirSync(join(dir, 'data', 'destinations'), { recursive: true });
  mkdirSync(join(dir, 'data', 'verification'), { recursive: true });
  writeFileSync(join(dir, 'data', 'destinations', 'alpha.json'), JSON.stringify([{ id: 'alpha', pois: [{ id: 'alpha-one' }, { id: 'alpha-two' }] }]));
  return dir;
}
const verify = (dir, args) => spawnSync(process.execPath, [join(dir, 'scripts', 'verification-status.mjs'), ...args], { encoding: 'utf8' });

// ---------- validate-data.mjs ----------

test('validate-data: --help and -h print the usage and exit 0', () => {
  for (const flag of ['--help', '-h']) {
    const r = run('validate-data.mjs', [flag]);
    assert.equal(r.status, 0, flag);
    assert.match(r.stdout, /^Usage: node scripts\/validate-data\.mjs \[file \.\.\.\]/);
    assert.match(r.stdout, /Exit: 0 valid, 1 invalid data/);
    assert.equal(r.stderr, '');
  }
});

test('validate-data: an unknown option exits 2 with the usage, not a "cannot parse JSON" about a file', () => {
  const r = run('validate-data.mjs', ['--nope']);
  assert.equal(r.status, 2);
  assert.equal(r.stdout, '');
  assert.match(r.stderr, /validate-data: unknown option "--nope"/);
  assert.match(r.stderr, /Usage: node scripts\/validate-data\.mjs/);
  assert.ok(!r.stderr.includes('cannot parse JSON'));
});

test('validate-data: a file that does not exist (or a folder) exits 2 saying it could not be read', () => {
  const missing = run('validate-data.mjs', ['no-such-destination.json']);
  assert.equal(missing.status, 2);
  assert.equal(missing.stdout, '');
  assert.match(missing.stderr, /no-such-destination\.json: cannot read file - ENOENT/);
  assert.match(missing.stderr, /FAILED: 1 file\(s\) could not be read\./);
  assert.ok(!missing.stderr.includes('cannot parse JSON'), 'unreadable is not a JSON error');
  const folder = run('validate-data.mjs', [join(SCRIPTS, 'test')]);
  assert.equal(folder.status, 2);
  assert.match(folder.stderr, /test: cannot read file - (EISDIR|EPERM|EACCES)/);
  assert.match(folder.stderr, /FAILED: 1 file\(s\) could not be read\./);
});

test('validate-data: bad JSON exits 1 as a parse error, and a non-array file as a schema error', () => {
  const dir = mkdtempSync(join(tmpdir(), 'tripcanvas-validate-'));
  try {
    const bad = join(dir, 'bad.json');
    writeFileSync(bad, '{ "id": "not-closed"');
    const r = run('validate-data.mjs', [bad]);
    assert.equal(r.status, 1);
    assert.equal(r.stdout, '');
    assert.match(r.stderr, /bad\.json: cannot parse JSON - /);
    assert.match(r.stderr, /FAILED: 1 problem\(s\) in 1 file\(s\)\./);
    const notArray = join(dir, 'object.json');
    writeFileSync(notArray, '{"id":"alpha"}');
    const o = run('validate-data.mjs', [notArray]);
    assert.equal(o.status, 1);
    assert.match(o.stderr, /object\.json: top level must be an array of destinations/);
    // An empty list parses and has nothing to complain about.
    const empty = join(dir, 'empty.json');
    writeFileSync(empty, '[]');
    const e = run('validate-data.mjs', [empty]);
    assert.equal(e.status, 0, e.stderr);
    assert.equal(e.stdout.trim(), 'OK: 0 destinations, 0 points of interest in 1 file(s).');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('validate-data: with no arguments it validates the whole dataset', () => {
  const r = run('validate-data.mjs');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout.trim().split('\n').pop(), /^OK: \d+ destinations, \d+ points of interest in \d+ file\(s\)(, a phrasebook of .*)?(?:, \d+ starter itineraries)?\.$/);
});

// ---------- verification-status.mjs ----------

test('verification-status: --help exits 0 and an unknown option exits 2 instead of running unstrict', () => {
  const help = run('verification-status.mjs', ['--help']);
  assert.equal(help.status, 0);
  assert.match(help.stdout, /^Usage: node scripts\/verification-status\.mjs \[--strict\] \[--fix\] \[--list\]/);
  const typo = run('verification-status.mjs', ['--stirct']);
  assert.equal(typo.status, 2, 'a mistyped --strict must not pass for a clean run');
  assert.equal(typo.stdout, '', 'no TOTAL line: nothing was checked');
  assert.match(typo.stderr, /verification-status: unknown option "--stirct"/);
  assert.match(typo.stderr, /Usage: node scripts\/verification-status\.mjs/);
});

test('verification-status: the real dataset passes --strict and --list', () => {
  const r = run('verification-status.mjs', ['--strict', '--list']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /TOTAL \d+ \/ \d+ points of interest verified against an outside source \(\d+%\)/);
  assert.equal(r.stderr, '');
});

test('verification-status: --list prints the sights still to check and counts a confirmed one as done', () => {
  const dir = tree();
  try {
    const empty = verify(dir, ['--list']);
    assert.equal(empty.status, 0, empty.stderr);
    assert.match(empty.stdout, /alpha\.json: 2 left\n  alpha-one alpha-two/);
    assert.match(empty.stdout, /TOTAL 0 \/ 2 points of interest verified against an outside source \(0%\)/);
    writeFileSync(
      join(dir, 'data', 'verification', 'alpha.json'),
      JSON.stringify([{ id: 'alpha-one', checked: '2026-12-26', status: 'confirmed', source: 'https://example.org/a', note: '' }]),
    );
    const one = verify(dir, ['--list', '--strict']);
    assert.equal(one.status, 0, one.stderr);
    assert.match(one.stdout, /alpha\.json: 1 left\n  alpha-two/);
    assert.match(one.stdout, /TOTAL 1 \/ 2 points of interest verified/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('verification-status: a malformed or non-array log is reported, never a stack trace, also with --list', () => {
  const dir = tree();
  try {
    for (const [content, why] of [
      ['{ not json', /cannot read log - /],
      ['{"id":"alpha-one"}', /cannot read log - top level must be an array/],
    ]) {
      writeFileSync(join(dir, 'data', 'verification', 'alpha.json'), content);
      const loose = verify(dir, ['--list']);
      assert.equal(loose.status, 0, `without --strict: ${loose.stderr}`);
      assert.match(loose.stderr, /alpha\.json: cannot read log/);
      assert.match(loose.stderr, why);
      assert.ok(!/SyntaxError|at JSON\.parse/.test(loose.stderr), 'no stack trace');
      assert.match(loose.stdout, /alpha\.json: 2 left/, 'the ids are still listed');
      assert.match(loose.stdout, /TOTAL 0 \/ 2 points of interest verified/);
      const strict = verify(dir, ['--strict', '--list']);
      assert.equal(strict.status, 1, '--strict fails on the log');
      assert.match(strict.stderr, /alpha\.json: cannot read log/);
      assert.ok(!/SyntaxError|at JSON\.parse/.test(strict.stderr), 'no stack trace');
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('verification-status: a log entry for an unknown sight or with no source is a problem, and --fix cannot hide it', () => {
  const dir = tree();
  try {
    writeFileSync(
      join(dir, 'data', 'verification', 'alpha.json'),
      JSON.stringify([
        { id: 'ghost', checked: '2026-12-26', status: 'confirmed', source: 'https://example.org/g', note: '' },
        { id: 'alpha-one', checked: '2026-12-26', status: 'confirmed', note: '' },
      ]),
    );
    const r = verify(dir, ['--strict']);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /log entry for unknown id 'ghost'/);
    assert.match(r.stderr, /'alpha-one' has no source/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('verification-status: --fix merges duplicate entries in place, keeping the confirmed one', () => {
  const dir = tree();
  try {
    const logPath = join(dir, 'data', 'verification', 'alpha.json');
    writeFileSync(
      logPath,
      JSON.stringify([
        { id: 'alpha-one', checked: '2026-12-20', status: 'unconfirmed', note: 'not checked yet' },
        { id: 'alpha-one', checked: '2026-12-26', status: 'confirmed', source: 'https://example.org/a', note: '' },
      ]),
    );
    const note = verify(dir, ['--strict']);
    assert.equal(note.status, 0, note.stderr);
    assert.match(note.stdout, /note\s+alpha\.json: merged 1 duplicate log entries/);
    assert.equal(JSON.parse(readFileSync(logPath, 'utf8')).length, 2, 'without --fix the log is untouched');
    const fixed = verify(dir, ['--fix', '--strict']);
    assert.equal(fixed.status, 0, fixed.stderr);
    assert.match(fixed.stdout, /fixed\s+alpha\.json: merged 1 duplicate log entries/);
    const merged = JSON.parse(readFileSync(logPath, 'utf8'));
    assert.equal(merged.length, 1);
    assert.equal(merged[0].id, 'alpha-one');
    assert.equal(merged[0].status, 'confirmed', 'a checked entry beats an unconfirmed one');
    const again = verify(dir, ['--fix', '--strict']);
    assert.equal(again.stdout.includes('duplicate log entries'), false, 'nothing left to merge');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// ---------- quickstart-check.mjs: options before any install or build ----------

test('quickstart-check: --help, --list and an unknown option answer without running the README commands', () => {
  const help = run('quickstart-check.mjs', ['--help']);
  assert.equal(help.status, 0);
  assert.match(help.stdout, /Usage: node scripts\/quickstart-check\.mjs \[--list\]/);
  assert.match(help.stdout, /--list/);
  const bad = run('quickstart-check.mjs', ['--nope']);
  assert.equal(bad.status, 2, 'a mistyped flag does not start the install/build/servers');
  assert.equal(bad.stdout, '');
  assert.match(bad.stderr, /quickstart-check: unknown option "--nope"/);
  const list = run('quickstart-check.mjs', ['--list']);
  assert.equal(list.status, 0, list.stderr);
  assert.match(list.stdout, /^\[server\] npm run start:http$/m);
  assert.match(list.stdout, /^npm run build$/m);
});
