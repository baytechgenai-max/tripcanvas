import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { defineConfig, parseSync, Visitor, type Plugin } from 'vite';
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

/**
 * The MCP client package fills three things at import time that only its own exports read:
 * the `specTypeSchemas` / `isSpecType` registries (every spec schema, OAuth ones included), the
 * `inputRequired` helper (which reaches zod's JSON Schema converter) and the `content-type`
 * parser. The view reaches none of them (it uses `Protocol`, through ext-apps), but a bundler
 * must keep a top-level loop or `Object.assign` call it cannot prove harmless. These edits mark
 * the same code as pure, so it is dropped when unused and runs exactly as before when used.
 * Each edit must match exactly once, so a changed SDK fails the build instead of shipping a
 * half-applied edit.
 */
function trimClientSdk(): Plugin {
  const edits: [string, string][] = [
    [
      'for (const key of SPEC_SCHEMA_KEYS) register(key, schemas_exports[key]);\nfor (const [key, schema] of Object.entries(authSchemas)) register(key, schema);\n',
      // The same two loops, run once by whichever registry is read first, before it is frozen.
      'let registered = false;\nfunction registeredAndFrozen(registry) {\n\tif (!registered) {\n\t\tregistered = true;\n\t\tfor (const key of SPEC_SCHEMA_KEYS) register(key, schemas_exports[key]);\n\t\tfor (const [key, schema] of Object.entries(authSchemas)) register(key, schema);\n\t}\n\treturn Object.freeze(registry);\n}\n',
    ],
    ['const specTypeSchemas = Object.freeze(_specTypeSchemas);', 'const specTypeSchemas = /* @__PURE__ */ registeredAndFrozen(_specTypeSchemas);'],
    ['const isSpecType = Object.freeze(_isSpecType);', 'const isSpecType = /* @__PURE__ */ registeredAndFrozen(_isSpecType);'],
    ['const inputRequired = Object.assign(buildInputRequired, {', 'const inputRequired = /* @__PURE__ */ Object.assign(buildInputRequired, {'],
    ['__toESM(require_content_type(), 1)', '__toESM(/* @__PURE__ */ require_content_type(), 1)'],
  ];
  return {
    name: 'tripcanvas-trim-client-sdk',
    enforce: 'pre',
    transform(code, id) {
      if (!/node_modules\/@modelcontextprotocol\/client\/dist\/src-[\w-]+\.mjs$/.test(id)) return;
      for (const [from, to] of edits) {
        const at = code.indexOf(from);
        if (at < 0 || code.indexOf(from, at + 1) >= 0) throw new Error(`trimClientSdk: expected exactly one ${JSON.stringify(from.slice(0, 60))} in ${id}`);
        code = code.slice(0, at) + to + code.slice(at + from.length);
      }
      return { code, map: null };
    },
  };
}

/**
 * ext-apps documents its protocol schemas with zod's `.describe("...")`: 117 sentences, about
 * 11 kB of the view. A description is metadata for JSON Schema output, which the view never
 * produces (it registers no app tools, the only path that converts a schema); parsing never
 * reads it. So `.describe(<plain string>)` is cut from the SDK modules the view bundles: each
 * schema validates exactly as before, and start-up skips 117 schema clones. Only calls whose one
 * argument is a plain string are touched, found with a parser rather than a pattern.
 */
function dropSchemaDescriptions(): Plugin {
  return {
    name: 'tripcanvas-drop-schema-descriptions',
    enforce: 'pre',
    transform(code, id) {
      if (!/node_modules\/@modelcontextprotocol\/(ext-apps|core|client)\/dist\/.*\.m?js$/.test(id) || !code.includes('.describe(')) return;
      const { program, errors } = parseSync(id, code);
      if (errors.length) throw new Error(`dropSchemaDescriptions: cannot parse ${id}: ${errors[0].message}`);
      const cuts: [number, number][] = [];
      new Visitor({
        CallExpression(node) {
          const { callee, arguments: args } = node;
          if (callee.type !== 'MemberExpression' || callee.computed || callee.property.type !== 'Identifier' || callee.property.name !== 'describe') return;
          const [arg] = args;
          const plain = args.length === 1 && ((arg.type === 'Literal' && typeof arg.value === 'string') || (arg.type === 'TemplateLiteral' && arg.expressions.length === 0));
          if (plain) cuts.push([callee.object.end, node.end]);
        },
      }).visit(program);
      if (!cuts.length) return;
      cuts.sort((a, b) => b[0] - a[0]);
      for (const [from, to] of cuts) code = code.slice(0, from) + code.slice(to);
      return { code, map: null };
    },
  };
}

// MCP Apps are served as one HTML resource, so everything is inlined into dist/index.html.
export default defineConfig({
  plugins: [packLand(), trimClientSdk(), dropSchemaDescriptions(), viteSingleFile()],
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
      // The same holds for the core package, whose index only re-exports and whose OAuth module
      // only declares zod schemas (no registry, no globals) that the view never uses: about 5 kB.
      treeshake: { moduleSideEffects: (id) => !/node_modules\/(@modelcontextprotocol\/(client|core)|pkce-challenge)\//.test(id) },
    },
  },
});
