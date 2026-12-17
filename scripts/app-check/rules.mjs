// Pure rules behind `npm run check:app` (scripts/app-check.mjs). No I/O here, so every rule can be
// tested offline. Each rule is one habit of a well-built MCP App; the findings carry the fix.

export const MCP_APP_MIME = 'text/html;profile=mcp-app';

/** The `ui://` resource a tool renders into: `_meta.ui.resourceUri`, or the older flat key. */
export function uiUriOf(tool) {
  const meta = tool?._meta ?? {};
  const uri = meta.ui?.resourceUri ?? meta['ui/resourceUri'];
  return typeof uri === 'string' ? uri : undefined;
}

/** Tools the view may be shown for (visibility includes "model", the default). */
export function isModelVisible(tool) {
  const vis = tool?._meta?.ui?.visibility;
  return !Array.isArray(vis) || vis.includes('model');
}

function typesOf(schema) {
  const t = schema?.type;
  return Array.isArray(t) ? t : t ? [t] : [];
}

/**
 * Strings and lists in an input schema that have no size limit, as dotted paths. A string with an
 * enum or const is bounded already; so is a format with a fixed shape (date, date-time, uuid ...).
 */
export function limitGaps(schema, path = '', seen = new Set()) {
  if (!schema || typeof schema !== 'object' || seen.has(schema)) return [];
  seen.add(schema);
  const gaps = [];
  const types = typesOf(schema);
  const bounded = schema.enum !== undefined || schema.const !== undefined;
  const fixedFormat = ['date', 'date-time', 'time', 'uuid', 'email', 'uri', 'ipv4', 'ipv6'].includes(schema.format);
  if (types.includes('string') && !bounded && !fixedFormat && schema.maxLength === undefined) gaps.push(`${path || '(root)'}: string without maxLength`);
  if (types.includes('array') && schema.maxItems === undefined) gaps.push(`${path || '(root)'}: list without maxItems`);
  for (const key of ['anyOf', 'oneOf', 'allOf']) {
    for (const sub of schema[key] ?? []) gaps.push(...limitGaps(sub, path, seen));
  }
  if (schema.items && !Array.isArray(schema.items)) gaps.push(...limitGaps(schema.items, `${path}[]`, seen));
  for (const [name, sub] of Object.entries(schema.properties ?? {})) gaps.push(...limitGaps(sub, path ? `${path}.${name}` : name, seen));
  if (schema.additionalProperties && typeof schema.additionalProperties === 'object') {
    gaps.push(...limitGaps(schema.additionalProperties, `${path}.*`, seen));
  }
  return [...new Set(gaps)];
}

/** A minimal valid-looking value for a schema: defaults and examples first, then the type. */
export function sampleValue(schema, depth = 0) {
  if (!schema || typeof schema !== 'object' || depth > 6) return 'test';
  if (schema.default !== undefined) return schema.default;
  if (Array.isArray(schema.examples) && schema.examples.length) return schema.examples[0];
  if (schema.const !== undefined) return schema.const;
  if (Array.isArray(schema.enum) && schema.enum.length) return schema.enum[0];
  for (const key of ['anyOf', 'oneOf']) {
    const subs = (schema[key] ?? []).filter((s) => !typesOf(s).includes('null'));
    if (subs.length) return sampleValue(subs[0], depth + 1);
  }
  if (Array.isArray(schema.allOf) && schema.allOf.length) return sampleValue(Object.assign({}, ...schema.allOf), depth + 1);
  const type = typesOf(schema).find((t) => t !== 'null');
  switch (type) {
    case 'string': {
      const min = schema.minLength ?? 0;
      return 'test'.padEnd(Math.min(Math.max(min, 4), schema.maxLength ?? Infinity), 'x');
    }
    case 'integer':
    case 'number':
      return schema.minimum ?? (schema.exclusiveMinimum !== undefined ? schema.exclusiveMinimum + 1 : 1);
    case 'boolean':
      return false;
    case 'array': {
      const n = schema.minItems ?? 0;
      return Array.from({ length: n }, () => sampleValue(schema.items, depth + 1));
    }
    case 'object':
    default:
      return sampleArgs(schema, depth + 1);
  }
}

