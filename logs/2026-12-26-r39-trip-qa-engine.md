# 2026-12-26: QA hardening of the planning engine (branch `r39/trip-qa-engine`)

Round 39. An adversarial audit of the planning engine — `plan` (`backend/src/engine/planner.ts`),
`budget_breakdown` (`budget.ts`), `fit_budget` (`fit.ts`), `check_trip` (`checks.ts`),
`optimize_order` (`order.ts`), `compare_trips` (`compare.ts`), `collection` (`collection.ts`), and
the name resolver they share (`search.ts`) — on odd inputs: empty arrays, 0 days, 1 traveller,
huge budgets, unknown ids, NaN, negative numbers, duplicates, inconsistent rounding, malformed
types and extreme dates. Six real defects were found and fixed, each with a regression test that
fails on the round-38 code; the rest of the sweep was clean. No data file, tool schema, tool
count or output example changed.

## What was wrong and what changed

1. **A city written with its country became two cities** (all tools that read places). `splitList`
   split free text on every comma before `resolveDestination` could read a "City, Country" pair:
   - `plan_trip` `destinations: "Tokyo, Japan"` planned **Tokyo and Kyoto** (with "Japan is a
     country, so the plan uses Kyoto"); `"Florence, Italy"` added Rome; `"New York, USA"` added
     San Francisco; `"London, UK"` added Edinburgh; `"Kyoto, Japan and Osaka, Japan"` planned four
     cities.
   - `"Washington, D.C."` and `"Port of Spain, Trinidad and Tobago"` failed with
     `Not in the TripCanvas dataset yet: D.C.` / `Tobago` (the commas, and "and" inside Trinidad
     and Tobago, split the name).
   - `optimize_order` and `collection` had the same splitter on free text; `optimize_order` also
     split each **list item**, so `["Washington, D.C.", "New York"]` failed on "D.C.".
   - `"Chicago, Illinois"` (a comma-bearing city alias) could not be reassembled inside a list.
   Fix: `search.ts` gains `splitPlaces(text, dests)`: a piece that names one place stays whole;
   strong separators (`and`, `&`, `;`, `+`) split, except a country name containing "and"
   (`Trinidad and Tobago`, `Bosnia and Herzegovina`); commas split, except a "City, Country" or
   "City, Region" run that resolves to one city (indexed by country suffixes and comma tails so
   nonsense text never reaches the full resolver: 900 chars of "x, x, …" 1,960 → 3.7 ms).
   `resolveDestination` now accepts a country code or everyday alias after a city (`"New York,
   USA"`, `"London, UK"`, `"Port of Spain, Trinidad and Tobago"`, `"Santiago, Chile"`) and a small
   typo with the country (`"Barcelna, Spain"` → Barcelona, `"Londn, England"` → London) while
   unknown places in a known country still never swap (`"Sapporo, Japan"`, `"Bologna, Italy"`,
   `"Paris, Texas"`, `"Manchester, UK"`, `"Little Italy"`, `"New England"`). `planner.ts`,
   `order.ts`, `collection.ts` and `bestmonths.ts` use `splitPlaces` for free text; list items
   are never split. Country-on-its-own behaviour is unchanged (`"two weeks in Italy"` tours,
   `"Japan and Tokyo"` adds a city, `"Tokyo, Kyoto and Osaka"` is three).
2. **`optimize_order` refused lists with repeats** — the 8-city limit was checked on the raw list,
   so nine copies of Lisbon said "Too many cities … got 9" (not "At least 2 different cities")
   and nine entries with one repeat (eight different cities) were refused. The limit now counts
   different cities after resolution (raw lists over 64 are still stopped at once); nine
   different cities still say `Too many cities … got 9.`
3. **`fit_budget` offered a "leave out the priciest sights" option that cost more.** Leaving a
   planned sight out through `avoid` lets a lower-ranked but pricier sight take its place, so the
   last tried step could be worse than the balanced plan: in a scan of all 198 cities × 3 paces ×
   3 party sizes (1,782 fits), **108** `mid-drop-sights` options had a negative saving and 15 a
   zero saving (Antigua Guatemala relaxed, 1 traveller: base $289, option $318; Interlaken
   relaxed, 2 travellers: $2,170 → $2,348; Belize City balanced: $1,534 → $1,688). Now the first
   step that fits the target is taken, else the cheapest step tried, and the option is offered
   only when its total is strictly below the balanced total (after: 0 negative, 0 zero across
   7,722 options in the same scan; the total is always a `planTrip` total).
4. **Wrong-typed engine input threw a `TypeError` instead of a `PlanError`** (direct engine calls;
   the MCP schemas reject these first): `pace: 'bogus'` (crashed in `groupDays`), `style: 'free'`
   (crashed on `costed[tier].total`), `destinations: [null]`, `destinations: [{ query: 42 }]`,
   `interests: 42`, `interests: [42]`, `startDate: 12345` (`.trim`), and `compareTrips` with a bad
   style on one side (now a `CompareError` naming the side). Blank or malformed destination items
   (`""`, `"  "`, `{ query: 42 }`) used to give `Not in the TripCanvas dataset yet: .` and are now
   dropped (`Give at least one destination.` when nothing is left).
5. **`startDate` years 0–99 silently became 1900–1999**: `"0050-06-15"` was planned as 15 June
   1950 and `"0000-01-01"` as 1 January 1900 (`Date.UTC` maps 0–99 to 1900–1999). `parseDate` now
   checks `getUTCFullYear()` and requires a year ≥ 1; such dates are treated as not given (as for
   other invalid dates), and `checks.ts` `weekdayOf` checks the year too so `check_trip` no longer
   reads `"0050-06-15"` as a Thursday (the year-50 date was a Wednesday).
6. **A trip whose last day passed 9999 got a malformed `endDate`**: `startDate: "9999-12-31"`,
   60 days gave `endDate: "+010000-02"` (from `toISOString().slice(0, 10)`). The trip is now
   planned undated (and so is the echoed request); `"9999-12-30"` + 2 days still ends `"9999-12-31"`,
   and `"9998-12-31"` + 60 days ends `"9999-02-28"`.

## What the sweep checked and found clean

- **Single-city invariants**, 990 plans (all 198 cities × 5 day/pace/party combos): day numbering,
  `HH:MM` times with start < end, no duplicate sight, budget breakdown sum = total, `byCity` sum
  = total, `perPerson` and `perPersonPerDay`, `alternatives[tier]` = the plan at that tier, 1-day
  and 60-day limits, re-plan from the echoed request gives the same stops.
- **Multi-city invariants**, 120 seeded random trips (1–5 cities, days, travellers, pace, dates,
  returnToStart, train mode, style, budgetUSD): requested days honoured (except explicit
  per-city days), travel on each city's first day, return leg on the last day, no repeats,
  alternatives equal `planTrip` at each tier, `budgetUSD` tier pick (luxury → mid → budget, else
  budget), limit (≥ $1), delta, fits and the over-budget warning.
- **Rounding**: 4,000 random multi-city/tier/party plans — `byCity` sum never differed from
  `total`; breakdown percentages sum to 100 ± 0.6; `fit_budget` option `perPerson`,
  `perPersonSaving`; `compare_trips` differences; `optimize_order` leg sums.
- **`check_trip`**: closed-sight vs the planner's own closure warnings (80 cities × 7 weekdays),
  too-packed / early-start / late-end / travel-heavy / empty-day recomputed from the plan (400
  trips; 10 h exactly is not flagged), must-see-unplaced found in 7 trips and all reported; issue
  order and counts agree with the text.
- **`optimize_order`**: 400 random 2–5 city cases against independent brute force (round trip and
  fixed start included): best order equals the exact minimum over every permutation, ties go to
  the alphabetically first order (804 tied orders seen), legs, costs, savings and input order
  agree. 8-city exact search runs in ~0.3 s.
- **`compare_trips`**: 120 seeded pairs against `planTrip` (titles, days, tiers, legs, modes,
  sights, must-see, first-city climate/travel month, all differences A − B, five winners, text
  has no NaN/undefined), and `CompareError` side naming for both sides.
- **`collection`**: 300 random filter combinations against the raw dataset (category, interest,
  free, limit, unique ids, must-see flag, price presence, ranking, total vs count, text) and
  per-city museum/free counts.
- **Odd inputs that were already handled correctly**: `days: 0` / negative (clamped to 1 with a
  warning, per-city too), `travellers` 0 / negative / 1.5 / 99 / Infinity (clamped with warning),
  1 traveller (per-person = total, no per-person text), `budgetUSD` 0 / negative / NaN / 0.4
  (ignored or raised to $1), huge budgets 1e21 / 1e308 (fit, clean text), `month` 0 / 13 / NaN /
  12.49 (ignored or rounded), invalid dates (`2026-02-30`, `2026-13-01`), unknown ids in
  `excludePois` (dropped), unknown cities (PlanError with suggestions), `mustSee`/`avoid` empty
  or blank (ignored), `limit` 0 / 51 / 1.5 / NaN, `free` non-boolean, invalid `tier`, invalid
  `parseBudgetUSD` strings, 8-city order search, 12 cities × 60 days.

## Tests and gates

- New tests: `backend/test/trip-qa-hardening.test.ts` (7 tests) and
  `backend/test/trip-qa-fit.test.ts` (1 test). All 8 fail on the round-38 code (checked against a
  clean `git archive HEAD` copy: 0/8 pass) and pass on this branch (8/8).
- `npm test -w backend`: **575 tests, 575 pass, 0 fail** (24.4 s; includes the 8 new tests).
- `npm run typecheck` (backend + frontend): clean, RC 0. `npm run build`: view
  `dist/index.html` 357.41 kB (106.13 kB gzip), backend built, RC 0. `npm run smoke`: RC 0
  (stdio + HTTP, hostile input, 16 tools, resource 349 kB). `npm run examples`: RC 0.
  `npm run validate:data`: OK, 198 destinations, 2,783 points of interest in 65 files.
  `npm run test:scripts`: 144/144 pass. `node --test scripts/test/docs-counts.test.mjs`: 7/7.
- Run from a cache copy (`~/.cache/vibe-r13/r39-trip-qa-engine/repo`, node_modules linked to the
  main checkout), with the heavy steps through `sh ~/.cache/vibe-r13/heavy.sh trip`.
