# 2026-12-24: where should I go? — `suggest_trip` from constraints (branch `r36/trip-suggest-trip`)

Round 36. `explore_destinations` ranks cities by month, interests and a daily cap, and
`best_months` ranks months for a city. This round answers the question people actually ask first —
"where should I go in April with $2,500 for a week?" — with a new read-only, closed-world,
text-only MCP tool `suggest_trip`: up to five destinations from the existing dataset, each with
the month fit, an estimated trip cost for the whole party at the balanced (mid) tier, budget fit,
top sights, one or two suggested cities and a short reason.

## What landed

- `backend/src/engine/suggest.ts` (new):
  - `parseMonth(input)`: a whole number 1-12, a month name or an unambiguous prefix of at least
    three letters (`October`, `oct`, `sept`, `10`). Anything else is a `PlanError` naming the bad
    text (`Unknown month "Foo". Give a month as a number from 1 to 12 or a name such as October
    (January to December).`).
  - `suggestTrip(params, dests = allDestinations())` validates `month` (required), `days` (1-21,
    default 7), `travellers` (1-6, default 2) and `budget` (positive, rounded; optional), and
    reads `region` (a continent/area such as Europe or Asia, a country name or alias such as
    Japan or UK; an interest word such as `beach` or `food` is read as an interest) and
    `interests` (a list or text, split and canonicalised like `explore_destinations`; only
    destinations matching at least one known interest are kept, unknown interests are reported
    in a note and ignored).
  - Scoring, stated in the description: monthly climate from `bestmonths.ts`'s `rawClimateScore`
    (0-10) plus 5 when the month is in `d.bestMonths` (2 when the month is next to one), 3 per
    matched destination tag or 1.5 per matched sight tag, and up to 2 for budget headroom
    (`min(2, headroom × 2)`), rounded to two decimals.
  - `estimatedCost`: the `mid`-tier total from `planTrip` for the suggested cities, the requested
    days and travellers. The suggested cities are the destination alone on trips under 4 days, or
    the destination plus the fastest rail neighbour from `railReach` (preferring one whose best
    months include the month, ties by hours then name) from 4 days when a train links one.
  - Budget: when given, destinations whose estimate exceeds it are filtered out and within-budget
    ones get the headroom bonus; if nothing fits, the cheapest five come back in cost order with
    `budgetFit: false`, the reason says how far over, and a note says nothing fits.
  - Ranking: score descending, then name (`localeCompare`); up to `SUGGEST_MAX_RESULTS = 5`.
    `structuredContent` destinations carry `id`, `name`, `country`, `region`, `score`,
    `bestMonth` (whether the month is among its best months), `bestMonths`, `estimatedCost`,
    `budgetFit` (`true`, `false`, or `null` without a budget), `sights` (up to 3 names, interest
    matches first), `cities` (one or two names) and `reason`.
  - `suggestTripSummary(r)`: a header (`Where to go in April for 7 days (2 travellers, mid tier,
    budget $2,500, region Japan):`), one numbered line per destination repeating the structured
    reason verbatim (`1. Hiroshima, Japan — score 12.77. April is among its best months.
    Estimated $2,162 for 7 days for 2 travellers at mid tier, within your $2,500 budget.
    Suggested cities: Hiroshima and Osaka. Top sights: ...`), the cost note, any notes and
    `DISCLAIMER`. No matches is a plain message, not an error.
- `backend/src/engine/search.ts`: `canonInterest` and `knownTags` exported so `suggest.ts` reuses
  the exact same interest vocabulary and synonyms instead of copying them (no behaviour change).
- `backend/src/types.ts`: `SuggestDestination` and `SuggestTripResult` types.
- `backend/src/server.ts`: `suggest_trip` registered after `nearby_sights`, `readOnlyHint: true`,
  `openWorldHint: false`, no view. The schema accepts `month` as number or string (so the engine
  gives the clear `isError` message for 13 or "Smarch"), `days`, `budget`, `travellers`, `region`
  and `interests` (list or text); `structuredContent` is the result plus `dataQuality`.
- Tests: `backend/test/trip-suggest-trip.test.ts` (new, 12 tests) — month parsing; tool
  registration and schema; month fit across January, April, July and October (every top
  destination has the month in its best months) and month changes the list; score gap for a
  best month and tie-by-name on synthetic cities; deterministic repeated calls and ordering;
  budget filters, headroom, over-budget fallback with note; days and travellers change the cost
  and the estimate equals `planTrip` at mid tier; region by continent, country and alias, and
  `region: "beach"` read as an interest; interests narrow and unknown interests are noted;
  one city under 4 days and two rail-linked cities from 4 days; every bad input is a `PlanError`;
  MCP text equals the summary of `structuredContent` and bad months come back as `isError`.
