// The fork skeleton generator (scripts/make-skeleton.mjs), without building it: the full proof
// (typecheck, build, tests, AppBridge e2e of the generated app) is `npm run skeleton:check`.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { DOMAIN_ALLOWED, DOMAIN_WORDS, makeSkeleton } from '../make-skeleton.mjs';

const list = (dir) =>
  readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? list(join(dir, n)).map((f) => `${n}/${f}`) : [n])).sort();

test('the skeleton has the harness, its own name and nothing of the travel domain', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'tc-skel-'));
  try {
    const out = makeSkeleton(join(tmp, 'app'), { name: 'quiz-app', title: 'Quiz App' });
    const files = list(out);
    for (const f of ['package.json', 'backend/src/server.ts', 'frontend/src/main.ts', 'scripts/e2e/host.ts', 'scripts/e2e-host.mjs', 'scripts/free-port.mjs', 'scripts/app-check.mjs', 'scripts/app-check/rules.mjs', 'scripts/app-check/checks.mjs', 'scripts/app-check/render.mjs', 'scripts/app-check/args.mjs', 'scripts/app-check/output.mjs', '.gitignore', 'LICENSE']) {
      assert.ok(files.includes(f), `${f} missing: ${files.join(', ')}`);
    }
    const credits = /TripCanvas\s+contributors|Copied\s+from\s+TripCanvas|kept\s+from\s+TripCanvas|TripCanvas\s+reference\s+skeleton|`scripts\/make-skeleton\.mjs`\s+in\s+TripCanvas/g;
    for (const f of files) {
      const text = readFileSync(join(out, f), 'utf8');
      assert.ok(!/__APP__|__TITLE__|__DEPENDENCIES__/.test(text), `${f} has a placeholder left`);
      const plain = DOMAIN_ALLOWED.reduce((t, re) => t.replace(re, ''), text.replace(credits, ''));
      assert.ok(!DOMAIN_WORDS.test(plain), `${f} has travel-domain words`);
    }
    const pkg = JSON.parse(readFileSync(join(out, 'package.json'), 'utf8'));
    assert.equal(pkg.name, 'quiz-app');
    assert.match(pkg.scripts['check:app'], /app-check\.mjs --render --strict -- node backend\/dist\/index\.js/);
    // The developer loop: rebuild, and the check runs again on the new server and view.
    assert.match(pkg.scripts['check:app:watch'], /app-check\.mjs --render --watch backend\/dist,frontend\/dist -- node backend\/dist\/index\.js/);
    assert.match(pkg.dependencies['@modelcontextprotocol/ext-apps'], /^\^?\d/);
    assert.match(readFileSync(join(out, 'backend/src/server.ts'), 'utf8'), /ui:\/\/quiz-app\/view\.html/);
    // The host is TripCanvas's own, so the skeleton tests with exactly what TripCanvas tests with.
    const ours = readFileSync(new URL('../e2e/host.ts', import.meta.url), 'utf8');
    const theirs = readFileSync(join(out, 'scripts/e2e/host.ts'), 'utf8');
    assert.ok(theirs.includes(ours.slice(ours.indexOf('bridge.oncalltool'), ours.indexOf('const downloads'))), 'host.ts should be copied, not rewritten');
    assert.ok(theirs.includes("'quiz-app-test-host'"));
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('it refuses a folder that is not empty, and names that are not package names', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'tc-skel-'));
  try {
    writeFileSync(join(tmp, 'keep.txt'), 'x');
    assert.throws(() => makeSkeleton(tmp), /not empty/);
    assert.throws(() => makeSkeleton(join(tmp, 'a'), { name: 'Bad Name' }), /--name/);
    assert.throws(() => makeSkeleton(join(tmp, 'b'), { title: 'x"; process.exit()' }), /--title/);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});
