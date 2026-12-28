# 2026-12-28: pin stops as must-see in the view (branch `r48/trip-interactive`)

Round 48. The in-chat view let the visitor switch tier, pace, travel mode, add or drop days and
remove stops, but a stop could not be marked **must-see**. `plan_trip` has taken `mustSee` since
round 31 (up to 12 sight names or ids; the planner guarantees each one a day, keeps it when a day
fills, moves it off a closed day, adds its city when the trip does not name it, and flags the stop
`mustSee: true`), and every layout already drew the `Must-see` chip for a flagged stop, but only
the model could set it. This round puts a star toggle on every stop so the visitor can pin and
unpin sights from the view, re-planned by the server like every other change.

## What landed

- `frontend/src/ui/mustsee.ts` (new):
  - Pure half: `MAX_MUST_SEE = 12`, `pinnedIds(t)`, `isPinned(t, stop)`, `atPinLimit(t)`,
    `planPin(t, stop)` → `PlannedPin { kind, poiId, patch: { mustSee }, pin, announce(next), note }`
    or `undefined` at the cap; `removePatch(t, stop)` → `{ excludePois }` plus, for a pinned
    stop, `mustSee` without it in the same patch. A stop is pinned when the plan flags it or the
    echoed `request.mustSee` lists it by id, or by name from an older echo / share link.
  - `announce(next)` reads the new plan: `Pinned <sight> as a must-see; it is on day N at HH:MM.`
    (`it moved to …` when the pin moved it; `Left out of the plan: <sights>.` when the re-plan
    dropped other stops; `… but it no longer fits in the plan; see the notes.` when the pinned
    stop itself is on no day), `Unpinned <sight>; it is no longer a must-see.` (or `… and moved
    to …` / `… and left the plan.`). `note` names the sights in the new `request.mustSee` and
    says to pass it back to `plan_trip`.
  - Controls: `pinToggle(t, stop, actions)` → `button.pin` with `aria-label="Must-see: <sight>"`
    (constant across the toggle), `aria-pressed`, text `★` / `☆`, `title` `Pin as must-see` /
    `Unpin from must-see` / `Up to 12 must-see sights` (disabled for an unpinned stop at the cap),
    `data-pin="<poiId>"`; `stopButtons(t, stop, actions)` → `div.stopctl` holding the toggle and
    the Remove button (`button.x`, same name and title as before).
- All three layouts (Classic, Timeline, Compact) now render `stopButtons(t, s, actions)` as the
  stop's last column instead of a bare `button.x`. The title and remove semantics are unchanged.
