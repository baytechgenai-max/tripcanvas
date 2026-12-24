# 2026-12-24: can I do this trip for $X? — `fit_budget` and what it takes to get there (branch `r37/trip-fit-budget`)

Round 37. `plan_trip` costs a trip and `budget_breakdown` shows where the money goes;
`suggest_trip` picks a destination for a budget. This round answers the next question —
"can I do Tokyo and Kyoto for $1,900, and if not what would it take?" — with a new read-only,
closed-world, text-only MCP tool `fit_budget`: the balanced (mid) plan total against a required
target for the whole group, the headroom when it fits, or the gap and up to five concrete changes
that close it, each costed by `planTrip` itself.

## What landed

- `backend/src/engine/fit.ts` (new):
  - `parseBudgetUSD(input)`: a positive finite number, or text such as `"2500"`, `"$2,500"` or
    `" 2,500 "` (leading `$`, commas and spaces stripped). Zero, negative, `NaN`, infinity, a
    word, an empty string or nothing is a `PlanError`: `budgetUSD must be a positive number of US
    dollars for the whole group, such as 2500 (got "abc").` / `Give budgetUSD: ...`.
  - `fitBudget(params, dests = allDestinations())`: takes the trip arguments of `plan_trip`
    (`destinations`, `days`, `travellers`/`travelers`, `pace`, `interests`, `mustSee`, `avoid`,
    `returnToStart`, `startDate`, `month`) plus `budgetUSD`. Plans at the balanced tier
    (`style: 'mid'`) with `planTrip` — no new math. The target is not passed to `plan_trip`, so
    the base plan carries no budget warning.
    - At or under the target: `fits: true`, `gap: 0`, `headroom = target - total`,
      `perPersonHeadroom`, and `options: []`. Equal to the target fits with zero headroom.
    - Over: `gap = total - target`, `perPersonGap`, `headroom: 0`, and up to
      `FIT_MAX_OPTIONS = 5` options, each `{ kind, label, changes, total, perPerson, saving,
      perPersonSaving, fits }`, in the order the brief lists:
      1. `budget-style`: the same cities and days at the `budget` tier (`planTrip` style
         `budget`).
      2. `budget-shorter`: the `budget` tier with one day fewer, dropped from the longest city
         that is still above its `minDays` (ties keep trip order); omitted when the trip is
         already at the sum of the cities' minimum days.
      3. `mid-shorter`: the balanced tier with days dropped from the longest city one at a time
         (same rule, never below any city's `minDays`), re-planned after each drop; each step is
         an option, stopping once a step fits or the minimums are reached.
      4. `mid-drop-sights`: the balanced tier with the most expensive optional paid sights
         (stops in the base plan with `costUSD > 0`, not `mustSee`) left out through `avoid`,
         one more each round in cost-descending order (ties by name, then id), until the total
         fits or none are left; the caller's own `avoid` is kept and the combined list stays
         within `MAX_AVOID = 24`. The text lists up to five sight names with their cost and "and
         N more". A `PlanError` from leaving out too much stops at the last option that worked.
    - Option (e) — the cheapest month among the cities' best months — is **omitted**: the
      dataset has no month-by-month prices (`dailyCostUSD` is one figure per tier per city and
      `best_months` scores climate only), so any difference would be invented. `FIT_NO_MONTH_COST`
      says so in `notes` when the trip is over budget.
    - Notes when over: the month note, plus `None of these options brings the trip within your
      $X budget; try fewer cities or a cheaper destination.` when none fits, or a "no standard
      change closes the gap" line when there are no options at all.
    - The option cap keeps room for (4): (1), (2), as many (3) steps as fit in the remaining
      slots, then (4) last.
  - `fitBudgetSummary(r)`: header (`Budget fit: $1,900 target for 6 days in Tokyo and Kyoto
    (2 travellers, balanced tier).`), the total line (`Total $2,067 — $167 over budget ($84 per
    person).` or `Total $2,067 — fits, $433 under budget ($217 per person).`; per-person figures
    only when there is more than one traveller, and `exactly on budget` at zero headroom), the
    options numbered with label, changes, total, saving (per person too), and whether it fits,
    the cost note, any notes and `DISCLAIMER`.
- `backend/src/types.ts`: `FitBudgetOption` and `FitBudgetResult`.
- `backend/src/server.ts`: `fit_budget` registered after `suggest_trip`, `readOnlyHint: true`,
  `openWorldHint: false`, no view. Input schema is `planInput` without `style`, `budgetUSD`,
  `optimizeRoute`, `travelMode`, `excludePois` and `order`, plus a required `budgetUSD`
  (`z.union([z.number(), short()])`, so zero, negative or `"abc"` reach the engine and come back
  as its clear `PlanError` text). `structuredContent` is the result plus `dataQuality`.
- Tests: `backend/test/trip-fit-budget.test.ts` (new, 15 tests) — registration and schema; fits
  case with headroom and per-person headroom; exact target; over-budget options ordered and each
  total equal to a `planTrip` call; no month option and the note; travellers 1, 2 and 4 with
  per-person figures and text; shorter trips never below the cities' minimums (6 days → 5,
  5 days → none, long trip capped at 5 with the sights option kept); none-fit and no-change
  notes; priciest-sights order, `mustSee` kept, caller's `avoid` kept, stops at the first sight
  that fits; `returnToStart`, `pace` and `avoid` reach `planTrip`; `parseBudgetUSD` and bad
  budgets; unknown city is the `plan_trip` `PlanError`; MCP text, structured keys and `isError`
  cases; deterministic output; option cap.
