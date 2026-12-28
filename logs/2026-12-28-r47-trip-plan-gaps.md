# 2026-12-28: where the plan is thin — `plan_gaps` (branch `r47/tripcanvas-plan-gaps`)

Round 47. `plan_trip` says what IS booked and `check_trip` says what is too much (too packed, too
long a day, a closed sight, over budget), but nothing said where the plan is empty: the afternoon
with nothing in it, the day whose only sight ends at noon, the day with no lunch slot, the day
that starts at 16:00 after a flight and has nothing until dinner. This round adds a read-only,
closed-world, text-only MCP tool `plan_gaps`: it takes the same arguments as `plan_trip`, plans
the trip with the same engine, lays each day out with the clock `day_plan` uses
(`timeDayDetailed`), and reports the holes a traveller would notice. Every time and number is
read from that plan and day layout; no estimate is invented.

## Audit for overlap

Read README (Tools, How planning works), `backend/src/server.ts`, `planner.ts`, `checks.ts`
(`check_trip`), `fit.ts` (`fit_budget`), `dayplan.ts` (`day_plan`, `timeDayDetailed`) and the
round-47 `starter_itineraries` work first. `plan_trip` gives each day's stops with `start`/`end`
and totals; `check_trip` reports over-packed and very early/late days, closed sights, empty days,
long travel days, duplicate sights, an unplaced must-see and an over-budget total; `day_plan`
lays ONE day out hour by hour with legs, the lunch gap, the evening hold and dinner, but for one
day at a time and without naming holes. `fit_budget`'s `gap` is money. None reported, for a whole
trip, the unplanned stretches between the day's own items, missing meals, days ending before the
evening hold or sights dropped past midnight. So `plan_gaps` is new, and it reads `day_plan`'s
clock and `check_trip`'s closed-sight and must-see-unplaced findings instead of re-deriving them.

## What landed

