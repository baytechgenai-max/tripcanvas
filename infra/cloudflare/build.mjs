#!/usr/bin/env node
// Bundles the TripCanvas MCP server into one Cloudflare Worker module: infra/cloudflare/dist/worker.js.
// Run after `npm run build` (it needs frontend/dist/index.html). backend/src is used unchanged:
// `data.js` is swapped for data-inline.ts and `node:fs` for fs-shim.ts, and the dataset and the
// view come in as virtual modules.
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..', '..');
const dataDir = join(root, 'data', 'destinations');
const viewFile = join(root, 'frontend', 'dist', 'index.html');
if (!existsSync(viewFile)) {
  console.error('frontend/dist/index.html not found: run npm run build first');
  process.exit(1);
}

const swap = {
  name: 'tripcanvas-worker',
  setup(b) {
    b.onResolve({ filter: /^\.\.?\/data\.js$/ }, (args) =>
      args.importer.startsWith(join(root, 'backend', 'src')) ? { path: join(here, 'data-inline.ts') } : undefined,
    );
    b.onResolve({ filter: /^node:fs$/ }, (args) =>
      args.importer.startsWith(join(root, 'backend', 'src')) ? { path: join(here, 'fs-shim.ts') } : undefined,
    );
    b.onResolve({ filter: /^virtual:tripcanvas-/ }, (args) => ({ path: args.path, namespace: 'virtual' }));
    b.onLoad({ filter: /.*/, namespace: 'virtual' }, (args) => {
      if (args.path === 'virtual:tripcanvas-destinations') {
        const files = readdirSync(dataDir).filter((f) => f.endsWith('.json')).sort();
        const pairs = files.map((f) => [f, JSON.parse(readFileSync(join(dataDir, f), 'utf8'))]);
        return { contents: `export default ${JSON.stringify(pairs)};`, loader: 'js' };
      }
      if (args.path === 'virtual:tripcanvas-view') {
        return { contents: `export default ${JSON.stringify(readFileSync(viewFile, 'utf8'))};`, loader: 'js' };
      }
      return undefined;
    });
  },
};

const result = await build({
  entryPoints: [join(here, 'worker.ts')],
  outfile: join(here, 'dist', 'worker.js'),
  bundle: true,
  format: 'esm',
  platform: 'neutral',
  target: 'es2022',
  mainFields: ['module', 'main'],
  conditions: ['workerd', 'worker', 'import'],
  external: ['node:*'],
  minify: true,
  metafile: true,
  plugins: [swap],
  logLevel: 'info',
});
const leaked = Object.keys(result.metafile.inputs).filter((p) => /backend\/src\/data\.ts$/.test(p));
if (leaked.length) {
  console.error(`data.ts leaked into the Worker bundle: ${leaked.join(', ')}`);
  process.exit(1);
}
