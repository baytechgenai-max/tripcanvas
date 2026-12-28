# 2026-12-28: ready-made starter itineraries — `starter_itineraries` and the `starter-trip` prompt (branch `r47/starter-itineraries`)

Round 47. TripCanvas asked a new user to name cities and days before it gave them anything:
`plan_trip` needs `destinations`, `suggest_trip` needs a month and `explore_destinations` ranks
cities for a month, and the demo's starter trip (Tokyo → Kyoto → Osaka, 8 days) was fixed in the
page. This round adds a small set of ready-made **starter itineraries** a new user can start
from: nine named example trips across all six regions, each with the cities it visits in order,
its length in days and a one-line pitch. They are exposed as a read-only, closed-world,
text-only MCP tool `starter_itineraries` and as the MCP prompt `starter-trip`, which picks one
and hands it to `plan_trip`. Every city is validated against the shipped destination dataset —
never invented.

## Audit for overlap

Read README (Tools, How planning works, quick start), `backend/src/server.ts` (22 tools, 2
prompts), `data/destinations` and `docs/EXAMPLES.md` first. `plan_trip` plans whatever cities and
days it is given; `explore_destinations` ranks cities for a month; `suggest_trip` ranks
destinations for a month, days, budget and interests; `collection` shortlists sights;
`compare_destinations` compares 2 to 4 cities. Only the browser demo had a fixed starter trip
(Tokyo → Kyoto → Osaka, 8 days — now also the first starter in the table). Nothing listed named
example trips with their cities, days and a pitch, and `plan-a-trip` requires a destinations text.
So `starter_itineraries` is new, and `starter-trip` gives a new user a one-tap start.

## What landed

- `data/starter-itineraries.json` (new, 9 itineraries across 6 regions; fields: `version`, `note`,
  `itineraries: [{ id, name, pitch, region, destinations, days }]`):
  1. `japan-first-trip` — Classic Japan — 8 days — Tokyo → Kyoto → Osaka (asia). The example in
     the brief, and the trip the web demo opens with.
  2. `vietnam-north-to-south` — Vietnam north to south — 10 days — Hanoi → Hue → Hoi An → Ho Chi
     Minh City (asia).
  3. `italy-big-three` — Italy's big three — 9 days — Rome → Florence → Venice (europe).
  4. `central-europe-by-rail` — Central Europe by rail — 8 days — Prague → Vienna → Budapest
     (europe).
  5. `morocco-imperial-cities` — Morocco's imperial cities — 8 days — Fez → Rabat → Casablanca →
     Marrakech (africa).
  6. `peru-lima-and-cusco` — Peru: Lima and the Andes — 7 days — Lima → Cusco (americas).
  7. `eastern-canada` — Eastern Canada — 8 days — Toronto → Montreal → Quebec City (americas).
  8. `jerusalem-and-petra` — Jerusalem and Petra — 6 days — Jerusalem → Petra (middle-east).
  9. `australia-east-coast` — Australia's east coast — 10 days — Sydney → Melbourne → Cairns
     (oceania).
  Each destination is a city id from `data/destinations`; every region is one of the dataset's
  regions and all cities of a starter are in its region.
- `backend/src/data.ts`: `starterItinerariesPath()`, `starterItinerariesData()` and
  `resetStarterItinerariesCache()` (like the phrasebook table: `TRIPCANVAS_STARTERS_FILE`, or
  beside `TRIPCANVAS_DATA_DIR`, or `data/starter-itineraries.json` / the packaged
  `assets/data/starter-itineraries.json`).
