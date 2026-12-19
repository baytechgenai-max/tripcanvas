#!/usr/bin/env node
// Proves the fork skeleton works: writes it with scripts/make-skeleton.mjs into a temporary folder,
// checks that no travel-domain code came along, then runs the skeleton's own gate there:
// typecheck, build, its MCP tests, its AppBridge e2e in headless Chrome and the MCP App check
// (scripts/app-check.mjs --render --strict: every check passes, no warnings).
// The temporary folder borrows this repo's node_modules (a symlink), so no network install is needed.
// Usage: node scripts/skeleton-check.mjs [--keep]   (--keep leaves the folder and prints its path)
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DOMAIN_ALLOWED, DOMAIN_WORDS, makeSkeleton } from './make-skeleton.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const keep = process.argv.includes('--keep');
const tmp = mkdtempSync(join(tmpdir(), 'tc-skeleton-'));
const app = join(tmp, 'hello-app');
let code = 0;

/** Credits to TripCanvas are allowed (MIT notice, "copied from"); nothing else of the domain is. */
const CREDITS = [/TripCanvas\s+contributors/g, /Copied\s+from\s+TripCanvas/g, /kept\s+from\s+TripCanvas/g, /TripCanvas\s+reference\s+skeleton/g, /`scripts\/make-skeleton\.mjs`\s+in\s+TripCanvas/g];

function* files(dir) {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'dist') continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* files(p);
    else yield p;
  }
}

try {
  makeSkeleton(app, { name: 'hello-app', title: 'Hello App' });
  symlinkSync(join(root, 'node_modules'), join(app, 'node_modules'), 'dir');

  const written = [...files(app)].map((p) => relative(app, p)).sort();
  const leftovers = [];
  for (const file of written) {
    let text = readFileSync(join(app, file), 'utf8');
    for (const credit of [...CREDITS, ...DOMAIN_ALLOWED]) text = text.replace(credit, '');
    const m = DOMAIN_WORDS.exec(text);
    if (m) leftovers.push(`${file}: "${text.slice(Math.max(0, m.index - 30), m.index + 30).replace(/\s+/g, ' ')}"`);
    assert.ok(!/__APP__|__TITLE__|__DEPENDENCIES__/.test(text), `${file} still has a placeholder`);
  }
  assert.deepEqual(leftovers, [], `travel-domain words reached the skeleton:\n${leftovers.join('\n')}`);
  console.log(`skeleton: ${written.length} files, no travel-domain code (${written.join(', ')})`);

  for (const [script, expect] of [['typecheck', null], ['build', /index\.html/], ['test', /(?:#|ℹ) fail 0/], ['e2e', /E2E OK/], ['check:app', / 0 warning\(s\), 0 failed/]]) {
    const t0 = Date.now();
    const r = spawnSync('npm', ['run', script], { cwd: app, encoding: 'utf8', env: process.env });
    const out = `${r.stdout}\n${r.stderr}`;
    if (r.status !== 0 || (expect && !expect.test(out))) {
      console.error(out);
      throw new Error(`skeleton: npm run ${script} failed (exit ${r.status})`);
    }
    const tests = /(?:#|ℹ) pass (\d+)/.exec(out);
    console.log(`skeleton: npm run ${script} OK in ${((Date.now() - t0) / 1000).toFixed(1)} s${tests ? ` (${tests[1]} tests)` : ''}`);
  }
  const view = readFileSync(join(app, 'frontend', 'dist', 'index.html'), 'utf8');
  console.log(`skeleton view: one HTML file, ${(view.length / 1024).toFixed(1)} kB`);
  console.log('\nSKELETON OK');
} catch (e) {
  code = 1;
  console.error(e.message ?? e);
} finally {
  if (keep) console.log(`kept: ${app}`);
  else rmSync(tmp, { recursive: true, force: true });
}
process.exit(code);
