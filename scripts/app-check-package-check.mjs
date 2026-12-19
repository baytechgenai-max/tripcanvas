#!/usr/bin/env node
// End to end for the standalone package: build it, `npm pack` it, install the tarball into an empty
// folder outside this repository (dependencies come from the npm registry), and run the installed
// `mcp-app-check` against TripCanvas's built server. Needs `npm run build` first and network access
// to the registry. Exit 0 when the installed check passes with no failures.
//
// Then the GitHub Action (tools/mcp-app-check/action.yml) is run the way a runner would run it,
// both steps with bash, its `package` input pointing at the same tarball, `--render --strict` on
// TripCanvas: install into RUNNER_TEMP, then the check with --format github and a step summary.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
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

  // The Action, step by step, as a runner would run it.
  const { inputs, steps } = parseAction(readFileSync(join(root, 'tools', 'mcp-app-check', 'action.yml'), 'utf8'));
  const runner = join(work, 'runner');
  execFileSync('mkdir', ['-p', runner]);
  const githubEnv = join(runner, 'github-env');
  const summary = join(runner, 'summary.md');
  writeFileSync(githubEnv, '');
  const given = {
    package: join(work, tgz),
    command: `"${process.execPath}" backend/dist/index.js`,
    calls: 'scripts/app-check.calls.json',
    render: 'true',
    strict: 'true',
    'working-directory': root,
  };
  const exported = {};
  for (const step of steps) {
    const env = { ...process.env, RUNNER_TEMP: runner, GITHUB_ENV: githubEnv, GITHUB_STEP_SUMMARY: summary, ...exported };
    for (const [k, input] of Object.entries(step.env)) env[k] = given[input] ?? inputs[input];
    const r = spawnSync('bash', ['-c', step.run], { cwd: step.cwd ? given[step.cwd] : root, env, encoding: 'utf8', timeout: 300_000 });
    process.stdout.write(r.stdout);
    if (r.status !== 0) {
      process.stderr.write(r.stderr);
      console.error(`action step "${step.name}" exited ${r.status}`);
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
  console.log(`mcp-app-check action OK: both steps ran with the tarball; step summary: ${md.split('\n')[0]}`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
