// Arguments for a tool, generated from its input schema, for `npm run check:app`. The aim is input
// a real tool accepts without `--call`: valid formats (date, email, uri ...), strings inside their
// length and pattern, numbers inside their range and step, nested objects and lists filled, and the
// schema author's own defaults and examples first (including "for example Lisbon" in a description).
// Pure functions, no I/O.

const DAY_MS = 86_400_000;

function typesOf(schema) {
  const t = schema?.type;
  return Array.isArray(t) ? t : t ? [t] : [];
}

/** A local `$ref` ("#/$defs/x", "#/definitions/x", "#") resolved against the root schema. */
function deref(schema, root, depth = 0) {
  let s = schema;
  for (let i = 0; s && typeof s === 'object' && typeof s.$ref === 'string' && i < 8; i++) {
    if (!s.$ref.startsWith('#')) return {};
    let target = root;
    for (const raw of s.$ref.slice(1).split('/').filter(Boolean)) {
      target = target?.[decodeURIComponent(raw).replaceAll('~1', '/').replaceAll('~0', '~')];
    }
    if (!target || typeof target !== 'object') return {};
    const { $ref, ...rest } = s;
    s = Object.keys(rest).length ? { ...target, ...rest } : target;
  }
  return depth > 12 ? {} : s;
}

/** allOf folded into one schema: properties and required merged, the tightest bounds kept. */
function mergeAll(schema, root) {
  if (!Array.isArray(schema.allOf) || !schema.allOf.length) return schema;
  const { allOf, ...base } = schema;
  let out = { ...base };
  for (const part of allOf) {
    const p = mergeAll(deref(part, root), root);
    out = {
      ...p,
      ...out,
      properties: { ...(p.properties ?? {}), ...(out.properties ?? {}) },
      required: [...new Set([...(p.required ?? []), ...(out.required ?? [])])],
    };
    for (const k of ['minimum', 'minLength', 'minItems']) if (p[k] !== undefined) out[k] = Math.max(out[k] ?? -Infinity, p[k]);
    for (const k of ['maximum', 'maxLength', 'maxItems']) if (p[k] !== undefined) out[k] = Math.min(out[k] ?? Infinity, p[k]);
  }
  return out;
}

function isoDate(now, days = 30) {
  return new Date(now.getTime() + days * DAY_MS).toISOString().slice(0, 10);
}

/** Values for the `format`s hosts and SDKs emit; a tool that validates the format accepts these. */
function formatValue(format, now) {
  switch (format) {
    case 'date': return isoDate(now);
    case 'date-time': return `${isoDate(now)}T09:00:00Z`;
    case 'time': return '09:00:00';
    case 'duration': return 'P1D';
    case 'email': case 'idn-email': return 'test@example.com';
    case 'uri': case 'url': case 'iri': return 'https://example.com/';
    case 'uri-reference': case 'iri-reference': return 'https://example.com/';
    case 'uri-template': return 'https://example.com/{id}';
    case 'uuid': return '123e4567-e89b-42d3-a456-426614174000';
    case 'hostname': case 'idn-hostname': return 'example.com';
    case 'ipv4': return '192.0.2.1';
    case 'ipv6': return '2001:db8::1';
    case 'json-pointer': return '/example';
    case 'relative-json-pointer': return '0';
    case 'regex': return '^example$';
    case 'byte': return 'ZXhhbXBsZQ==';
    default: return undefined;
  }
}

/**
 * Example values a description offers: `for example Lisbon`, `e.g. "Tokyo, Kyoto"`, `such as
 * food, history`, `Example: 2026-01-31`. Quoted examples are taken whole; others up to the first
 * comma, full stop, semicolon or bracket.
 */
