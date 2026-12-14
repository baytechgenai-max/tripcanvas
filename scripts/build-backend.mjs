#!/usr/bin/env node
// Bundles the backend to backend/dist and copies the data and built view into backend/assets,
// so the published npm package is self-contained.
import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const backend = join(root, 'backend');
const assets = join(backend, 'assets');

rmSync(join(backend, 'dist'), { recursive: true, force: true });
await build({
  entryPoints: [join(backend, 'src', 'index.ts')],
  outfile: join(backend, 'dist', 'index.js'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
  packages: 'external',
  banner: { js: '#!/usr/bin/env node' },
  logLevel: 'info',
});

rmSync(assets, { recursive: true, force: true });
mkdirSync(join(assets, 'data'), { recursive: true });
cpSync(join(root, 'data', 'destinations'), join(assets, 'data', 'destinations'), { recursive: true });
// npm only ships a licence file that sits in the package folder, so copy the project's MIT text in.
cpSync(join(root, 'LICENSE'), join(backend, 'LICENSE'));

const view = join(root, 'frontend', 'dist', 'index.html');
if (existsSync(view)) cpSync(view, join(assets, 'view.html'));
else console.warn('warning: frontend/dist/index.html not found - build the frontend first');
