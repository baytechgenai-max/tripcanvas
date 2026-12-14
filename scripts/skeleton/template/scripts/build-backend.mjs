#!/usr/bin/env node
// Bundles the server to backend/dist/index.js (dependencies stay external).
import { rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
rmSync(join(root, 'backend', 'dist'), { recursive: true, force: true });
await build({
  entryPoints: [join(root, 'backend', 'src', 'index.ts')],
  outfile: join(root, 'backend', 'dist', 'index.js'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
  packages: 'external',
  banner: { js: '#!/usr/bin/env node' },
  logLevel: 'info',
});
