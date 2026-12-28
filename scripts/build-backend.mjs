#!/usr/bin/env node
// Bundles the backend to backend/dist and copies the data and built view into backend/assets,
// so the published npm package is self-contained.
//
// --self-contained also bundles the dependencies into dist/index.js (about 2.8 MB instead of ~140 kB),
// for an install from git (`npx -y github:...#<commit> serve`): npm installs only the root package's
// dependencies there, not the server's. Node builtins stay imports; the CommonJS ones the bundled
// packages `require` (express) get a real `require` from the banner.
import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const backend = join(root, 'backend');
const assets = join(backend, 'assets');
const selfContained = process.argv.includes('--self-contained');

rmSync(join(backend, 'dist'), { recursive: true, force: true });
await build({
  entryPoints: [join(backend, 'src', 'index.ts')],
  outfile: join(backend, 'dist', 'index.js'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
  ...(selfContained ? {} : { packages: 'external' }),
  banner: { js: selfContained ? "#!/usr/bin/env node\nimport { createRequire as __tripcanvasRequire } from 'node:module';\nconst require = __tripcanvasRequire(import.meta.url);" : '#!/usr/bin/env node' },
  logLevel: 'info',
});

rmSync(assets, { recursive: true, force: true });
mkdirSync(join(assets, 'data'), { recursive: true });
cpSync(join(root, 'data', 'destinations'), join(assets, 'data', 'destinations'), { recursive: true });
cpSync(join(root, 'data', 'phrases.json'), join(assets, 'data', 'phrases.json'));
cpSync(join(root, 'data', 'starter-itineraries.json'), join(assets, 'data', 'starter-itineraries.json'));
// npm only ships a licence file that sits in the package folder, so copy the project's MIT text in.
cpSync(join(root, 'LICENSE'), join(backend, 'LICENSE'));

const view = join(root, 'frontend', 'dist', 'index.html');
if (existsSync(view)) cpSync(view, join(assets, 'view.html'));
else console.warn('warning: frontend/dist/index.html not found - build the frontend first');
