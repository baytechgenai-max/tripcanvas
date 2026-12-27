# 2026-12-27: round-45 adversarial QA of the TripCanvas view (branch `r46/trip-frontend-qa`)

Round 45, frontend QA. Adversarial QA of the view only (not the planning engine): theme switching
and re-renders, the day steppers and the 60-day cap, empty itineraries, long names and many stops
at 320-390 px, bad `structuredContent` values the gate accepted, host display mode, focus, busy
state, the no-`innerHTML` and no-network contracts, the DOM contract in `docs/UI.md` and the
theme CSS scoping. Seven real defects were found and fixed with failing-first tests; nothing in
`backend/src/engine` or the data changed.

## Bugs found and fixed

Every fix has a test that fails on `main`'s source and passes after it. The old-source run
(new tests, `main` versions of `classic.ts`, `timeline.ts`, `compact.ts`, `timeline.css`,
`model.ts`, `main.ts`): **60 tests, 53 pass, 7 fail** — malformed gate, date gate, the three
long-stay tests, classic empty trip, the CSS pill guard. Browser probes are described under
"Probes" below; all ran in a cache copy (`~/.cache/vibe-r13/r46-trip-frontend-qa`) with the cached
Playwright Chromium 1259 under `/tmp/headless-browser.lock`.

### 1. Classic threw on a trip with no cities (empty / zero-day itinerary)

- **Where:** `frontend/src/themes/classic.ts:110` (`actionsBar`): `t.totalDays < 60 ? … "+1 day in
  ${last.name}"` with `last = t.cities[t.cities.length - 1]`; with `cities: []` and
  `totalDays: 0`, `last` is `undefined`. Timeline (`timeline.ts:219`) and Compact
  (`compact.ts:193`) already guarded `last` (and their `addDay`), Classic did not.
- **Why it is reachable:** `readModel` accepts `cities: []` and `days: []` (both arrays may be
  empty), so a host or a future server sending an empty itinerary passes the gate; Classic then
  throws inside `theme.render`, the panel stays blank (no `h1`), and `main.ts` has already set
  `current` to the bad model.
- **Repro:** a trip fixture with `cities: [], days: [], legs: []`, `totalDays: 0`,
  `request.destinations: []`; browser probe at 320/390/1100 px, light and dark: Classic
  `TypeError: Cannot read properties of undefined (reading 'name')`, no `h1`; Timeline and
  Compact rendered it fine. After the fix all 3 layouts render the heading, facts (`0 stops`),
  budget and picker and offer no `+1 day` button and no day stepper.
- **Fix:** `classic.ts:103` (`if (!last) return;` in `addDay`) and `classic.ts:115`
  (`t.totalDays < 60 && last`), the same shape as Timeline and Compact.
- **Test:** `frontend/test/view-qa.test.mjs`: a per-layout test "a trip with no cities and no days
  renders its empty itinerary instead of throwing" (+3 tests).

### 2. Bad `startDate` / `endDate` / `days[].date` strings crashed every layout (`fmtDate` threw)

- **Where:** `frontend/src/ui/model.ts:87` (`startDate: opt(str)`) and `:99` (`date: opt(str)`) —
  any string up to 2 000 characters passed the gate; `fmtDate()` (`ui/dom.ts:34`) does
  `new Intl.DateTimeFormat(...).format(new Date(`${isoDate}T00:00:00Z`))`, and Intl throws
  `RangeError: Invalid time value` for an invalid Date. It is called in every layout for
  `t.startDate`, `t.endDate` and `d.date`.
- **Repro:** `{ ...trip, startDate: 'x' }`, `'2027-13-45'`, `' 2027-01-01 '`, `'next week'`,
  `'<b>'`, `'2027-02-30'` (V8 rolls it to Mar 2, but no real day exists) or the same in
  `days[0].date` → all three layouts threw RangeError; the exception escapes `render()` after
  `current = model`, so the previous view stays while state says otherwise.
- **Fix:** `model.ts:23` `dateStr`: `YYYY-MM-DD` that parses to a real day and round-trips
  (`d.toISOString().slice(0, 10) === v`); used at `model.ts:91`, `:92`, `:101`. Leap days, year
  0001 and 9999 pass (the server writes `toISOString().slice(0, 10)`); impossible days
  (`2027-02-29`, `2027-02-30`, `2027-13-01`, padded strings, timestamps, 5-digit years) are named
  by the gate (`{ error: 'trip.startDate' }` etc.) and shown as the usual "incomplete or
  malformed" toast, keeping the old view.
