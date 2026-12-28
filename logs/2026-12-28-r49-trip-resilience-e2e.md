# 2026-12-28: resilience & UX E2E slice — trip-file recovery tests, 390 px pin/keyboard and `import_trip` checks (branch `r49/trip-resilience-e2e`)

Round 49, QA branch on `main` `3aac1ef` (round 48's `export_trip` format `json` + `import_trip`,
the view's must-see pin toggle, and the web demo's in-page `import_trip` fix). What this branch
did: drive the JSON trip file through corrupt, truncated, trailing, wrong-version, older-schema,
lying-summary and foreign-dataset copies; add the missing browser coverage for the Round 48
workflows (must-see pin toggle at 390 px with touch and keyboard, `import_trip` in the static web
demo rendered in the view with its error path); check the docs' numbers and claims against the
tree; fix every real bug found with a failing-first test.

## What was probed

- **The trip file, all the ways a saved file goes wrong** (`backend/src/engine/tripfile.ts`,
  `import_trip`): every character offset of the exported 843-byte Kyoto file and of a larger
  Tokyo/Kyoto file carrying an em-dash, CJK and an emoji (cuts through a surrogate pair included);
  trailing text, a second copy, trailing comma, NUL, zero-width space, BOM in the middle and
  double BOM; leading/trailing whitespace, CRLF, CR, re-serialised indentation, a file exactly at
  the 131072-byte limit and one byte over; versions 0, 2, `"1"`, 1.5, null, true, a list, an
  object, and `1.0`; every required summary field removed; legacy keys at the root, `request`,
  `summary`, a city, a day, a destination object and an `order` entry; a v0 root
  (`{format, version: 0, cities, days}`), `cities` instead of `destinations`, day stops as a list,
  cities as names, a null pace, the v0 format string; re-signed summaries (internally consistent,
  checksum recomputed) lying about party size, pace, budget tier, start/end dates, the title,
  cost, city ids, stop counts and the length of the trip; unknown city, must-see and avoid names
  and unknown `excludePois` / `order` / summary ids (another dataset's ids); and atomicity — export
  to a file, corrupt it, the import fails, export again (on disk, in memory against the dataset
  table, and through the `export_trip` / `import_trip` tools).
- **The must-see pin toggle in a real host** (`scripts/e2e-host.mjs`, new 390 px touch section):
  Timeline, Compact and Classic at 390 × 844 with `hasTouch`; `.pin` sizes, horizontal overflow
  before and after pinning, tap pin and unpin, Enter / Space pin and unpin, focus after the
  re-plan, `aria-pressed`, `#move-status` (`role="status"`) text, `host.contexts` naming the sight
  and `request.mustSee`; then `export_trip` json → `import_trip` through the host (`host.show`),
  the reopened trip on screen with its chip, and a damaged file as an error result that leaves the
  trip on screen.
- **The Round 48 state of the previews and the static demo**: a `pinned` preview page (two stops
  pinned) in the layout and a11y walks; forced colours on pressed and unpressed stars; the static
  web demo's must-see step, the phone section at 390 px and `import_trip` through `host.show`
  (bad file toasted with the starter trip left up, then the exported file rendered: 3-day
  itinerary, globe, Must-see chip, `Imported TripCanvas trip file …` in the model panel), under
  the demo's own CSP.
- **Docs claims**: README sizes and the `import_trip` contract, `docs/UI.md` (live regions,
  preview samples, pin checks), `docs/ARCHITECTURE.md` (preview count, what the browser checks
  prove), `backend/README.md`, STATUS health rows.

## What broke, and what changed

1. **`import_trip` accepted a checksum-valid file whose summary contradicted the request.**
   The checksum is not a signature: anyone can edit a summary field and recompute it. A file
   whose summary said `travelers: 4`, `pace: "packed"`, `budgetTier: "luxury"` or another
   `startDate`/`endDate` than the request plans was imported, "checksum verified", with the file's
   figures reported under `imported.summary` — figures no export from any dataset could have
   written. Fixed: `checkSummaryAgreesWithPlan` runs right after `planTrip` in `importTripFile`
   and refuses a summary that disagrees with the re-plan on the parts the request alone fixes —
   `travelers`, `pace`, `budgetTier`, `startDate`, `endDate` (including a missing or extra date on
   a dated/undated request) — with `Invalid summary in the trip file: …`. The dataset-derived
   parts (title, `totalCostUSD`, cities, stop counts, the day split) are still carried as read and
   never used to build the trip, so a file exported by an older dataset still re-plans with the
   shipped data (the documented behaviour). Tests: 7 new tests in
   `backend/test/trip-export-import.test.ts` (the lying-summary test plus the truncation,
   trailing/CRLF/BOM, version, old-schema, foreign-dataset and atomicity tests); the existing
   "valid boundary values still import" test now sets a summary that matches its boundary request.
   Docs updated: README and `backend/README.md` state what is compared and what is honoured from an
   older dataset.
2. **Static web demo check: the must-see click timed out on one of two baseline runs.** The
   view iframe is cross-origin and sandboxed; a click dispatched in the same instant as the
   programmatic scroll that brings the pin on screen is routed by the old picture to the host
   page's `<iframe>` element and never reaches the view (the race the reorder step already
   documents). At 390 px the pin is far down the page and it missed three times out of three in a
   probe. Fixed: the must-see step scrolls first, lets both documents draw, and retries when the
   host page got the click (at most 4 tries); the phone section pins with the keyboard, which
   does not depend on hit testing; the new 390 px tap coverage runs in the e2e host, whose iframe
   is same-origin.
