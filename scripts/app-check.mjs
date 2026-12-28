#!/usr/bin/env node
// Checks any MCP App (a tool with an in-chat UI), in any language or framework, against the habits
// of a well-built one: point it at the server's command or URL. No account, no host, no API key.
//
//   node scripts/app-check.mjs [options] -- <command> [args...]     a stdio server
//   node scripts/app-check.mjs [options] --url http://host:port/mcp    a Streamable HTTP server
//
// Options:
//   --render              also load the view in the official AppBridge in headless Chrome
//                         and draw every UI tool's result in it (one page load per tool)
//   --call <tool>=<json>  arguments for a tool (repeatable); others get arguments from their schema
//   --calls <file.json>   the same for several tools: { "<tool>": { ...arguments } }
//   --allow-destructive   also call tools that declare destructiveHint: true with generated
//                         arguments (by default they are called only when --call/--calls names them)
//   --format <f>          text (default), json, github (workflow annotations for GitHub Actions),
//                         junit (JUnit XML: one testcase per finding), or sarif (SARIF 2.1.0, for
//                         GitHub code scanning: scripts/app-check/sarif.mjs)
//   --output <file>, -o   also write the report to a file, its format from the extension: .sarif or
//                         .sarif.json (SARIF), .xml (JUnit), .json, .md (Markdown table), else --format
//   --json                the same as --format json: one JSON object, shape in tools/mcp-app-check/README.md
//   --verbose             print details for passing checks too
//   --strict              exit 1 on warnings as well as failures
//   --connect-timeout <s> how long to wait for the server to answer initialize (default 30 s);
//                         after 5 s a line on stderr says it is still waiting
//   --watch [paths]       run again whenever the server's files change (default: the folder of
//                         the server entry; else comma-separated paths, e.g. backend/dist,frontend/dist):
//                         a fresh server each run, the browser kept, and what changed since the
//                         last run (scripts/app-check/watch.mjs). Ctrl+C stops it all.
//   --help, --version     print the usage or the version and exit 0
//
// What it checks: the protocol half (scripts/app-check/checks.mjs: a UI tool, the view's MIME
// type, a self-contained view, size, descriptions, annotations, input limits, text plus
// structuredContent, oversized input refused) and, with --render, the view half
// (scripts/app-check/render.mjs: handshake, drawing each UI tool's result, an error result, network, console).
// Exit status: 0 when nothing failed, 1 when a check failed (or warned, with --strict), 2 when the
// check could not run (bad usage, no connection, no browser for --render, or an internal error);
// with --json that is an { error } object, never an empty stdout or a stack trace.
import { appendFileSync, lstatSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { protocolChecks } from './app-check/checks.mjs';
import { CONNECT_TIMEOUT_S, connectWithin, explainHttp, explainStdio, watchServer } from './app-check/connect.mjs';
import { EXIT, escapeData, escapeProperty, exitCodeFor, githubReport, jsonError, jsonReport, junitReport, neutralizeCommands, report, stepSummary } from './app-check/output.mjs';
import { CHECKER, summarize, uiUriOf } from './app-check/rules.mjs';
import { artifactFor, sarifError, sarifReport } from './app-check/sarif.mjs';
import { defaultWatchPaths, readWatchOption, reapProbeSiblings, serverEntry, stopProcessTree, watchLoop } from './app-check/watch.mjs';

export { report };

/**
 * Writes a report to the `--output` path. A symbolic link there is refused: `writeFileSync`
 * follows one, so a link planted at the report path (a shared checkout or CI workspace) would
 * write the report over its target outside the folder. An existing regular file is overwritten
 * as before.
 */
export function writeOutputFile(path, text) {
  let stat;
  try {
    stat = lstatSync(path);
  } catch (e) {
    if (e?.code !== 'ENOENT') throw e;
  }
  if (stat) {
    if (stat.isSymbolicLink()) throw new Error(`refusing to write the report through a symbolic link (${path})`);
    if (!stat.isFile()) throw new Error(`the output path is not a regular file (${path})`);
  }
  writeFileSync(path, text);
}

const FORMATS = ['text', 'json', 'github', 'junit', 'sarif'];

/** Set once a report or an error object is on stdout, so a late failure cannot print a second one. */
let answered = false;

/** The check could not run (usage, connect, browser, internal): said in the chosen format, exit 2. */
function giveUp(format, code, msg) {
  if (answered) return;
  answered = true;
  if (format === 'json') console.log(JSON.stringify(jsonError(code, msg), null, 2));
  else if (format === 'sarif') console.log(JSON.stringify(sarifError(code, msg), null, 2));
  else if (format === 'github') console.log(`::error title=${escapeProperty('MCP App check could not run')}::${escapeData(msg)}`);
  if (format !== 'json' || code === 'usage') {
    // In a GitHub log a raw message could start a workflow command (the server may have written it).
    console.error(format === 'github' ? neutralizeCommands(msg) : msg);
    if (code === 'usage') console.error(USAGE);
  }
  // exitCode, not exit(): on macOS a piped stdout is written asynchronously and exit() can cut it.
  process.exitCode = EXIT.usage;
}

const USAGE = 'Usage: node scripts/app-check.mjs [--render] [--call tool=json] [--format text|json|github|junit|sarif] [--output file] [--strict] [--connect-timeout s] [--watch [paths]] -- <command> [args...]\n' +
  '       node scripts/app-check.mjs [options] --url http://127.0.0.1:3001/mcp\n' +
  '       node scripts/app-check.mjs --help | --version';

/** `--help` / `-h` and `--version` / `-v` before `--` answer and exit 0, without connecting to anything. */
export function infoRequest(argv) {
  const own = argv.includes('--') ? argv.slice(0, argv.indexOf('--')) : argv;
  if (own.includes('--help') || own.includes('-h')) return 'help';
  if (own.includes('--version') || own.includes('-v')) return 'version';
  return undefined;
}

/** The --format asked for, read leniently so a usage error is still reported in that format. */
function formatOf(argv) {
  const own = argv.includes('--') ? argv.slice(0, argv.indexOf('--')) : argv;
  const i = own.lastIndexOf('--format');
  if (i >= 0 && FORMATS.includes(own[i + 1])) return own[i + 1];
  return own.includes('--json') ? 'json' : 'text';
}

export function parseArgs(argv) {
  const opts = { render: false, format: 'text', verbose: false, strict: false, allowDestructive: false, connectTimeoutMs: CONNECT_TIMEOUT_S * 1000, output: undefined, calls: {}, callSources: {}, url: undefined, command: undefined, args: [] };
  const dash = argv.indexOf('--');
  const own = dash >= 0 ? argv.slice(0, dash) : argv;
  if (dash >= 0) [opts.command, ...opts.args] = argv.slice(dash + 1);
  for (let i = 0; i < own.length; i++) {
    const a = own[i];
    if (a === '--render') opts.render = true;
    else if (a === '--json') opts.format = 'json';
    else if (a === '--format') {
      const f = own[++i];
      if (!FORMATS.includes(f)) throw new Error(`--format wants one of ${FORMATS.join(', ')}, got "${f ?? ''}"`);
      opts.format = f;
    }
    else if (a === '--output' || a === '-o') {
      opts.output = own[++i];
      if (!opts.output || opts.output.startsWith('-')) throw new Error(`${a} wants a file name`);
    }
    else if (a === '--verbose') opts.verbose = true;
    else if (a === '--strict') opts.strict = true;
    else if (a === '--allow-destructive') opts.allowDestructive = true;
    else if (a === '--url') {
      opts.url = own[++i];
      if (!opts.url || opts.url.startsWith('-')) throw new Error('--url wants an address, e.g. --url http://127.0.0.1:3001/mcp');
    }
    else if (a === '--watch') {
      const [paths, used] = readWatchOption(own[i + 1]);
      opts.watch = [...(opts.watch ?? []), ...paths];
      i += used;
    }
    else if (a === '--connect-timeout') {
      const v = own[++i];
      const n = Number(v);
      if (!v || !Number.isFinite(n) || n <= 0 || n > 3600) throw new Error(`--connect-timeout wants seconds (more than 0, up to 3600), got "${v ?? ''}"`);
      opts.connectTimeoutMs = n * 1000;
    }
    else if (a === '--calls') {
      const file = own[++i];
      if (!file || file.startsWith('-')) throw new Error('--calls wants a file name, e.g. --calls calls.json');
      let parsed;
      try {
        parsed = JSON.parse(readFileSync(file, 'utf8'));
      } catch (e) {
        const why =
          e.code === 'ENOENT' ? 'no such file'
          : e.code === 'EISDIR' ? 'is a folder, not a file'
          : e instanceof SyntaxError ? 'not valid JSON'
          : `cannot read (${e.code ?? e.message})`;
        throw new Error(`--calls ${file}: ${why}`);
      }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error(`--calls ${file}: want { "<tool>": { ...arguments } }`);
      Object.assign(opts.calls, parsed);
      for (const name of Object.keys(parsed)) opts.callSources[name] = `--calls ${file}`;
    }
    else if (a === '--call') {
      const spec = own[++i] ?? '';
      const eq = spec.indexOf('=');
      if (eq <= 0) throw new Error(`--call wants <tool>=<json>, got "${spec}"`);
      try {
        opts.calls[spec.slice(0, eq)] = JSON.parse(spec.slice(eq + 1));
        opts.callSources[spec.slice(0, eq)] = '--call';
      } catch {
        throw new Error(`--call ${spec.slice(0, eq)}: the arguments are not valid JSON`);
      }
    } else throw new Error(`unknown option ${a}`);
  }
  if (!opts.url === !opts.command) throw new Error('give either -- <command> [args...] or --url <url>, not both or neither');
  if (opts.watch) {
    if (opts.format !== 'text') throw new Error('--watch prints text: leave out --format / --json (--output still writes a file each run)');
    if (opts.url && !opts.watch.length) throw new Error('--watch with --url needs the paths to watch, e.g. --watch src,dist: the check does not start that server');
  }
  return opts;
}

async function connect(opts) {
  const { Client, StreamableHTTPClientTransport } = await import('@modelcontextprotocol/client');
  const client = new Client({ name: CHECKER.name, version: CHECKER.version });
  // Still waiting after 5 s: one line on stderr (never stdout, which --json keeps for the one object).
  const waiting = { timeoutMs: opts.connectTimeoutMs, notify: (line) => console.error(line) };
  if (opts.url) {
    try {
      await connectWithin(client, new StreamableHTTPClientTransport(new URL(opts.url)), { ...waiting, url: opts.url });
    } catch (e) {
      await client.close().catch(() => {});
      throw Object.assign(new Error(explainHttp(e, opts.url)), { cause: e });
    }
    return client;
  }
  const { StdioClientTransport } = await import('@modelcontextprotocol/client/stdio');
  if (opts.watch) reapProbeSiblings(StdioClientTransport);
  const transport = new StdioClientTransport({ command: opts.command, args: opts.args, env: process.env, stderr: 'pipe' });
  // Keep the end of the server's stderr and how it exited: when it dies before answering, that is the reason.
  const watch = watchServer(transport);
  try {
    await connectWithin(client, transport, { ...waiting, watch });
  } catch (e) {
    const explained = await explainStdio(e, watch, { command: opts.command, args: opts.args, verbose: opts.verbose, timeoutMs: opts.connectTimeoutMs });
    // A server that never answered would not leave on a closed stdin either: the SDK's close waits 2 s, then signals.
    if (e?.code === 'connect-timeout') watch.child?.kill();
    await client.close().catch(() => {});
    await transport.close().catch(() => {});
    throw Object.assign(new Error(explained), { cause: e });
  }
  return client;
}

/**
 * --render: every UI tool that answered without an error gets its result drawn, with the
 * arguments it was called with (--call / --calls, or generated). The first gets every render
 * check; each other one a fresh load of its view in the same browser (render.mjs, `more`). A UI
 * tool whose call returned an error is listed as not drawn.
 */
export async function renderAll({ client, tools, views, results, verbose = false, browser }) {
  const called = tools.filter((t) => views.has(uiUriOf(t)) && results.has(t.name)).map((t) => ({ t, r: results.get(t.name) }));
  const ok = called.filter(({ r }) => !r.result.isError);
  if (!ok.length) return [{ id: 'view-init', level: 'skip', title: 'Render skipped: no UI tool answered without an error (pass --call)', detail: '', fix: '' }];
  const { renderChecks } = await import('./app-check/render.mjs');
  const [first, ...rest] = ok;
  const findings = await renderChecks({
    client, view: views.get(uiUriOf(first.t)), tool: first.t.name, args: first.r.args, result: first.r.result, verbose, browser,
    more: rest.map(({ t, r }) => ({ tool: t.name, view: views.get(uiUriOf(t)), args: r.args, result: r.result })),
  });
  for (const { t } of called.filter(({ r }) => r.result.isError)) {
    findings.push({ id: 'view-render', level: 'skip', title: `${t.name}'s result not drawn: its call returned an error`, detail: `pass --call ${t.name}=<json> with arguments it accepts`, fix: '' });
  }
  return findings;
}

async function main() {
  const argv = process.argv.slice(2);
  const info = infoRequest(argv);
  if (info === 'help') {
    console.log(`${USAGE}\n\nChecks an MCP App server (a tool with an in-chat UI): the protocol, and with --render the view in the\nofficial AppBridge in headless Chrome. Options: --render, --call tool=json, --calls file.json,\n--allow-destructive, --format text|json|github|junit|sarif (--json), --output file, --strict (warnings fail too), --verbose,\n--connect-timeout <seconds> (how long to wait for the answer to initialize; default ${CONNECT_TIMEOUT_S}),\n--watch [paths] (run again on every change; default: the server entry's folder; Ctrl+C stops).\nExit: 0 nothing failed, 1 a check failed, 2 the check could not run.`);
    return;
  }
  if (info === 'version') {
    console.log(CHECKER.version);
    return;
  }
  const format = formatOf(argv);
  let opts;
  try {
    opts = parseArgs(argv);
  } catch (e) {
    return giveUp(format, 'usage', e.message);
  }
  if (opts.watch) return watchMode(opts);
  let client;
  try {
    client = await connect(opts);
  } catch (e) {
    return giveUp(format, 'connect', `Could not connect: ${e?.message ?? e}`);
  }
  try {
    const r = await checkAll(opts, client);
    if (answered) return;
    answered = true;
    printReport(opts, r);
    process.exitCode = r.exitCode;
  } catch (e) {
    // No browser for --render, or something stopped the check (the server broke the protocol,
    // a bug here): the documented error, exit 2, never a stack trace instead of the report.
    giveUp(opts.format, e?.code === 'browser' ? 'browser' : 'internal', e?.code === 'browser' ? e.message : `The check stopped: ${e?.message ?? e}`);
  } finally {
    await client.close().catch(() => {});
  }
}

/** Every check on a connected client: { findings, server, target, seconds, exitCode }. */
async function checkAll(opts, client, { browser } = {}) {
  const t0 = performance.now();
  const server = client.getServerVersion?.() ?? null;
  const { findings, tools, views, results, coverage } = await protocolChecks(client, { calls: opts.calls, callSources: opts.callSources, allowDestructive: opts.allowDestructive });
  if (opts.render) findings.push(...(await renderAll({ client, tools, views, results, verbose: opts.verbose, browser })));
  const seconds = Number(((performance.now() - t0) / 1000).toFixed(1));
  const target = opts.url ? { url: opts.url } : { command: opts.command, args: opts.args };
  return { findings, server, target, seconds, coverage, exitCode: exitCodeFor(summarize(findings), opts.strict) };
}

/** The format of an --output file, from its extension: .sarif or .sarif.json, .xml (JUnit), .json, .md; else the --format given. */
export function outputFormat(file, fallback = 'text') {
  if (/\.sarif(\.json)?$/i.test(String(file))) return 'sarif';
  const ext = String(file).toLowerCase().match(/\.([a-z]+)$/)?.[1];
  return { xml: 'junit', json: 'json', md: 'markdown', txt: 'text' }[ext] ?? (fallback === 'github' ? 'text' : fallback);
}

/** The report in --format, and the --output file. `note` is added to the text title (--watch). */
function printReport(opts, { findings, server, target, seconds, coverage }, { note = '' } = {}) {
  const exitCode = exitCodeFor(summarize(findings), opts.strict);
  const formatted = (format) => {
    if (format === 'json') return JSON.stringify(jsonReport({ target, server, options: opts, findings, seconds, coverage, exitCode }), null, 2);
    if (format === 'junit') return junitReport({ findings, server, target, strict: opts.strict, seconds, coverage });
    if (format === 'sarif') return JSON.stringify(sarifReport({ findings, server, target, strict: opts.strict, seconds, coverage, exitCode, artifact: artifactFor({ args: [opts.command, ...opts.args].filter(Boolean) }) }), null, 2);
    if (format === 'markdown') return stepSummary({ findings, server, target, strict: opts.strict, seconds, coverage });
    return `${report(findings, { ...opts, coverage })}\n${seconds} s`;
  };
  // --output: the file's format follows its extension (else --format); the terminal keeps --format.
  const fileFormat = opts.output && outputFormat(opts.output, opts.format);
  if (opts.output) writeOutputFile(opts.output, `${formatted(fileFormat)}\n`);
  if (['json', 'junit', 'sarif'].includes(opts.format) && !(opts.output && fileFormat === opts.format)) {
    console.log(formatted(opts.format));
  } else if (opts.format === 'github') {
    console.log(githubReport(findings, { strict: opts.strict, verbose: opts.verbose, coverage }));
    console.log(`${seconds} s`);
    if (process.env.GITHUB_STEP_SUMMARY) {
      try {
        appendFileSync(process.env.GITHUB_STEP_SUMMARY, stepSummary({ findings, server, target, strict: opts.strict, seconds, coverage }));
      } catch (e) {
        console.error(`Could not write the step summary: ${e?.message ?? e}`);
      }
    }
  } else {
    const extras = [opts.render && 'with --render', note].filter(Boolean).join(', ');
    console.log(`MCP App check: ${server ? `${server.name} ${server.version ?? ''}`.trim() : opts.url ?? opts.command}${extras ? ` (${extras})` : ''}\n`);
    console.log(report(findings, { ...opts, coverage }));
    console.log(`${seconds} s`);
  }
  if (opts.output) console.error(`${fileFormat} report written to ${opts.output}`);
}

/** Set while --watch runs: a late error from one run's server must not end the watching. */
let watching = false;

/**
 * --watch: the check again after every change (scripts/app-check/watch.mjs), each run on a fresh
 * server that is stopped with everything it started before the report's diff is printed; under
 * --render one headless Chrome serves every run. Ends on Ctrl+C with exit 0.
 */
async function watchMode(opts) {
  watching = true;
  const entry = opts.command ? serverEntry(opts) : undefined;
  const paths = opts.watch.length ? opts.watch : defaultWatchPaths(opts);
  let browser;
  let browserRun = 0;
  let current;
  const stopServer = (client) => stopProcessTree(client.transport?._process, { close: () => client.close() });
  const runOnce = async ({ run }) => {
    let client;
    try {
      client = await connect(opts);
    } catch (e) {
      console.log(`Could not connect: ${e?.message ?? e}`);
      return undefined;
    }
    current = client;
    try {
      let note = '';
      if (opts.render) {
        if (browser?.isConnected()) note = `browser kept from run ${browserRun}`;
        else {
          const { launchBrowser } = await import('./app-check/render.mjs');
          browser = await launchBrowser({ handleSIGINT: false });
          browserRun = run;
        }
      }
      const r = await checkAll(opts, client, { browser });
      await stopServer(client);
      printReport(opts, r, { note });
      return r.findings;
    } catch (e) {
      await stopServer(client);
      console.log(e?.code === 'browser' ? e.message : `The check stopped: ${e?.message ?? e}`);
      return undefined;
    } finally {
      current = undefined;
    }
  };
  try {
    await watchLoop({
      paths,
      entry,
      ignore: opts.output ? [opts.output] : [],
      runOnce,
      stop: async () => {
        if (current) await stopServer(current);
        await browser?.close().catch(() => {});
      },
    });
  } catch (e) {
    return giveUp(opts.format, 'usage', e?.message ?? String(e));
  }
  // Leave once stdout is written: nothing of the server or the browser is left to wait for.
  process.stdout.write('', () => process.exit(0));
}

/** Last resort for failures outside main's own try (a transport error thrown later, say). */
function onUncaught(e) {
  const format = formatOf(process.argv.slice(2));
  if (watching) {
    console.error(`MCP App check: ${e?.message ?? e} (still watching)`);
    return;
  }
  if (answered) {
    console.error(`MCP App check: after the report: ${format === 'github' ? neutralizeCommands(String(e?.message ?? e)) : e?.message ?? e}`);
    return;
  }
  giveUp(format, 'internal', `The check stopped: ${e?.message ?? e}`);
  // The server or the browser may hold the event loop open: leave once stdout is written.
  process.stdout.write('', () => process.exit(EXIT.usage));
}

/** Runs the check on process.argv, as `node scripts/app-check.mjs` does (scripts/cli.mjs calls it too). */
export async function run() {
  process.on('uncaughtException', onUncaught);
  process.on('unhandledRejection', onUncaught);
  await main();
}

// Node resolves the main module through symlinks (on macOS /tmp is /private/tmp); argv[1] does not.
if (process.argv[1] && realpathSync(resolve(process.argv[1])) === fileURLToPath(import.meta.url)) await run();
