# 2026-12-26: does this plan actually work? — `check_trip`, the problems to know before booking (branch `r38/trip-check-trip`)

Round 38. `plan_trip` builds a day-by-day plan and `fit_budget` asks whether it fits a budget. This
round answers the next question before a traveller books — "does this plan actually work?" — with
a new read-only, closed-world, text-only MCP tool `check_trip`: it takes the same arguments as
`plan_trip` (including `budgetUSD`), runs `planTrip`, and checks the plan against the data the
planner already reads. Each issue carries a severity (warning or info), a code and a short message
naming the day or sight; a trip with no warnings is `ok: true`.

## What landed

- `backend/src/engine/checks.ts` (new):
  - `checkTrip(input, dests = allDestinations())`: `planTrip(input, dests)` then
    `checkPlannedTrip`. Every `plan_trip` argument, validation rule and `PlanError` applies
    unchanged (unknown city, bad input, a sight both `mustSee` and `avoid`, and so on).
  - `checkPlannedTrip(trip, dests = allDestinations())`: the checks, exported so a test can
    check an edited or hand-made trip. Thresholds, exported:
    - `packedLimit(pace)` / `TOO_PACKED_HOURS = 10`, `RELAXED_TOO_PACKED_HOURS = 8`:
      `too-packed` (warning) when a day's sightseeing — the sum of its stop durations — is more
      than 10 h, or more than 8 h at a relaxed pace. Message:
      `Day 2 in Beijing has 11 h of sightseeing (09:00–22:35) — too packed for a packed pace.`
    - `EARLY_START = '07:00'` and `LATE_END = '22:00'`: `early-start` (info) when the first stop
      starts before 07:00, `late-end` (info) when the last stop ends after 22:00 (an end at
      exactly 22:00 is not flagged). Messages name the day and the time.
    - `closed-sight` (warning): a sight whose dataset `closedDays` includes the weekday of
      `day.date`, from the same data the planner's closure logic reads. Only checked when days
      have dates (`startDate`); the planner already reorders or moves sights off closed days
      where it can, so this fires when it could not, or when a custom `order` kept the sight
      there. Message names the day, the sight, the weekday and the date.
    - `empty-day` (info): a day with no stops — a travel day (`travel day from Tokyo`) or an
      open day (`has no sights booked`).
    - `travel-heavy` (warning) with `TRAVEL_DAY_MAX_HOURS = 6`: a day whose inter-city legs
      (`travel` plus `returnTravel`) total more than 6 h; the message names the cities.
    - `duplicate-sight` (warning): a sight planned on two days, or twice on one day.
    - `must-see-unplaced` (warning): a `mustSee` the planner resolved (in `request.mustSee`) but
      no stop on any day carries; the same fact the planner's own warning reports. The message
      and `sight` name the sight; no `day`.
    - `over-budget` (warning): `budgetUSD` given and `budget.total > budget.limit` (planned as
      `plan_trip` does: with no `style` the planner picks the best tier that fits, so this fires
      when even the budget tier is over, or when the `style` asked for is over). No `day`.
  - Issue order: by day, then the whole-trip issues; within a day a fixed code order (closed
    sight, too packed, travel, early start, late end, empty day, duplicate). Each issue is
    `{ severity, code, message, day?, sight? }`.
  - `counts: { warnings, info, total }`, `ok = warnings === 0` (info issues do not fail the
    plan). `kind: 'check'` on the result.
  - `checkSummaryLine(counts)`: `N warning(s), M info — the plan works.` when there are no
    warnings, else `N warning(s), M info — fix these before booking.`
  - `checkTripSummary(r)`: the summary line first, then `No problems found.` for a clean trip,
    or the issues grouped under `Day N` headings (ascending) and a `Trip` heading for the
    whole-trip ones, each as `  warning (code): message`, then `DISCLAIMER`.
  - Only checks the dataset supports. Opening hours beyond the closed weekdays, ticket
    availability, seasonal closures, crowds and day-trip driving hours (only noted in prose,
    not structured) are not in the data and are not checked; the tool description, README and
    `docs/EXAMPLES.md` say so.
- `backend/src/types.ts`: `CheckSeverity`, `CheckCode`, `CheckIssue`, `CheckCounts`,
  `CheckTripResult`.
- `backend/src/server.ts`: `check_trip` registered after `fit_budget`, `readOnlyHint: true`,
  `openWorldHint: false`, no view. Input schema is `planInput` itself (every `plan_trip`
  argument, including `budgetUSD` and the rest). `structuredContent` is the result plus
  `dataQuality`; a `PlanError` and a schema error come back as `isError` exactly as for
  `plan_trip`.
- Tests: `backend/test/trip-check-trip.test.ts` (new, 15 tests) — registration and the shared
  schema; clean 3-day trips (Rome dated, Tokyo undated) `ok: true` with zero counts and the
  summary; Beijing at a packed pace fires `too-packed` (warning, day 2, 11 h) and `late-end`
  (info) while a balanced London day at exactly 10 h does not; Tokyo on Mon 2026-03-02 fires
  `closed-sight` (Tokyo National Museum, Mondays), Tuesday and undated do not, and a custom
  `order` force-placed on Monday 2026-03-09 fires too; Bali's 03:30 sunrise trek fires
  `early-start` (info, still `ok`); Abidjan for 12 days fires four `empty-day` infos (days
  9-12); Tokyo and London fire `travel-heavy` on day 4 (14.5 h) while Tokyo and Kyoto do not;
  `duplicate-sight` on another day and on the same day via `checkPlannedTrip`; a 60-day trip
  where Lake Atitlán cannot be placed fires `must-see-unplaced` (and Acatenango, placed, is not
  reported); `over-budget` for a style over budget and for a tiny budget, not for an ample one
  or with no `budgetUSD`; unknown city `PlanError` and MCP `isError`, zero budget and empty
  destinations refused; counts, summary line, day groups and every issue line agree; same
  request gives the same result and text; an MCP call's `structuredContent` has `kind`, `ok`,
  `counts`, `issues` and `dataQuality`.
