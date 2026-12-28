# TripCanvas

A travel MCP App: an offline-first travel planner whose in-chat view is a canvas globe with a
day-by-day itinerary and a tunable budget. Everything is built on the MCP Apps standard
(`@modelcontextprotocol/ext-apps` 2.x on the v2 MCP SDK); the view calls server tools and reports
what the user changed back to the model.

## Layout

- `backend/src/engine/` pure planning logic, no I/O. Change it with tests in `backend/test/`.
  - `planner.ts` route order, day allocation, grouping, timing, closures, budget.
  - `search.ts` name resolution and `explore_destinations` ranking.
  - `suggest.ts` `suggest_trip`: where to go for a month and constraints (month fit, budget, region, interests).
  - `fit.ts` `fit_budget`: can this trip be done for a target budget, and what changes close the gap.
  - `checks.ts` `check_trip`: does the planned trip work (too-packed, early/late days, closed sights, empty days, long travel days, duplicate sights, unplaced must-see, over budget).
  - `gaps.ts` `plan_gaps`: where the plan has holes (unplanned stretches of 30+ minutes in a day, no sights or no meals, no lunch or no dinner slot, days ending before the 18:00 evening hold, sights dropped past midnight, closed sights and unplaced must-see).
  - `order.ts` `optimize_order`: best order to visit 2 to 8 cities (exact search with `buildLeg`, least travel time, alphabetical ties).
  - `export.ts` Markdown, iCalendar, CSV, printable HTML and the JSON trip file (`format: "json"`); `maps.ts` KML, GPX and GeoJSON (golden files in `backend/test/golden/`, refresh with `UPDATE_GOLDEN=1`).
  - `tripfile.ts` the versioned portable JSON trip file (`tripcanvas-trip` v1: plan_trip arguments, resolved summary, canonical-JSON sha256 checksum; pure JS sha256) that `export_trip` writes and `import_trip` checks strictly and re-plans through `planTrip`.
  - `collection.ts` `collection`: a themed shortlist of sights across cities by category, interest and free entry.
  - `railoptions.ts` `rail_options`: rail routes between two cities — direct links first, then one-change routes via a hub, fastest first, from the shipped rail graph; multi-change fastest route and honest no-route notes.
  - `comparedestinations.ts` `compare_destinations`: 2 to 4 destinations side by side (cost per day by tier, best months, sight count, top sights, tags) with a which-fits-what summary.
  - `walk.ts` `walking_tour`: a walking loop over one city's sights within an hours budget (nearest fitting sight first, 5 km/h, return leg, totals, cap and left-out).
  - `dayplan.ts` `day_plan`: an hour-by-hour plan for one day of a trip (day N, or a city and date): stop arrive/depart times, opening-hours notes, walk/transit legs, lunch and dinner slots, closed sights dropped and replaced.
  - `split.ts` `split_costs`: split a trip cost among travellers in integer cents, with custom weights, who paid, balances and settle-up transfers.
  - `phrasebook.ts` `phrasebook`: 13 essential phrases for a destination's main local language(s) from `data/phrases.json` (multi-language countries and honest gaps).
  - `starters.ts` `starter_itineraries`: ready-made example trips from `data/starter-itineraries.json` (cities in visit order, days, a one-line pitch, shared best months, plan_trip arguments; id/name, region and maxDays filters).
- `backend/src/server.ts` tool registration and the `ui://tripcanvas/view.html` resource.
- `backend/src/index.ts` stdio (default) and `--http` Streamable HTTP entry point.
- `frontend/src/` the view. `main.ts` cables the host, the globe and the theme actions; `globe.ts`
  is the canvas globe; `ui/` holds the theme seam (`types.ts` contract, `dom.ts` helpers,
  `config.ts` theme resolution, `registry.ts` list) and the shared controls every layout places
  (`reorder.ts` the reorder movers, `mustsee.ts` each stop's must-see toggle and Remove button,
  `live.ts` the live card); `themes/` holds the layouts (`classic.ts`, `timeline.ts`,
  `compact.ts`) and their scoped CSS. The build is a single self-contained HTML file; it must stay
  free of network requests.
- `data/destinations/*.json` the dataset (schema in `data/SCHEMA.md`, vocabulary in
  `data/vocabulary.json`, verification logs in `data/verification/`); `data/phrases.json` the
  phrasebook table (languages, 13 phrases each, and a country map); `data/starter-itineraries.json`
  the starter itineraries table (city ids, days and a one-line pitch each).
- `scripts/` data validator, build, smoke, e2e, demo, layout check, preview, verification report.
- `infra/` Dockerfile, compose file and CI workflow (copy `infra/github/workflows/ci.yml` to
  `.github/workflows/` to enable).

## Commands

`npm run build` then:

- `npm test` engine tests, including a 500-case seeded fuzz test and dataset invariants.
- `npm run smoke` real MCP over stdio against the built server.
- `npm run e2e` the built view inside a real AppBridge host in headless Chrome (needs Chrome).
- `npm run demo` a browser host with a form in place of the model, on port 4173.
- `npm run preview` then `npm run layout` (overflow from 320 to 1100 px, light and dark, in both
  layouts) and `npm run a11y` (axe-core in both layouts).
- `npm run examples` fails when `docs/EXAMPLES.md` no longer matches the server's output; update the
  page whenever tool text or the dataset changes.
- `npm run bench` engine timings; `npm run report` dataset summary.
- `npm run validate:data` and `npm run verification` for the dataset. The verification script takes
  `--strict` (CI), `--fix` (merge duplicate log entries) and `--list` (ids still to check).

## Conventions

- The server returns a plain-text summary plus `structuredContent`; hosts without MCP Apps still work.
- The view never uses innerHTML; user-facing text is set as text nodes.
- Layouts are isolated themes: a theme renders only inside `.panel`, talks to the app through
  `ThemeActions`, keeps the DOM contract in `docs/UI.md`, and scopes any CSS of its own under
  `.panel[data-theme-id="<id>"]` (the shared base and tokens stay in `frontend/src/style.css`).
- Tools are read-only and closed-world; annotate them so hosts can trust them.
- When the search budget allows, verify dataset facts against outside sources and log them in
  `data/verification/<file>.json`.
