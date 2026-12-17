#!/usr/bin/env node
// Checks any MCP App (a tool with an in-chat UI), in any language or framework, against the habits
// of a well-built one: point it at the server's command or URL. No account, no host, no API key.
//
//   node scripts/app-check.mjs [options] -- <command> [args...]     a stdio server
//   node scripts/app-check.mjs [options] --url http://host:port/mcp    a Streamable HTTP server
//
// Options:
//   --render              also load the view in the official AppBridge in headless Chrome
//   --call <tool>=<json>  arguments for a tool (repeatable); others get arguments from their schema
//   --calls <file.json>   the same for several tools: { "<tool>": { ...arguments } }
//   --json                print the findings as JSON
//   --verbose             print details for passing checks too
//   --strict              exit 1 on warnings as well as failures
//
// What it checks: the protocol half (scripts/app-check/checks.mjs: a UI tool, the view's MIME
// type, a self-contained view, size, descriptions, annotations, input limits, text plus
// structuredContent, oversized input refused) and, with --render, the view half
// (scripts/app-check/render.mjs: handshake, drawing a result, an error result, network, console).
// Exit status: 0 when nothing failed, 1 when a check failed, 2 on bad usage or no connection.
import { readFileSync, realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { protocolChecks } from './app-check/checks.mjs';
import { summarize, uiUriOf } from './app-check/rules.mjs';

function usage(msg) {
  if (msg) console.error(msg);
  console.error('Usage: node scripts/app-check.mjs [--render] [--call tool=json] [--json] [--strict] -- <command> [args...]\n' +
    '       node scripts/app-check.mjs [options] --url http://127.0.0.1:3001/mcp');
  process.exit(2);
}

export function parseArgs(argv) {
  const opts = { render: false, json: false, verbose: false, strict: false, calls: {}, url: undefined, command: undefined, args: [] };
  const dash = argv.indexOf('--');
  const own = dash >= 0 ? argv.slice(0, dash) : argv;
  if (dash >= 0) [opts.command, ...opts.args] = argv.slice(dash + 1);
  for (let i = 0; i < own.length; i++) {
    const a = own[i];
    if (a === '--render') opts.render = true;
    else if (a === '--json') opts.json = true;
    else if (a === '--verbose') opts.verbose = true;
    else if (a === '--strict') opts.strict = true;
    else if (a === '--url') opts.url = own[++i];
    else if (a === '--calls') {
      const file = own[++i];
      let parsed;
      try {
        parsed = JSON.parse(readFileSync(file, 'utf8'));
      } catch (e) {
        throw new Error(`--calls ${file}: ${e.code === 'ENOENT' ? 'no such file' : 'not valid JSON'}`);
      }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error(`--calls ${file}: want { "<tool>": { ...arguments } }`);
      Object.assign(opts.calls, parsed);
    }
    else if (a === '--call') {
      const spec = own[++i] ?? '';
      const eq = spec.indexOf('=');
      if (eq <= 0) throw new Error(`--call wants <tool>=<json>, got "${spec}"`);
      try {
        opts.calls[spec.slice(0, eq)] = JSON.parse(spec.slice(eq + 1));
      } catch {
        throw new Error(`--call ${spec.slice(0, eq)}: the arguments are not valid JSON`);
      }
    } else throw new Error(`unknown option ${a}`);
  }
  if (!opts.url === !opts.command) throw new Error('give either -- <command> [args...] or --url <url>, not both or neither');
  return opts;
}

const MARK = { pass: 'PASS', warn: 'WARN', fail: 'FAIL', skip: 'SKIP' };

export function report(findings, { verbose = false } = {}) {
  const lines = [];
  for (const f of findings) {
    lines.push(`${MARK[f.level]}  ${f.title}`);
    if (f.detail && (verbose || f.level === 'warn' || f.level === 'fail')) lines.push(`      ${f.detail}`);
    if (f.fix) lines.push(`      fix: ${f.fix}`);
  }
  const s = summarize(findings);
  lines.push('', `${s.pass} passed, ${s.warn} warning(s), ${s.fail} failed${s.skip ? `, ${s.skip} skipped` : ''}`);
  return lines.join('\n');
}

async function connect(opts) {
  const { Client, StreamableHTTPClientTransport } = await import('@modelcontextprotocol/client');
  const client = new Client({ name: 'app-check', version: '1.0.0' });
  if (opts.url) {
    await client.connect(new StreamableHTTPClientTransport(new URL(opts.url)));
  } else {
    const { StdioClientTransport } = await import('@modelcontextprotocol/client/stdio');
    const transport = new StdioClientTransport({ command: opts.command, args: opts.args, env: process.env, stderr: 'pipe' });
    await client.connect(transport);
  }
  return client;
}

async function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (e) {
    usage(e.message);
  }
  let client;
  try {
    client = await connect(opts);
  } catch (e) {
    console.error(`Could not connect: ${e?.message ?? e}`);
    process.exit(2);
  }
  const t0 = performance.now();
  try {
    const server = client.getServerVersion?.();
    const { findings, tools, views, results } = await protocolChecks(client, { calls: opts.calls });
    if (opts.render) {
      const ok = tools.map((t) => ({ t, r: results.get(t.name) })).find(({ t, r }) => r && !r.result.isError && views.has(uiUriOf(t)));
      if (!ok) findings.push({ id: 'view-init', level: 'skip', title: 'Render skipped: no UI tool answered without an error (pass --call)', detail: '', fix: '' });
      else {
        const { renderChecks } = await import('./app-check/render.mjs');
        findings.push(...(await renderChecks({ client, view: views.get(uiUriOf(ok.t)), tool: ok.t.name, args: ok.r.args, result: ok.r.result, verbose: opts.verbose })));
      }
    }
    const s = summarize(findings);
    const seconds = ((performance.now() - t0) / 1000).toFixed(1);
    if (opts.json) console.log(JSON.stringify({ server, summary: s, seconds: Number(seconds), findings }, null, 2));
    else {
      console.log(`MCP App check: ${server ? `${server.name} ${server.version ?? ''}`.trim() : opts.url ?? opts.command}${opts.render ? ' (with --render)' : ''}\n`);
      console.log(report(findings, opts));
      console.log(`${seconds} s`);
    }
    process.exitCode = s.fail || (opts.strict && s.warn) ? 1 : 0;
  } finally {
    await client.close().catch(() => {});
  }
}

// Node resolves the main module through symlinks (on macOS /tmp is /private/tmp); argv[1] does not.
if (process.argv[1] && realpathSync(resolve(process.argv[1])) === fileURLToPath(import.meta.url)) await main();
