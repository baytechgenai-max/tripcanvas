# 2026-12-28: hardening QA — MCP tool-handler fuzzing, the static web demo's `import_trip`, and fresh browser checks (branch `r48/trip-hardening-qa`)

Round 48, QA branch on the merged tree (`069c028` = `export_trip` format `json` + `import_trip` +
the view's must-see pin toggle). What this branch did: drive every one of the 25 tools through a
real MCP client with malformed arguments and hostile trip files, look for a bug in each; re-run
the Playwright E2E, layout, a11y and web-demo checks and look at the new pin toggle; check the
docs' claims against the tree; fix every real bug with a failing-first test.

## What was probed

- **All 25 tools through a real MCP client** (`Client` + `InMemoryTransport`, the harness the
  suite already uses): non-record `arguments` (`null`, `[]`, `0`, `-1`, `1e20`, `true`, `"x"`) so
  the protocol layer is exercised too; then a tool × argument-field × value matrix — 39 fields
  across the tools' base requests × 22 hostile values (null, 0, -1, 1e20, true, `"x"`, `[]`,
  `{}`, `[null]`, `[{}]`, 60-deep nesting, 2 001-character and 100 000-character strings,
  `__proto__`, `constructor`, NUL, a right-to-left override, a lone surrogate, `Infinity`, `NaN`,
  1e308, `-0`) = 858 cells; then targeted cases per tool: unknown keys, `__proto__` keys via
  `JSON.parse`, oversized arrays (13 destinations, 41 interests, 201 `excludePois`, 25 `avoid`,
  13 `mustSee`, 13 order cities, 25 stops in a day, 201 sight ids in all), bad dates (`2027-02-30`,
  `2027-13-01`, `0000-00-00`, `2027-4-5`, ISO timestamps, `__proto__`), bad enums, bad amounts
  (`"$2,500"`, `"abc"`, `"1e999"`, `"NaN"`, `"∞"`, full-width digits, 1e308, 0.001), `__proto__`
  and `constructor` as city, category, interest, traveller, starter, region and month names.
- **`import_trip` with hostile files**, re-signed with the engine's own checksum function so the
  checksum passes and the request/summary checks are what run: 13 kinds of non-file, root shape
  (unknown/prototype/constructor keys, missing fields, other format, version 2 or `"1"`, checksum
  formats), 60 request mutations, 32 summary mutations (including arithmetic lies), unknown city /
  must-see / avoid, must-see also avoided, control characters, 100 kB destination text, every 37th
  prefix of a valid file elsewhere in the suite; plus deep nesting at 100 / 1 000 / 3 000 / 5 000 /
  10 000 / 100 000 levels in the root, the request, destinations, interests, order and summary,
  inside files at and over the byte limit.
- **`export_trip`** with all eight formats and bad formats (`JSON`, `pdf`, `"markdown "`, enums of
  the wrong type), a bad `currency`, unknown keys; **`plan_trip` / `day_plan` / `check_trip` /
  `plan_gaps` / `budget_breakdown` / `packing_list` / `fit_budget`** with bad request shapes, bad
  dates, cities as text / objects / lists, order shapes, budgets at the limits; **`starter_itineraries` /
  `collection` / `find_sight` / `best_months` / `rail_options` / `compare_destinations` /
  `phrasebook` / `walking_tour` / `day_trips` / `nearby_sights` / `explore_destinations` /
  `suggest_trip` / `split_costs` / `optimize_order`** with hostile text, prototype names, zeros,
  empty strings and oversized lists.
- **Prompts and resources**: unknown prompt and resource names, a missing required prompt argument,
  a non-text prompt argument, an unknown tool name.
