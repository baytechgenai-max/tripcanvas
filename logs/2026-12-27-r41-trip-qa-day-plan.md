# 2026-12-27: adversarial QA of `day_plan` (branch `r41/trip-qa-day-plan`)

Round 41. A hostile-input audit of the round-40 tool `day_plan`
(`backend/src/engine/dayplan.ts`, `backend/src/server.ts`) through the engine and over MCP (an
in-memory client): day 0 / negative / non-integer / `NaN` / `Infinity` / 60 and 61 / past the last
day; unknown, blank, country, comma-, `and`-, slash-, hyphen- and `+`-joined cities; `date` and
`startDate` at month, year, leap-day, DST and 9999 edges and in the past; options that disagree
(`city` + `destinations`, `days`/`day` with `city`, `date` with `destinations`, `date` +
`startDate`); trips of 12 cities and 60 days; every `plan_trip` option passed together with
`day` or `city`; must-see sights, `avoid`, `excludePois`, custom `order`, `returnToStart`, train
arrivals and day trips; and a sweep of every city × 7 weekdays × 3 paces (4,242 city-days) for
clock, leg, meal, closure, replacement and text-vs-`structuredContent` invariants. The sweep found
four defects and one misleading note; all are fixed with failing-first tests. No planner, data,
view or tool-count change (22 tools).

## What was wrong and what changed

1. **Meal slots disagreed with the clock and could start before you arrive.** The lunch gap and
   the dinner hour before an evening stop used the raw planner hour and printed it with
   `fmtTime`, which rounds to the **nearest** 5 minutes, while `minutes` was computed from the raw
   hour: Amsterdam's dinner was `17:20-18:00` with `minutes: 38` (raw 17:22, rounded down to start
   before the transit from Anne Frank House arrived), and the same in Miami (17:05-18:00, 56),
   Riyadh (17:15-18:00, 44) and Washington, D.C. (17:25-18:00, 34). Lunch was 841 cases in the
   city × pace × weekday sweep: Addis Ababa relaxed's `Lunch 12:15-13:15` started two minutes
   before the 17-minute transit from Merkato (12:00 → 12:17) had arrived. `timeDayDetailed` now
   snaps both starts **up** to the 5-minute grid (`snapUp(max(ready, from))`) and checks the
   30-minute dinner minimum after snapping: Amsterdam dinner is `17:25-18:00` / 35, Addis lunch
   `12:20-13:20` with the museum still at 13:20 (the planner's own stop time; `snapUp(m + 1 h) =
   snapUp(m) + 1 h`, and the `timeDayDetailed` = `timeDay` test still holds on every city).
2. **Sights the planner drops past midnight were silently missing.** `planTrip`'s `timeDay`
   drops a sight that would run past midnight and reports it only in `trip.warnings`; the day it
   returns holds only the stops that fit, so `day_plan` showed nothing under `dropped` and the
   text never mentioned it. Cusco, one packed day: the planner leaves out Plaza de Armas and
   Cusco Cathedral, `day_plan` listed only Machu Picchu with `dropped: []`. In a
   city × days × pace × mustSee sweep 1,143 planner midnight drops were missing (Abidjan with
   Assinie as must-see drops La Pyramide and the Henri Konan Bédié Bridge on day 1, and drops the
   must-see Assinie itself on day 3). `day_plan` now reads the planner's day drop warnings back
   into `dropped` (reason `time`, the same message as its own midnight drops, `mustSee: true` and
   `(must-see)` in the text when one was asked for — the day-plan text line for `time` drops now
   carries the marker like the `closed` line does), and excludes those sights from the
   replacement pool. 1,143 of 1,143 are now named.
3. **A `city` that named several places silently planned one of them.** `city: "Rome, Florence"`,
   `"Rome and Florence"`, `"Rome; Florence"`, `"Rome/Florence"`, `"Rome-Florence"`, `"Rome Italy
   Florence"`, `"Rome, Florence, Venice"`, `"Italy and Spain"` and `"a week in tokyo and kyoto"`
   resolved through `resolveDestination`'s whole-word match to the longest key (Florence, Rome,
   …) with no error — while the same text in `destinations` is a trip. `day_plan` now refuses a
   `city` that names two or more destinations:
   `city plans one city, but that names 2: Rome, Florence. Give one city, or use destinations with
   days and day for a day of a planned trip.` (`namedCities` uses `splitPlaces` plus, when the
   text only matched via `contains`/`prefix`, whole-word keys; `keysOf` is exported from
   `search.ts`). Single cities with a country, region, state or filler still resolve: `Rome,
   Italy`, `New York, NY`, `Washington, D.C.`, `Port of Spain, Trinidad and Tobago`, `Saint
   Vincent and the Grenadines`, `Florence, Tuscany`, `A week in Rome`, `Italy`.
4. **A day trip's leave-by note was printed twice.** `notes.unshift(dayTrip note)` plus an
   explicit `if (r.dayTrip) lines.push(r.dayTrip.note)` plus `notes` at the end of the text meant
   every day-trip day printed the same line above the timeline and again at the bottom (58
   city-days across a week; 8 cities by default: Beijing, Belize City, Cairns, Koror, Mumbai,
   Naples, San Salvador, Yogyakarta). The text now filters the day-trip note out of the tail
   notes; `structuredContent.notes[0]` still carries it (the round-40 contract the test pins).
