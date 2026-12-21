// The static web demo's "server": the real TripCanvas MCP server (backend/src/server.ts, same
// tools, same zod schemas, same engine) running inside the visitor's tab, connected to a real MCP
// client over the SDK's in-memory transport. The demo host (scripts/e2e/host.ts) sends the view's
// tool calls here through window.HOST_CALL instead of fetching /call, so the page needs no backend.
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { createServer } from '../../backend/src/server.js';
import { loadDataset } from './data.js';

type Json = Record<string, unknown>;

const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
const client = new Client({ name: 'tripcanvas-web-demo', version: '0.1.0' });
// The dataset (dataset.js) starts loading now, in parallel with the rest of the page, and is needed
// before the server exists: the plan_trip description lists the covered cities.
const connected = loadDataset().then(() => Promise.all([createServer().connect(serverSide), client.connect(clientSide)]));

(window as any).HOST_CALL = async (params: Json): Promise<Json> => {
  await connected;
  return (await client.callTool(params as { name: string; arguments?: Json })) as Json;
};
(window as any).HOST_SERVER = { connected, listTools: async () => (await connected, client.listTools()) };