- **Test:** `frontend/test/hostile-model.test.mjs`: new malformed cases (`trip.startDate`,
  `trip.endDate`, `trip.days[0].date`) and a test "the date gate takes every real calendar date
  the server writes and refuses impossible ones".

### 3. A huge finite `weather.month` crashed every layout (`monthName` threw)

- **Where:** `frontend/src/ui/model.ts:45` (now `:53`): `weather.month` was checked with `num`
  (any finite number). `monthName()` (`ui/dom.ts:40`) builds `Date.UTC(2000, m - 1, 1)` and
  formats it; `1e308` (or `1e21`, `-1e308`) gives an invalid Date and `RangeError: Invalid time
  value` in every layout's city line.
- **Fix:** `model.ts:21` `monthOf`: whole number 1-12; `weather = opt(obj({ month: monthOf, … }))`
  at `:53`. Out-of-range months (0, 13, -1, 2.5, 1e308) are named by the gate
  (`trip.cities[0].weather.month`); every month 1-12 passes.
- **Test:** `hostile-model.test.mjs` (two malformed cases + the month loop in the date-gate test).
- **Gate sweep:** a throwaway field-by-field fuzz (`probe-fuzz.mjs`: 5 real fixtures — trip,
  rail trip, explore, suggest, compare — every field path × 27 hostile values, every accepted
  mutation rendered in all three layouts): before **15,869 accepted mutations, 47,134 renders,
  473 distinct throws** (exactly the date, weather-month and classic-empty families above);
  after **15,542 accepted, 46,626 renders, 0 throws**.

### 4. The per-city `+ day` stepper offered a 61st day on a 60-day trip

