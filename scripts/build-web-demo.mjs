#!/usr/bin/env node
// Builds the static web demo: the real view and the real MCP server, both running in a plain
// browser page with no backend, ready for any static host (Cloudflare Pages, GitHub Pages, a folder).
//   index.html  the demo page (scripts/web-demo/page.mjs): a form in place of the model
//   host.js     the AppBridge host (scripts/e2e/host.ts) plus the MCP server, connected to an MCP
//               client over the SDK's in-memory transport
//   dataset.js  the dataset, packed by column (scripts/web-demo/pack.mjs); host.js loads it as a
//               module from its own folder, so the CSP stays 'self' only and a data change does not
//               change host.js
//   view.html   frontend/dist/index.html, byte for byte: the same ui:// resource a chat host gets
//   _headers    security headers for Cloudflare Pages (CSP: no network requests at all)
// Usage: npm run build && npm run web:build [-- <out-dir>]   (default .web-demo/)
// Check it with `npm run web:check` (leak scan + the page in headless Chrome).
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { TOTAL_SIGHTS, VERIFIED_SIGHTS } from '../backend/src/engine/provenance.ts';
import { RAIL_LINKS_TOTAL, RAIL_LINKS_VERIFIED } from '../backend/src/engine/rail.ts';
import { pack } from './web-demo/pack.mjs';
import { unpack } from './web-demo/unpack.ts';
import { scanForLeaks } from './web-demo/leaks.mjs';
import { demoPage } from './web-demo/page.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = resolve(process.argv[2] ?? join(root, '.web-demo'));
const viewPath = join(root, 'frontend', 'dist', 'index.html');
if (!existsSync(viewPath)) {
  console.error('Build the view first: npm run build');
  process.exit(1);
}

const dataDir = join(root, 'data', 'destinations');
const dataFiles = readdirSync(dataDir).filter((f) => f.endsWith('.json')).sort();
const records = dataFiles.flatMap((f) => JSON.parse(readFileSync(join(dataDir, f), 'utf8')));
const cities = new Set(records.map((d) => d.id)).size;
// The dataset is its own file, dataset.js, packed by column (scripts/web-demo/pack.mjs). The build proves the
// packing lossless every time: unpacked, it must equal the source files, key order included.
const packed = pack(records);
if (JSON.stringify(unpack(JSON.parse(JSON.stringify(packed)))) !== JSON.stringify(records)) {
  throw new Error('web demo: the packed dataset does not unpack to the source data');
}

/** Swaps the file-system pieces of the server for in-page ones; everything else is the real code. */
const inBrowser = {
  name: 'tripcanvas-in-browser',
  setup(b) {
    // backend/src/data.ts reads the dataset from disk: use the bundled stand-in with the same exports.
    b.onResolve({ filter: /^\.\.?\/data\.js$/ }, (args) =>
      args.importer.includes(`${join('backend', 'src')}`) ? { path: join(root, 'scripts', 'web-demo', 'data.ts') } : undefined,
    );
    // zod ships 40+ translations of its error messages and bundles every one of them. The demo's
    // server runs with zod's default English (the same `en` zod registers on its own), so the
    // other locales are dead weight in the page: keep only `en`.
    b.onLoad({ filter: /zod[\\/]v4[\\/]locales[\\/]index\.js$/ }, (args) => ({
      contents: `export { default as en } from './en.js';`,
      resolveDir: dirname(args.path),
      loader: 'js',
    }));
    // zod's ahead-of-time schema compiler (z.compile) and its JSON-Schema-to-zod reader
    // (z.fromJSONSchema) stay in the bundle because zod lists compile.js as having side effects and
    // the SDK keeps the whole `z` namespace alive. Nothing in the server, the SDK or the host calls
    // them (z.toJSONSchema, which the SDK does use, is untouched), so they get empty stand-ins with
    // the same export names, which throw if anyone ever does call them.
    const notInDemo = (name) => `() => { throw new Error('${name} is not included in the web demo bundle.'); }`;
    b.onLoad({ filter: /zod[\\/]v4[\\/]core[\\/]compile\.js$/ }, () => ({
      contents: [
        `export const INVALID = Symbol.for('zod.compile.invalid');`,
        `export class ZodCompileAsyncError extends Error {}`,
        `export class ZodCompileUnsupportedError extends Error {}`,
        ...['compile', 'withParser', 'compileFn'].map((n) => `export const ${n} = ${notInDemo(`z.${n}`)};`),
      ].join('\n'),
      loader: 'js',
    }));
    b.onLoad({ filter: /zod[\\/]v4[\\/]classic[\\/]from-json-schema\.js$/ }, () => ({
      contents: `export const fromJSONSchema = ${notInDemo('z.fromJSONSchema')};`,
      loader: 'js',
    }));
    // server.ts reads the built view for resources/read; the demo hands view.html to the iframe itself.
    b.onResolve({ filter: /^node:fs$/ }, () => ({ path: 'fs', namespace: 'tripcanvas-stub' }));
    b.onLoad({ filter: /.*/, namespace: 'tripcanvas-stub' }, () => ({
      contents: `export function readFileSync() { throw new Error('No file system in the browser demo.'); }`,
      loader: 'js',
    }));
  },
};

const bundle = await build({
  stdin: {
    // The server first: it sets window.HOST_CALL before the host starts taking the view's calls.
    contents: `import './web-demo/in-page-server.ts';\nimport './e2e/host.ts';\n`,
    resolveDir: join(root, 'scripts'),
    sourcefile: 'web-demo-entry.ts',
    loader: 'ts',
  },
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  minify: true,
  // Licence comments of the bundled packages go to the end of the file, as the MIT licence asks.
  legalComments: 'eof',
  write: false,
  logLevel: 'warning',
  plugins: [inBrowser],
});

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'host.js'), bundle.outputFiles[0].text);
writeFileSync(join(out, 'dataset.js'), `export default ${JSON.stringify(packed)};\n`);
cpSync(viewPath, join(out, 'view.html'));
writeFileSync(join(out, 'index.html'), demoPage({ inBrowser: true, cities, sights: { verified: VERIFIED_SIGHTS, total: TOTAL_SIGHTS }, rail: { verified: RAIL_LINKS_VERIFIED, total: RAIL_LINKS_TOTAL } }));
// Cloudflare Pages reads _headers. connect-src 'none' is the offline promise made checkable: the
// page, the server in it and the view cannot fetch anything. Inline scripts and styles are needed
// because the view is a single self-contained HTML file (that is what an MCP Apps resource is).
writeFileSync(
  join(out, '_headers'),
  [
    '/*',
    "  Content-Security-Policy: default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; frame-src 'self'; connect-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'",
    '  X-Content-Type-Options: nosniff',
    '  Referrer-Policy: no-referrer',
    '  Permissions-Policy: camera=(), microphone=(), geolocation=(), interest-cohort=()',
    '',
  ].join('\n'),
);
writeFileSync(join(out, 'robots.txt'), 'User-agent: *\nAllow: /\n');

const leaks = scanForLeaks(out);
if (leaks.length) {
  console.error(`The web demo would publish ${leaks.length} thing(s) it must not:`);
  for (const l of leaks) console.error(`  ${l.file}: ${l.rule}: ${l.sample}`);
  rmSync(out, { recursive: true, force: true });
  process.exit(1);
}
const kb = (f) => (readFileSync(join(out, f)).length / 1024).toFixed(1);
console.log(`web demo: ${out} (index.html ${kb('index.html')} kB, host.js ${kb('host.js')} kB, dataset.js ${kb('dataset.js')} kB, view.html ${kb('view.html')} kB; no leaks)`);
