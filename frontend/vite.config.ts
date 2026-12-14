import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { packArcs } from './src/topo-pack.ts';

/**
 * The land outline's arcs travel packed (src/topo-pack.ts): 21 kB of text in place of 54 kB of
 * JSON, unpacked once when the view starts. `import landTopo from 'world-atlas/land-110m.json'`
 * keeps working and gives back the same TopoJSON, arc for arc.
 */
function packLand(): Plugin {
  const source = 'world-atlas/land-110m.json';
  const id = '\0tripcanvas-land-110m';
  const unpack = fileURLToPath(new URL('./src/topo-pack.ts', import.meta.url));
  return {
    name: 'tripcanvas-pack-land',
    enforce: 'pre',
    resolveId: (s) => (s === source ? id : undefined),
    load(loaded) {
      if (loaded !== id) return;
      const file = createRequire(import.meta.url).resolve(source);
      const { arcs, ...rest } = JSON.parse(readFileSync(file, 'utf8'));
      return [
        `import { unpackArcs } from ${JSON.stringify(unpack)};`,
        `export default { ...${JSON.stringify(rest)}, arcs: unpackArcs(${JSON.stringify(packArcs(arcs))}) };`,
      ].join('\n');
    },
  };
}

// MCP Apps are served as one HTML resource, so everything is inlined into dist/index.html.
export default defineConfig({
  plugins: [packLand(), viteSingleFile()],
  build: {
    target: 'es2022',
    assetsInlineLimit: 100_000_000,
    // No module-preload polyfill: it is the only code in the bundle that would call fetch().
    modulePreload: { polyfill: false },
    rolldownOptions: {
      // The view uses only `Protocol` from the MCP client package (through ext-apps). Its entry
      // module and the OAuth and JSON-schema-validator modules behind it have no import-time
      // effects the view needs (checked: no top-level calls; error brands are stamped in
      // constructors), so they may be dropped when nothing from them is used: about 7 kB.
      treeshake: { moduleSideEffects: (id) => !/node_modules\/(@modelcontextprotocol\/client|pkce-challenge)\//.test(id) },
    },
  },
});
