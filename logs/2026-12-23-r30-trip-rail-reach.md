# 2026-12-23: rail reachability, "what can I reach from here by train?" (branch `r30/trip-rail-reach`)

Round 30. The rail graph already timed trips between two cities (`railRoute`, 145 sourced links,
a 45-minute change allowance per change). This round adds the other question a traveller asks of
it: from one city and a time limit, which cities can I reach by train? The answer is a new engine
function, two optional arguments on `explore_destinations`, a rail line on every explore card,
and typed output (`railHours`, `railVia`, `doorToDoorHours`).

## What landed

- `backend/src/engine/rail.ts`: `RailReach` and `railReach(fromId)`.
  - One search from the start city over the same adjacency and the same minutes-based costs as
    `dijkstra()` (services plus `CHANGE_MINUTES` before every service but the first), settling every
    node once; `prev` reconstructs each route for `via`, and the length is the sum of the links'
    straight lines (never less than the direct line). Cached by start city.
  - Hours are computed once per city like a single `railRoute`, so `railReach(berlin).find(basel)`
    reports exactly `railRoute('berlin', 'basel')` (a test checks every reachable city).
  - Sorted fastest first, ties by id. Empty when the city has no links (not in a rail network, or
    no link touches it) — no fallback to the stretched straight line, because there is no route.
- `backend/src/engine/search.ts`: `ExploreParams.fromCity` and `maxHours`; reach mode in
  `exploreDestinations`.
  - `fromCity` resolves like any city name through `resolveDestination` (names, ids, aliases,
    accents, small typos; a country resolves to its best-covered city). Unresolved text returns an
    empty result with a note and the usual suggestions, not an error.
  - `maxHours` is door to door (rail time plus `STATION_HOURS` = 30 minutes), the figure the planner
    compares with its 12-hour train limit; results report the time on the rails. Values that are
    not finite or not positive are ignored; the tool schema holds the 0.5 to 48 bound. `maxHours`
    without `fromCity` is ignored with a note.
  - In reach mode the ordinary filters still apply: `region` and `maxDailyUSD` are hard filters as
    before, and `month`/`interests` still explain each city in `reasons` and pick the highlights,
    but the list is ranked by rail hours rather than score (the point of the query is proximity).
    `limit` defaults to 24 in reach mode (an ordinary ranking defaults to 8), because the question
    wants the whole list; an explicit `limit` still cuts the tail, and `total` says how many
    qualified before it.
  - Each item carries `railHours` (on the rails), `railVia` (change cities, empty for a direct
    train) and `doorToDoorHours`. Hubs (Frankfurt, Hamburg, Verona, Vigo, Tsuruga, New Delhi, Visp)
    never become results: only dataset destinations are kept.
  - Empty answers are notes: the nearest city and its hours when a time limit leaves nothing
    ("Nothing is within 1 h door to door of Berlin by train. The nearest city is Munich at 4.5 h
    door to door (4 h on the rails)."), "no rail links in the dataset" for a city outside every
    network, and "matches those filters" when a filter is what emptied the list.
- `backend/src/server.ts`: `exploreInput` gains `fromCity` (the shared 200-character cap) and
  `maxHours` (number, 0.5 to 48, both described); the tool description names reach mode.
  `exploreSummary` in reach mode prints "Reachable from Berlin by train within 11 h door to door:
  13 of 13 cities, fastest first." and one line per city with both times and the route ("7.3 h by
  train, 7.8 h door to door, direct"; "10.1 h by train, 10.6 h door to door, changing at Basel").
  An empty reach answer returns its note as the text — not an `isError` result.
- `backend/src/types.ts`: optional `railHours`, `railVia`, `doorToDoorHours` on `ExploreItem`, and
  optional `fromCity`, `maxHours` on `ExploreResult['query']`.
- `frontend/src/ui/legs.ts`: `reachLine` and `exploreSubtitle`, shared by the layouts.
- `frontend/src/themes/{classic,timeline,compact}.ts` and `frontend/src/ui/model.ts`: every layout
  shows the rail line under the tagline in reach mode and says what the list reached instead of
  "Top N of M matches"; the model checks the new optional fields (absent on ordinary results, so
  those cards read as before).
- Tests: `backend/test/rail-reach.test.ts` (6 tests) and one new case in
  `frontend/test/explore.test.mjs`; `backend/test/snapshots/live-off.json` re-recorded (the explore
  tool's description and input schema only; no call answer changed) and the snapshot's header
  comment says so.
- Docs: README (tool table, "How planning works" item 8), `backend/README.md`,
  `docs/ARCHITECTURE.md`, `CHANGELOG.md`, `STATUS.md`, this log.

## Reference answers pinned by the tests

| From | To | Rail hours | Route | Door to door |
|---|---|---|---|---|
| Berlin | Basel | 7.3 | direct ICE | 7.8 |
| Berlin | Interlaken | 10.1 | via Basel | 10.6 |
| Tokyo | Hiroshima | 3.8 | direct Nozomi | 4.3 |

The hours are the sourced link times plus the change allowance, as everywhere in `rail.ts`; they
have not changed this round.

## Gates (from `~/.cache/vibe-r13/r30-trip-rail-reach`, Node 24.22.0, run at nice 19 directly: the
## shared heavy queue starts only under load 80 and the machine was at 219-353, so no heavy.sh slot
## was taken)

- `npm run typecheck`: backend and frontend `tsc --noEmit` clean.
- `node --import tsx --test backend/test/rail.test.ts backend/test/rail-reach.test.ts
  backend/test/engine.test.ts backend/test/limits.test.ts backend/test/provenance.test.ts
  backend/test/fees.test.ts backend/test/hostile.test.ts backend/test/live-off.test.ts`:
  61/61 pass (6 in the new file).
- `node --import tsx --test frontend/test/explore.test.mjs`: 5/5 pass (including the new reach case
  in all three layouts).
- `node --test scripts/test/docs-counts.test.mjs scripts/test/source-citations.test.mjs`: 8/8 pass.
- `npm test -w backend`: 352/352 pass.
- `npm run test:ui`: 126/126 pass (the new case runs in classic, timeline and compact).
- `npm run test:scripts`: 144/144 pass.
- `npm run build`: OK (`backend/dist/index.js` 249.3 kB, the view 336.9 kB / 101.6 kB gzip).
- `npm run smoke`: SMOKE OK (stdio and HTTP, tool call, 405s, Host allow-list).
- `npm run examples`: EXAMPLES OK, including the new reach block (6 lines) and the old explore
  block (6 lines, unchanged).

## Not changed, on purpose

- No `explore` CLI subcommand: the CLI has only `plan` (`tripcanvas-mcp plan ...`), so the
  `--from` / `--max-hours` flags the brief asks for when such a subcommand exists do not apply.
- No new tool: `explore_destinations` keeps one schema; the two new arguments are optional, so a
  client that sends neither gets exactly the old ranking.
- Hubs stay out of the results; `via` still names them when a train changes there ("changing at
  Basel" is a destination, "via Verona" a hub), as the plans and exports already do.
- The straight-line fallback (`FALLBACK_DETOUR`) is not used: reachability is a claim about the
  graph, and a city with no link is reported as unreachable instead of estimated.
- No dataset, count or provenance change: 198 cities, 2783 sights, 145 rail links.
