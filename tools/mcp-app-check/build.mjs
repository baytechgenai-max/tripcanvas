#!/usr/bin/env node
// Builds the standalone `mcp-app-check` package from this repository's check (scripts/app-check.mjs,
// scripts/app-check/, and the AppBridge host scripts/e2e/host.ts, prebuilt), so the check runs on
// any MCP App server without a clone of TripCanvas:
//
//   node tools/mcp-app-check/build.mjs [--out <dir>]      writes the package (default tools/mcp-app-check/dist)
//   cd <dir> && npm pack                                  a tarball, installable anywhere
//   npx <tarball> --render -- node your/server.js         (or `npx mcp-app-check` once it is on npm)
//
// The package needs only @modelcontextprotocol/client at run time, plus playwright-core and a
// Chrome for --render. It is not published yet; see tools/mcp-app-check/README.md.
import { build } from 'esbuild';
import { chmodSync, cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CHECKER } from '../../scripts/app-check/rules.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..', '..');
const argv = process.argv.slice(2);
const outIdx = argv.indexOf('--out');
const out = resolve(outIdx >= 0 ? argv[outIdx + 1] : join(here, 'dist'));
const version = (rel) => JSON.parse(readFileSync(join(root, 'node_modules', rel, 'package.json'), 'utf8')).version;

export async function buildPackage(dir = out) {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(join(dir, 'app-check'), { recursive: true });
  for (const f of ['args.mjs', 'checks.mjs', 'connect.mjs', 'output.mjs', 'render.mjs', 'rules.mjs', 'sarif.mjs', 'watch.mjs']) cpSync(join(root, 'scripts', 'app-check', f), join(dir, 'app-check', f));
  const cli = readFileSync(join(root, 'scripts', 'app-check.mjs'), 'utf8').replaceAll('node scripts/app-check.mjs', 'mcp-app-check');
  writeFileSync(join(dir, 'cli.mjs'), cli);
  chmodSync(join(dir, 'cli.mjs'), 0o755);
  const host = await build({
    entryPoints: [join(root, 'scripts', 'e2e', 'host.ts')],
    bundle: true,
    format: 'esm',
    platform: 'browser',
    target: 'es2022',
    write: false,
    logLevel: 'silent',
  });
  writeFileSync(join(dir, 'app-check', 'host.js'), host.outputFiles[0].text);
  cpSync(join(here, 'README.md'), join(dir, 'README.md'));
  // The GitHub Action, for the package's own repository (not part of the npm files).
  cpSync(join(here, 'action.yml'), join(dir, 'action.yml'));
  cpSync(join(root, 'LICENSE'), join(dir, 'LICENSE'));
  const pkg = {
    name: CHECKER.name,
    version: CHECKER.version,
    description: 'Check any MCP App server (a tool with an in-chat UI), in any language, against the habits of a well-built one. No account, no host, no API key.',
    type: 'module',
    bin: { 'mcp-app-check': 'cli.mjs' },
    files: ['cli.mjs', 'app-check/', 'README.md', 'LICENSE'],
    engines: { node: '>=20' },
    license: 'MIT',
    keywords: ['mcp', 'mcp-apps', 'model-context-protocol', 'chatgpt-apps', 'testing', 'lint'],
    dependencies: { '@modelcontextprotocol/client': `^${version('@modelcontextprotocol/client')}` },
    peerDependencies: { 'playwright-core': `^${version('playwright-core')}` },
    peerDependenciesMeta: { 'playwright-core': { optional: true } },
  };
  writeFileSync(join(dir, 'package.json'), `${JSON.stringify(pkg, null, 2)}\n`);
  return { dir, pkg };
}

/**
 * The steps of action.yml as plain data, enough to run them outside GitHub (the package check does)
 * and to test them: { inputs: { name: default }, steps: [{ name, env: { VAR: input }, run, cwd }] }.
 * Reads only this file's own simple layout; it is not a YAML parser. CRLF line ends (a Windows
 * checkout with core.autocrlf) are read as LF, so the scripts carry no carriage returns.
 */
export function parseAction(text) {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const inputs = {};
  const steps = [];
  let section = '';
  let input = '';
  let step;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\S/.test(line)) section = line.replace(/:.*/, '');
    if (section === 'inputs') {
      const name = /^ {2}([\w-]+):\s*$/.exec(line);
      if (name) input = name[1];
      const def = /^ {4}default:\s*'(.*)'\s*$/.exec(line);
      if (def && input) inputs[input] = def[1];
    }
    if (section === 'runs') {
      const start = /^ {4}- name:\s*(.+)$/.exec(line);
      if (start) steps.push((step = { name: start[1], env: {}, run: '', cwd: undefined }));
      if (!step) continue;
      const env = /^ {8}([A-Z_]+):\s*\$\{\{\s*inputs\.([\w-]+)\s*\}\}\s*$/.exec(line);
      if (env) step.env[env[1]] = env[2];
      const wd = /^ {6}working-directory:\s*\$\{\{\s*inputs\.([\w-]+)\s*\}\}\s*$/.exec(line);
      if (wd) step.cwd = wd[1];
      if (/^ {6}run: \|\s*$/.test(line)) {
        const body = [];
        while (i + 1 < lines.length && (/^ {8}/.test(lines[i + 1]) || lines[i + 1].trim() === '')) body.push(lines[++i].slice(8));
        step.run = `${body.join('\n').trimEnd()}\n`;
      }
    }
  }
  return { inputs, steps };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { dir } = await buildPackage();
  console.log(`mcp-app-check package written to ${dir}`);
}
