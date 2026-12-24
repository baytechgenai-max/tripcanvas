# 2026-12-24: suggest_trip results as destination cards you can plan from (branch `r37/trip-suggest-view`)

Round 37. Round 36 added the `suggest_trip` tool ("where should I go?") as text only. This round
makes its results visible in the view: a card per suggestion, pinned on the globe, with a
**Plan this trip** button that calls `plan_trip` for that destination with the same days, party,
month, interests and budget.

## What landed

- `backend/src/types.ts`, `backend/src/engine/suggest.ts`: `SuggestDestination` gains `lat` and
  `lon` (the destination's own coordinates), additive; the text summary is unchanged.
- `backend/src/server.ts`: `suggest_trip` is registered with `registerAppTool` and
  `_meta: { ui: { resourceUri: VIEW_URI } }`, so hosts open the view for it. The plain-text
  summary still comes back for hosts without MCP Apps.
- `backend/test/trip-suggest-trip.test.ts`: asserts the view pointer and that each suggestion
  carries its city's coordinates. `backend/test/live-off.test.ts` comment updated; the live-off
  snapshot gained only the `suggest_trip` `_meta` block (no recorded answer changed).
- `frontend/src/ui/types.ts`: `ViewModel` gains `{ kind: 'suggest'; suggest: SuggestTripResult }`.
- `frontend/src/ui/model.ts`: `readModel` accepts `kind: 'suggest'` and checks the shape the
  layouts read, within the server's limits: query (`month`, `monthName`, `days`, `travellers`,
  optional `budget` and `region`, `interests`), up to 5 destinations (`id`, `name`, `country`,
  `region`, `score`, `bestMonth`, `bestMonths`, `estimatedCost`, `budgetFit` boolean or null,
  up to 3 `sights`, up to 2 `cities`, `reason`, `lat`, `lon`), optional notes (up to 10). A
  malformed suggest payload is named (`{ error: 'suggest.destinations[0].estimatedCost' }`) and
  not rendered; a result of another kind is ignored.
