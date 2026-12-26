# 2026-12-26: compare_trips results as a side-by-side comparison table (branch `r38/trip-compare-view`)

Round 38. Round 31 added the `compare_trips` tool ("two trips side by side?") as text only and no
view. This round makes the comparison visible in the view: both trips side by side with the
differences highlighted, in all three layouts.

## What landed

- `backend/src/types.ts`, `backend/src/engine/compare.ts`: `CompareSide` gains `mustSee: string[]`
  (round 38), the names of the stops flagged `mustSee` in planning order, deduplicated; empty when
  the request listed none. Additive: the plain-text table is unchanged, so `docs/EXAMPLES.md` stays
  green. The comparison result types moved into `backend/src/types.ts` (still re-exported from
  `engine/compare.ts`, so existing imports are unchanged) so the frontend imports types without
  pulling the engine and the dataset into the frontend typecheck.
- `backend/src/server.ts`: `compare_trips` is registered with `registerAppTool` and
  `_meta: { ui: { resourceUri: VIEW_URI } }`, so hosts open the view for it; the description names
  the view, the must-see sights and the comparison table. The plain-text table still comes back
  for hosts without MCP Apps.
- `backend/test/compare.test.ts`: asserts the view pointer and `mustSee` on both sides (names in
  planning order; empty arrays without a request); `backend/test/live-off.test.ts` comment updated;
  the live-off snapshot gained only the `compare_trips` description and `_meta` (no recorded answer
  changed).
- `frontend/src/ui/types.ts`: `ViewModel` gains `{ kind: 'comparison'; comparison: CompareResult }`.
- `frontend/src/ui/model.ts`: `readModel` accepts `kind: 'comparison'` and checks the shape the
  layouts read, within the server's limits: both sides (`title`, up to 12 `cities`, `days`,
  `budget` with its chosen `tier`, party and three tiers of `total` / `perPerson` /
  `perPersonPerDay`, `travel` with up to 12 legs, `totalHours`, up to 3 modes and `summary`,
  `sights`, optional `mustSee` up to 12, `firstCity` with best months, climate arrays, optional
  `travelMonth` and `note`) and `differences` (days, sights, travel hours, three tiers of budget
  differences and the five `a` / `b` / `tie` winners). A malformed comparison is named
  (`{ error: 'comparison.differences.cheaperPerDay' }`) and not rendered; `mustSee` is optional so
  an older result still renders.
- `frontend/src/ui/compare.ts` (new): `COMPARE_SUBTITLE`, the signed formatters
  (`signedNumber`, `signedMoney`, `signedHours`), `mustSeeOf`, `compareRows` (the 13 table rows:
  trip, cities, days, sights, travel hours with the leg summary, total and per person for the
  budget, mid and luxury tiers, first-city best months and must-see sights), `compareHeadline` (the
  five headline differences, worded as the text table words them), `compareClimateNotes`, and the
  shared DOM builders `compareTable`, `compareVerdicts` and `compareClimates` (text nodes only; no
  innerHTML).
- `frontend/src/themes/classic.ts`, `timeline.ts`, `compact.ts`: each layout renders a comparison:
  `h1` "Trip comparison", the A-minus-B subtitle, the layout picker, one card (`section.day.cmp`;
  Timeline: a `tl` card with a `vs` marker, `id="compare"`; Compact: `cp-card cmp`) holding the
  table, the headline differences and the first-city notes. The table is `table.cmp-table` with
  `caption.sr-only`, `th[scope="col"]` (Measure, Trip A, Trip B, A minus B), `tr[data-row]` and
  `th[scope="row"]` per row, `.cmp-a` / `.cmp-b` cells and a `.cmp-diff` cell with the signed
  A minus B (`.cmp-different` when not zero, `.cmp-same` when zero, `—` for text rows). On each
  price row the lower side carries `.cmp-lower` and a `span.cmp-tag` reading **Lower** in words
  (the same `--good` / `--good-ink` tokens as the budget chips); a tie marks neither side. The
  globe rests with no pins.
- `frontend/src/main.ts`: `describeInput` says "Comparing two trips…" for a compare call; `paint()`
  clears the globe pins for a comparison; the `render` comment names the four result kinds.
- `scripts/web-demo/page.mjs`: a `#compare` button ("Compare two trips") that asks `compare_trips`
  for the form's trip (A) and the same cities two days fewer on the budget tier (B).
  `scripts/web-demo/in-page-server.ts`: `compare_trips` loads the cities of both sides up front
  (each side goes through the same `plan_trip` query reading).
- `scripts/web-demo-check.mjs`: the Compare step (`#compare`): the table renders with the expected
  columns and rows, both cities, days, a signed day difference, total and per-person figures with
  signed differences for all three tiers, the **Lower** tag and `.cmp-lower` on the cheaper side,
  travel hours, best months, must-see rows, five headline differences, and the model panel shows
  `compare_trips`. Then a malformed comparison sent by the host (`window.host.result`) is ignored:
  the toast says it could not be shown and the table stays.
- `scripts/preview.mjs`: a `compare` sample (Tokyo and Kyoto, 6 days, must-see Fushimi Inari Taisha,
  against Lisbon and Porto, 5 days, 3 travellers, budget $2,500, must-see Belem Tower);
  `scripts/layout-check.mjs` and `scripts/a11y-check.mjs` cover it as a seventh fixture.
- `scripts/smoke.mjs`: `compare_trips` must point at the view and its result carries `mustSee`.
  `scripts/app-check.calls.json`: a `compare_trips` call, so `npm run check:app` draws its result.
