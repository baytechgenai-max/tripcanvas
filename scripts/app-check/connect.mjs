// Why a server could not be checked, said plainly: the first thing a new user meets when the path
// is wrong, the server was not built, or it needs an environment variable. A stdio server: did the
// command start at all (not found), or did it start and exit (with which code or signal), and what
// were the last lines it wrote to stderr. An HTTP server: connection refused, a timeout, or the
// HTTP status it answered. The caller keeps the exit code (2: the check could not run).

/** How many lines of the server's stderr the explanation shows (more with --verbose). */
export const STDERR_LINES = 20;
export const STDERR_LINES_VERBOSE = 100;

/** How long to wait, after the connection failed, for the server to exit and its stderr to end. */
const SETTLE_MS = 2000;

/**
 * How long the check waits for the answer to initialize, by default. A local server answers in well
 * under a second (a built Node server: about 0.2 s, measured); the slow real case is a first `npx -y` or `uvx` run
 * that downloads the package first, which takes seconds to tens of seconds. 30 s covers that and
 * halves the SDK's own 60 s; --connect-timeout <seconds> changes it.
 */
export const CONNECT_TIMEOUT_S = 30;

/** After this long without an answer, one line on stderr says the check is still waiting, and why that may be. */
export const NOTICE_MS = 5000;

/** How many lines of stdout that are not JSON-RPC are kept as examples. */
const NOISE_EXAMPLES = 3;

/**
 * Watches a stdio transport (the SDK's StdioClientTransport, before connect): keeps the end of the
 * server's stderr, the child process once it is spawned, a spawn error, and the lines it wrote to
 * stdout that are not JSON-RPC. The child is read from the transport's own field (the SDK does not
 * pass the exit code on); without it the explanation says the exit code is unknown rather than
 * guessing. The SDK skips stdout lines that are not JSON without a word, so a server that logs to
 * stdout (the commonest first-run mistake) looked like a server that never answered; the watch
 * reads the same stream alongside the SDK and counts them.
 */
export function watchServer(transport) {
  const w = { tail: '', child: undefined, spawnError: undefined, stderrDone: Promise.resolve(), stdout: { count: 0, examples: [], partial: '' } };
  const stream = transport.stderr;
  if (stream) {
    // Always read it: a server that writes a lot to an unread pipe blocks.
    stream.on('data', (d) => {
      w.tail = (w.tail + d.toString()).slice(-64_000);
    });
    w.stderrDone = new Promise((resolve) => {
      stream.once('end', resolve);
      stream.once('close', resolve);
      stream.once('error', resolve);
    });
  }
  const start = transport.start.bind(transport);
  transport.start = async () => {
    try {
      await start();
    } catch (e) {
      w.spawnError = e;
      throw e;
    } finally {
      w.child ??= transport._process;
      // A second reader of the same stream: the SDK's own listener still gets every chunk.
      w.child?.stdout?.on('data', (d) => readStdout(w.stdout, d.toString()));
    }
  };
  return w;
}

/** True when a line of stdout is a JSON-RPC message (what the SDK reads); false for anything else. */
function isJsonRpc(line) {
  try {
    const m = JSON.parse(line);
    return !!m && typeof m === 'object' && m.jsonrpc === '2.0';
  } catch {
    return false;
  }
}

/** Counts the complete stdout lines that are not JSON-RPC and keeps the first few. */
export function readStdout(out, text) {
  const lines = (out.partial + text).split('\n');
  out.partial = lines.pop() ?? '';
  // A server that never ends a line: count what came so far as one line rather than keep it all.
  if (out.partial.length > 64_000) {
    lines.push(out.partial);
    out.partial = '';
  }
  for (const raw of lines) {
    const line = raw.replace(/\r$/, '');
    if (!line.trim() || isJsonRpc(line)) continue;
    out.count++;
    if (out.examples.length < NOISE_EXAMPLES) out.examples.push(printable(line));
  }
  return out;
}

