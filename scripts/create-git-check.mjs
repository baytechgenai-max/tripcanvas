#!/usr/bin/env node
// `create` the way a stranger runs it, no clone: `npx` installs this checkout's HEAD from git
// (a git+file:// URL pinned to a short hash; on GitHub the same thing is
// `npx -y github:baytechgenai-max/tripcanvas#<short-hash> create my-app`) with an empty npm cache in a
// temporary folder, run from a folder outside the repository. Then, in the new App, exactly the
// steps `create` prints: `npm install` (from the npm registry, same empty cache), `npm run build`,
// `npm test` and `npm run check:app` (the MCP App check with --render --strict: every check passes,
// no warnings). It also scans the new App for travel code (scripts/make-skeleton.mjs scanSkeleton).
// Prints the time of each step. Needs network access to the npm registry and Google Chrome.
// Uncommitted changes are not in HEAD, so they are not tested here.
// Usage: node scripts/create-git-check.mjs [--keep]   (--keep leaves the temporary folder)
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { scanSkeleton } from './make-skeleton.mjs';

const root = resolve(import.meta.dirname, '..');
const keep = process.argv.includes('--keep');
const short = execFileSync('git', ['rev-parse', '--short=7', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
const spec = `git+${pathToFileURL(root).href}#${short}`;
const work = mkdtempSync(join(tmpdir(), 'mcp-app-create-'));
const stranger = join(work, 'stranger');
const app = join(stranger, 'my-app');
mkdirSync(stranger);
const win = process.platform === 'win32';
// The npm and npx of the Node running this script, whatever else is on PATH.
const env = {
  ...process.env,
  PATH: `${dirname(process.execPath)}${delimiter}${process.env.PATH ?? ''}`,
  npm_config_cache: join(work, 'npm-cache'),
  npm_config_update_notifier: 'false',
  npm_config_fund: 'false',
  npm_config_audit: 'false',
};
const times = [];

function step(label, cmd, args, cwd, expect) {
  const t0 = Date.now();
  const r = spawnSync(win ? `${cmd}.cmd` : cmd, win ? args.map((a) => (/[\s"]/.test(a) ? `"${a}"` : a)) : args, {
    cwd,
    env,
    encoding: 'utf8',
    timeout: 900_000,
    shell: win,
  });
  const seconds = (Date.now() - t0) / 1000;
  const out = `${r.stdout ?? ''}\n${r.stderr ?? ''}`;
  if (r.status !== 0 || (expect && !expect.test(out))) {
    console.error(out);
    throw new Error(`${label} failed (exit ${r.status}${r.error ? `, ${r.error.message}` : ''}) after ${seconds.toFixed(1)} s`);
  }
  times.push([label, seconds]);
  const tests = /(?:#|ℹ) pass (\d+)/.exec(out);
  console.log(`${label}: OK in ${seconds.toFixed(1)} s${tests ? ` (${tests[1]} tests)` : ''}`);
  return out;
}

let code = 0;
try {
  console.log(`node ${process.version}, npm ${execFileSync(win ? 'npm.cmd' : 'npm', ['--version'], { env, encoding: 'utf8', shell: win }).trim()}, empty npm cache`);
  step(`npx -y ${spec} create my-app`, 'npx', ['-y', spec, 'create', 'my-app'], stranger, /Created My App \(my-app\)/);
  const { files, leftovers, placeholders } = scanSkeleton(app);
  if (placeholders.length) throw new Error(`placeholders left in: ${placeholders.join(', ')}`);
  if (leftovers.length) throw new Error(`travel-domain words reached the new App:\n${leftovers.join('\n')}`);
  for (const f of ['package.json', 'backend/src/server.ts', 'frontend/src/main.ts', 'scripts/e2e/host.ts', 'scripts/app-check.mjs', 'LICENSE']) {
    if (!files.includes(f)) throw new Error(`${f} is missing from the new App`);
  }
  if (existsSync(join(app, 'scripts', 'app-check', 'host.js'))) throw new Error('the prebuilt host.js reached the new App (it builds its own)');
  const pkg = JSON.parse(readFileSync(join(app, 'package.json'), 'utf8'));
  const ours = JSON.parse(readFileSync(join(root, 'backend', 'package.json'), 'utf8')).dependencies;
  for (const [dep, v] of Object.entries(pkg.dependencies)) {
    if (ours[dep] && ours[dep] !== v) throw new Error(`${dep} is ${v} in the new App, ${ours[dep]} in TripCanvas`);
  }
  console.log(`new App: ${files.length} files, no travel-domain code`);
  step('npm install', 'npm', ['install'], app);
  step('npm run build', 'npm', ['run', 'build'], app, /index\.html/);
  step('npm test', 'npm', ['test'], app, /(?:#|ℹ) fail 0/);
  step('npm run check:app', 'npm', ['run', 'check:app'], app, /^\d+ passed, 0 warning\(s\), 0 failed \u2014 1 of 1 tool called(?: \(--strict: warnings fail\))?$/m);
  const total = times.reduce((s, [, t]) => s + t, 0);
  console.log(`\nCREATE OK: ${times.map(([l, t]) => `${l.startsWith('npx') ? 'create' : l.replace(/^npm (run )?/, '')} ${t.toFixed(1)} s`).join(', ')}; total ${total.toFixed(1)} s`);
} catch (e) {
  code = 1;
  console.error(e.message ?? e);
} finally {
  if (keep) console.log(`kept: ${work}`);
  else rmSync(work, { recursive: true, force: true, maxRetries: 5 });
}
process.exit(code);
