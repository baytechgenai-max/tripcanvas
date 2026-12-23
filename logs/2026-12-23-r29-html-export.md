# 2026-12-23: CLI `plan` with `--html <file>` (branch `r29/trip-html-export`)

Round 29. Round 28 added `tripcanvas-mcp plan ...` with Markdown/`--json` output and `--ics <file>`.
This round adds the other thing people print: `--html <file>` (and `--html -` for stdout), a single
self-contained printable HTML itinerary for the planned trip.

## What landed

- `backend/src/engine/export.ts`: `htmlEsc` and `tripToHtml(trip)`.
  - One self-contained HTML file: `<!doctype html>`, UTF-8, viewport, inline `<style>` in `<head>`,
    no scripts, no `<link>`, no `src=`, no `url()` / `@import`, no web addresses, system font stack.
  - Deterministic: a pure function of the trip, no clock read and no random id; the same trip gives
    the same bytes. An undated trip carries no dates at all.
  - Every string from the trip or the caller goes through `htmlEsc` (`& < > " '`, control
    characters HTML forbids dropped) before it reaches the page — title, city, day theme, note,
    sight names and blurbs, travel lines and `via`/alternatives, warnings (which quote what the
    caller typed), tips, train-times note and the data-quality disclaimer.
  - One `<section class="day" id="day-N">` per day: heading with city, day theme and date (when the
    trip is dated), a meta line (sights, walk km, paid activities per person), the journey between
    cities (`Train from Kyoto via ...: about 1 h, $17 per person (drive would be ...)`), the note,
    and the day's sights with the plan's own `start–end` times, price or "free", and blurb.
  - Header facts (dates, travelers, pace, budget tier, CO2e between cities), a cost summary
    (total / per person / per person per day, breakdown table, by city), Notes (warnings), Good to
    know (tips), the train-times note and the data-quality disclaimer — the same content the
    Markdown output has.
  - A light print stylesheet (`@media print`): 14 mm page margins, 11 pt text, no card padding or
    backgrounds, `break-inside: avoid` on days, stops and table rows, `break-after: avoid` on
    headings.
- `backend/src/plan-cli.ts`: `--html <file>` in `VALUE_FLAGS` and `PLAN_USAGE`; `--html -` prints
  only the page to stdout; `--html <file>` writes it and confirms on stderr (`Wrote x.html:
  printable HTML, N days, N bytes.`) while stdout still gets the Markdown (or `--json`). `--ics`
  and `--html` can be combined and at most one can be `-` (both `-` is exit 2 with a usage error).
  File outputs are written before any stdout output, so `--ics trip.ics --html -` writes the
  calendar and prints the page. Missing value, missing directory and other write failures follow
  the round-28 conventions: exit 2 for usage, exit 1 for a write failure with `cannot write ...`.
- `backend/src/index.ts`: `--help` and the header comment mention `--html`.
- `backend/test/cli-plan.test.ts`: 8 new tests (20 total): file write + stderr line + Markdown
  stdout; `--html -` self-contained checks (no script/link/src/url/http, one inline style block,
  `@media print`, one section per day); one section per day with city, dates, sights and times,
  train line and alternative, budget, tips, disclaimer and train-times note; no clock (undated
  trip has no dates, dated trip has only its own days); escaping of a hostile trip (script/img/
  iframe/quotes/`&` in title, city, theme, note, name, blurb, travel via and alternative, warning,
  tip) and of caller text in warnings through the CLI; golden snapshot; `--ics` + `--html` together
  and mixed stdout; `--html` write failure exit 1; bad usage cases; `parsePlanArgs`.
- `backend/test/golden/cli-plan-kyoto.html`: the whole page for `Kyoto --days 2 --start-date
  2027-04-12 --html -` (133 lines, LF like the other goldens; `UPDATE_GOLDEN=1` refreshes it).
- `scripts/check-examples.mjs`: a second CLI block runs `plan Kyoto --days 2 --start-date
  2027-04-12 --html -` against the built server and checks the first 22 lines (the inline `<style>`
  block shortened to one line) against `docs/EXAMPLES.md`.
- Docs: README ("From the terminal" and the "Take it with you" line), `backend/README.md`,
  `docs/EXAMPLES.md` (CLI printable-page block), `docs/ARCHITECTURE.md`, `CHANGELOG.md`,
  `STATUS.md`, this log.

## Gates (from `~/.cache/vibe-r13/r29-trip-html`, Node 24.22.0, run at nice 19 directly — the
## shared heavy queue was blocked at load > 200, so no heavy.sh slot was taken)

- `npm run typecheck`: backend and frontend `tsc --noEmit` clean.
- `npm test -w backend`: 345 tests, 345 pass, 0 fail (20 in `cli-plan.test.ts`).
- `npm run examples` (after `node scripts/build-backend.mjs`): all blocks ok, including
  `plan --ics -` (15 lines) and `plan --html -` (22 lines); `EXAMPLES OK`.
- `node --test scripts/test/docs-counts.test.mjs`: 7/7 pass; `npm run test:scripts`: 144/144 pass.
- Built CLI smoke: `plan ... --html file` exits 0, confirmation on stderr, file byte-identical to
  the golden; `--ics - --html -` exits 2; an unwritable path exits 1 (`cannot write`).

## Not changed, on purpose

- `html` is not added to `EXPORT_FORMATS` / the `export_trip` MCP tool: the brief is the CLI, and
  adding a format would change the tool enum, the live-off snapshots, smoke, quickstart and the
  documented tool surface for a format no view button calls.
- No new chip, button or settings in the view; the view's exports stay Markdown, `.ics` and the
  map formats.
- The page is English like the rest of the CLI output; no language switch.
