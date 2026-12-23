# 2026-12-23: a shareable trip link — `plan --share`, `plan --from-share`, the view reads `#t=` (branch `r30/trip-share-link`)

Round 30. Rounds 28 and 29 gave `tripcanvas-mcp plan` an iCalendar file and a printable HTML page.
This round adds the link people send each other: the trip request itself, in the page's fragment,
so it needs no database, no account and no server until the page plans it.

## What landed

- `backend/src/share.ts` (new): the codec.
  - Token layout: one version byte (`SHARE_VERSION = 1`), the request as compact JSON with short
    keys (`c` cities as `[id, name, days?]`, `d` days, `s` start date, `n` travelers, `y` style,
    `p` pace, `b` budget, `i` interests, `t` travel mode, `m` month, `r` route flag), then a 4-byte
    CRC-32 of both, the whole thing as unpadded base64url. Defaults the planner would apply are
    left out (2 travelers, balanced pace, the month a start date already gives), so the shortest
    link is 42 characters and two days in Kyoto is 91; the limit is 2048 characters.
  - Deterministic: fixed field order, no clock, no randomness — the same request always gives the
    same token.
  - `decodeShare(token)` never throws (a final try/catch around everything) and returns
    `{ ok: true, request }` or `{ ok: false, code, error }` with a plain message for: empty,
    too long, not base64url, too short, an unknown version (named by number), a checksum mismatch,
    unreadable JSON, and every field out of bounds (cities 1–12 with ids of lowercase letters,
    digits and dashes, names ≤ 80; days 1–60; a real `YYYY-MM-DD`; travelers 1–12; the tier, pace
    and travel-mode enums; a positive budget; interests ≤ 40 of ≤ 200 characters; month 1–12; a
    0/1 route flag). Base64 decoding also rejects non-canonical trailing bits.
  - `encodeShare` validates first and throws a plain message for a request that could not be
    planned or a token over 2048 characters. `shareUrl(token, base)` / `normalizeShareBase(base)`
    (`http`/`https` only, no query or fragment, trailing slash added), `shareTokenFromText(text)`
    (a whole link, a `#t=` fragment or the bare token; undefined for a link with no `#t=`),
    `shareRequestFromTrip(trip)` (the trip's own echoed request: resolved ids, per-city days,
    dates, travelers, style, pace, budget, interests, travel mode, `optimizeRoute: false` so the
    route order is kept) and `planInputFromShare(request)`.
