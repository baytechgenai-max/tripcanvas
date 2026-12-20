// `create` (scripts/create-app.mjs, run as `npx github:...#<commit> create my-app`) and the bin
// that dispatches to it (scripts/cli.mjs), without installing anything: the full path from git,
// with `npm install`, the build, the tests and the check in the new App, is `npm run check:create`.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { create, nameFor, parseCreateArgs, titleFor } from '../create-app.mjs';
import { SOURCES_FILE, skeletonSources } from '../make-skeleton.mjs';

const cli = fileURLToPath(new URL('../cli.mjs', import.meta.url));
const quiet = () => {
  const lines = [];
  return { lines, log: (l) => lines.push(l), error: (l) => lines.push(l) };
};

test('names and titles come from the folder', () => {
  assert.equal(nameFor('my-app'), 'my-app');
  assert.equal(nameFor('/x/My Cool_App!'), 'my-cool-app');
  assert.equal(nameFor('2048 game'), 'game');
  assert.equal(nameFor('___'), 'mcp-app');
  assert.equal(titleFor('my-cool-app'), 'My Cool App');
});

test('usage errors', () => {
  assert.throws(() => parseCreateArgs([]), /name the folder/);
  assert.throws(() => parseCreateArgs(['a', 'b']), /one folder/);
  assert.throws(() => parseCreateArgs(['a', '--name']), /--name wants a value/);
  assert.throws(() => parseCreateArgs(['a', '--force']), /unknown option --force/);
  assert.deepEqual(parseCreateArgs(['a', '--name', 'n', '--title', 'T']), { folder: 'a', name: 'n', title: 'T', help: false });
  const io = quiet();
  assert.equal(create([], io), 2);
  assert.match(io.lines.join('\n'), /Usage: create <folder>/);
});

test('create writes the App relative to the working folder and prints the next steps', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'tc-create-'));
  try {
    const io = quiet();
    assert.equal(create(['Quiz Box'], { cwd: tmp, ...io }), 0);
    const pkg = JSON.parse(readFileSync(join(tmp, 'Quiz Box', 'package.json'), 'utf8'));
    assert.equal(pkg.name, 'quiz-box');
    assert.match(pkg.description, /^Quiz Box: /);
    const said = io.lines.join('\n');
    assert.match(said, /cd "Quiz Box"\n  npm install\n  npm run build\n  npm test .*\n  npm run check:app/);
    // A folder that is not empty is refused, and nothing in it is touched.
    mkdirSync(join(tmp, 'busy'));
    writeFileSync(join(tmp, 'busy', 'keep.txt'), 'x');
    const io2 = quiet();
    assert.equal(create(['busy'], { cwd: tmp, ...io2 }), 1);
    assert.match(io2.lines.join('\n'), /not empty/);
    assert.equal(readFileSync(join(tmp, 'busy', 'keep.txt'), 'utf8'), 'x');
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('the bin runs create, and the check for anything else', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'tc-cli-'));
  try {
    const made = spawnSync(process.execPath, [cli, 'create', 'hello'], { cwd: tmp, encoding: 'utf8' });
    assert.equal(made.status, 0, made.stderr);
    assert.match(made.stdout, /Created Hello \(hello\)/);
    assert.ok(existsSync(join(tmp, 'hello', 'scripts', 'app-check.mjs')));
    const version = spawnSync(process.execPath, [cli, '--version'], { encoding: 'utf8' });
    assert.equal(version.status, 0);
    assert.match(version.stdout, /^\d+\.\d+\.\d+/);
    const usage = spawnSync(process.execPath, [cli, '--bogus'], { encoding: 'utf8' });
    assert.equal(usage.status, 2);
    assert.match(usage.stderr, /unknown option --bogus/);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('the sources saved for an install from git are what the repository holds', () => {
  // `prepare` writes SOURCES_FILE; an install from git has no backend/ or scripts/e2e/ to read.
  const live = skeletonSources({ fromRepo: true });
  assert.match(live.host, /AppBridge/);
  assert.ok(live.dependencies.dependencies['@modelcontextprotocol/ext-apps']);
  if (existsSync(SOURCES_FILE)) assert.deepEqual(skeletonSources({ fromRepo: false }), live);
});

test('the package carries what create needs, and one bin', () => {
  const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  assert.deepEqual(Object.keys(pkg.bin), ['mcp-app-check'], 'one bin, so that npx github:... knows what to run');
  for (const f of ['scripts/cli.mjs', 'scripts/create-app.mjs', 'scripts/make-skeleton.mjs', 'scripts/free-port.mjs', 'scripts/skeleton/']) assert.ok(pkg.files.includes(f), f);
  // scripts/e2e/host.ts must stay out: render.mjs would then try to bundle it with esbuild, which a git install lacks.
  assert.ok(!pkg.files.some((f) => f.startsWith('scripts/e2e')));
});

test('the bin --help names every command (create, setup, serve), then the check options', () => {
  for (const flag of ['--help', '-h']) {
    const r = spawnSync(process.execPath, [cli, flag], { encoding: 'utf8', timeout: 20_000 });
    assert.equal(r.status, 0, r.stderr);
    for (const command of ['create <folder>', 'setup [--write <host>] [folder]', 'serve [--http]']) assert.ok(r.stdout.includes(`\n  ${command}`), command);
    assert.match(r.stdout, /\nUsage: node scripts\/app-check\.mjs/);
  }
  // After `--` the flag belongs to the server's command: no command list.
  const usage = spawnSync(process.execPath, [cli, '--bogus', '--', 'node', '--help'], { encoding: 'utf8', timeout: 20_000 });
  assert.ok(!usage.stdout.includes('Commands'));
});
