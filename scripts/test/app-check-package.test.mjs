// The standalone `mcp-app-check` package (tools/mcp-app-check/build.mjs): built offline into a temp
// folder, it carries the CLI, the three check modules and the AppBridge host prebuilt, and needs no
// build tool at run time. `npm run check:app:package` installs the packed tarball and runs it.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { buildPackage } from '../../tools/mcp-app-check/build.mjs';
import { CHECKER } from '../app-check/rules.mjs';

test('the mcp-app-check package is self-contained and runnable without this repository', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'mcp-app-check-pkg-'));
  try {
    const { pkg } = await buildPackage(dir);
    for (const f of ['cli.mjs', 'app-check/args.mjs', 'app-check/checks.mjs', 'app-check/output.mjs', 'app-check/render.mjs', 'app-check/rules.mjs', 'app-check/host.js', 'README.md', 'LICENSE', 'package.json']) {
      assert.ok(existsSync(join(dir, f)), `${f} is in the package`);
    }
    assert.equal(pkg.name, 'mcp-app-check');
    assert.equal(pkg.version, CHECKER.version, 'one version: the JSON report says the same as the package');
    assert.equal(pkg.bin['mcp-app-check'], 'cli.mjs');
    assert.deepEqual(Object.keys(pkg.dependencies), ['@modelcontextprotocol/client']);
    assert.equal(pkg.peerDependenciesMeta['playwright-core'].optional, true);
    const cli = readFileSync(join(dir, 'cli.mjs'), 'utf8');
    assert.ok(cli.startsWith('#!/usr/bin/env node'));
    assert.ok(!cli.includes('node scripts/app-check.mjs'), 'usage text names the package command');
    assert.match(cli, /Usage: mcp-app-check/);
    // The host is prebuilt: the AppBridge is bundled in, and nothing at run time imports esbuild
    // or reaches back into this repository's scripts/e2e.
    const host = readFileSync(join(dir, 'app-check', 'host.js'), 'utf8');
    assert.ok(host.length > 10_000 && /AppBridge|ui\/initialize/.test(host));
    assert.ok(!/from ['"]\.\.\/e2e/.test(readFileSync(join(dir, 'app-check', 'render.mjs'), 'utf8')));
    // No local absolute paths leak into what would be published.
    for (const f of ['cli.mjs', 'app-check/render.mjs', 'app-check/host.js', 'package.json']) {
      assert.ok(!/\/Users\/|\/home\/runner/.test(readFileSync(join(dir, f), 'utf8')), `${f} has no local paths`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
