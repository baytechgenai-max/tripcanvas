// A trip in a link: the request a plan needs, packed into a short token that rides in a page's
// fragment (`view.html#t=<token>`) and never reaches a server until the page plans it.
//
// Layout (bytes): one version byte, the request as compact JSON (short keys), then a 4-byte CRC-32
// of both; the whole thing as unpadded base64url. No clock, no randomness: the same request always
// gives the same token, and nothing here reads or writes anything but its argument.
//
// The view uses this module too (frontend/src/ui/share.ts imports it), so a link written by the
// CLI and read by the page can never drift apart. Every input from a link is untrusted: the
// decoder returns an error object instead of throwing, and checks the version, the checksum, the
// size and every field before the planner sees it.
import type { BudgetTier, Pace, Trip } from './types.js';

/** Bumped when the payload changes shape; the decoder refuses anything it does not know. */
export const SHARE_VERSION = 1;
/** Where TripCanvas lives: the demo hosts the view and the server, so a link needs nothing else. */
export const SHARE_BASE = 'https://tripcanvas-30u.pages.dev/';
/** Longer than any legal request (12 city names, 40 interests) and still a URL a chat can carry. */
export const SHARE_MAX_TOKEN = 2048;
/** The planner's own limits, restated here so a link cannot ask for more than a tool call can. */
export const SHARE_MAX_CITIES = 12;
export const SHARE_MAX_DAYS = 60;
export const SHARE_MAX_INTERESTS = 40;
const SHARE_MAX_NAME = 80;
const SHARE_MAX_TEXT = 200;

const TIERS: readonly BudgetTier[] = ['budget', 'mid', 'luxury'];
const PACES: readonly Pace[] = ['relaxed', 'balanced', 'packed'];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const ID_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;

/** One city as the link carries it: the dataset id, the name that was shown, and its days. */
export interface ShareCity {
  id: string;
  name: string;
  days?: number;
}

/** The inputs of a planned trip, as a link carries them (the trip's own echoed request). */
export interface ShareRequest {
  cities: ShareCity[];
  days?: number;
  startDate?: string;
  travelers?: number;
  style?: BudgetTier;
  pace?: Pace;
  budgetUSD?: number;
  interests?: string[];
  travelMode?: 'auto' | 'train';
  month?: number;
  /** False when the route was already fixed (a plan echoes the order it used), so it is not re-ordered. */
  optimizeRoute?: boolean;
}

export type ShareErrorCode = 'empty' | 'too-long' | 'base64' | 'short' | 'version' | 'checksum' | 'payload' | 'field';

export type ShareDecoded = { ok: true; request: ShareRequest } | { ok: false; code: ShareErrorCode; error: string };

// ---------- base64url (no Buffer, no atob: the same code in Node and in the view) ----------

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

function toBase64Url(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i]!;
    const b = i + 1 < bytes.length ? bytes[i + 1]! : undefined;
    const c = i + 2 < bytes.length ? bytes[i + 2]! : undefined;
    const n = (a << 16) | ((b ?? 0) << 8) | (c ?? 0);
    out += B64[(n >>> 18) & 63]! + B64[(n >>> 12) & 63]!;
    if (b !== undefined) out += B64[(n >>> 6) & 63]!;
    if (c !== undefined) out += B64[n & 63]!;
  }
  return out;
}

/** Unpadded base64url to bytes; undefined on any character outside the alphabet or a bad length. */
function fromBase64Url(text: string): Uint8Array | undefined {
  // A group of one character cannot carry a whole byte, so it is never produced by the encoder.
  if (text.length % 4 === 1) return undefined;
  const out = new Uint8Array(Math.floor((text.length * 6) / 8));
  let bits = 0;
  let value = 0;
  let at = 0;
  for (const ch of text) {
    const i = B64.indexOf(ch);
    if (i < 0) return undefined;
    value = ((value << 6) | i) & 0xffffff;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[at++] = (value >>> bits) & 0xff;
    }
  }
  // The leftovers must be zero: otherwise two different strings would decode to the same bytes.
  if (bits > 0 && (value & ((1 << bits) - 1)) !== 0) return undefined;
  return out.subarray(0, at);
}

