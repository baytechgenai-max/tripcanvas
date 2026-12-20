#!/usr/bin/env node
// Runs before `npm run check:app` and `npm run check:app:package` (npm's pre-scripts): builds the
// server when backend/dist is missing or older than its sources, so the check works right after
// `npm ci` in a fresh clone. When the build is current (CI builds first) it does nothing, so
// nothing is built twice.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
/** What the check runs: the server bundle and the view it serves. */
export const OUTPUTS = ['backend/dist/index.js', 'backend/assets/view.html'];
/** What they are built from. */
export const SOURCES = ['backend/src', 'frontend/src', 'frontend/index.html', 'frontend/vite.config.ts', 'data/destinations', 'scripts/build-backend.mjs'];

function newest(path) {
  if (!existsSync(path)) return 0;
  const s = statSync(path);
  if (!s.isDirectory()) return s.mtimeMs;
  let t = 0;
  for (const e of readdirSync(path)) t = Math.max(t, newest(join(path, e)));
  return t;
}

/** Why a build is needed ('' when the build is current). */
export function buildReason(dir = root) {
  const missing = OUTPUTS.filter((f) => !existsSync(join(dir, f)));
  if (missing.length) return `${missing.join(' and ')} not found`;
  const built = Math.min(...OUTPUTS.map((f) => statSync(join(dir, f)).mtimeMs));
  const stale = SOURCES.filter((s) => newest(join(dir, s)) > built);
  return stale.length ? `${stale.join(', ')} changed since the last build` : '';
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const reason = buildReason();
  if (reason) {
    console.error(`Building the server first (${reason}): npm run build`);
    // npm_execpath is npm's own CLI when this runs as an npm script; plain `npm` otherwise.
    const npm = process.env.npm_execpath;
    const r = npm
      ? spawnSync(process.execPath, [npm, 'run', 'build'], { cwd: root, stdio: 'inherit' })
      : spawnSync('npm', ['run', 'build'], { cwd: root, stdio: 'inherit', shell: process.platform === 'win32' });
    if (r.status !== 0) {
      console.error('The build failed; fix it, then run the check again.');
      process.exit(r.status ?? 1);
    }
  }
}
