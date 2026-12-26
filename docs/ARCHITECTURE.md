# Architecture

TripCanvas is an MCP server plus one HTML view. There is no database, no backend service beyond the
MCP server, and no network access at runtime.

```
┌─────────────────────────────────── host (any MCP Apps client) ───────────────────────────────────┐
│                                                                                                  │
│   model ──tools/call──▶ MCP client ──POST──▶ TripCanvas server (stdio or Streamable HTTP)          │
│                              │                        │                                           │
│                              │                        ├─ resolve cities, plan days, cost the trip  │
│                              │                        ├─ read data/destinations/*.json (offline)   │
│                              │                        └─ return text + structuredContent           │
│                              │                                                                   │
│   view (iframe, ui://tripcanvas/view.html) ◀── ui/notifications/tool-result ◀── AppBridge          │
│        │                                                                                          │
│        ├─ canvas globe, itinerary, budget                                                         │
│        ├─ tools/call (tier, pace, train, ± day, remove a stop, explore filters, export)            │
│        ├─ ui/download-file (Markdown, .ics, .kml, .gpx, .geojson)                                 │
│        ├─ ui/request-display-mode (full screen)                                                   │
│        └─ ui/update-model-context (tell the model what the user changed)                          │
└──────────────────────────────────────────────────────────────────────────────────────────────────┘
```

## Pieces

The repository uses the same top-level split as its sibling apps (`frontend/`, `backend/`, `data/`,
`infra/`), with one difference: there is no separate `code/` folder. The planning engine, the only
shared library code, is pure and has no other consumer, so it lives with the server in
`backend/src/engine/` and ships in the one `tripcanvas-mcp` package; the build scripts and data
checks live in `scripts/`. A fork that wants the engine as its own package can move
`backend/src/engine/` to `code/` without other changes, because nothing in it imports from the server.

