// Abuse limits for a public HTTP endpoint (off by default; the local server has none).
//
// Three gates, checked in this order for every limited request:
//   1. requests in flight across the process (maxInFlight) -> 503
//   2. a token bucket per client address (perClientPerMin, burst perClientBurst) -> 429
//   3. a token bucket for the whole process (globalPerMin, burst globalBurst) -> 503
// Answers are JSON-RPC errors with Retry-After, so MCP clients surface a readable message.
// Hosted chat apps (claude.ai, ChatGPT) call from a few shared egress addresses, so the per-client
// limit is generous and the global bucket is what protects a small instance.
// See infra/render/README.md and key_decisions/2026-12-15-remote-endpoint.md.
import { isIP } from 'node:net';

export interface RateLimitOptions {
  perClientPerMin: number;
  perClientBurst: number;
  globalPerMin: number;
  globalBurst: number;
  maxInFlight: number;
  /** Most client buckets kept; the least recently seen is dropped past this. */
  maxClients: number;
  /**
   * Where the client address comes from. Unset: the socket's peer address. A header name
   * (lower case) such as `x-forwarded-for`: that header, read as a list; the entry `proxyHops`
   * from the right is used (1 = the address the nearest proxy saw), so a client cannot pick its
   * own key by sending the header itself.
   */
  clientIpHeader?: string;
  proxyHops: number;
  /** Milliseconds clock; tests pass a fake one. */
  now?: () => number;
}

export const RATE_LIMIT_DEFAULTS: RateLimitOptions = {
  perClientPerMin: 120,
  perClientBurst: 60,
  globalPerMin: 1200,
  globalBurst: 300,
  maxInFlight: 32,
  maxClients: 10_000,
  proxyHops: 1,
};

interface Bucket {
  tokens: number;
  at: number;
}

/** A token bucket that refills `perMin` tokens a minute up to `burst`. */
function take(bucket: Bucket, now: number, perMin: number, burst: number): number {
  const refill = ((now - bucket.at) * perMin) / 60_000;
  bucket.tokens = Math.min(burst, bucket.tokens + Math.max(0, refill));
  bucket.at = now;
  if (bucket.tokens >= 1) {
    bucket.tokens -= 1;
    return 0;
  }
  // Seconds until one token is back.
  return Math.max(1, Math.ceil(((1 - bucket.tokens) * 60) / perMin));
}

/** Expands an IPv6 address to eight hextets; null when it is not one. */
function expandIPv6(addr: string): string[] | null {
  if (isIP(addr) !== 6) return null;
  let [head, tail] = addr.includes('::') ? addr.split('::') : [addr, undefined];
  const h = head ? head.split(':') : [];
  const t = tail !== undefined ? (tail ? tail.split(':') : []) : [];
  // An embedded dotted IPv4 tail counts as two hextets.
  const fix = (parts: string[]) => parts.flatMap((p) => (p.includes('.') ? ['0', '0'] : [p]));
  const hh = fix(h);
  const tt = fix(t);
  const fill = tail !== undefined ? 8 - hh.length - tt.length : 0;
  return [...hh, ...Array(Math.max(0, fill)).fill('0'), ...tt].map((x) => x.toLowerCase().replace(/^0+(?=.)/, ''));
}

/**
 * The bucket key for an address: IPv4 as is, IPv4-mapped IPv6 as the IPv4 address, other IPv6 by
 * its /64 network (one subscriber usually holds a whole /64), anything unparsable as one shared key.
 */
export function clientKey(addr: string | undefined): string {
  const a = (addr ?? '').trim().replace(/^\[|\]$/g, '');
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(a);
  if (mapped) return mapped[1];
  if (isIP(a) === 4) return a;
  const v6 = expandIPv6(a);
  if (v6) return `${v6.slice(0, 4).join(':')}::/64`;
  return 'unknown';
}

interface Req {
  headers: Record<string, string | string[] | undefined>;
  socket: { remoteAddress?: string };
}
interface Res {
  headersSent: boolean;
  status(code: number): Res;
  set(name: string, value: string): Res;
  json(body: unknown): void;
  once(event: 'finish' | 'close', fn: () => void): void;
}

/** The address a request is counted against, per the options. */
export function clientAddress(req: Req, opts: { clientIpHeader?: string; proxyHops?: number }): string | undefined {
  if (!opts.clientIpHeader) return req.socket.remoteAddress;
  const raw = req.headers[opts.clientIpHeader];
  const value = Array.isArray(raw) ? raw.join(',') : raw;
  if (!value) return req.socket.remoteAddress;
  const list = value.split(',').map((s) => s.trim()).filter(Boolean);
  const i = list.length - Math.max(1, opts.proxyHops ?? 1);
  return list[Math.max(0, i)];
}

