// A small JSON Schema (draft-04) validator, enough for the official SARIF 2.1.0 schema, so the
// SARIF tests need no runtime or dev dependency. It knows the keywords that schema uses: type,
// properties, additionalProperties, required, items, minItems, uniqueItems, enum, minimum,
// maximum, pattern, format (uri, uri-reference, date-time), anyOf, oneOf and local $ref.
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

/** Where the official schema is kept (downloaded once; see the README's Develop section). */
export const SARIF_SCHEMA_FILE = process.env.SARIF_SCHEMA ?? join(homedir(), '.cache', 'vibe-r18', 'sarif-schema-2.1.0.json');

/** The SARIF 2.1.0 schema, or undefined when it has not been downloaded. */
export function loadSarifSchema() {
  return existsSync(SARIF_SCHEMA_FILE) ? JSON.parse(readFileSync(SARIF_SCHEMA_FILE, 'utf8')) : undefined;
}

const typeOf = (v) => (v === null ? 'null' : Array.isArray(v) ? 'array' : Number.isInteger(v) ? 'integer' : typeof v);
const isType = (v, t) => (t === 'number' ? typeof v === 'number' : t === 'integer' ? Number.isInteger(v) : typeOf(v) === t);

/** The list of problems (each "path: what"), empty when `data` is valid against `schema`. */
export function validate(schema, data) {
  const errors = [];
  const resolve = (ref) => ref.replace(/^#\//, '').split('/').reduce((o, k) => o?.[k], schema);
  const walk = (s, v, path) => {
    if (s.$ref) return walk(resolve(s.$ref), v, path);
    const fail = (msg) => errors.push(`${path || '/'}: ${msg}`);
    if (s.type) {
      const types = Array.isArray(s.type) ? s.type : [s.type];
      if (!types.some((t) => isType(v, t))) return fail(`expected ${types.join('|')}, got ${typeOf(v)}`);
    }
    if (s.enum && !s.enum.some((e) => JSON.stringify(e) === JSON.stringify(v))) fail(`${JSON.stringify(v)} is not one of ${JSON.stringify(s.enum)}`);
    if (typeof v === 'number') {
      if (s.minimum !== undefined && v < s.minimum) fail(`${v} is below ${s.minimum}`);
      if (s.maximum !== undefined && v > s.maximum) fail(`${v} is above ${s.maximum}`);
    }
    if (typeof v === 'string') {
      if (s.pattern && !new RegExp(s.pattern).test(v)) fail(`"${v}" does not match ${s.pattern}`);
      if (s.format === 'uri') { try { new URL(v); } catch { fail(`"${v}" is not a URI`); } }
      if (s.format === 'uri-reference' && /\s/.test(v)) fail(`"${v}" is not a URI reference`);
      if (s.format === 'date-time' && Number.isNaN(Date.parse(v))) fail(`"${v}" is not a date-time`);
    }
    if (Array.isArray(v)) {
      if (s.minItems !== undefined && v.length < s.minItems) fail(`fewer than ${s.minItems} items`);
      if (s.uniqueItems && new Set(v.map((x) => JSON.stringify(x))).size !== v.length) fail('items are not unique');
      if (s.items) v.forEach((x, i) => walk(s.items, x, `${path}/${i}`));
    }
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      for (const k of s.required ?? []) if (!(k in v)) fail(`missing required property "${k}"`);
      for (const [k, x] of Object.entries(v)) {
        if (s.properties?.[k]) walk(s.properties[k], x, `${path}/${k}`);
        else if (s.additionalProperties === false) fail(`unexpected property "${k}"`);
        else if (s.additionalProperties && typeof s.additionalProperties === 'object') walk(s.additionalProperties, x, `${path}/${k}`);
      }
    }
    if (s.anyOf && !s.anyOf.some((a) => !validate2(a, v))) fail('matches none of anyOf');
    if (s.oneOf && s.oneOf.filter((a) => !validate2(a, v)).length !== 1) fail('does not match exactly one of oneOf');
  };
  const validate2 = (s, v) => {
    const before = errors.length;
    walk(s, v, '');
    const bad = errors.length > before;
    errors.length = before;
    return bad;
  };
  walk(schema, data, '');
  return errors;
}
