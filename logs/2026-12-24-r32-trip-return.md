# 2026-12-24: round trips in `plan_trip` — `returnToStart` (branch `r32/trip-return`)

Round 32. A traveller who visits Kyoto and flies home from Tokyo is not done when the last sight
ends: the trip has to come back to where it started. `plan_trip` and `export_trip` had no way to
say so, so the journey home was missing from the itinerary, the budget and the calendar. This round
adds `returnToStart` (boolean, default false): on a trip of two or more cities the last leg travels
from the final city back to the first, with the same mode and alternatives as the way out.

## What landed

- `backend/src/types.ts`: `PlanRequest.returnToStart?: boolean`; `Leg.return?: boolean` (set on
  the return leg); `DayPlan.returnTravel?: Leg` (the journey back, on the last day).
- `backend/src/engine/planner.ts`:
  - `PlanInput.returnToStart?: boolean`. `normalize` keeps `returnToStart: true` in the echoed
    request and leaves it out otherwise, so with the flag absent (or `false`) the echoed request,
    the trip id and every field are byte-identical to today.
  - `costTrip` takes `returnToStart`: on the last city of a trip of two or more cities it builds the
    leg from that city back to the first (by rail in train mode, like every other leg) and adds its
    cost per traveller to `breakdown.intercity` and to the last city's `byCity` total. All three
    tiers (`alternatives`) include it, so `total`, `perPerson`, `perPersonPerDay` and the budget
    tier chosen from `budgetUSD` all price the return.
  - `planTrip` appends the return leg to `legs` flagged `return: true`, so the long-haul and
    train-mode warnings, `totals.distanceKm` and `totals.co2Kg`, `trainTimes` and the text and
    export CO2 figure include it, and attaches it to the trip's last day as `returnTravel` (beside
    `travel`, so a one-day last city still shows its arrival). Cities, days, dates, stops and
    `totalDays` are unchanged.
  - A single-city trip has nothing to return from: no leg is added and the warning
    `A single-city trip has nothing to return from, so returnToStart was not applied.` is added
    (the request still echoes the flag). A city added by `mustSee` counts, so a one-city request
    that becomes two cities is a round trip.
- `backend/src/server.ts`: `returnToStart: z.boolean().optional()` on `planInput`, so `plan_trip`,
  `export_trip` and both sides of `compare_trips` accept it; the `plan_trip` description mentions
  it. `tripSummary` shows the return on the last day as
  `[return train to Tokyo from Kyoto, about 2.7 h]` (after the arrival bracket when the day has
  both), and the single-city note reaches the summary through `Notes:`.
- `backend/src/engine/export.ts`: Markdown adds `_Return: Train back to Tokyo from Kyoto: about
  2.7 h, $53 per person (...)._` under the last day (after its stops) and the budget table's
  Between cities row includes the leg; the printable HTML adds `<p class="travel"><strong>Return:
  Train</strong> back to ...` after the day's stops; iCalendar adds
  `Return: Train back to Tokyo from Kyoto. About 2.7 h door to door, 370 km. Alternative: flight,
  3 h. Estimate only: no ticket is booked.` to the last day's DESCRIPTION (still one all-day event
  per day).
- `backend/src/engine/maps.ts`: the day description (KML Folder, GPX route) gains the same
  `Return: ...` line; GPX skips days without stops and GeoJSON has no day descriptions, so they
  carry the trip as before.
- The view: `frontend/src/ui/model.ts` accepts `return` on a leg, `returnTravel` on a day and
  `returnToStart` in the request, and raises the `legs` bound from 11 to 12 (12 cities with a
  return). The layouts do not draw the return leg; the view re-plans from `trip.request`, which
  echoes `returnToStart`, so a re-plan or export from the view keeps it.