// ---------- CRC-32 (IEEE 802.3): a short, versionless checksum, not a signature ----------

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const byte of bytes) c = CRC_TABLE[(c ^ byte) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// ---------- validation ----------

const isInt = (n: unknown, lo: number, hi: number): n is number =>
  typeof n === 'number' && Number.isInteger(n) && n >= lo && n <= hi;

function isRealDate(s: string): boolean {
  if (!DATE_RE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** The request as it is sent: throws with a plain message when it could not be planned anyway. */
export function checkShareRequest(request: ShareRequest): ShareRequest {
  if (!request || !Array.isArray(request.cities) || !request.cities.length) throw new Error('a share link needs at least one city');
  if (request.cities.length > SHARE_MAX_CITIES) throw new Error(`a share link holds at most ${SHARE_MAX_CITIES} cities`);
  const seen = new Set<string>();
  const cities: ShareCity[] = request.cities.map((c) => {
    if (!c || typeof c.id !== 'string' || !ID_RE.test(c.id)) throw new Error('a city id must be lowercase letters, digits and dashes');
    if (seen.has(c.id)) throw new Error(`the city ${c.id} is listed twice`);
    seen.add(c.id);
    if (typeof c.name !== 'string' || !c.name.trim() || c.name.length > SHARE_MAX_NAME) throw new Error('a city needs a name of at most 80 characters');
    if (c.days !== undefined && !isInt(c.days, 1, SHARE_MAX_DAYS)) throw new Error(`a city's days must be from 1 to ${SHARE_MAX_DAYS}`);
    return { id: c.id, name: c.name, ...(c.days !== undefined ? { days: c.days } : {}) };
  });
  if (request.days !== undefined && !isInt(request.days, 1, SHARE_MAX_DAYS)) throw new Error(`days must be from 1 to ${SHARE_MAX_DAYS}`);
  if (request.startDate !== undefined && (typeof request.startDate !== 'string' || !isRealDate(request.startDate))) {
    throw new Error('startDate must be a real date as YYYY-MM-DD');
  }
  if (request.travelers !== undefined && !isInt(request.travelers, 1, 12)) throw new Error('travelers must be from 1 to 12');
  if (request.style !== undefined && !TIERS.includes(request.style)) throw new Error('style must be budget, mid or luxury');
  if (request.pace !== undefined && !PACES.includes(request.pace)) throw new Error('pace must be relaxed, balanced or packed');
  if (request.budgetUSD !== undefined && !(typeof request.budgetUSD === 'number' && Number.isFinite(request.budgetUSD) && request.budgetUSD > 0 && request.budgetUSD <= 1e9)) {
    throw new Error('budgetUSD must be a positive number of US dollars');
  }
  if (request.month !== undefined && !isInt(request.month, 1, 12)) throw new Error('month must be from 1 to 12');
  if (request.travelMode !== undefined && request.travelMode !== 'auto' && request.travelMode !== 'train') throw new Error('travelMode must be auto or train');
  if (request.optimizeRoute !== undefined && typeof request.optimizeRoute !== 'boolean') throw new Error('optimizeRoute must be true or false');
  let interests: string[] | undefined;
  if (request.interests !== undefined) {
    if (!Array.isArray(request.interests) || request.interests.length > SHARE_MAX_INTERESTS) throw new Error(`interests must be a list of at most ${SHARE_MAX_INTERESTS}`);
    interests = request.interests.map((t) => {
      if (typeof t !== 'string' || !t.trim() || t.length > SHARE_MAX_TEXT) throw new Error('an interest must be text of at most 200 characters');
      return t;
    });
  }
  return {
    cities,
    ...(request.days !== undefined ? { days: request.days } : {}),
    ...(request.startDate !== undefined ? { startDate: request.startDate } : {}),
    ...(request.travelers !== undefined ? { travelers: request.travelers } : {}),
    ...(request.style !== undefined ? { style: request.style } : {}),
    ...(request.pace !== undefined ? { pace: request.pace } : {}),
    ...(request.budgetUSD !== undefined ? { budgetUSD: request.budgetUSD } : {}),
    ...(interests !== undefined ? { interests } : {}),
    ...(request.travelMode !== undefined ? { travelMode: request.travelMode } : {}),
    ...(request.month !== undefined ? { month: request.month } : {}),
    ...(request.optimizeRoute !== undefined ? { optimizeRoute: request.optimizeRoute } : {}),
  };
}

// ---------- the token ----------

/**
 * The payload. Arrays of arrays keep it small; keys are one letter; values the defaults would give
 * are left out (travelers 2, pace balanced, month when a start date already says it, the route
 * order when it was optimised). Field order is fixed, so the token is stable.
 */
function payloadOf(request: ShareRequest): string {
  const r = checkShareRequest(request);
  const o: Record<string, unknown> = {
    c: r.cities.map((c) => (c.days === undefined ? [c.id, c.name] : [c.id, c.name, c.days])),
  };
  if (r.days !== undefined) o.d = r.days;
  if (r.startDate !== undefined) o.s = r.startDate;
  if (r.travelers !== undefined && r.travelers !== 2) o.n = r.travelers;
  if (r.style !== undefined) o.y = r.style;
  if (r.pace !== undefined && r.pace !== 'balanced') o.p = r.pace;
  if (r.budgetUSD !== undefined) o.b = r.budgetUSD;
  if (r.interests?.length) o.i = r.interests;
  if (r.travelMode !== undefined) o.t = r.travelMode;
  if (r.month !== undefined && r.startDate === undefined) o.m = r.month;
  if (r.optimizeRoute === false) o.r = 0;
  return JSON.stringify(o);
}

/** Packs a request into a token. Throws (with a plain message) for a request that cannot be planned. */
export function encodeShare(request: ShareRequest): string {
  const payload = new TextEncoder().encode(payloadOf(request));
  const bytes = new Uint8Array(1 + payload.length + 4);
  bytes[0] = SHARE_VERSION;
  bytes.set(payload, 1);
  const crc = crc32(bytes.subarray(0, bytes.length - 4));
  const at = bytes.length - 4;
  bytes[at] = (crc >>> 24) & 0xff;
  bytes[at + 1] = (crc >>> 16) & 0xff;
  bytes[at + 2] = (crc >>> 8) & 0xff;
  bytes[at + 3] = crc & 0xff;
  const token = toBase64Url(bytes);
  if (token.length > SHARE_MAX_TOKEN) {
    throw new Error(`that trip needs ${token.length} characters and a share link holds ${SHARE_MAX_TOKEN}`);
  }
  return token;
}

function fail(code: ShareErrorCode, error: string): ShareDecoded {
  return { ok: false, code, error };
}

/** Reads a token back. Never throws: a link someone typed or cut short comes back as an error. */
export function decodeShare(token: unknown): ShareDecoded {
  try {
    if (typeof token !== 'string') return fail('empty', 'There is no share token here.');
    const text = token.trim();
    if (!text) return fail('empty', 'The share token is empty.');
    if (text.length > SHARE_MAX_TOKEN) return fail('too-long', `The share token is ${text.length} characters; a TripCanvas share token is at most ${SHARE_MAX_TOKEN}.`);
    if (!/^[A-Za-z0-9_-]+$/.test(text)) {
      return fail('base64', 'The share token has characters that are not part of a share link (only A-Z, a-z, 0-9, - and _). Check that the whole link was copied.');
    }
    const bytes = fromBase64Url(text);
    if (!bytes) return fail('base64', 'The share token is not readable as a share link. Check that the whole link was copied.');
    // Version, at least an empty JSON object, and the checksum.
    if (bytes.length < 1 + 2 + 4) return fail('short', 'The share token is too short to be a TripCanvas share link.');
    const version = bytes[0]!;
    if (version !== SHARE_VERSION) return fail('version', `This share link is version ${version}; this TripCanvas reads version ${SHARE_VERSION}. Update TripCanvas, or make a new link.`);
    const body = bytes.subarray(0, bytes.length - 4);
    const at = bytes.length - 4;
    const stored = ((bytes[at]! << 24) | (bytes[at + 1]! << 16) | (bytes[at + 2]! << 8) | bytes[at + 3]!) >>> 0;
    if (crc32(body) !== stored) return fail('checksum', 'The share token is damaged: its checksum does not match. Copy the whole link again, or make a new one.');
    let raw: unknown;
    try {
      raw = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(1, bytes.length - 4)));
    } catch {
      return fail('payload', 'The share token is damaged: the trip inside it could not be read.');
    }
    return readPayload(raw);
  } catch {
    // Everything above is written not to throw; this is the last line for anything unforeseen
    // (an engine without TextDecoder, a hostile object). A link never takes the page down.
    return fail('payload', 'The share token is damaged: the trip inside it could not be read.');
  }
}

function readPayload(raw: unknown): ShareDecoded {
  const o = raw as Record<string, unknown> | null;
  if (!o || typeof o !== 'object' || Array.isArray(o)) return fail('payload', 'The share token is damaged: it does not carry a trip.');
  const bad = (what: string) => fail('field', `The share token is damaged: ${what}.`);
  if (!Array.isArray(o.c)) return bad('it has no cities');
  if (o.c.length < 1 || o.c.length > SHARE_MAX_CITIES) return bad(`it must list 1 to ${SHARE_MAX_CITIES} cities`);
  const cities: ShareCity[] = [];
  for (const entry of o.c) {
    if (!Array.isArray(entry) || entry.length < 2 || entry.length > 3) return bad('a city is not [id, name] with an optional day count');
    const [id, name, days] = entry;
    if (typeof id !== 'string' || !ID_RE.test(id)) return bad('a city id is not letters, digits and dashes');
    if (typeof name !== 'string' || !name || name.length > SHARE_MAX_NAME) return bad('a city name is missing or too long');
    if (entry.length === 3 && !isInt(days, 1, SHARE_MAX_DAYS)) return bad(`a city's days must be from 1 to ${SHARE_MAX_DAYS}`);
    cities.push({ id, name, ...(entry.length === 3 ? { days: days as number } : {}) });
  }
  const request: ShareRequest = { cities };
  if (o.d !== undefined) {
    if (!isInt(o.d, 1, SHARE_MAX_DAYS)) return bad(`days must be from 1 to ${SHARE_MAX_DAYS}`);
    request.days = o.d;
  }
  if (o.s !== undefined) {
    if (typeof o.s !== 'string' || !isRealDate(o.s)) return bad('the start date is not a real date as YYYY-MM-DD');
    request.startDate = o.s;
  }
  if (o.n !== undefined) {
    if (!isInt(o.n, 1, 12)) return bad('travelers must be from 1 to 12');
    request.travelers = o.n;
  }
  if (o.y !== undefined) {
    if (typeof o.y !== 'string' || !TIERS.includes(o.y as BudgetTier)) return bad('the budget tier is not budget, mid or luxury');
    request.style = o.y as BudgetTier;
  }
  if (o.p !== undefined) {
    if (typeof o.p !== 'string' || !PACES.includes(o.p as Pace)) return bad('the pace is not relaxed, balanced or packed');
    request.pace = o.p as Pace;
  }
  if (o.b !== undefined) {
    if (typeof o.b !== 'number' || !Number.isFinite(o.b) || o.b <= 0 || o.b > 1e9) return bad('the budget is not a positive number of US dollars');
    request.budgetUSD = o.b;
  }
  if (o.i !== undefined) {
    if (!Array.isArray(o.i) || o.i.length > SHARE_MAX_INTERESTS) return bad(`interests must be a list of at most ${SHARE_MAX_INTERESTS}`);
    const interests: string[] = [];
    for (const t of o.i) {
      if (typeof t !== 'string' || !t || t.length > SHARE_MAX_TEXT) return bad('an interest is missing or too long');
      interests.push(t);
    }
    if (interests.length) request.interests = interests;
  }
  if (o.t !== undefined) {
    if (o.t !== 'auto' && o.t !== 'train') return bad('the travel mode is not auto or train');
    request.travelMode = o.t;
  }
  if (o.m !== undefined) {
    if (!isInt(o.m, 1, 12)) return bad('the month must be from 1 to 12');
    request.month = o.m;
  }
  if (o.r !== undefined) {
    if (o.r !== 0 && o.r !== 1) return bad('the route flag is not 0 or 1');
    request.optimizeRoute = o.r === 1;
  }
  return { ok: true, request };
}

/**
 * The request in a token for the view: the same version, size, base64, checksum and JSON checks as
 * decodeShare, and the shape of the fields, but none of the long error messages — the view only
 * needs the trip, and plan_trip's own schema refuses anything a link should not ask for. Returns
 * undefined for anything that does not decode.
 */
export function readShareRequest(token: unknown): ShareRequest | undefined {
  if (typeof token !== 'string') return;
  const text = token.trim();
  if (!text || text.length > SHARE_MAX_TOKEN) return;
  const bytes = fromBase64Url(text);
  if (!bytes || bytes.length < 7 || bytes[0] !== SHARE_VERSION) return;
  const at = bytes.length - 4;
  const stored = ((bytes[at]! << 24) | (bytes[at + 1]! << 16) | (bytes[at + 2]! << 8) | bytes[at + 3]!) >>> 0;
  if (crc32(bytes.subarray(0, at)) !== stored) return;
  let raw: unknown;
  try {
    raw = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(1, at)));
  } catch {
    return;
  }
  const o = raw as Record<string, unknown> | null;
  if (!o || !Array.isArray(o.c) || !o.c.length || o.c.length > SHARE_MAX_CITIES) return;
  const cities: ShareCity[] = [];
  for (const e of o.c as unknown[]) {
    if (!Array.isArray(e) || e.length < 2 || e.length > 3 || typeof e[0] !== 'string' || typeof e[1] !== 'string' || (e.length === 3 && typeof e[2] !== 'number')) return;
    cities.push({ id: e[0], name: e[1], ...(e.length === 3 ? { days: e[2] as number } : {}) });
  }
  const request: ShareRequest = { cities };
  if (typeof o.d === 'number') request.days = o.d;
  if (typeof o.s === 'string') request.startDate = o.s;
  if (typeof o.n === 'number') request.travelers = o.n;
  if (typeof o.y === 'string') request.style = o.y as BudgetTier;
  if (typeof o.p === 'string') request.pace = o.p as Pace;
  if (typeof o.b === 'number') request.budgetUSD = o.b;
  if (Array.isArray(o.i) && o.i.length) request.interests = o.i as string[];
  if (o.t === 'auto' || o.t === 'train') request.travelMode = o.t;
  if (typeof o.m === 'number') request.month = o.m;
  if (o.r === 0 || o.r === 1) request.optimizeRoute = o.r === 1;
  return request;
}

