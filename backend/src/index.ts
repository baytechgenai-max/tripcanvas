import { createMcpExpressApp } from '@modelcontextprotocol/express';
import { NodeStreamableHTTPServerTransport } from '@modelcontextprotocol/node';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { fileURLToPath } from 'node:url';
import { createServer, VERSION } from './server.js';
import { createRateLimiter, rateLimitFromEnv } from './rate-limit.js';
import { LiveConfigError, liveFromEnv } from './live/index.js';
import type { LiveAdapters } from './types.js';

// Usage: tripcanvas-mcp            (stdio, for desktop clients)
//        tripcanvas-mcp --http     (Streamable HTTP on 127.0.0.1:3001/mcp)
//        tripcanvas-mcp setup      (connect it to a chat app: setup.ts; never serves)
//        tripcanvas-mcp plan ...   (plan a trip in the terminal, optionally --ics / --csv / --html <file> or --share: plan-cli.ts)
// Flags: --port, --host, --allow-origin, --live. Env: TRIPCANVAS_LIVE, PORT, HOST, TRIPCANVAS_ALLOWED_HOSTS (comma-separated
// hostnames), TRIPCANVAS_ALLOWED_ORIGINS (comma-separated browser origins).
const args = process.argv.slice(2);

// `setup` and `plan` run and exit; with anything else the server runs as before.
if (args[0] === 'setup' || args[0] === 'plan') {
  const code =
    args[0] === 'setup'
      ? await (await import('./setup-main.js')).setupMain(args.slice(1), fileURLToPath(import.meta.url))
      : (await import('./plan-cli.js')).planMain(args.slice(1));
  // Let a piped stdout drain before exiting.
  await new Promise<void>((done) => process.stdout.write('', () => done()));
  process.exit(code);
}
const BODY_LIMIT_KB = 100;
const flag = (name: string): string | undefined => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const flagAll = (name: string): string[] => args.flatMap((a, i) => (a === name && args[i + 1] ? [args[i + 1]!] : []));

if (args.includes('--help') || args.includes('-h')) {
  console.log(`TripCanvas MCP ${VERSION}

Usage:
  tripcanvas-mcp                 serve over stdio (desktop clients)
  tripcanvas-mcp --http          serve Streamable HTTP on 127.0.0.1:3001/mcp
  tripcanvas-mcp setup           connect it to Claude Desktop, VS Code and other apps (setup --help)
  tripcanvas-mcp plan ...        plan a trip in the terminal; --ics <file> writes an iCalendar file, --csv <file> a CSV spreadsheet (one row per stop), --html <file> a printable page, --share prints a link that reopens the trip (plan --help)

Flags:
  --http             Streamable HTTP instead of stdio
  --port <number>    HTTP port (default 3001, or PORT)
  --host <address>   HTTP bind address (default 127.0.0.1, or HOST)
  --allow-origin <origin>
                     also accept requests from this browser origin, e.g. https://claude.ai
                     (repeatable; default: only localhost origins and clients that send none)
  --live <list>      optional live adapters, off by default: weather, fx, or both
                     ("weather,fx"). Weather comes from Open-Meteo, exchange rates from the ECB
                     via Frankfurter; no keys. Without it the server makes no network call.

Environment:
  PORT, HOST, TRIPCANVAS_ALLOWED_HOSTS (comma-separated Host header allow-list),
  TRIPCANVAS_ALLOWED_ORIGINS (comma-separated, same as --allow-origin),
  TRIPCANVAS_DATA_DIR, TRIPCANVAS_PHRASES_FILE, TRIPCANVAS_VIEW_HTML,
  TRIPCANVAS_RATE_LIMIT=on (abuse limits for a public endpoint; see infra/remote/README.md),
  TRIPCANVAS_LIVE (same as --live), TRIPCANVAS_LIVE_TIMEOUT_MS (per request, default 4000),
  TRIPCANVAS_OPEN_METEO_FORECAST_URL, TRIPCANVAS_OPEN_METEO_ARCHIVE_URL, TRIPCANVAS_FRANKFURTER_URL
  (self-hosted endpoints)`);
  process.exit(0);
}

// Live adapters: off unless asked for. A typo in the list is an error, not a silent "off".
let live: LiveAdapters | undefined;
try {
  const value = args.includes('--live') ? flag('--live') : undefined;
  if (args.includes('--live') && (value === undefined || value.startsWith('--'))) {
    throw new LiveConfigError('--live needs a list: weather, fx, or weather,fx (or off)');
  }
  live = liveFromEnv(value, process.env);
} catch (e) {
  if (!(e instanceof LiveConfigError)) throw e;
  console.error(`TripCanvas MCP: ${e.message}`);
  process.exit(2);
}
if (live) {
  console.error(`TripCanvas MCP: live adapters on: ${[live.weather ? 'weather (Open-Meteo)' : '', live.fx ? 'fx (ECB rates via Frankfurter)' : ''].filter(Boolean).join(', ')}`);
}