- Tests:
  - `backend/test/return.test.ts` (8 tests): absent and `false` identical to today; a 2-city trip
    adds the return leg (same mode/hours/cost/distance as the way out, flagged `return: true`), the
    last day's `returnTravel`, the between-cities budget and the total/per-person/per-day figures
    (return charged per person to the last city; by-city totals still add up), CO2 and distance,
    and the echo re-plans to the same trip; every tier and a party of 4 price the return; train
    mode over three cities returns from Edinburgh to Paris; a single city is unchanged with the
    "nothing to return from" note; a `mustSee` that adds a second city makes a round trip; Markdown,
    iCalendar, HTML and KML include the return and the default exports do not; through MCP, a
    non-boolean `returnToStart` is refused by both tools, `structuredContent` carries the leg and
    `returnTravel`, the text summary shows the return bracket and the single-city note, and
    `export_trip` includes it in Markdown and iCalendar.
  - `frontend/test/return.test.mjs` (5 tests): `readModel` accepts a round trip and keeps
    `returnToStart` in the request; it accepts the largest round trip (12 cities, 12 legs); all
    three layouts render a round trip with no errors, `NaN` or `undefined`.
- Snapshots: `backend/test/snapshots/live-off.json` moved only in the tool schemas (the new
  `returnToStart` property on `plan_trip`, `export_trip` and both `compare_trips` sides) and the
  `plan_trip` description; every recorded answer is byte-identical.
  `frontend/test/snapshots/live-off-dom.json` is unchanged.
- Docs: README (the tools note after the tool table, "How planning works" step 8),
  `backend/README.md`, `docs/ARCHITECTURE.md`, `docs/UI.md`, `CHANGELOG.md` (Planning),
  `STATUS.md`, this log.

## Decisions

- The return leg is an entry on the last day (`DayPlan.returnTravel`), not a new day: the itinerary
  length, dates, title, stay nights and per-day figures stay as planned, and a trip of 60 days is
  still 60 days. It sits beside `travel` rather than replacing it because a one-day last city is
  also its arrival day.
- The return is the last entry of `legs` (flagged `return: true`) and is charged per person to the
  last city's `byCity` total, like the journey into a city; the sum of `byCity` still equals
  `total`.
- `totalDays` is unchanged, so `perPersonPerDay` divides the larger total (return included) by the
  same days.
- The return leg follows the same mode rules as the way out (`legMode`, rail graph, `travelMode:
  "train"`), so it can be a train, a flight or a drive with the same alternatives.

## Gates (from `~/.cache/vibe-r13/r32-trip-return`, Node 24.22.0; load was 170–250, so the suites
## ran at nice 19 directly, as rounds 30 and 31 did)

- `npm run typecheck`: backend and frontend `tsc --noEmit` clean.
- `node --import tsx --test backend/test/*.test.ts`: 407 tests, 407 pass, 0 fail (8 in
  `return.test.ts`).
- `node --import tsx --test frontend/test/*.test.mjs`: 143 pass, 0 fail (5 in
  `return.test.mjs`).
- `node --test scripts/test/*.test.mjs`: 144 pass, 0 fail.
- `node --import tsx --test infra/cloudflare/test/*.test.mjs`: 5 pass, 0 fail.
- Built frontend + backend (view 340.24 kB, 102.88 kB gzip), then `npm run examples`: all 10
  blocks ok, `EXAMPLES OK` (the default `plan_trip` and export text is unchanged).
- `node scripts/smoke.mjs`: `SMOKE OK`.

## Not changed, on purpose

- No CLI flag for `returnToStart` (`tripcanvas-mcp plan` has no `--return`): the brief is the MCP
  argument and the planner.
- Share links (`backend/src/share.ts`) do not carry `returnToStart`, as they do not carry `mustSee`
  or `order`; the share version and token format are unchanged.
- No return control in the view: the model passes `returnToStart`, and the view echoes the request
  so a re-plan or export keeps it.
- No new dataset field or count: 198 cities, 2783 sights and 145 rail links are unchanged.
