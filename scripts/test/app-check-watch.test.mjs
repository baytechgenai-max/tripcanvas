// `npm run check:app -- --watch` (scripts/app-check/watch.mjs): the parts offline (options, the server entry, the diff), then the
// developer loop end to end: the CLI watches a fixture server, the test edits the server's file so
// it warns and then fixes it, and reads what the CLI prints. Every wait is on the CLI's own output
// or exit, never a fixed sleep. The fixture server starts a helper process of its own, as servers
// under `npm` or a Python launcher do; no process of either may outlive its run.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { parseArgs } from '../app-check.mjs';
import { defaultWatchPaths, diffFindings, formatDiff, isAlive, readWatchOption, serverEntry } from '../app-check/watch.mjs';

const CLI = fileURLToPath(new URL('../app-check.mjs', import.meta.url));

test('--watch takes comma-separated paths, or none before another option or at the end', () => {
  assert.deepEqual(readWatchOption(undefined), [[], 0]);
  assert.deepEqual(readWatchOption('--render'), [[], 0]);
  assert.deepEqual(readWatchOption('dist, view/dist'), [['dist', 'view/dist'], 1]);
  assert.deepEqual(parseArgs(['--watch', '--', 'node', 'x.js']).watch, []);
  assert.deepEqual(parseArgs(['--watch', 'backend/dist,frontend/dist', '--', 'node', 'x.js']).watch, ['backend/dist', 'frontend/dist']);
  assert.deepEqual(parseArgs(['--watch', 'a,b', '--render', '--', 'node', 'x.js']).watch, ['a', 'b']);
  assert.equal(parseArgs(['--render', '--', 'node', 'x.js']).watch, undefined);
  assert.throws(() => parseArgs(['--watch', '--json', '--', 'node', 'x.js']), /--watch prints text/);
  assert.throws(() => parseArgs(['--watch', '--url', 'http://127.0.0.1:1/mcp']), /needs the paths to watch/);
  assert.deepEqual(parseArgs(['--watch', 'src', '--url', 'http://127.0.0.1:1/mcp']).watch, ['src']);
});

test('by default --watch watches the folder of the server entry, else the current folder', () => {
  const dir = mkdtempSync(join(tmpdir(), 'mcp-app-check-watch-'));
  try {
    writeFileSync(join(dir, 'index.js'), '');
    assert.equal(serverEntry({ command: 'node', args: ['--enable-source-maps', 'index.js'] }, dir), join(dir, 'index.js'));
    assert.deepEqual(defaultWatchPaths({ command: 'node', args: ['index.js', '--stdio'] }, dir), [dir]);
    assert.deepEqual(defaultWatchPaths({ command: 'uvx', args: ['some-server'] }, dir), [dir]);
    assert.equal(serverEntry({ command: 'uvx', args: ['some-server'] }, dir), undefined);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the diff: new problems, a level change, fixed ones, and the count that stayed; timings do not count', () => {
  const f = (id, level, title) => ({ id, level, title });
  const prev = [f('view-init', 'pass', 'The view loaded in 120 ms'), f('a', 'warn', 'A warns'), f('b', 'warn', 'B warns'), f('c', 'fail', '2 tool(s) fail')];
  const cur = [f('view-init', 'pass', 'The view loaded in 95 ms'), f('a', 'warn', 'A warns'), f('b', 'fail', 'B warns'), f('c', 'fail', '3 tool(s) fail'), f('d', 'warn', 'D is new')];
  const d = diffFindings(prev, cur);
  assert.deepEqual(d.added.map((x) => x.id), ['d']);
  assert.deepEqual(d.changed.map((x) => [x.id, x.was]), [['b', 'warn']]);
  assert.equal(d.unchanged, 2);
  assert.deepEqual(diffFindings(cur, prev).fixed.map((x) => x.id), ['d']);
  assert.equal(formatDiff(d, 4), ['Since run 4: 2 new, 0 fixed, 2 unchanged', '  + WARN  D is new', '  + FAIL  B warns (was a warning)'].join('\n'));
});

/** A fixture server in its own folder (imports by absolute URL); it records its pid and its helper's. */
function fixtureSource({ pids, annotated, view }) {
  const url = (s) => JSON.stringify(import.meta.resolve(s));
  return `import { appendFileSync, readFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { McpServer } from ${url('@modelcontextprotocol/server')};
import { serveStdio } from ${url('@modelcontextprotocol/server/stdio')};
import { registerAppResource, registerAppTool, RESOURCE_MIME_TYPE } from ${url('@modelcontextprotocol/ext-apps/server')};
import { z } from ${url('zod')};

// A helper of its own that would outlive the server (stdio not shared, not waited for).
const helper = spawn(process.execPath, ['-e', 'setInterval(() => {}, 60000)'], { stdio: 'ignore', windowsHide: true });
helper.unref();
appendFileSync(${JSON.stringify(pids)}, process.pid + '\\n' + helper.pid + '\\n');

const URI = 'ui://watch-fixture/view.html';
serveStdio(() => {
  const server = new McpServer({ name: 'watch-fixture', version: '1.0.0' });
  registerAppTool(server, 'show_word', {
    description: 'Shows a word in a card.',
    inputSchema: z.object({ word: z.string().max(20) }),
    ${annotated ? "annotations: { readOnlyHint: true }," : '// no annotations'}
    _meta: { ui: { resourceUri: URI } },
  }, async ({ word }) => ({ content: [{ type: 'text', text: 'The word is ' + word + '.' }], structuredContent: { word } }));
  registerAppResource(server, 'View', URI, {}, async () => ({
    contents: [{ uri: URI, mimeType: RESOURCE_MIME_TYPE, text: ${view ? `readFileSync(${JSON.stringify(view)}, 'utf8')` : "'<!doctype html><p>view</p>'"} }],
  }));
  return server;
});
`;
}

/**
 * The CLI watching a fixture server in a temporary folder: `runsDone(n)` waits until n runs have
 * ended (it printed "Watching ..." n times), `stop()` sends Ctrl+C and waits for the exit,
 * `leftRunning()` lists the servers and helpers still alive. Waits only on output and exit.
 */
function watching(extra = [], { view } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'mcp-app-check-watch-'));
  const app = join(dir, 'app');
  const server = join(app, 'server.mjs');
  const pids = join(dir, 'pids.txt');
  mkdirSync(app);
  writeFileSync(pids, '');
  writeFileSync(server, fixtureSource({ pids, annotated: true, view }));
  // Written before watching began: an event the file system reports late for it is no change.
  const past = new Date(Date.now() - 60_000);
  utimesSync(server, past, past);

  const cli = spawn(process.execPath, [CLI, ...extra, '--watch', '--', process.execPath, server], {
    cwd: dir,
    env: { ...process.env, GITHUB_STEP_SUMMARY: '' },
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });
  const h = { dir, server, pids, cli, out: '', err: '' };
  const waiters = [];
  const settle = () => {
    for (const w of [...waiters]) if (w.test()) waiters.splice(waiters.indexOf(w), 1), w.resolve();
  };
  cli.stdout.on('data', (d) => ((h.out += d), settle()));
  cli.stderr.on('data', (d) => (h.err += d));
  h.exited = new Promise((r) => cli.once('exit', (code, signal) => r({ code, signal })));
  h.runsDone = (n) =>
    Promise.race([
      new Promise((resolve) => {
        waiters.push({ test: () => (h.out.match(/^Watching .* for changes/gm) ?? []).length >= n, resolve });
        settle();
      }),
      h.exited.then((e) => Promise.reject(new Error(`the CLI exited (${JSON.stringify(e)}) before run ${n} ended:\n${h.out}\n${h.err}`))),
    ]);
  h.recorded = () => readFileSync(pids, 'utf8').split('\n').filter(Boolean).map(Number);
  h.leftRunning = () => h.recorded().filter(isAlive);
  h.runText = (n) => h.out.slice(h.out.indexOf(n === 1 ? 'MCP App check:' : `--- Run ${n}:`)).split(/^Watching /m)[0];
  // Ctrl+C (on Windows, where a test cannot send one, the IPC message the CLI also takes).
  h.stop = async () => {
    if (process.platform === 'win32') cli.send('mcp-app-check:stop');
    else cli.kill('SIGINT');
    return h.exited;
  };
  h.cleanup = () => {
    if (cli.exitCode === null) cli.kill('SIGKILL');
    for (const pid of h.recorded()) if (isAlive(pid)) process.kill(pid, 'SIGKILL');
    rmSync(dir, { recursive: true, force: true });
  };
  return h;
}

