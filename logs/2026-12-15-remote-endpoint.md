# 2026-12-15 — remote MCP endpoint (agent host-kit, branch deploy/remote-mcp)

Goal: a public HTTPS MCP endpoint so the owner can run the D4 real-host check by pasting a URL.

- **Rate limiter** `backend/src/rate-limit.ts`: token buckets per address (IPv6 by /64, forwarded
  header read from the right) and global, an in-flight cap, JSON-RPC 429/503 with `Retry-After`.
  Wired into `--http` behind `TRIPCANVAS_RATE_LIMIT=on` (off by default), with 10 s / 15 s header
  and request timeouts when on. `backend/test/rate-limit.test.ts`: 8 tests, fake clock, no sleeps;
  the entry-point test fails on the old `index.ts` (200 where 429 is expected).
- **Render:** `render services create` refused the repo URL ("invalid or unfetchable"): Render's
  GitHub app has no access to the private repo. Owner step written in `infra/remote/README.md`.
- **Cloudflare Worker** `infra/cloudflare/`: worker.ts (Web-standard transport, Host check, body
  cap, CORS, `PER_IP` rate-limit binding plus the per-isolate limiter), data-inline.ts and
  fs-shim.ts swapped in by build.mjs. Bundle 1.3 MB / 361 kB gzip, startup 102–159 ms. wrangler
  4.33.2 does not know `[[ratelimits]]`, so the binding is declared under `[[unsafe.bindings]]`.
- **Checks against the live URL** (`node infra/remote/check-remote.mjs`, official SDK client):
  health 200, initialize (protocol 2025-11-25), tools/list 4 tools, plan_trip, resources/read of
  `ui://tripcanvas/view.html` (350 810 chars, `text/html;profile=mcp-app`), GET /mcp 405, 404.
  Burst of 400 in 3.7 s: 342 × 200, 58 × 429. 48 maximum-size calls (12 cities, 60 days, plan and
  ICS export): all OK, median 62–66 ms, max 287 ms, no CPU-limit errors.
- **Gate:** typecheck, build, engine tests (95 incl. 8 new), smoke, examples. One existing
  wall-clock budget (`hostile.test.ts` "typed text is echoed back bounded and plain", 554 ms) failed
  in full runs at load average 52 and 243 (the file passes 6/6 alone, twice, at load 279; the
  change touches neither the engine nor that test). View tests 98/98, validate:data OK.
