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
import { writeFileSync } from 'node:fs';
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
