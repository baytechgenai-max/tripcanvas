# 2026-12-26: rail routes between two cities — `rail_options` (branch `r39/trip-rail-options`)

Round 39. `plan_trip` times train legs, `explore_destinations` (with `fromCity`) and `day_trips`
list what a train reaches from one city, and `nearby_sights` quotes a train time beside a sight.
Nothing answered the direct question: "how do I get from city A to city B by rail?" This round
adds a read-only, closed-world, text-only MCP tool `rail_options`: the direct train links in the
shipped rail graph first, then every one-change route via a hub that has a direct link to both
cities, fastest first, each with hours on the rails, distance in km and notes. No new data: the
145 sourced links already in `backend/src/engine/rail.ts` (`RAIL_LINKS`, the citation record in
`data/sources/2026-12-21-rail.json`).

## What landed

- `backend/src/engine/rail.ts` (additive only — no change to any existing route or time):
  - `railLinkHours(a, b)` — the direct link's hours from `RAIL_LINKS`, or undefined when there is
    no link (so an option can never be built from anything else).
  - `railNeighbours(id)` — node ids with a direct link to `id`, in `RAIL_LINKS` order.
  - `railNodeName(id)` — the old internal `nodeName` ("hoi-an" -> "Hoi An"), now exported.
  - `railPath(fromId, toId)` — the node path of the graph's fastest route (the path `dijkstra`
    already computes is cached beside `railRoute`); used to rebuild the multi-change `fastest`
    route leg by leg, so its hours stay exactly `railRoute`'s.