export function descriptionExamples(text) {
  if (typeof text !== 'string') return [];
  const out = [];
  const marker = /(?:\bfor (?:example|instance)\b|\be\.g\.|\bsuch as\b|\bexamples?\s*:|\bex\.?\s*:|\blike(?=\s*["“'`]))\s*:?\s*/gi;
  for (const m of text.matchAll(marker)) {
    const rest = text.slice(m.index + m[0].length);
    const quoted = /^["“'`]([^"”'`\n]{1,200})["”'`]/.exec(rest);
    const plain = /^([^,;.()\n"“”`]{1,200}?)\s*(?=[,;()\n]|\.(?:\s|$)|\s+(?:or|and)\s|$)/.exec(rest);
    const value = (quoted?.[1] ?? plain?.[1] ?? '').trim();
    if (value) out.push(value);
  }
  return out;
}

/** Plausible values for a string field from its name, tried after the schema's own hints. */
function nameHints(name, now) {
  // The name's words: "startDate" -> start, date; "user_email" -> user, email.
  const words = String(name ?? '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  const has = (...hints) => hints.some((h) => words.includes(h));
  if (has('email', 'mail')) return ['test@example.com'];
  if (has('url', 'uri', 'link', 'href', 'website', 'homepage')) return ['https://example.com/'];
  if (has('datetime', 'timestamp')) return [`${isoDate(now)}T09:00:00Z`];
  if (has('date', 'day', 'birthday')) return [isoDate(now)];
  if (has('time')) return ['09:00'];
  if (has('city', 'destination', 'place', 'location', 'where')) return ['Lisbon'];
  if (has('country')) return ['Portugal'];
  if (has('lang', 'language', 'locale')) return ['en'];
  if (has('currency')) return ['USD'];
  if (has('color', 'colour')) return ['#3366cc'];
  if (has('phone', 'tel')) return ['+15555550100'];
  if (has('zip', 'postcode', 'postal')) return ['94105'];
  if (has('uuid', 'guid')) return ['123e4567-e89b-42d3-a456-426614174000'];
  if (has('name', 'title', 'label')) return ['Example'];
  return [];
}

function compile(pattern) {
  if (typeof pattern !== 'string') return undefined;
  try {
    return new RegExp(pattern, 'u');
  } catch {
    try {
      return new RegExp(pattern);
    } catch {
      return undefined;
    }
  }
}

/**
 * A string matching a regular expression, for the patterns schemas use (classes, escapes, groups,
 * alternation, quantifiers). `extra` repeats each open-ended quantifier that many more times, so a
 * caller can lengthen the result to reach a minLength. Undefined for what it cannot follow.
 */
export function stringFromPattern(pattern, extra = 0) {
  if (typeof pattern !== 'string' || pattern.length > 2000) return undefined;
  let i = 0;
  const src = pattern;
  const fail = () => {
    throw new Error('unsupported');
  };
  const escapeChar = (c) => ({ d: '1', D: 'a', w: 'a', W: '-', s: ' ', S: 'a', n: '\n', t: '\t', r: '\r', f: '\f', v: '\v', b: '', B: '' })[c];
  function escape(inClass) {
    const c = src[i++];
    if (c === undefined) fail();
    if (c === 'u' && src[i] === '{') {
      const end = src.indexOf('}', i);
      const cp = parseInt(src.slice(i + 1, end), 16);
      i = end + 1;
      return String.fromCodePoint(cp);
    }
    if (c === 'u' || c === 'x') {
      const len = c === 'u' ? 4 : 2;
      const hex = src.slice(i, i + len);
      i += len;
      return String.fromCharCode(parseInt(hex, 16));
    }
    if (c === 'p' || c === 'P') {
      const end = src.indexOf('}', i);
      i = end + 1;
      return c === 'p' ? 'a' : '1';
    }
    if (/[1-9]/.test(c) && !inClass) fail(); // back-references
    const mapped = escapeChar(c);
    return mapped === undefined ? c : mapped;
  }
  function charClass() {
    const negated = src[i] === '^';
    if (negated) i++;
    const members = []; // [from, to] code points, or single chars as [c, c]
    let first = true;
    while (i < src.length && (src[i] !== ']' || first)) {
      first = false;
      let lo;
      if (src[i] === '\\') {
        i++;
        const c = src[i];
        if ('dwsDWS'.includes(c)) {
          i++;
          members.push({ cls: c });
          continue;
        }
        lo = escape(true);
      } else lo = src[i++];
      if (src[i] === '-' && src[i + 1] && src[i + 1] !== ']') {
        i++;
        const hi = src[i] === '\\' ? (i++, escape(true)) : src[i++];
        members.push({ from: lo.codePointAt(0), to: hi.codePointAt(0) });
      } else members.push({ from: lo.codePointAt(0), to: lo.codePointAt(0) });
    }
    if (src[i] !== ']') fail();
    i++;
    const inSet = (ch) => {
      const cp = ch.codePointAt(0);
      return members.some((m) => (m.cls ? new RegExp(`\\${m.cls}`).test(ch) : cp >= m.from && cp <= m.to));
    };
    if (negated) {
      const pick = [...'axA1-_ .'].find((ch) => !inSet(ch));
      if (pick === undefined) fail();
      return pick;
    }
    // Prefer a letter or digit when the class has one: "[a-zA-Z0-9_-]" gives "a", not "-".
    const pick = [...'aA1x0'].find((ch) => inSet(ch));
    if (pick) return pick;
    const m = members[0];
    if (!m) fail();
    return m.cls ? escapeChar(m.cls) : String.fromCodePoint(m.from);
  }
  function atom() {
    const c = src[i++];
    if (c === '(') {
      let lookaround = false;
      if (src[i] === '?') {
        if (src[i + 1] === ':') i += 2;
        else if (src[i + 1] === '=' || src[i + 1] === '!') {
          lookaround = true;
          i += 2;
        } else if (src[i + 1] === '<' && src[i + 2] !== '=' && src[i + 2] !== '!') i = src.indexOf('>', i) + 1;
        else if (src[i + 1] === '<') {
          lookaround = true;
          i += 3;
        } else fail();
      }
      const inner = alternation();
      if (src[i] !== ')') fail();
      i++;
      return lookaround ? '' : inner;
    }
    if (c === '[') return charClass();
    if (c === '\\') return escape(false);
    if (c === '.') return 'a';
    if (c === '^' || c === '$') return '';
    if (c === undefined || c === ')' || c === '|') fail();
    return c;
  }
  function quantifier() {
    const c = src[i];
    let min = 1;
    let max = 1;
    if (c === '*') [min, max] = [0, Infinity];
    else if (c === '+') [min, max] = [1, Infinity];
    else if (c === '?') [min, max] = [0, 1];
    else if (c === '{') {
      const m = /^\{(\d+)(,(\d*))?\}/.exec(src.slice(i));
      if (!m) return { min, max };
      min = Number(m[1]);
      max = m[2] === undefined ? min : m[3] === '' ? Infinity : Number(m[3]);
      i += m[0].length - 1;
    } else return { min, max };
    i++;
    if (src[i] === '?' || src[i] === '+') i++;
    return { min, max };
  }
  function sequence() {
    let out = '';
    while (i < src.length && src[i] !== '|' && src[i] !== ')') {
      const piece = atom();
      const { min, max } = quantifier();
      // The generator is deterministic, so a repeated group or class repeats its one result.
      out += piece.repeat(Math.min(max, min + (max > min ? extra : 0)));
    }
    return out;
  }
  function alternation() {
    const alts = [sequence()];
    while (src[i] === '|') {
      i++;
      alts.push(sequence());
    }
    return alts[0];
  }
  try {
    const out = alternation();
    if (i !== src.length) return undefined;
    return out;
  } catch {
    return undefined;
  }
}

function fitsString(value, schema, re) {
  if (typeof value !== 'string') return false;
  const len = [...value].length;
  if (schema.minLength !== undefined && len < schema.minLength) return false;
  if (schema.maxLength !== undefined && len > schema.maxLength) return false;
  return re ? re.test(value) : true;
}

function stringValue(schema, ctx) {
  const re = compile(schema.pattern);
  const candidates = [
    formatValue(schema.format, ctx.now),
    ...descriptionExamples(schema.description),
    ...descriptionExamples(ctx.parentDescription),
    ...nameHints(ctx.name, ctx.now),
  ].filter((v) => typeof v === 'string');
  for (const c of candidates) if (fitsString(c, schema, re)) return c;
  if (schema.pattern) {
    for (const extra of [0, 1, 2, 4, 8, 16, 32, 64]) {
      const s = stringFromPattern(schema.pattern, extra);
      if (s !== undefined && fitsString(s, schema, re)) return s;
    }
  }
  // Fit the best candidate (or a plain word) to the length limits.
  const min = schema.minLength ?? 0;
  const max = schema.maxLength ?? Infinity;
  let base = candidates.find((c) => !re || re.test(c)) ?? 'example';
  if ([...base].length > max) base = [...base].slice(0, max).join('');
  while ([...base].length < min) base += base.length ? base : 'x';
  return [...base].slice(0, Math.max(min, Math.min(max, [...base].length))).join('');
}

function numberValue(schema, integer) {
  const step = typeof schema.multipleOf === 'number' && schema.multipleOf > 0 ? schema.multipleOf : integer ? 1 : undefined;
  const nudge = step ?? (integer ? 1 : 0.5);
  let lo = -Infinity;
  let hi = Infinity;
  if (typeof schema.minimum === 'number') lo = schema.exclusiveMinimum === true ? schema.minimum + nudge : schema.minimum;
  if (typeof schema.exclusiveMinimum === 'number') lo = Math.max(lo, schema.exclusiveMinimum + (integer || step ? nudge : Math.min(1, nudge)));
  if (typeof schema.maximum === 'number') hi = schema.exclusiveMaximum === true ? schema.maximum - nudge : schema.maximum;
  if (typeof schema.exclusiveMaximum === 'number') hi = Math.min(hi, schema.exclusiveMaximum - (integer || step ? nudge : Math.min(1, nudge)));
  // 1 when allowed (a count, a page, a month), otherwise the nearest bound.
  let v = 1 >= lo && 1 <= hi ? 1 : lo > 1 ? lo : hi;
  if (integer) v = v === lo ? Math.ceil(v) : Math.floor(v);
  if (step) {
    const up = Math.ceil(v / step - 1e-9) * step;
    const down = Math.floor(v / step + 1e-9) * step;
    v = up <= hi ? up : down >= lo ? down : v;
    v = Number(v.toFixed(10));
  }
  if (!Number.isFinite(v)) v = 1;
  if (lo > -Infinity && hi < Infinity && (v < lo || v > hi)) v = integer ? Math.ceil(lo) : (lo + hi) / 2;
  return v;
}

function pickBranch(subs, root) {
  const branches = subs.map((s) => deref(s, root)).filter((s) => !(typesOf(s).length === 1 && typesOf(s)[0] === 'null'));
  return branches[0];
}

/**
 * A value for `schema`. `ctx`: { root, mode: 'required' | 'full', now, name (the property name),
 * parentDescription (the description of a list or union that holds this value), depth }.
 */
export function sampleValue(schema, ctx = {}) {
  const c = { root: schema, mode: 'required', now: new Date(), depth: 0, ...ctx };
  if (c.depth > 8) return null;
  let s = deref(schema, c.root);
  if (!s || typeof s !== 'object') return 'example';
  s = mergeAll(s, c.root);
  if (s.const !== undefined) return s.const;
  if (s.default !== undefined) return s.default;
  if (Array.isArray(s.examples) && s.examples.length) return s.examples[0];
  if (s.example !== undefined) return s.example;
  if (Array.isArray(s.enum) && s.enum.length) return s.enum.find((v) => v !== null) ?? s.enum[0];
  for (const key of ['anyOf', 'oneOf']) {
    if (!Array.isArray(s[key])) continue;
    const branch = pickBranch(s[key], c.root);
    if (branch) {
      const { [key]: _, ...outer } = s;
      return sampleValue({ ...outer, ...branch }, { ...c, depth: c.depth + 1, parentDescription: s.description ?? c.parentDescription });
    }
  }
  let type = typesOf(s).find((t) => t !== 'null');
  if (!type) {
    if (s.properties || s.required || s.additionalProperties) type = 'object';
    else if (s.items || s.prefixItems) type = 'array';
    else if (['minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum', 'multipleOf'].some((k) => k in s)) type = 'number';
    else type = 'string';
  }
  const next = { ...c, depth: c.depth + 1 };
  switch (type) {
    case 'string':
      return stringValue(s, c);
    case 'integer':
      return numberValue(s, true);
    case 'number':
      return numberValue(s, false);
    case 'boolean':
      return false;
    case 'null':
      return null;
    case 'array': {
      const max = s.maxItems ?? Infinity;
      const n = Math.min(max, Math.max(s.minItems ?? 0, 1));
      const prefix = Array.isArray(s.prefixItems) ? s.prefixItems : Array.isArray(s.items) ? s.items : [];
      const itemSchema = Array.isArray(s.items) ? s.additionalItems : s.items;
      const out = [];
      for (let k = 0; k < n; k++) {
        const sub = prefix[k] ?? itemSchema;
        const itemCtx = { ...next, name: c.name, parentDescription: s.description ?? c.parentDescription };
        let v = sub === undefined || sub === true ? 'example' : sampleValue(sub, itemCtx);
        if (s.uniqueItems && out.some((o) => JSON.stringify(o) === JSON.stringify(v))) v = distinctItem(sub, v, k, c.root);
        out.push(v);
      }
      return out;
    }
    case 'object':
    default:
      return objectValue(s, next);
  }
}

/** Another value for a uniqueItems list: the next enum value, a numbered string, a larger number. */
function distinctItem(sub, v, k, root) {
  const s = deref(sub, root) ?? {};
  if (Array.isArray(s.enum) && s.enum.length > k) return s.enum[k];
  if (typeof v === 'string') return `${v}${k + 1}`.slice(0, s.maxLength ?? Infinity);
  if (typeof v === 'number') return v + k * (s.multipleOf ?? 1);
  return v;
}

function objectValue(s, ctx) {
  const out = {};
  const props = s.properties ?? {};
  const names = ctx.mode === 'full' ? [...new Set([...(s.required ?? []), ...Object.keys(props)])] : (s.required ?? []);
  for (const name of names) {
    const sub = props[name] ?? (typeof s.additionalProperties === 'object' ? s.additionalProperties : {});
    out[name] = sampleValue(sub, { ...ctx, name });
  }
  const minProps = s.minProperties ?? 0;
  for (let k = 0; Object.keys(out).length < minProps && k < 50; k++) {
    const extra = Object.keys(props).find((p) => !(p in out));
    if (extra) out[extra] = sampleValue(props[extra], { ...ctx, name: extra });
    else out[`key${k + 1}`] = sampleValue(typeof s.additionalProperties === 'object' ? s.additionalProperties : {}, { ...ctx, name: `key${k + 1}` });
  }
  return out;
}

/**
 * Arguments for a tool's input schema. `mode: 'required'` (the default) fills the required
 * properties, recursively; `mode: 'full'` fills every property, for tools that need one of several
 * optional fields. `now` fixes the clock for dates (a date is 30 days after it).
 */
export function sampleArgs(schema, { mode = 'required', now = new Date() } = {}) {
  const root = schema ?? {};
  const s = mergeAll(deref(root, root), root);
  const value = objectValue(s, { root, mode, now, depth: 0 });
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}