/** A line of the server's output made safe to quote on one line: no control characters, at most 120 characters. */
function printable(line) {
  const s = line.replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
  return s.length > 120 ? `${s.slice(0, 117)}...` : s;
}

/**
 * What the server wrote to stdout that a client cannot read, in one sentence, or '' when nothing:
 * lines that are not JSON-RPC (logs, a banner), or a JSON-RPC message without the newline that ends it.
 */
export function stdoutProblem(out) {
  if (!out) return '';
  const pending = out.partial?.trim() ? out.partial.replace(/\r$/, '') : '';
  const count = out.count + (pending && !isJsonRpc(pending) ? 1 : 0);
  const examples = [...out.examples];
  if (pending && !isJsonRpc(pending) && examples.length < NOISE_EXAMPLES) examples.push(printable(pending));
  if (count) {
    const first = examples.map((x) => JSON.stringify(x)).join(', ');
    return `It wrote ${count} line${count === 1 ? '' : 's'} to stdout that ${count === 1 ? 'is' : 'are'} not JSON-RPC (${count > examples.length ? 'the first: ' : ''}${first}). A stdio MCP server writes only JSON-RPC to stdout; send logs to stderr.`;
  }
  if (pending) return 'It wrote a JSON-RPC message to stdout without the newline that ends each message.';
  return '';
}

/**
 * The line printed on stderr while the check is still waiting for the answer to initialize: what it
 * waits for, when it gives up, and, for a stdio server, what it has seen on stdout so far.
 */
export function waitingLine({ timeoutMs, watch, url } = {}) {
  const limit = `gives up after ${formatSeconds(timeoutMs)}; --connect-timeout <seconds> to change`;
  if (url) {
    let where = url;
    try {
      where = new URL(url).host;
    } catch {}
    return `Still waiting for ${where} to answer initialize (${limit}).`;
  }
  const problem = stdoutProblem(watch?.stdout);
  return `Still waiting for the server to answer initialize (${limit}). ${problem || 'A stdio MCP server writes only JSON-RPC to stdout.'}`;
}

/** Seconds as people write them: "30 s", "0.5 s". */
export function formatSeconds(ms) {
  return `${Number((ms / 1000).toFixed(1))} s`;
}

/**
 * Connects with a deadline and a word while waiting: after `noticeMs` (5 s, or half the timeout when
 * that is shorter) without an answer, `notify` gets the waiting line once; after `timeoutMs` the
 * returned promise rejects with code 'connect-timeout'. The SDK's own request timeout is set to the
 * value (plus a second, so this deadline is the one that fires), so nothing keeps waiting behind it.
 */
export async function connectWithin(client, transport, { timeoutMs, watch, url, notify, noticeMs = NOTICE_MS, connectOptions = {} } = {}) {
  let notice;
  let deadline;
  const connecting = client.connect(transport, { ...connectOptions, timeout: timeoutMs + 1000 });
  try {
    await Promise.race([
      connecting,
      new Promise((_, reject) => {
        notice = setTimeout(() => notify?.(waitingLine({ timeoutMs, watch, url })), Math.min(noticeMs, timeoutMs / 2));
        deadline = setTimeout(() => reject(Object.assign(new Error(`no answer to initialize within ${formatSeconds(timeoutMs)}`), { code: 'connect-timeout', timeoutMs })), timeoutMs);
      }),
    ]);
  } finally {
    clearTimeout(notice);
    clearTimeout(deadline);
    // Lost the race: its own rejection (once the transport is closed) is expected.
    connecting.catch(() => {});
  }
}

const wait = (promise, ms) => Promise.race([promise, new Promise((resolve) => setTimeout(resolve, ms).unref?.())]);

/** The command as the user would type it, quoted where a shell would need it. */
export function commandLine(command, args = []) {
  return [command, ...args].map((a) => (/^[\w@%+=:,./\\-]+$/.test(String(a)) ? String(a) : JSON.stringify(String(a)))).join(' ');
}

