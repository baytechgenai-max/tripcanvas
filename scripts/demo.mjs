#!/usr/bin/env node
// Try TripCanvas in a browser with no AI client: a minimal MCP Apps host with a form where the
// model would be. It runs the built server and embeds the built view through a real AppBridge.
// Usage: npm run build && node scripts/demo.mjs
//   PORT      the page's port (default 4173; 0 picks a free one, and the printed URL shows which)
//   MCP_PORT  the MCP server's port (default: a free one, so two demos or tests never collide)
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { startServer } from './free-port.mjs';
import { demoPage } from './web-demo/page.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const WEB_PORT = Number(process.env.PORT ?? 4173);
const FIXED_MCP_PORT = process.env.MCP_PORT ? Number(process.env.MCP_PORT) : undefined;

const viewPath = join(root, 'frontend', 'dist', 'index.html');
const serverPath = join(root, 'backend', 'dist', 'index.js');
if (!existsSync(viewPath) || !existsSync(serverPath)) {
  console.error('Build first: npm run build');
  process.exit(1);
}

const bundle = await build({
  entryPoints: [join(root, 'scripts', 'e2e', 'host.ts')],
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  write: false,
  logLevel: 'silent',
});
const hostJs = bundle.outputFiles[0].text;
const viewHtml = readFileSync(viewPath, 'utf8');

// The page is shared with the static web demo (scripts/build-web-demo.mjs).
const page = demoPage();

let mcp;
let MCP_PORT;
if (FIXED_MCP_PORT) {
  MCP_PORT = FIXED_MCP_PORT;
  mcp = spawn(process.execPath, [serverPath, '--http', '--port', String(MCP_PORT)], { stdio: 'ignore' });
} else {
  ({ child: mcp, port: MCP_PORT } = await startServer(serverPath));
}
const MCP_URL = `http://127.0.0.1:${MCP_PORT}`;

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

const send = (res, status, type, body) => res.writeHead(status, { 'Content-Type': type }).end(body);
const web = createServer(async (req, res) => {
  try {
    if (req.method === 'POST' && req.url === '/call') {
      let body = '';
      for await (const chunk of req) body += chunk;
      send(res, 200, 'application/json', JSON.stringify(await mcpCall(JSON.parse(body))));
    } else if (req.url.split('?')[0] === '/' || req.url.split(/[?#]/)[0] === '/index.html') send(res, 200, 'text/html; charset=utf-8', page);
    else if (req.url === '/host.js') send(res, 200, 'text/javascript; charset=utf-8', hostJs);
    else if (req.url.split('?')[0] === '/view.html') send(res, 200, 'text/html; charset=utf-8', viewHtml);
    else if (req.url === '/favicon.ico') res.writeHead(204).end();
    else res.writeHead(404).end();
  } catch (e) {
    send(res, 500, 'text/plain; charset=utf-8', String(e.message ?? e));
  }
});

const stop = () => {
  web.close();
  mcp.kill();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
mcp.on('exit', (code) => {
  if (code) {
    console.error(`The MCP server exited with code ${code}. Is port ${MCP_PORT} in use? Set MCP_PORT.`);
    process.exit(1);
  }
});

web.on('error', (e) => {
  console.error(`The demo page could not listen on port ${WEB_PORT}: ${e.message}. Set PORT (0 picks a free one).`);
  mcp.kill();
  process.exit(1);
});
web.listen(WEB_PORT, '127.0.0.1', () => {
  // With PORT=0 the OS picked the port: print the real one (scripts/e2e-host.mjs reads this line).
  console.log(`TripCanvas demo: http://127.0.0.1:${web.address().port}  (Ctrl+C to stop)`);
});
