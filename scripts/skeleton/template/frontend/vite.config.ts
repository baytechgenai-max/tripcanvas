import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// An MCP Apps view is served as one HTML resource, so everything is inlined into dist/index.html.
export default defineConfig({
  plugins: [viteSingleFile()],
  build: {
    target: 'es2022',
    assetsInlineLimit: 100_000_000,
    // No module-preload polyfill: it would be the only code in the bundle that calls fetch().
    modulePreload: { polyfill: false },
  },
});
