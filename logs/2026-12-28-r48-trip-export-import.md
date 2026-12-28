# 2026-12-28: export/import round-trips — `export_trip` format `json` and `import_trip` (branch `r48/trip-export-import`)

Round 48. `export_trip` wrote documents (Markdown, CSV, HTML, iCalendar) and maps (KML, GPX,
GeoJSON), but nothing read a trip back: a saved trip could not be reopened or re-planned, and
there was no machine-readable copy of the request that produced it. This round adds a versioned,
portable JSON trip file (`format: "json"`) to `export_trip` and a new read-only, closed-world,
text-only MCP tool `import_trip` that checks such a file strictly and re-plans it through the
same engine as `plan_trip`, so a saved trip reopens exactly: the same structured trip as
`plan_trip` plus what was read from the file. 25 tools, 3 prompts.

## What landed

- `backend/src/engine/tripfile.ts` (new):
  - Constants: `TRIP_FILE_FORMAT = 'tripcanvas-trip'`, `TRIP_FILE_VERSION = 1`,
    `TRIP_FILE_MAX_BYTES = 128 * 1024` (131072 UTF-8 bytes; the largest legal request — 12 cities
    of 200 ordered sight ids at the name limit, 40 interests of 200 characters, 24 avoided items,
    12 must-see sights, 200 excluded sights — is about 71 kB pretty-printed).
  - `TripFile` (`{ format, version, request, summary, checksum }`, exactly these keys in this
    order), `TripFileRequest = PlanInput & { currency?: string }` (the `plan_trip` arguments plus
    the live server's optional `currency`, which never changes the plan), `TripFileSummary`
    (`title`, `totalDays`, `travelers`, `pace`, `budgetTier`, `startDate?`, `endDate?`,
    `totalCostUSD`, `cities: [{ id, name, country, days }]`, `days: [{ day, date?, city, stops }]`),
    `ImportedTripFile` (`format`, `version`, `checksum`, `bytes`, `request`, `summary`).
  - `sha256Hex(text)` — a pure-JS SHA-256 (FIPS 180-4) over `TextEncoder` UTF-8: no `Buffer`, no
    `node:crypto`, the same code in Node, the Worker and the web demo page. Checked against
    `node:crypto` on empty, ASCII, unicode and long inputs in the tests.
  - `canonicalJson(value)` — JSON with object keys sorted at every depth and no whitespace;
    `tripFileChecksum({ format, version, request, summary })` = `sha256:` + the hex digest of the
    canonical JSON of the four fields. Key order and whitespace do not change the checksum (a
    reformatted copy still verifies); any changed value does not.
  - `canonicalTripRequest(args)` — the arguments in the schema's own key order (`destinations`,
    `days`, `travellers`, `travelers`, `style`, `budgetUSD`, `pace`, `interests`, `startDate`,
    `month`, `optimizeRoute`, `returnToStart`, `travelMode`, `excludePois`, `mustSee`, `avoid`,
    `order`, `currency`), nested keys ordered, undefined members left out.
  - `tripRequestFromEcho(trip.request)` — the fallback when `exportTrip` is called without the
    arguments: rebuilds the request from the trip's echoed request (the view's re-plan request).
  - `tripFileSummary(trip)`, `buildTripFile(trip, request?)`, `tripToJsonFile(trip, request?)` —
    `JSON.stringify(file, null, 2) + '\n'`. Deterministic: no clock, randomness or network.
  - `readTripFile(text)` — checks and returns `{ request, summary, checksum, bytes }` without
    planning; throws only `PlanError`, with a message naming the problem:
    - not a string, empty (or whitespace only), over `TRIP_FILE_MAX_BYTES` UTF-8 bytes (counted
      before any parsing; multi-byte characters count in bytes), invalid JSON (a leading UTF-8
      BOM is accepted), not a JSON object (array, null, number, string);
    - root: exactly `format`, `version`, `request`, `summary`, `checksum` — missing or unknown
      field refused (unknown keys are clipped and quoted; `__proto__` is just an unknown key);
    - `format` must be `tripcanvas-trip`, `version` must be the number 1 (another version says
      which version this TripCanvas reads);
    - `checksum` must be `sha256:` + 64 lowercase hex digits and equal the recomputed checksum
      (a changed value: `Checksum mismatch: the file was changed or damaged after it was exported
      (expected ..., found ...).`);
    - `request`: the same types, limits and enums as the `plan_trip` tool schema (`planInput`):
      `destinations` as 1–2000 characters of text or a list of 1 to 12 city names (≤200 chars) or
      `{ query, days? }` objects (1 to 60 days); `days` 1 to 60; `travellers` 1 to 6; `travelers`
      1 to 12; `style` budget/mid/luxury; `budgetUSD` a positive finite number; `pace`
      relaxed/balanced/packed; `interests` text ≤2000 chars or a list of ≤40 strings of ≤200
      chars; `startDate` ≤200 chars; `month` 1 to 12; `optimizeRoute` / `returnToStart` boolean;
      `travelMode` auto/train; `excludePois` ≤200, `mustSee` ≤12, `avoid` ≤24 strings of ≤200
      chars; `order` ≤12 cities of ≤60 days of ≤24 sight ids (≤200 ids in all), each entry and
      day checked; `currency` a three-letter code. Unknown keys refused inside destination
      objects and order entries too. Rebuilt in canonical key order;
    - `summary`: exactly the fields `tripFileSummary` writes (no unknown or missing key in the
      summary, the cities or the days), types and ranges (title 1–200 chars, `totalDays` 1–60,
      `travelers` 1–12, pace, budgetTier, `startDate`/`endDate` real `YYYY-MM-DD` dates,
      `totalCostUSD` ≥ 0, city id/name/country and days 1–60, each day numbered 1 to `totalDays`
      in order with an optional real date, city and 0–24 stops), the days list length equal to
      `totalDays` and the cities' days adding up to it.
  - `importTripFile(text, dests = allDestinations())` — `readTripFile`, then `planTrip(request,
    dests)`: the trip is identical to `plan_trip` on the arguments the file carries (same `id`,
    days, stops, legs, budget, warnings, `avoid`/`leftOut` and `request` echo). An unknown city,
    sight or avoid item, or a sight both must-see and avoided, is the planner's own `PlanError`
    (e.g. `Not in the TripCanvas dataset yet: Atlantis.`).
  - `importedTripLine(imported)`: `Imported TripCanvas trip file (tripcanvas-trip v1, checksum
    verified, N bytes): <title>.`