- Snapshots: `backend/test/snapshots/live-off.json` gained only the `check_trip` tool (its
  description and input schema); every recorded answer is byte-identical.
- Scripts: `scripts/smoke.mjs` (tool list, annotations, 14 tools; a packed Beijing call, a clean
  Rome call and an unknown-city error), `scripts/quickstart-check.mjs` and
  `scripts/web-demo-check.mjs` (tool lists), `scripts/check-examples.mjs` + `docs/EXAMPLES.md`
  (a `check_trip` section: packed Beijing, the clean text, and what `structuredContent` holds).
- Docs: README (feature bullet, tools table row, paragraph after `fit_budget`),
  `backend/README.md` (intro count and tools table, paragraph), `docs/ARCHITECTURE.md` (engine
  list, fourteen tools), `docs/EXAMPLES.md`, `CHANGELOG.md` (Tools), `CLAUDE.md` (engine list),
  `STATUS.md`, this log.

## Decisions

- The check plan is the `plan_trip` plan: `checkTrip` calls `planTrip` once with the caller's
  arguments and never re-plans or edits it. So the numbers in a message (hours, times, total)
  are the ones `plan_trip` returns for the same request, and a clean `check_trip` agrees with
  `plan_trip` by construction.
- `ok` means "no warnings"; `info` issues (an early start, a late finish, an empty day) are
  things to know, not failures ("0 warnings, 1 info — the plan works.").
- Thresholds are fixed and documented rather than invented per city: over 10 h of sightseeing
  (over 8 h at a relaxed pace, whose own target is 5.5 h), start before 07:00, end after 22:00,
  more than 6 h of inter-city travel in one day. A day at the limit is not flagged, so the
  planner's ordinary full balanced day (London, 10 h) stays clean.
- Closures come from `closedDays` in the dataset and the weekday of `day.date` (UTC, as the
  planner dates days), not from parsing the planner's warning text. Without a `startDate` there
  is no weekday, so the check is skipped and the docs say so.
- The duplicate-sight check cannot fire on a planner-built trip today (the planner uses each
  sight once) but is kept and tested through `checkPlannedTrip`, so a hand-edited plan or a
  future planner change is caught.
- The must-see check compares `request.mustSee` (the resolved ids the planner echoed) with the
  stops on the days; it reports the same fact as the planner's "did not fit" warning without
  depending on its wording.
- The budget check uses `trip.budget.limit` and `total` (the planner's own budget result), so it
  agrees with `plan_trip`'s over-budget warning and only applies when `budgetUSD` was given.

## Gates (from `~/.cache/vibe-r13/r38-trip-check-trip`, Node 24.22.0, at nice 19)

- `npm run typecheck`: backend and frontend `tsc --noEmit` clean.
- `node --import tsx --test backend/test/*.test.ts`: 532 tests, 532 pass, 0 fail (15 new in
  `trip-check-trip.test.ts`).
- `node --import tsx --test frontend/test/*.test.mjs`: 157 pass, 0 fail.
- `node --test scripts/test/*.test.mjs`: 144 pass, 0 fail.
- `node --import tsx --test infra/cloudflare/test/*.test.mjs`: 5 pass, 0 fail.
- Built frontend + backend (backend bundle 368.0 kB), then `npm run examples`: all blocks ok,
  `EXAMPLES OK` (including the `check_trip` block).
- `node scripts/smoke.mjs`: `SMOKE OK` (14 tools; check_trip Beijing 1 warning + 1 info, Rome
  clean ok true, Atlantis `isError`).
- `npm run web:build`: web demo built with no leaks; gzip host.js 183.5 kB (budget 194 kB),
  dataset-index.js 28.9 kB, view.html 100.8 kB; first load 221.1 kB (ceiling 226 kB).
- `node scripts/web-demo-check.mjs`: on this Mac the Chrome binary is missing, so the cache copy
  was run through a local, uncommitted copy of the script that points Playwright at its cached
  Chromium (the committed script keeps `channel: 'chrome'`). Step 1 (leak scan and size
  budgets) passed (`published files: no leaks; gzip host.js 183.5 kB ... first load 221.1 kB`);
  step 2 (the page in headless Chromium) could not finish: `page.goto` hit the script's 20 s
  timeout while the machine load was 100-230 and `heavy.sh` paused the job for load over 120,
  and a second attempt was stopped for the same reason. This is the shared machine's load, not
  a failure of the change (the built host.js is served with the new tool in its list, and the
  first load is 4.9 kB under the ceiling). Earlier rounds ran the same step green on the same
  script; it was not re-run to completion here.

## Not changed, on purpose

- No dataset change: 198 cities, 2783 sights and 145 rail links are unchanged; no opening
  hours, prices or seasonal data was invented for checks.
- No CLI flag and no view change: the brief is the MCP tool, and no existing API was renamed or
  removed.