- **Where:** `frontend/src/themes/classic.ts:76`, `timeline.ts:76`, `compact.ts:67`: `+ day` was
  enabled whenever `c.days < 60`, but the trip cap is 60 — the actions row's `+1 day in <last
  city>` is already hidden at `totalDays >= 60`. On a 60-day two-city trip (Tokyo 33, Kyoto 27),
  `+ day` on Tokyo sends `{ destinations: [{ tokyo, 34 }, { kyoto, 27 }] }` → engine
  `PlanError: That is 61 days; TripCanvas plans up to 60.` → error toast and resync, nothing
  happens (the button looks available and can only fail).
- **Fix:** `const full = c.days >= MAX_DAYS || t.totalDays >= MAX_DAYS;` and `disabled: full`
  (`classic.ts:74,79`; `timeline.ts:74,79`; `compact.ts:65,70`). `− day` stays disabled at one
  day; 59-day trips still show `+ day` enabled.
- **Test:** `frontend/test/long-stay.test.mjs`: a per-layout test "a 60-day trip cannot take
  another day (the buttons are disabled), 59 still can" (+3 tests): both cities' `One more day`
  disabled on a 60-day trip, single city at 60 disabled, no `+1 day in …` in the actions row,
  59 days enabled, one day `− day` disabled and `+ day` enabled.

### 5. Timeline's Budget tier pill shrank its buttons, so long prices overlapped at 320 px

- **Where:** `frontend/src/themes/timeline.css:153` (`.seg button` had no `flex: none`). The pill
  is `display: inline-flex; max-width: 100%; overflow-x: auto`, and the buttons carry
  `white-space: nowrap`: with the default `flex-shrink: 1` they shrank to fit instead of
  scrolling, and each label painted over the next button. Classic sets `.seg button { flex: none }`
  and Compact keeps its `.seg` unshrunk (`flex: none` inside the scrolling `.controls` row);
  Timeline was the only one missing it (docs/UI.md's guard promised "the switch pill scrolls
  inside itself").
- **Repro (real request, not a fixture):** `planTrip({ destinations: ['Sydney','Queenstown','Rio
  de Janeiro','San Francisco','Reykjavik','Cape Town','Tokyo','Dubai','Buenos Aires','Mexico
  City','London','Singapore'], days: 60, travelers: 12, style: 'luxury' })` — Budget $121,332 /
  Mid $202,026 / Luxury $543,366. At 320 px the pill was 296 px wide with `scrollWidth` 297 and
  buttons shrunk from 102/86/109 px to 100/87/107 px (2 of 3 content wider than the button); with
  a 12-digit-price fixture the three labels (152/134/160 px) were crushed to 99/89/105 px and
  `scrollWidth` 350 > 296. Screenshot confirmed the text drawn over the neighbouring buttons.
- **Fix:** `timeline.css:154-156`: `flex: none` on `.panel[data-theme-id='timeline'] .seg button`
  with a comment. After: buttons 109/94/117 px (real trip), pill `scrollWidth` 321 > 294, scrolls;
  extreme fixture 159/142/168 px, `scrollWidth` 469 > 294, 0 shrunk buttons; screenshots show
  clean pills and the last button reachable by scrolling.
- **Test:** the CSS guard in `view-qa.test.mjs` ("long names and narrow screens…") now also
  requires each theme to keep its switch buttons at full width: `flex: none` / `flex-shrink: 0` on
  `.seg button` (Classic, Timeline) or a `flex: none` `.seg` inside a scrolling `.controls` row
  (Compact).

### 6. The view ignored the host's display mode (`hostContext.displayMode`)

- **Where:** `frontend/src/main.ts`, `applyContext` (old line 517): it applied theme, style
  variables and fonts, but never read `ctx.displayMode`; `fullscreen` came only from
  `requestDisplayMode`'s answer. The MCP Apps spec says the view reads its display mode from
  `hostContext.displayMode`.
- **Repro (real AppBridge host, `probe-host.mjs`):**
  - host starts with `hostContext.displayMode = 'fullscreen'` → view: `#app` class `""`,
    `data-fs="false"`, button "Full screen" (should be `fs`, "Exit full screen");
  - host then sets `inline` / `fullscreen` through `bridge.setHostContext` → view unchanged;
  - view asks for full screen (button reads "Exit full screen"), then the host leaves full screen
    on its own (`setHostContext({ displayMode: 'inline' })`) → view keeps `#app.fs`,
    `data-fs="true"` and "Exit full screen".
- **Fix:** `main.ts:526` `syncDisplayMode(mode)` — when `mode` is `fullscreen`/`inline`/`pip` and
  differs from the tracked state, set `fullscreen`, toggle `#app.fs`, and (with a model on screen)
  re-render and restore focus; called from `applyContext` at `main.ts:543`. `requestDisplayMode`'s
  answer still wins when the view itself asks, and the test host (no `displayMode` in its context)
  is unaffected.
- **After:** probe A1 `fs` / `panelFs true` / "Exit full screen", A2 inline / "Full screen",
  A3 fullscreen again, B2 host-initiated inline → `""` / "Full screen"; request modes still
  `["fullscreen"]`.
- **Test:** `scripts/e2e/host.ts:178` exposes `host.setContext(ctx)`; `scripts/e2e-host.mjs:554`
  (section 3d) has the host set `fullscreen` then `inline` and checks `#app.fs`, `data-fs` and the
  button label. `npm run e2e`: `E2E OK`, log line "full screen: follows the host context (host set
  fullscreen, then inline)".

### 7. `aria-busy` was cleared by a re-render while a call was in flight

- **Where:** `frontend/src/main.ts`, `renderPanel` (old line 454): unconditional
  `panel.removeAttribute('aria-busy')`. A keyboard user switching layout (or full screen) during
  a held re-plan got a re-rendered panel without `aria-busy` while `#app.busy` was still set.
- **Repro (probe C):** hold the call 1.5 s, click a tier switch, pick another layout with the
  picker while busy → before: `busyClass "busy", ariaBusy null`; after: `ariaBusy "true"`, and
  `null` again once the call lands (`finally`).
- **Fix:** `main.ts:455-457`: `if (busy) panel.setAttribute('aria-busy', 'true'); else
  panel.removeAttribute('aria-busy');`.
- **Test:** `scripts/e2e-host.mjs:772` (after the keyboard flow, section 3g): a tier re-plan held
  400 ms, a layout switch made while busy, `aria-busy` must still be `"true"`; `npm run e2e` logs
  "aria-busy: kept across a layout switch (timeline) while the re-plan was in flight".

## Checked and left (not changed)

- **Absurd numbers in money fields (1e308).** `readModel` accepts any finite number. With
  `costUSD: 1e308` the nowrap price chip (`$100,000,…`, 309 digits) is 2 627 px wide and makes
  the page 2 710 px wide at any viewport in all three layouts (`probe-extreme` "bignum" fixture,
  12/12 cases). No real result comes near: the largest real trip measured is 60 days, 12
  travellers, luxury at $544,254, and the pills, totals and legends were clean for every realistic
  value tried (0, decimals, negatives, and up to $987,654,322 with 12-digit tier prices, extreme
  fixture). Left as is: the gate's contract is finite numbers, the chip is `white-space: nowrap`
  on purpose, and changing chip wrapping would touch every layout's CSS for a value no server or
  host sends. `0`, decimal, negative and realistic huge values render without overflow (extreme
  fixture, 24/24 cases at 320/390/1100 px, light and dark, plus the text-overflow scan).
- **Duplicate sight names across cities** (42 names appear in 2-4 cities, e.g. `central market` in
  6; none twice in one city): `pickFocus` matches by accessible name, so removing a stop whose
  name repeats in another city puts focus on the first same-named control. That is the documented
  rule ("the same control, matched by its accessible name"); left.
- **`can('download')`** is never called by a theme (the seven export buttons stay visible and
  toast "cannot save files" without `downloadFile`); `docs/UI.md` said "hide controls that would
  only toast". Docs corrected, code unchanged.
- **`focus` falling to `<body>` after `window.tripcanvas.render(...)`** in a standalone preview is
  the test hook replacing the panel directly, not a user path (`setTheme`/re-plan restore focus;
  see the theme probe).
- **No new defect found in:** theme switching (classic ↔ timeline ↔ compact: styles switch with
  `data-theme-id`, the picker keeps focus and value, switching back renders byte-identical panel
  HTML to a fresh page, compact's open days survive re-render in compact and reset after another
  layout, resizing 320 ↔ 900 and switching leaves no overflow, no console errors — 30/30 checks in
  `probe-themes.mjs`); reorder day/city moves (e2e section 9: stop move, Alt+Down, day move with
  focus following the new day number, held moves, drag; budget unchanged); innerHTML-free contract
  (no `innerHTML`/`outerHTML`/`insertAdjacentHTML` in `frontend/src`; built `dist/index.html` has 0
  occurrences of `innerHTML`, `fetch(`, `XMLHttpRequest`, `sendBeacon`, `WebSocket`, `EventSource`;
  the only URLs are four JSON-Schema identifier strings); no network requests (e2e "network: no
  requests left the test server", web:check "no outside requests, no CSP violations, no page
  errors"); CSS scoping (css-scope tests pass, 12/12); DOM contract (view-qa 43/43); contrast
  (tokens test; axe 80/80).

## Probes (throwaway, cache copy, cached Playwright Chromium 1259 under the browser lock)

- `probe-fuzz.mjs`: field-by-field hostile fuzz over 5 real fixtures × all paths × 27 values, all
  three layouts: before 15,869 accepted / 47,134 renders / **473 distinct throw signatures**;
  after 15,542 / 46,626 / **0**.
- `probe-extreme.mjs`: fixtures `extreme` (60 days, 12 cities, 24-stop days, 900- and 1 800-char
  sight names, 1 900-char blurbs, 987,654,321.99 budget, 12-digit tier labels, 12-city byCity,
  long warnings/tips/travel via), `empty` (0 cities, 0 days) at 320, 390, 1100 px, light and dark:
  before 24 cases, 4 BAD (Classic `empty` threw at every width/scheme); after **24/24 ok** (plus
  `bignum` 12 cases, see above). Text-overflow scan of every `.panel` element across trip, long,
  world, rail, over, explore, suggest, compare and extreme at 320 and 390 px in all themes: before
  Timeline 320/390 extreme (the 3 shrunk `.seg` buttons); after **0**.
- `probe-seg.mjs`: `.seg` widths/overflow on 9 fixtures × 3 themes at 320/390 px: before Timeline
  shrank (extreme, realmax2=60d/12p); after **no shrunk button anywhere**.
- `probe-timeline-pill.mjs`: fixed Timeline pill at 320 px: realmax2 buttons 109/94/117 (sw = cw),
  `scrollWidth` 321 > 294; extreme 159/142/168, 469 > 294; screenshots show the three prices
  whole and scrollable.
- `probe-host.mjs`: A1-A3 / B1-B2 / C1-C2 before and after as above.
- `probe-themes.mjs`: 30/30 ok.
- `probe-textoverflow.mjs`: as above (the `bignum` fixture's only hit is the 1e308 price chip).

## Tests and docs

- `frontend/test/view-qa.test.mjs` 40 → **43**: empty-trip test per layout; the CSS narrow-screen
  test now also guards the switch buttons' width.
- `frontend/test/hostile-model.test.mjs` 10 → **11**: bad dates and months in the malformed cases
  and the date/month gate test.
- `frontend/test/long-stay.test.mjs` 3 → **6**: the 60-day cap per layout.
- `scripts/e2e/host.ts` + `scripts/e2e-host.mjs`: `host.setContext`; host-driven display mode step
  (section 3d); `aria-busy` across a layout switch while busy (section 3g).
- `docs/UI.md`: host context and display mode section; `aria-busy` during re-renders; dates and
  weather month in the `readModel` paragraph; the day stepper bullet (with the 60-day cap); `can()`
  wording for `download`; QA guards list (empty trip, 60-day cap, gate dates/months, switch
  buttons keep width).
- `CHANGELOG.md` (View) and `STATUS.md` (top entry, health rows) for round 45.

## Gates (cache copy `~/.cache/vibe-r13/r46-trip-frontend-qa`, Node 24.22.0, final edits)

- `npm run typecheck`: clean (backend + frontend).
- `npm run build`: view `dist/index.html` **359,285 bytes = 359.29 kB** (Vite gzip **106.50 kB**;
  before this round 358.69 kB / 106.35 kB); backend `dist/index.js` **494,796 bytes = 494.8 kB**
  (esbuild 483.2kb; 137,036 bytes gzip -9 = 137 kB).
- `npm run web:build`: OK — index.html 11.3 kB, host.js 796.7 kB, dataset-index.js 145.2 kB, 144
  chunks 753.7 kB, view.html 350.9 kB; no leaks.
- `npm test`: backend **678/678**, ui **217/217** (was 210), scripts **189/189**, worker **5/5**
  — **1,089 tests, 0 fail**, exit 0.
- `npm run smoke`: `SMOKE OK` (22 tools, stdio + HTTP; resource `text/html;profile=mcp-app`, 351 kB).
- `npm run examples`: `EXAMPLES OK` (22 tool-call blocks and the 4 CLI blocks).
- `npm run web:check` (cache copy, `executablePath` patched to the cached Chromium 1259, under the
  lock): 22 tools; gzip host.js **229.3 kB of 233**, dataset-index.js **29.4 of 30**, 144 chunks
  324.8 kB (largest us.js 10.6), view.html **103.5 of 115**, index.html **4.3 of 6**, first load
  **267.5 of 271**; starter, re-plan, presets, explore, suggest (refused + planned), compare,
  oversized input, axe light/dark, phone 390 px, reorder, share link, bad share token, no outside
  requests, no CSP violations, no page errors; `web demo OK`, RC 0.
- `npm run preview` + `npm run a11y` (under the lock): `A11Y OK`, **80/80** (74 axe scans light +
  dark at 390 px + 6 forced-colours cases), 0 violations.
- `npm run layout` (under the lock): `LAYOUT OK: 320 overflow cases (72 with the reorder switch
  on, 44 px targets), 4 auto-pick cases`.
- `npm run e2e` (cache copy, cached Chromium, under the lock): `E2E OK`, RC 0 — includes the two
  new steps ("full screen: follows the host context (host set fullscreen, then inline)";
  "aria-busy: kept across a layout switch (timeline) while the re-plan was in flight").
- Fail-first check (`~/.cache/vibe-r13/r46-trip-frontend-qa-oldcheck`, new tests on `main`'s
  sources): 60 tests, 53 pass, 7 fail as listed at the top.

## Not run / open

- `npm run check:app`, `npm run check:dsh`, `npm run skeleton:check`, `npm run bench`: not run
  (no tool-description, server or skeleton change; view changes are covered by e2e).
- `node scripts/ui-snapshot.mjs compare`: the 12-12 record is local-only (`.ui-snapshot/` is
  gitignored) and was not in the cache copy; Timeline's `.seg button { flex: none }` changes the
  computed `flex` of three buttons (layout is unchanged for the record's fixtures, whose prices
  fit), so re-save the record from the previous build before comparing.
- The `1e308` price-chip overflow (above) is a known hostile-input limit, not fixed.
