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

const page = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>TripCanvas demo</title>
<style>
  :root { color-scheme: light dark; --bg: #f6f5f2; --card: #fff; --fg: #1c1b19; --fg2: #6d6b65; --line: #e4e2dc; --accent: #e8590c; }
  @media (prefers-color-scheme: dark) { :root { --bg: #151514; --card: #1e1d1b; --fg: #f2f0ea; --fg2: #a8a59c; --line: #3b3a36; --accent: #ff8a4c; } }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--bg); color: var(--fg); font: 14px/1.45 system-ui, -apple-system, 'Segoe UI', sans-serif; }
  main { max-width: 820px; margin: 0 auto; padding: 16px 12px 40px; }
  h1 { font-size: 18px; margin: 0 0 2px; }
  p { color: var(--fg2); margin: 0 0 12px; }
  form { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 8px 10px; background: var(--card); border: 1px solid var(--line); border-radius: 12px; padding: 12px; }
  label { display: flex; flex-direction: column; gap: 3px; font-size: 12px; color: var(--fg2); }
  label.wide { grid-column: 1 / -1; }
  input { font: inherit; color: var(--fg); background: transparent; border: 1px solid var(--line); border-radius: 8px; padding: 6px 8px; min-width: 0; }
  .row { grid-column: 1 / -1; display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
  button { font: inherit; font-weight: 600; border: 0; border-radius: 999px; padding: 7px 16px; cursor: pointer; background: var(--accent); color: #fff; }
  button.alt { background: transparent; color: var(--fg); border: 1px solid var(--line); }
  #status { color: var(--fg2); font-size: 13px; }
  iframe { display: block; width: 100%; height: 900px; border: 1px solid var(--line); border-radius: 12px; margin-top: 12px; background: var(--card); }
</style>
</head>
<body>
<main>
  <h1>TripCanvas demo</h1>
  <p>The form stands in for the AI model. Everything below it is the real MCP App, talking to the real server.</p>
  <form id="f">
    <label class="wide">Cities, comma separated<input id="dest" value="Tokyo, Kyoto, Osaka" required></label>
    <label>Days<input id="days" type="number" min="1" max="60" value="8"></label>
    <label>Travelers<input id="trav" type="number" min="1" max="12" value="2"></label>
    <label>Budget, USD<input id="budget" type="number" min="1" value="4000"></label>
    <label>Start date<input id="start" type="date"></label>
    <label class="wide">Interests, comma separated<input id="int" value="food"></label>
    <div class="row">
      <button type="submit">Plan trip</button>
      <button type="button" class="alt" id="explore">Where should I go?</button>
      <button type="button" class="alt" id="japan">8 days in Japan</button>
      <button type="button" class="alt" id="october">October in Europe</button>
      <button type="button" class="alt" id="rail">Rail through Europe</button>
      <span id="status" role="status"></span>
    </div>
  </form>
  <iframe id="view" title="TripCanvas"></iframe>
</main>
<script>
  window.HOST_THEME = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  window.HOST_SAVE = true;
  window.HOST_AUTOSIZE = true;
</script>
<script type="module" src="/host.js"></script>
<script type="module">
  const el = (id) => document.getElementById(id);
  const val = (id) => el(id).value.trim();
  const list = (id) => val(id).split(',').map((s) => s.trim()).filter(Boolean);
  const status = (text) => { el('status').textContent = text; };
  async function bridge() {
    while (!window.host) await new Promise((r) => setTimeout(r, 50));
    await window.host.ready;
    return window.host;
  }
  function planArgs() {
    const a = { destinations: list('dest') };
    if (val('days')) a.days = Number(val('days'));
    if (val('trav')) a.travelers = Number(val('trav'));
    if (val('budget')) a.budgetUSD = Number(val('budget'));
    if (val('start')) a.startDate = val('start');
    if (list('int').length) a.interests = list('int');
    return a;
  }
  async function run(name, args) {
    status('Working...');
    try {
      const failed = await (await bridge()).show(name, args);
      status(failed ? 'The server returned an error (see the view).' : '');
    } catch (e) {
      status(String(e.message || e));
    }
  }
  el('f').addEventListener('submit', (e) => { e.preventDefault(); run('plan_trip', planArgs()); });
  el('explore').addEventListener('click', () => {
    const month = val('start') ? Number(val('start').slice(5, 7)) : new Date().getMonth() + 1;
    run('explore_destinations', { month, interests: list('int'), limit: 8 });
  });
  // Starter buttons fill the form, plan at a good time of year, and adopt the day count.
  async function preset(cities, month, extra) {
    el('dest').value = cities.join(', ');
    const year = new Date().getFullYear() + 1;
    const start = new Date(Date.UTC(year, month - 1, 1));
    while (start.getUTCDay() !== 5) start.setUTCDate(start.getUTCDate() + 1);
    el('start').value = start.toISOString().slice(0, 10);
    // No total days: let each city have its ideal stay, then show that count in the form.
    el('days').value = '';
    status('Working...');
    try {
      const h = await bridge();
      const args = { ...planArgs(), ...(extra || {}) };
      await h.show('plan_trip', args);
      const result = await h.showJson('plan_trip', args);
      if (result.isError) status(result.content[0].text);
      else {
        el('days').value = String(result.structuredContent.totalDays);
        status('');
      }
    } catch (e) {
      status(String(e.message || e));
    }
  }
  // The button promises 8 days, so it asks for 8 (the ideal stays would add up to 12).
  el('japan').addEventListener('click', () => preset(['Tokyo', 'Kyoto', 'Osaka'], 4, { days: 8 }));
  el('october').addEventListener('click', () => preset(['Lisbon', 'Barcelona', 'Rome'], 10));
  el('rail').addEventListener('click', () => preset(['Madrid', 'Paris', 'Rome'], 10, { travelMode: 'train' }));
  run('plan_trip', planArgs());
</script>
</body>
</html>`;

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
    } else if (req.url === '/') send(res, 200, 'text/html; charset=utf-8', page);
    else if (req.url === '/host.js') send(res, 200, 'text/javascript; charset=utf-8', hostJs);
    else if (req.url === '/view.html') send(res, 200, 'text/html; charset=utf-8', viewHtml);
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