/** The last `n` non-empty lines of a text, and how many there were. */
export function lastLines(text, n) {
  const lines = String(text ?? '').replace(/\r\n/g, '\n').split('\n').map((l) => l.trimEnd()).filter((l) => l.trim());
  return { lines: lines.slice(-n), total: lines.length };
}

/** A hint from the server's own words, when they name a common first-run mistake. */
function stderrHint(text) {
  if (/Cannot find module|ERR_MODULE_NOT_FOUND|MODULE_NOT_FOUND|can't open file|No such file or directory/i.test(text)) {
    return 'A file it needs is missing: check the path in the command, or build the server first (for example `npm run build`).';
  }
  if (/EADDRINUSE/.test(text)) return 'Its port is taken: a stdio server should not listen on a port; is this the HTTP entry point?';
  return '';
}

/**
 * The explanation of a stdio server that could not be connected to: a headline (after "Could not
 * connect: ") and indented lines, ending with the command to run on its own.
 */
export async function explainStdio(e, w, { command, args = [], verbose = false, timeoutMs } = {}) {
  const cmd = commandLine(command, args);
  const out = [];
  const spawnError = w?.spawnError ?? (e?.syscall?.startsWith?.('spawn') ? e : undefined);
  if (spawnError) {
    const code = spawnError.code;
    if (code === 'ENOENT') out.push(`the command could not start: "${command}" was not found (ENOENT). Check the spelling, that it is installed, and that it is on PATH.`);
    else if (code === 'EACCES') out.push(`the command could not start: "${command}" is not executable (EACCES).`);
    else out.push(`the command could not start: ${spawnError.message ?? spawnError}${code ? ` (${code})` : ''}.`);
    out.push(`  Command: ${cmd}`);
    return out.join('\n');
  }
  const child = w?.child;
  // No answer in time: the server is still running, so there is no exit and no end of stderr to wait for.
  const timedOut = e?.code === 'connect-timeout' || e?.code === 'REQUEST_TIMEOUT';
  if (!timedOut && child && child.exitCode === null && child.signalCode === null) {
    // "Connection closed" arrives on the pipes' close, which is the exit; give it a moment either way.
    await wait(new Promise((resolve) => child.once('exit', resolve)), SETTLE_MS);
  }
  if (!timedOut) await wait(w?.stderrDone ?? Promise.resolve(), SETTLE_MS);
  const exited = child && (child.exitCode !== null || child.signalCode !== null);
  const why = e?.message ?? String(e);
  // On Windows the command goes through cmd.exe, which reports a missing program as exit code 1
  // and "'x' is not recognized as an internal or external command" instead of ENOENT.
  if (exited && child.exitCode === 1 && /is not recognized as an internal or external command/.test(w?.tail ?? '')) {
    out.push(`the command could not start: "${command}" was not found (ENOENT). Check the spelling, that it is installed, and that it is on PATH.`);
    out.push(`  Command: ${cmd}`);
    return out.join('\n');
  }
  if (exited) {
    const how = child.signalCode ? `killed by ${child.signalCode}` : `exit code ${child.exitCode}`;
    out.push(`the server started, then exited before it answered initialize (${how}).`);
    if (child.exitCode === 0) out.push('  A stdio MCP server has to keep running and answer JSON-RPC on stdin and stdout.');
  } else if (timedOut) {
    // No child yet: the SDK may still be probing for the 2026-07-28 revision on a sibling process it spawns itself.
    const limit = e?.timeoutMs ?? e?.data?.timeout ?? timeoutMs;
    out.push(`the server ${child ? 'started, but ' : ''}did not answer initialize${limit ? ` within ${formatSeconds(limit)}` : ''}.`);
  } else if (child) {
    out.push(`the server started, but the MCP handshake failed: ${why}`);
  } else {
    out.push(`the connection closed before the server answered initialize (${why}; exit code unknown).`);
  }
  const noise = stdoutProblem(w?.stdout);
  if (noise) out.push(`  ${noise}`);
  else if ((child && !exited) || timedOut) out.push('  A stdio MCP server writes only JSON-RPC to stdout; logs go to stderr.');
  out.push(`  Command: ${cmd}`);
  const { lines, total } = lastLines(w?.tail, verbose ? STDERR_LINES_VERBOSE : STDERR_LINES);
  if (lines.length) {
    out.push(`  Its stderr${total > lines.length ? ` (the last ${lines.length} of ${total} lines)` : ''}:`);
    for (const l of lines) out.push(`    | ${l}`);
  } else {
    out.push('  It wrote nothing to stderr.');
  }
  const hint = stderrHint(w?.tail ?? '');
  if (hint) out.push(`  ${hint}`);
  if (timedOut && !noise) out.push('  If it is only slow to start (a first npx or uvx run downloads the package), give it longer: --connect-timeout 120.');
  out.push(`  Run the command on its own to see its full output: ${cmd}`);
  return out.join('\n');
}

