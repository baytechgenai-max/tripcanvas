#!/usr/bin/env node
// The one script that makes real calls to the live services (Open-Meteo and Frankfurter): plans a
// short trip with both live adapters on and prints what came back. Never run in CI or by the tests
// (which use a fake network); it does nothing unless asked twice over: `--yes`, and not under CI.
//   npm run live:probe -- --yes
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { createLive } from '../backend/src/live/index.ts';
import { createServer } from '../backend/src/server.ts';

if (!process.argv.includes('--yes')) {
  console.log('live:probe makes real requests to api.open-meteo.com, archive-api.open-meteo.com and api.frankfurter.dev.\nRun it with --yes to go ahead: npm run live:probe -- --yes');
  process.exit(0);
}
if (process.env.CI) {
  console.log('live:probe does not run under CI: the tests must not depend on outside services.');
  process.exit(0);
}

const day = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const [a, b] = InMemoryTransport.createLinkedPair();
const server = createServer({ live: createLive(['weather', 'fx']) });
const client = new Client({ name: 'tripcanvas-live-probe', version: '0' });
await Promise.all([server.connect(a), client.connect(b)]);
let bad = 0;
// One trip in the forecast window, one beyond it (recent years), one with a currency the ECB lacks.
for (const args of [
  { destinations: ['Lisbon', 'Porto'], days: 4, startDate: day(3), currency: 'GBP' },
  { destinations: ['Tokyo'], days: 2, startDate: day(120) },
  { destinations: ['Hanoi'], days: 2 },
]) {
  const r = await client.callTool({ name: 'plan_trip', arguments: args });
  const text = r.content[0].text;
  console.log(`\n# ${JSON.stringify(args)}\n${text.slice(text.indexOf('\nLive ') + 1)}`);
  const live = r.structuredContent.live;
  if (args.startDate && live.weather.status !== 'ok') bad++;
  if (live.fx.rates.some((x) => x.status !== 'ok' && x.note !== 'not among the ECB reference rates')) bad++;
}
await client.close();
console.log(bad ? `\n${bad} live value(s) unavailable` : '\nlive:probe OK');
process.exit(bad ? 1 : 0);
