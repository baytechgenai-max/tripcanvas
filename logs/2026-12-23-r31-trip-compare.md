# 2026-12-23: compare two trip options side by side (branch `r31/trip-compare`)

Round 31. `plan_trip` answers one request; nothing answered the next question a traveller asks:
"Kyoto and Osaka in April, or Lisbon and Porto in May — which is cheaper, and how much time goes on
the road?" This round adds a read-only, text-only tool `compare_trips` that plans two requests with
the same engine and reports them side by side. No view change: the answer is a table plus
`structuredContent`.

## What landed

- `backend/src/engine/compare.ts`:
  - `compareTrips(a, b, dests?)` plans both sides with `planTrip` and returns `CompareResult`:
    per side `title`, `cities` in planned order, `days`, `budget` (`tier`, `travelers`, all three
    `tiers` as `{ total, perPerson, perPersonPerDay }`, and `chosen` — the same numbers as the
    trip's `budget.total`, `perPerson`, `perPersonPerDay`), `travel` (`legs` with from/to/mode/hours,
    `totalHours`, hours grouped by `modes`, and a `summary` such as `1 leg: train 2.7 h` or
    `2 legs: train 7.7 h (7.7 h total)`), `sights` (`totals.stops`) and `firstCity` (`id`, `name`,
    `country`, `bestMonths`, `bestMonthsText`, yearly `avgHighC`/`rainyDays`, the `travelMonth` when a
    month or start date was given, and a short `note`).
  - `differences`: every figure is **A minus B** — `days`, `sights`, `travelHours`, `budget` per tier
    (`total`, `perPerson`, `perPersonPerDay`), plus winners `cheaperPerDay` and `cheaperTotal` (the
    same named tier on both sides, mid, so they are like for like), `moreTravel`, `moreSights`,
    `longer` (`'a'`, `'b'` or `'tie'`). A negative budget difference is therefore A cheaper.
  - `CompareError extends PlanError` with `side: 'a' | 'b'`: a `PlanError` from either `planTrip`
    call becomes `Trip A: …` or `Trip B: …` (suggestions kept), so `guarded()` returns it as a tool
    error and an unexpected exception still gets the fixed internal-error message.
  - `compareSummary(result)` prints the compact table (`| | A | B | A - B |` with Trip, Cities, Days,
    Sights, Inter-city travel, one row per tier as `total / per person`, first-city best months and
    climate), then the headline lines (cheaper per person per day at mid tier, cheaper in total,
    inter-city travel time, sights, length) and the standard disclaimer. Ties say `tie`.
- `backend/src/server.ts`: `compare_trips` registered like `plan_trip` with
  `{ a: planInput, b: planInput }` (both required; `a` and `b` carry the `plan_trip` shape and its
  size limits), `readOnlyHint: true`, `openWorldHint: false`, no `_meta.ui`. It returns the table and
  `structuredContent` with `dataQuality`. It is registered with `server.registerTool` rather than
  `registerAppTool`: it has no view to attach.
- Tests: `backend/test/compare.test.ts` (6 tests):
  - Schema: the tool is listed read-only, closed-world, no UI, `a` and `b` both required and each
    with the `plan_trip` shape.
  - Two valid trips (Tokyo/Kyoto 6 days April, 2 people; Lisbon/Porto 5 days May, 3 people): every
    field of `structuredContent` is checked against `planTrip` for the same request — cities, days,
    sights, each tier's total and per-person figures, legs, total hours, climate arrays and the
    travel month — and the text table is checked line by line (days `+1`, sights `+7`, travel
    `-0.7 h`, tier rows, climate notes, headlines, disclaimer).
  - Budget difference sign: A cheaper (Hanoi 3 days, 4 travellers) against B dearer (Paris, London,
    Edinburgh by train, 9 days, luxury) gives negative differences and A winning; flipped, the signs
    invert and the winners swap; per-person differences are A minus B with different party sizes.
  - A tie reports `tie`, not a winner.
  - One invalid side: `Trip B: Not in the TripCanvas dataset yet: Atlantis…` and `Trip A: …`; both
    invalid reports A; missing `b` / missing `a` fail validation naming that key; `b.days: 0` and
    `a.travellers: 7` fail naming the field.
  - `compareTrips` throws `CompareError` with `side` and remains a `PlanError`.
- Snapshots: `backend/test/snapshots/live-off.json` re-recorded — only the tools list gained
  `compare_trips`; every recorded answer is byte-identical. Header comment updated.
- Scripts: `scripts/smoke.mjs` (tool list and HTTP count 4 -> 5, annotations check, a real
  `compare_trips` call and an invalid-side call), `scripts/quickstart-check.mjs` (expected tools),
  `scripts/web-demo-check.mjs` (exact tool list now five), `scripts/check-examples.mjs` (example
  block added).
- Docs: README (tools table, the note after it, the "Compare two options" feature bullet),
  `backend/README.md`, `docs/ARCHITECTURE.md`, `docs/EXAMPLES.md` (a `compare_trips` block),
  `CHANGELOG.md`, `STATUS.md`, this log.

## Decisions

- Headline "cheaper per day" and "cheaper in total" compare the **mid** tier on both sides rather
  than each trip's chosen tier: a budget-tier trip against a luxury-tier one would otherwise "win"
  on tier choice rather than on the trip. Every tier is still in the table and `differences.budget`
  for callers that want another comparison, and each side reports its chosen tier (`budget.tier`,
  `budget.chosen`).
- `travelHours` sums planned leg hours (mode and hours per leg, grouped by mode in the summary);
  alternatives offered beside a leg (a flight kept when the train is taken) are not counted as
  travel time.
- `firstCity.note` uses the dataset's best months and yearly climate range, plus the given travel
  month (from `startDate` or `month`) when there is one; with no month it gives the yearly range.
- Per-person figures are `Math.round(total / travelers)` and per person per day
  `Math.round(total / travelers / days)`, the same rounding as `plan_trip`'s `budget.perPerson`
  and `perPersonPerDay`.
- Plan errors for both sides report the first side (A), as one error per call is the tool
  convention.

## Gates (from `~/.cache/vibe-r13/r31-trip-compare`, Node 24.22.0)

- `npm run typecheck` (backend and frontend `tsc --noEmit`): clean.
- `node --import tsx --test test/*.test.ts` (backend, via `heavy.sh trip`): 365 tests, 365 pass,
  0 fail (6 in `compare.test.ts`).
- `node --import tsx --test frontend/test/*.test.mjs`: 129 pass, 0 fail.
- `node --test scripts/test/*.test.mjs`: 144 pass, 0 fail.
- `npm run build` (frontend single-file view + backend bundle), then `node scripts/smoke.mjs`:
  `SMOKE OK` (tools, prompts, resource, validation, HTTP transport; compare_trips called).
- `node scripts/check-examples.mjs`: all blocks ok, `EXAMPLES OK` (10 examples including
  `compare_trips`, plus the CLI `--ics -` and `--html -` blocks).

## Not changed, on purpose

- No web view or frontend change: `compare_trips` has no UI resource (`_meta.ui` stays undefined),
  and the view's layouts and snapshots are untouched.
- No CLI subcommand for comparing: the brief is the MCP tool; the engine function `compareTrips`
  and `compareSummary` are exported for a CLI later.
- `plan_trip`, `export_trip` and `explore_destinations` inputs and text are untouched; no golden
  moved.