- **`backend/src/engine/`** holds the planning logic as pure functions: resolve a name, order the
  route, allocate days, group sights into days by distance, keep must-see sights in their city's
  plan and leave avoided sights and cities out (saying what was left out), respect opening days and fixed hours,
  cost three tiers, time trains over a graph of direct services with changes (`rail.ts`; its
  durations are approximate and not yet checked against timetables, so they ship as estimates) and
  answer what that graph can reach from one city within a time limit (`railReach`),
  add a return leg from the last city back to the first when the request asks for it
  (`returnToStart`: the leg is flagged `return: true`, priced into the between-cities budget and
  attached to the last day as `returnTravel`),
  answer what that graph can reach from one city within a time limit (`railReach`) and list day
  trips by train from one city within a one-way limit, with round-trip hours, routes and top
  sights (`daytrips.ts`), and find a sight anywhere in the dataset by name or id, optionally
  narrowed to one city, with exact, prefix and substring ranks and typo tolerance
  (`findsight.ts`, sharing `resolveSight`'s keys and typo distance from `search.ts`), list the
  sights of other covered cities within a straight-line radius of one city's centre, nearest
  first, with the distance and the rail graph's hours where a link exists (`nearby.ts`, own
  sights excluded),
  compare two planned trips side by side with their differences (`compare.ts`: A minus B, the
  must-see sights each request listed, a plan error naming the side that failed, and the text
  table; the view draws the same figures from `structuredContent`), build a packing list from the climate
  of the months a trip covers (`packing.ts`: layers by temperature band, rain gear, sun
  protection and trip basics, each item with its `why`), rank the months for a city or a trip
  from the monthly climate (`bestmonths.ts`: 10 minus 0.5 per °C outside 18-26°C and 0.25 per
  rainy day, averaged across cities, best first with the per-city figures), suggest where to go
  for a month and constraints (`suggest.ts`: month fit from the same best-months and climate
  rule, interests, region, mid-tier cost for the party, budget fit, top sights and the destination's coordinates for the globe), fit a trip to a target budget (`fit.ts`: balanced `planTrip` total against the target, headroom or gap, and up to five changes re-planned by `planTrip`), check a planned trip for problems (`checks.ts`: `planTrip`, then too-packed, early-start and late-end days, closed sights, empty days, travel-heavy days, duplicate sights, an unplaced must-see and an over-budget total, each a warning or info with a day or sight), find the best order to visit a list of cities (`order.ts`: every pair costed with the planner's `buildLeg`, every permutation checked up to 8!, least total travel time with alphabetical ties, the saving over the order given), collect a themed shortlist of sights across cities (`collection.ts`: cities, category, interest and free filters, must-see first then by city and sight name), answer rail routes between two cities (`railoptions.ts`: direct links first then every one-change route via a hub from the shipped rail graph, fastest first, 45 min per change, the fastest multi-change route, honest no-route notes), export Markdown, iCalendar, CSV and the printable HTML page (`export.ts`) and the map formats KML, GPX 1.1 and GeoJSON (`maps.ts`: coordinates straight from the dataset, no I/O, no clock). `provenance.ts` holds the verified share and the data note that
  rule, interests, region, mid-tier cost for the party, budget fit, top sights and the destination's coordinates for the globe), fit a trip to a target budget (`fit.ts`: balanced `planTrip` total against the target, headroom or gap, and up to five changes re-planned by `planTrip`), check a planned trip for problems (`checks.ts`: `planTrip`, then too-packed, early-start and late-end days, closed sights, empty days, travel-heavy days, duplicate sights, an unplaced must-see and an over-budget total, each a warning or info with a day or sight), find the best order to visit a list of cities (`order.ts`: every pair costed with the planner's `buildLeg`, every permutation checked up to 8!, least total travel time with alphabetical ties, the saving over the order given), collect a themed shortlist of sights across cities (`collection.ts`: cities, category, interest and free filters, must-see first then by city and sight name), compare 2 to 4 destinations side by side (`comparedestinations.ts`: per-person-per-day cost at each tier, best months, sight count, top three sights and tags, plus cheapest per day, most sights, most best months, shared and unique tags, and shared best months), export Markdown, iCalendar, CSV and the printable HTML page (`export.ts`) and the map formats KML, GPX 1.1 and GeoJSON (`maps.ts`: coordinates straight from the dataset, no I/O, no clock). `provenance.ts` holds the verified share and the data note that
  rule, interests, region, mid-tier cost for the party, budget fit, top sights and the destination's coordinates for the globe), fit a trip to a target budget (`fit.ts`: balanced `planTrip` total against the target, headroom or gap, and up to five changes re-planned by `planTrip`), check a planned trip for problems (`checks.ts`: `planTrip`, then too-packed, early-start and late-end days, closed sights, empty days, travel-heavy days, duplicate sights, an unplaced must-see and an over-budget total, each a warning or info with a day or sight), find the best order to visit a list of cities (`order.ts`: every pair costed with the planner's `buildLeg`, every permutation checked up to 8!, least total travel time with alphabetical ties, the saving over the order given), collect a themed shortlist of sights across cities (`collection.ts`: cities, category, interest and free filters, must-see first then by city and sight name), build a walking loop over one city's sights within an hours budget (`walk.ts`: nearest fitting sight first from the city centre, straight-line legs at 5 km/h plus each sight's visit time, a return leg, totals, the 8-sight cap and the sights left out), export Markdown, iCalendar, CSV and the printable HTML page (`export.ts`) and the map formats KML, GPX 1.1 and GeoJSON (`maps.ts`: coordinates straight from the dataset, no I/O, no clock). `provenance.ts` holds the verified share and the data note that
  rule, interests, region, mid-tier cost for the party, budget fit, top sights and the destination's coordinates for the globe), fit a trip to a target budget (`fit.ts`: balanced `planTrip` total against the target, headroom or gap, and up to five changes re-planned by `planTrip`), check a planned trip for problems (`checks.ts`: `planTrip`, then too-packed, early-start and late-end days, closed sights, empty days, travel-heavy days, duplicate sights, an unplaced must-see and an over-budget total, each a warning or info with a day or sight), find the best order to visit a list of cities (`order.ts`: every pair costed with the planner's `buildLeg`, every permutation checked up to 8!, least total travel time with alphabetical ties, the saving over the order given), collect a themed shortlist of sights across cities (`collection.ts`: cities, category, interest and free filters, must-see first then by city and sight name), split a cost among travellers in integer cents (`split.ts`: one total or named categories, custom weights, who paid, shares by largest fractional remainder with ties to the earlier traveller, and the greedy largest-debtor-to-largest-creditor settle-up), export Markdown, iCalendar, CSV and the printable HTML page (`export.ts`) and the map formats KML, GPX 1.1 and GeoJSON (`maps.ts`: coordinates straight from the dataset, no I/O, no clock). `provenance.ts` holds the verified share and the data note that
  rule, interests, region, mid-tier cost for the party, budget fit, top sights and the destination's coordinates for the globe), fit a trip to a target budget (`fit.ts`: balanced `planTrip` total against the target, headroom or gap, and up to five changes re-planned by `planTrip`), check a planned trip for problems (`checks.ts`: `planTrip`, then too-packed, early-start and late-end days, closed sights, empty days, travel-heavy days, duplicate sights, an unplaced must-see and an over-budget total, each a warning or info with a day or sight), find the best order to visit a list of cities (`order.ts`: every pair costed with the planner's `buildLeg`, every permutation checked up to 8!, least total travel time with alphabetical ties, the saving over the order given), collect a themed shortlist of sights across cities (`collection.ts`: cities, category, interest and free filters, must-see first then by city and sight name), give a destination's essential phrases in its main local language(s) (`phrasebook.ts`: the offline table `data/phrases.json`, multi-language countries and honest gaps), export Markdown, iCalendar, CSV and the printable HTML page (`export.ts`) and the map formats KML, GPX 1.1 and GeoJSON (`maps.ts`: coordinates straight from the dataset, no I/O, no clock). `provenance.ts` holds the verified share and the data note that
  protection and trip basics, each item with its `why`), break down a trip's budget into its
  five categories, per-city totals and other tiers (`budget.ts`: reads the plan's own budget,
  with an optional tier override), export Markdown, iCalendar and CSV (`export.ts`) and the map formats KML, GPX 1.1 and GeoJSON (`maps.ts`: coordinates straight from the dataset, no I/O, no clock). `provenance.ts` holds the verified share and the data note that
  closes every text result (`dataQuality` in `structuredContent`). The engine takes the dataset as an
  argument, so tests can pass a synthetic city.