3. **`e2e-host.mjs`: the held-call `aria-busy` step holds the call for 400 ms; under load the
   layout switch took longer than that and the assertion raced the call landing** (seen once at
   load ~90, right after a `waitForFunction` timeout on the previous step in the same run). The
   hold is now 1500 ms. (The earlier baseline run passed at load ~25; the run at load 80–100 also
   hit one 10 s `waitForFunction` timeout in the pre-existing keyboard flow — the suite's own
   timeouts, not a behaviour change.)
4. **Docs claims corrected.** README said the view was 359 kB (106 kB gzipped) and the server
   ~506 kB (140 kB gzipped); actual: 362,447 bytes = 362.45 kB (106,709 bytes gzip -9) and
   547,207 bytes = 547.2 kB (150,866 bytes gzip -9; esbuild reports 534.4kb). `docs/UI.md` listed
   round 48's `import_trip` among the text-only results a view "turns away" — its
   `structuredContent` is a `trip` (with `imported` extra), so an open view renders the reopened
   trip and an error result is toasted like any re-plan's error; the text now says so.
   `docs/ARCHITECTURE.md` said "ten preview pages" (now eleven with `pinned`) and did not name the
   pin or `import_trip` coverage.

Nothing else broke: `fuzz-tools.test.ts` (7 tests, re-signed hostile files) still passes with the
new refusal, `live-off` snapshots are unchanged (no tool description changed), `docs-counts` and
`leaks` pass, and the examples are byte-identical.

## Coverage added to the committed checks

- `scripts/preview.mjs`: new `pinned` sample — the 8-day Japan trip with `mustSee` Senso-ji
  Temple and Fushimi Inari Taisha, so two toggles are pressed and two `Must-see` chips are laid
  out in every layout; the script asserts both must-see stops exist.
- `scripts/layout-check.mjs`: `pinned` in the page list → 344 overflow cases (72 with the reorder
  switch on; 44 px targets including every `.pin`), 4 auto-pick cases.
- `scripts/a11y-check.mjs`: `pinned` in the page list (80 axe scans, light and dark at 390 px) and
  in the forced-colours pass, which now also compares a pressed star with an unpressed one
  (`Highlight` / `HighlightText`): 89 ok lines, 0 violations.
- `scripts/e2e-host.mjs`: the 390 px touch section (tap and Enter/Space pin and unpin in every
  layout, 44 px, no overflow, live region, focus kept, model context) and `import_trip` through
  the host (export → reopen → render, damaged file toasted, trip left up); held-call delay 1500 ms.
- `scripts/web-demo-check.mjs`: phone keyboard pin/unpin at 390 px; robust click for the must-see
  step; `import_trip` through `host.show` (damaged file toasted with the starter trip left up,
  then the 3-day itinerary, the globe and the Must-see chip rendered, model panel showing the
  import line), still under the demo's CSP with no outside requests and no page errors.

## Merge with main

While this branch was in progress `main` moved to `f5dc778` (merge of `r49/trip-security`: security
and parser hardening of the exporters, the CLI and setup file writes, and `mcp-app-check`). It was
merged into `r49/trip-resilience-e2e` after the branch's own commit (`097e82b`): only `CHANGELOG.md`
and `STATUS.md` conflicted (both rounds added entries at the top) and both sides were kept. Every
gate below was re-run on the merged tree: the backend suite (749), scripts (195), build, smoke,
examples, `web:build`, `web:check` and `e2e`; `layout` and `a11y` read only the view bundle,
`data/` and `scripts/preview.mjs`, none of which `main` changed, so their 344/89 numbers stand.

## Gates (Node 20.19.4, macOS worktree, branch `r49/trip-resilience-e2e` merged with main `f5dc778`; scratch HOME/XDG under `~/.cache/vibe-r14/r49-trip-e2e-scratch`; heavy work through `sh ~/.cache/vibe-r13/heavy.sh trip ...`)

- `npm run typecheck`: clean (backend + frontend).
- `npm run validate:data`: OK — 202 destinations, 2843 points of interest in 69 file(s), a
  phrasebook of 58 languages in 142 of 144 countries, 9 starter itineraries.
- `npm run build`: view unchanged at 362,447 bytes; server `backend/dist/index.js` 550,338 bytes
  (151,874 bytes gzip -9; esbuild reports 537.4kb) on the merged tree — 547,207 bytes (150,866
  gzip -9) on this branch alone, +1,047 bytes for `checkSummaryAgreesWithPlan`, the rest from
  `main`'s security hardening.