- `backend/src/engine/gaps.ts` (new):
  - `planGaps(input, dests = allDestinations())`: `planTrip(input, dests)`, then
    `planGapsForTrip` — every `plan_trip` argument, validation rule and `PlanError` applies
    unchanged (unknown city, bad input, a sight both `mustSee` and `avoid`, and so on).
  - Each day of the plan is laid out by `layOutDay`, day_plan's own rules on the plan's own
    stops: the arrival start (`startHourOf`, 09:00 or when free after the arrival journey), the
    day-trip drive out (`outKm / 50` when the first sight is over 15 km away) and
    `timeDayDetailed` (stop arrive/depart, legs, the noon lunch hour, the 18:00 evening floor,
    20:00 nightlife, dinner before an evening sight or from 18:00 after the last, the midnight
    cut). No closed-sight drop or replacement: the stops are the plan's. A sweep over all 202
    cities × 3 paces (1,818 days) confirms the laid-out stop times equal `plan_trip`'s exactly.
  - Gap codes (`GAP_CODES`, in text order), each `{ code, message, day?, start?, end?, minutes?,
    sight? }`:
    - `unplanned-time`: a free stretch of at least `GAP_MIN_MINUTES = 30` minutes inside a day,
      between its start (day_plan's `startsAt`) and the end of its last stop or meal slot, taken
      by no sight, leg or meal slot. Busy stretches are the stops, the free meal hours (lunch
      gap, dinner hour; a food or market stop at noon is already its stop), the legs (the
      previous stop's departure plus `leg.minutes`), and a day trip's drive out (`dayTrip.leaveBy`
      to the first stop) and back (`hoursEachWay` after the last stop). Carries `start`, `end`
      and `minutes`; the message names the item the stretch comes after and the one it ends
      before (`Day 2 in Tokyo has 1 h 16 m unplanned, 15:44–17:00 (after Harajuku and Omotesando,
      before dinner).`, `Day 1 in Munich has 2 h unplanned, 09:00–11:00 (before Marienplatz and
      the Glockenspiel).`).
    - `no-sights`: a day with no stops — a travel day (`Day 4 in Kyoto has no sights: travel day
      from Tokyo.`) or an open day (`Day 9 in Abidjan has no sights booked.`), check_trip's
      empty-day wording.
    - `no-meals`: a day with no meal slots at all (an open day; or a day with stops and neither
      lunch nor dinner, e.g. one 14-hour sight). It replaces `no-lunch`/`no-dinner` for that day.
    - `no-lunch`: the meal gap — a day with sights that starts before 13:30 (the planner's
      `lunchDone = startHour >= 13.5`) and has no lunch slot. Three wordings from the day plan:
      the last sight ends before noon (`the last sight ends at 11:25, before the planner's noon
      lunch hour`), otherwise the sights run start to end with no lunch planned and the next meal
      named (`the sights run 09:00–20:00 with no lunch planned (the next meal is dinner at
      17:00)`), e.g. Cairo relaxed, whose noon market stop is held to 18:00 by the evening rule.
    - `no-dinner`: a day with sights and no dinner slot — the last sight ends after 22:57, too
      late for the planner's 1-hour dinner before midnight (Yogyakarta packed day 2, ends 23:30).
    - `ends-early`: the last sight ends at least `EARLY_END_MARGIN_MINUTES = 30` minutes before
      the planner's 18:00 evening hold (`DAY_EVENING_FROM`); carries `end` (the last sight's
      departure) and `minutes` (how long before 18:00). A day ending at 17:30 is flagged (30 m),
      17:50 is not.
    - `closed-sight`: a sight usually closed on its scheduled weekday — check_trip's own
      `closed-sight` issue, message and `sight`, only when days are dated (or a custom `order`
      kept it there).
    - `sight-unplaced`: a sight the planner dropped because it would run past midnight —
      `day_plan`'s `plannerTimeDrops` reading of the planner's "did not fit on day N" warnings,
      plus any `timeDayDetailed` drop — with `day` and `sight`; `(must-see)` when one was asked
      for.
    - `must-see-unplaced`: check_trip's own issue — a `mustSee` the planner could not place on
      any day. No `day`; printed under a `Trip` heading.
  - Result `{ kind: "plan-gaps", days, daysWithGaps, unplannedMinutes, counts: { total, byCode },
    gaps }` (`byCode` has every code, 0 when none; `unplannedMinutes` is the sum of the
    unplanned-time gaps). Gaps come in day order, then the whole-trip ones; within a day in the
    fixed code order above and in time order for unplanned stretches.
  - `planGapsSummaryLine(r)`: `0 gaps in 3 days — the plan has no holes to fill.` when empty,
    else `5 gaps in 3 days — 3 days with gaps: 1 closed-sight, 3 unplanned-time (5 h 58 m), 1
    ends-early.` `planGapsSummary(r)`: the summary line, then `No gaps found.` or the gaps under
    `Day N` headings and a `Trip` heading as `  code: message`, then `DISCLAIMER`.
  - `durationText(minutes)` (`45 m`, `2 h`, `1 h 55 m`); constants `GAP_MIN_MINUTES`,
    `EARLY_END_MARGIN_MINUTES`, `GAP_CODES`.
- `backend/src/engine/dayplan.ts`: exports `cityDayIndex`, `startHourOf` and `plannerTimeDrops`
  for reuse; no behaviour changed.
- `backend/src/types.ts`: `GapCode`, `PlanGap`, `GapCounts`, `PlanGapsResult`.
- `backend/src/server.ts`: registers `plan_gaps` after `check_trip` (`readOnlyHint: true`,
  `openWorldHint: false`, no view; input schema `planInput`). 24 tools with round 47's
  `starter_itineraries` already on main.
- `backend/test/trip-plan-gaps.test.ts` (new, 15 tests): registration and the shared schema; zero
  gaps on Berlin packed (3 days) and Cairo 1 day; Rome 3 days' one day-3 gap (13:35–17:00, 205
  min, day_plan's lunch end to its dinner start); Tokyo dated Monday (closed-sight, the
  evening-hold gaps after each day's last sight, ends-early at 16:05; undated and Tuesday without
  closed-sight and identical gaps); Munich's fixed 11:00 start (morning unplanned), the noon
  market stop as lunch and Rome's lunch hour not a gap; the meal gap (Cairo relaxed's two
  no-lunch days, Abidjan day 1 before noon, Yogyakarta's no-dinner day); open days and a travel
  day (`no-sights` + `no-meals`), and a synthetic no-meals day; the ends-early threshold
  (Bucharest 17:30 flagged, Algiers 17:50 not); the Beijing day trip (gap from 16:27 after the
  drive back, not from 09:00 or 15:15); a 16:00 arrival day with no no-lunch gap and Kyoto's
  11:40 arrival day; an overfilled custom order (9 `sight-unplaced`) and the 60-day must-see
  (`must-see-unplaced` under `Trip`); a closed sight kept by a custom order; an invariant sweep
  over all 202 cities (606 days, 554 unplanned stretches: each starts on a day-plan time — a
  sight's end, a leg's end, a meal's end, a day trip's drive back or `startsAt` — ends at a
  sight's arrival or a meal's start, and covers no sight or meal); counts, ordering and text
  agree and a repeat call returns the same result; MCP `structuredContent` equals the engine
  result plus `dataQuality`, and errors/validation behave as for `plan_trip`.
- Snapshots: `backend/test/snapshots/live-off.json` gained only the `plan_gaps` entry in the
  tools list; every recorded answer is byte-identical.
- Scripts: `scripts/smoke.mjs` (24 tools, names and annotations; Rome one gap, Tokyo five with a
  closed sight, Berlin packed clean, Atlantis error; SDK client 24), `scripts/quickstart-check.mjs`
  and `scripts/web-demo-check.mjs` (24 tools; budgets host.js 233 → 238 kB and first load
  271 → 276 kB after measuring 235.0 and 273.2), `scripts/check-examples.mjs` + `docs/EXAMPLES.md`
  (two `plan_gaps` blocks: Rome and Tokyo). `trip-phrasebook` and `trip-split-costs` tool counts
  23 → 24; `live-off.test.ts` comment notes the refresh.
