# 2026-12-26: a walking loop over one city's sights — `walking_tour` (branch `r39/trip-walking-tour`)

Round 39. `nearby_sights` lists what is around a city, `find_sight` looks one up, `collection`
shortlists sights across cities and `plan_trip` spreads a city's sights over days — but nothing
answered "give me a 3-hour walking tour of Rome". This round adds a read-only, closed-world,
text-only MCP tool `walking_tour`: a walking loop from the city centre over that city's own
sights, ordered by proximity from the dataset's shipped coordinates, inside an optional hours
budget (default 3), with per-leg distance and walking time at 5 km/h, the return leg, start and
end, totals, and what was left out. No new data, no view, no CLI.

## What landed

- `backend/src/engine/walk.ts` (new): `walkingTour(params, dests?)`, `walkingTourSummary(r)`.
  - Constants: `WALK_DEFAULT_HOURS = 3`, `WALK_MIN_HOURS = 0.25`, `WALK_MAX_HOURS = 12`,
    `WALK_SPEED_KMH = 5`, `WALK_MAX_SIGHTS = 8`, `WALK_NOTE`.
  - `city`: a name, id or alias, resolved with `resolveDestination` exactly like `nearby_sights`
    (names, ids, aliases, accents, small typos). An unknown city is a `PlanError` with close
    matches (`Not in the TripCanvas dataset yet: Atlantis. Did you mean: Athens, Lucerne, Tunis?`);
    a blank city is refused (`Give a city to walk around, for example Kyoto.`).
  - `hours`: optional number from 0.25 to 12, default 3; anything else is a `PlanError`
    (`hours must be a number from 0.25 to 12.`). The budget covers the whole loop: walking time
    between stops and back to the centre plus each sight's typical visit time (the dataset's
    `durationHours`).
  - The loop: starts and ends at the city centre (`Destination.lat`/`lon`). While fewer than
    `WALK_MAX_SIGHTS` stops are on the tour, it looks at the unvisited sights in order of
    straight-line (haversine) distance from the current point (ties by name, then id) and takes
    the first one whose leg out, visit time and straight-line walk back to the centre still fit
    the budget; when none fits, or the cap is reached, it stops. A nearer sight that cannot fit
    is skipped (and named as left out) rather than blocking a farther one that can. Distances are
    rounded to 0.01 km per leg and the same rounded legs and visit hours drive the budget check,
    so the reported figures reconcile exactly: `distanceKm` is the sum of the legs and the return
    leg, `walkHours` = `distanceKm / 5` (to 0.01), `visitHours` = the sum of the stops' visit
    hours, `totalHours` = `walkHours + visitHours` (never over the budget).
  - Each stop is `{ id, name, category, visitHours, walkKm, walkMinutes }`; `walkKm` and
    `walkMinutes` are the leg from the previous point (the city centre for the first stop),
    minutes whole at 5 km/h (`max(1, round(km / 5 * 60))` for any non-zero leg, 0 for 0 km).
    `returnLeg` is the leg from the last stop back to the centre (`{ walkKm, walkMinutes }`,
    absent when there are no stops). `start` and `end` are the city centre `{ name, lat, lon }`.
  - `leftOut`: every other sight of the city with a reason — `time` (did not fit the budget),
    `limit` (over the 8-sight cap) or `no-coordinates` (usable lat/lon missing); remaining sights
    are listed nearest to the final point first, ties by name then id. `stops.length +
    leftOut.length` is always the city's sight count.
  - Empty cases, not errors: a city with no sights returns an empty tour with the note
    `<City> has no sights in the dataset, so there is no walking tour to build.`; a city whose
    sights have no usable coordinates says so; a budget too small for any sight returns an empty
    tour whose note names the quickest round trip (the sight with the smallest out + visit + back)
    and the smallest budget that works — e.g. Kyoto at 0.5 h: `No sight fits in the 0.5 h budget
    for a loop from Kyoto centre. The quickest round trip is Nishiki Market
    (kyoto-nishiki-market): 0.79 km each way (0.32 h walking) plus 1.5 h at the sight, about 1.82
    h in all. Try at least 1.9 h.`
  - Result: `{ city: { id, name, country }, hours, speedKmh, start, end, stops, returnLeg?, totals:
    { sights, distanceKm, walkHours, visitHours, totalHours }, leftOut, notes? }`.
  - Text (`walkingTourSummary`): a header with the counts and totals (`Walking tour of Rome,
    Italy: 3 sights, 4.31 km on foot, 0.86 h walking + 2 h at sights = 2.86 h of a 3 h budget.`),
    `Start and end: Rome centre (41.9028, 12.4964).`, one numbered line per stop
    (`1. Trevi Fountain (rome-trevi-fountain), landmark, 0.5 h visit. 1.1 km, 13 min walk from
    Rome centre.`), `Return: 1.68 km, 20 min walk back to Rome centre.`, a `Left out:` line naming
    the sights by reason (`11 sights not within the 3 h budget (...)`; `6 sights over the 8-sight
    cap (...)`), `WALK_NOTE` and `DISCLAIMER`. Empty tours print the note, `WALK_NOTE` and
    `DISCLAIMER`.
