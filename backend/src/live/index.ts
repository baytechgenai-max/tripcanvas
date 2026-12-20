// Optional live adapters: weather (Open-Meteo) and exchange rates (Frankfurter, ECB rates).
// OFF unless the operator switches them on with `--live weather,fx` or TRIPCANVAS_LIVE=weather,fx.
// With them off nothing here runs and the server makes no network call at all; the snapshot tests
// (backend/test/live-off.test.ts) prove the answers are then byte-identical to the offline server.
// The view never fetches: values travel in the tool result, and its CSP keeps connect-src 'none'.
import type { LiveAdapters, LiveTripInput, TripLive } from '../types.js';
import { type FetchLike, LiveHttp } from './http.js';
import { liveFx } from './fx.js';
import { describeLive } from './text.js';
import { liveWeather } from './weather.js';

export const LIVE_ADAPTERS = ['weather', 'fx'] as const;
export type LiveName = (typeof LIVE_ADAPTERS)[number];

/** Default per-request timeout; TRIPCANVAS_LIVE_TIMEOUT_MS changes it (500 to 20000). */
export const DEFAULT_TIMEOUT_MS = 4000;

export class LiveConfigError extends Error {}

/**
 * Which adapters to turn on, from a flag or an environment value such as "weather,fx". Empty, "0",
 * "off" and "none" mean none; "all" and "on" mean both. Anything else is an error, so a typo does
 * not silently leave an adapter off (or on).
 */
export function parseLive(value: string | undefined): LiveName[] {
  const words = (value ?? '')
    .split(/[\s,]+/)
    .map((w) => w.trim().toLowerCase())
    .filter(Boolean);
  if (!words.length || words.every((w) => ['0', 'off', 'none', 'false'].includes(w))) return [];
  const out = new Set<LiveName>();
  for (const w of words) {
    if (w === 'all' || w === 'on' || w === '1' || w === 'true') LIVE_ADAPTERS.forEach((a) => out.add(a));
    else if ((LIVE_ADAPTERS as readonly string[]).includes(w)) out.add(w as LiveName);
    else throw new LiveConfigError(`unknown live adapter "${w}": use ${LIVE_ADAPTERS.join(', ')} (or all, off)`);
  }
  return LIVE_ADAPTERS.filter((a) => out.has(a));
}

export interface LiveOptions {
  /** Injected in tests; the real `fetch` otherwise. */
  fetch?: FetchLike;
  timeoutMs?: number;
  now?: () => number;
  /** Self-hosted Open-Meteo or Frankfurter (both are open source): base URLs of the endpoints. */
  urls?: { forecast?: string; archive?: string; fx?: string };
}

export function createLive(names: LiveName[], o: LiveOptions = {}): LiveAdapters | undefined {
  if (!names.length) return undefined;
  const now = o.now ?? Date.now;
  const http = new LiveHttp({ fetch: o.fetch ?? (globalThis.fetch as unknown as FetchLike), timeoutMs: o.timeoutMs ?? DEFAULT_TIMEOUT_MS, now });
  const weather = names.includes('weather');
  const fx = names.includes('fx');
  return {
    weather,
    fx,
    async forTrip(input: LiveTripInput): Promise<TripLive> {
      const t = now();
      const [w, f] = await Promise.all([
        weather ? liveWeather(http, input, { now: t, forecastUrl: o.urls?.forecast, archiveUrl: o.urls?.archive }) : undefined,
        fx ? liveFx(http, input, { now: t, url: o.urls?.fx }) : undefined,
      ]);
      return { ...(w ? { weather: w } : {}), ...(f ? { fx: f } : {}) };
    },
    describe: describeLive,
  };
}

/** The adapters an entry point should run with, from its flags and environment. */
export function liveFromEnv(flag: string | undefined, env: Record<string, string | undefined>): LiveAdapters | undefined {
  const names = parseLive(flag ?? env.TRIPCANVAS_LIVE);
  if (!names.length) return undefined;
  const raw = env.TRIPCANVAS_LIVE_TIMEOUT_MS;
  const timeoutMs = raw === undefined || raw === '' ? DEFAULT_TIMEOUT_MS : Number(raw);
  if (!Number.isInteger(timeoutMs) || timeoutMs < 500 || timeoutMs > 20_000) {
    throw new LiveConfigError(`TRIPCANVAS_LIVE_TIMEOUT_MS must be a whole number of milliseconds from 500 to 20000, got "${raw}"`);
  }
  const url = (name: string): string | undefined => {
    const v = env[name];
    if (!v) return undefined;
    let u: URL;
    try {
      u = new URL(v);
    } catch {
      throw new LiveConfigError(`${name} is not a URL: "${v}"`);
    }
    if (u.protocol !== 'https:' && !(u.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname))) {
      throw new LiveConfigError(`${name} must be https (or http on localhost), got "${v}"`);
    }
    return v.replace(/\/+$/, '');
  };
  return createLive(names, {
    timeoutMs,
    urls: { forecast: url('TRIPCANVAS_OPEN_METEO_FORECAST_URL'), archive: url('TRIPCANVAS_OPEN_METEO_ARCHIVE_URL'), fx: url('TRIPCANVAS_FRANKFURTER_URL') },
  });
}