- Tests: `frontend/test/compare.test.mjs` (new, 13 tests): real results pass the gate and keep
  their fields; an older result without `mustSee` passes; non-comparison payloads are ignored and
  malformed ones named (including oversized `cities` and `mustSee`); the signed formatters; the
  rows carry both sides, all three tiers, travel hours, best months and must-see sights; the
  headline matches the text table and ties; in every layout the table shows both trips with the
  differences highlighted, the Lower tag only on the cheaper side, the verdict list and climate
  notes, no buttons; ties mark no side lower and an older result renders with "None requested".
  `frontend/test/hostile-model.test.mjs`: real comparisons pass the gate, the seeded mutation
  sweep now includes comparison results (plus a comparison-only sweep) and the markup-poison test
  runs on them too.
- Docs: README (Compare two options bullet, tools table UI column, `compare_trips` paragraph, view
  size), backend/README, docs/ARCHITECTURE, docs/UI (contract, Compare view DOM contract, preview
  samples), CHANGELOG, STATUS, this log.

## Decisions

- Must-see sights are the trip's planned `mustSee` stops (the sights the request listed in
  `mustSee`), not a default top-3: that is the app's existing must-see concept (the `Must-see`
  chip on a stop), and the compare result already plans both requests with the same engine, so
  the names come from the stops themselves. The field is added to `structuredContent` only; the
  text table keeps its rows so hosts without MCP Apps and `docs/EXAMPLES.md` are unchanged.
- The comparison result types live in `backend/src/types.ts` rather than `engine/compare.ts`
  because a frontend `import type` from `engine/compare.ts` pulls `data.ts` into the frontend
  typecheck (which has no Node types and failed on `node:fs`). `compare.ts` re-exports them, so
  nothing else moved.
- Differences are highlighted in words as well as in colour: a signed cell (`.cmp-diff`) and a
  visible **Lower** tag on the cheaper side of every price row; ties read `0` / `$0` / `0 h` and
  mark neither side. Non-price rows (days, sights, travel) show the signed difference only, since
  "more" or "longer" is not a win or a loss; the headline list says who has more in words.
- A tie on length adds no Length line, exactly as the plain-text table does.
- An older server result without `mustSee` still passes `readModel` and the row reads
  "None requested" for both sides: additive and backward compatible.
- The `#compare` demo button compares the form's trip with the same cities two days fewer on the
  budget tier, so the page shows both a day and a price difference without a second form.

## Gates (from `~/.cache/vibe-r13/r38-trip-compare-view`, Node 24.22.0, nice 19)

- `npm run typecheck`: backend and frontend `tsc --noEmit` clean.
- `npm run build`: view 357.28 kB (106.06 kB gzip), backend bundle 360.0 kB.
- `npm test`: backend 518 pass, 0 fail (515 in the full run; three HTTP/setup files — 3
  allow-origin, 8 rate-limit, 151 setup tests — timed out while the shared heavy queue paused the
  run under outside load and passed 162/162 when rerun on their own); frontend 170 pass, 0 fail
  (13 new in `compare.test.mjs`; the full run passed 169 and the generated `_probe_model` probe,
  cancelled when the queue hit its time limit, passed on its own); scripts 144 pass, 0 fail;
  worker 5 pass, 0 fail.
- `npm run smoke`: `SMOKE OK` (thirteen tools; `compare_trips` points at the view and carries
  `mustSee`).
- `npm run examples`: `EXAMPLES OK` (text output unchanged).
- `npm run preview`, `npm run layout`: `LAYOUT OK: 248 overflow cases (72 with the reorder
  switch on, 44 px targets), 4 auto-pick cases` (seven fixtures including `compare`).
- `npm run a11y`: `A11Y OK` (compare in all three layouts, light and dark: no violations; 62
  checks).
- `npm run check:app`: 30 passed, 0 warnings, 0 failed; `compare_trips` answered in 18 ms and the
  view drew its result in 34 ms.
- `npm run e2e`: `E2E OK`.
- `npm run web:build` and `npm run web:check`: web demo OK (host.js 181.8 kB of 194, view.html
  103.0 kB of 115, index.html 4.3 kB of 6, first load 219.3 kB of 226; no budget raise; no leaks,
  no outside requests, no CSP violations, no page errors); compare step: the table renders (13
  rows, both cities, days, the three tiers' totals and per-person figures with signed differences,
  the Lower tag on the cheaper side, travel hours, best months, must-see rows, five headline
  differences), mid total $2,421 vs $1,749 (+$672), a malformed comparison from the host is
  ignored (toast, table stays).
- Local note: Chrome's `/Applications/Google Chrome.app` binary was empty on this machine, so the
  browser checks were run from the cache copy with Playwright's cached Chromium-1259 via
  `executablePath` (the committed scripts still launch `channel: 'chrome'`, as in CI). The shared
  heavy queue paused on external CPU load (> 120), which broke browser launches and click
  timeouts, so the browser checks were run directly under `nice -n 19` once the load fell; the
  10 s initialize timeout in `smoke` also flaked once under the same load and passed warm.

## Not changed, on purpose

- No dataset change (198 cities, 2783 sights, 145 rail links); no engine planning or scoring
  change; the plain-text comparison table is unchanged.
- No CLI flag: `compare_trips` is an MCP tool; the terminal CLI is unchanged.
- No new export or plan actions from the compare view: a comparison is read-only, so the layouts
  show no buttons (only the layout picker).
