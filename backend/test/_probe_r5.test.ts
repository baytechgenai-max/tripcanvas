import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { createServer } from '../src/server.js';
import { test } from 'node:test';
test('probe', async () => {
  const [a, b] = InMemoryTransport.createLinkedPair();
  const server = createServer();
  const client = new Client({ name: 'p', version: '0' });
  await Promise.all([server.connect(a), client.connect(b)]);
  const call = async (args: any) => (await client.callTool({ name: 'plan_trip', arguments: args })) as any;
  for (const args of [{ destinations: ['Tokyo'], days: 60 }, { destinations: ['Japan'], days: 45 }, { destinations: ['Tokyo','Kyoto'], days: 60 }, {destinations:['Rome'], days: 31}]) {
    const r = await call(args);
    const t = r.structuredContent;
    console.log(JSON.stringify(args), '->', r.isError ? r.content[0].text : t.title, JSON.stringify(t?.request.destinations));
    if (!t) continue;
    const re = await call({ ...t.request, pace: 'packed' });
    console.log('  replan:', re.isError ? 'ERROR ' + re.content[0].text : re.structuredContent.title);
  }
  await client.close();
});
