# 2026-12-24: take the itinerary into a spreadsheet — CSV export (branch `r35/trip-export-csv`)

Round 35. `export_trip` already wrote Markdown, iCalendar and three map formats. This round adds
`csv`: the itinerary as a strictly tabular spreadsheet — a header row and one row per stop — for
Excel, Google Sheets or Numbers, from the MCP tool, the CLI (`plan --csv`) and the view's export
buttons.

## What landed

- `backend/src/engine/export.ts`:
  - `EXPORT_FORMATS` gains `csv` (appended: `markdown`, `ics`, `kml`, `gpx`, `geojson`, `csv`).
  - `CSV_COLUMNS`: `day`, `date`, `city`, `country`, `start time`, `end time`, `sight id`,
    `sight name`, `category`, `mustSee`.
  - `csvField(value)`: RFC 4180 quoting — a field with a comma, a double quote or a line break is
    wrapped in double quotes and its own quotes doubled; line breaks inside a field are written as
    CRLF so the whole file is CRLF-only; control characters other than tab and line breaks are
    dropped, as in the iCalendar export. Plain fields are not quoted.
  - `tripToCsv(t)`: header row plus one row per stop in visit order (days in order, stops in visit
    order; an empty day has no row). `date` is the day's own date, or `startDate` plus `day - 1`
    when the day lacks one, or blank without a `startDate` (the column stays, so the header is the
    same for every trip). `country` comes from the day's city in `trip.cities`. `mustSee` is
    `true` or `false`. No summary row and no trailing notes: strictly tabular. Rows end in CRLF
    and the last row does too.
  - `exportTrip(t, 'csv')` returns `{ filename: '<slug>.csv', mimeType: 'text/csv', text }`. A trip
    with no stops is refused with `PlanError('This trip has no stops to export as CSV.')` (the
    `tripToCsv` serializer alone returns the header row only). No start date is needed.
- `backend/src/server.ts`: `export_trip` description names the CSV format and its columns, the
  `format` enum description gains `csv for a spreadsheet with one row per stop`. `structuredContent`
  is the same `{ kind: 'export', format, filename, mimeType, text }` plus `dataQuality`.
- `backend/src/plan-cli.ts`: `--csv <file>` writes the CSV beside the Markdown (or prints it to
  stdout with `--csv -`), reports `Wrote <file>: CSV, <n> stops, <bytes> bytes.` on stderr, and
  needs no `--start-date`. `--ics`, `--html` and `--csv` can be combined; at most one may go to
  stdout (`--ics - and --csv - cannot both print to stdout; send one to a file`), and `--share`
  refuses `--csv -` like the others. `PLAN_USAGE` and `backend/src/index.ts` help mention `--csv`.
- `frontend/`: `ExportFormat` gains `csv`; `EXPORT_BUTTONS` gains
  `{ format: 'csv', label: 'Spreadsheet (.csv)', title: 'One row per stop for Excel, Google Sheets or Numbers' }`
  after Markdown; `EXPORT_ASK.csv` is `a CSV spreadsheet` for the refused-export toast.
- Tests: `backend/test/export-csv.test.ts` (new, 9 tests) — the sample trip (Tokyo + Kyoto, 5
  days) header, CRLF-only endings, one row per stop matching the plan field by field and no
  summary row; `mustSee` true only on the flagged stop; RFC 4180 quoting of commas, quotes and
  line breaks (raw text and round-tripped through a small CSV reader); control characters dropped;
  undated trips keep a blank date column and a day without its own date derives it from
  `startDate`; an empty day has no row and later days keep their number and date; empty trip
  (`tripToCsv` header only, `exportTrip` PlanError); file name, MIME type and text; MCP
  `export_trip` format `csv` (enum, description, text, `structuredContent`).
  `backend/test/cli-plan.test.ts` (3 new tests + `--help`/usage cases): `--csv <file>`, `--csv -`
  without a start date, `--ics ... --csv -`, write failure exit 1, stdout conflicts and
  `parsePlanArgs`. `backend/test/maps.test.ts`: `EXPORT_FORMATS` list. Frontend
  `frontend/test/export-buttons.test.mjs`: six buttons in every layout.
