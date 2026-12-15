import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const entry = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'index.ts');

const freePort = (): Promise<number> =>
  new Promise((resolve, reject) => {
    const s = createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address() as { port: number };
      s.close(() => resolve(port));
    });
  });

async function withServer(extra: string[], fn: (url: string, log: string) => Promise<void>): Promise<void> {
  const port = await freePort();
  const child = spawn(process.execPath, ['--import', 'tsx', entry, '--http', '--port', String(port), ...extra], {
    stdio: ['ignore', 'ignore', 'pipe'],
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
    await fn(`http://127.0.0.1:${port}/mcp`, log);
  } finally {
    child.kill();
  }
}

const list = (url: string, origin?: string) =>
  fetch(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      ...(origin ? { origin } : {}),
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
  });

test('by default a web origin is refused, while clients with no Origin and localhost origins work', { timeout: 60_000 }, async () => {
  await withServer([], async (url) => {
    const none = await list(url);
    assert.equal(none.status, 200);
    await none.text();
    const local = await list(url, 'http://localhost:5173');
    assert.equal(local.status, 200);
    await local.text();
    const web = await list(url, 'https://claude.ai');
    assert.notEqual(web.status, 200);
    await web.text();
  });
});

test('--allow-origin lets a named web chat origin in and still refuses others', { timeout: 60_000 }, async () => {
  await withServer(['--allow-origin', 'https://claude.ai', '--allow-origin', 'https://chatgpt.com'], async (url, log) => {
    assert.match(log, /also accepting origins: claude\.ai, chatgpt\.com/);
    for (const origin of ['https://claude.ai', 'https://chatgpt.com', undefined]) {
      const r = await list(url, origin);
      assert.equal(r.status, 200, String(origin));
      const body = await r.text();
      assert.match(body, /plan_trip/);
    }
    const other = await list(url, 'https://evil.example');
    assert.notEqual(other.status, 200);
    await other.text();
  });
});

test('--allow-origin refuses something that is not an origin', { timeout: 60_000 }, async () => {
  const child = spawn(process.execPath, ['--import', 'tsx', entry, '--http', '--port', '0', '--allow-origin', 'https://claude.ai/some/path'], {
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  let log = '';
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (d: string) => (log += d));
  const code = await new Promise<number | null>((resolve) => child.once('exit', resolve));
  assert.equal(code, 2);
  assert.match(log, /not an origin/);
});