test('--watch: an edit that adds a warning, then its fix, one run each; no process outlives its run', { timeout: 120_000 }, async () => {
  const h = watching();
  try {
    await h.runsDone(1);
    assert.match(h.runText(1), / 0 warning\(s\), 0 failed/, h.out);
    assert.ok(h.recorded().length >= 2, 'the server and its helper started');
    assert.deepEqual(h.leftRunning(), [], 'run 1: the server and its helper are stopped before the next wait');

    // Two writes in a row, the first a broken half: one run, after the second.
    const broken = fixtureSource({ pids: h.pids, annotated: false });
    writeFileSync(h.server, broken.slice(0, broken.length / 2));
    writeFileSync(h.server, broken);
    await h.runsDone(2);
    const two = h.runText(2);
    assert.match(two, /^--- Run 2: app[\\/]server\.mjs changed ---$/m, h.out);
    assert.match(two, /Since run 1: 1 new, 0 fixed, 0 unchanged\n {2}\+ WARN {2}1 of 1 tool\(s\) say neither readOnlyHint nor destructiveHint/, h.out);
    assert.deepEqual(h.leftRunning(), [], 'run 2: nothing left running');

    writeFileSync(h.server, fixtureSource({ pids: h.pids, annotated: true }));
    await h.runsDone(3);
    assert.match(h.runText(3), /Since run 2: 0 new, 1 fixed, 0 unchanged\n {2}- fixed {2}1 of 1 tool\(s\) say neither readOnlyHint nor destructiveHint/, h.out);
    assert.deepEqual(h.leftRunning(), [], 'run 3: nothing left running');

    const { code } = await h.stop();
    assert.equal(code, 0, h.err);
    assert.doesNotMatch(h.out, /--- Run 4:/, 'exactly one run per change');
    assert.deepEqual(h.leftRunning(), [], 'after Ctrl+C: nothing left running');
  } finally {
    h.cleanup();
  }
});

// With --render, one browser for every run: the self-test (`npm run check:app:selftest`, needs Chrome)
// edits a view under --watch and expects "browser kept from run 1" and the warning fixed.