- `backend/src/engine/railoptions.ts` (new): `railOptions(params, dests?)`,
  `railOptionsSummary(r)`, constants `RAIL_OPTIONS_DEFAULT_LIMIT = 5`,
  `RAIL_OPTIONS_MAX_LIMIT = 10`, `RAIL_CHANGE_MINUTES = 45` (from rail.ts's `CHANGE_HOURS`), and
  `RAIL_OPTIONS_NOTE` (typical durations, 45 min per change, straight-line distances, not a
  timetable).
  - `from` / `to`: resolved with `resolveDestination` first (names, ids, aliases, small typos,
    countries, each noted as elsewhere in the toolkit), then against the 11 rail-graph hubs that
    are not destinations (`delhi`, `frankfurt`, `hamburg`, `verona`, `vigo`, `visp`, `tsuruga`,
    `taichung`, `tainan`, `kaohsiung`, `hualien`; exact name, id with spaces, `New Delhi` and
    `Frankfurt am Main` aliases, and a unique prefix covering half the name). A hub is returned as
    `{ id, name, hub: true }`; a destination as `{ id, name, country }`. Unknown cities are
    `PlanError`s with up to four close matches from destinations and hubs
    (`Not in the TripCanvas dataset yet: Frankfort. Did you mean: Frankfurt?`); blank fields name
    what is missing (`Give a city to start from, for example London.`).
  - Same city (`from.id === to.id`, after resolution): `status: "same-city"`, `options: []`, a
    plain message, not an error.
  - `limit`: optional whole number 1 to 10 (default 5), caps the one-change routes only; direct
    links are always listed. Engine and schema both enforce it
    (`limit must be a whole number from 1 to 10.`).
  - `options`: all direct links first (one at most in the shipped graph), then every common
    neighbour of the two cities that has a direct link to both (at most 9: Basel-Zurich), sorted
    by whole-minute total then hub display name (Paris-Milan's 8.15 h tie: Basel before Zurich;
    Berlin-Budapest's 11.8 h tie: Munich before Prague), cut to `limit`. Each option is
    `{ changes, via, legs, hours, km, notes }`:
    - `changes`: 0 or 1; `via`: change cities in order (`[]` for a direct link); `legs`: one
      `{ from, to, hours, km }` per direct service, hours straight from `RAIL_LINKS`, km the
      whole-km haversine between the two nodes.
    - `hours`: direct services plus 45 min per change, rounded to a tenth from whole minutes the
      way `rail.ts` does (London-Paris via Brussels: 2 h + 45 min + 1.4 h = 4.15 -> 4.2 h).
    - `km`: the legs' km summed, never less than the direct line (same rule as `railRoute`).
    - `notes`: where to change (`Allow about 45 min for the change at Brussels.`); how much faster
      or slower than the direct service when there is one (`1.9 h slower than the direct service.`
      / Munich-Venice via Verona: `1.6 h faster than the direct service.`); and
      `X is a rail hub in the dataset, not a destination city.` when the change is a hub.
  - `totalOneChange`: how many one-change routes the graph has before `limit`; a cut adds a note
    (`Showing the 5 fastest of 9 one-change routes in the dataset (limit 5, up to 10); raise
    limit to see more.`).
  - `fastest`: the rail graph's fastest route when it needs two or more changes (381 of the 633
    same-network destination pairs), rebuilt from `railPath` + `railLinkHours`, with `changes >=
    2`, `via`, `legs`, `hours` equal to `railRoute`'s and `km` the legs summed. It is never mixed
    into `options`. In `status: "changes-only"` (no direct and no one-change route) it is the
    answer; when options exist anyway (15 pairs, e.g. Munich-Naples: one change at Venice 14.8 h
    against two changes via Verona and Florence 11.2 h) a note says it is faster.
  - `status`: `ok` (at least one option), `changes-only` (no option, `fastest` present),
    `no-route`, `same-city`.
  - `no-route`: never an invented link. Different networks (Tokyo-Paris): names both networks
    (Japan, Europe) and says the dataset has no link between them, then lists what the rail graph
    does reach from each end (`From Tokyo the rail graph reaches 7 places, fastest Hakone (1.4 h),
    Kyoto (2.2 h), Kanazawa (2.5 h) and 4 more.`). One end off the network (Tokyo-New York): says
    it is not on a rail network and quotes the coverage (`the dataset carries rail for 58
    destination cities in Japan, Korea, China, Taiwan, India, Morocco, Vietnam and Europe`), then
    what the other end reaches. Neither on a network: says neither is, and nothing else. A
    same-network pair with no graph route (a fallback for future data) is also `no-route` with a
    note.
  - Text (`railOptionsSummary`): one numbered line per option
    (`1. Direct: London to Paris, 2.3 h, 344 km. No change of train.` /
    `2. One change at Brussels: London to Brussels (2 h), then Brussels to Paris (1.4 h); 4.2 h on
    the rails including 45 min for the change, 582 km. Allow about 45 min for the change at
    Brussels. 1.9 h slower than the direct service.`), the notes, `RAIL_OPTIONS_NOTE` and
    `DISCLAIMER`. A multi-change route prints as `1. Two changes at Paris and Milan: ...`. No route
    and same city print their own plain first line; the rail caveat is left off when no rail hours
    are quoted.
- `backend/src/types.ts`: `RailPlace`, `RailOptionLeg`, `RailOption`, `RailOptionsStatus`,
  `RailOptionsResult`.
- `backend/src/server.ts`: `rail_options` registered after `collection` (`readOnlyHint: true`,
  `openWorldHint: false`, no view). Input schema `{ from, to, limit? }` (from/to: short strings,
  required; limit: integer 1-10 optional). `structuredContent` is the engine result (including
  `notes` and `fastest`, as `day_trips` does) plus `dataQuality`.
- Tests:
  - `backend/test/rail-options.test.ts` (new, 13 tests): London-Paris exact options, legs, km and
    text; no-direct routes (Edinburgh-Amsterdam, Fez-Marrakech, Hanoi-Ho Chi Minh City); hubs at
    either end and as the change (Frankfurt, New Delhi, Hualien, Vigo, Verona prefix, Frankfurt am
    Main); the one-change route faster than its direct link (Munich-Venice); multi-change fastest
    (Amsterdam-Rome changes-only; Munich-Naples ok + fastest); limit, cut note and tie breaks
    (Basel-Zurich 9, Paris-Milan, Berlin-Budapest); same city; unknown and blank input, hostile
    echo; typo and country notes; no route in all three shapes plus a label for every network;
    **every one of the 633 same-network destination pairs** checked against the graph (legs are
    `RAIL_LINKS` entries with their hours, km = legs summed, ordering, counts, `fastest` equals
    `railRoute` when 2+ changes or is absent otherwise, the graph fastest is always listed, and
    the reverse direction gives the same options reversed); **every cross-network or off-network
    ordered destination pair** (37k+) is `no-route` with no option and no `fastest`; constants and
    the 45-minute allowance.
  - `backend/test/trip-rail-options.test.ts` (new, 6 tests): registration and schema (from, to,
    limit, read-only, closed-world, no view, description); London-Paris over MCP (text equals the
    summary, structuredContent equals the engine result plus `dataQuality`, 145 of 145 rail links,
    direct link first, every leg from the graph); hubs and limit over MCP, changes-only, fastest;
    same city, no route and unknown-city errors over MCP; schema refusals and hostile input;
    every returned leg is a shipped link and repeated calls are byte-identical.
- Snapshots: `backend/test/snapshots/live-off.json` gained only the `rail_options` tool (its
  description and input schema); every recorded answer is byte-identical.
- Scripts: `scripts/smoke.mjs` (tool list, annotations, a London-Paris call asserted option by
  option, Amsterdam-Rome changes-only, Tokyo-Tokyo same city, Tokyo-Paris no route, Frankfort
  error, HTTP client lists 17), `scripts/quickstart-check.mjs` and `scripts/web-demo-check.mjs`
  (tool lists), `scripts/check-examples.mjs` + `docs/EXAMPLES.md` (a 5-line `rail_options` block).
- Docs: README (a feature bullet, the tools table row, a paragraph after `collection`; the
  leftover `<<<<<<<`/`=======`/`>>>>>>>` merge-conflict block from round 38's README commit is
  resolved, keeping the collection bullet and the fuller "Take it with you" bullet), backend/README
  (intro count and tools table, paragraph), docs/ARCHITECTURE (engine list, seventeen tools),
  CHANGELOG (Tools), CLAUDE.md (engine list), STATUS.md, this log.

## Decisions

- **Only the shipped links exist.** Every leg's hours come from `railLinkHours` (`RAIL_LINKS`);
  one-change routes exist only for common neighbours of the two cities; `fastest` is rebuilt from
  `railPath` of `railRoute`. No straight-line fallback (`trainTrip`'s `FALLBACK_DETOUR`) is ever
  offered as a rail route here: if the graph cannot link two cities, the answer is `no-route`.
- **Direct links first, even when a change is faster.** The brief asks for direct links first,
  then one-change routes. Munich-Venice is the one pair (of 375 one-change routes beside a direct
  link) where a change beats the direct link (7.4 h via Verona against 9 h direct): the direct
  link stays first and the option notes say `1.6 h faster than the direct service.`
- **A one-change limit, not a total limit.** `limit` (1-10, default 5) caps only the one-change
  routes so the direct link is never crowded out; the shipped graph's maximum is 9 (Basel-Zurich),
  so limit 10 always shows everything and a cut note can never hide a route permanently.
- **`changes-only` and `fastest`.** 366 same-network pairs have no direct link and no common
  neighbour; 15 more have options but a quicker 2+-change route. The graph's fastest route is
  honest and useful, so it is returned as `fastest` (never inside `options`) and the text prints
  it: as the numbered answer under "The fastest route on the rail graph needs N changes:", or as a
  note under an option list. `status` keeps the four outcomes distinguishable without parsing
  text.
- **Hubs are cities too.** The graph has 11 hubs that are not destinations (Frankfurt, Verona,
  Hamburg, Vigo, Visp, Tsuruga, Delhi, Taichung, Tainan, Kaohsiung, Hualien). A rail route tool
  that refused "Frankfurt to Berlin" would be wrong; hubs resolve after destinations (no hub name
  collides with a destination, tested through every pair) and are flagged `hub: true` and noted in
  the text.
- **Honest no-route.** Different networks, off-network cities, and (future data) unlinked
  same-network pairs each get their own sentence naming what the dataset carries and what the rail
  graph reaches from each end (`railReach`); no route is suggested across networks and no flight
  or drive is invented.
- **km is the legs summed.** Each leg is its whole-km haversine (the same straight-line measure
  `railRoute` uses); `km` adds them so the displayed numbers add up, and is never below the direct
  line. `RAIL_OPTIONS_NOTE` states that it is not track length.
- **Same city resolves through aliases and countries first**: `Lisboa` to `Lisbon` is same-city;
  `Italy` to `Rome` reads Italy as Rome (a note says so) and is same-city.
- **`structuredContent` keeps `notes` and `fastest`**, unlike `collection` (which dropped notes):
  the no-route and multi-change explanations are the answer and structured consumers need them.

## Gates (from `~/.cache/vibe-r13/r39-trip-rail-options`, Node 24.22.0, at nice 19)

- `npm run build`: frontend view 357.41 kB (106.13 kB gzip); backend `dist/index.js` 410.4 kB.
- `npm run typecheck`: backend and frontend `tsc --noEmit` clean.
- `node --import tsx --test backend/test/*.test.ts`: 586 tests, 586 pass, 0 fail (26.9 s; 19
  new: 13 in `rail-options.test.ts`, 6 in `trip-rail-options.test.ts`). Adjacent suites re-run on
  their own: `rail.test.ts`, `rail-reach.test.ts`, `short-rail.test.ts`, `live-off.test.ts`,
  `limits.test.ts`, `provenance.test.ts` — 41 pass, 0 fail.
- `npm run validate:data`: `OK: 198 destinations, 2783 points of interest in 65 file(s).`
- `node scripts/smoke.mjs`: `SMOKE OK` (17 tools; `rail_options: London to Paris, 3 options;
  Amsterdam to Rome fastest 15.2 h with 2 changes`; same city, no route and the Frankfort error
  asserted; HTTP SDK client lists 17 tools).
- `node scripts/check-examples.mjs`: `EXAMPLES OK` (`rail_options: 5 lines checked`).
- Not re-measured: `npm run web:build` / `web:demo-check` (no browser run; the new tool adds
  about 1.6 kB of description and schema to `host.js`, which was 190.8 kB of its 194 kB gzip
  budget and 228.3 kB of the 232 kB first-load ceiling after round 38) and the frontend, scripts
  and Worker suites (no frontend file changed; none of those tests lists the tools).

## Not changed, on purpose

- No dataset change: 198 cities, 2783 sights and 145 rail links are unchanged; no link was added
  or retimed.
- No CLI flag and no view change: the tool is text only, no frontend file changed, and existing
  tools' inputs, text and structured output are untouched (live-off snapshot diff: only the new
  tool in `tools`).