- **The static web demo** with the real in-page server: export a trip with a must-see, import it
  back on a **fresh page** (only the starter trip's chunk loaded, so a missing preload shows), a
  hostile file, and the run repeated against the demo built before and after the fix. The fresh
  page matters: on the main page earlier steps have loaded every chunk, which hides the bug.
- **The view's pin toggle and must-see chip** with fresh Playwright runs in the scratch mirror
  (Classic / Timeline / Compact at 320/390/768/1100 px, light and dark; keyboard pin and unpin;
  axe-core; 390 px phone widths).

Every bad input must come back as a clean result: a `PlanError` text, a schema validation error, or
a JSON-RPC `-32602` for a request that is not a record at all — never an uncaught exception, a stack
trace, a server-side "internal error" log, an unbounded echo, a hang or prototype pollution. The
new test fails on any `console.error` the server writes during a hostile call (the `guarded`
wrapper logs "TripCanvas tool error:" for a non-`PlanError`) and on control or bidi characters in
the answer.

## What broke, and what changed

1. **`import_trip`: a deeply nested file was a stack overflow (an "internal error").** A file with
   `request.destinations` (or `interests`, `order`, the whole `request`, or `summary.cities`) as a
   few kB of nested arrays (`[[[[…`) parsed as JSON, passed the byte limit, and then
   `tripFileChecksum` → `canonicalJson` recursed once per level and threw `RangeError: Maximum call
   stack size exceeded` at about 3 000 levels; `guarded` turned it into "TripCanvas hit an internal
   error" and logged it. The module promises "it never throws anything else" and the tool promises
   "a malformed file is a plain error result, never a crash". Fixed:
   - `TRIP_FILE_MAX_DEPTH = 16` (a legal file nests 7 at most: root, request or summary, a list, an
     item, order days, a day, a sight id) and `exceedsJsonDepth(text, maxLevels)`, a single
     non-recursive scan of the file text that skips strings (braces and brackets inside a string are
     not containers, escapes are followed) and refuses a deeper file with `The trip file is nested
     too deeply: lists and objects may be at most 16 levels deep.` before `JSON.parse` is even
     reached, so nothing downstream can see the deep value.
   - `canonicalJson` is now iterative (an explicit stack of pending values and literals) with the
     same output as before — verified against a recursive reference and byte-identical checksums
     for every existing file — so no depth can overflow it either.
   - The tool description says the depth limit; `readTripFile` keeps its other checks unchanged and
     a valid file, a file with a BOM, whitespace padding or a file of exactly 131 072 bytes still
     imports.
   - Tests: `backend/test/trip-export-import.test.ts` (the deep-nesting test now asserts the named
     PlanError at 3 000 levels in the request, destinations, interests and summary, that a real
     file is 7 levels deep, the 16/17 boundary, `exceedsJsonDepth` on strings and escapes, and
     `canonicalJson` on 20 000 nested arrays), `backend/test/fuzz-tools.test.ts` (through the tool:
     `internal error` for 3 000–50 000 levels before, a `PlanError` now).
2. **`find_sight`: a query with no letters or digits matched every sight.** `%`, `.*`, `...`,
   `!!!`, `—`, `?`, an emoji or a NUL/RTL pair normalizes (in `foldKey`/`norm`) to the empty
   string, and `classify('')` sees `key.startsWith('')` on every key: the tool answered "Sights
   matching "%" (showing 20 of 2843)" and `total: 2843` instead of asking for a name. Fixed: after
   normalizing the query, an empty result is the same `PlanError` as a blank query (`Give a sight
   name or id to search for, for example Louvre.`); punctuation around real letters still searches
   (`louvre!` finds the Louvre). Tests: `backend/test/trip-find-sight.test.ts` (nine punctuation
   and emoji queries through the engine and the tool, plus `louvre!`), `fuzz-tools.test.ts`.
3. **The static web demo: `import_trip` on a file with a must-see failed with a `TypeError`.**
   The same class of bug as round 48's `mustSee`/`avoid` fix, reached through the new tool: the
   in-page server preloads data chunks for `plan_trip` / `export_trip` / `compare_trips` (from the
   arguments) and, since round 48, for any request with a top-level `mustSee` or `avoid`; an
   `import_trip` call takes `{ file }`, so nothing was preloaded, and the planner's must-see
   resolution then read sights of cities whose chunk was not loaded — stand-ins whose sight id is
   `undefined` — and threw (`Cannot read properties of undefined`), which the in-page server could
   not retry (the retry loop only handles its own `NeedData`): the visitor got "internal error".
   Fixed: `import_trip` loads every chunk before the run, like `suggest_trip` (the request inside
   the file can name any city and any sight, so nothing narrower is safe). `scripts/web-demo-check.mjs`
   gained the failing-first step: on the demo built before the fix it fails with
   `TripCanvas hit an internal error on this request` (`isError: true`, line 535 of the check); on
   the demo built after it passes (`import_trip: static demo reopened "3 days in Tokyo" with its
   must-see; a malformed file refused`). The step opened its own page for this: run on the main
   page (where earlier steps loaded every chunk) it passed even without the fix, which is how the
   first attempt missed the bug.

Nothing else broke: no other tool logged, threw, leaked control characters, echoed an unbounded
answer or polluted `Object.prototype` in 1,726 hostile calls through the client (175 non-record
requests, 858 matrix cells, 547 targeted cases, 130 hostile files, 11 `find_sight` queries and
the prompt/resource cases); every tool's schema error names the
field and the limit, and the SDK refuses a non-record `arguments` with `-32602` before any handler
runs (including for prompts and resources).

## Docs claims checked

- 25 tools (four with the view: `plan_trip`, `explore_destinations`, `suggest_trip`,
  `compare_trips`), 3 prompts (`plan-a-trip`, `where-to-go`, `starter-trip`) and 1 resource
  (`ui://tripcanvas/view.html`): matches `server.ts`, `listTools`, `listPrompts`, `listResources`,
  README, `backend/README.md`, `docs/ARCHITECTURE.md`, `STATUS.md`, smoke, quickstart and the
  web-demo check (the `docs-counts` guard lists them all).
- 202 destinations / 2843 sights / 69 files / 58 phrasebook languages in 142 of 144 countries /
  9 starter itineraries: `validate:data` OK, `docs-counts` 10/10.
- README server bundle ("about 495 kB"), the STATUS Health table and the test counts were updated
  to this branch's numbers (below); the two changed tool descriptions are in the refreshed
  `live-off` snapshot.
- README, `backend/README.md` and the tool descriptions now state the nesting limit and the
  punctuation-only `find_sight` refusal.

## Gates on this branch (Node 20.19.4, macOS worktree, scratch HOME/XDG under `~/.cache/vibe-r14/r48-trip-hardening-qa`, heavy work through `sh ~/.cache/vibe-r13/heavy.sh trip ...`)

- `npm run typecheck`: clean (backend + frontend).
- `npm run validate:data`: OK — 202 destinations, 2843 sights in 69 files, a phrasebook of 58
  languages in 142 of 144 countries, 9 starter itineraries.
- `npm run build`: view unchanged at 362,447 bytes; server `backend/dist/index.js` 546,160 bytes
  (150,636 bytes gzip -9; esbuild reports 533.4kb), 1,837 bytes over `069c028`.
- `npm test`: backend **735/735** (728 + the 7 new fuzz tests), UI **234/234**, scripts **194**
  (193 pass, 1 skipped: the SARIF schema), worker **5/5** — **1,168 tests, 0 fail**.
- `npm run smoke`: SMOKE OK (25 tools, 3 prompts, the JSON export -> `import_trip` round trip).
- `npm run examples`: EXAMPLES OK (25 tools' 31 tool-call blocks, 4 CLI blocks).
- `node --test scripts/test/docs-counts.test.mjs`: 10/10.
- `node --test scripts/test/leaks.test.mjs`: 5/5.
- `npm run web:build`: OK (`.web-demo`: host.js 831.6 kB raw, dataset-index.js 145.2 kB, 144
  chunks 753.7 kB, view.html 354.0 kB), rebuilt after the in-page server fix.
- Browser checks (mirror of the worktree under
  `~/.cache/vibe-r14/r48-trip-hardening-qa-mirror`, `scripts/` copied with the four launch lines set
  to the cached Playwright Chromium 1259, each run under `lockf /tmp/headless-browser.lock`, nothing
  in the repo changed for this; the machine-wide lock was held by another project's e2e sweep for
  about 40 minutes, so the runs waited and retried):
  - `e2e`: E2E OK — every earlier step, the `must-see` pin/unpin step (pin sends `mustSee`, the
    chip appears, `#move-status` announces it, the model context names the sight and
    `request.mustSee`; unpin sends `[]` and removes the chip), and Enter/Space pin and unpin with
    focus kept on the toggle in all three layouts (the e2e asserts it per layout; only failures
    print, and there were none).
  - `layout`: LAYOUT OK — 320 overflow cases (72 with the reorder switch on, 44 px targets,
    every `.pin`) + 4 auto-pick cases.
  - `a11y`: A11Y OK — 80/80 ok lines, 0 violations: 74 axe scans (ten preview pages in three
    layouts, trip/over with the reorder switch on, the placeholder; light and dark at 390 px) plus
    6 forced-colours cases (3/3/3/3/3/1 chosen switches, 0 filled like the rest).
  - `web:check`: `web demo OK` — 25 tools listed, every earlier step, the must-see step, and the
    new `import_trip` step (reopened trip equals `plan_trip`, the must-see survives, a malformed
    file refused); no outside requests, no CSP violations, no page errors; leak scan clean
    (host.js 241.2 kB gzip of the 243 kB budget, dataset-index.js 29.4 of 30, view.html 104.4 of
    115, index.html 4.3 of 6, first load 279.4 kB of the 282 kB ceiling); axe-core clean in light
    and dark; phone at 390 px: every control at least 44 px, the globe canvas named with a role.

## Limits

- The fuzz matrix is a sample, not a proof: it covers every tool and every argument field with a
  fixed set of hostile values plus targeted shapes, and the property every call is checked against
  is "a clean result, no log, no stack, no unsafe echo, bounded size", not an oracle for wrong
  answers on inputs that are valid but odd (which existing tests own).
- The depth limit is a size bound, not a semantic one: a legitimate future file format nested
  deeper than 16 would have to raise `TRIP_FILE_MAX_DEPTH` (and a version bump would be the honest
  way). The check runs on the JSON text before parsing, so a file that is both invalid and deep
  says "nested too deeply" rather than "not valid JSON".
- `canonicalJson` now uses an explicit stack: the output is identical (checked against the old
  recursive reference on every shape the tests use, and every existing file's checksum is
  unchanged), but it allocates a stack entry per value, which is slower for flat values and faster
  for deep ones; the trip file is at most 131 kB, so either is far below a millisecond.
- The static demo loads all 144 chunks (~30 kB gzip of data) for an import; that is the demo's
  in-page cost only, and `import_trip` is not called by the view.
- `shares` / `paidBy` records with a key named `__proto__` are dropped by the SDK's record parsing
  before the engine sees them (a traveller literally named `__proto__` cannot get a custom weight);
  a primitive value cannot pollute `Object.prototype`, and a non-primitive one is refused by the
  schema. Not changed: it is the SDK's record behaviour, and traveller names are arbitrary text.
- Browser numbers are from the cached Playwright Chromium 1259 in a scratch mirror under
  `~/.cache/vibe-r14/r48-trip-hardening-qa-mirror` (this Mac's `Google Chrome.app` is empty), under
  `lockf /tmp/headless-browser.lock`; the mirror is not committed.
- The machine was shared with other agents all day (1-minute load 80–460), so every heavy job ran
  through the queue and some waits dominate the wall clock; the numbers reported are the jobs'
  own.
