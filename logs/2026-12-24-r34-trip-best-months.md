# 2026-12-24: when should I go? — `best_months` (branch `r34/trip-best-months`)

Round 34. "When should I go to Tokyo, or Tokyo and Kyoto?" The dataset already carries monthly
climate for every city (`climate.avgHighC` and `climate.rainyDays`, 12 months), and the planner
reads it for best months and the season warning. This round ranks the months for a city or a trip
from those figures, with the score stated plainly and the numbers behind it shown.

## What landed

- `backend/src/engine/bestmonths.ts` (new):
  - `bestMonths(params, dests = allDestinations())` takes `cities` (1 to 6 names or ids, as a
    list or as text like "Tokyo and Kyoto", split like `destinations`) and optional `months` (1-12)
    and `days` (default 7). Each city is resolved with `resolveDestination`: ids, aliases, accents
    and small typos work, a small typo is noted (`Read "Kyotoo" as Kyoto.`), a country becomes its
    best-covered city and says so (as in `plan_trip`), a city listed twice is kept once, and more
    than 6 is cut to the first 6 with a note. An unknown city is a `PlanError` naming every
    unmatched item with close suggestions (`Not in the TripCanvas dataset yet: Atlantis. Did you
    mean: Athens, Lucerne, Tunis?`).
  - `rawClimateScore(avgHighC, rainyDays)` and `climateScore(...)`: start at 10, minus 0.5 per °C
    the average high is outside the comfortable 18-26°C band (inclusive; below 18 or above 26) and
    0.25 per rainy day, never below 0. `climateScore` rounds to one decimal. Constants
    `COMFORT_LOW_C = 18`, `COMFORT_HIGH_C = 26`, `TEMP_PENALTY_PER_C = 0.5`,
    `RAIN_PENALTY_PER_DAY = 0.25`; the same rule is in `SCORE_RULE`, printed in every answer.
  - For each month considered (all twelve, or the deduplicated `months` filter) every city is
    scored from its own `climate` arrays; the month's `score` is the mean of the unrounded
    per-city scores, rounded to one decimal. Months come back best first; equal scores stay in
    calendar order (so Tokyo's April 7.5 comes before November 7.5, and Tokyo + Kyoto's April 7.5
    before October 7.5). A month whose climate entry is missing or not a number is a `PlanError`
    naming the city and month. `days` is validated (1-60) and frames the text; it does not change
    the figures (rain risk per day is `rainyDays / 30` whatever the trip length).
  - `bestMonthsSummary(r, days)`: a header (`Best months for Tokyo and Kyoto, for a 7-day trip,
    best first:`), one numbered line per month (`1. November — Tokyo 17°C, 8 rainy days; Kyoto
    17°C, 7 rainy days; score 7.6/10`), the best month line (`Best month: November, score
    7.6/10.`), the scoring rule, the monthly-averages note and `DISCLAIMER`.
- `backend/src/server.ts`: `best_months` registered after `packing_list` with its own
  `bestMonthsInput` (`cities` as a list of 1-6 short strings or text, `months` 1-12 list, `days`
  1-60 int), `readOnlyHint: true`, `openWorldHint: false`, no view. `structuredContent` is
  `{ cities, months }` plus `dataQuality` (via `asStructured`).
- `backend/test/bestmonths.test.ts` (new, 11 tests): score boundaries and rounding; tool
  registration and schema; Tokyo's full 12-month ranking hand-checked from the dataset arrays
  (April 7.5 first, November 7.5 second, February 4.5 last) with every month's figures and score
  recomputed; `months` filter (deduped, order-free) and `days` framing; Tokyo + Kyoto averages
  (November 7.6 first, April 7.5 before October 7.5); Oslo, Bangkok and Dubai extremes; resolution
  (ids, aliases, text, typo, country, duplicate, more than 6); unknown cities (single and
  multiple) with close matches; schema and engine validation; missing climate data; exact
  `structuredContent` shape and dataset figures.
- Snapshots: `backend/test/snapshots/live-off.json` gained only the `best_months` tool in the
  tools list; every recorded answer is byte-identical. `frontend/test/snapshots/live-off-dom.json`
  is unchanged.
- Scripts: `scripts/smoke.mjs` (tool list, annotations, a Tokyo + Kyoto call, an unknown-city
  error, nine tools), `scripts/quickstart-check.mjs` and `scripts/web-demo-check.mjs` (tool
  lists; the first-load ceiling stays 215 kB at 211.5 kB, host.js 173.9 kB of 175),
  `scripts/check-examples.mjs` and `docs/EXAMPLES.md` (a `best_months` example, 8 lines checked).
- Docs: README (feature bullet, tools table row, paragraph after `packing_list`),
  `backend/README.md` (intro count and tools table), `docs/ARCHITECTURE.md` (engine list, nine
  tools), `docs/EXAMPLES.md`, `CHANGELOG.md` (Server), `STATUS.md`, this log.

## Decisions

- Score: one straight line, no hidden weights — 10 minus 0.5 per °C outside 18-26°C and 0.25 per
  rainy day, floor 0. Hand-checks: Tokyo April 19°C / 10 rainy days = 7.5; November 17°C / 8 =
  7.5; Dubai January 24°C / 2 = 9.5; Oslo January 0°C / 12 = 0; Bangkok April 35°C / 7 = 3.8.
- Several cities: each city is scored on its own (unrounded) and the trip's score is the mean,
  rounded once at the end, so one city's comfortable month cannot hide another's extreme one.
  Ties are broken by calendar order, which keeps the ranking deterministic and puts April before
  November for Tokyo.
- `days` is the trip length the answer is framed for (default 7), validated 1-60; the climate
  figures are monthly averages, so they do not change with trip length, and no per-trip rainy-day
  count is invented.
- No `kind` field: the brief's `structuredContent` shape is exactly `{ cities, months }` plus
  `dataQuality`.

## Gates (from `~/.cache/vibe-r13/r34-trip-best-months`, Node 24.22.0, at nice 19)

- `npm run typecheck`: backend and frontend `tsc --noEmit` clean.
- `node --import tsx --test backend/test/*.test.ts`: 456 tests, 456 pass, 0 fail (11 in
  `bestmonths.test.ts`).
- `node --import tsx --test frontend/test/*.test.mjs`: 143 pass, 0 fail.
- `node --test scripts/test/*.test.mjs`: 144 pass, 0 fail.
- `node --import tsx --test infra/cloudflare/test/*.test.mjs`: 5 pass, 0 fail.
- Built frontend + backend (view 340.24 kB, 102.88 kB gzip; backend bundle 322.1 kB), then
  `npm run examples`: all blocks ok, `EXAMPLES OK`.
- `node scripts/smoke.mjs`: `SMOKE OK`.
- `npm run web:build` and `npm run web:check`: web demo OK (host.js 173.9 kB gzip, first load
  211.5 kB of the 215 kB ceiling, no leaks, no outside requests).

## Not changed, on purpose

- No view change: `best_months` is text only, like `compare_trips`, `day_trips`, `find_sight` and
  `packing_list`.
- No CLI flag: the brief is the MCP tool.
- No dataset change: 198 cities, 2783 sights and 145 rail links are unchanged; every city has all
  12 climate months, and the missing-climate error is exercised with injected destinations.
