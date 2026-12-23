#!/usr/bin/env node
// Writes a minimal "hello" MCP App that keeps TripCanvas's structure and test harness, with the
// travel domain left out: one tool (say_hello) with a UI, the ui:// resource, stdio + HTTP, a test
// through a real MCP client, and the AppBridge-in-headless-Chrome e2e. See docs/FORK_AS_TEMPLATE.md.
// Usage: node scripts/make-skeleton.mjs <out-dir> [--name my-app] [--title "My App"]
//   The folder must not exist or must be empty. Then: cd <out-dir> && npm install && npm run build && npm test && npm run e2e
// What it takes from this repo as is (so the skeleton never drifts from what TripCanvas tests with):
//   scripts/e2e/host.ts (the AppBridge host), scripts/free-port.mjs, the MCP App check
//   (scripts/app-check.mjs, scripts/app-check/) and the dependency versions.
// What it writes from scripts/skeleton/template/: the server, the view, the tests, the configs.
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const template = join(root, 'scripts', 'skeleton', 'template');

/** Words of the travel domain that must not reach the skeleton (scripts/skeleton-check.mjs scans for them). */
export const DOMAIN_WORDS = /tripcanvas|travel|\btrips?\b|globe|destination|itinerar|sights?\b|\bcity\b|\bcities\b/i;
/**
 * Text that may contain those words without being travel code: the check's field-name hints
 * (scripts/app-check/args.mjs), which name common input fields such as "city" for any App.
 */
export const DOMAIN_ALLOWED = [/if \(has\('city', 'destination', [^\n]*\)\) return \[[^\n]*\];/g];

function readPackage(path) {
  return JSON.parse(readFileSync(join(root, path), 'utf8'));
}

/**
 * Where the TripCanvas parts come from. In this repository: its package.json files and
 * scripts/e2e/host.ts, read as they are now. In an install from git (`npx github:...#<commit> create`,
 * which packs only the `files` of package.json), those are not there: `prepare`
 * (scripts/app-check-prepare.mjs) saved them to this file, from the same commit.
 */
export const SOURCES_FILE = join(root, 'scripts', 'skeleton', 'sources.json');

/** The dependency versions and the raw AppBridge host, from the repository or from SOURCES_FILE. */
export function skeletonSources({ fromRepo = existsSync(join(root, 'backend', 'package.json')) } = {}) {
  if (fromRepo) return { dependencies: dependencies(), host: readFileSync(join(root, 'scripts', 'e2e', 'host.ts'), 'utf8') };
  if (!existsSync(SOURCES_FILE)) throw new Error(`${SOURCES_FILE} is missing: run \`node scripts/app-check-prepare.mjs\` (npm runs it on install)`);
  return JSON.parse(readFileSync(SOURCES_FILE, 'utf8'));
}

/** Versions as TripCanvas pins them, for the packages the skeleton uses. */
function dependencies() {
  const all = {
    ...readPackage('backend/package.json').dependencies,
    ...readPackage('frontend/package.json').dependencies,
    ...readPackage('backend/package.json').devDependencies,
    ...readPackage('frontend/package.json').devDependencies,
    ...readPackage('package.json').dependencies,
    ...readPackage('package.json').devDependencies,
  };
  const pick = (names) => Object.fromEntries(names.map((n) => [n, all[n] ?? (() => { throw new Error(`no version for ${n} in TripCanvas`); })()]));
  return {
    dependencies: pick([
      '@modelcontextprotocol/express',
      '@modelcontextprotocol/ext-apps',
      '@modelcontextprotocol/node',
      '@modelcontextprotocol/server',
      'express',
      'zod',
    ]),
    devDependencies: pick([
      '@modelcontextprotocol/client',
      '@types/express',
      '@types/node',
      'esbuild',
      'playwright-core',
      'tsx',
      'typescript',
      'vite',
      'vite-plugin-singlefile',
    ]),
  };
}

