// The server through a real MCP client, in memory: what a host sees, without a network.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { createServer, greet, NAME_LIMIT, VIEW_URI } from '../src/server.js';

async function connect() {
  const [a, b] = InMemoryTransport.createLinkedPair();
  const server = createServer();
  const client = new Client({ name: 'test', version: '0' });
  await Promise.all([server.connect(a), client.connect(b)]);
  return client;
}

test('greet is a pure function', () => {
  assert.deepEqual(greet('  Ada   Lovelace '), { greeting: 'Hello, Ada Lovelace!', name: 'Ada Lovelace', letters: 11 });
});

test('the tool is listed with its UI, its limits and read-only hints', async () => {
  const client = await connect();
  const { tools } = await client.listTools();
  const tool = tools.find((t) => t.name === 'say_hello');
  assert.ok(tool);
  assert.equal((tool._meta as { ui?: { resourceUri?: string } }).ui?.resourceUri, VIEW_URI);
  assert.equal(tool.annotations?.readOnlyHint, true);
  assert.equal((tool.inputSchema.properties as Record<string, { maxLength?: number }>).name.maxLength, NAME_LIMIT);
  await client.close();
});

test('a result carries text for the model and structuredContent for the view', async () => {
  const client = await connect();
  const r = (await client.callTool({ name: 'say_hello', arguments: { name: 'Ada' } })) as {
    content: { type: string; text: string }[];
    structuredContent: unknown;
  };
  assert.equal(r.content[0].text, 'Hello, Ada! (3 letters)');
  assert.deepEqual(r.structuredContent, { greeting: 'Hello, Ada!', name: 'Ada', letters: 3 });
  await client.close();
});

test('oversized input is refused, naming the limit', async () => {
  const client = await connect();
  const r = (await client.callTool({ name: 'say_hello', arguments: { name: 'x'.repeat(NAME_LIMIT + 1) } })) as {
    isError?: boolean;
    content: { text: string }[];
  };
  assert.equal(r.isError, true);
  assert.match(r.content[0].text, new RegExp(`at most ${NAME_LIMIT} characters`));
  await client.close();
});

test('the view is served as an MCP Apps resource', async () => {
  const client = await connect();
  const { contents } = await client.readResource({ uri: VIEW_URI });
  assert.equal(contents[0].mimeType, 'text/html;profile=mcp-app');
  assert.match((contents[0] as { text: string }).text, /<!doctype html>/i);
  await client.close();
});