- `backend/src/types.ts`: `WalkingTourStop`, `WalkingTourLeg`, `WalkingTourPoint`,
  `WalkingTourLeftOut`, `WalkingTourResult`.
- `backend/src/server.ts`: `walking_tour` registered as a text-only tool (`readOnlyHint: true`,
  `openWorldHint: false`, no `_meta.ui`), schema `{ city, hours? }` (`city` required, `hours`
  min 0.25, max 12), `structuredContent` = the result plus `dataQuality`, `PlanError`s returned
  as `isError`.
- Tests: `backend/test/trip-walking-tour.test.ts` (12 tests): tool registration; Rome at the
  default 3 h (exact stops, legs, return leg, totals, text lines, structured keys); every leg
  recomputed from the shipped coordinates and 5 km/h; budget monotonicity and the 0.94 h / 0.93 h
  boundary; city resolution by id, alias and typo; unknown city, blank city and bad hours (engine
  and schema); tiny budget; the 8-sight cap with left-out names; a city with no sights; unusable
  coordinates; greedy skip and tie-breaks on synthetic cities; and a sweep over all 198 cities at
  7 budgets (0.25, 0.5, 1, 2, 3, 6, 12 h) checking counts, duplicates, cap, budget, reconciled
  totals and the return leg.
- Docs and scripts: README (feature bullet, tool table, how-it-works paragraph), `backend/README.md`,
  `docs/ARCHITECTURE.md`, `docs/EXAMPLES.md` (a 9-line Rome block) with `scripts/check-examples.mjs`,
  `scripts/smoke.mjs` (tool list now 17, read-only loop, the tool count 16 → 17, and walking_tour
  smoke calls), `scripts/quickstart-check.mjs` and `scripts/web-demo-check.mjs` tool lists,
  `CLAUDE.md`, `CHANGELOG.md`, `STATUS.md`, and the live-off snapshot (the tools list gained only
  `walking_tour`; no recorded answer changed).

## Design notes

- The hours budget counts walking **and** the dataset's typical visit time at each sight. A
  walking-only budget would be 15 km for the default 3 h and almost never bind inside city
  sight clusters; counting visits makes the budget a real planning constraint, and `walkHours`,
  `visitHours` and `totalHours` are all reported so either figure is visible.
- The return leg is counted in the budget: a loop must leave enough time to walk back to the
  centre, so `totalHours` is the whole circuit.
- The cap is 8 stops: cities ship 12–16 sights, and a loop past 8 stops is no longer a short
  walking tour. Every sight not on the tour is still named in `leftOut` and in the text, with the
  reason.
- Start and end are the city centre from the dataset (`lat`/`lon`), not a sight, so the loop is
  symmetric and needs no extra start parameter.

## Verification (2026-12-26, cache copy under `~/.cache/vibe-r13/r39-trip-walking-tour/`, Node 24)

- `npx tsc --noEmit` in `backend/`: exit 0, no errors.
- `node --import tsx --test test/trip-walking-tour.test.ts test/live-off.test.ts
  test/trip-nearby-sights.test.ts test/trip-collection.test.ts test/trip-optimize-order.test.ts`:
  **51 pass, 0 fail** (12 of them the new walking-tour tests; the live-off snapshot test passes with
  only `walking_tour` added to the tools list, 16 → 17 tools).
- `node --import tsx --test test/limits.test.ts test/edgecases.test.ts test/hostile.test.ts
  test/provenance.test.ts test/live.test.ts test/allow-origin.test.ts`: **33 pass, 0 fail**.
- `node --import tsx --test` on the other tool test files (bestmonths, compare, packing,
  export-csv, export-html, ics-day, trip-check-trip, trip-fit-budget, trip-budget-breakdown,
  trip-daytrips, trip-find-sight, trip-suggest-trip): **123 pass, 0 fail**.
- `node scripts/validate-data.mjs`: `OK: 198 destinations, 2783 points of interest in 65 file(s).`
- `node --test scripts/test/docs-counts.test.mjs scripts/test/source-citations.test.mjs`:
  **8 pass, 0 fail**.
- `docs/EXAMPLES.md` walking_tour block checked against `walkingTourSummary(walkingTour({ city:
  'Rome' }))`: 8 checked lines (the disclaimer line is filtered by the checker), 0 missing.
- Blocked by the shared queue: `npm run build -w backend && npm run validate:data && npm run
  smoke && npm run examples` and the full `node --import tsx --test test/*.test.ts` were submitted
  through `sh ~/.cache/vibe-r13/heavy.sh trip ...` and sat waiting **over 40 minutes** with no slot
  because the machine load stayed 85–190 (Dota 2 + Steam at 125–175% CPU, other agents' jobs);
  `heavy.sh` only starts below load 80. Per the 20-minute time-box these four gates (build, smoke
  with 17 tools, examples, the full backend suite) did not run here and must be run by the lead
  after the merge. The scripts (`scripts/smoke.mjs` tool list and walking_tour calls,
  `scripts/quickstart-check.mjs`, `scripts/web-demo-check.mjs`, `scripts/check-examples.mjs`) are
  updated and were not executed; `npm run web:build`/`web:check` were not run either.

## Not changed, on purpose

- No dataset change: 198 cities, 2783 sights and 145 rail links are unchanged.
- No view change: the tool is text only.
- No CLI flag and no new data fields.