- `backend/src/engine/export.ts`: `EXPORT_FORMATS` gains `json`
  (`markdown, ics, kml, gpx, geojson, csv, html, json`); `exportTrip(trip, format, request?)`
  writes `<trip-slug>.json` (`application/json`) via `tripToJsonFile`; re-exports
  `TRIP_FILE_FORMAT`, `TRIP_FILE_VERSION`, `tripToJsonFile`.
- `backend/src/server.ts`:
  - `export_trip`: description and `format` enum describe `json` (the portable JSON trip file,
    `tripcanvas-trip` version 1, that `import_trip` reopens; it needs no start date); the handler
    passes the plan arguments it planned with (minus `format`, plus `currency` when the live
    server has exchange rates) as the file's `request`, so re-planning the request reproduces
    the trip exactly.
  - `import_trip` (registered right after `export_trip`): read-only (`readOnlyHint: true`),
    closed-world (`openWorldHint: false`), text-only (no `_meta.ui`), input `{ file: string }`
    with a schema bound of `TRIP_FILE_MAX_BYTES * 2` characters (so every file up to the byte
    limit passes the schema and gets the engine's own message, and a multi-megabyte string is
    refused at validation). Returns the text `${importedTripLine(imported)}\n${tripSummary(trip)}`
    and `structuredContent` = `{ ...trip, imported, dataQuality }` — `plan_trip`'s exact
    structuredContent (since `planTrip` returns the identical trip) plus `imported`.
- `backend/test/trip-export-import.test.ts` (new, 23 tests): registration and the 25 tools / 3
  prompts; sha256 against `node:crypto`; file shape, summary, checksum by an independent sha256,
  determinism and key-order independence; `canonicalJson`; `exportTrip` with and without the
  request arguments; 15-variation round-trip through the MCP server (plan_trip -> export_trip
  json -> import_trip: same structuredContent minus `imported`, same text after the import line,
  re-export byte-identical, engine re-export from `imported.request` byte-identical) and at
  engine level (deep-equal trip including id, warnings, leftOut; idempotent second import); a
  custom `order` from the view; the echoed-request fallback on an avoid/must-see/returnToStart
  trip; a `currency` carried and accepted; the 7 other formats unchanged; refusals for non-JSON
  and non-objects (engine and tool), wrong format/version/checksum (tampered request and
  summary; a reordered file still verifies; a BOM accepted), missing and unknown keys at every
  level (including `__proto__`), 37 out-of-range or wrong-typed request values (boundary values
  still import), 18 bad summary shapes, unknown city/must-see/avoid and must-see-also-avoided,
  oversized by bytes vs characters (whitespace padding, multi-byte characters, megabytes, a file
  exactly at the limit), the largest legitimate request (about 71 kB, under 131072), the
  `readTripFile`/`importTripFile` split, tool-level text/structuredContent/error results
  (including the oversized file through the tool), and a sweep of every 37th prefix of a valid
  file plus a wrong value at every path, deep nesting and control characters that only ever
  raises `PlanError`.