function refuse(res: Res, status: number, retryAfter: number, message: string): void {
  res.status(status).set('Retry-After', String(retryAfter)).json({ jsonrpc: '2.0', error: { code: -32000, message }, id: null });
}

export interface RateLimiter {
  (req: Req, res: Res, next: () => void): void;
  /** For tests and diagnostics. */
  stats(): { inFlight: number; clients: number };
}

export function createRateLimiter(options: Partial<RateLimitOptions> = {}): RateLimiter {
  const o: RateLimitOptions = { ...RATE_LIMIT_DEFAULTS, ...options };
  for (const k of ['perClientPerMin', 'perClientBurst', 'globalPerMin', 'globalBurst', 'maxInFlight', 'maxClients'] as const) {
    if (!(Number.isFinite(o[k]) && o[k] >= 1)) throw new Error(`rate limit: ${k} must be a number of at least 1 (got ${o[k]})`);
  }
  const now = o.now ?? Date.now;
  const clients = new Map<string, Bucket>();
  const global: Bucket = { tokens: o.globalBurst, at: now() };
  let inFlight = 0;

  const limiter = ((req, res, next) => {
    if (inFlight >= o.maxInFlight) return refuse(res, 503, 1, 'Server busy: too many requests in progress. Try again in a moment.');
    const t = now();
    const key = clientKey(clientAddress(req, o));
    let bucket = clients.get(key);
    if (bucket) clients.delete(key); // re-inserted below, so the Map stays in least-recently-seen order
    else bucket = { tokens: o.perClientBurst, at: t };
    clients.set(key, bucket);
    while (clients.size > o.maxClients) clients.delete(clients.keys().next().value as string);
    const wait = take(bucket, t, o.perClientPerMin, o.perClientBurst);
    if (wait) return refuse(res, 429, wait, `Rate limit: at most ${o.perClientPerMin} requests a minute from one address. Try again in ${wait} s.`);
    const gwait = take(global, t, o.globalPerMin, o.globalBurst);
    if (gwait) return refuse(res, 503, gwait, `Server busy: this public demo endpoint is at its limit. Try again in ${gwait} s, or run TripCanvas locally.`);
    inFlight += 1;
    let done = false;
    const release = () => {
      if (done) return;
      done = true;
      inFlight -= 1;
    };
    res.once('finish', release);
    res.once('close', release);
    next();
  }) as RateLimiter;
  limiter.stats = () => ({ inFlight, clients: clients.size });
  return limiter;
}

/**
 * Reads the limits from the environment. Returns null when TRIPCANVAS_RATE_LIMIT is not `on`.
 *   TRIPCANVAS_RATE_LIMIT=on
 *   TRIPCANVAS_RATE_PER_CLIENT=120[/60]   per minute [/ burst]
 *   TRIPCANVAS_RATE_GLOBAL=1200[/300]     per minute [/ burst]
 *   TRIPCANVAS_MAX_IN_FLIGHT=32
 *   TRIPCANVAS_CLIENT_IP_HEADER=x-forwarded-for   TRIPCANVAS_PROXY_HOPS=1
 */
export function rateLimitFromEnv(env: Record<string, string | undefined>): Partial<RateLimitOptions> | null {
  if ((env.TRIPCANVAS_RATE_LIMIT ?? '').toLowerCase() !== 'on') return null;
  const pair = (v: string | undefined): [number?, number?] => {
    if (!v) return [];
    const [a, b] = v.split('/').map((s) => Number(s.trim()));
    return [a, b];
  };
  const out: Partial<RateLimitOptions> = {};
  const [pc, pcb] = pair(env.TRIPCANVAS_RATE_PER_CLIENT);
  const [g, gb] = pair(env.TRIPCANVAS_RATE_GLOBAL);
  if (pc !== undefined) out.perClientPerMin = pc;
  if (pcb !== undefined) out.perClientBurst = pcb;
  if (g !== undefined) out.globalPerMin = g;
  if (gb !== undefined) out.globalBurst = gb;
  if (env.TRIPCANVAS_MAX_IN_FLIGHT) out.maxInFlight = Number(env.TRIPCANVAS_MAX_IN_FLIGHT);
  if (env.TRIPCANVAS_CLIENT_IP_HEADER) out.clientIpHeader = env.TRIPCANVAS_CLIENT_IP_HEADER.trim().toLowerCase();
  if (env.TRIPCANVAS_PROXY_HOPS) out.proxyHops = Number(env.TRIPCANVAS_PROXY_HOPS);
  return out;
}
