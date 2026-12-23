# 2026-12-24: what else is near this city? — `nearby_sights` (branch `r35/trip-nearby-sights`)

Round 35. Every sight and city in the dataset already carries coordinates, and `maps.ts` uses them
for KML, GPX and GeoJSON, but nothing answered "what else is near this city?" by distance: the
planner's day trips only follow the rail graph. This round adds a read-only, text-only MCP tool
`nearby_sights` that lists the sights of other covered cities within a straight-line radius of one
city's centre, nearest first, with the distance and the train hours where the rail graph links the
two cities.

## What landed

- `backend/src/engine/nearby.ts` (new): `nearbySights(params, dests?)` and
  `nearbySightsSummary(result)`.
  - `city`: resolved with `resolveDestination`, so names, ids, aliases, accents and small typos
    work ("Kyoto", "kyoto", "Kioto", "Kyotoo"); a city not in the dataset is a `PlanError` with
    close matches, the same message `day_trips` gives ("Not in the TripCanvas dataset yet:
    Atlantis. Did you mean: Athens, Lucerne, Tunis?"). A blank city is refused
    ("Give a city to look around, for example Florence.").
  - `radiusKm`: straight-line (haversine) kilometres from this city's centre, 1 to 1000, default
    150 (`NEARBY_DEFAULT_RADIUS_KM`). The schema refuses out-of-range values; the engine throws a
    `PlanError` for a non-finite or out-of-range value too. The radius is inclusive: a sight
    exactly at the distance is in.
  - `limit`: 1 to 50 whole numbers, default 15 (`NEARBY_DEFAULT_LIMIT`). The schema refuses
    out-of-range and non-integer values; the engine validates the same way.
  - For every destination other than the resolved city (the city's own sights are left out), each
    sight is measured from the city's centre with `haversineKm` (`geo.ts`) to the sight's own
    `lat`/`lon`; sights beyond the radius are skipped. Sights are sorted nearest first on the
    unrounded distance; ties go by city name, then sight name, then id. `distanceKm` is rounded to
    0.1 km (`round(raw, 1)`).
  - `trainHours`: the one-way time from `railReach(from.id)` for the sight's city, the same
    typical rail-graph duration `day_trips` reports (`hours` on the rails, no station access);
    omitted when the rail graph has no route between the two cities (a city off the graph such as
    Bratislava or San Marino, or a city with no rail links). Hubs in `railReach` are simply not
    cities here.
  - Result: `{ city: { name, country }, radiusKm, sights, total }`, where each sight is
    `{ id, name, city, country, distanceKm, trainHours? }` and `total` is how many matched before
    `limit` cut the list (for the text only).
  - Text: a numbered list, `Sights near Kyoto within 150 km from other cities, nearest first
    (showing 15 of 28):` (or `(28)` when nothing was cut), one line per sight
    (`1. Minoo Park and Waterfall (osaka-minoo-park), Osaka, Japan. 32.2 km from Kyoto, 0.5 h by
    train.`; `, 0.5 h by train` only when `trainHours` exists), then `NEARBY_NOTE` (straight-line
    distances, typical rail-graph durations, shown only where a rail link exists) and `DISCLAIMER`.
    Nothing in range is `No sights from other cities are within 1 km of Kyoto. Try a larger radius
    (up to 1000 km).` plus `DISCLAIMER`, not an error.
- `backend/src/server.ts`: `nearby_sights` registered after `best_months` (text only, no
  `_meta.ui`, like `compare_trips`, `day_trips` and `find_sight`), `readOnlyHint: true`,
  `openWorldHint: false`. Input `{ city: short() (required), radiusKm: 1..1000 optional, limit:
  integer 1..50 optional }`. `structuredContent` is exactly `{ city, radiusKm, sights }` plus
  `dataQuality`; `total` stays out of it.
- Tests: `backend/test/trip-nearby-sights.test.ts` (10 tests): tool schema, annotations and no
  view; Kyoto at the default 150 km (15 of 28, exact ids and order, first two sights exact, every
  distance recomputed from the dataset and every `trainHours` equal to `railReach`/`railRoute`,
  own Kyoto sights excluded, exact header and first rows, note and disclaimer); radius filter
  (33 km keeps only Osaka's nearest, 36 km adds Nara's Heijō Palace, Milan reaches Lugano and
  Zermatt with their rail hours); limit (3 of 28, max 50 lists all 28, default 15); `trainHours`
  omitted when no rail link (Vienna to Bratislava, Florence to San Marino, with exact text); no
  results (Kyoto at 1 km, Paris at 150 km, empty list and message, not an error); unknown city
  error with close matches and blank city refused; resolution by name, id, alias, typo, accented
  alias and country; a synthetic dataset pinning own-sight exclusion, inclusive boundary, tie
  order (city, sight name, id) and limit after sort; engine and schema validation for radius and
  limit boundaries.
- Snapshots: `backend/test/snapshots/live-off.json` re-recorded — only the tools list gained
  `nearby_sights`; every recorded answer is byte-identical.
- Scripts: `scripts/smoke.mjs` (tool list now eleven, annotations, a real Kyoto call, a no-result
  call, an unknown-city error, HTTP tool count 10 -> 11), `scripts/quickstart-check.mjs`
  (expected tools), `scripts/web-demo-check.mjs` (exact tool list now eleven; host.js budget
  175 -> 180 kB because the new tool takes host.js to 175.5 kB, first load 213.0 kB of the
  215 kB ceiling), `scripts/check-examples.mjs` (a `nearby_sights` example with `limit: 5`).
- Docs: README (feature bullet, tools table row, paragraph after `find_sight`),
  `backend/README.md` (eleven tools, table row, paragraph), `docs/ARCHITECTURE.md` (engine list,
  eleven tools), `docs/EXAMPLES.md` (a `nearby_sights` block), `CHANGELOG.md`, `STATUS.md`, this
  log.

## Reference answers pinned by the tests

| Call | Result |
|---|---|
| `nearby_sights { city: 'Kyoto' }` | 15 of 28 sights within 150 km, Osaka and Nara only; first `osaka-minoo-park` Minoo Park and Waterfall, 32.2 km, 0.5 h by train; then `nara-heijo-palace`, 35.7 km, 0.6 h |
| `nearby_sights { city: 'Kyoto', radiusKm: 33 }` | `osaka-minoo-park` only |
| `nearby_sights { city: 'Kyoto', radiusKm: 36 }` | `osaka-minoo-park`, `nara-heijo-palace` (2) |
| `nearby_sights { city: 'Kyoto', limit: 3 }` | header `(showing 3 of 28)`, first three as above plus `nara-todai-ji` 36.4 km |
| `nearby_sights { city: 'Kyoto', radiusKm: 1 }` | empty list, `No sights from other cities are within 1 km of Kyoto. Try a larger radius (up to 1000 km).` |
| `nearby_sights { city: 'Paris' }` | empty list within 150 km |
| `nearby_sights { city: 'Vienna', radiusKm: 60 }` | Bratislava sights, first `bratislava-devin-castle` 45 km, no `trainHours` (Bratislava is not on the rail graph) |
| `nearby_sights { city: 'Florence' }` | 15 San Marino sights (15), first `san-marino-porta-della-rupe` 97.2 km, no `trainHours` |
| `nearby_sights { city: 'Milan' }` | Lugano (train 1.3 h) and Zermatt (train 6.9 h) |
| `nearby_sights { city: 'Atlantis' }` | error: `Not in the TripCanvas dataset yet: Atlantis. Did you mean: Athens, Lucerne, Tunis?` |

## Decisions

- Distance is from the city's centre to each sight's own coordinates (`Poi.lat`/`lon`), as the
  brief says ("sights ... within the straight-line distance (haversine) of this city's centre"),
  not centre to centre; the filter and the reported `distanceKm` are the same haversine figure.
- Sorting uses the unrounded distance so order is stable; ties go by city name, sight name and
  id. `distanceKm` is rounded to 0.1 km in the output.
- `trainHours` comes from one `railReach(from.id)` call per request (not a search per city),
  whose hours equal `railRoute(from, to).hours`; it is omitted, not null, when the sight's city
  is not reachable on the graph. No station allowance is added, matching `day_trips`'s `hours`.
- `total` is kept on the engine result for the text's "(showing N of M)" and left out of
  `structuredContent`, whose shape is exactly the brief's `{ city, radiusKm, sights }` plus the
  usual `dataQuality` (as `find_sight` does with its `total`).
- No `kind` field: the brief pins the shape.
- A radius with nothing in it is an empty list with a message, not an error, like `day_trips`
  with nothing in range; an unknown city is still an error with close matches.

## Gates (from `~/.cache/vibe-r13/r35-trip-nearby-sights`, Node 24.22.0, at nice 19)

- `npm run typecheck`: backend and frontend `tsc --noEmit` clean.
- `node --import tsx --test backend/test/*.test.ts` (via `heavy.sh trip`): 478 tests, 478 pass,
  0 fail (10 in `trip-nearby-sights.test.ts`).
- `node --import tsx --test frontend/test/*.test.mjs`: 143 pass, 0 fail.
- `node --test scripts/test/*.test.mjs`: 144 pass, 0 fail.
- `node --import tsx --test infra/cloudflare/test/*.test.mjs`: 5 pass, 0 fail.
- `npm run build` (view 340.24 kB, 102.88 kB gzip; backend bundle `backend/dist/index.js`
  330.6 kB), then `node scripts/smoke.mjs`: `SMOKE OK` (eleven tools, `nearby_sights` called over
  stdio, HTTP transport, eleven tools listed by the SDK client).
- `node scripts/check-examples.mjs`: all blocks ok, `EXAMPLES OK` (16 tool examples including
  `nearby_sights`, 3 CLI blocks).
- `npm run web:build` then `npm run web:check`: `web demo OK` (host.js 175.5 kB of the new
  180 kB budget, first load 213.0 kB of the 215 kB ceiling, eleven tools listed in the page; no
  outside requests, no CSP violations, no page errors).
- `node scripts/quickstart-check.mjs`: 7 README commands and 4 checks passed (tools list
  includes `nearby_sights`).

## Not changed, on purpose

- No web view or frontend change: `nearby_sights` has no UI resource (`_meta.ui` stays
  undefined), and the view's layouts and snapshots are untouched.
- No CLI subcommand: the brief is the MCP tool; `nearbySights` and `nearbySightsSummary` are
  exported for a CLI later.
- `plan_trip`, `export_trip`, `explore_destinations`, `compare_trips`, `day_trips`, `find_sight`,
  `packing_list`, `best_months` and `budget_breakdown` inputs and text are untouched; no golden
  moved.
- No dataset, count or provenance change: 198 cities, 2783 sights and 145 rail links.