- `backend/src/engine/starters.ts` (new): `starterItineraries(params, dests?, table?)`,
  `starterItinerariesSummary(r)` and `STARTERS_NOTE`. Pure logic, no I/O: the dataset and table
  default to the shipped ones and tests can pass synthetic ones.
  - Each starter resolves its city ids from the dataset to `destinations: [{ id, name, country }]`
    in visit order; a city id that is not a destination is an `Error` (never invented, never
    silently dropped). `plan` is `{ destinations: [city names in visit order], days }` to hand
    straight to `plan_trip`; `bestMonths` is the months that are among the dataset's `bestMonths`
    for every city on the trip (the same "best months shared by all" rule `compare_destinations`
    uses; empty when they share none, as Lima and Cusco do, and the text says so instead of
    picking a month).
  - Optional filters: `id` picks one starter by id or name with case, accents and hyphens folded
    (`japan-first-trip`, `Japan First Trip`, `Classic Japan`), and reads a small typo when one
    starter is clearly closest (`japan-first-tipe` → Classic Japan, with a `Read "..." as ...`
    note); an unknown id is a `PlanError` naming close matches or listing every starter, a blank
    id is refused. `region` accepts the six regions with a leading "the" and everyday spellings
    ("Middle East", "Middle-east", "middleeast", "America", "Latin America", "Australasia"); an
    unknown one is a `PlanError` listing the table's regions. `maxDays` (1 to 60, whole number)
    keeps starters of at most that many days; anything else is a `PlanError`.
  - Result: `{ kind: "starter-itineraries", query, total, count, itineraries, notes? }`, where
    `total` is the table's size (9) and `count` the matches. No match (a filter combination, or
    an id that filters exclude) is an empty list with a `No starter itineraries match ...`
    message, not an error.
  - Text: `TripCanvas starter itineraries (9):` (or `(2 of 9, in Europe, at most 8 days):`),
    one 4-line entry per starter — `1. Classic Japan (japan-first-trip) — 8 days, Asia: Tokyo →
    Kyoto → Osaka, Japan.`, the pitch, `Best months for every city: ...` (or the honest no-shared-
    month line) and `Plan it: plan_trip with destinations ["Tokyo", "Kyoto", "Osaka"], days 8.` —
    then any notes, `STARTERS_NOTE` and `DISCLAIMER`. Multi-country trips name each city's
    country (`Prague, Czechia → Vienna, Austria → Budapest, Hungary`).
- `backend/src/types.ts`: `StarterItineraryData`, `StarterItinerariesData`,
  `StarterItineraryPlace`, `StarterItinerary`, `StarterItinerariesResult`.
