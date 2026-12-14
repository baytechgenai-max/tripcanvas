import { createMcpExpressApp } from '@modelcontextprotocol/express';
import { NodeStreamableHTTPServerTransport } from '@modelcontextprotocol/node';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { createServer, VERSION } from './server.js';

// Usage: node backend/dist/index.js            (stdio, for desktop clients)
//        node backend/dist/index.js --http     (Streamable HTTP on 127.0.0.1:3001/mcp)
// Flags: --port, --host. Env: PORT, HOST, ALLOWED_HOSTS (comma-separated Host header allow-list).
const args = process.argv.slice(2);
const flag = (name: string): string | undefined => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};

if (args.includes('--http')) {
  const port = Number(flag('--port') ?? process.env.PORT ?? 3001);
  const host = flag('--host') ?? process.env.HOST ?? '127.0.0.1';
  // Host header allow-list: DNS-rebinding protection for a server on loopback.
  const allowedHosts = (process.env.ALLOWED_HOSTS ?? 'localhost,127.0.0.1,[::1]').split(',').map((s) => s.trim()).filter(Boolean);
  const app = createMcpExpressApp({ host, allowedHosts, jsonLimit: '100kb' });

  app.get('/health', (_req, res) => {
    res.json({ ok: true, name: '__APP__', version: VERSION });
  });

  // Stateless: one server and transport per request.
  app.post('/mcp', async (req, res) => {
    const server = createServer();
    const transport = new NodeStreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    res.on('close', () => {
      void transport.close();
      void server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  });

  // Stateless: no stream to open (GET) and no session to end (DELETE). 405 lets clients carry on.
  const postOnly = (_req: unknown, res: { status(code: number): { set(k: string, v: string): { json(body: unknown): void } } }): void => {
    res.status(405).set('Allow', 'POST').json({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed: use POST.' }, id: null });
  };
  app.get('/mcp', postOnly);
  app.delete('/mcp', postOnly);

  app.listen(port, host, (error?: Error) => {
    if (error) {
      console.error(`__TITLE__: cannot listen on ${host}:${port}: ${error.message}`);
      process.exit(1);
    }
    console.error(`__TITLE__ ${VERSION} listening on http://${host}:${port}/mcp`);
  });
} else {
  serveStdio(() => createServer());
}
