# 2026-12-26: export_trip format html — a self-contained printable itinerary page (branch `r38/trip-export-html`)

Round 38. Round 29 added the printable HTML page to the CLI (`plan --html`) and left it out of
`export_trip` on purpose. This round brings the same page to the MCP tool (`format: "html"`) and
the view, and fills the two gaps the brief names: the summary's travel hours and each sight's
category were not on the page yet.

## What landed

- `backend/src/engine/export.ts`:
  - `EXPORT_FORMATS` gains `html` (appended: `markdown`, `ics`, `kml`, `gpx`, `geojson`, `csv`,
    `html`).
  - `exportTrip(t, 'html')` returns `{ filename: '<slug>.html', mimeType: 'text/html', text: tripToHtml(t) }`.
    Same trip input as the other formats; no start date needed; a day with no stops renders its
    section with `0 sights` and no stop list (a trip where every day is empty still exports).
  - `tripToHtml(t)` additions: the header facts now include `about <h> h travelling between
    cities` (sum of `trip.legs` hours, one decimal) beside the CO2e figure; each stop shows its
    category as `<span class="category">` between the must-see chip and the cost; `.category` and
    `.must` styles added. Everything else is the round-29 page: title (cities and days), dates,
    travelers, pace, budget tier, budget summary (total, per person, per person per day,
    breakdown by category, by city), one `<section class="day">` per day with the city, theme,
    date, meta line, journey, note and stops with `start–end` times, name, must-see, category,
    cost and blurb, Notes, Good to know, train-times note and the data-quality footer. Inline
    CSS with a print stylesheet, no scripts, no external resources, every trip and caller string
    through `htmlEsc`.
  - The `tripToHtml` comment no longer says "not an `export_trip` format".
- `backend/src/server.ts`: the `export_trip` description names the printable HTML page (what is
  on it and that it needs no start date); the `format` enum description gains `html for a
  self-contained printable page`. `structuredContent` is the same `{ kind: 'export', format,
  filename, mimeType, text }` plus `dataQuality`.
- `backend/src/plan-cli.ts`: no code change: `--html <file>` already calls `tripToHtml`, so the
  CLI, the MCP tool and the view all return the same bytes for the same trip. Docs now say so.
- `frontend/`: `ExportFormat` gains `html`; `EXPORT_BUTTONS` gains `{ format: 'html', label:
  'Printable page (.html)', title: 'One self-contained page to print or save as PDF' }` after
  `Spreadsheet (.csv)` (seven buttons: ics, markdown, csv, html, kml, gpx, geojson);
  `EXPORT_ASK.html` is `a printable HTML page` for the refused-export toast.
- Tests: `backend/test/export-html.test.ts` (new, 7 tests) — `exportTrip` file name, MIME type,
  determinism, no start date; the page carries the title, dates, total, per person, travel hours,
  one section per day with times, names, categories, notes and blurbs, the budget rows by
  category, tips and the footer; a strict tag-balance reader parses it as one html document with
  one html/head/body/main/title/style, no `<script`, no `http://` or `https://`, no `src=`,
  `<link>`, `@import`, `url()` or embedded media; every user-controlled string escaped (a
  `<script>` interest, a destination name with a tag, and a hostile trip in title, city, theme,
  note, sight name, category and blurb, travel via/alternative, warnings and tips); a day with no
  stops keeps its section and says `0 sights`, and a trip with no stops at all still exports;
  golden check against `backend/test/golden/cli-plan-kyoto.html` (refreshed with
  `UPDATE_GOLDEN=1` for the category span and CSS); MCP `export_trip` format `html` (enum,
  description, text, `structuredContent`, undated trip with the title, a known sight and a budget
  figure). Updated enum assertions in `backend/test/export-csv.test.ts` and
  `backend/test/maps.test.ts`; `backend/test/cli-plan.test.ts` stays green against the refreshed
  golden.
- Snapshots: `backend/test/snapshots/live-off.json` changed only in the `export_trip` description
  and its `format` enum (html appended); every recorded answer is byte-identical.
  `frontend/test/snapshots/live-off-dom.json` gained only the one button in each of the nine trip
  renders (three themes × three trips).
