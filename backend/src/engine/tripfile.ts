// A trip in a portable JSON file: `export_trip` with format "json" writes it and `import_trip`
// reads it back and plans it again, so a saved trip reopens exactly as plan_trip planned it.
//
// Layout (fixed key order, pretty-printed):
//   {
//     "format": "tripcanvas-trip",
//     "version": 1,
//     "request": { ...the plan_trip arguments that produced the trip... },
//     "summary": { ...the resolved plan: days, cities, dates, title, budget tier and total... },
//     "checksum": "sha256:<64 lowercase hex>"
//   }
//
// The checksum is over the canonical JSON (object keys sorted at every depth) of format, version,
// request and summary, so it does not depend on key order or whitespace: a reformatted copy still
// verifies, any changed value does not. Nothing here reads a clock, randomness or the network, so
// the same trip and request always give the same bytes.
//
// Everything read from a file is untrusted. `readTripFile` checks the size in UTF-8 bytes, the JSON,
// the exact set of keys at every level (no unknown keys), every type and range (the same limits the
// plan_trip tool schema enforces), the checksum and the summary shape, and throws a PlanError with
// a message that says what is wrong; it never throws anything else. `importTripFile` then runs the
// planner, which refuses unknown cities and sights with its own PlanError.
import { allDestinations } from '../data.js';
import type { BudgetTier, Destination, Pace, PlanRequest, Trip } from '../types.js';
import { clip } from './echo.js';
import {
  MAX_AVOID,
  MAX_CITIES,
  MAX_DAYS,
  MAX_MUST_SEE,
  MAX_ORDER_DAY_STOPS,
  MAX_ORDER_STOPS,
  MAX_TRAVELERS,
  MAX_TRAVELLERS,
  PlanError,
  planTrip,
  type PlanInput,
} from './planner.js';

/** What `format` says in every trip file this version of TripCanvas writes. */
export const TRIP_FILE_FORMAT = 'tripcanvas-trip';
/** Bumped when the file changes shape; `readTripFile` refuses any other version. */
export const TRIP_FILE_VERSION = 1;
/** A whole trip file, in UTF-8 bytes: the largest legal request (12 cities, 200 ordered sight ids, 40 interests of 200 characters) is far under this. */
export const TRIP_FILE_MAX_BYTES = 128 * 1024;
/**
 * How deep, in nested arrays and objects, a trip file may go (the root object counts as 1). The
 * deepest legal file is 7: root, request or summary, a city or day list, an item, order days, a
 * day, a sight id. Past this a file is refused by name before anything walks it, so a hostile file
 * (`{"a":{"a":{...`, a few kB of brackets) is a PlanError, not a stack overflow in JSON.parse or in
 * the checksum's canonical JSON.
 */
export const TRIP_FILE_MAX_DEPTH = 16;

/** The plan_trip arguments a trip file carries, plus the live server's optional currency (it never changes the plan). */
export type TripFileRequest = PlanInput & { currency?: string };

export interface TripFileCity {
  id: string;
  name: string;
  country: string;
  days: number;
}

export interface TripFileDay {
  day: number;
  date?: string;
  city: string;
  stops: number;
}

/** The resolved plan as the file records it: title, length, party, pace, tier, dates, total cost, cities and days. */
export interface TripFileSummary {
  title: string;
  totalDays: number;
  travelers: number;
  pace: Pace;
  budgetTier: BudgetTier;
  startDate?: string;
  endDate?: string;
  totalCostUSD: number;
  cities: TripFileCity[];
  days: TripFileDay[];
}

export interface TripFile {
  format: typeof TRIP_FILE_FORMAT;
  version: typeof TRIP_FILE_VERSION;
  request: TripFileRequest;
  summary: TripFileSummary;
  checksum: string;
}

/** What `import_trip` read from the file, returned next to the re-planned trip. */
export interface ImportedTripFile {
  format: typeof TRIP_FILE_FORMAT;
  version: typeof TRIP_FILE_VERSION;
  checksum: string;
  bytes: number;
  request: TripFileRequest;
  summary: TripFileSummary;
}

export interface ReadTripFile {
  request: TripFileRequest;
  summary: TripFileSummary;
  checksum: string;
  bytes: number;
}

export interface TripFileImport {
  trip: Trip;
  imported: ImportedTripFile;
}

// ---------- canonical JSON and sha256 (no Buffer, no node:crypto: the same code in Node, the Worker and the page) ----------

