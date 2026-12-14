# TripCanvas as a remote MCP endpoint

A public HTTPS endpoint anyone can add to a chat app in a minute, with nothing to install:

**Not running.** It was taken down on 2026-12-15 (it shared the account's daily Workers quota with live sites; see `key_decisions/2026-12-15-remote-endpoint.md`). It used to answer at `https://tripcanvas-mcp.baytech-genai.workers.dev/mcp`.

Streamable HTTP, stateless, read-only, no authentication, no API keys, no storage. It runs the same
server as `tripcanvas-mcp --http` (`backend/src/server.ts`, unchanged) on Cloudflare Workers (free
plan). `GET /` describes the endpoint, `GET /health` answers `{ ok, name, version, limits }`.

## Add it to a chat app

| App | Where | What to enter |
|---|---|---|
| Claude (claude.ai, desktop app) | Settings → Connectors → Add custom connector | Name `TripCanvas`, URL above, no OAuth |
| ChatGPT (Plus/Pro/Business, developer mode on) | Settings → Apps & Connectors → Advanced → Developer mode, then Create | Name `TripCanvas`, MCP server URL above, Authentication: No authentication |
| VS Code (GitHub Copilot agent mode) | `.vscode/mcp.json` | `{ "servers": { "tripcanvas": { "type": "http", "url": "<URL above>" } } }` |

Then ask: "Plan 6 days in Lisbon and Porto." The reply should carry the globe view.

## Check it from a terminal

```sh
node infra/remote/check-remote.mjs                     # the live endpoint
node infra/remote/check-remote.mjs https://host/mcp    # any deployment
```

It uses the official MCP SDK client: initialize, list tools, call `plan_trip`, read the
`ui://tripcanvas/view.html` resource, then `/health`, `GET /mcp` (405) and an unknown path (404).

## Limits (why it is safe to leave public)

| Gate | Value | Answer |
|---|---|---|
| Host header | only the hostnames in `ALLOWED_HOSTS` (`wrangler.toml`) | 403 |
| Body size | 100 kB (a real request is about 1 kB) | 413 |
| JSON-RPC batches | refused (MCP 2025-06-18 dropped them; one request is one message) | 400 |
| Per address, across Cloudflare | 120 requests a minute (Workers Rate Limiting binding `PER_IP`; approximate, counted per location and eventually consistent: a burst of 230 requests in 10 s from one address got no 429 on 2026-12-15) | 429, `Retry-After: 60` |
| Per address, per isolate | 120 a minute, burst 60 (`backend/src/rate-limit.ts`) | 429 |
| Whole isolate | 1200 a minute, burst 300; 16 requests in flight | 503 |
| Whole account | the free plan's 100 000 requests a day; Cloudflare then refuses, it never bills. The quota is shared by every Worker on the account, refused requests (403, 413, 429) count too, so exhausting it stops the account's other Workers until 00:00 UTC; see `key_decisions/2026-12-15-remote-endpoint.md` | Cloudflare error page (1027) |

Hosted chat apps call from a few shared addresses, so heavy use from one app can hit the
per-address limit. That is acceptable for a demo endpoint; for real use, run TripCanvas locally.
Measured on 2026-12-15: a burst of 400 calls in 3.7 s from one address got 342 × 200 and
58 × 429; 48 maximum-size calls (12 cities, 60 days, plan and ICS export) all succeeded, median
62–66 ms and at most 287 ms round trip from Hong Kong, no CPU-limit errors.

## Build and deploy

```sh
npm run build                         # view + backend
node infra/cloudflare/build.mjs       # one Worker module: infra/cloudflare/dist/worker.js (1.3 MB, 361 kB gzip)
cd infra/cloudflare && npx wrangler@4 deploy --config wrangler.toml
node ../remote/check-remote.mjs
```

`build.mjs` bundles `infra/cloudflare/worker.ts` with the backend source as it is: `data.js` is swapped
for `data-inline.ts` (the dataset bundled in) and `node:fs` for `fs-shim.ts` (the built view bundled
in). Typecheck the Worker with `node_modules/.bin/tsc -p infra/cloudflare/tsconfig.json`.
The account's `workers.dev` subdomain is `baytech-genai`; a different account needs `ALLOWED_HOSTS`
changed to its hostname.

## The Node server behind a proxy (Render, Fly, a VM)

The Node entry point has the same limits, off by default:

```sh
HOST=0.0.0.0 PORT=10000 \
TRIPCANVAS_ALLOWED_HOSTS=your-host.example \
TRIPCANVAS_RATE_LIMIT=on \
TRIPCANVAS_CLIENT_IP_HEADER=x-forwarded-for TRIPCANVAS_PROXY_HOPS=1 \
node backend/dist/index.js --http
```

`TRIPCANVAS_RATE_PER_CLIENT=120/60` and `TRIPCANVAS_RATE_GLOBAL=1200/300` set per-minute rates and
bursts; `TRIPCANVAS_MAX_IN_FLIGHT=32`. Set the client-address header to what your proxy writes
(read from the right, so a client cannot choose its own key); without it, every client behind the
proxy shares one bucket. Which header and how many hops is a property of the proxy; it was not
measured on Render. Request timeouts drop to 10 s for headers and 15 s per request.

Render was tried first (free instance): it cannot fetch the private repository because Render's
GitHub app is not granted access to it. To use Render instead, the owner grants that access in
GitHub (Settings → Applications → Render → Configure → add `tripcanvas`), then:

```sh
render services create --name tripcanvas-mcp --type web_service \
  --repo https://github.com/baytechgenai-max/tripcanvas --branch main \
  --runtime node --plan free --region oregon \
  --build-command "npm ci && npm run build" \
  --start-command "NODE_ENV=production node backend/dist/index.js --http" \
  --env-var NODE_VERSION=22 --env-var HOST=0.0.0.0 \
  --env-var TRIPCANVAS_ALLOWED_HOSTS=tripcanvas-mcp.onrender.com \
  --env-var TRIPCANVAS_RATE_LIMIT=on \
  --env-var TRIPCANVAS_CLIENT_IP_HEADER=x-forwarded-for \
  --output json --confirm
```

Free Render instances sleep after 15 minutes idle and take 30–60 s to wake, which can make a chat
app give up on the first connection; the Worker has no such delay.
