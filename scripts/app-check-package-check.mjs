#!/usr/bin/env node
// End to end for the standalone package: build it, `npm pack` it, install the tarball into an empty
// folder outside this repository (dependencies come from the npm registry), and run the installed
// `mcp-app-check` against TripCanvas's built server. Needs `npm run build` first and network access
// to the registry. Exit 0 when the installed check passes with no failures.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { buildPackage } from '../tools/mcp-app-check/build.mjs';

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
} finally {
  rmSync(work, { recursive: true, force: true });
}
