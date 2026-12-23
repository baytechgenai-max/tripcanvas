# 2026-12-24: day trips by train, "what can I do as a day trip from Florence?" (branch `r32/trip-daytrips`)

Round 32. The rail graph already answered "what can I reach from here?" (`explore_destinations` with
`fromCity` and a door-to-door limit) and the planner times day trips inside a city. Nothing answered
the question a traveller asks first: from one city, which nearby cities make a day trip, and what
would I do there? This round adds a read-only, text-only MCP tool `day_trips`: every covered city
the rail graph reaches from one city within a one-way time limit, fastest first, with round-trip
hours, the route and the city's top sights. No view change: the answer is a numbered list plus
`structuredContent`.

## What landed

- `backend/src/engine/daytrips.ts`: `dayTrips(params, dests?)` and `dayTripsSummary(result)`.
  - `city` resolves like any city name through `resolveDestination` (names, ids, aliases, accents,
    small typos). An unknown city throws a `PlanError` naming close matches ("Not in the TripCanvas
    dataset yet: Atlantis. Did you mean: Athens, Lucerne, Tunis?"); an empty city asks for one.
  - `maxHours` is the **one-way** time on the rails, the same figure `railReach` reports: default 2
    (`DAY_TRIP_DEFAULT_HOURS`), capped at 6 (`DAY_TRIP_MAX_HOURS`; the engine clamps and adds a note,
    the tool schema refuses 0.5 to 6 outside that range). Reach is `railReach(from.id)` from
    `backend/src/engine/rail.ts` (145 sourced links, 45-minute change allowance), filtered to
    `hours <= maxHours` and to dataset destinations: hubs (Verona, Frankfurt, Hamburg ...) route
    trains but never become trips.
  - Each trip carries `city`, `country`, `hours` (one way on the rails), `roundTripHours` (2 x
    one-way: the outbound and return legs of a same-day trip), `route` (the change cities, empty for
    a direct train; the graph's `via`) and `sights`: the city's top 5 sights (the first ones in the
    data, which are the most iconic), as `{ id, name }`. Sorted fastest first, ties by city name.
  - A city with no rail links returns an empty list with a note ("Sydney has no rail links in the
    dataset, so there are no day trips by train from it."), not an error. A limit that leaves
    nothing also returns an empty list with the nearest day trip ("Nothing is within 1 h one way by
    train of Florence. The nearest day trip is Rome at 1.5 h one way (3 h round trip); check the
    timetable.").
  - The text is a numbered list, one line per trip:
    `1. Rome, Italy. 1.5 h by train one way, 3 h round trip, direct. Top sights: Colosseum and Roman Forum (rome-colosseum), ...`
    The header assumes a same-day return and says to check the timetable: the graph holds typical
    durations, and first and last train times are not modelled (no first/last train in the
    dataset, so none is invented). The standard disclaimer closes every non-error answer.
  - `DAY_TRIP_NOTE` is the same-day return and timetable sentence; `DAY_TRIP_SIGHTS` is 5.
- `backend/src/server.ts`: `day_trips` registered with `server.registerTool` (text only, no
  `_meta.ui`, like `compare_trips`), `readOnlyHint: true`, `openWorldHint: false`. Input
  `{ city: short() (required), maxHours: 0.5..6 optional }`; returns the numbered list and
  `structuredContent` `{ kind: 'day-trips', from, maxHours, trips, notes? }` plus `dataQuality`.
  An unknown city comes back as an `isError` result through `guarded()`.
- Tests: `backend/test/trip-daytrips.test.ts` (6 tests): tool schema and annotations; Florence at
  the default 2 h (Rome 1.5 / 3 h, Milan 1.9 / 3.8 h, both direct, 5 sights each from the dataset,
  Verona the hub left out, hours equal `railRoute`'s and round trip twice the one-way, text lines
  checked); `maxHours` filtering (3 h adds Venice and Naples, 5 h adds Lugano 4 h via Milan,
  1 h is empty with the nearest-trip note, schema refuses 7 / 0 / -1, engine caps 10 at 6 with a
  note); unknown city error with suggestions and id/alias/typo resolution; cities with no rail links
  (Sydney, Reykjavik) return an empty list with a message; every trip across five networks matches
  `railReach`/`railRoute`, is a destination, sorted fastest first, 3 to 5 sights.
- Snapshots: `backend/test/snapshots/live-off.json` re-recorded — only the tools list gained
  `day_trips`; every recorded answer is byte-identical. Header comment refreshed (and its mangled
  repeated lines tidied).
- Scripts: `scripts/smoke.mjs` (tool list now six, annotations, a real `day_trips` call from
  Florence and an unknown-city call, HTTP tool count 5 -> 6), `scripts/quickstart-check.mjs`
  (expected tools), `scripts/web-demo-check.mjs` (exact tool list now six; first-load ceiling
  205 -> 210 kB because `day_trips` in the server bundle takes host.js to 167.4 kB and the first
  load to 205.0 kB, noted in the comment), `scripts/check-examples.mjs` (example block added).
- Docs: README (tools table, the paragraph after it, the "Day trips by train" feature bullet,
  "How planning works" item 8), `backend/README.md` (six tools, table row, paragraph),
  `docs/ARCHITECTURE.md` (engine list, six tools), `docs/EXAMPLES.md` (a `day_trips` block),
  `CHANGELOG.md`, `STATUS.md`, this log.

## Reference answers pinned by the tests

| From | Limit (one way) | Trips (fastest first) |
|---|---|---|
| Florence | 2 h (default) | Rome 1.5 h (3 h round trip, direct), Milan 1.9 h (3.8 h, direct) |
| Florence | 3 h | + Venice 2.1 h (4.2 h, direct), Naples 2.8 h (5.6 h, direct) |
| Florence | 5 h | + Lugano 4 h (8 h round trip, via Milan) |
| Florence | 1 h | none: nearest Rome, 1.5 h one way (3 h round trip) |
| Sydney, Reykjavik | 2 h | none: no rail links in the dataset |
| Atlantis | 2 h | error: `Not in the TripCanvas dataset yet: Atlantis. Did you mean: Athens, Lucerne, Tunis?` |

The hours are the sourced link times plus the change allowance, as everywhere in `rail.ts`; they
have not changed this round.

## Decisions

- `maxHours` is one-way time on the rails, not round-trip and not door to door: with the default
  2 h Florence reaches Rome and Milan, which is the question the tool exists for (a round-trip 2 h
  default would leave Florence with nothing). `roundTripHours` is 2 x `hours` and the text says a
  same-day return is assumed.
- No first or last train is invented: the dataset models typical durations, not timetables, so the
  text says "check the timetable". The graph's `verified` flag is not surfaced per trip; the
  standard `dataQuality` note gives the verified link count, like `explore_destinations` reach mode.
- `route` is the list of change cities (empty for direct), the same data as `railVia` in explore
  reach mode, so a caller can render "direct" or "via Milan".
- Sights are the first 5 in the dataset's own order (the data files list sights most iconic first,
  as the planner's `rankPois` notes); no interests argument is taken, so nothing re-ranks them.
- Hubs are never trips; only dataset destinations are listed.

## Gates (from `~/.cache/vibe-r13/r32-trip-daytrips`, Node 24.22.0, at nice 19)

- `npm run typecheck`: backend and frontend `tsc --noEmit` clean.
- `node --import tsx --test test/*.test.ts` (backend, via `heavy.sh trip`): 405 tests, 405 pass,
  0 fail (6 in the new file).
- `node --import tsx --test frontend/test/*.test.mjs`: 138 pass, 0 fail.
- `node --test scripts/test/*.test.mjs`: 144 pass, 0 fail.
- `npm run build` (frontend single-file view + backend bundle `backend/dist/index.js` 291.6 kB),
  then `node scripts/smoke.mjs`: `SMOKE OK` (six tools, `day_trips` called over stdio, unknown city
  error, HTTP transport).
- `node scripts/check-examples.mjs`: all blocks ok, `EXAMPLES OK` (11 examples including
  `day_trips`).
- `npm run web:build` then `node scripts/web-demo-check.mjs`: `web demo OK` (first load 205.0 kB
  of the 210 kB ceiling, host.js 167.4 kB; six tools listed in the page; no outside requests, no
  CSP violations, no page errors).
- `node scripts/quickstart-check.mjs`: 7 README commands and 4 checks passed (tools list includes
  `day_trips`).

## Not changed, on purpose

- No web view or frontend change: `day_trips` has no UI resource (`_meta.ui` stays undefined), and
  the view's layouts and snapshots are untouched.
- No CLI subcommand: the brief is the MCP tool; `dayTrips` and `dayTripsSummary` are exported for a
  CLI later.
- `plan_trip`, `export_trip`, `explore_destinations` and `compare_trips` inputs and text are
  untouched; no golden moved.
- No dataset, count or provenance change: 198 cities, 2783 sights, 145 rail links.