/** The error and its causes, outermost first. */
function chain(e) {
  const list = [];
  for (let x = e, i = 0; x && i < 8; i++) {
    list.push(x);
    x = x.cause ?? x.data?.cause;
  }
  return list;
}

const TIMEOUT_CODES = new Set(['ETIMEDOUT', 'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_HEADERS_TIMEOUT', 'UND_ERR_BODY_TIMEOUT', 'REQUEST_TIMEOUT']);

/** The explanation of a Streamable HTTP server that could not be connected to (after "Could not connect: "). */
export function explainHttp(e, url) {
  let where = url;
  try {
    const u = new URL(url);
    where = u.host;
  } catch {}
  const errors = chain(e);
  const codes = errors.map((x) => x?.code).filter(Boolean);
  const statusOf = (x) => x?.data?.status ?? (Number(String(x?.message ?? '').match(/\(HTTP (\d{3})\)/)?.[1]) || undefined);
  const withStatus = errors.find((x) => statusOf(x));
  const out = [];
  if (withStatus) {
    const status = statusOf(withStatus);
    const text = String(withStatus.data?.text ?? '').trim().replace(/\s+/g, ' ').slice(0, 200);
    out.push(`the server answered HTTP ${status}${withStatus.data?.statusText ? ` ${withStatus.data.statusText}` : ''} to the initialize request${text ? `: ${text}` : '.'}`);
    if (status === 404 || status === 405) out.push('  Check the path: the MCP endpoint is often /mcp.');
    else if (status === 401 || status === 403) out.push('  It wants credentials (an Authorization header).');
  } else if (codes.includes('connect-timeout')) {
    out.push(`${where} did not answer initialize within ${formatSeconds(errors.find((x) => x?.code === 'connect-timeout').timeoutMs)} (--connect-timeout <seconds> to wait longer).`);
  } else if (codes.includes('ECONNREFUSED')) {
    out.push(`connection refused at ${where}: nothing is listening there. Start the server first, and check the host and port.`);
  } else if (codes.some((c) => TIMEOUT_CODES.has(c)) || errors.some((x) => x?.name === 'TimeoutError')) {
    const c = codes.find((c) => TIMEOUT_CODES.has(c)) ?? 'TimeoutError';
    const what = c === 'UND_ERR_CONNECT_TIMEOUT' || c === 'ETIMEDOUT' ? 'connecting to' : 'waiting for an answer from';
    out.push(`timed out ${what} ${where} (${c}).`);
  } else if (codes.includes('ENOTFOUND') || codes.includes('EAI_AGAIN')) {
    out.push(`the host name in ${where} did not resolve (${codes.includes('ENOTFOUND') ? 'ENOTFOUND' : 'EAI_AGAIN'}).`);
  } else if (codes.includes('ECONNRESET') || codes.includes('UND_ERR_SOCKET')) {
    out.push(`${where} closed the connection before it answered (${codes.includes('ECONNRESET') ? 'ECONNRESET' : 'UND_ERR_SOCKET'}).`);
  } else {
    out.push(`${errors.map((x) => x?.message ?? String(x)).filter((m, i, all) => m && all.indexOf(m) === i).join(': ')}`);
  }
  out.push(`  URL: ${url}`);
  return out.join('\n');
}