- `backend/src/plan-cli.ts`: `--share` prints only the link (`<base>view.html#t=<token>`, default
  base `https://tripcanvas-30u.pages.dev/`) instead of the itinerary; `--base <url>` moves it to
  another host; `--from-share <token>` plans the trip a token, `#t=` fragment or whole link carries,
  with no other flags. `--share` writes `--ics` / `--html` files as usual (confirmations on stderr)
  and can be combined with `--from-share` to re-share under another base. Refused with exit 2 and
  the usage: `--share` beside `--json`, `--ics -` or `--html -`; `--base` without `--share`; a
  `--base` that is not http(s) or has a query or fragment; cities or planning flags beside
  `--from-share`; a bad, cut-short or non-link token (with the decoder's message); a link with no
  `#t=` part.
- `backend/src/index.ts`: `--help` and the header comment mention `--share` / `--from-share`.
- `frontend/src/ui/share.ts` (new) and `frontend/src/main.ts`: the view reads `#t=` from its own
  address on load. The codec is **not duplicated**: the module imports `decodeShare` and
  `planInputFromShare` from `backend/src/share.ts` (type-only imports are erased; the Vite build
  carries 2.2 kB gzip more, 103.6 kB against the 115 kB budget). A token that decodes is planned
  with `plan_trip` once the host connection is up, instead of waiting for the model, and the
  placeholder says "Opening the shared trip…". A token that does not decode is ignored silently:
  the starter trip renders as usual, with no toast and nothing on the console. Opened as the view
  file on its own (no host, nothing to plan with) with a decodable token, it redirects to
  `index.html#t=<token>` — the demo page beside it, which hosts the view and its server — except
  when it is already `index.html` (the view's own build), so there is no loop.
- `scripts/e2e/host.ts`, `scripts/web-demo/page.mjs`, `scripts/demo.mjs`: the demo host reads the
  page's `#t=`, passes the token on in the iframe's address (`view.html#t=...`), exposes
  `host.sharedTrip` (the decoded request, undefined for no or a bad token) and the page skips the
  starter plan only when it is set. `npm run demo` now also serves `/index.html`.
- `scripts/make-skeleton.mjs`: the generated skeleton's `host.ts` has the share import and the
  token block removed (no share feature, no travel-domain words); the transform is asserted by
  the existing skeleton test.
- Tests: `backend/test/share.test.ts` (15): round trip field for field; determinism and a 42-character
  minimum; a golden token; a planned trip rebuilt from its link equal to the original except the
  id (three trips: Japan with interests, Europe by train, Lisbon luxury packed); resolved ids; the
  CLI golden link; version rejection; checksum rejection (flipped character and wrong checksum);
  empty/oversized/non-base64/short; forged payloads with valid checksums (bad JSON, missing
  cities, and 12 bad-field cases); 12 hostile inputs never throw; encoder refusals; an oversized
  request; link and base forms; token extraction. `backend/test/cli-plan.test.ts` (20 → 28):
  `--share` link and rebuilt plan, `--base` with and without a slash, golden
  `backend/test/golden/cli-plan-kyoto.share`, `--from-share` from a token / fragment / link /
  `--json`, `--from-share` with `--ics` and `--share`, bad tokens, conflicts, `parsePlanArgs`.
  `frontend/test/share.test.mjs` (6): fragment parsing, the golden token, 8 bad links ignored
  without a throw, the `plan_trip` arguments, view and server agree, the redirect URL.
- `scripts/check-examples.mjs`: a `plan --share` block against the built server (the exact line is
  in `docs/EXAMPLES.md`). `scripts/web-demo-check.mjs`: a share step in headless Chrome — opening
  `view.html#t=<token>` plans Lisbon, 4 days from 2027-05-10 for 3, food (the view's own
  `plan_trip` call, no starter trip), and the demo page with `#t=not-a-valid-token` falls back to the
  starter trip with no call from the view, no console error and no CSP violation.
- Docs: README ("From the terminal", the "Take it with you" bullet), `backend/README.md`,
  `docs/EXAMPLES.md`, `docs/ARCHITECTURE.md`, `CHANGELOG.md`, `STATUS.md`, this log.

## Gates (copy `~/.cache/vibe-r13/r30-trip-share-link`, Node 24.22.0)

The shared heavy queue was blocked (load 96–204; a stale slot) and never granted a slot, so — as in
round 29 — the build, `web:build`/`web:check` and the suites ran directly at nice 19 in the cache
copy.

- `npm run typecheck`: backend and frontend `tsc --noEmit` clean (the view type-checks the shared
  backend module).
- `npm test -w backend`: 369 tests, 369 pass, 0 fail (346 before; +15 in `share.test.ts`, +8 in
  `cli-plan.test.ts`).
- `npm run test:ui`: 131 tests, 131 pass, 0 fail (125 before; +6 in `frontend/test/share.test.mjs`).
- `npm run test:scripts`: 144/144 pass (the skeleton test caught the travel word "trip" in
  `host.ts`, fixed by wording and by stripping the share block in `make-skeleton.mjs`).
- `npm run test:worker`: 5/5 pass.
- `npm run build -w frontend`: OK, `dist/index.html` 341.77 kB (103.59 kB gzip; was 336.28 kB /
  101.40 kB) — under the 115 kB budget. `npm run build -w backend`: `dist/index.js` 260.6 kB.
- `npm run examples`: all blocks ok, including `plan --share` (1 line); `EXAMPLES OK`.
- `npm run smoke`: `SMOKE OK`.
- `npm run web:build`: OK, no leaks; `view.html` 333.8 kB, `host.js` 578.2 kB.
- `npm run web:check`: web demo OK — starter trip, re-plan, presets, explore, typed trip, axe,
  phone, reorder, the new share step (shared trip planned by the view; bad token falls back to the
  starter trip), no outside requests, no CSP violations, no page errors. `host.js` 162.1 kB gzip
  (was 159.7), first load 199.7 kB against the 200 kB budget — 0.3 kB of headroom left; the share
  codec adds 1.96 kB gzip to `host.js` (only `decodeShare` survives tree-shaking).

## Not changed, on purpose

- No new MCP tool and no change to `plan_trip`'s schema: a link is a CLI and view feature, and the
  view plans it through the existing `plan_trip` tool with the same arguments the view already
  sends for a re-plan.
- The token does not carry the view's per-day stop order (`request.order`) or excluded sights: the
  brief names the request fields, and `order` would grow the link without bound (up to 200 sight
  ids). A shared trip keeps the cities, the days per city, the route order, the dates, travelers,
  budget, interests and travel mode.
- The view does not rewrite the address hash when a new trip is planned: it runs in a sandboxed
  iframe with an opaque origin, so its address is the host's, not the visitor's, and changing it
  would not reach the address bar (the brief allowed leaving it).
- Dataset counts and the existing goldens are untouched; the only new golden is
  `backend/test/golden/cli-plan-kyoto.share`.