- Snapshots: `backend/test/snapshots/live-off.json` gained only the `suggest_trip` tool (its
  description and input schema); every recorded answer is byte-identical.
- Scripts: `scripts/smoke.mjs` (tool list, annotations, an April/Japan/budget call, an unknown
  month error, twelve tools), `scripts/quickstart-check.mjs` and `scripts/web-demo-check.mjs`
  (tool lists; host.js budget 182 → 188 kB and first-load ceiling 215 → 220 kB at 216.6 kB),
  `scripts/check-examples.mjs` + `docs/EXAMPLES.md` (a 7-line `suggest_trip` block).
- Docs: README (feature bullet, tools table row, paragraph after `best_months`), `backend/README.md`
  (intro count and tools table, paragraph), `docs/ARCHITECTURE.md` (engine list, twelve tools),
  `docs/EXAMPLES.md`, `CHANGELOG.md` (Server), `CLAUDE.md` (engine list), `STATUS.md`, this log.

## Decisions

- The balanced tier is `mid` (`SUGGEST_TIER`): the middle of the planner's budget/mid/luxury
  tiers. Costs come from `planTrip` itself, so the estimate includes the same stay, food, local
  transport, activities and inter-city travel as `plan_trip` for the suggested cities.
- Budget filters rather than only annotating: a caller who says "$1,500" wants options that fit.
  When nothing fits, returning the cheapest over-budget options with `budgetFit: false` and a
  note beats an empty list, and a tiny budget still answers usefully.
- Two cities from 4 days: a week in Japan is Tokyo and Kyoto, not Tokyo alone. The partner is
  chosen deterministically from the rail graph (in-season first, then fastest, then name) and the
  cost is for that city list. Shorter trips stay one city so the estimate is not split thin.
- `region` and `interests` are separate inputs, but `region` accepts an interest word: the brief's
  "region/interest text" examples mix both ("beach", "food", "Japan", "Europe"), so a word that
  names a region or country filters geographically and a known interest word filters by tag.
- Unknown interests are notes, not errors, matching `explore_destinations`; unknown regions and
  unknown months are errors, because the caller named a place/time that cannot be honoured.
- `budgetFit` is always present (`null` without a budget) so the structured shape is stable for
  a view; `bestMonth` is the boolean match, with `bestMonths` alongside it.
- No view: like `best_months`, `compare_trips`, `day_trips`, `find_sight` and `packing_list`,
  this is a text tool; `structuredContent` carries everything a view would need.

## Gates (from `~/.cache/vibe-r13/r36-trip-suggest-trip`, Node 24.22.0, at nice 19)

- `npm run typecheck`: backend and frontend `tsc --noEmit` clean.
- `node --import tsx --test backend/test/*.test.ts`: 502 tests, 502 pass, 0 fail (12 new in
  `trip-suggest-trip.test.ts`).
- `node --import tsx --test frontend/test/*.test.mjs`: 143 pass, 0 fail.
- `node --test scripts/test/*.test.mjs`: 144 pass, 0 fail.
- `node --import tsx --test infra/cloudflare/test/*.test.mjs`: 5 pass, 0 fail.
- Built frontend + backend (view 340.37 kB, 102.95 kB gzip; backend bundle 348.4 kB), then
  `npm run examples`: all blocks ok, `EXAMPLES OK` (including the `suggest_trip` block).
- `node scripts/smoke.mjs`: `SMOKE OK` (12 tools; suggest_trip April/Japan/$2,500 returned 5
  destinations, unknown month `isError`).
- `node scripts/quickstart-check.mjs`: 7 README commands and 4 checks passed.
- `npm run web:build` and `npm run web:check`: web demo OK (host.js 182.7 kB of 188 kB gzip,
  first load 216.6 kB of the 220 kB ceiling, no leaks, no outside requests).

## Not changed, on purpose

- No dataset change: 198 cities, 2783 sights and 145 rail links are unchanged; no new dataset
  fields.
- No CLI flag: the brief is the MCP tool.
- No view change: the tool is text only, and no existing API was renamed or removed.