5. **A real `startDate` past 9999 was called a bad date.** `startDate: "9999-12-30"` for 4 days
   leaves the trip undated in `planTrip` (its dates would pass 9999-12-31), and the note said
   `startDate must be a real date as YYYY-MM-DD`. It now says `No date could be applied: a 4-day
   trip from 9999-12-30 would run past 31 December 9999, so closing days were not checked.` A
   start date that is not a real date keeps the old note; `9999-12-28` for 4 days still dates
   day 2 as 9999-12-29.
6. **Docs.** `types.ts`'s `walkKm` comment claimed legs from 1.2 km are transit only, while the
   value is the planner's (every leg under 2.5 km counts, including the 1.2-2.5 km legs the day
   plan shows as transit; Rome day 2's "3.2 km walked" includes a 1.62 km transit leg) — the
   comment now says so, the value is unchanged to keep the day equal to `plan_trip`'s. README,
   backend/README and the `day_plan` tool description now mention the 5-minute meal clock, the
   planner's midnight drops and the multi-place `city` error; `docs/EXAMPLES.md`'s Rome day 2
   block has `Lunch 12:40-13:40` (was 12:35-13:35); `scripts/smoke.mjs` checks the same;
   `backend/test/snapshots/live-off.json` refreshed (only the `day_plan` description changed).

## Checked and left as is

- `day` 0 / -1 / 1.5 / "2" / 61 and `days` 0 / 1.5 / 61 are refused by the schema (`Input
  validation error`); engine-side `day` 0 / -1 / NaN / Infinity / 1.5 and a day past the trip are
  clear `PlanError`s; 61 with a 60-day trip is `day 61 is not in this trip: it has 60 days (day
  must be 1 to 60).`; 12 cities × 60 days answers in about 5 ms (one call) and day 60 is Tokyo's
  day trip.
- Unknown city (`Atlantis`) keeps `plan_trip`'s error and suggestions; a country in `city`
  (`Italy`) resolves to its best-covered city (Rome), as `walking_tour` and `nearby_sights` do.
- Dates: 2027-02-29 / 2027-13-40 / `next monday` / `2027-05-03T00:00` are errors; 2028-02-29,
  2027-12-31 → 2028-01-01, US and EU DST days (2027-03-14, 2027-03-28, 2027-10-31) and 0999 /
  9999 dates read weekdays in UTC; a past date (1999-05-03) is a normal dated day (no clock is
  read anywhere in the engine).
- `city` + `days`, `city` + `day` ≠ 1, `date` + `destinations`, `date` and `startDate` differing,
  both/neither of `city` and `destinations`, blank `city`, `mustSee` + `avoid` on the same sight
  and unknown `mustSee`/`avoid` are clear errors; `city` + `mustSee` elsewhere gives `totalDays:
  2` and still plans day 1 of the named city (as `DayPlanResult.totalDays` documents).
- `plan_trip` options passed together (avoid, excludePois, mustSee, order, optimizeRoute,
  returnToStart, travelMode train, month/interests/travellers/travelers/style/budgetUSD, a
  country, per-city days) agree with the trip `planTrip` builds on every undropped day; a city
  day ignores tier, party size and month.
- Left as the planner's own behaviour (not `day_plan`-specific): two sights at the same
  coordinates give a 0 km, 1 min walk leg that arrives in the same minute (Castries, Granada, La
  Paz); a day can exceed `PACE.hours` when the planner's own trim does (Athens balanced 8 h).
- Surprise warnings from `planTrip` that change the trip rather than the day (route reorder, a
  city added for a must-see, a city left out by `avoid`) are not copied into `notes`; the header
  still names the day's real city and day.

## Tests and gates

- New failing-first tests in `backend/test/trip-day-plan.test.ts` (7; 22 in the file): meal
  slots on the clock across 4,242 city-days with the exact Amsterdam/Miami/Riyadh/D.C./Addis cases
  and the 30-minute dinner threshold after snapping; planner midnight drops (Cusco packed,
  Abidjan days 2 + must-see day 1, Abidjan days 1 + two must-sees day 3, and over MCP);
  multi-place `city` errors and single-city controls (engine and MCP); the day-trip note printed
  once in all 8 day-trip cities and other notes once; month/year/leap/DST/past/extreme-year
  dates and the 9999 note; the 12-city 60-day trip and its limits; and `plan_trip` option
  agreement with `planTrip` plus city-day option controls. The Rome day 2 test's lunch line moved
  to 12:40-13:40.
- `npm test -w backend`: 677/677 pass (7 new).
- `npm run typecheck`: clean (backend and frontend).
- `npm run build && npm run smoke`: SMOKE OK (22 tools, stdio + HTTP). `npm run examples`:
  EXAMPLES OK. `npm run validate:data`: OK (202 destinations, 2843 sights, phrasebook 58
  languages in 142 of 144 countries). `npm run test:scripts`: 189/189 (run with the worktree's
  root `node_modules` symlinked to the repo's).
- Re-sweeps after the fixes: 0 meal mismatches and 0 breaks starting before arrival (was 841 +
  27), 1,143/1,143 planner drops named, 0 duplicate summary lines (was 58).
