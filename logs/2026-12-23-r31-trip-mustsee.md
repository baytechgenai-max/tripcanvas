# 2026-12-23: must-see sights in `plan_trip` (branch `r31/trip-mustsee`)

Round 31. A traveller often knows one thing they must not miss ("the Colosseum", "Golden
Pavilion"). `plan_trip` had no way to say so: a sight the ranking did not pick was left out
silently, and a sight in a city the request did not name could not be asked for at all. This round
adds `mustSee`, up to 12 sight names or ids, resolved against the dataset and guaranteed in the
itinerary.

## What landed

- `backend/src/engine/search.ts`: `resolveSight(query, dests, prefer)` and `SightResolution`.
  Matching follows `resolveDestination`: `norm` (accents and punctuation ignored), exact id or
  name, word-boundary prefix (`"Louvre"` -> `Louvre Museum`, `"Vatican Museums"` ->
  `Vatican Museums and Sistine Chapel`), whole words inside the query, then `typoDistance` (one
  slip, two on names of 10+ characters, adjacent letters swapped counting once; the first letter
  must match). Keys include the parts of a combined name, so `"Colosseum"` and `"roman forum"`
  both find `Colosseum and Roman Forum`, and `"Golden Pavilion"` finds `Kinkaku-ji (Golden
  Pavilion)`. `prefer` (the cities already in the trip) wins ties: the same name in Athens and
  Naples picks the one in the trip; an unresolved query returns up to three suggestions as
  `Name (City)`.
- `backend/src/engine/planner.ts`:
  - `MAX_MUST_SEE = 12`, `PlanInput.mustSee?: string[]`. `normalize` keeps plain text cut to 200
    characters, reads the first 12 and warns about the rest; with none, `request.mustSee` is
    absent, so the echoed request and the trip id are byte-identical to before.
  - `planTrip` resolves each must-see against the dataset (after destinations, before routing),
    preferring the cities in the trip. A fuzzy read adds a `Read "<typed>" as <sight> (<city>).`
    warning. Unmatched text throws a `PlanError` naming every unmatched item (`Must-see not in the
    TripCanvas dataset: ...`, with suggestions when there are any), never dropped.
  - A sight whose city the request did not name appends that city at the end of the trip (after
    route ordering) with the warning `Added <City> to the end of the trip for the must-see ...`;
    `allocateDays` gives it at least one day, and a 13th city is a `PlanError`. The echo
    `request.mustSee` carries the resolved sight ids so a re-plan from the view keeps them.
  - `includeRequired` puts a must-see the usual grouping left out onto a day: an empty day (not
    the arrival day when another exists), a day trip with the other excursions when it lies
    outside town, otherwise the day whose stops are nearest and lightest. A must-see wins over the
    same id in `excludePois`.
  - `trimForMustSee` drops ordinary stops from the end of a day only when a must-see would
    otherwise make the day run past midnight; `timeDay` places stops in their time band as before
    and flags `mustSee: true` on the stop. A stop dropped for running past midnight is named with
    `(must-see)`.
  - If a must-see still cannot be timed even on a day of its own (a long train arriving into a
    one-day stay, or two full-day sights on one day), the city gets one more day (up to the
    60-day trip limit) with the warning `Added a day in <City> to fit the must-see ...`, and the
    city's days are rebuilt; the trip is then that many days long.
  - Closing days: `avoidClosedDays` lets a must-see move even when it is alone on its day and up to
    11 h of sights (instead of 9 h) and any distance (instead of 8 km); when it still cannot move
    it stays in with `<name> (must-see) is usually closed on <Day>, the day it is planned: swap it
    or check ahead.` `closedWarnings` (custom order) uses the same `(must-see)` wording.
- `backend/src/server.ts`: `mustSee` on `planInput` (so both `plan_trip` and `export_trip` take
  it): `list(short(), MAX_MUST_SEE)`, at most 12 strings of at most 200 characters; the tool
  descriptions mention it. `tripSummary` adds `Must-see: <name> (Day N, <City>); ...` after the
  day lines when any stop is flagged.
- `backend/src/engine/export.ts`: the Markdown stop line and the printable HTML stop row mark a
  must-see stop (`(must-see)` / `Must-see`). No golden moves: goldens have no must-see stops.
- The view: `PlannedStop.mustSee?: boolean` in `backend/src/types.ts`; `ui/model.ts` accepts the
  optional boolean; Classic, Timeline and Compact add `span.chip.must` reading `Must-see` after
  the price chip, styled with the accent colour in each theme's scoped CSS. `docs/UI.md` notes the
  chip.
- Tests:
  - `backend/test/mustsee.test.ts` (11 tests): a must-see already in the plan stays in once and
    flagged (rest of the plan identical, echo and re-plan keep it); one outside the plan is added,
    flagged, its city joins at the end with the warning, and a fixed 5-day trip gives it a day; a
    low-ranked must-see is placed and beats `excludePois`; names, ids, accents, typos, combined
    names and same-name sights in the requested city resolve; time of day kept (morning vs
    evening); closed on the only day stays in with the `(must-see)` note; closed on day 1 of two is
    moved to the open day; a must-see that cannot fit after a late arrival adds a day and says so;
    unknown text is a `PlanError` naming it; validation (non-array,
    non-string, 13 items refused by both tools; empty list is the same as none; 12 accepted; 13 in
    the engine reads 12 and warns); the MCP tool flags stops in `structuredContent`, lists them in
    the text, errors on an unknown sight, and marks the Markdown export.
  - `frontend/test/mustsee.test.mjs` (3 tests, one per layout): must-see stops carry the
    `Must-see` text and ordinary stops do not.
- Snapshots: `backend/test/snapshots/live-off.json` moved only in the two tool schemas (the new
  `mustSee` property) and the `plan_trip` description; every recorded answer is byte-identical.
  `frontend/test/snapshots/live-off-dom.json` is unchanged (no must-see in its trips).
- Docs: README (the tools note after the tool table, "How planning works" steps 1, 4 and 6),
  `backend/README.md`, `docs/ARCHITECTURE.md`, `docs/UI.md`, `CHANGELOG.md` (Planning and View),
  `STATUS.md`, this log.

## Decisions

- Must-see matching is a sight-level version of the city resolver rather than a new search: same
  normalisation, same typo thresholds, same "first letter must match" rule, same suggestion style.
  Combined names are split on `and`, `&`, `:`, `(` and dashes so a sight named
  "Colosseum and Roman Forum" answers to "Colosseum".
- An added city goes at the end, after route ordering, as the brief asks ("add it at the end and
  say so"); route optimisation still orders the cities the request named. A must-see that is
  closed on the only available day is kept (the traveller asked for it) with a clear note; when
  the city has another day it is moved there.
- The engine clamps and warns (more than 12 reads the first 12) while the schema refuses
  out-of-range input outright, matching days, travellers and interests.
- Only stops carry the flag in `structuredContent` (`mustSee: true`), as asked; the text summary
  derives the must-see list from the stops.

## Gates (from `~/.cache/vibe-r13/r31-trip-mustsee`, Node 24.22.0; the heavy queue was at load
## > 80, so the suites ran at nice 19 directly, as round 30 did)

- `npm run typecheck`: backend and frontend `tsc --noEmit` clean.
- `node --import tsx --test test/*.test.ts` (backend): 370 tests, 370 pass, 0 fail (11 in
  `mustsee.test.ts`).
- `node --import tsx --test frontend/test/*.test.mjs`: 132 pass, 0 fail (3 in
  `mustsee.test.mjs`).
- `node --test scripts/test/*.test.mjs`: 144 pass, 0 fail.
- `node --import tsx --test infra/cloudflare/test/*.test.mjs`: 5 pass, 0 fail.
- Built frontend + backend (view 337.54 kB, 101.71 kB gzip), then `npm run examples`: all 10
  blocks ok, `EXAMPLES OK` (the default `plan_trip` and export text is unchanged).
- `node scripts/smoke.mjs`: `SMOKE OK`.

## Not changed, on purpose

- No CLI flag for must-see (`tripcanvas-mcp plan` has no `--must-see`): the brief is the MCP
  argument and the planner.
- No must-see control in the view: the model passes `mustSee`, and the card marks which stops are
  must-see.
- No new dataset field or count: 198 cities, 2783 sights and 145 rail links are unchanged.
