// The standalone `mcp-app-check` package (tools/mcp-app-check/build.mjs): built offline into a temp
// folder, it carries the CLI, the three check modules and the AppBridge host prebuilt, and needs no
// build tool at run time. `npm run check:app:package` installs the packed tarball and runs it.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { buildPackage } from '../../tools/mcp-app-check/build.mjs';
import { CHECKER } from '../app-check/rules.mjs';

test('the mcp-app-check package is self-contained and runnable without this repository', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'mcp-app-check-pkg-'));
  try {
    const { pkg } = await buildPackage(dir);
    for (const f of ['cli.mjs', 'action.yml', 'app-check/args.mjs', 'app-check/checks.mjs', 'app-check/output.mjs', 'app-check/render.mjs', 'app-check/rules.mjs', 'app-check/sarif.mjs', 'app-check/watch.mjs', 'app-check/host.js', 'README.md', 'LICENSE', 'package.json']) {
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

/** bash as GitHub's `shell: bash` finds it: Git Bash on Windows (not WSL's System32\bash.exe). */
function bashExe() {
  if (process.platform !== 'win32') return 'bash';
  const git = join(process.env.ProgramFiles ?? 'C:\\Program Files', 'Git', 'bin', 'bash.exe');
  return existsSync(git) ? git : 'bash';
}

/** action.yml as text, LF line ends (a Windows checkout may have CRLF). */
function actionText() {
  return readFileSync(fileURLToPath(new URL('../../tools/mcp-app-check/action.yml', import.meta.url)), 'utf8').replace(/\r\n/g, '\n');
}

// The GitHub Action (tools/mcp-app-check/action.yml): composite, inputs reach the shell only as
// environment variables, and its run step builds the right command line. The run step is executed
// here with bash against the in-repo check and a fixture App (render off, nothing installed).
test('the GitHub Action is composite, keeps ${{ }} out of its scripts, and its run step works', async () => {
  const { parseAction } = await import('../../tools/mcp-app-check/build.mjs');
  const text = actionText();
  assert.match(text, /^runs:\n {2}using: composite$/m);
  assert.match(text, /NOT published yet/, 'says the npm package is not published');
  const { inputs, steps } = parseAction(text);
  assert.deepEqual(Object.keys(inputs).sort(), ['args', 'browser', 'calls', 'command', 'package', 'render', 'sarif', 'strict', 'url', 'working-directory']);
  assert.equal(inputs.render, 'true');
  // The npm name is not registered: no default package, or a squatter's code would run (QA B-8).
  assert.equal(inputs.package, '', 'package has no default');
  assert.equal(inputs.strict, 'false');
  assert.deepEqual(steps.map((s) => s.name), ['Install mcp-app-check', 'Run mcp-app-check']);
  for (const s of steps) {
    assert.ok(s.run.length > 100, `${s.name} has a script`);
    assert.doesNotMatch(s.run, /\$\{\{/, `${s.name}: inputs reach the script through env only`);
    assert.doesNotMatch(s.run, /\r/, `${s.name}: no carriage returns reach bash`);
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
    const runStep = (over, extra = {}) => {
      const env = { ...process.env, MCP_APP_CHECK_BIN: bin, APP_CHECK_FIXTURE: 'warn', GITHUB_STEP_SUMMARY: '', ...extra };
      for (const [k, input] of Object.entries(steps[1].env)) env[k] = over[input] ?? inputs[input];
      return spawnSync(bashExe(), ['-c', steps[1].run], { encoding: 'utf8', env, timeout: 60_000 });
    };
    const ok = runStep({ command: `"${process.execPath}" "${fixture}"`, render: 'false' });
    assert.equal(ok.status, 0, ok.stdout + ok.stderr);
    assert.match(ok.stdout, /^::warning title=MCP App check%3A 1 of 1 tool\(s\) say neither/m);
    const strict = runStep({ command: `"${process.execPath}" "${fixture}"`, render: 'false', strict: 'true', args: '--verbose' });
    assert.equal(strict.status, 1, 'strict: the warning fails the step');
    assert.match(strict.stdout, /^::error title=MCP App check%3A 1 of 1 tool/m);
    // The sarif input: a file in SARIF 2.1.0 next to the annotations, written even when the step fails (so a
    // later step can upload it), a clear error for a name the check would not write as SARIF.
    const sarifFile = join(dir, 'out.sarif');
    const withSarif = runStep({ command: `"${process.execPath}" "${fixture}"`, render: 'false', strict: 'true', sarif: sarifFile });
    assert.equal(withSarif.status, 1);
    assert.match(withSarif.stdout, /^::error title=MCP App check%3A 1 of 1 tool/m, 'the annotations stay');
    const sarif = JSON.parse(readFileSync(sarifFile, 'utf8'));
    assert.equal(sarif.version, '2.1.0');
    assert.deepEqual(sarif.runs[0].results.map((x) => [x.ruleId, x.level]), [['tool-annotations', 'warning']]);
    const wrongName = runStep({ command: `"${process.execPath}" "${fixture}"`, render: 'false', sarif: join(dir, 'out.json') });
    assert.equal(wrongName.status, 2);
    assert.match(wrongName.stdout, /The sarif input must be a file name ending in \.sarif or \.sarif\.json/);
    assert.ok(!existsSync(join(dir, 'out.json')));
    const neither = runStep({ render: 'false' });
    assert.equal(neither.status, 2);
    assert.match(neither.stdout, /Give exactly one of the inputs command or url/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// With no `package`, the install step uses the check in the action's own repository: what GitHub
// downloads for `uses: <owner>/tripcanvas/tools/mcp-app-check@<sha>`. npm is a stub here that
// records how it was called (the real `npm ci` runs in `npm run check:app:package`); the wrapper
// the step writes then runs this repository's check through the action's run step.
test('the Action with no package runs the check from its own repository, with no npm package', async () => {
  const { parseAction } = await import('../../tools/mcp-app-check/build.mjs');
  const { CHECKER } = await import('../app-check/rules.mjs');
  const { inputs, steps } = parseAction(actionText());
  const dir = mkdtempSync(join(tmpdir(), 'mcp-app-check-action-repo-'));
  try {
    const stubs = join(dir, 'stubs');
    mkdirSync(stubs);
    const npmLog = join(dir, 'npm-calls');
    // Records its arguments and whether it ran at the repository root (where package-lock.json is).
    writeFileSync(join(stubs, 'npm'), `#!/usr/bin/env bash\nwhere=elsewhere\nif [ -f package-lock.json ] && [ -f scripts/app-check.mjs ]; then where=repo-root; fi\necho "$where $*" >> "$NPM_LOG"\n`);
    chmodSync(join(stubs, 'npm'), 0o755);
    const githubEnv = join(dir, 'github-env');
    const install = (actionPath, over = {}) => {
      writeFileSync(githubEnv, '');
      const env = {
        ...process.env,
        PATH: [stubs, dirname(process.execPath), process.env.PATH].join(delimiter),
        NPM_LOG: npmLog,
        RUNNER_TEMP: join(dir, 'runner-temp'),
        GITHUB_ENV: githubEnv,
        GITHUB_ACTION_PATH: actionPath,
      };
      mkdirSync(env.RUNNER_TEMP, { recursive: true });
      for (const [k, input] of Object.entries(steps[0].env)) env[k] = over[input] ?? inputs[input];
      return spawnSync(bashExe(), ['-c', steps[0].run], { encoding: 'utf8', env, timeout: 60_000 });
    };
    const actionDir = fileURLToPath(new URL('../../tools/mcp-app-check/', import.meta.url));
    const r = install(actionDir, { render: 'true' });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const calls = readFileSync(npmLog, 'utf8').trim().split('\n');
    assert.equal(calls.length, 1, `one npm call: ${calls.join(' | ')}`);
    assert.match(calls[0], /^repo-root ci --ignore-scripts\b/, 'npm ci at the repository root, no install scripts');
    const exported = /^MCP_APP_CHECK_BIN=(.+)$/m.exec(readFileSync(githubEnv, 'utf8'));
    assert.ok(exported, 'the step exports MCP_APP_CHECK_BIN');
    const bin = exported[1].trim();
    assert.ok(existsSync(bin), 'the wrapper exists');

    // The run step with that wrapper: this repository's check, on a fixture App.
    const fixture = fileURLToPath(new URL('./fixtures/app-check-server.mjs', import.meta.url));
    const env = { ...process.env, PATH: [dirname(process.execPath), process.env.PATH].join(delimiter), MCP_APP_CHECK_BIN: bin, APP_CHECK_FIXTURE: 'warn', GITHUB_STEP_SUMMARY: '' };
    for (const [k, input] of Object.entries(steps[1].env)) env[k] = { command: `"${process.execPath}" "${fixture}"`, render: 'false' }[input] ?? inputs[input];
    const run = spawnSync(bashExe(), ['-c', steps[1].run], { encoding: 'utf8', env, timeout: 60_000 });
    assert.equal(run.status, 0, run.stdout + run.stderr);
    assert.match(run.stdout, /^::warning title=MCP App check%3A 1 of 1 tool\(s\) say neither/m);
    const version = spawnSync(bashExe(), [bin, '--version'], { encoding: 'utf8', env, timeout: 20_000 });
    assert.equal(version.stdout.trim(), CHECKER.version, version.stderr);

    // An action.yml copied out of its repository has no check next to it: a clear error, no npm.
    rmSync(npmLog, { force: true });
    const lone = join(dir, 'lone', 'a', 'b');
    mkdirSync(lone, { recursive: true });
    const away = install(lone);
    assert.equal(away.status, 2, away.stdout + away.stderr);
    assert.match(away.stdout, /^::error title=mcp-app-check::No check next to this action/m);
    assert.ok(!existsSync(npmLog), 'npm was not called');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// The README's copy-paste workflows (tools/mcp-app-check/README.md, "In GitHub Actions"): a
// stranger pastes them as they are, so each `uses:` of the action is pinned to a full 40-character
// SHA (GitHub Actions takes no short hash, and no branch for a pinned workflow), and every input
// under `with:`, set or commented out, is one action.yml declares.
test('the README workflows pin the action to a full SHA and use only declared inputs', async () => {
  const { parseAction } = await import('../../tools/mcp-app-check/build.mjs');
  const { inputs } = parseAction(actionText());
  const readme = readFileSync(fileURLToPath(new URL('../../tools/mcp-app-check/README.md', import.meta.url)), 'utf8').replace(/\r\n/g, '\n');
  const section = readme.slice(readme.indexOf('## In GitHub Actions'), readme.indexOf('\n## ', readme.indexOf('## In GitHub Actions') + 1));
  const blocks = [...section.matchAll(/```yaml\n([\s\S]*?)```/g)].map((m) => m[1]);
  assert.ok(blocks.length >= 2, 'a Node.js and a Python workflow');
  assert.ok(blocks.some((b) => /setup-python/.test(b) && /command: python /.test(b)), 'the Python workflow');
  for (const block of blocks) {
    const uses = [...block.matchAll(/uses: (\S*mcp-app-check)@(\S+)/g)];
    assert.equal(uses.length, 1, block);
    assert.equal(uses[0][1], 'baytechgenai-max/tripcanvas/tools/mcp-app-check');
    assert.match(uses[0][2], /^[0-9a-f]{40}$/, 'pinned to a full commit SHA');
    const withBlock = block.slice(block.indexOf('with:', uses[0].index));
    const keys = [...withBlock.matchAll(/^ {10}#? ?([a-z][\w-]*):/gm)].map((m) => m[1]);
    assert.ok(keys.includes('command') && keys.includes('strict'), keys.join());
    for (const k of keys) assert.ok(k in inputs, `with: ${k} is an input of action.yml`);
  }
});
