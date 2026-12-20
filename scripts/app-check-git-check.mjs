#!/usr/bin/env node
// The check run the way a stranger runs it without a clone or an npm package: `npx` installs this
// repository from git, pinned to a commit, and runs its `mcp-app-check` bin. Here the commit is
// this checkout's HEAD, fetched through a git+file:// URL (on GitHub the same thing is
// `npx -y github:baytechgenai-max/tripcanvas#<commit>`), with an empty npm cache in a temporary
// folder and the npx run started outside the repository. Needs `npm run build` first and network
// access to the npm registry. Pass --render to also load the view (needs Google Chrome).
//
// What npm does: it clones the commit, runs `npm install` in the clone (the whole workspace, dev
// dependencies included), runs `prepare` (scripts/app-check-prepare.mjs: bundles the AppBridge
// host and builds the TripCanvas server for `setup` / `serve`), packs only the `files` of
// package.json (the check, host.js and the server), and installs that with
// its two dependencies (@modelcontextprotocol/client, playwright-core). Uncommitted changes are
// not in HEAD, so they are not tested here.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(import.meta.dirname, '..');
const render = process.argv.includes('--render');
const sha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
const spec = `git+${pathToFileURL(root).href}#${sha}`;
const work = mkdtempSync(join(tmpdir(), 'mcp-app-check-git-'));
const cwd = join(work, 'stranger');
mkdirSync(cwd);
try {
  const args = ['-y', spec, ...(render ? ['--render'] : []), '--calls', join(root, 'scripts', 'app-check.calls.json'), '--', process.execPath, join(root, 'backend', 'dist', 'index.js')];
  const started = Date.now();
  const win = process.platform === 'win32';
  const run = spawnSync(win ? 'npx.cmd' : 'npx', win ? args.map((a) => (/[\s"]/.test(a) ? `"${a}"` : a)) : args, {
    cwd,
    encoding: 'utf8',
    timeout: 600_000,
    shell: win,
    env: { ...process.env, npm_config_cache: join(work, 'npm-cache'), npm_config_update_notifier: 'false', npm_config_fund: 'false', npm_config_audit: 'false' },
  });
  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  process.stdout.write(run.stdout ?? '');
  if (run.status !== 0) {
    process.stderr.write(run.stderr ?? '');
    console.error(`npx ${spec} exited ${run.status}${run.error ? ` (${run.error.message})` : ''} after ${seconds} s`);
    process.exit(1);
  }
  // The totals line: counts, the tool coverage after a dash (round 13), the --strict note.
  if (!/^\d+ passed, \d+ warning\(s\), 0 failed(?:, \d+ skipped)? \u2014 [^\n]*tools? called[^\n]*$/m.test(run.stdout)) {
    console.error('the run did not end with a passing summary line');
    process.exit(1);
  }
  console.log(`mcp-app-check from git OK: npx ${spec}${render ? ' --render' : ''}, empty npm cache, ${seconds} s including the check`);
} finally {
  rmSync(work, { recursive: true, force: true, maxRetries: 5 });
}
