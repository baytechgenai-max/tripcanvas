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
    for (const f of ['cli.mjs', 'action.yml', 'app-check/args.mjs', 'app-check/checks.mjs', 'app-check/output.mjs', 'app-check/render.mjs', 'app-check/rules.mjs', 'app-check/host.js', 'README.md', 'LICENSE', 'package.json']) {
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

// The GitHub Action (tools/mcp-app-check/action.yml): composite, inputs reach the shell only as
// environment variables, and its run step builds the right command line. The run step is executed
// here with bash against the in-repo check and a fixture App (render off, nothing installed).
test('the GitHub Action is composite, keeps ${{ }} out of its scripts, and its run step works', async () => {
  const { parseAction } = await import('../../tools/mcp-app-check/build.mjs');
  const { spawnSync } = await import('node:child_process');
  const { writeFileSync, chmodSync } = await import('node:fs');
  const { fileURLToPath } = await import('node:url');
  const text = readFileSync(fileURLToPath(new URL('../../tools/mcp-app-check/action.yml', import.meta.url)), 'utf8');
  assert.match(text, /^runs:\n {2}using: composite$/m);
  assert.match(text, /NOT published yet/, 'says the npm package must exist first');
  const { inputs, steps } = parseAction(text);
  assert.deepEqual(Object.keys(inputs).sort(), ['args', 'browser', 'calls', 'command', 'package', 'render', 'strict', 'url', 'working-directory']);
  assert.equal(inputs.render, 'true');
  // The npm name is not registered: no default package, or a squatter's code would run (QA B-8).
  assert.equal(inputs.package, '', 'package has no default');
  assert.equal(inputs.strict, 'false');
  assert.deepEqual(steps.map((s) => s.name), ['Install mcp-app-check', 'Run mcp-app-check']);
  for (const s of steps) {
    assert.ok(s.run.length > 100, `${s.name} has a script`);
    assert.doesNotMatch(s.run, /\$\{\{/, `${s.name}: inputs reach the script through env only`);
    for (const input of Object.values(s.env)) assert.ok(input in inputs, `${s.name} reads a declared input (${input})`);
  }
  assert.match(steps[1].run, /--format github/);

  const dir = mkdtempSync(join(tmpdir(), 'mcp-app-check-action-'));
  try {
    const bin = join(dir, 'mcp-app-check');
    const cli = fileURLToPath(new URL('../app-check.mjs', import.meta.url));
    writeFileSync(bin, `#!/bin/sh\nexec "${process.execPath}" "${cli}" "$@"\n`);
    chmodSync(bin, 0o755);
    const fixture = fileURLToPath(new URL('./fixtures/app-check-server.mjs', import.meta.url));
    const runStep = (over) => {
      const env = { ...process.env, MCP_APP_CHECK_BIN: bin, APP_CHECK_FIXTURE: 'warn', GITHUB_STEP_SUMMARY: '' };
      for (const [k, input] of Object.entries(steps[1].env)) env[k] = over[input] ?? inputs[input];
      return spawnSync('bash', ['-c', steps[1].run], { encoding: 'utf8', env, timeout: 60_000 });
    };
    const ok = runStep({ command: `"${process.execPath}" "${fixture}"`, render: 'false' });
    assert.equal(ok.status, 0, ok.stdout + ok.stderr);
    assert.match(ok.stdout, /^::warning title=MCP App check%3A 1 of 1 tool\(s\) say neither/m);
    const strict = runStep({ command: `"${process.execPath}" "${fixture}"`, render: 'false', strict: 'true', args: '--verbose' });
    assert.equal(strict.status, 1, 'strict: the warning fails the step');
    assert.match(strict.stdout, /^::error title=MCP App check%3A 1 of 1 tool/m);
    const neither = runStep({ render: 'false' });
    assert.equal(neither.status, 2);
    assert.match(neither.stdout, /Give exactly one of the inputs command or url/);
    // The install step refuses to run without an explicit package, before npm is touched.
    const env = { ...process.env, RUNNER_TEMP: dir, GITHUB_ENV: join(dir, 'github-env'), PATH: '/nonexistent' };
    for (const [k, input] of Object.entries(steps[0].env)) env[k] = inputs[input];
    const install = spawnSync('/bin/bash', ['-c', steps[0].run], { encoding: 'utf8', env, timeout: 60_000 });
    assert.equal(install.status, 2, install.stdout + install.stderr);
    assert.match(install.stdout, /^::error title=mcp-app-check::Set the package input/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