- Scripts: `scripts/smoke.mjs` (format enum, an html call checking MIME, extension, doctype, no
  script or web address, four day sections, a known sight), `scripts/check-examples.mjs` (checks
  `export_trip` `format: "html"` returns the same page as `plan --html -`, 22 lines),
  `scripts/e2e-host.mjs` (clicks the Printable page button and checks `.html`, `text/html` and
  `<!doctype html>`), `scripts/bench.mjs` (html export timing, 0.057 ms for 7 days),
  `scripts/web-demo-check.mjs` (budget comment only: host.js 184.1 kB of 194, first load 221.7 kB
  of 226; budgets unchanged).
- Docs: README (the duplicated "Take it with you" bullets — three after round 35 — merged into
  one that covers CSV, the printable page and the share link; CLI section says `--html` is the
  same file as `export_trip` `format: "html"` and names the view button; tools table row),
  `backend/README.md`, `docs/ARCHITECTURE.md`, `docs/EXAMPLES.md` (the printable-page block now
  says it is `export_trip` `format: "html"` and names the travel hours and sight categories on the
  page), `docs/UI.md` (actions and button texts), `CLAUDE.md` (export.ts line),
  `CHANGELOG.md` (Tools, CLI and View bullets), `STATUS.md`, this log.

## Decisions

- `text/html` with no charset suffix, like the other formats' bare registered types
  (`text/csv`, `text/calendar`, `text/markdown`); the page declares `<meta charset="utf-8">`.
- No `PlanError` for an empty trip: unlike the CSV header, the page is still a readable document,
  and the brief asks for empty-day handling rather than a refusal.
- Travel hours are the sum of `trip.legs` hours (return leg included because it is a leg), one
  decimal, worded like the CO2e fact beside it.
- The category chip and the travel-hours fact change `tripToHtml` output for every caller, so
  the CLI golden, the examples block and the frontend snapshot were refreshed with it.
- The view gets the button because every other format has one and the page already exists; it
  sits with the documents, after the spreadsheet and before the maps.

## Gates (from `~/.cache/vibe-r13/r38-trip-export-html`, Node 24.22.0, at nice 19)

- `npm run build`: view 345.79 kB (103.79 kB gzip), backend bundle 360.7 kB.
- `npm run typecheck`: backend and frontend `tsc --noEmit` clean.
- `npm test -w backend`: 524 tests, 524 pass, 0 fail (7 new in `export-html.test.ts`).
- `npm run test:ui`: 157 pass, 0 fail. `npm run test:scripts`: 144 pass, 0 fail.
  `npm run test:worker`: 5 pass, 0 fail.
- `npm run examples`: all blocks ok, `EXAMPLES OK`, including `export_trip html: same page as
  plan --html - (22 lines checked)`.
- `npm run smoke`: `SMOKE OK` (13 tools; `export_trip html: 4-days-in-tokyo-kyoto.html, 11145
  chars, 4 days`).
- `npm run web:build` and `node scripts/web-demo-check.mjs`: web demo OK (host.js 184.1 kB of
  194 kB gzip, first load 221.7 kB of 226 kB; no leaks, no outside requests, no console errors,
  suggest step 5 cards, axe clean). `node scripts/e2e-host.mjs`: `E2E OK` (export files: 2 + 5
  saved: csv, html, kml, gpx, geojson). Both were run from the cache copy with Playwright's
  cached Chromium-1259 via `executablePath` (the committed scripts still launch
  `channel: 'chrome'`, as in CI).
- `npm run bench`: html export 0.0566 ms for a 7-day trip.

## Not changed, on purpose

- No dataset change: 198 cities, 2783 sights and 145 rail links are unchanged.
- No new CLI flag or option: `--html` already existed and already writes the same bytes.
- No new tool: `html` is one more format of `export_trip`; every other format and its text are
  unchanged, and the default format is still Markdown.
- The page stays English and server-rendered; no layout switch or interactive controls in it.
