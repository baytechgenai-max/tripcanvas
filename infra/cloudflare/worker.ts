// TripCanvas as a public remote MCP endpoint on Cloudflare Workers (free plan).
//
// Same server as `tripcanvas-mcp --http` (backend/src/server.ts, unchanged); only the shell differs:
// the Web-standard Streamable HTTP transport instead of the Node one, the dataset and the view
// bundled in (data-inline.ts, fs-shim.ts), and abuse limits for a public URL:
//   - Host allow-list (ALLOWED_HOSTS), 100 kB body cap (counted in bytes while streaming), no JSON-RPC
//     batches, JSON-RPC errors with no stack;
//   - per-address limit from Cloudflare's Rate Limiting binding (PER_IP, shared across isolates);
//   - the server's own limiter per isolate (backend/src/rate-limit.ts: per address, global, in flight);
//   - the free plan's own ceiling (100 000 requests a day, then Cloudflare refuses; it never bills).
// Stateless and read-only: no sessions, no storage, no secrets. Build: infra/cloudflare/build.mjs.
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/server';
import { createServer, VERSION } from '../../backend/src/server.js';
import { createRateLimiter, RATE_LIMIT_DEFAULTS } from '../../backend/src/rate-limit.js';

interface RateLimitBinding {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}
export interface Env {
  /** Comma-separated hostnames this Worker answers on; empty = any (local `wrangler dev`). */
  ALLOWED_HOSTS?: string;
  PER_IP?: RateLimitBinding;
}
interface Ctx {
  waitUntil(p: Promise<unknown>): void;
}

const BODY_LIMIT = 100 * 1024;

const CORS: Record<string, string> = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'POST, GET, OPTIONS',
  'access-control-allow-headers': 'content-type, accept, mcp-protocol-version, mcp-session-id, last-event-id',
  'access-control-expose-headers': 'mcp-session-id, mcp-protocol-version, retry-after',
  'access-control-max-age': '86400',
};

function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...CORS, ...headers } });
}

function rpcError(status: number, code: number, message: string, headers: Record<string, string> = {}): Response {
  return json({ jsonrpc: '2.0', error: { code, message }, id: null }, status, headers);
}

function tooLarge(): Response {
  return rpcError(413, -32600, `Request too large: the limit is ${BODY_LIMIT / 1024} kB.`);
}

/**
 * The body as text, or undefined once it passes BODY_LIMIT bytes. Reads the stream and stops at the
 * cap, so a chunked upload without Content-Length is not buffered whole before it is refused.
 */
async function readCapped(request: Request): Promise<string | undefined> {
  if (!request.body) return '';
  const reader = request.body.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > BODY_LIMIT) {
      await reader.cancel().catch(() => {});
      return undefined;
    }
    parts.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const p of parts) {
    all.set(p, at);
    at += p.byteLength;
  }
  return new TextDecoder().decode(all);
}

function withCors(res: Response): Response {
  const out = new Response(res.body, res);
  for (const [k, v] of Object.entries(CORS)) out.headers.set(k, v);
  return out;
}

// Per-isolate limits. Cloudflare runs many isolates, so this is a second line behind PER_IP.
const limiter = createRateLimiter({ ...RATE_LIMIT_DEFAULTS, maxInFlight: 16, clientIpHeader: 'cf-connecting-ip' });

/** Runs the limiter; returns the refusal, or a release function when the request may go ahead. */
function admit(request: Request): Response | (() => void) {
  let status = 200;
  const headers: Record<string, string> = {};
  let refusal: Response | undefined;
  let release: () => void = () => {};
  let passed = false;
  const res = {
    headersSent: false,
    status(code: number) {
      status = code;
      return res;
    },
    set(k: string, v: string) {
      headers[k.toLowerCase()] = v;
      return res;
    },
    json(body: unknown) {
      refusal = json(body, status, headers);
    },
    once(event: 'finish' | 'close', fn: () => void) {
      if (event === 'finish') release = fn;
    },
  };
  limiter({ headers: { 'cf-connecting-ip': request.headers.get('cf-connecting-ip') ?? undefined }, socket: {} }, res, () => {
    passed = true;
  });
  return passed ? release : (refusal ?? rpcError(503, -32000, 'Server busy.'));
}

async function handleMcp(request: Request, env: Env, ctx: Ctx): Promise<Response> {
  if (request.method !== 'POST') {
    return rpcError(405, -32000, 'Method not allowed: this server is stateless, use POST.', { allow: 'POST' });
  }
  const ip = request.headers.get('cf-connecting-ip') ?? 'unknown';
  if (env.PER_IP) {
    const { success } = await env.PER_IP.limit({ key: ip });
    if (!success) {
      return rpcError(429, -32000, 'Rate limit: at most 120 requests a minute from one address. Try again in a minute.', { 'retry-after': '60' });
    }
  }
  const declared = Number(request.headers.get('content-length') ?? 0);
  if (declared > BODY_LIMIT) return tooLarge();
  const gate = admit(request);
  if (gate instanceof Response) return gate;
  try {
    const text = await readCapped(request);
    if (text === undefined) return tooLarge();
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      return rpcError(400, -32700, 'Parse error: the body is not valid JSON.');
    }
    // MCP 2025-06-18 dropped JSON-RPC batching, and the hosted chat apps send one message per request.
    // A batch would let one request (one count against the rate limits) run hundreds of tool calls.
    if (Array.isArray(body)) return rpcError(400, -32600, 'Batch requests are not supported: send one JSON-RPC message per request.');
    const server = createServer();
    const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    await server.connect(transport);
    const res = await transport.handleRequest(request, { parsedBody: body });
    ctx.waitUntil(Promise.allSettled([transport.close(), server.close()]));
    return withCors(res);
  } catch (err) {
    console.error(err);
    return rpcError(500, -32603, 'Internal error.');
  } finally {
    gate();
  }
}

export default {
  async fetch(request: Request, env: Env, ctx: Ctx): Promise<Response> {
    const url = new URL(request.url);
    const allowed = (env.ALLOWED_HOSTS ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
    if (allowed.length && !allowed.includes(url.hostname.toLowerCase())) {
      return rpcError(403, -32000, `Invalid Host header: ${url.hostname}`);
    }
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    if (url.pathname === '/mcp') return handleMcp(request, env, ctx);
    if (request.method !== 'GET' && request.method !== 'HEAD') return rpcError(405, -32000, 'Method not allowed.');
    if (url.pathname === '/health') return json({ ok: true, name: 'tripcanvas', version: VERSION, limits: { perAddress: Boolean(env.PER_IP) } });
    if (url.pathname === '/') {
      return json({
        name: 'TripCanvas MCP',
        version: VERSION,
        mcp: `${url.origin}/mcp`,
        transport: 'Streamable HTTP, stateless, no authentication',
        howto: 'Add the mcp URL as a custom connector (Claude), an app in developer mode (ChatGPT) or an http server (VS Code).',
      });
    }
    return json({ error: 'Not found. The MCP endpoint is /mcp.' }, 404);
  },
};