/** The AppBridge host from TripCanvas's e2e, with its TripCanvas-specific comments made generic. */
function host(raw, name) {
  let src = raw;
  src = src.slice(src.indexOf('import '));
  src = src.replace(/\/\*\*\n \* One tool call to the server\.[\s\S]*?\*\/\n/, [
    '/**',
    ' * One tool call to the server, through the runner\'s /call endpoint (scripts/e2e-host.mjs). A page',
    ' * can hand in its own MCP client as HOST_CALL instead, for example to run the server in the page.',
    ' * Each result is also announced as a `host:result` event.',
    ' */',
    '',
  ].join('\n'));
  src = src.replace(/'tripcanvas-test-host'/g, `'${name}-test-host'`).replace(/'trip\.txt'/g, "'download.txt'");
  // TripCanvas's share links (`plan --share`: a #t= token in the page fragment) are not part of
  // the skeleton: no token is read, the iframe address is the view alone, and the page's starter
  // result always runs.
  src = src.replace(/^import \{ decodeShare as decodeShareToken \} from '\.\.\/\.\.\/backend\/src\/share\.js';\n/m, '');
  src = src.replace(
    /\/\/ A share link puts a request[\s\S]*?const sharedTrip = shared\?\.ok \? shared\.request : undefined;\n/,
    'const sharedTrip = undefined;\n',
  );
  src = src.replace(
    /iframe\.src = `view\.html\$\{[^\n]*\n/,
    "iframe.src = reorderParam ? `view.html?reorder=${encodeURIComponent(reorderParam)}` : 'view.html';\n",
  );
  return [
    '// A minimal MCP Apps host for end-to-end tests, around the official AppBridge from',
    '// @modelcontextprotocol/ext-apps: it embeds the built view in an iframe and passes tool input,',
    '// results, calls, downloads and model-context updates between the view and the server.',
    '// Copied from TripCanvas (scripts/e2e/host.ts), where it also drives the browser demos.',
    src,
  ].join('\n');
}

/** Credits to TripCanvas are allowed (MIT notice, "copied from"); nothing else of the domain is. */
export const CREDITS = [/TripCanvas\s+contributors/g, /Copied\s+from\s+TripCanvas/g, /kept\s+from\s+TripCanvas/g, /TripCanvas\s+reference\s+skeleton/g, /`scripts\/make-skeleton\.mjs`\s+in\s+TripCanvas/g];

function* sourceFiles(dir) {
  for (const entry of readdirSync(dir)) {
    if (entry === 'node_modules' || entry === 'dist') continue;
    const p = join(dir, entry);
    if (statSync(p).isDirectory()) yield* sourceFiles(p);
    else yield p;
  }
}

/**
 * Scans a written skeleton (node_modules and dist left out): every file relative to `dir`, the
 * travel-domain words found outside the credits ("file: context"), and files with a placeholder left.
 */
export function scanSkeleton(dir) {
  const files = [...sourceFiles(dir)].map((p) => relative(dir, p).split(sep).join('/')).sort();
  const leftovers = [];
  const placeholders = [];
  for (const file of files) {
    let text = readFileSync(join(dir, file), 'utf8');
    if (/__APP__|__TITLE__|__DEPENDENCIES__/.test(text)) placeholders.push(file);
    for (const credit of [...CREDITS, ...DOMAIN_ALLOWED]) text = text.replace(credit, '');
    const m = DOMAIN_WORDS.exec(text);
    if (m) leftovers.push(`${file}: "${text.slice(Math.max(0, m.index - 30), m.index + 30).replace(/\s+/g, ' ')}"`);
  }
  return { files, leftovers, placeholders };
}

export function makeSkeleton(out, { name = 'hello-app', title = 'Hello App' } = {}) {
  if (!/^[a-z][a-z0-9-]*$/.test(name)) throw new Error(`--name must be lower-case letters, digits and dashes, got "${name}"`);
  if (/[`$\\'"<>]/.test(title)) throw new Error('--title cannot contain quotes, backticks, backslashes, $ or angle brackets');
  if (existsSync(out) && readdirSync(out).length) throw new Error(`${out} is not empty`);
  mkdirSync(out, { recursive: true });
  cpSync(template, out, { recursive: true });

  const fill = (text) => text.replaceAll('__APP__', name).replaceAll('__TITLE__', title);
  const walk = (dir) => {
    for (const entry of readdirSync(dir)) {
      const p = join(dir, entry);
      if (statSync(p).isDirectory()) walk(p);
      else writeFileSync(p, fill(readFileSync(p, 'utf8')));
    }
  };
  walk(out);

  const sources = skeletonSources();
  const deps = sources.dependencies;
  const pkg = JSON.parse(readFileSync(join(out, 'package.json.tmpl'), 'utf8'));
  pkg.dependencies = deps.dependencies;
  pkg.devDependencies = deps.devDependencies;
  writeFileSync(join(out, 'package.json'), `${JSON.stringify(pkg, null, 2)}\n`);
  rmSync(join(out, 'package.json.tmpl'));
  // A file named .gitignore inside the template would be ignored by npm pack and by some tools.
  renameSync(join(out, 'gitignore'), join(out, '.gitignore'));

  mkdirSync(join(out, 'scripts', 'e2e'), { recursive: true });
  writeFileSync(join(out, 'scripts', 'e2e', 'host.ts'), host(sources.host, name));
  cpSync(join(root, 'scripts', 'free-port.mjs'), join(out, 'scripts', 'free-port.mjs'));
  // The MCP App check, as is: `npm run check:app` in the skeleton runs it against the skeleton's server.
  cpSync(join(root, 'scripts', 'app-check.mjs'), join(out, 'scripts', 'app-check.mjs'));
  // host.js is a build output (gitignored; `prepare` builds it after npm ci): the skeleton builds its own.
  cpSync(join(root, 'scripts', 'app-check'), join(out, 'scripts', 'app-check'), {
    recursive: true,
    filter: (src) => !/[\\/]app-check[\\/]host\.js$/.test(src),
  });
  cpSync(join(root, 'LICENSE'), join(out, 'LICENSE'));
  // The licence names "TripCanvas contributors": the skeleton is a copy of their work, so it keeps
  // that notice (MIT) and the new project adds its own line above it.
  return out;
}

// Node resolves the main module through symlinks (on macOS /tmp is /private/tmp); argv[1] does not.
if (process.argv[1] && realpathSync(resolve(process.argv[1])) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const opt = (flag) => {
    const i = args.indexOf(flag);
    return i >= 0 ? args.splice(i, 2)[1] : undefined;
  };
  const name = opt('--name');
  const title = opt('--title');
  const out = args[0];
  if (!out) {
    console.error('Usage: node scripts/make-skeleton.mjs <out-dir> [--name my-app] [--title "My App"]');
    process.exit(2);
  }
  try {
    makeSkeleton(resolve(out), { name: name ?? 'hello-app', title: title ?? 'Hello App' });
    console.log(`Wrote a minimal MCP App to ${out}\nNext: cd ${out} && npm install && npm run build && npm test && npm run e2e`);
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
