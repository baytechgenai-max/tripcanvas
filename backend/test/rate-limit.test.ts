// Abuse limits for the public endpoint (backend/src/rate-limit.ts). The unit tests drive the
// limiter with a fake clock; the last test starts the real HTTP entry point with the limits on and
// checks that /mcp answers 429 with Retry-After once a client's burst is spent (on the code before
// the limiter it answered 200 every time).
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { clientAddress, clientKey, createRateLimiter, rateLimitFromEnv } from '../src/rate-limit.js';
// @ts-expect-error plain JS helper shared with the scripts
import { freePort } from '../../scripts/free-port.mjs';

interface Answer {
  status: number;
  headers: Record<string, string>;
  body?: { error?: { message: string } };
  passed: boolean;
}

function harness(opts: Parameters<typeof createRateLimiter>[0]) {
  let t = 1_000_000;
  const limiter = createRateLimiter({ ...opts, now: () => t });
  const open: (() => void)[] = [];
  const hit = (addr = '203.0.113.7', headers: Record<string, string> = {}, keepOpen = false): Answer => {
    const answer: Answer = { status: 200, headers: {}, passed: false };
    const listeners: Record<string, (() => void)[]> = {};
    const res = {
      headersSent: false,
      status(code: number) {
        answer.status = code;
        return res;
      },
      set(k: string, v: string) {
        answer.headers[k.toLowerCase()] = v;
        return res;
      },
      json(body: unknown) {
        answer.body = body as Answer['body'];
      },
      once(event: string, fn: () => void) {
        (listeners[event] ??= []).push(fn);
      },
    };
    limiter({ headers, socket: { remoteAddress: addr } }, res, () => {
      answer.passed = true;
    });
    const finish = () => listeners.finish?.forEach((f) => f());
    if (answer.passed && keepOpen) open.push(finish);
    else finish();
    return answer;
  };
  return { hit, limiter, advance: (ms: number) => (t += ms), finishAll: () => open.splice(0).forEach((f) => f()) };
}

test('one client gets its burst, then 429 with Retry-After, then tokens come back with time', () => {
  const h = harness({ perClientPerMin: 60, perClientBurst: 5 });
  for (let i = 0; i < 5; i++) assert.equal(h.hit().passed, true, `request ${i + 1} of the burst`);
  const refused = h.hit();
  assert.equal(refused.passed, false);
  assert.equal(refused.status, 429);
  assert.equal(refused.headers['retry-after'], '1');
  assert.match(refused.body!.error!.message, /^Rate limit: at most 60 requests a minute/);
  // Another client is not affected.
  assert.equal(h.hit('198.51.100.9').passed, true);
  h.advance(1000); // 60 a minute = one token a second
  assert.equal(h.hit().passed, true);
  assert.equal(h.hit().passed, false);
  h.advance(60_000); // refills only up to the burst
  for (let i = 0; i < 5; i++) assert.equal(h.hit().passed, true);
  assert.equal(h.hit().passed, false);
});

test('the global bucket caps all clients together with 503', () => {
  const h = harness({ perClientPerMin: 1000, perClientBurst: 1000, globalPerMin: 120, globalBurst: 10 });
  let passed = 0;
  for (let i = 0; i < 50; i++) if (h.hit(`192.0.2.${i}`).passed) passed++;
  assert.equal(passed, 10);
  const r = h.hit('192.0.2.200');
  assert.equal(r.status, 503);
  assert.match(r.body!.error!.message, /^Server busy/);
  assert.ok(Number(r.headers['retry-after']) >= 1);
  h.advance(500); // 120 a minute = one token per 500 ms
  assert.equal(h.hit('192.0.2.201').passed, true);
});

test('requests in flight are capped and released when the response ends', () => {
  const h = harness({ maxInFlight: 3, perClientBurst: 100, perClientPerMin: 100 });
  for (let i = 0; i < 3; i++) assert.equal(h.hit(undefined, {}, true).passed, true);
  assert.equal(h.limiter.stats().inFlight, 3);
  const busy = h.hit();
  assert.equal(busy.status, 503);
  assert.match(busy.body!.error!.message, /too many requests in progress/);
  h.finishAll();
  assert.equal(h.limiter.stats().inFlight, 0);
  assert.equal(h.hit().passed, true);
});

test('client buckets are bounded; the least recently seen is dropped', () => {
  const h = harness({ maxClients: 100, perClientBurst: 1, perClientPerMin: 1 });
  for (let i = 0; i < 1000; i++) h.hit(`10.0.${i >> 8}.${i & 255}`);
  assert.equal(h.limiter.stats().clients, 100);
});

test('addresses: IPv4, IPv4-mapped, IPv6 by /64, junk shared', () => {
  assert.equal(clientKey('203.0.113.7'), '203.0.113.7');
  assert.equal(clientKey('::ffff:203.0.113.7'), '203.0.113.7');
  assert.equal(clientKey('2001:db8:1:2:aaaa::1'), '2001:db8:1:2::/64');
  assert.equal(clientKey('2001:db8:1:2:ffff:ffff:ffff:ffff'), '2001:db8:1:2::/64');
  assert.equal(clientKey('[2001:0db8:0001:0002::5]'), '2001:db8:1:2::/64');
  assert.equal(clientKey('::1'), '0:0:0:0::/64');
  assert.equal(clientKey('not an address'), 'unknown');
  assert.equal(clientKey(undefined), 'unknown');
  // One IPv6 subscriber rotating addresses inside its /64 shares one bucket.
  const h = harness({ perClientPerMin: 60, perClientBurst: 3 });
  for (let i = 1; i <= 3; i++) assert.equal(h.hit(`2001:db8:1:2::${i}`).passed, true);
  assert.equal(h.hit('2001:db8:1:2::99').status, 429);
});

