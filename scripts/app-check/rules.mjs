// Pure rules behind `npm run check:app` (scripts/app-check.mjs). No I/O here, so every rule can be
// tested offline. Each rule is one habit of a well-built MCP App; the findings carry the fix.

export { descriptionExamples, sampleArgs, sampleValue, stringFromPattern } from './args.mjs';

/** The check's name and version: in the JSON report, and the standalone package's version. */
export const CHECKER = { name: 'mcp-app-check', version: '0.2.0' };

export const MCP_APP_MIME = 'text/html;profile=mcp-app';

/** The `ui://` resource a tool renders into: `_meta.ui.resourceUri`, or the older flat key. */
export function uiUriOf(tool) {
  const meta = tool?._meta ?? {};
  const uri = meta.ui?.resourceUri ?? meta['ui/resourceUri'];
  return typeof uri === 'string' ? uri : undefined;
}

/**
 * What is wrong with a tool's use of the deprecated flat key `_meta["ui/resourceUri"]`, or
 * undefined. ext-apps 2.2.0 marks it deprecated in favour of `_meta.ui.resourceUri`
 * (`RESOURCE_URI_META_KEY` in constants.d.ts; `McpUiAppToolConfig` in server/index.d.ts:
 * "`_meta.ui.resourceUri` (preferred), `_meta["ui/resourceUri"]` (deprecated, for backward
 * compatibility)"). registerAppTool writes both keys with the same value for older hosts, which is
 * fine and gets no finding; a tool with only the flat key, or two keys that disagree, does.
 */
export function legacyUriProblem(tool) {
  const meta = tool?._meta ?? {};
  if (!Object.hasOwn(meta, 'ui/resourceUri')) return undefined;
  const legacy = meta['ui/resourceUri'];
  const nested = meta.ui?.resourceUri;
  if (nested === undefined) return { text: `${tool.name} declares its view only under the deprecated _meta["ui/resourceUri"]` };
  if (nested !== legacy) return { text: `${tool.name} declares two different views: _meta.ui.resourceUri ${JSON.stringify(nested)} and the deprecated _meta["ui/resourceUri"] ${JSON.stringify(legacy)?.slice(0, 60)}` };
  return undefined;
}

/** ext-apps 2.2.0 (2026-12-16): the display modes and entrypoint types the specification defines. */
export const DISPLAY_MODES = ['inline', 'fullscreen', 'pip'];
export const ENTRYPOINT_TYPES = ['global', 'thread'];

/**
 * What is wrong with a tool's `_meta.ui.entrypoints` (ext-apps 2.2.0), or undefined when it has
 * none. A host opens an entrypoint by calling the tool with `{}`. Returns { entries, problems },
 * each problem { level: 'fail' | 'warn', text }.
 */
export function entrypointProblems(tool) {
  const raw = tool?._meta?.ui?.entrypoints;
  if (raw === undefined) return undefined;
  const problems = [];
  if (!Array.isArray(raw)) {
    problems.push({ level: 'fail', text: `_meta.ui.entrypoints is ${JSON.stringify(raw)?.slice(0, 40)}, not a list` });
    return { entries: [], problems };
  }
  const entries = raw.filter((e) => e && typeof e === 'object' && !Array.isArray(e) && typeof e.type === 'string');
  const malformed = raw.length - entries.length;
  if (malformed) {
    problems.push({ level: 'fail', text: `${malformed} entr${malformed === 1 ? 'y is' : 'ies are'} not an object with a string "type" (a host that validates _meta.ui with the SDK schema drops the whole object, the view included)` });
  }
  const unknown = [...new Set(entries.map((e) => e.type).filter((t) => !ENTRYPOINT_TYPES.includes(t)))];
  if (unknown.length) problems.push({ level: 'warn', text: `unknown type(s) ${unknown.join(', ')}: hosts ignore them (the specification defines ${ENTRYPOINT_TYPES.join(' and ')})` });
  if (!uiUriOf(tool)) problems.push({ level: 'warn', text: 'the tool declares no UI resource, so its entrypoints have no effect' });
  if (!raw.length) problems.push({ level: 'warn', text: 'the list is empty' });
  const required = tool?.inputSchema?.required ?? [];
  if (required.length) problems.push({ level: 'fail', text: `a host opens it with {}, but the input schema requires ${required.join(', ')}` });
  return { entries, problems };
}

