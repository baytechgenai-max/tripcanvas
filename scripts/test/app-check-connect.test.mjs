// The first run: a server that cannot be checked says why. Before round 6 every start failure
// printed only "Could not connect: Connection closed" (a wrong path, a server not built, a server
// that wrote its reason to stderr and exited). Each case here runs the CLI the way a user does.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createServer as createTcpServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { commandLine, explainHttp, explainStdio, lastLines } from '../app-check/connect.mjs';

const CLI = fileURLToPath(new URL('../app-check.mjs', import.meta.url));
const dir = mkdtempSync(join(tmpdir(), 'app-check-connect-'));
after(() => rmSync(dir, { recursive: true, force: true }));

function server(name, code) {
  const file = join(dir, name);
  writeFileSync(file, code);
  return file;
}

/** Runs the CLI; resolves with { status, stdout, stderr }. */
function check(args, { timeout = 30_000 } = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(process.execPath, [CLI, ...args], { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    p.stdout.on('data', (d) => (stdout += d));
    p.stderr.on('data', (d) => (stderr += d));
    const timer = setTimeout(() => {
      p.kill();
      reject(new Error(`the check did not finish in ${timeout} ms: ${stderr}`));
    }, timeout);
    p.on('close', (status) => {
      clearTimeout(timer);
      resolve({ status, stdout, stderr });
    });
  });
}

test('a wrong path: the server started and exited, its stderr, a build hint, and the command to run alone', async () => {
  const missing = join(dir, 'path', 'to', 'your', 'server.js');
  const r = await check(['--verbose', '--', process.execPath, missing]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /^Could not connect: the server started, then exited before it answered initialize \(exit code 1\)\./);
  assert.match(r.stderr, /\| .*Cannot find module/);
  assert.match(r.stderr, /check the path in the command, or build the server first/);
  assert.match(r.stderr, /Run the command on its own to see its full output: .*server\.js/);
  assert.doesNotMatch(r.stderr, /^Could not connect: Connection closed$/m);
});

test('a server that writes its reason to stderr and exits: the exit code and the last 20 lines', async () => {
  const lines = Array.from({ length: 25 }, (_, i) => `log line ${i + 1}`);
  const boom = server('boom.mjs', `process.stderr.write(${JSON.stringify(`${lines.join('\n')}\nboom: missing API_KEY\n`)}); process.exit(3);`);
  const r = await check(['--', process.execPath, boom]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /exited before it answered initialize \(exit code 3\)/);
  assert.match(r.stderr, /Its stderr \(the last 20 of 26 lines\):/);
  assert.match(r.stderr, /\| boom: missing API_KEY/);
  assert.match(r.stderr, /\| log line 7\n/);
  assert.doesNotMatch(r.stderr, /\| log line 6\n/);
  assert.match(r.stderr, /Run the command on its own/);
  // --json carries the same explanation in error.message, still exit 2.
  const j = await check(['--json', '--', process.execPath, boom]);
  assert.equal(j.status, 2);
  const out = JSON.parse(j.stdout);
  assert.equal(out.error.code, 'connect');
  assert.match(out.error.message, /exit code 3[\s\S]*boom: missing API_KEY/);
});

test('a command that does not exist: could not start (ENOENT), not "started and exited"', async () => {
  const r = await check(['--', 'mcp-app-check-no-such-command-xyz']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /^Could not connect: the command could not start: "mcp-app-check-no-such-command-xyz" was not found \(ENOENT\)/);
  assert.doesNotMatch(r.stderr, /exited/);
});

test('a server that exits 0 without answering: says a stdio server must keep running', async () => {
  const quiet = server('quiet.mjs', 'process.exit(0);');
  const r = await check(['--', process.execPath, quiet]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /\(exit code 0\)/);
  assert.match(r.stderr, /has to keep running/);
  assert.match(r.stderr, /It wrote nothing to stderr\./);
});

test('a server killed by a signal: the signal', { skip: process.platform === 'win32' && 'no POSIX signals on Windows' }, async () => {
  const killed = server('killed.mjs', "process.stderr.write('about to die\\n'); setTimeout(() => process.kill(process.pid, 'SIGTERM'), 50);");
  const r = await check(['--', process.execPath, killed]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /\(killed by SIGTERM\)/);
  assert.match(r.stderr, /\| about to die/);
});

async function freePort() {
  const s = createTcpServer();
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  const { port } = s.address();
  await new Promise((r) => s.close(r));
  return port;
}

test('--url with nothing listening: connection refused', async () => {
  const port = await freePort();
  const r = await check(['--url', `http://127.0.0.1:${port}/mcp`]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, new RegExp(`^Could not connect: connection refused at 127\\.0\\.0\\.1:${port}`));
});

test('--url that answers an HTTP error: the status', async () => {
  const http = createServer((req, res) => res.writeHead(req.url === '/private' ? 401 : 404, { 'Content-Type': 'text/plain' }).end('not here'));
  await new Promise((r) => http.listen(0, '127.0.0.1', r));
  try {
    const base = `http://127.0.0.1:${http.address().port}`;
    const r = await check(['--url', `${base}/nope`]);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /^Could not connect: the server answered HTTP 404 Not Found to the initialize request: not here/);
    assert.match(r.stderr, /often \/mcp/);
    const auth = await check(['--url', `${base}/private`]);
    assert.equal(auth.status, 2);
    assert.match(auth.stderr, /HTTP 401[\s\S]*credentials/);
  } finally {
    http.close();
  }
});

test('explainHttp: timeouts, unknown hosts and other failures are named', () => {
  const undici = (code) => Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error('x'), { code }) });
  assert.match(explainHttp(undici('UND_ERR_CONNECT_TIMEOUT'), 'http://10.0.0.1/mcp'), /^timed out connecting to 10\.0\.0\.1 \(UND_ERR_CONNECT_TIMEOUT\)/);
  assert.match(explainHttp(Object.assign(new Error('Request timed out'), { code: 'REQUEST_TIMEOUT' }), 'http://h:1/mcp'), /^timed out waiting for an answer from h:1/);
  assert.match(explainHttp(undici('ENOTFOUND'), 'http://nope.invalid/mcp'), /did not resolve \(ENOTFOUND\)/);
  assert.match(explainHttp(new Error('Error POSTing to endpoint (HTTP 502): bad gateway'), 'http://h/mcp'), /^the server answered HTTP 502/);
  assert.match(explainHttp(new Error('something else'), 'http://h/mcp'), /^something else\n {2}URL: http:\/\/h\/mcp$/);
});

test('lastLines and commandLine', () => {
  assert.deepEqual(lastLines('a\n\nb\r\nc\n', 2), { lines: ['b', 'c'], total: 3 });
  assert.equal(commandLine('node', ['dist/server.js', '--port', '3001']), 'node dist/server.js --port 3001');
  assert.equal(commandLine('node', ['my server.js']), 'node "my server.js"');
});

test('explainStdio: cmd.exe\'s "not recognized" (exit code 1) on Windows is reported as not found', async () => {
  const child = { exitCode: 1, signalCode: null, once() {} };
  const tail = "'\"no-such-server\"' is not recognized as an internal or external command,\noperable program or batch file.\n";
  const text = await explainStdio(new Error('Connection closed'), { child, tail, stderrDone: Promise.resolve() }, { command: 'no-such-server' });
  assert.match(text, /^the command could not start: "no-such-server" was not found \(ENOENT\)/);
  const other = await explainStdio(new Error('Connection closed'), { child, tail: 'boom\n', stderrDone: Promise.resolve() }, { command: 'srv' });
  assert.match(other, /exited before it answered initialize \(exit code 1\)/);
});