// ---------- links, trips and the planner ----------

/** `view.html#t=<token>` under a base; the base is checked and given its trailing slash. */
export function shareUrl(token: string, base: string = SHARE_BASE): string {
  return `${normalizeShareBase(base)}view.html#t=${token}`;
}

/** A base for share links: http(s), no query or fragment, a trailing slash. Throws a plain message. */
export function normalizeShareBase(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`--base needs a full address such as ${SHARE_BASE}, not "${raw}"`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('--base must start with http:// or https://');
  if (url.search || url.hash) throw new Error('--base cannot have a query string or a fragment');
  if (!url.pathname.endsWith('/')) url.pathname += '/';
  return url.href;
}

/**
 * The token in a share link: a whole URL, a `#t=` fragment or the bare token. Undefined when the
 * text is a link with no `#t=` part (the caller can then say so rather than call it a bad token).
 */
export function shareTokenFromText(text: string): string | undefined {
  const trimmed = text.trim();
  const at = trimmed.indexOf('#t=');
  if (at >= 0) {
    const rest = trimmed.slice(at + 3);
    const end = rest.search(/[&#\s]/);
    return end < 0 ? rest : rest.slice(0, end);
  }
  if (/^https?:\/\//i.test(trimmed)) return undefined;
  return trimmed;
}

/** The request a planned trip came from, as the trip's own echoed request describes it. */
export function shareRequestFromTrip(trip: Trip): ShareRequest {
  const names = new Map(trip.cities.map((c) => [c.id, c.name]));
  const r = trip.request;
  return {
    cities: r.destinations.map((d) => ({
      id: d.query,
      name: names.get(d.query) ?? d.query,
      ...(d.days !== undefined ? { days: d.days } : {}),
    })),
    ...(r.days !== undefined ? { days: r.days } : {}),
    ...(r.startDate !== undefined ? { startDate: r.startDate } : {}),
    ...(r.travelers !== undefined ? { travelers: r.travelers } : {}),
    ...(r.style !== undefined ? { style: r.style } : {}),
    ...(r.pace !== undefined ? { pace: r.pace } : {}),
    ...(r.budgetUSD !== undefined ? { budgetUSD: r.budgetUSD } : {}),
    ...(r.interests?.length ? { interests: r.interests } : {}),
    ...(r.travelMode !== undefined ? { travelMode: r.travelMode } : {}),
    ...(r.month !== undefined ? { month: r.month } : {}),
    ...(r.optimizeRoute !== undefined ? { optimizeRoute: r.optimizeRoute } : {}),
  };
}

/** The planner input a decoded link stands for: structurally a `PlanInput` (engine/planner.ts), with resolved city ids and days and nothing to look up. */
export interface SharePlanInput {
  destinations: Array<{ query: string; days?: number }>;
  days?: number;
  startDate?: string;
  travelers?: number;
  style?: BudgetTier;
  pace?: Pace;
  budgetUSD?: number;
  interests?: string[];
  travelMode?: 'auto' | 'train';
  month?: number;
  optimizeRoute?: boolean;
}

export function planInputFromShare(request: ShareRequest): SharePlanInput {
  return {
    destinations: request.cities.map((c) => ({ query: c.id, ...(c.days !== undefined ? { days: c.days } : {}) })),
    ...(request.days !== undefined ? { days: request.days } : {}),
    ...(request.startDate !== undefined ? { startDate: request.startDate } : {}),
    ...(request.travelers !== undefined ? { travelers: request.travelers } : {}),
    ...(request.style !== undefined ? { style: request.style } : {}),
    ...(request.pace !== undefined ? { pace: request.pace } : {}),
    ...(request.budgetUSD !== undefined ? { budgetUSD: request.budgetUSD } : {}),
    ...(request.interests?.length ? { interests: request.interests } : {}),
    ...(request.travelMode !== undefined ? { travelMode: request.travelMode } : {}),
    ...(request.month !== undefined ? { month: request.month } : {}),
    ...(request.optimizeRoute !== undefined ? { optimizeRoute: request.optimizeRoute } : {}),
  };
}