/**
 * What is wrong with a view resource's display modes (`_meta.ui.availableDisplayModes`,
 * `preferredDisplayMode`, ext-apps 2.2.0), or undefined when it declares neither.
 */
export function displayModeProblems(uiMeta) {
  const modes = uiMeta?.availableDisplayModes;
  const preferred = uiMeta?.preferredDisplayMode;
  if (modes === undefined && preferred === undefined) return undefined;
  const problems = [];
  if (modes !== undefined && !Array.isArray(modes)) problems.push({ level: 'fail', text: `availableDisplayModes is ${JSON.stringify(modes)?.slice(0, 40)}, not a list` });
  const list = Array.isArray(modes) ? modes : [];
  const unknown = list.filter((m) => !DISPLAY_MODES.includes(m));
  if (unknown.length) {
    problems.push({ level: 'warn', text: `unknown mode(s) ${unknown.map((m) => JSON.stringify(m)).join(', ')}: the specification defines ${DISPLAY_MODES.join(', ')}; hosts must ignore others, but the SDK's McpUiResourceMetaSchema rejects the whole _meta.ui (csp included) for one` });
  }
  if (Array.isArray(modes) && !modes.length) problems.push({ level: 'warn', text: 'availableDisplayModes is empty: no mode to show the view in' });
  if (preferred !== undefined) {
    if (!DISPLAY_MODES.includes(preferred)) problems.push({ level: 'warn', text: `preferredDisplayMode ${JSON.stringify(preferred)} is not a mode the specification defines` });
    else if (Array.isArray(modes) && !modes.includes(preferred)) problems.push({ level: 'fail', text: `preferredDisplayMode "${preferred}" is not in availableDisplayModes (it must be listed there)` });
  }
  return { modes: list, preferred, problems };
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
 * declares the domain in `_meta.ui.csp`. Only real tags count: a browser does not parse tags in
 * the text of a `<script>`, `<style>`, `<textarea>` or `<title>`, or in a comment, so a
 * `<script src=react>` in a code comment loads nothing (open-mcp-apps 0.10.1, 2026-12-20).
 */
export function viewReferences(html) {
  const absolute = new Set();
  const relative = new Set();
  const styles = [];
  const markup = html.replace(RAW_TEXT, (m, open, tag, body, close) => {
    if (!open) return ' ';
    if (tag.toLowerCase() === 'style') styles.push(body);
    return `${open}${close}`;
  });
  const attr = /<(script|link|img|iframe|source|video|audio)\b[^>]*?\s(src|href)\s*=\s*(["']?)([^"'\s>]+)\3/gi;
  for (const m of markup.matchAll(attr)) {
    const tag = m[1].toLowerCase();
    const value = m[4];
    if (tag === 'link' && !/\brel\s*=\s*["']?(stylesheet|preload|modulepreload|icon)/i.test(m[0])) continue;
    if (/^(data:|blob:|#|about:|javascript:)/i.test(value)) continue;
    if (/^(https?:)?\/\//i.test(value)) absolute.add(value.startsWith('//') ? `https:${value}` : value);
    else relative.add(value);
  }
  const css = styles.join('\n').replace(/\/\*[\s\S]*?\*\//g, ' ');
  for (const m of css.matchAll(/@import\s+(?:url\()?\s*["']?(https?:\/\/[^"')\s;]+)/gi)) absolute.add(m[1]);
  return { absolute: [...absolute], relative: [...relative] };
}

/** A comment, or a raw-text element with its text (the tokenizer reads them left to right). */
const RAW_TEXT = /<!--[\s\S]*?-->|(<(script|style|textarea|title)\b[^>]*>)([\s\S]*?)(<\/\2\s*>|$)/gi;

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
