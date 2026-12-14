#!/usr/bin/env node
// Checks a deployed TripCanvas MCP endpoint with the official MCP SDK client:
// initialize, list tools, call plan_trip, read the ui:// view resource, plus the HTTP edges
// (/health, GET /mcp 405, foreign path 404). Exits 1 on any failure.
// usage: node infra/remote/check-remote.mjs https://host/mcp   (required: no hosted endpoint is running)
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';

if (!process.argv[2]) {
  console.error('usage: node infra/remote/check-remote.mjs https://host/mcp\n(no hosted TripCanvas endpoint is running; pass your own deployment\'s URL)');
  process.exit(2);
}
const url = new URL(process.argv[2]);
const ok = (cond, msg) => {
  if (!cond) {
    console.error(`FAIL ${msg}`);
    process.exit(1);
  }
  console.log(`ok   ${msg}`);
};
const ms = (t0) => `${Math.round(performance.now() - t0)} ms`;

let t0 = performance.now();
const health = await fetch(new URL('/health', url));
ok(health.status === 200, `GET /health ${health.status} ${JSON.stringify(await health.json())} (${ms(t0)})`);

const client = new Client({ name: 'tripcanvas-remote-check', version: '0' });
t0 = performance.now();
await client.connect(new StreamableHTTPClientTransport(url));
const info = client.getServerVersion();
ok(info?.name === 'tripcanvas', `initialize: server ${info?.name} ${info?.version}, protocol ${client.transport?.protocolVersion ?? '?'} (${ms(t0)})`);

t0 = performance.now();
const { tools } = await client.listTools();
ok(tools.length === 4, `tools/list: ${tools.map((t) => t.name).join(', ')} (${ms(t0)})`);
const plan = tools.find((t) => t.name === 'plan_trip');
const uiUri = plan?._meta?.ui?.resourceUri ?? plan?._meta?.['ui/resourceUri'];
ok(typeof uiUri === 'string' && uiUri.startsWith('ui://'), `plan_trip links its view: ${uiUri}`);

t0 = performance.now();
const call = await client.callTool({ name: 'plan_trip', arguments: { destinations: ['Lisbon', 'Porto'], days: 6 } });
const text = call.content?.[0]?.text ?? '';
ok(!call.isError && /Lisbon/.test(text) && call.structuredContent, `tools/call plan_trip: "${text.split('\n')[0]}" (${ms(t0)})`);

t0 = performance.now();
const res = await client.readResource({ uri: uiUri });
const view = res.contents?.[0];
ok(view?.mimeType?.startsWith('text/html') && view.text.length > 100_000, `resources/read ${uiUri}: ${view?.mimeType}, ${view?.text.length} chars (${ms(t0)})`);
ok(!/<script[^>]+src="https?:/i.test(view.text), 'view loads no external scripts');
await client.close();

const get = await fetch(url);
ok(get.status === 405, `GET /mcp ${get.status}`);
const nf = await fetch(new URL('/nope', url));
ok(nf.status === 404, `GET /nope ${nf.status}`);
console.log('REMOTE OK', url.href);
