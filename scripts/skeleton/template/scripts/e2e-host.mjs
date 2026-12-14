#!/usr/bin/env node
// End-to-end test of the view inside a real MCP Apps host (AppBridge from ext-apps), in headless
// Chrome. The view's tool calls go: iframe -> AppBridge -> this runner -> the built server over HTTP.
// Usage: npm run build && npm run e2e        (needs Google Chrome; set E2E_CHANNEL=chromium otherwise)
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import { startServer } from './free-port.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const hostJs = (
  await build({ entryPoints: [join(root, 'scripts', 'e2e', 'host.ts')], bundle: true, format: 'esm', platform: 'browser', target: 'es2022', write: false, logLevel: 'silent' })
).outputFiles[0].text;
const viewHtml = readFileSync(join(root, 'frontend', 'dist', 'index.html'), 'utf8');
const hostHtml =
  '<!doctype html><meta charset="utf-8"><title>test host</title>' +
  '<body style="margin:0"><iframe id="view" style="width:100%;height:600px;border:0"></iframe>' +
  '<script type="module" src="/host.js"></script></body>';

// The built server on a port the OS picks.
const { child: mcp, url: MCP_URL } = await startServer(join(root, 'backend', 'dist', 'index.js'));
let rpcId = 0;
async function mcpCall(params) {
  const res = await fetch(`${MCP_URL}/mcp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: ++rpcId, method: 'tools/call', params }),
  });
  const text = await res.text();
  const line = text.split('\n').find((l) => l.startsWith('data: '));
  const msg = JSON.parse(line ? line.slice(6) : text);
  if (msg.error) throw new Error(msg.error.message ?? JSON.stringify(msg.error));
  return msg.result;
}

const web = createServer(async (req, res) => {
  try {
    if (req.method === 'POST' && req.url === '/call') {
      let body = '';
      for await (const chunk of req) body += chunk;
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(await mcpCall(JSON.parse(body))));
    } else if (req.url === '/') res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(hostHtml);
    else if (req.url === '/host.js') res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8' }).end(hostJs);
    else if (req.url === '/view.html') res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(viewHtml);
    else if (req.url === '/favicon.ico') res.writeHead(204).end();
    else res.writeHead(404).end();
  } catch (e) {
    res.writeHead(500).end(String(e));
  }
});
await new Promise((r) => web.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${web.address().port}`;

let browser;
let code = 0;
try {
  browser = await chromium.launch({ channel: process.env.E2E_CHANNEL ?? 'chrome', headless: true });
  const page = await browser.newPage();
  page.setDefaultTimeout(10_000);
  const errors = [];
  const external = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('request', (r) => {
    if (!r.url().startsWith(base) && !r.url().startsWith('data:')) external.push(r.url());
  });

  await page.goto(`${base}/`);
  await page.waitForFunction(() => window.host);
  await page.evaluate(() => window.host.ready);
  const view = page.frames().find((f) => f.url().endsWith('/view.html'));
  assert.ok(view, 'the view iframe should load');

  // 1. The model calls the tool: the host passes the input, then the result, to the view.
  await page.evaluate(() => window.host.show('say_hello', { name: 'Ada' }));
  await view.waitForFunction(() => document.querySelector('h1')?.textContent === 'Hello, Ada!');
  // The test host sends the dark theme; the view applies it.
  assert.equal(await view.evaluate(() => document.documentElement.getAttribute('data-theme')), 'dark');
  console.log(`tool result rendered: "${await view.textContent('h1')}", host theme applied`);

  // 2. The view calls the server through the host, re-renders and tells the model.
  await view.fill('input', 'Grace');
  await view.click('button');
  await view.waitForFunction(() => document.querySelector('h1')?.textContent === 'Hello, Grace!');
  const last = await page.evaluate(() => window.host.calls.at(-1));
  assert.deepEqual([last.name, last.arguments], ['say_hello', { name: 'Grace' }]);
  await page.waitForFunction(() => window.host.contexts.length >= 1);
  const context = await page.evaluate(() => window.host.contexts.at(-1).content[0].text);
  assert.match(context, /Grace/);
  console.log(`view called the server and updated the model: "${context}"`);

  // 3. An error result is shown as text, and a malformed result is not drawn.
  await page.evaluate(() => window.host.show('say_hello', { name: 'x'.repeat(101) }));
  await view.waitForFunction(() => /at most 100 characters/.test(document.querySelector('.status')?.textContent ?? ''));
  await page.evaluate(() => window.host.result({ greeting: 42 }));
  await view.waitForFunction(() => document.querySelector('.status')?.textContent === 'The result could not be read.');
  assert.equal(await view.textContent('h1'), 'Hello, Grace!');
  console.log('error and malformed results: shown as text, the card kept');

  assert.deepEqual(external, [], `the view made outside requests: ${external.join(', ')}`);
  // The oversized call is refused on purpose; nothing else may log an error.
  assert.deepEqual(errors, []);
  console.log('\nE2E OK');
} catch (e) {
  code = 1;
  console.error(e);
} finally {
  await browser?.close();
  web.close();
  mcp.kill();
}
process.exit(code);