- `frontend/src/ui/suggest.ts` (new): `suggestSubtitle` ("7 days · 2 travellers · mid-tier cost ·
  budget $2,500 · food"), `suggestPlanArgs` (`{ destinations: [id], days, travellers, month,
  interests, style: 'mid' }` plus `budgetUSD` when the suggest call had a budget),
  `budgetFitText` ("Within budget" / "Over budget" / undefined) and `sightsLine` ("Top sights: ...").
- `frontend/src/themes/classic.ts`, `timeline.ts`, `compact.ts`: each layout renders a suggest
  result the way it renders explore cards: `h1` "Where to go in <Month>", the subtitle, the layout
  picker, notes as `ul.warn`, and one `section.day` (Compact: `cp-card`) per destination with
  `id="s-<id>"` and `showOnGlobe(actions, lat, lon)`. The card shows `<City>, <Country>`, a
  `.chips` group with the estimated cost (`$X`) and — when a budget was given — a
  `Within budget` (`.chip.good`) or `Over budget` (`.chip.bad`) chip, the reason, the top sights
  and `button.cta` "Plan this trip" (`aria-label="Plan this trip: N days in <City>"`), which calls
  `actions.plan(suggestPlanArgs(s, d))`. With no destinations there are no cards; the server's
  note explains why.
- `frontend/src/themes/*.css`: `.chip.bad` (the existing `--bad` / `--bad-ink` tokens, already
  AA-checked in `tokens.test.mjs`) and `.chips` (a non-wrapping row of chips beside the heading),
  scoped per theme.
- `frontend/src/main.ts`: `paint()` handles `kind: 'suggest'` (pins the destinations on the
  globe, scrolls to `s-<id>`, names the city on N / P); `cityOf()` reads suggest destinations as
  well as explore results, so a refused plan from a suggest card says `plan 7 days in <City>` in
  `refusedText`; the comment on `render` names the three result kinds. The model context is
  updated when the planned trip lands, the same path explore cards use. A host showing a suggest
  result goes through the existing `ontoolresult` -> `render` path.
- `scripts/web-demo/page.mjs`: a `#suggest` button ("Suggest a trip") that calls `suggest_trip`
  with the form's month (from the start date, or the current month), days, travellers, budget and
  interests. `scripts/web-demo/in-page-server.ts`: `suggest_trip` loads the whole dataset before
  it runs (it scores every candidate and reads each one's top sights, so the chunks are needed).
- `scripts/web-demo-check.mjs`: the Suggest step: the cards render (heading, reason, cost,
  budget fit, top sights, button), a refused call shows the refusal toast with `plan 7 days in
  <City>` and leaves the list on screen, then the real click plans that destination with the
  suggest call's days, travellers, month, interests, `style: 'mid'` and `budgetUSD`, and updates
  the model context. No budget raise was needed (host.js 179.1 kB of 188, first load 216.6 kB of
  220, view.html 100.8 kB of 115, index.html 4.1 kB of 6).
- `scripts/preview.mjs`: a `suggest` sample (April, 7 days, 2 travellers, $2,500, food).
  `scripts/layout-check.mjs` and `scripts/a11y-check.mjs` cover it as a sixth fixture.
- `scripts/smoke.mjs`: `suggest_trip` must point at the view. `scripts/app-check.calls.json`: a
  `suggest_trip` call, so `npm run check:app` draws its result too.
- Tests: `frontend/test/suggest.test.mjs` (new, 14 tests): real results pass the gate; no budget
  gives `budgetFit: null`; non-suggest payloads are ignored and malformed ones named (including
  oversized); subtitle and plan arguments; in every layout the cards show name, country, reason,
  cost, budget fit and top sights, turn the globe on hover and focus, and the plan button sends
  exactly the expected arguments; over-budget chips and notes; no budget has no fit chip; an
  empty result shows its note with no cards; a refused call asks for the trip in words.
  `frontend/test/hostile-model.test.mjs`: real suggest results pass the gate, and the seeded
  mutation and markup-poison tests now run on suggest results too.
- Docs: README (Ask where to go bullet, tools table UI column, `suggest_trip` paragraph, view
  size), backend/README, docs/ARCHITECTURE, docs/UI (contract, refusal wording, Suggest view DOM
  contract, preview samples), CHANGELOG, STATUS, this log.

## Decisions

- `style: 'mid'` on the plan button: the suggestion's `estimatedCost` is the mid-tier
  `plan_trip` total. Without `style`, passing `budgetUSD` would let the planner pick a tier from
  the budget, so the planned trip could be a different tier from the one the card quoted.
- `travellers` (not `travelers`) is sent, the spelling the suggest call and the newer
  `plan_trip` argument use; the planner echoes it into the trip request as before.
- `lat` / `lon` were added to the suggest destinations rather than looking coordinates up in the
  view: the view has no dataset, and the explore cards already carry coordinates for the globe.
  It is additive and does not touch the text summary.
- The plan button's visible text is "Plan this trip" and its accessible name is "Plan this trip:
  N days in <City>", so the visible text stays inside the accessible name (WCAG 2.5.3) while
  screen readers and the refusal wording still name the trip.
- An over-budget chip uses the existing `--bad` / `--bad-ink` tokens (`.chip.bad`), checked AA
  in light and dark by `tokens.test.mjs` and scanned by axe in the preview pages.
- No backend engine logic changed: the scoring, ranking and cost estimates are round 36's.

## Gates (from `~/.cache/vibe-r13/r37-trip-suggest-view`, Node 24.22.0, nice 19)

- `npm run typecheck`: backend and frontend `tsc --noEmit` clean.
- `npm run build`: view 345.66 kB (103.73 kB gzip), backend bundle 348.5 kB.
- `npm test`: backend 502 pass (0 fail); frontend 157 pass (0 fail; 14 new in
  `suggest.test.mjs`); scripts 144 pass (0 fail); worker 5 pass (0 fail).
- `npm run smoke`: `SMOKE OK` (twelve tools; `suggest_trip` points at the view).
- `npm run examples`: `EXAMPLES OK` (text output unchanged).
- `npm run preview`, `npm run layout`: `LAYOUT OK: 224 overflow cases (72 with the reorder
  switch on, 44 px targets), 4 auto-pick cases` (six fixtures including `suggest`).
- `npm run a11y`: `A11Y OK` (suggest in all three layouts, light and dark: no violations).
- `npm run check:app`: 26 passed, 0 warnings, 0 failed; `suggest_trip` answered in 653 ms and the
  view drew its result in 42 ms.
- `npm run e2e`: `E2E OK`.
- `npm run web:build` and `npm run web:check`: web demo OK (host.js 179.1 kB of 188, first load
  216.6 kB of 220; no leaks, no outside requests, no CSP violations, no page errors); suggest step:
  5 cards, refused plan keeps the list and asks in words, real plan opens "7 days in Lima".
- Local note: Chrome's `/Applications/Google Chrome.app` binary was empty on this machine, so the
  browser checks were run from the cache copy with Playwright's cached Chromium-1259 via
  `executablePath` (the committed scripts still launch `channel: 'chrome'`, as in CI).

## Not changed, on purpose

- No dataset change (198 cities, 2783 sights, 145 rail links); no engine scoring change.
- No CLI flag: `suggest_trip` is an MCP tool; the terminal CLI is unchanged.
- No e2e-host step: the browser flow for suggest is exercised by `web:check` (cards, refusal,
  plan); the existing e2e steps cover plan/explore and stay green.