- `backend/src/server.ts`: registers `starter_itineraries` (read-only, closed-world, no view;
  inputs `id` and `region` are `short()` strings of at most 200 characters, `maxDays` an integer
  1-60, all optional; result carries `dataQuality` through `asStructured`), registered after
  `day_plan` so the tools list has 23. Adds the prompt `starter-trip` (title "Start from a
  ready-made trip", optional `itinerary` and `details`): it asks the model to call
  `starter_itineraries`, use the named itinerary or pick the one that fits, pass its
  destinations and days to `plan_trip` and summarise the result. Prompts are now three:
  `plan-a-trip`, `where-to-go`, `starter-trip`.
- `scripts/validate-data.mjs`: a full run also checks `data/starter-itineraries.json` (when the
  file exists): version 1, note, 1-12 destinations each a real destination id in
  `data/destinations`, each city once and in the starter's region, `days` whole 1-60 and at least
  the cities' total `minDays`, kebab-case unique ids, unique names, clean one-line name and
  pitch, known region. The OK line adds `, 9 starter itineraries`.
- `scripts/build-backend.mjs` copies the table to `backend/assets/data/`;
  `scripts/web-demo/data.ts` bundles it inside `host.js` (no chunk or extra request).
- Tests: `backend/test/trip-starter-itineraries.test.ts` (new, 11 tests): tool metadata and
  schema, the `starter-trip` prompt (with and without arguments), the shipped table against the
  dataset (9 starters, all 6 regions, Japan example, every city a destination, days >= minDays),
  the full list result and exact text, every starter planned cleanly with `plan_trip` in the order
  listed (from names and from ids, no warnings), `region` spellings and `maxDays` and their
  combinations, id/name/typo lookup and errors, filter errors and hostile text, MCP calls
  (structuredContent, dataQuality, schema refusals, determinism), synthetic tables (shared best
  months, multi-country routes, missing and empty cities) and the data cache. `live-off` snapshot
  refreshed (only the new tool and prompt); `trip-phrasebook.test.ts` and
  `trip-split-costs.test.ts` expect 23 tools.
- Scripts: `scripts/smoke.mjs` (23 tools; `starter_itineraries` calls for all, Europe + maxDays 8,
  and an unknown id; `starter-trip` prompt), `scripts/quickstart-check.mjs`,
  `scripts/web-demo-check.mjs` (23 tools and an in-page `starter_itineraries` call),
  `scripts/check-examples.mjs` (two new blocks), `scripts/test/validate-data.test.mjs` (three
  new tests for the table and its errors; CLI regexes accept the starter count),
  `scripts/test/docs-counts.test.mjs` (guards the starter count quoted in README,
  backend/README, CHANGELOG and docs/EXAMPLES), `frontend/test/view-qa.test.mjs` (the text-only
  result is ignored by `readModel`).
- Docs: README (feature bullet, tool row, tools paragraph, a "Then try" prompt), backend/README
  (twenty-three tools, row, paragraph, `TRIPCANVAS_STARTERS_FILE`), docs/ARCHITECTURE (engine
  list, twenty-three tools, three prompts), docs/EXAMPLES (two `starter_itineraries` blocks and
  intro), docs/UI.md (text-only list), CHANGELOG, CLAUDE.md, STATUS, docs/APP_CHECK_FINDINGS
  (4 of 23 tools called).

## Gates

- `npm run typecheck`: clean (backend and frontend).
- `npm run validate:data`: OK, 202 destinations, 2843 points of interest in 69 files, phrasebook
  58 languages in 142 of 144 countries, 9 starter itineraries.
- `node scripts/verification-status.mjs --strict`: TOTAL 2831 / 2843 points of interest verified
  against an outside source (100%), 43 corrected.
- `npm run build`: view 359,285 bytes (106.50 kB gzip), server `backend/dist/index.js` 505,650
  bytes = 505.7 kB (139,625 bytes gzip -9); `data/starter-itineraries.json` copied into
  `backend/assets/data`.
- `npm test`: backend 690/690 (679 before + 11 new in `trip-starter-itineraries.test.ts`; includes
  the refreshed live-off snapshot), UI 217/217, scripts 193/193 (189 before + 3 validator tests
  + 1 docs-counts test), Worker 5/5 — 1,105 tests, 0 fail.
- `npm run smoke`: SMOKE OK (23 tools over stdio and HTTP and in the SDK client,
  `starter_itineraries` calls for all, Europe + maxDays 8 and an unknown id, 3 prompts including
  `starter-trip`).
- `npm run examples`: EXAMPLES OK (all 23 tool-call blocks incl. the two new
  `starter_itineraries` blocks, plus the 4 CLI blocks).
- `npm run web:build`: OK; `.web-demo` host.js 232.2 kB gzip of 233, dataset-index.js 29.4 of 30,
  view.html 103.5 of 115, index.html 4.3 of 6, first load 270.3 of 271 (budgets unchanged). The
  web-demo check's tool list and an in-page `starter_itineraries` call were updated.
- `npm run web:check`: the leak scan and size budgets passed (host.js 232.2 kB, first load
  270.4 kB); the browser step did not run because this machine has no Google Chrome at
  `/Applications/Google Chrome.app` (Playwright would have to install it), so the in-page call is
  not claimed as run.

## Limits

- The starters are a hand-picked table, not generated: 9 trips, 1 to 4 cities each, 6 to 10 days.
  `bestMonths` only reports months every city shares; where the cities share none (Lima and
  Cusco) it is empty and the text points at `best_months` instead of choosing a month.
- No CLI flag and no view were added: `starter_itineraries` is text only, and the prompt only
  tells the model to call `starter_itineraries` then `plan_trip`.
- Every starter is single-region (checked by `validate-data`), so a future trans-region trip
  would need that rule relaxed.
