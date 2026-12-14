# Public remote MCP endpoint on Cloudflare Workers (2026-12-15)

**Status:** Decided by Claude (agent host-kit) for the owner, pending owner review. Reversible:
`npx wrangler@4 delete tripcanvas-mcp` removes it.

**What.** TripCanvas runs as a public, unauthenticated MCP endpoint at
`https://tripcanvas-mcp.baytech-genai.workers.dev/mcp` on the baytech.genai Cloudflare account,
free plan. Purpose: the D4 launch gate (one run in Claude, ChatGPT and VS Code) becomes "paste a
URL" instead of a local install, and the README can offer a no-install try-out later.

**Why Workers, not Render.** Render (free instance) was the first choice but cannot read the
private repo: Render's GitHub app is not granted access, and granting it is a GitHub settings step
for the owner. The server ported to Workers with no change to `server.ts`: a build-time swap of
`data.js` and `node:fs` (dataset and view bundled in) and the SDK's Web-standard transport. Workers
also have no cold start (Render free sleeps after 15 minutes and wakes in 30–60 s) and the free
plan cannot bill.

**Abuse limits.** Host allow-list, 100 kB bodies, 120 requests a minute per address (Cloudflare's
Rate Limiting binding, approximate), a per-isolate limiter (per address, global, 16 in flight), and
the free plan's hard ceiling of 100 000 requests a day. The same limiter is in the Node server
behind `TRIPCANVAS_RATE_LIMIT=on`, off by default so local use is unchanged.

**Trade-offs.** Hosted chat apps share egress addresses, so heavy use from one app can hit the
per-address limit. The endpoint carries the same data note as every result (485 of 888 sights
checked, train times estimates). Nothing is logged beyond Cloudflare's own request observability.

**Revisit when** the repo goes public (link the source from `GET /`), a custom domain is chosen
(add it to `ALLOWED_HOSTS`), or daily requests approach the free ceiling.