/** Arguments that fill every required property of an object schema. */
export function sampleArgs(schema, depth = 0) {
  const out = {};
  for (const name of schema?.required ?? []) out[name] = sampleValue(schema.properties?.[name], depth);
  return out;
}

/**
 * Arguments one character over the first top-level string limit, on top of `base`, or undefined
 * when no top-level string has a limit. Used to see that oversized input is refused.
 */
export function overLimitArgs(schema, base = {}) {
  for (const [name, sub] of Object.entries(schema?.properties ?? {})) {
    const candidates = [sub, ...(sub?.anyOf ?? []), ...(sub?.oneOf ?? [])];
    const str = candidates.find((s) => typesOf(s).includes('string') && Number.isInteger(s.maxLength));
    if (str) return { field: name, limit: str.maxLength, args: { ...base, [name]: 'x'.repeat(str.maxLength + 1) } };
  }
  return undefined;
}

/**
 * What a view loads from outside itself. A `ui://` resource has no origin, so a relative `src`
 * or `href` points nowhere, and an absolute one is blocked by the host's CSP unless the resource
 * declares the domain in `_meta.ui.csp`.
 */
export function viewReferences(html) {
  const absolute = new Set();
  const relative = new Set();
  const attr = /<(script|link|img|iframe|source|video|audio)\b[^>]*?\s(src|href)\s*=\s*(["']?)([^"'\s>]+)\3/gi;
  for (const m of html.matchAll(attr)) {
    const tag = m[1].toLowerCase();
    const value = m[4];
    if (tag === 'link' && !/\brel\s*=\s*["']?(stylesheet|preload|modulepreload|icon)/i.test(m[0])) continue;
    if (/^(data:|blob:|#|about:|javascript:)/i.test(value)) continue;
    if (/^(https?:)?\/\//i.test(value)) absolute.add(value.startsWith('//') ? `https:${value}` : value);
    else relative.add(value);
  }
  for (const m of html.matchAll(/@import\s+(?:url\()?\s*["']?(https?:\/\/[^"')\s;]+)/gi)) absolute.add(m[1]);
  return { absolute: [...absolute], relative: [...relative] };
}

/** Origins a resource's `_meta.ui.csp` lets the view reach. */
export function declaredDomains(content) {
  const csp = content?._meta?.ui?.csp ?? {};
  return [...(csp.resourceDomains ?? []), ...(csp.connectDomains ?? []), ...(csp.frameDomains ?? [])].filter((d) => typeof d === 'string');
}

/** True when `url` is covered by one of the declared CSP sources (exact origin or *.domain). */
export function isDeclared(url, domains) {
  let origin;
  try {
    origin = new URL(url);
  } catch {
    return false;
  }
  return domains.some((d) => {
    const m = /^(https?:\/\/)?(\*\.)?([^/:]+)(:\d+)?/i.exec(d.trim());
    if (!m) return false;
    const host = m[3].toLowerCase();
    if (m[2]) return origin.hostname.toLowerCase().endsWith(`.${host}`) || origin.hostname.toLowerCase() === host;
    return origin.hostname.toLowerCase() === host;
  });
}

/** The text a host without MCP Apps (and the model) gets from a result. */
export function textOf(result) {
  return (result?.content ?? []).filter((c) => c?.type === 'text' && typeof c.text === 'string').map((c) => c.text).join('\n').trim();
}

/** Totals and exit status for a list of findings `{ id, level: 'pass'|'warn'|'fail', ... }`. */
export function summarize(findings) {
  const count = (level) => findings.filter((f) => f.level === level).length;
  const pass = count('pass');
  const warn = count('warn');
  const fail = count('fail');
  const skip = count('skip');
  return { pass, warn, fail, skip, total: pass + warn + fail, ok: fail === 0 };
}