- Snapshots: `backend/test/snapshots/live-off.json` gained only the `fit_budget` tool (its
  description and input schema); every recorded answer is byte-identical.
- Scripts: `scripts/smoke.mjs` (tool list, annotations, an over-budget call, a zero-budget
  error, thirteen tools), `scripts/quickstart-check.mjs` and `scripts/web-demo-check.mjs` (tool
  lists; host.js budget 188 → 194 kB, first-load ceiling 220 → 226 kB at 219.2 kB),
  `scripts/check-examples.mjs` + `docs/EXAMPLES.md` (a 9-line `fit_budget` block).
- Docs: README (feature bullet, tools table row, paragraph after `suggest_trip`),
  `backend/README.md` (intro count and tools table, paragraph), `docs/ARCHITECTURE.md` (engine
  list, thirteen tools), `docs/EXAMPLES.md`, `CHANGELOG.md` (Tools), `CLAUDE.md` (engine list),
  `STATUS.md`, this log.

## Decisions

- Every total is a `planTrip` total: the base plan, the budget tier, the shorter day maps (as
  `{ query: cityId, days }` with `optimizeRoute: false` so the route order and days are exactly
  the ones chosen) and the avoid list all go through the existing engine. Nothing is prorated.
- The base plan is always balanced (`mid`), never picked from the target: "what does this trip
  cost at the normal tier, and what would it take?" The caller's `style` is not in the schema.
- Shorter days come from the longest city above its `minDays`, one at a time, ties by trip
  order. A trip already at the sum of the cities' minimum days offers no shorter option, so the
  tool never suggests cutting below what the data calls a sensible stay.
- "Optional" paid sights exclude `mustSee` stops (a required sight is not optional) and keep the
  caller's own `avoid`; only the first 24 avoid entries are ever sent. The list is taken from the
  base plan, so the option is bounded and deterministic; each round re-plans, so a sight replaced
  by another paid one is still counted in the total.
- Option (e) is omitted rather than estimated: no month-cost field exists in the dataset. The
  note states the reason so the absence is not read as "the month makes no difference".
- The option order follows the brief (budget style, budget style shorter, balanced shorter,
  drop sights), not saving; the cap keeps the drop-sights option, which is the only one that
  keeps every city and day.
- `budgetUSD` is required and accepts numeric text (`"$2,500"`) so a model that reads the
  number from the user's sentence still gets the engine's clear error for a bad value instead of
  a generic schema message.

## Gates (from `~/.cache/vibe-r13/r37-trip-fit-budget`, Node 24.22.0, at nice 19)

- `npm run typecheck`: backend and frontend `tsc --noEmit` clean.
- `node --import tsx --test backend/test/*.test.ts`: 517 tests, 517 pass, 0 fail (15 new in
  `trip-fit-budget.test.ts`).
- `node --import tsx --test frontend/test/*.test.mjs`: 143 pass, 0 fail.
- `node --test scripts/test/*.test.mjs`: 144 pass, 0 fail.
- `node --import tsx --test infra/cloudflare/test/*.test.mjs`: 5 pass, 0 fail.
- Built frontend + backend (view 340.37 kB, 102.95 kB gzip; backend bundle 359.6 kB), then
  `npm run examples`: all blocks ok, `EXAMPLES OK` (including the `fit_budget` block).
- `node scripts/smoke.mjs`: `SMOKE OK` (13 tools; fit_budget $2,067 vs $1,900 returned 4
  options, all 4 fit; zero budget `isError`).
- `node scripts/quickstart-check.mjs`: the README commands and tool list pass; its last step
  (`npm run web:check`) could not launch Google Chrome on this machine (the Chrome binary is
  absent), so `npm run web:build` and `node scripts/web-demo-check.mjs` were run directly with
  Playwright's bundled Chromium in the cache copy: web demo OK (host.js 181.6 kB of 194 kB gzip,
  first load 219.2 kB of the 226 kB ceiling, no leaks, no outside requests).
- `npm run web:build` and `npm run web:check` (Chromium): web demo OK.

## Not changed, on purpose

- No dataset change: 198 cities, 2783 sights and 145 rail links are unchanged; no month-cost
  field was invented.
- No CLI flag: the brief is the MCP tool.
- No view change: the tool is text only, and no existing API was renamed or removed.