- `frontend/src/main.ts`: `replan(patch, done?)` takes the optional `PlannedPin`; `callTool`
  accepts `PlannedMove | PlannedPin` (a pin has `patch`, a move does not), writes
  `done.announce(t)` to `#move-status` and puts `done.note` into `ui/update-model-context` (a
  move's note still carries the `request.order` sentence). A pin pressed while a call is in
  flight waits and is read again by sight on the plan that lands (`planPin` on the new trip), so
  a second press toggles the same sight back instead of resending a stale `mustSee` list. Focus
  stays on the toggle through `ui/focus.ts` (same accessible name and class).
- `frontend/src/ui/refused.ts`: `replanAsk` names a pin: `pin <sight> as a must-see`,
  `unpin <sight> as a must-see`; removing a pinned stop (both args in one patch) still asks
  `re-plan without <sight>`.
- `frontend/src/ui/model.ts`: `readModel` bounds the echoed `request.mustSee` to 12 entries
  (`trip.request.mustSee`), like the comparison's `mustSee`.
- `frontend/src/style.css` (shared base, built only by `ui/mustsee.ts` and `ui/reorder.ts`):
  `.stopctl` (flex column, `flex: none`, so the text column keeps its width at 320 px) and
  `.pin` (44 × 44 px on every screen, secondary-text token at full opacity, accent when pressed,
  disabled dimmed; `@media (forced-colors: active)` gives the pressed star a `Highlight` /
  `HighlightText` pair).
- Tests: new `frontend/test/pin.test.mjs` (16): pure mapping to `plan_trip` args and back from the
  real engine, cap at 12, removing a pinned stop, name-listed echoes, moved / dropped / missing
  announcements, and the DOM in every layout (one toggle per stop in `.stopctl`, name, state,
  chip, click patches, pressed/disabled states, constant name across the toggle).
  `frontend/test/view-qa.test.mjs` +1 (44): `.pin` is 44 px, takes the token, has the forced-colour
  pair, `.stopctl` exists. `frontend/test/refused.test.mjs` and
  `frontend/test/hostile-model.test.mjs`: new assertions (no new test cases).
  `frontend/test/live-off.test.mjs`: the DOM snapshot refreshed (the only change is the new
  `.stopctl` group around pin + ×, in every layout). `frontend/test/css-scope.test.mjs` allows the
  two new shared classes in `style.css`.
- E2E (`scripts/e2e-host.mjs`): a `must-see` step in Classic (pin sends `mustSee`, chip appears,
  `#move-status` names the stop, model context names the sight and `request.mustSee`; unpin sends
  `[]` and removes the chip) and Enter / Space pin and unpin in the keyboard flow of all three
  layouts (focus stays on the toggle, pressed flips, `#move-status` announces both). Also in the
  static web demo check (`scripts/web-demo-check.mjs`): pin and unpin through the in-page server.
- `scripts/web-demo/in-page-server.ts`: a request that carries a non-empty `mustSee` or `avoid`
  (`plan_trip`, `export_trip`, `compare_trips`, ...) now loads every data chunk before running
  (`looksUpSights()`), as `suggest_trip` already did. Found by the new web-demo pin step: the
  planner's sight resolution reads every city's sights, and in the static demo an unloaded city
  is a stand-in whose sights have no id, so `plan_trip` with `mustSee` failed there with a
  TypeError ("internal error") — a pre-existing bug in the demo, first reached from the view
  by the pin toggle.
- `scripts/layout-check.mjs`: measures `.pin` at 44 × 44 px with the reorder movers.
- Docs: `docs/UI.md` ("Pinning stops as must-see", the `replan(patch, done?)` contract, the stop
  controls and removed-pinned behaviour, the refused ask, the shared components list, the QA
  guards and the `ui-snapshot probe` sentence), README (the UI-talks-back bullet and the DeepSeek
  Harness paragraph), CHANGELOG, STATUS, CLAUDE.md.

## Merge with main

While this branch was in progress `r48/trip-export-import` was merged into `main` (`627dac2`:
`export_trip` format `json`, `import_trip`, 25 tools, 3 prompts, backend 728 tests, scripts 194).
The branch was committed first (`1feb172`, `15819cf`, `e6927c5`), then `git merge main` was run:
only `STATUS.md` conflicted (the same health rows edited by both rounds); it was resolved keeping
both rounds' entries with the merged numbers, and every file the other round owns
(`backend/src/server.ts`, `backend/src/engine/export.ts`, `tripfile.ts`, its tests, smoke and
examples) is untouched by this branch. All gates and browser checks below were then re-run on
the merged tree.

## Gates (merged tree, Node 20.19.4, macOS; scratch HOME/XDG under `~/.cache/vibe-r14/home-trip-r48`, heavy work through `sh ~/.cache/vibe-r13/heavy.sh trip ...`)

- `npm run typecheck`: exit 0 (backend + frontend).
- `npm run validate:data`: OK — 202 destinations, 2843 points of interest in 69 file(s), a
  phrasebook of 58 languages in 142 of 144 countries, 9 starter itineraries.
- `npm run build`: view `dist/index.html` 362,447 bytes = 362.45 kB (107.46 kB gzip); server
  `backend/dist/index.js` 544,323 bytes = 544.3 kB (150,139 bytes gzip -9; esbuild 531.6kb).
- `npm test`: backend **728/728**, UI **234/234** (217 + 16 `pin.test.mjs` + 1
  `view-qa.test.mjs`), scripts **194** (193 pass, 1 skipped: the SARIF schema is not
  downloaded), worker **5/5** — 1,161 tests, 0 fail.
- `npm run smoke`: SMOKE OK (25 tools, 3 prompts).
- `npm run examples`: EXAMPLES OK (25 tools' 31 tool-call blocks, 4 CLI blocks).
- `npm run web:build`: OK — `.web-demo` built (host.js 830.6 kB raw / 239.7 kB gzip of the 243 kB
  budget, dataset-index.js 29.5 kB gzip, view.html 103.6 kB gzip, 144 chunks; leak scan clean).
- Browser checks (mirror of the worktree under `~/.cache/vibe-r14/r48-trip-browser`, `scripts/`
  copied with the launch lines set to the cached Playwright Chromium 1259, under
  `lockf -t 600 /tmp/headless-browser.lock`, nothing in the repo changed for this):
  - `e2e`: E2E OK (all steps; new `must-see` step and Enter/Space pin+unpin in every layout).
  - `layout`: LAYOUT OK — 320 overflow cases (72 with the reorder switch on, 44 px targets
    including every `.pin`), 4 auto-pick cases.
  - `a11y`: A11Y OK — 80/80 ok lines, 0 violations.
  - `web:check`: `web demo OK` — 25 tools listed in the page, every earlier step, and the new
    `must-see` step: pin "Tsukiji Outer Market" -> "Pinned Tsukiji Outer Market as a must-see; it
    is on day 1 at 09:00." -> unpin -> "Unpinned Tsukiji Outer Market; it is no longer a
    must-see."; no outside requests, no CSP violations, no page errors; leak scan clean
    (host.js 240.8 kB gzip, view.html 104.4 kB gzip, first load 278.9 kB).

## Limits

- The toggle only pins and unpins sights that are already on the plan. Adding a sight that is not
  planned yet would need a list of the city's other sights in the trip result (the model can do it
  with `mustSee` or `collection`, `find_sight`).
- At the 12 must-see cap an unpinned stop's toggle is disabled with a title; there is no toast.
- The reorder switch is untouched (still off by default); the pin toggle is always on.