test('a forwarded header is read from the right, so a client cannot choose its own key', () => {
  const opts = { clientIpHeader: 'x-forwarded-for', proxyHops: 1 };
  const req = (xff?: string) => ({ headers: xff === undefined ? {} : { 'x-forwarded-for': xff }, socket: { remoteAddress: '10.1.2.3' } });
  assert.equal(clientAddress(req('198.51.100.1'), opts), '198.51.100.1');
  assert.equal(clientAddress(req('1.1.1.1, 2.2.2.2, 198.51.100.1'), opts), '198.51.100.1');
  assert.equal(clientAddress(req('1.1.1.1, 198.51.100.1, 10.0.0.1'), { ...opts, proxyHops: 2 }), '198.51.100.1');
  assert.equal(clientAddress(req(), opts), '10.1.2.3');
  assert.equal(clientAddress(req('1.1.1.1'), {}), '10.1.2.3', 'without a configured header the socket address is used');
  // Spoofed left-hand entries all count against the real address.
  const h = harness({ perClientPerMin: 60, perClientBurst: 2, ...opts });
  assert.equal(h.hit('10.0.0.1', { 'x-forwarded-for': 'a, 198.51.100.1' }).passed, true);
  assert.equal(h.hit('10.0.0.1', { 'x-forwarded-for': 'b, 198.51.100.1' }).passed, true);
  assert.equal(h.hit('10.0.0.1', { 'x-forwarded-for': 'c, 198.51.100.1' }).status, 429);
});

test('environment parsing: off unless on, numbers and bursts read, bad numbers refused', () => {
  assert.equal(rateLimitFromEnv({}), null);
  assert.equal(rateLimitFromEnv({ TRIPCANVAS_RATE_LIMIT: 'off' }), null);
  assert.deepEqual(rateLimitFromEnv({ TRIPCANVAS_RATE_LIMIT: 'on' }), {});
  assert.deepEqual(
    rateLimitFromEnv({
      TRIPCANVAS_RATE_LIMIT: 'ON',
      TRIPCANVAS_RATE_PER_CLIENT: '30/10',
      TRIPCANVAS_RATE_GLOBAL: '600',
      TRIPCANVAS_MAX_IN_FLIGHT: '8',
      TRIPCANVAS_CLIENT_IP_HEADER: 'X-Forwarded-For',
      TRIPCANVAS_PROXY_HOPS: '1',
    }),
    { perClientPerMin: 30, perClientBurst: 10, globalPerMin: 600, maxInFlight: 8, clientIpHeader: 'x-forwarded-for', proxyHops: 1 },
  );
  assert.throws(() => createRateLimiter({ perClientPerMin: Number('abc') }), /perClientPerMin must be a number/);
  assert.throws(() => createRateLimiter({ maxInFlight: 0 }), /maxInFlight/);
});

test('the HTTP entry point applies the limits to /mcp when TRIPCANVAS_RATE_LIMIT=on', async () => {
  const entry = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'index.ts');
  const port: number = await freePort('127.0.0.1');
  const child = spawn(process.execPath, ['--import', 'tsx', entry, '--http', '--port', String(port)], {
    stdio: ['ignore', 'ignore', 'pipe'],
    // 6 per minute (one token every 10 s) with a burst of 3: the fourth request is over the limit however slow
    // the machine is. 60/3 let a slow runner refill a token between requests (macos-15-intel, 27 Dec).
    env: { ...process.env, TRIPCANVAS_RATE_LIMIT: 'on', TRIPCANVAS_RATE_PER_CLIENT: '6/3' },
  });
  try {
    let log = '';
    child.stderr.setEncoding('utf8');
    await new Promise<void>((resolve, reject) => {
      child.stderr.on('data', (d: string) => {
        log += d;
        if (log.includes('listening')) resolve();
      });
      child.once('exit', (code) => reject(new Error(`server exited ${code}: ${log}`)));
    });
    assert.match(log, /\(rate limits on\)/);
    const url = `http://127.0.0.1:${port}`;
    const list = () =>
      fetch(`${url}/mcp`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
      });
    const statuses: number[] = [];
    let last: Response | undefined;
    for (let i = 0; i < 4; i++) {
      last = await list();
      statuses.push(last.status);
      if (i < 3) await last.text();
    }
    assert.deepEqual(statuses, [200, 200, 200, 429]);
    assert.ok(Number(last!.headers.get('retry-after')) >= 1);
    const body = (await last!.json()) as { jsonrpc: string; error: { message: string } };
    assert.equal(body.jsonrpc, '2.0');
    assert.match(body.error.message, /^Rate limit/);
    // /health is not limited.
    for (let i = 0; i < 5; i++) assert.equal((await fetch(`${url}/health`)).status, 200);
  } finally {
    child.kill();
    await once(child, 'exit').catch(() => {});
  }
});