/**
 * JSON with object keys sorted at every depth and no whitespace, so two values with the same
 * content and different key order give the same text. Undefined object members are skipped and
 * undefined array items become null, as JSON.stringify does. Inputs come from JSON or from us.
 * Iterative (an explicit stack), so however deeply a value nests it cannot overflow the call stack.
 */
export function canonicalJson(value: unknown): string {
  const out: string[] = [];
  // Work in a stack of either a literal piece of output or a value still to write, so the order of
  // `out` is the order of a recursive walk (keys in write order, values in between).
  const stack: Array<{ text: string } | { value: unknown }> = [{ value }];
  const literal = (text: string): void => {
    stack.push({ text });
  };
  while (stack.length) {
    const item = stack.pop()!;
    if ('text' in item) {
      out.push(item.text);
      continue;
    }
    const v = item.value;
    if (v === null || typeof v !== 'object') {
      out.push(JSON.stringify(v) ?? 'null');
    } else if (Array.isArray(v)) {
      if (!v.length) {
        out.push('[]');
        continue;
      }
      out.push('[');
      literal(']');
      for (let i = v.length - 1; i >= 0; i--) {
        stack.push({ value: v[i] === undefined ? null : v[i] });
        if (i > 0) literal(',');
      }
    } else {
      const obj = v as Record<string, unknown>;
      const keys = Object.keys(obj)
        .filter((k) => obj[k] !== undefined)
        .sort();
      if (!keys.length) {
        out.push('{}');
        continue;
      }
      out.push('{');
      literal('}');
      for (let i = keys.length - 1; i >= 0; i--) {
        stack.push({ value: obj[keys[i]] });
        stack.push({ text: `${JSON.stringify(keys[i])}:` });
        if (i > 0) literal(',');
      }
    }
  }
  return out.join('');
}

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
  0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
  0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
  0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

const rotr = (x: number, n: number): number => (x >>> n) | (x << (32 - n));

