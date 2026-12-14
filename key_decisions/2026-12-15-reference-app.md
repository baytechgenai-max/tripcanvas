# 2026-12-15 — The reference-App launch pieces: in-page server demo, generated skeleton, Pages domain

Context: decision D6 of `vibe_mcp_apps/decision_logs/2026-12-12-portfolio-launch-strategy.md` presents
TripCanvas on GitHub as "the reference MCP App". Three calls were made for it overnight by the
`trip-ref` agent; none changes the product's behaviour. Owner review welcome.

## 1. The static web demo runs the real MCP server in the page

**Decision:** the hosted demo bundles `backend/src/server.ts` (same tools, zod schemas, limits and
engine) and an MCP `Client`, linked by the SDK's `InMemoryTransport`, into `host.js`. The view's
calls go view → `AppBridge` → `window.HOST_CALL` → client → server, all in the tab. Only two modules
are swapped at bundle time: `backend/src/data.ts` (reads JSON from disk) for
`scripts/web-demo/data.ts` (the JSON bundled in), and `node:fs` for a stub.

**Alternatives:** canned results recorded from the server (smaller page, but then "try your own
trip" is impossible and the demo shows less than the App); a hosted HTTP server (needs a running
backend and costs money, and the brief asks for static Pages).

**Cost:** `host.js` is 1.2 MB, 304 kB gzipped (SDK client + server + zod about 140 kB, the dataset
about 95 kB). The check holds it under a 360 kB budget.

**Why:** the demo then proves the reference claims instead of illustrating them: schema
validation, the text/`structuredContent` split ("What the model sees" panel) and
`updateModelContext` are the real ones, and `connect-src 'none'` in the CSP makes "no network
requests" something the browser enforces.

## 2. The fork skeleton is generated from a template plus TripCanvas's own harness

**Decision:** `scripts/make-skeleton.mjs` writes a minimal "hello" App from
`scripts/skeleton/template/` and copies `scripts/e2e/host.ts` and `scripts/free-port.mjs` from this
repo (host comments made generic), with dependency versions read from this repo's `package.json`
files. It does not try to delete the travel code from a copy of the repo.

**Why:** stripping the repo automatically would be a fragile script that breaks with every
refactor, and the result would still carry layout and globe code a newcomer has to read past.
Copying the harness keeps the part that matters in step: the skeleton is tested with exactly
the host TripCanvas is tested with. `npm run skeleton:check` builds the skeleton and runs its own
e2e, so a drift in either side fails a check. The manual route (fork and cut down) is documented
step by step in `docs/FORK_AS_TEMPLATE.md`.

## 3. Pages project `tripcanvas`, domain `tripcanvas-30u.pages.dev`

**Decision:** the demo is the Cloudflare Pages project `tripcanvas` on the baytech.genai account.
`tripcanvas.pages.dev` already belongs to someone else, so Cloudflare gave the project
`tripcanvas-30u.pages.dev`. The README links that address.

**Revisit:** when the owner picks a custom domain, attach it to the project and update the two
README links and `docs/FORK_AS_TEMPLATE.md`.
