#!/usr/bin/env node
// npm's `prepare` step: bundles the check's AppBridge host (scripts/e2e/host.ts) into
// scripts/app-check/host.js, so that an install of this repository from git runs the check with
// --render and no clone:
//
//   npx -y github:baytechgenai-max/tripcanvas#<commit> --render -- node your/server.js
//
// npm runs `prepare` when it installs a git dependency (after installing the repository's own
// dependencies in its temporary clone) and packs only the `files` of package.json: the check and
// this host.js. It also runs after `npm install` / `npm ci` here, where the file is unused
// (scripts/app-check/render.mjs bundles host.ts itself while host.ts is next to it) and ignored by git.
//
// It also saves what `create` (scripts/create-app.mjs) takes from the rest of the repository, which
// the pack leaves out: the dependency versions and the AppBridge host's source, in
// scripts/skeleton/sources.json (gitignored), so that
//
//   npx -y github:baytechgenai-max/tripcanvas#<commit> create my-app
//
// writes the same App as `npm run skeleton` in a clone of that commit.
import { execFileSync } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { SOURCES_FILE, skeletonSources } from './make-skeleton.mjs';

const root = resolve(import.meta.dirname, '..');
writeFileSync(SOURCES_FILE, `${JSON.stringify(skeletonSources({ fromRepo: true }), null, 2)}\n`);
let esbuild;
try {
  esbuild = await import('esbuild');
} catch {
  // Installed without dev dependencies (npm ci --omit=dev): nothing to bundle with, and nothing needs it.
  console.log('app-check prepare: esbuild is not installed, host.js not written');
  process.exit(0);
}
const out = await esbuild.build({
  entryPoints: [join(root, 'scripts', 'e2e', 'host.ts')],
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  write: false,
  logLevel: 'silent',
});
writeFileSync(join(root, 'scripts', 'app-check', 'host.js'), out.outputFiles[0].text);

// The TripCanvas server, for `npx -y github:baytechgenai-max/tripcanvas#<commit> setup` and
// `... serve` (scripts/cli.mjs): built only when npm prepares this repository as a git dependency
// (pacote marks that with `_PACOTE_NO_PREPARE_`, npm 7 to 11; TRIPCANVAS_PREPARE=1 forces it), never
// on a clone's `npm install` / `npm ci`, where `npm run build` stays the explicit step. The bundle
// carries its dependencies (`--self-contained`): the install has only the root package's. npm runs
// `prepare` again when it packs the prepared clone; the bundle is there by then, so nothing rebuilds.
//
// It also records the installed commit in backend/dist/install.json (`{ "resolved": ... }`), so that
// `setup` prints lines pinned to it (`npx -y github:o/r#<short hash> serve`) rather than npx's
// temporary folder. pacote puts the URL it prepares, with the full commit, last in
// `_PACOTE_NO_PREPARE_`; a GitHub install arrives as a tarball without `.git`.
const asGitDependency = process.env._PACOTE_NO_PREPARE_ !== undefined || process.env.TRIPCANVAS_PREPARE === '1';
const bundle = join(root, 'backend', 'dist', 'index.js');
if (asGitDependency && !existsSync(bundle)) {
  const started = Date.now();
  console.error('tripcanvas: building the server for this install (once)...');
  // The npm that runs this script, so a git install needs nothing but Node and git.
  const npm = process.env.npm_execpath;
  const [cmd, pre] = npm && /\.[cm]?js$/.test(npm) ? [process.execPath, [npm]] : [process.platform === 'win32' ? 'npm.cmd' : 'npm', []];
  execFileSync(cmd, [...pre, 'run', 'build', '-w', 'frontend'], { cwd: root, stdio: ['ignore', 'inherit', 'inherit'], shell: cmd.endsWith('.cmd') });
  execFileSync(process.execPath, [join(root, 'scripts', 'build-backend.mjs'), '--self-contained'], { cwd: root, stdio: ['ignore', 'inherit', 'inherit'] });
  console.error(`tripcanvas: built in ${((Date.now() - started) / 1000).toFixed(1)} s.`);
  // Only the last entry is this install; the ones before it are the installs that led here.
  const resolved = (process.env._PACOTE_NO_PREPARE_ ?? '').split('\n').pop()?.trim();
  if (resolved && /#[0-9a-f]{40}$/i.test(resolved)) {
    // Never keep a password or token from an https URL (`git@` of an ssh URL is a user name).
    const clean = resolved.replace(/^(https?:\/\/|git\+https?:\/\/)[^@/]*@/i, '$1');
    writeFileSync(join(root, 'backend', 'dist', 'install.json'), `${JSON.stringify({ resolved: clean })}\n`);
  }
}