/** SHA-256 of the UTF-8 encoding of `text`, as 64 lowercase hex digits (FIPS 180-4). */
export function sha256Hex(text: string): string {
  const bytes = new TextEncoder().encode(text);
  const len = bytes.length;
  const total = Math.ceil((len + 9) / 64) * 64;
  const buf = new Uint8Array(total);
  buf.set(bytes);
  buf[len] = 0x80;
  const dv = new DataView(buf.buffer);
  dv.setUint32(total - 8, Math.floor(len / 0x20000000)); // high 32 bits of len * 8
  dv.setUint32(total - 4, (len * 8) >>> 0); // low 32 bits
  const h = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
  const w = new Uint32Array(64);
  for (let off = 0; off < total; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = dv.getUint32(off + i * 4);
    for (let i = 16; i < 64; i++) {
      const x = w[i - 15];
      const y = w[i - 2];
      const s0 = rotr(x, 7) ^ rotr(x, 18) ^ (x >>> 3);
      const s1 = rotr(y, 17) ^ rotr(y, 19) ^ (y >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let a = h[0];
    let b = h[1];
    let c = h[2];
    let d = h[3];
    let e = h[4];
    let f = h[5];
    let g = h[6];
    let hh = h[7];
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (hh + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      hh = g;
      g = f;
      f = e;
      e = (d + t1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (t1 + t2) >>> 0;
    }
    h[0] = (h[0] + a) >>> 0;
    h[1] = (h[1] + b) >>> 0;
    h[2] = (h[2] + c) >>> 0;
    h[3] = (h[3] + d) >>> 0;
    h[4] = (h[4] + e) >>> 0;
    h[5] = (h[5] + f) >>> 0;
    h[6] = (h[6] + g) >>> 0;
    h[7] = (h[7] + hh) >>> 0;
  }
  let hex = '';
  for (let i = 0; i < 8; i++) hex += h[i].toString(16).padStart(8, '0');
  return hex;
}

/** The checksum of a trip file's payload: "sha256:" and the digest of its canonical JSON. */
export function tripFileChecksum(payload: { format: unknown; version: unknown; request: unknown; summary: unknown }): string {
  const canonical = canonicalJson({ format: payload.format, version: payload.version, request: payload.request, summary: payload.summary });
  return `sha256:${sha256Hex(canonical)}`;
}

// ---------- building the file ----------

/** The plan_trip arguments in the schema's own key order, with nested keys ordered and undefined members left out. */
export function canonicalTripRequest(args: TripFileRequest): TripFileRequest {
  const src = args as unknown as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  const take = (key: keyof TripFileRequest & string, value: unknown): void => {
    if (value === undefined) return;
    out[key] = value;
  };
  take('destinations', Array.isArray(src.destinations)
    ? (src.destinations as Array<string | { query: string; days?: number }>).map((d) =>
        typeof d === 'string' ? d : { query: d.query, ...(d.days === undefined ? {} : { days: d.days }) },
      )
    : src.destinations);
  take('days', src.days);
  take('travellers', src.travellers);
  take('travelers', src.travelers);
  take('style', src.style);
  take('budgetUSD', src.budgetUSD);
  take('pace', src.pace);
  take('interests', Array.isArray(src.interests) ? [...(src.interests as string[])] : src.interests);
  take('startDate', src.startDate);
  take('month', src.month);
  take('optimizeRoute', src.optimizeRoute);
  take('returnToStart', src.returnToStart);
  take('travelMode', src.travelMode);
  take('excludePois', Array.isArray(src.excludePois) ? [...(src.excludePois as string[])] : src.excludePois);
  take('mustSee', Array.isArray(src.mustSee) ? [...(src.mustSee as string[])] : src.mustSee);
  take('avoid', Array.isArray(src.avoid) ? [...(src.avoid as string[])] : src.avoid);
  take('order', Array.isArray(src.order)
    ? (src.order as Array<{ city: string; days: string[][] }>).map((o) => ({ city: o.city, days: o.days.map((day) => [...day]) }))
    : src.order);
  take('currency', src.currency);
  return out as unknown as TripFileRequest;
}

/**
 * The plan_trip arguments rebuilt from a trip's echoed request (trip.request), for callers that
 * export without keeping the original arguments. It re-plans to the same itinerary; the original
 * arguments are what reproduce the first plan's warnings and id exactly, so `export_trip` passes them.
 */
export function tripRequestFromEcho(r: PlanRequest): TripFileRequest {
  return canonicalTripRequest({
    destinations: r.destinations.map((d) => ({ query: d.query, ...(d.days === undefined ? {} : { days: d.days }) })),
    ...(r.days === undefined ? {} : { days: r.days }),
    travelers: r.travelers,
    ...(r.style ? { style: r.style } : {}),
    ...(r.budgetUSD === undefined ? {} : { budgetUSD: r.budgetUSD }),
    pace: r.pace,
    ...(r.interests.length ? { interests: r.interests } : {}),
    ...(r.startDate ? { startDate: r.startDate } : {}),
    ...(r.month === undefined ? {} : { month: r.month }),
    optimizeRoute: r.optimizeRoute,
    ...(r.excludePois.length ? { excludePois: r.excludePois } : {}),
    ...(r.travelMode ? { travelMode: r.travelMode } : {}),
    ...(r.mustSee?.length ? { mustSee: r.mustSee } : {}),
    ...(r.avoid?.length ? { avoid: r.avoid } : {}),
    ...(r.returnToStart ? { returnToStart: true } : {}),
    ...(r.order ? { order: r.order } : {}),
  });
}

/** The resolved plan summary a trip file carries: days, cities and dates. */
export function tripFileSummary(t: Trip): TripFileSummary {
  return {
    title: t.title,
    totalDays: t.totalDays,
    travelers: t.travelers,
    pace: t.pace,
    budgetTier: t.budget.tier,
    ...(t.startDate ? { startDate: t.startDate } : {}),
    ...(t.endDate ? { endDate: t.endDate } : {}),
    totalCostUSD: t.budget.total,
    cities: t.cities.map((c) => ({ id: c.id, name: c.name, country: c.country, days: c.days })),
    days: t.days.map((d) => ({ day: d.day, ...(d.date ? { date: d.date } : {}), city: d.city, stops: d.stops.length })),
  };
}

/** The trip file as an object, with its checksum. */
export function buildTripFile(t: Trip, request?: TripFileRequest): TripFile {
  const req = request ? canonicalTripRequest(request) : tripRequestFromEcho(t.request);
  const summary = tripFileSummary(t);
  return {
    format: TRIP_FILE_FORMAT,
    version: TRIP_FILE_VERSION,
    request: req,
    summary,
    checksum: tripFileChecksum({ format: TRIP_FILE_FORMAT, version: TRIP_FILE_VERSION, request: req, summary }),
  };
}

/** The trip file as text: two-space indentation, fixed key order, a final newline. Deterministic. */
export function tripToJsonFile(t: Trip, request?: TripFileRequest): string {
  return `${JSON.stringify(buildTripFile(t, request), null, 2)}\n`;
}

// ---------- reading and checking a file ----------

const isPlainObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isInt = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi;
const isText = (v: unknown, min: number, max: number): v is string => typeof v === 'string' && v.length >= min && v.length <= max;

/** A real calendar date written YYYY-MM-DD: month 1-12, day 1-31, and the day exists in that month. */
function isIsoDate(v: unknown): v is string {
  if (typeof v !== 'string') return false;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return false;
  const date = new Date(Date.UTC(y, mo - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d;
}

const describeValue = (v: unknown): string => {
  if (typeof v === 'string') return `"${clip(v, 40)}"`;
  if (v === null) return 'null';
  if (Array.isArray(v)) return 'a list';
  if (typeof v === 'object') return 'an object';
  return String(v);
};

function badRequest(msg: string): never {
  throw new PlanError(`Invalid request in the trip file: ${msg}`);
}
function badSummary(msg: string): never {
  throw new PlanError(`Invalid summary in the trip file: ${msg}`);
}

type Bad = (msg: string) => never;

function onlyKeys(obj: Record<string, unknown>, allowed: readonly string[], required: readonly string[], bad: Bad, where: string): void {
  for (const k of Object.keys(obj)) {
    if (!allowed.includes(k)) bad(`unknown field "${clip(k, 60)}"${where}.`);
  }
  for (const k of required) {
    if (!Object.hasOwn(obj, k)) bad(`missing field "${k}"${where}.`);
  }
}

const REQUEST_KEYS = [
  'destinations',
  'days',
  'travellers',
  'travelers',
  'style',
  'budgetUSD',
  'pace',
  'interests',
  'startDate',
  'month',
  'optimizeRoute',
  'returnToStart',
  'travelMode',
  'excludePois',
  'mustSee',
  'avoid',
  'order',
  'currency',
] as const;

const PACES: readonly string[] = ['relaxed', 'balanced', 'packed'];
const TIERS: readonly string[] = ['budget', 'mid', 'luxury'];
const TEXT_MAX = 2000;
const NAME_MAX = 200;

/** The request, checked against the same limits as the plan_trip tool schema and rebuilt in canonical key order. */
function validateRequest(raw: unknown): TripFileRequest {
  if (!isPlainObject(raw)) badRequest('it must be a JSON object of plan_trip arguments.');
  onlyKeys(raw, REQUEST_KEYS, ['destinations'], badRequest, '');
  const out: Record<string, unknown> = {};

  const d = raw.destinations;
  if (typeof d === 'string') {
    if (d.length < 1 || d.length > TEXT_MAX) badRequest(`destinations text must be 1 to ${TEXT_MAX} characters.`);
    out.destinations = d;
  } else if (Array.isArray(d)) {
    if (d.length < 1 || d.length > MAX_CITIES) badRequest(`destinations must list 1 to ${MAX_CITIES} cities (it lists ${d.length}).`);
    out.destinations = d.map((item, i) => {
      if (typeof item === 'string') {
        if (item.length > NAME_MAX) badRequest(`destination ${i + 1} must be at most ${NAME_MAX} characters.`);
        return item;
      }
      if (!isPlainObject(item)) badRequest(`destinations[${i}] must be a city name or an object with query and days.`);
      onlyKeys(item, ['query', 'days'], ['query'], badRequest, ` in destinations[${i}]`);
      if (!isText(item.query, 0, NAME_MAX)) badRequest(`destinations[${i}].query must be text of at most ${NAME_MAX} characters.`);
      const hasDays = Object.hasOwn(item, 'days');
      if (hasDays && !isInt(item.days, 1, MAX_DAYS)) badRequest(`destinations[${i}].days must be a whole number from 1 to ${MAX_DAYS}.`);
      return { query: item.query, ...(hasDays ? { days: item.days as number } : {}) };
    });
  } else {
    badRequest('destinations is required: 1 to 12 city names, objects with query and days, or text.');
  }

  if (Object.hasOwn(raw, 'days')) {
    if (!isInt(raw.days, 1, MAX_DAYS)) badRequest(`days must be a whole number from 1 to ${MAX_DAYS}.`);
    out.days = raw.days;
  }
  if (Object.hasOwn(raw, 'travellers')) {
    if (!isInt(raw.travellers, 1, MAX_TRAVELLERS)) badRequest(`travellers must be a whole number from 1 to ${MAX_TRAVELLERS}.`);
    out.travellers = raw.travellers;
  }
  if (Object.hasOwn(raw, 'travelers')) {
    if (!isInt(raw.travelers, 1, MAX_TRAVELERS)) badRequest(`travelers must be a whole number from 1 to ${MAX_TRAVELERS}.`);
    out.travelers = raw.travelers;
  }
  if (Object.hasOwn(raw, 'style')) {
    if (typeof raw.style !== 'string' || !TIERS.includes(raw.style)) badRequest(`style must be one of ${TIERS.join(', ')}.`);
    out.style = raw.style;
  }
  if (Object.hasOwn(raw, 'budgetUSD')) {
    if (typeof raw.budgetUSD !== 'number' || !Number.isFinite(raw.budgetUSD) || raw.budgetUSD <= 0) badRequest('budgetUSD must be a positive number.');
    out.budgetUSD = raw.budgetUSD;
  }
  if (Object.hasOwn(raw, 'pace')) {
    if (typeof raw.pace !== 'string' || !PACES.includes(raw.pace)) badRequest(`pace must be one of ${PACES.join(', ')}.`);
    out.pace = raw.pace;
  }
  if (Object.hasOwn(raw, 'interests')) {
    const it = raw.interests;
    if (typeof it === 'string') {
      if (it.length > TEXT_MAX) badRequest(`interests text must be at most ${TEXT_MAX} characters.`);
      out.interests = it;
    } else if (Array.isArray(it)) {
      if (it.length > 40) badRequest(`interests must list at most 40 interests (it lists ${it.length}).`);
      it.forEach((t, i) => {
        if (!isText(t, 0, NAME_MAX)) badRequest(`interests[${i}] must be text of at most ${NAME_MAX} characters.`);
      });
      out.interests = [...(it as string[])];
    } else {
      badRequest('interests must be a list of interests or text.');
    }
  }
  if (Object.hasOwn(raw, 'startDate')) {
    if (!isText(raw.startDate, 0, NAME_MAX)) badRequest(`startDate must be text of at most ${NAME_MAX} characters.`);
    out.startDate = raw.startDate;
  }
  if (Object.hasOwn(raw, 'month')) {
    if (!isInt(raw.month, 1, 12)) badRequest('month must be a whole number from 1 to 12.');
    out.month = raw.month;
  }
  for (const key of ['optimizeRoute', 'returnToStart'] as const) {
    if (Object.hasOwn(raw, key)) {
      if (typeof raw[key] !== 'boolean') badRequest(`${key} must be true or false.`);
      out[key] = raw[key];
    }
  }
  if (Object.hasOwn(raw, 'travelMode')) {
    if (raw.travelMode !== 'auto' && raw.travelMode !== 'train') badRequest('travelMode must be auto or train.');
    out.travelMode = raw.travelMode;
  }
  const stringList = (key: 'excludePois' | 'mustSee' | 'avoid', max: number, what: string): void => {
    if (!Object.hasOwn(raw, key)) return;
    const v = raw[key];
    if (!Array.isArray(v)) badRequest(`${key} must be a list of ${what}.`);
    const list = v as unknown[];
    if (list.length > max) badRequest(`${key} must list at most ${max} ${what} (it lists ${list.length}).`);
    list.forEach((t, i) => {
      if (typeof t !== 'string' || t.length > NAME_MAX) badRequest(`${key}[${i}] must be text of at most ${NAME_MAX} characters.`);
    });
    out[key] = [...(list as string[])];
  };
  stringList('excludePois', 200, 'sight ids');
  stringList('mustSee', MAX_MUST_SEE, 'sights');
  stringList('avoid', MAX_AVOID, 'sights or cities');
  if (Object.hasOwn(raw, 'order')) {
    const v = raw.order;
    if (!Array.isArray(v)) badRequest('order must be a list of cities with their days.');
    if (v.length > MAX_CITIES) badRequest(`order must list at most ${MAX_CITIES} cities (it lists ${v.length}).`);
    let total = 0;
    out.order = (v as unknown[]).map((entry, i) => {
      if (!isPlainObject(entry)) badRequest(`order[${i}] must be an object with city and days.`);
      onlyKeys(entry, ['city', 'days'], ['city', 'days'], badRequest, ` in order[${i}]`);
      if (!isText(entry.city, 0, NAME_MAX)) badRequest(`order[${i}].city must be text of at most ${NAME_MAX} characters.`);
      if (!Array.isArray(entry.days)) badRequest(`order[${i}].days must be a list of days.`);
      if (entry.days.length > MAX_DAYS) badRequest(`order[${i}].days must list at most ${MAX_DAYS} days (it lists ${entry.days.length}).`);
      const days = (entry.days as unknown[]).map((day, j) => {
        if (!Array.isArray(day)) badRequest(`order[${i}].days[${j}] must be a list of sight ids.`);
        if (day.length > MAX_ORDER_DAY_STOPS) badRequest(`order[${i}].days[${j}] must list at most ${MAX_ORDER_DAY_STOPS} sight ids (it lists ${day.length}).`);
        day.forEach((id, k) => {
          if (typeof id !== 'string' || id.length > NAME_MAX) badRequest(`order[${i}].days[${j}][${k}] must be text of at most ${NAME_MAX} characters.`);
        });
        total += day.length;
        return [...(day as string[])];
      });
      return { city: entry.city, days };
    });
    if (total > MAX_ORDER_STOPS) badRequest(`order must list at most ${MAX_ORDER_STOPS} sight ids in all (it lists ${total}).`);
  }
  if (Object.hasOwn(raw, 'currency')) {
    if (typeof raw.currency !== 'string' || !/^[A-Za-z]{3}$/.test(raw.currency)) badRequest('currency must be a three-letter ISO 4217 code such as EUR.');
    out.currency = raw.currency;
  }
  return canonicalTripRequest(out as unknown as TripFileRequest);
}

const SUMMARY_KEYS = ['title', 'totalDays', 'travelers', 'pace', 'budgetTier', 'startDate', 'endDate', 'totalCostUSD', 'cities', 'days'] as const;
const SUMMARY_REQUIRED = ['title', 'totalDays', 'travelers', 'pace', 'budgetTier', 'totalCostUSD', 'cities', 'days'] as const;

/** The summary, checked for exactly the shape `tripFileSummary` writes and for internal agreement (days, cities). */
function validateSummary(raw: unknown): TripFileSummary {
  if (!isPlainObject(raw)) badSummary('it must be a JSON object.');
  onlyKeys(raw, SUMMARY_KEYS, SUMMARY_REQUIRED, badSummary, '');
  if (!isText(raw.title, 1, NAME_MAX)) badSummary(`title must be text of 1 to ${NAME_MAX} characters.`);
  if (!isInt(raw.totalDays, 1, MAX_DAYS)) badSummary(`totalDays must be a whole number from 1 to ${MAX_DAYS}.`);
  if (!isInt(raw.travelers, 1, MAX_TRAVELERS)) badSummary(`travelers must be a whole number from 1 to ${MAX_TRAVELERS}.`);
  if (typeof raw.pace !== 'string' || !PACES.includes(raw.pace)) badSummary(`pace must be one of ${PACES.join(', ')}.`);
  if (typeof raw.budgetTier !== 'string' || !TIERS.includes(raw.budgetTier)) badSummary(`budgetTier must be one of ${TIERS.join(', ')}.`);
  if (Object.hasOwn(raw, 'startDate') && !isIsoDate(raw.startDate)) badSummary('startDate must be a date as YYYY-MM-DD.');
  if (Object.hasOwn(raw, 'endDate') && !isIsoDate(raw.endDate)) badSummary('endDate must be a date as YYYY-MM-DD.');
  if (typeof raw.totalCostUSD !== 'number' || !Number.isFinite(raw.totalCostUSD) || raw.totalCostUSD < 0) badSummary('totalCostUSD must be a number of 0 or more.');

  const citiesRaw = raw.cities;
  if (!Array.isArray(citiesRaw)) badSummary('cities must be a list of cities.');
  if (citiesRaw.length < 1 || citiesRaw.length > MAX_CITIES) badSummary(`cities must list 1 to ${MAX_CITIES} cities (it lists ${citiesRaw.length}).`);
  let cityDays = 0;
  const cities: TripFileCity[] = (citiesRaw as unknown[]).map((c, i) => {
    if (!isPlainObject(c)) badSummary(`cities[${i}] must be an object with id, name, country and days.`);
    onlyKeys(c, ['id', 'name', 'country', 'days'], ['id', 'name', 'country', 'days'], badSummary, ` in cities[${i}]`);
    if (!isText(c.id, 1, NAME_MAX)) badSummary(`cities[${i}].id must be text of 1 to ${NAME_MAX} characters.`);
    if (!isText(c.name, 1, NAME_MAX)) badSummary(`cities[${i}].name must be text of 1 to ${NAME_MAX} characters.`);
    if (!isText(c.country, 1, NAME_MAX)) badSummary(`cities[${i}].country must be text of 1 to ${NAME_MAX} characters.`);
    if (!isInt(c.days, 1, MAX_DAYS)) badSummary(`cities[${i}].days must be a whole number from 1 to ${MAX_DAYS}.`);
    cityDays += c.days;
    return { id: c.id, name: c.name, country: c.country, days: c.days };
  });

  const daysRaw = raw.days;
  if (!Array.isArray(daysRaw)) badSummary('days must be a list of days.');
  if (daysRaw.length !== raw.totalDays) badSummary(`totalDays is ${raw.totalDays} but days lists ${daysRaw.length} days.`);
  if (cityDays !== raw.totalDays) badSummary(`the cities add up to ${cityDays} days, not totalDays ${raw.totalDays}.`);
  const days: TripFileDay[] = (daysRaw as unknown[]).map((d, i) => {
    if (!isPlainObject(d)) badSummary(`days[${i}] must be an object with day, city and stops.`);
    onlyKeys(d, ['day', 'date', 'city', 'stops'], ['day', 'city', 'stops'], badSummary, ` in days[${i}]`);
    if (!isInt(d.day, 1, MAX_DAYS)) badSummary(`days[${i}].day must be a whole number from 1 to ${MAX_DAYS}.`);
    if (d.day !== i + 1) badSummary(`days[${i}].day is ${d.day}; the days must be numbered 1 to ${raw.totalDays} in order.`);
    if (Object.hasOwn(d, 'date') && !isIsoDate(d.date)) badSummary(`days[${i}].date must be a date as YYYY-MM-DD.`);
    if (!isText(d.city, 1, NAME_MAX)) badSummary(`days[${i}].city must be text of 1 to ${NAME_MAX} characters.`);
    if (!isInt(d.stops, 0, MAX_ORDER_DAY_STOPS)) badSummary(`days[${i}].stops must be a whole number from 0 to ${MAX_ORDER_DAY_STOPS}.`);
    return { day: d.day, ...(Object.hasOwn(d, 'date') ? { date: d.date as string } : {}), city: d.city, stops: d.stops };
  });

  return {
    title: raw.title,
    totalDays: raw.totalDays,
    travelers: raw.travelers,
    pace: raw.pace as Pace,
    budgetTier: raw.budgetTier as BudgetTier,
    ...(Object.hasOwn(raw, 'startDate') ? { startDate: raw.startDate as string } : {}),
    ...(Object.hasOwn(raw, 'endDate') ? { endDate: raw.endDate as string } : {}),
    totalCostUSD: raw.totalCostUSD,
    cities,
    days,
  };
}

/**
 * Whether JSON text goes deeper than `maxLevels` nested arrays or objects (the value itself is
 * level 1). A single scan of the text: no recursion, so it cannot overflow the stack however
 * deep the text goes, and the text is already bounded by TRIP_FILE_MAX_BYTES. Braces or brackets
 * inside JSON strings are skipped by following the string quoting rules.
 */
export function exceedsJsonDepth(text: string, maxLevels: number): boolean {
  let level = 0;
  let inString = false;
  let escaped = false;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (inString) {
      if (escaped) escaped = false;
      else if (c === 0x5c) escaped = true; // backslash
      else if (c === 0x22) inString = false; // closing quote
    } else if (c === 0x22) inString = true;
    else if (c === 0x5b || c === 0x7b) {
      // "[" or "{"
      level++;
      if (level > maxLevels) return true;
    } else if (c === 0x5d || c === 0x7d) level--; // "]" or "}"
  }
  return false;
}

const ROOT_KEYS = ['format', 'version', 'request', 'summary', 'checksum'] as const;

/**
 * Check a trip file and return what it carries, without planning: the canonical request, the
 * summary, the checksum and the file's size in UTF-8 bytes. Throws a PlanError naming the problem
 * (not text, empty, too large, not valid JSON, not an object, missing or unknown fields, another
 * format or version, bad checksum, a request or summary value out of range or of the wrong type).
 * Cities and sights are checked by the planner in `importTripFile`.
 */
export function readTripFile(text: unknown): ReadTripFile {
  if (typeof text !== 'string') throw new PlanError('The trip file must be JSON text: pass the file export_trip wrote with format "json" as a string.');
  const bytes = new TextEncoder().encode(text).length;
  if (bytes > TRIP_FILE_MAX_BYTES) {
    throw new PlanError(`The trip file is too large: ${bytes} bytes in UTF-8; the limit is ${TRIP_FILE_MAX_BYTES} bytes.`);
  }
  const body = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  if (!body.trim()) throw new PlanError('The trip file is empty. Pass the whole file export_trip wrote with format "json".');
  if (exceedsJsonDepth(body, TRIP_FILE_MAX_DEPTH)) {
    throw new PlanError(`The trip file is nested too deeply: lists and objects may be at most ${TRIP_FILE_MAX_DEPTH} levels deep. Export the trip again with export_trip, format "json".`);
  }

  let data: unknown;
  try {
    data = JSON.parse(body);
  } catch {
    throw new PlanError('The trip file is not valid JSON. Paste the whole file exactly as export_trip wrote it, without edits.');
  }
  if (!isPlainObject(data)) throw new PlanError(`A trip file must be a JSON object with format, version, request, summary and checksum (got ${describeValue(data)}).`);
  for (const key of ROOT_KEYS) {
    if (!Object.hasOwn(data, key)) throw new PlanError(`Missing field in the trip file: "${key}".`);
  }
  for (const key of Object.keys(data)) {
    if (!(ROOT_KEYS as readonly string[]).includes(key)) throw new PlanError(`Unknown field in the trip file: "${clip(key, 60)}".`);
  }
  if (data.format !== TRIP_FILE_FORMAT) {
    throw new PlanError(`Not a TripCanvas trip file: format is ${describeValue(data.format)}, expected "${TRIP_FILE_FORMAT}".`);
  }
  if (data.version !== TRIP_FILE_VERSION) {
    throw new PlanError(`Unsupported trip file version: ${describeValue(data.version)}. This TripCanvas reads version ${TRIP_FILE_VERSION}.`);
  }
  if (typeof data.checksum !== 'string' || !/^sha256:[0-9a-f]{64}$/.test(data.checksum)) {
    throw new PlanError('The checksum is not a sha256 digest: expected "sha256:" and 64 lowercase hex digits.');
  }
  const expected = tripFileChecksum({ format: data.format, version: data.version, request: data.request, summary: data.summary });
  if (data.checksum !== expected) {
    throw new PlanError(`Checksum mismatch: the file was changed or damaged after it was exported (expected ${expected}, found ${clip(data.checksum, 80)}).`);
  }
  const request = validateRequest(data.request);
  const summary = validateSummary(data.summary);
  return { request, summary, checksum: data.checksum, bytes };
}

/**
 * The parts of the summary that a truthful export can never contradict, whatever dataset it was
 * written with: the party size, pace, budget tier and dates come from the request alone, so the
 * re-planned trip fixes them, and a file that says otherwise was edited after export (the
 * checksum is not a signature). The title, total cost, cities, stop counts and the day split are
 * derived from the dataset: a file exported by an older dataset may legitimately record them
 * differently, so they are reported as read and never compared.
 */
function checkSummaryAgreesWithPlan(summary: TripFileSummary, trip: Trip): void {
  const count = (n: number): string => `${n} traveler${n === 1 ? '' : 's'}`;
  if (summary.travelers !== trip.travelers) {
    badSummary(`it says ${count(summary.travelers)} but the request plans for ${count(trip.travelers)}.`);
  }
  if (summary.pace !== trip.pace) badSummary(`it says pace "${summary.pace}" but the request plans at pace "${trip.pace}".`);
  if (summary.budgetTier !== trip.budget.tier) badSummary(`it says budgetTier "${summary.budgetTier}" but the request plans "${trip.budget.tier}".`);
  for (const key of ['startDate', 'endDate'] as const) {
    const said: string | undefined = summary[key];
    const planned: string | undefined = trip[key];
    if (said === planned) continue;
    if (planned === undefined) badSummary(`it says ${key} ${describeValue(said)} but the request is not dated.`);
    if (said === undefined) badSummary(`it has no ${key} but the request plans ${key} "${planned}".`);
    badSummary(`it says ${key} "${said}" but the request plans ${key} "${planned}".`);
  }
}

/**
 * Read a trip file and plan it again through the same engine as plan_trip. The trip is identical
 * to plan_trip on the arguments the file carries (same id, days, stops, warnings, budget, leftOut);
 * `imported` is what was read from the file. Throws PlanError for anything wrong with the file.
 */
export function importTripFile(text: unknown, dests: Destination[] = allDestinations()): TripFileImport {
  const read = readTripFile(text);
  const trip = planTrip(read.request, dests);
  checkSummaryAgreesWithPlan(read.summary, trip);
  return {
    trip,
    imported: {
      format: TRIP_FILE_FORMAT,
      version: TRIP_FILE_VERSION,
      checksum: read.checksum,
      bytes: read.bytes,
      request: read.request,
      summary: read.summary,
    },
  };
}

/** The line `import_trip` puts before the trip summary, saying what it read from the file. */
export function importedTripLine(i: Pick<ImportedTripFile, 'format' | 'version' | 'checksum' | 'bytes' | 'summary'>): string {
  return `Imported TripCanvas trip file (${i.format} v${i.version}, checksum verified, ${i.bytes} bytes): ${i.summary.title}.`;
}