- **`backend/src/server.ts`** registers seventeen tools (four of them with the view attached: `plan_trip`, `explore_destinations`, `suggest_trip` and `compare_trips`), two prompts, and the
  `ui://tripcanvas/view.html` resource. Every result carries a plain-text summary as well, so hosts
  without MCP Apps still work. Text a caller typed is only ever quoted back cleaned and capped
  (`engine/echo.ts`: control and reordering characters removed, 40 characters, five items and "N
  more"); an unexpected exception is logged and answered with a fixed message, never its own text.
  Every tool input is size-limited in its schema (`INPUT_LIMITS`: 200 characters per name,
  interest, sight id or date; 2 000 for `destinations` or `interests` as text; 12 cities, 40
  interests, 200 excluded sights), so an oversized call is refused at validation with the field and
  the limit named. Over HTTP the body is capped at 100 kB (a request at every limit is about 52 kB).
- **`backend/src/index.ts`** is the entry point: stdio by default, `--http` for Streamable HTTP,
  and two subcommands that run and exit: `setup` (prints or writes a chat app's config, `setup.ts`)
  and `plan` (plans a trip in the terminal with the same engine, prints Markdown or `--json`,
  `--ics <file>` writes the calendar, `--csv <file>` the CSV spreadsheet (one row per stop), `--html <file>` the printable HTML page and `--share` a link
  that reopens the trip; `plan-cli.ts`). `backend/src/share.ts` is the link's codec: the request as
  one version byte, compact JSON and a CRC-32 in base64url, checked field by field on the way back
  and never throwing on a link someone typed; the view imports the same module, so a token is
  written and read by one implementation.
- **`frontend/`** renders `structuredContent` and calls back through the host. Every result passes
  `ui/model.ts` (`readModel`) first, which checks the shape the layouts read, within the server's
  limits; a malformed one keeps the current view and shows a toast. `main.ts` owns the
  host connection, the canvas globe (`globe.ts`), focus and toasts; the panel is drawn by one of
  three layouts (`themes/`: Classic, Timeline, Compact) behind the contract in `ui/types.ts`, and
  shared wording such as journey text and suggestion-card arguments comes from `ui/` (`legs.ts`,
  `suggest.ts`), so layouts never format it themselves ([docs/UI.md](UI.md)). On load it reads a share link's `#t=` fragment (`ui/share.ts`,
  the server's codec) and plans that trip instead of waiting for the model; a link that does not
  decode is ignored, and opened as a file on its own it hands the token to the demo page beside it,
  which hosts a server. It never uses `innerHTML`, and the single-file build has no
  external assets, so it needs no CSP exceptions. The build packs the land outline's arcs into
  compact text (`topo-pack.ts`, applied in `vite.config.ts`; lossless, 54 → 21 kB) and leaves out
  the MCP client package's modules the view never uses (it needs only `Protocol`).
- **`data/`** is the product: plain JSON, validated by `scripts/validate-data.mjs` (which also checks the
  phrase table `data/phrases.json`) and checked against sources with logs in `data/verification/`.

## The planning loop

1. The model calls `plan_trip`; the host shows the view and sends it the result.
2. The user taps a tier or pace, adds a day, or removes a stop. The view calls the tool again with
   the trip's echoed request plus the change, then sends the model a short context update. A
   change made while a call is in flight waits for it and is applied to the plan it returns (only
   the newest waiting change is kept); a call that fails redraws the last good plan.
3. The view can also export: it calls `export_trip`, then asks the host to save the file.

Because the request is echoed on the trip, a re-plan is reproducible: the same request gives the same
schedule and budget, which the test suite checks over 500 random trips.

## Testing

| Layer | Where | What it proves |
|---|---|---|
| Engine | `backend/test/*.test.ts` | invariants across all 202 cities and every pace, a seeded fuzz test, closures, fixed hours, midnight, exports (golden files for the map formats, an XML well-formedness check, a 500-case map fuzz), an independent iCalendar parse |
| Protocol | `scripts/smoke.mjs` | real MCP over stdio and HTTP: tools, prompts, resource, validation errors, Host header guard, GET/DELETE 405, the SDK client connecting without errors |
| View units | `frontend/test/*.test.mjs` | theme resolution and the narrow rule, CSS scope per layout, contrast of colour tokens, where focus goes after a re-render, radio-group keys, journey text in every layout, explore cards (globe on hover and focus), suggest cards (result parsing, plan-button arguments, refusal text, globe on hover and focus), the compare table (result parsing, ties, an older result without `mustSee`, differences highlighted in every layout), globe pin picking |
| View | `scripts/e2e-host.mjs` | the built view inside a real `AppBridge` host in headless Chrome: re-plan, export, full screen, refused download, layout switching, keyboard focus and radio groups in all three layouts, train changes, explore by keyboard with requests in flight, the globe's pick, keys and reduced motion, the narrow-host pick, no network requests, the browser demo |
| Layout | `scripts/layout-check.mjs` | no horizontal overflow from 320 to 1100 px, light and dark, in every layout on six fixtures, plus the narrow-host pick |
| Accessibility | `scripts/a11y-check.mjs` | axe-core with no violations, in every layout on six fixtures and the placeholder |
| Rendering | `scripts/ui-snapshot.mjs`, `scripts/view-timing.mjs` | render equivalence of the panel against a saved record; view timings and the settled globe's cost, A/B across builds |
| Data | `scripts/validate-data.mjs`, `scripts/verification-status.mjs` | schema, unique ids/names/aliases, country consistency, 4-decimal coordinates and ranges, distances, tag limits, sights shared across cities (within 100 m), verification logs: one entry per sight, dates, statuses, sources, corrected old -> new notes (tests in `scripts/test/validate-data.test.mjs`) |
| Web demo | `scripts/web-demo-check.mjs`, `scripts/test/leaks.test.mjs` | the static demo (`npm run web:build`: the MCP server runs in the page over the SDK's in-memory transport) leaks no local paths, keys or personal identifiers, stays under its size budgets, and works in headless Chrome under its own CSP (`connect-src 'none'`): starter trip, presets, a re-plan from inside the view, Explore, Suggest (cards, a card's plan button, a refused call), a typed trip, a refused oversized input, axe on the page; `--url` runs the same on the deployed copy |
| Fork skeleton | `scripts/skeleton-check.mjs`, `scripts/test/skeleton.test.mjs` | `scripts/make-skeleton.mjs` writes a minimal App with no travel code, and that App typechecks, builds, passes its MCP tests and its own AppBridge e2e |
