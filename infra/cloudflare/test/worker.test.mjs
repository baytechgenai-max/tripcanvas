// The public Worker's own gates, run in Node against worker.ts (no Cloudflare needed).
// Run: node --import tsx --test infra/cloudflare/test/worker.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker.ts';

const HOST = 'tripcanvas-mcp.example.test';
const env = { ALLOWED_HOSTS: HOST };
const ctx = { waitUntil() {} };
let ip = 0;

function post(body, headers = {}) {
  ip += 1; // a fresh address per request, so the per-isolate limiter never interferes
  return worker.fetch(
    new Request(`https://${HOST}/mcp`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        'mcp-protocol-version': '2025-06-18',
        'cf-connecting-ip': `198.51.100.${ip % 250}`,
        ...headers,
      },
      body,
      duplex: 'half',
    }),
    env,
    ctx,
  );
}

const ping = (id) => ({ jsonrpc: '2.0', id, method: 'ping' });

test('a single request still works', async () => {
  const res = await post(JSON.stringify(ping(1)));
  assert.equal(res.status, 200);
  assert.equal((await res.json()).id, 1);
});

test('a JSON-RPC batch is refused: one HTTP request must not buy many tool calls', async () => {
  const batch = Array.from({ length: 20 }, (_, i) => ping(i));
  const res = await post(JSON.stringify(batch));
  assert.equal(res.status, 400);
  const body = await res.json();
  assert.equal(body.error.code, -32600);
  assert.match(body.error.message, /batch/i);
});

test('a body over the cap without Content-Length is cut off while streaming', async () => {
  const chunk = new TextEncoder().encode(' '.repeat(64 * 1024));
  let sent = 0;
  const stream = new ReadableStream({
    pull(c) {
      if (sent >= 64) return c.close(); // 4 MB if read to the end
      sent += 1;
      c.enqueue(chunk);
    },
  });
  const res = await post(stream);
  assert.equal(res.status, 413);
  assert.ok(sent < 8, `read ${sent} chunks of 64 kB before refusing; expected to stop just past 100 kB`);
});

test('the cap counts bytes, not UTF-16 units', async () => {
  // 40 000 three-byte characters: 120 kB on the wire, 40 000 string units.
  const res = await post(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping', params: { p: '一'.repeat(40_000) } }), {
    'content-length': undefined,
  });
  assert.equal(res.status, 413);
});

test('/health does not publish the isolate counters', async () => {
  const res = await worker.fetch(new Request(`https://${HOST}/health`), env, ctx);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.limits.isolate, undefined);
});