- Snapshot: `backend/test/snapshots/live-off.json` refreshed (`UPDATE_SNAPSHOTS=1`): the tools
  list gained `import_trip` (25 tools, 3 prompts) and `export_trip`'s description and `format`
  enum changed; every recorded answer is byte-identical.
- Scripts: `scripts/smoke.mjs` (25 tools in the names and read-only lists and the SDK client;
  export json checks the file shape, deterministic bytes, `import_trip` equals `plan_trip`,
  tampered and non-JSON files are errors), `scripts/quickstart-check.mjs` and
  `scripts/web-demo-check.mjs` (25 tools; host.js budget 238 -> 243 kB and first-load ceiling
  276 -> 282 kB after measuring 239.7 kB and 278.0 kB), `scripts/check-examples.mjs` +
  `docs/EXAMPLES.md` (a new section with the complete JSON trip file for two days in Kyoto, 843
  bytes, checked byte for byte against `export_trip` `json`, and an `import_trip` block),
  `scripts/test/docs-counts.test.mjs` (a guard: every tool registered in `server.ts` — 25 — and
  its 3 prompts appear in README, backend/README, docs/ARCHITECTURE, STATUS, smoke, quickstart
  and web-demo-check). `backend/test/trip-phrasebook.test.ts` and `trip-split-costs.test.ts`:
  24 -> 25 tools. `backend/test/export-csv.test.ts`, `export-html.test.ts` and `maps.test.ts`:
  the format enum now ends with `json`.
- Docs: README (export_trip row, new `import_trip` row, both "Take it with you" bullets, a
  paragraph on the file and `import_trip` after the starter-itineraries paragraph),
  `backend/README.md` (twenty-five tools, row, paragraph), `docs/ARCHITECTURE.md` (engine list,
  twenty-five tools), `docs/EXAMPLES.md`, `docs/UI.md` (text-only tools), `CHANGELOG.md`,
  `CLAUDE.md`, `STATUS.md`, this log.

## Gates on the branch (Node 20.19.4, macOS worktree)

- `npm run typecheck`: clean (backend + frontend).
- `npm run validate:data`: OK.
- `node scripts/verification-status.mjs --strict`: 2831 / 2843 (100%), 43 corrected.
- `npm run build`: view 359,285 bytes (106.50 kB gzip, unchanged); server `backend/dist/index.js`
  544,323 bytes = 544.3 kB (150,139 bytes, 147 kB gzip -9; esbuild 531.6kb).
- `npm test`: backend 728/728, frontend 217/217, scripts 194 (193 pass, 1 skipped: the SARIF
  schema), worker 5/5.
- `npm run smoke`: OK (25 tools; export json -> import_trip round-trip).
- `npm run examples`: EXAMPLES OK (all 25 tools' 31 tool-call blocks, 4 CLI blocks).
- `npm run web:build`: OK (host.js 239.7 kB of 243, dataset-index.js 29.5 of 30, view.html
  103.6 of 115, index.html 4.3 of 6, first load 278.0 of 282).

## Limits

- `import_trip` is offline: it never calls the live weather or exchange-rate adapters. A
  `currency` in the file's request is carried and echoed in `imported.request`, never fetched.
- The checksum is an integrity check, not a signature: anyone can recompute it. The strict
  schema checks and the planner's own rules still apply to a re-signed file.
- A file exported under an older dataset re-plans with the shipped data, so days or prices can
  differ after a dataset update; the summary in the file is informational and is not compared
  with the re-planned trip.
- `export_trip` `json` carries the plan arguments it received; `exportTrip(trip, 'json')` without
  arguments rebuilds them from the trip's echoed request (city ids and days, no total days),
  which gives the same itinerary, legs and budget, but can differ in trip `id` and in warnings
  for country tours and avoided cities.
- The file limit is 131072 UTF-8 bytes; the public Worker's 100 kB HTTP body cap is smaller, so
  a file near the limit cannot be posted to that endpoint in one JSON-RPC request.
- The view's export buttons are unchanged (frontend untouched; no JSON button in the UI).
