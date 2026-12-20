// The one place the live adapters reach the network. Every request has a timeout, answers are
// cached in the process, a service that just failed is not asked again for a minute, and nothing
// here throws past `getJson`'s caller as anything but a LiveError with a reason a person can read.

export type FetchLike = (url: string, init?: { signal?: AbortSignal; headers?: Record<string, string> }) => Promise<{
  ok: boolean;
  status: number;
  headers: { get(name: string): string | null };
  text(): Promise<string>;
}>;

export class LiveError extends Error {}

export interface HttpOptions {
  fetch: FetchLike;
  /** Per request, in milliseconds. */
  timeoutMs: number;
  now: () => number;
}

/** Answers larger than this are refused: a real one is a few kilobytes. */
const MAX_BYTES = 2_000_000;
/** Entries kept; the oldest goes first. */
const MAX_ENTRIES = 256;
/** How long a service that failed is left alone. */
const BACKOFF_MS = 60_000;

interface Entry {
  expires: number;
  fetchedAt: number;
  value: Promise<unknown>;
}

export interface Fetched<T> {
  value: T;
  /** When this value came from the service (ms since the epoch); a cached value keeps its time. */
  fetchedAt: number;
}

export class LiveHttp {
  private cache = new Map<string, Entry>();
  private down = new Map<string, number>();
  constructor(private o: HttpOptions) {}

  /** GET `url` as JSON, from the cache when it is younger than `ttlMs`. */
  async getJson<T = unknown>(url: string, ttlMs: number): Promise<Fetched<T>> {
    const now = this.o.now();
    const hit = this.cache.get(url);
    if (hit && hit.expires > now) return { value: (await hit.value) as T, fetchedAt: hit.fetchedAt };
    const host = new URL(url).host;
    const until = this.down.get(host) ?? 0;
    if (until > now) throw new LiveError(`${host} did not answer a moment ago; trying again after a minute`);
    const entry: Entry = { expires: now + ttlMs, fetchedAt: now, value: this.request(url, host) };
    this.cache.delete(url);
    this.cache.set(url, entry);
    while (this.cache.size > MAX_ENTRIES) this.cache.delete(this.cache.keys().next().value!);
    try {
      return { value: (await entry.value) as T, fetchedAt: entry.fetchedAt };
    } catch (e) {
      if (this.cache.get(url) === entry) this.cache.delete(url);
      throw e;
    }
  }

  private async request(url: string, host: string): Promise<unknown> {
    let res;
    try {
      res = await this.o.fetch(url, { signal: AbortSignal.timeout(this.o.timeoutMs), headers: { accept: 'application/json' } });
    } catch (e) {
      this.down.set(host, this.o.now() + BACKOFF_MS);
      const timedOut = e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError');
      throw new LiveError(timedOut ? `${host} did not answer within ${this.o.timeoutMs} ms` : `${host} could not be reached`);
    }
    if (!res.ok) {
      // A 4xx is about this request; a 5xx or a rate limit is the service's state, so back off.
      if (res.status >= 500 || res.status === 429) this.down.set(host, this.o.now() + BACKOFF_MS);
      throw new LiveError(`${host} answered HTTP ${res.status}`);
    }
    const size = Number(res.headers.get('content-length') ?? 0);
    if (size > MAX_BYTES) throw new LiveError(`${host} sent an answer too large to use`);
    const body = await res.text();
    if (body.length > MAX_BYTES) throw new LiveError(`${host} sent an answer too large to use`);
    try {
      return JSON.parse(body);
    } catch {
      throw new LiveError(`${host} sent an answer that is not JSON`);
    }
  }
}