- `npm test` (clean second run at load ~30): backend **742/742** (735 + 7 recovery tests), UI
  **234/234**, scripts **194** (193 pass, 1 skipped: the SARIF schema is not downloaded), worker
  **5/5** — **1,175 tests, 0 fail**. (An earlier run at load 80–100 hit two pre-existing load
  timeouts in `allow-origin.test.ts` and `setup.test.ts`; those two files alone: 154/154 pass.)
  On the merged tree (`main` moved to `f5dc778` = `r49/trip-security` while this branch was in
  progress; merged keeping both sides of CHANGELOG and STATUS): backend **749/749** (742 + 7 new
  exporter/CLI/setup tests), UI **234/234**, scripts **195** (194 pass, 1 skipped), worker **5/5**
  — **1,183 tests, 0 fail**.
- `npm run smoke`: SMOKE OK (25 tools, 3 prompts, the JSON export → `import_trip` round trip).
- `npm run examples`: EXAMPLES OK (25 tools' 31 tool-call blocks, 4 CLI blocks).
- `node --test scripts/test/docs-counts.test.mjs scripts/test/leaks.test.mjs`: 15/15.
- `npm run web:build`: OK (`.web-demo`: host.js 833.0 kB raw, dataset-index.js 145.2 kB, 144
  chunks 753.7 kB, view.html 354.0 kB, index.html 11.3 kB; no leaks; merged tree).
- Browser checks (mirror of the worktree under `~/.cache/vibe-r14/r49-trip-e2e-mirror`, `scripts/`
  copied with the four launch lines set to the cached Playwright Chromium 1259, each run under
  `lockf /tmp/headless-browser.lock` with a retry on exit 75, nothing in the repo changed for
  this):
  - `e2e`: `E2E OK` — every earlier step, the `must-see` step, the keyboard flow, and the new 390
    px phone section (Timeline, Compact, Classic: tap pin → `Pinned Senso-ji Temple as a must-see;
    it is on day 1 at 09:00.` → tap unpin → `Unpinned Senso-ji Temple; it is no longer a
    must-see.`, Enter/Space kept focus on `Must-see: Senso-ji Temple`, 29 pins at 44 px, no
    overflow), plus `import_trip` through the host (reopened with its Must-see chip; damaged file
    toasted `Missing field in the trip file` and left the trip up).
  - `layout`: `LAYOUT OK` — 344 overflow cases (72 with the reorder switch on, 44 px targets,
    every `.pin` in the `pinned` preview too) + 4 auto-pick cases.
  - `a11y`: `A11Y OK` — 89/89 ok lines, 0 violations (80 axe scans: 40 cases × light/dark; 9
    forced-colours cases: trip/explore 3/3/3/3/3/1 chosen switches and pinned 4/4/3, the pressed
    and unpressed stars filling differently in Classic and Timeline).
  - `web:check` (re-run on the merged tree): `web demo OK` — every earlier step, the phone keyboard pin/unpin at 390 px, the
    must-see step (with the scroll-first click), and `import_trip` through the host: a damaged
    file toasted `Missing field in the trip file` and left "8 days: Tokyo → Kyoto → Osaka" up,
    then the exported 3-day Tokyo file reopened and the view rendered its 3 days, the globe and
    the Must-see chip, the model panel showed `Imported TripCanvas trip file (tripcanvas-trip v1,
    checksum verified, … bytes): 3 days in Tokyo.`; no outside requests, no CSP violations, no
    page errors; leak scan clean (host.js 241.7 kB gzip of the 243 kB budget, dataset-index.js
    29.4 of 30, view.html 104.4 of 115, index.html 4.3 of 6, first load 279.8 kB of the 282 kB
    ceiling). `e2e` was re-run on the merged tree too: `E2E OK` (same steps, same numbers).

## Limits

- The checksum is not a signature and the new summary check cannot make it one: it catches a
  summary that contradicts what the request itself fixes (party size, pace, tier, dates). The
  remaining summary fields (title, cost, cities, stops, day split) stay informational on purpose,
  because a file from an older dataset may legitimately carry different ones; the trip is always
  the plan for the request, and `imported.summary` says what the file claimed.
- "Truncated at every offset" is performed on two exported files (843 characters and one with
  multi-byte text) rather than on the largest legal 131 kB file, where a prefix could also be
  refused for size; the existing suite already covers size and depth boundaries.
- A real finger tap at 390 px is exercised in the e2e host (same-origin iframe), not in the
  static web demo: Playwright's synthetic touch/mouse click on the demo's sandboxed cross-origin
  iframe is routed to the host `<iframe>` element when the host page had to scroll far; the demo
  covers 390 px pinning with the keyboard and the 44 px/overflow measurements.
- Browser numbers are from the cached Playwright Chromium 1259 in a scratch mirror under
  `~/.cache/vibe-r14/r49-trip-e2e-mirror` (this Mac's Chrome is empty) with a scratch HOME/XDG;
  the mirror is not committed. The machine-wide browser lock was contended all evening (several
  projects queued), so the browser jobs waited on `lockf` before running; the numbers reported
  are the jobs' own.
- The visual snapshot record (`.ui-snapshot`) was not re-recorded: the view's CSS and DOM are
  untouched this round.
