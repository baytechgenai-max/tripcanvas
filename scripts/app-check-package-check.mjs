#!/usr/bin/env node
// End to end for the standalone package: build it, `npm pack` it, install the tarball into an empty
// folder outside this repository (dependencies come from the npm registry), and run the installed
// `mcp-app-check` against TripCanvas's built server. Needs `npm run build` first and network access
// to the registry. Exit 0 when the installed check passes with no failures.
//
// Then the GitHub Action (tools/mcp-app-check/action.yml) is run the way a runner would run it,
// both steps with bash, `--render --strict` on TripCanvas, with a step summary: once with its
// `package` input pointing at the same tarball, and once with no package, from a copy of this
// repository's files (`npm ci` in it, as for `uses: <owner>/tripcanvas/tools/mcp-app-check@<sha>`).
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { buildPackage, parseAction } from '../tools/mcp-app-check/build.mjs';

const root = resolve(import.meta.dirname, '..');
const work = mkdtempSync(join(tmpdir(), 'mcp-app-check-e2e-'));
try {
  const { dir } = await buildPackage(join(work, 'pkg'));
  execFileSync('npm', ['pack', '--silent', '--pack-destination', work], { cwd: dir, stdio: ['ignore', 'pipe', 'inherit'] });
  const tgz = readdirSync(work).find((f) => f.endsWith('.tgz'));
  const app = join(work, 'consumer');
  execFileSync('mkdir', ['-p', app]);
  writeFileSync(join(app, 'package.json'), '{"name":"consumer","private":true}\n');
  execFileSync('npm', ['install', '--silent', '--no-audit', '--no-fund', join(work, tgz)], { cwd: app, stdio: ['ignore', 'pipe', 'inherit'] });
  const bin = join(app, 'node_modules', '.bin', 'mcp-app-check');
  const run = spawnSync(bin, ['--calls', join(root, 'scripts', 'app-check.calls.json'), '--', process.execPath, join(root, 'backend', 'dist', 'index.js')], {
    cwd: app,
    encoding: 'utf8',
    timeout: 120_000,
  });
  process.stdout.write(run.stdout);
  if (run.status !== 0) {
    process.stderr.write(run.stderr);
    console.error(`installed mcp-app-check exited ${run.status}`);
    process.exit(1);
  }
  console.log(`mcp-app-check package OK: ${tgz} installed outside the repository and passed on TripCanvas`);

  // The Action, step by step, as a runner would run it: first with `package` set to the tarball,
  // then with no package, from a copy of this repository's files as GitHub downloads them for
  // `uses: <owner>/tripcanvas/tools/mcp-app-check@<sha>` (a real `npm ci` in that copy).
  const { inputs, steps } = parseAction(readFileSync(join(root, 'tools', 'mcp-app-check', 'action.yml'), 'utf8'));
  const runAction = (label, runner, given, extraEnv = {}) => {
    execFileSync('mkdir', ['-p', runner]);
    const githubEnv = join(runner, 'github-env');
    const summary = join(runner, 'summary.md');
    writeFileSync(githubEnv, '');
    const exported = {};
    for (const step of steps) {
      const env = { ...process.env, RUNNER_TEMP: runner, GITHUB_ENV: githubEnv, GITHUB_STEP_SUMMARY: summary, ...extraEnv, ...exported };
      for (const [k, input] of Object.entries(step.env)) env[k] = given[input] ?? inputs[input];
      const r = spawnSync('bash', ['-c', step.run], { cwd: step.cwd ? given[step.cwd] : root, env, encoding: 'utf8', timeout: 300_000 });
      process.stdout.write(r.stdout);
      if (r.status !== 0) {
        process.stderr.write(r.stderr);
        console.error(`action (${label}) step "${step.name}" exited ${r.status}`);
        process.exit(1);
      }
      for (const line of readFileSync(githubEnv, 'utf8').split('\n')) {
        const eq = line.indexOf('=');
        if (eq > 0) exported[line.slice(0, eq)] = line.slice(eq + 1);
      }
    }
    const md = readFileSync(summary, 'utf8');
    if (!/^### MCP App check: tripcanvas .* passed/m.test(md)) {
      console.error(`the step summary does not say passed:\n${md}`);
      process.exit(1);
    }
    console.log(`mcp-app-check action OK (${label}); step summary: ${md.split('\n')[0]}`);
  };
  const onTripCanvas = {
    command: `"${process.execPath}" backend/dist/index.js`,
    calls: 'scripts/app-check.calls.json',
    render: 'true',
    strict: 'true',
    'working-directory': root,
  };
  runAction('package: the tarball', join(work, 'runner'), { ...onTripCanvas, package: join(work, tgz) });

  // Only the files the no-package path needs, so a missing one fails here: the lockfile and the
  // workspace manifests for `npm ci`, the check, its AppBridge host, and the action.
  const copy = join(work, 'action-repo');
  for (const f of ['package.json', 'package-lock.json', 'backend/package.json', 'frontend/package.json', 'scripts/app-check.mjs', 'scripts/app-check', 'scripts/e2e/host.ts', 'tools/mcp-app-check/action.yml']) {
    cpSync(join(root, f), join(copy, f), { recursive: true });
  }
  runAction('no package: the check from the repository', join(work, 'runner-repo'), onTripCanvas, { GITHUB_ACTION_PATH: join(copy, 'tools', 'mcp-app-check') });
} finally {
  rmSync(work, { recursive: true, force: true });
}