- Snapshots: `backend/test/snapshots/live-off.json` changed only in the `export_trip` description
  and its `format` enum (7 lines); every recorded answer is byte-identical.
  `frontend/test/snapshots/live-off-dom.json` gained only the one button in each of the nine trip
  renders (three themes × three trips).
- Scripts: `scripts/smoke.mjs` (format enum, a CSV call checking header, CRLF and MIME),
  `scripts/check-examples.mjs` + `docs/EXAMPLES.md` (a 9-line CSV block for two days in Kyoto, a
  `plan --csv -` CLI block; line splitting now accepts CRLF), `scripts/e2e-host.mjs` (clicks the
  Spreadsheet button and checks its MIME, extension and header), `scripts/bench.mjs` (CSV
  timing), `scripts/web-demo-check.mjs` (host.js budget 175 → 176 kB; first-load ceiling stays
  215 kB at 212.6 kB).
- Docs: README (feature bullet ×2, CLI section and examples, tools table row), `backend/README.md`
  (intro, CLI section, tools table row), `docs/ARCHITECTURE.md` (engine list, CLI line),
  `docs/EXAMPLES.md`, `docs/UI.md` (actions and button texts), `CLAUDE.md` (export.ts line),
  `CHANGELOG.md` (Tools and CLI bullets), `STATUS.md`, this log.

## Decisions

- Fixed header, always ten columns: `date` is kept and left blank without a `startDate` rather
  than dropped, so every export of the tool has the same shape for a spreadsheet reader. The
  brief's "date (if startDate)" is read as the value being present only with a start date.
- No summary row and no trailing notes: the brief asks for strictly tabular, so totals, the title
  and the disclaimer stay out of the CSV. Rows are stops only; an empty day contributes no row.
- CRLF row endings, as RFC 4180 specifies and as the iCalendar exporter already uses. Line breaks
  inside a quoted field are normalised to CRLF too, so the file never mixes endings; other
  control characters are dropped the way the calendar export drops them.
- No stops: the pure `tripToCsv` gives the header row (a valid zero-row table), while `exportTrip`
  — the path the MCP tool and `--csv` both take — refuses with a clear `PlanError`, the same split
  the calendar export uses for a missing start date.
- `text/csv`, no charset suffix and no BOM: the other formats use bare registered types
  (`text/calendar`, `text/markdown`), and the header stays the first bytes of the file.
- The view gets the button because every other format has one; its order keeps the documents
  together (Calendar, Markdown, Spreadsheet) before the maps.

## Gates (from `~/.cache/vibe-r13/r35-trip-export-csv`, Node 24.22.0, at nice 19)

- `npm run typecheck`: backend and frontend `tsc --noEmit` clean.
- `node --import tsx --test backend/test/*.test.ts`: 480 tests, 480 pass, 0 fail (12 new:
  9 in `export-csv.test.ts`, 3 in `cli-plan.test.ts`).
- `node --import tsx --test frontend/test/*.test.mjs`: 143 pass, 0 fail.
- `node --test scripts/test/*.test.mjs`: 144 pass, 0 fail.
- `node --import tsx --test infra/cloudflare/test/*.test.mjs`: 5 pass, 0 fail.
- Built frontend + backend (view 340.37 kB, 102.95 kB gzip; backend bundle 328.1 kB), then
  `npm run examples`: all blocks ok, `EXAMPLES OK` (including the CSV block and `plan --csv -`).
- `node scripts/smoke.mjs`: `SMOKE OK` (csv 4-days-in-tokyo-kyoto.csv, 15 stops).
- `npm run web:build` and `npm run web:check`: web demo OK (host.js 175.0 kB of 176 kB gzip,
  first load 212.6 kB of the 215 kB ceiling, no leaks, no outside requests).

## Not changed, on purpose

- No dataset change: 198 cities, 2783 sights and 145 rail links are unchanged.
- No new tool or schema fields: `export_trip` already took the same arguments as `plan_trip` plus
  `format`; only its description and format enum grew.
- No `e2e` run here (needs Chrome); the export step was extended for the next run.
