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
 * Watches a stdio transport (the SDK's StdioClientTransport, before connect): keeps the end of the
 * server's stderr, the child process once it is spawned, and a spawn error. The child is read from
 * the transport's own field (the SDK does not pass the exit code on); without it the explanation
 * says the exit code is unknown rather than guessing.
 */
export function watchServer(transport) {
  const w = { tail: '', child: undefined, spawnError: undefined, stderrDone: Promise.resolve() };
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
    }
  };
  return w;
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
export async function explainStdio(e, w, { command, args = [], verbose = false } = {}) {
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
  if (child && child.exitCode === null && child.signalCode === null) {
    // "Connection closed" arrives on the pipes' close, which is the exit; give it a moment either way.
    await wait(new Promise((resolve) => child.once('exit', resolve)), SETTLE_MS);
  }
  await wait(w?.stderrDone ?? Promise.resolve(), SETTLE_MS);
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
  } else if (child) {
    out.push(`the server started, but the MCP handshake failed: ${why}`);
    out.push('  A stdio MCP server writes only JSON-RPC to stdout; logs go to stderr.');
  } else {
    out.push(`the connection closed before the server answered initialize (${why}; exit code unknown).`);
  }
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
