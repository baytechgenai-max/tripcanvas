# 2026-12-27: an hour-by-hour plan for one day — `day_plan` (branch `r40/trip-day-plan`)

Round 40. `plan_trip` spreads a city's sights over days with start times, `check_trip` flags a
closed sight and `walking_tour` loops one city in an hours budget — but nothing laid out ONE day
hour by hour: arrival and departure at each sight, the leg between sights, opening-hours notes,
lunch and dinner, and what was dropped because a sight is closed. This tool does. It is
read-only, closed-world and text-only: no new data, no view, no CLI.

## Audit for overlap

Read README, `backend/src/server.ts` (21 tools), `planner.ts`, `checks.ts` and `walk.ts` first.
`plan_trip` gives a day's stops with `start` and `end` and a total `walkKm`, `check_trip` reports
a closed sight as an issue, `export_trip` CSV has start/end per stop and `walking_tour` gives
per-leg walking minutes — none gives per-leg walk/transit detail, lunch and dinner slots,
per-stop opening-hours notes, or drops a closed sight from the day with a replacement. So
`day_plan` is new, not a duplicate.

## What landed

- `backend/src/engine/dayplan.ts` (new):
  - `dayPlan(params, dests?)`: mode 1, `destinations` + `day` (1 to the trip's length, default
    1) — plans the trip with `planTrip` using any `plan_trip` arguments and picks that day; mode
    2, `city` + optional `date` (YYYY-MM-DD) — the same plan as a one-day trip in that city.
    "Give either city ... or destinations with day ..., not both", neither, blank `city`, `days`
    with `city`, `day` other than 1 with `city`, a bad `date`, `date` with `destinations`, a
    `day` outside the trip, an unknown city (plan_trip's `PlanError` with close matches) and a
    non-whole `day` are all `PlanError`s.
  - The clock is the planner's: `timeDayDetailed(ordered, startHour, must, weekday)` mirrors
    `timeDay` exactly (same 5-minute snap-up, lunch rule, evening floor, fixed starts, midnight
    cut and `walkKm`) and adds the detail. A test compares it with `timeDay` on every city at 7
    start times, and another compares every undropped day of every city over four plans with
    `plan_trip` (2222 days, zero differences).
  - `startHour`: 09:00, or `min(leg.mode === 'train' ? 21 : 16, max(9, 8 + leg.hours + 1))` on an
    arrival day (the planner's rule). A day trip starts `outKm / 50` hours after that and keeps
    plan_trip's leave-by note as `dayTrip: { leaveBy, hoursEachWay, note }`.
  - Each stop: `{ poiId, name, category, arrive, depart, durationHours, costUSD, slot,
    neighborhood?, blurb, mustSee?, leg?, hoursNote?, meal? }`. `leg` (from the previous stop)
    is `{ from, to, fromId, toId, km, mode, minutes }` using `hopHours`: under 1.2 km walked at
    4.5 km/h, otherwise transit at 0.17 h + km / 22, km to 0.01 and whole minutes (at least 1).
    `hoursNote` is built from the dataset only: `fixed start HH:MM`, `usually closed on
    Mondays` (plus `; open on this date` when dated, since closed sights are dropped),
    `best in the morning|afternoon|evening`. `meal: "lunch"` marks a food or market stop at noon.
  - Meals (`meals`, in time order): lunch is the planner's one-hour gap before the first
    non-food sight that would start at or after 12:00 (`start = max(ready, 12:15)`, one hour) or
    a food/market stop there (`kind: "stop"`, `stopId`); dinner is the hour before the first
    evening stop (the planner holds evening sights to 18:00 and nightlife to 20:00; at least 30
    minutes free, else after the day), or after the last stop from 18:00 when the day has no
    evening stop.
  - Closures: when the day is dated, a planned sight whose `closedDays` includes that weekday
    is dropped and listed under `dropped` (`reason: "closed"`, e.g. `Uffizi Gallery is usually
    closed on Mondays (Mon 2027-05-03); dropped from this day.`, with `mustSee: true` and
    `(must-see)` when it was one). Open sights from the same city then fill the gaps — the
    city's ranked sights not scheduled anywhere in the trip, open that weekday, in the same part
    of town, at most one evening sight, within the pace's hours — and each is noted
    (`Replaced Uffizi Gallery (closed on Mondays) with Ponte Vecchio.`). A sight that would run
    past midnight is dropped as `reason: "time"`, as plan_trip does. Without a date nothing is
    dropped and the notes say closing days were not checked.
  - Result: `{ kind: "day-plan", mode, city, day, totalDays, date?, weekday?, pace, title,
    startsAt, endsAt?, stops, meals, walkKm, sightseeingHours, costUSD, travel?, returnTravel?,
    dayTrip?, dropped, notes }`; `weekday` is the singular name (`Tuesday`).
  - Text (`dayPlanSummary`): header (`Day 2 of 3 in Rome, Italy, Tue 2027-05-04: ...` or `Day
    plan for Florence, Italy, Mon 2027-05-03: ...`), stats, arrival/return lines, the day-trip
    note, then the hour-by-hour block in clock order (stops with times and notes, `-> km, min
    walk|transit from ...` legs, `Lunch`/`Dinner` lines), `Dropped because closed: ...`
    (`Dropped (would run past midnight): ...`), notes, `DAY_PLAN_NOTE` and `DISCLAIMER`.
  - Constants exported for tests: `DAY_PLAN_NOTE`, `DAY_WALK_MAX_KM = 1.2`,
    `DAY_WALK_SPEED_KMH = 4.5`, `DAY_LUNCH_FROM = 12.25`, `DAY_LUNCH_HOURS = 1`,
    `DAY_EVENING_FROM = 18`, `DAY_NIGHTLIFE_FROM = 20`, `DAY_DINNER_MIN_HOURS = 0.5`,
    `LUNCH_BREAK_NOTE`, `LUNCH_STOP_NOTE`, `DINNER_BEFORE_NOTE`, `DINNER_AFTER_NOTE`.
- `backend/src/engine/planner.ts`: exports its timing pieces (`PACE`, `WEEKDAYS`, `fmtTime`,
  `hoursOf`, `hopHours`, `rankPois`, `orderDay`, `timeDay`, `dayTitle`; `dayTitle` now takes
  `Pick<PlannedStop, 'name' | 'neighborhood'>[]`). No behaviour changed.
- `backend/src/types.ts`: `DayLeg`, `DayPlanStop`, `DayMealSlot`, `DayDroppedSight`,
  `DayPlanExcursion`, `DayPlanResult`.
- `backend/src/server.ts`: registers `day_plan` (read-only, closed-world, no view). Its input is
  `planInput` with `destinations` optional plus `day`, `city` and `date`; every argument is
  optional at the schema level and the engine picks the mode. The description carries the
  timing and meal rules and the closure behaviour. Registered after `split_costs`, so the tools
  list is 22.
- `backend/test/trip-day-plan.test.ts` (new, 15 tests): tool metadata; Rome day 2 exact stops,
  times, legs, notes, meals and text; every city over four plans against plan_trip and
  `timeDayDetailed` against `timeDay`; Florence Monday drop and replacement; a must-see closed
  on its only day (Rome one day, Ostia Antica) and moved when there is another day; undated
  notes and hours notes; meal slots (Athens food stop at noon, Tokyo nightlife dinner at
  19:00-20:00, Rome one-day dinner after the last stop); arrival day and day trip; midnight
  drop and synthetic clock cases; argument errors and schema limits; every city on a Monday
  (open sights only, legs, meals in order, text closed with the note and disclaimer); no-date
  sweep; structuredContent equals the text and repeat calls; wrong types and hostile text.
- Scripts: `scripts/smoke.mjs` (22 tools; day_plan calls for Rome day 2, Florence Monday,
  unknown city and a day outside the trip; SDK client count 22), `scripts/quickstart-check.mjs`,
  `scripts/web-demo-check.mjs` (22 tools, budgets host.js 228 -> 233 kB, first load 266 -> 271 kB
  after measuring 228.8 and 267.0 kB), `scripts/check-examples.mjs` (two new blocks).
- Docs: README (feature bullet, tool row, how-it-works paragraph), backend/README (twenty-two
  tools, row, paragraph), docs/ARCHITECTURE (twenty-two tools, `dayplan.ts`), docs/EXAMPLES
  (Rome day 2 and Florence Monday blocks and intro), CHANGELOG, CLAUDE.md, STATUS. Also fixed the
  stale phrasebook country count (138 of 140 -> 142 of the 144) in README, backend/README and
  docs/EXAMPLES, which had made `npm run examples` fail after the round-39 cities landed.
- Snapshot: `backend/test/snapshots/live-off.json` refreshed with `UPDATE_SNAPSHOTS=1`; the diff
  is only the new `day_plan` entry in the tools list. `backend/test/trip-phrasebook.test.ts` and
  `backend/test/trip-split-costs.test.ts` now expect 22 tools.

## Gates

- `npm run typecheck`: clean (backend and frontend).
- `npm run validate:data`: OK, 202 destinations, 2843 points of interest, phrasebook 58 languages
  in 142 of 144 countries.
- Backend tests: 668/668 (653 before + 15 new in `trip-day-plan.test.ts`; includes the live-off snapshot).
- UI tests: 200/200. Scripts tests: 185/185. Worker tests: 5/5.
- `npm run smoke`: SMOKE OK (22 tools; `day_plan` Rome day 2 and Florence Monday checks pass). `npm run examples`: EXAMPLES OK.
- `npm run build && npm run web:build`: OK; `node scripts/web-demo-check.mjs` in a cache copy with
  the cached Chromium: OK (tools list 22, host.js 228.8 of 233 kB, first load 267.0 of 271 kB).
- Determinism: day_plan called twice returns identical output; no network calls with the live
  adapters off (live-off test).