if (args.includes('--http')) {
  const port = Number(flag('--port') ?? process.env.PORT ?? 3001);
  const host = flag('--host') ?? process.env.HOST ?? '127.0.0.1';
  // Host header allow-list (DNS rebinding protection). Loopback names by default, even when the
  // server binds 0.0.0.0 inside a container; set TRIPCANVAS_ALLOWED_HOSTS for a public hostname.
  const allowedHosts = (process.env.TRIPCANVAS_ALLOWED_HOSTS ?? 'localhost,127.0.0.1,[::1]')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  // Body cap, stated rather than inherited from Express (the same 100 kB). The tool schemas' size
  // limits (server.ts INPUT_LIMITS) put a request at every limit at once near 52 kB in ASCII; a real
  // request is about 1 kB. See key_decisions/2026-12-12-optimize-calls.md.
  // Origin allow-list. By default the SDK accepts requests with no Origin (CLI and desktop clients)
  // and localhost origins, and refuses any other browser origin. A web chat app reached through a
  // tunnel (claude.ai, chatgpt.com) may send its own origin, so it has to be named here.
  const extraOrigins = [...flagAll('--allow-origin'), ...(process.env.TRIPCANVAS_ALLOWED_ORIGINS ?? '').split(',')]
    .map((s) => s.trim())
    .filter(Boolean);
  const originHosts = extraOrigins.map((o) => {
    try {
      const u = new URL(o.includes('://') ? o : `https://${o}`);
      if (u.pathname !== '/' || u.search || u.hash) throw new Error('path');
      return u.hostname;
    } catch {
      console.error(`--allow-origin: "${o}" is not an origin like https://claude.ai`);
      process.exit(2);
    }
  });
  const allowedOrigins = originHosts.length ? ['localhost', '127.0.0.1', '[::1]', ...originHosts] : undefined;
  const app = createMcpExpressApp({ host, allowedHosts, ...(allowedOrigins ? { allowedOrigins } : {}), jsonLimit: `${BODY_LIMIT_KB}kb` });

  app.get('/health', (_req, res) => {
    res.json({ ok: true, name: 'tripcanvas', version: VERSION });
  });

  // Abuse limits for a public deployment (TRIPCANVAS_RATE_LIMIT=on). Off by default: a local
  // server has one user. Only /mcp is limited; /health stays cheap and open for uptime checks.
  const limits = rateLimitFromEnv(process.env);
  const limiter = limits ? createRateLimiter(limits) : null;
  if (limiter) app.use('/mcp', limiter);

  // Stateless: one server and transport per request.
  app.post('/mcp', async (req, res) => {
    const server = createServer({ live });
    const transport = new NodeStreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    res.on('close', () => {
      void transport.close();
      void server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  });

  // Stateless, so there is no stream for the server to push on (GET) and no session to end
  // (DELETE). 405 is the specification's answer and clients carry on without them; the default 404
  // made the MCP SDK client report "Failed to open SSE stream: Not Found" on every connection.
  const postOnly = (_req: unknown, res: { status(code: number): { set(k: string, v: string): { json(body: unknown): void } } }): void => {
    res.status(405).set('Allow', 'POST').json({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed: this server is stateless, use POST.' }, id: null });
  };
  app.get('/mcp', postOnly);
  app.delete('/mcp', postOnly);

  // Body-parser and handler errors (malformed JSON, a body over the 100 kB limit) answered with
  // Express's HTML error page, which outside production carries the stack and local file paths.
  // Answer them as JSON-RPC errors instead, with no stack.
  app.use((err: { status?: number; statusCode?: number; type?: string }, _req: unknown, res: { headersSent: boolean; status(code: number): { json(body: unknown): void } }, next: (e: unknown) => void) => {
    if (res.headersSent) return next(err);
    const status = err.status ?? err.statusCode ?? 500;
    const [code, message] =
      err.type === 'entity.parse.failed' ? [-32700, 'Parse error: the body is not valid JSON.']
      : err.type === 'entity.too.large' ? [-32600, `Request too large: the limit is ${BODY_LIMIT_KB} kB.`]
      : status < 500 ? [-32600, 'Invalid request.']
      : [-32603, 'Internal error.'];
    if (status >= 500) console.error(err);
    res.status(status).json({ jsonrpc: '2.0', error: { code, message }, id: null });
  });

  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    console.error(`TripCanvas MCP: invalid port "${flag('--port') ?? process.env.PORT}"; give a number from 0 to 65535.`);
    process.exit(2);
  }
  // Express 5 hands a listen error (such as the port being taken) to this callback; without the
  // check the server printed "listening" and then exited 0 with nothing bound.
  const listener = app.listen(port, host, (error?: Error) => {
    if (error) {
      console.error(`TripCanvas MCP: cannot listen on ${host}:${port}: ${error.message}`);
      process.exit(1);
    }
    console.error(`TripCanvas MCP ${VERSION} listening on http://${host}:${port}/mcp${limiter ? ' (rate limits on)' : ''}${originHosts.length ? ` (also accepting origins: ${originHosts.join(', ')})` : ''}`);
  });
  // A public endpoint should not hold a socket for a slow client: every real request is ~1 kB and
  // answered in milliseconds. Node's defaults are 60 s for headers and 300 s for a whole request.
  if (limiter) {
    listener.headersTimeout = 10_000;
    listener.requestTimeout = 15_000;
  }
} else {
  serveStdio(() => createServer({ live }));
}