- Docs: README (feature bullet, tools table row, paragraph after `check_trip`), `backend/README.md`
  (twenty-four tools, row, paragraph), `docs/ARCHITECTURE.md` (engine list, twenty-four tools),
  `docs/EXAMPLES.md`, `docs/UI.md` (text-only tools), `CHANGELOG.md` (Server), `CLAUDE.md`,
  `STATUS.md`, this log.

## Decisions

- The plan is the `plan_trip` plan: `plan_gaps` calls `planTrip` once with the caller's arguments
  and never re-plans. Each day is laid out by `timeDayDetailed` on the plan's own stops, so the
  times in every message are the ones `plan_trip` and `day_plan` give for the same request (no
  closed-sight drop or replacement; a closed sight is reported as a `closed-sight` gap, not
  moved). A test compares all 202 cities × 3 paces of the laid-out stop times with `plan_trip`.
- No new estimates: gap boundaries are the day plan's own clock marks (`startsAt`, a stop's
  arrival or departure, a leg's end `depart + leg.minutes`, a meal's start or end, the day-trip
  drive's ends from `dayTrip.leaveBy` and `hoursEachWay`), and `minutes` is their difference.
  The two thresholds are 30 minutes (`GAP_MIN_MINUTES`) for an unplanned stretch and the same
  30-minute margin before the planner's 18:00 evening floor (`DAY_EVENING_FROM`) for ends-early,
  so a day ending 17:50 is not called early and a 15-minute round after a leg is not a hole.
- The lunch gap and dinner hour are planned meal time, not gaps; the evening hold shows up as
  `unplanned-time` before the held dinner or evening sight, and a day that starts after
  lunchtime (an arrival at 13:30 or later) is not a `no-lunch` gap (lunch is before the clock).
- `no-meals` (no meal slots at all) replaces `no-lunch`/`no-dinner` on such a day; an open day
  reports both `no-sights` and `no-meals`, because nothing at all is planned.
- `closed-sight` and `must-see-unplaced` reuse `checkPlannedTrip`'s own issues and messages, so
  where `check_trip` and `plan_gaps` meet (an empty day, a closed sight, an unplaced must-see)
  they report the same fact in the same words. `check_trip` stays the overload check (too packed,
  early start, late end, travel-heavy, duplicates, over budget); `plan_gaps` is the holes.
- A sight dropped past midnight appears as `sight-unplaced` on its day and, when it is a
  must-see that no day carries, also as `must-see-unplaced` under `Trip` (both true: it was left
  off that day and is on no day).

## Gates (via `sh ~/.cache/vibe-r13/heavy.sh trip ...`, merged tree = main `fbbeb38` + this branch)

- `npm run typecheck`: clean (backend and frontend).
- `npm run validate:data`: OK, 202 destinations, 2843 points of interest in 69 files, phrasebook
  58 languages in 142 of 144 countries, 9 starter itineraries.
- `node scripts/verification-status.mjs --strict`: 2831 / 2843 verified, 43 corrected.
- `npm run build`: view 359,285 bytes = 359.28 kB (106.50 kB gzip); server
  `backend/dist/index.js` 518,540 bytes = 518.5 kB (142,924 bytes gzip -9).
- `npm test`: backend 705/705 (690 on main + 15 new in `trip-plan-gaps.test.ts`), UI 217/217,
  scripts 193/193, worker 5/5 — 1,120, 0 fail.
- `npm run smoke`: `SMOKE OK` (24 tools, 3 prompts, 24 in the SDK client; `plan_gaps` Rome 1 gap
  / 205 min unplanned, Tokyo 5 gaps with a closed sight, Berlin packed clean, Atlantis isError).
- `npm run examples`: `EXAMPLES OK` (two new `plan_gaps` blocks).
- `npm run web:build`: host.js 813.7 kB raw, 235.0 kB of 238 kB gzip; dataset-index.js 29.4 of
  30; view.html 103.5 of 115; index.html 4.3 of 6; 144 chunks (largest us.js 10.6 kB);
  first load 273.2 kB of 276. `node scripts/web-demo-check.mjs`: on this Mac the committed
  script's `channel: 'chrome'` fails because Chrome is not installed here
  (`Chromium distribution 'chrome' is not found at /Applications/Google Chrome.app/Contents/MacOS/Google Chrome`),
  as in round 38; the uncommitted cache copy (same script with `executablePath` pointing at the
  cached Playwright Chromium 1259, under the browser lock) passed both steps: `published files:
  no leaks; ... first load 273.2 kB`, 24 tools listed in the page, starter trip, presets, Explore,
  Suggest, Compare, reorder, share link, axe-core clean, phone at 390 px, no outside requests,
  no CSP violations, no page errors, `web demo OK`.
- Determinism: the same request returns the same result and text; live adapters off (no network).
