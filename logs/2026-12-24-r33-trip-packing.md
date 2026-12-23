# 2026-12-24: a packing list from the trip's climate — `packing_list` (branch `r33/trip-packing`)

Round 33. "What should I pack for Tokyo and Kyoto in April?" The dataset already carries monthly
climate for every city (`climate.avgHighC` and `climate.rainyDays`, 12 months), and the planner
reads it for best months and the season warning. This round turns it into a packing list for the
months a trip actually covers.

## What landed

- `backend/src/engine/packing.ts` (new):
  - `packingList(input: PlanInput, dests = allDestinations())` plans the request with `planTrip`
    (so every `plan_trip` rule — city resolution, `days`, `travellers`, `pace`, `avoid`, `mustSee`,
    `order`, errors — applies unchanged), then reads the month each planned day falls in: its
    `date` when `startDate` was given, otherwise the start `month` plus the day offset on a
    non-leap reference year (2027). Days are grouped into `cities`: one
    `{ city, month, avgHighC, rainyDays }` per city and month, in trip order; a stay that crosses
    into a new month lists the city again for the new month. Figures come straight from the
    destination's `climate` arrays.
  - `tempBand(avgHighC)`: warm > 24°C, mild 14–24°C (24 and 14 are mild), cool 5–14°C (5 is
    cool), cold < 5°C. Constants `RAIN_DAYS = 10`, `HEAVY_RAIN_DAYS = 15`, `SUN_HOT_C = 28`,
    `SUNNY_MAX_RAIN_DAYS = 6`.
  - Categories, in order, each only when it has items:
    - `Clothing layers` — one set per band present: cold (thermal base layers, insulated coat, hat
      gloves and warm socks), cool (warm mid-layers, a jacket), mild (light layers), warm (light
      breathable clothes, a light layer for cool evenings).
    - `Rain gear` — `Umbrella or packable rain jacket` when any city-month has ≥ 10 rainy days;
      `Waterproof shoes or quick-dry sandals` when any has ≥ 15.
    - `Sun protection` — `Sunscreen (SPF 30 or higher)` and `Sunglasses and a sun hat` when a
      city-month is hot (≥ 28°C) or warm and sunny (> 24°C with ≤ 6 rainy days); `Reusable water
      bottle` when a month is ≥ 28°C.
    - `Trip basics` — `Passport, ID and booking confirmations` (days, cities, travellers),
      `Day bag and comfortable walking shoes` (pace and walking km a day from the plan), and
      `Sleepwear and toiletries` (nights away) on trips of two or more days.
  - Every item's `why` cites the figures it comes from ("Bangkok in July has 18 rainy days.",
    "Tokyo in April has an average high of 19°C; Kyoto in April has an average high of 20°C."),
    up to three city-months then "and N more". No medical claims.
  - Errors (`PlanError`, so the tool returns them as text): a request with neither `startDate`
    nor `month` (or an unparseable `startDate` with no `month`) —
    `Packing list needs the travel month: give startDate (YYYY-MM-DD) or month (1-12) ...`; a
    city-month whose climate entry is missing, short or not a number —
    `No climate data for <City> in <Month>; the packing list cannot be built for that month.`
  - `packingSummary(r)`: a header (`Packing list for 6 days in Tokyo and Kyoto, April.`), a
    `Climate used:` line per city-month, one bullet list where each line is
    `- <Category>: <item> — <why>`, then the monthly-averages note and `DISCLAIMER`.
- `backend/src/server.ts`: `packing_list` registered after `day_trips` with `inputSchema: planInput`
  (the schema is reused, not copied), `readOnlyHint: true`, `openWorldHint: false`, no view.
  `structuredContent` is `{ days, cities, categories }` plus `dataQuality` (via `asStructured`).
- `backend/test/packing.test.ts` (new, 13 tests): temperature-band boundaries; tool registration
  and the same arguments as `plan_trip`; Bangkok in July (33°C, 18 rainy days) gives rain gear and
  light clothes with the figures in each `why` and no medical wording; Oslo in January (0°C, 12
  rainy days) gives warm layers and no sun protection; a single-day Tokyo trip (no overnight
  item); two cities in April (each city read for its own month, one mild item and one rain item
  citing both); a stay crossing April into May and a month-only 40-day December trip both list
  the city twice; dry mild Florence in May gets layers only; a mixed Oslo + Bangkok January trip
  gets cold and warm bands; sun protection from the sunny rule (Porto July, 25°C, 2 rainy days)
  and not for a warm wet month; missing month as engine error and tool error; missing climate
  data (short array, NaN rainy days, empty climate) naming city and month; the plan_trip rules
  (schema limits on `destinations`/`month`/`days`/`travellers`/`pace`, unknown city, `avoid`
  dropping a city, `mustSee` adding one, `travellers`/`pace` in basics); the exact
  `structuredContent` shape and dataset figures.
- Snapshots: `backend/test/snapshots/live-off.json` gained only the `packing_list` tool in the
  tools list; every recorded answer is byte-identical. `frontend/test/snapshots/live-off-dom.json`
  is unchanged.
- Scripts: `scripts/smoke.mjs` (tool list, annotations, a Bangkok call, a missing-month error,
  seven tools), `scripts/quickstart-check.mjs` and `scripts/web-demo-check.mjs` (tool lists; the
  first-load ceiling stays 210 kB at 208.5 kB, host.js 170.9 kB of 175), `scripts/check-examples.mjs`
  and `docs/EXAMPLES.md` (a `packing_list` example, 8 lines checked).
- Docs: README (feature bullet, tools table row, paragraph after `day_trips`), `backend/README.md`
  (intro count and tools table), `docs/ARCHITECTURE.md` (engine list, seven tools),
  `docs/EXAMPLES.md`, `CHANGELOG.md` (Server), `STATUS.md`, this log.

## Decisions

- Thresholds: rain gear from 10 rainy days (the planner's "wet season" is 15; a packing list
  wants to warn earlier), waterproof shoes from 15; sun protection at ≥ 28°C or warm-and-sunny
  (> 24°C with ≤ 6 rainy days); temperature bands exactly as the brief states, with the shared
  boundary values (14, 24) on the milder band and 5 on cool.
- The months come from the planned days, not the trip's start month: with `startDate` each day's
  own date is used, so a Tokyo-to-Kyoto trip starting in April reads April for both, and a stay
  that crosses a month boundary is read for both months. With only `month`, the trip starts on
  day 1 of that month and rolls over.
- The climate is read for every city the plan keeps: `avoid` drops a city before its climate is
  read, `mustSee` adds one, matching what `plan_trip` would answer.
- Empty categories are omitted; `Trip basics` is always present. A single-day trip has no
  sleepwear item.
- `structuredContent` is exactly `{ days, cities, categories }` plus `dataQuality`, as with every
  other tool; no `kind` field (the brief's shape has none).

## Gates (from `~/.cache/vibe-r13/r33-trip-packing`, Node 24.22.0, at nice 19)

- `npm run typecheck`: backend and frontend `tsc --noEmit` clean.
- `node --import tsx --test backend/test/*.test.ts`: 435 tests, 435 pass, 0 fail (13 in
  `packing.test.ts`).
- `node --import tsx --test frontend/test/*.test.mjs`: 143 pass, 0 fail.
- `node --test scripts/test/*.test.mjs`: 144 pass, 0 fail.
- `node --import tsx --test infra/cloudflare/test/*.test.mjs`: 5 pass, 0 fail.
- Built frontend + backend (view 340.24 kB, 102.88 kB gzip; backend bundle 307.9 kB), then
  `npm run examples`: all blocks ok, `EXAMPLES OK`.
- `node scripts/smoke.mjs`: `SMOKE OK`.
- `npm run web:build` and `npm run web:check`: web demo OK (host.js 170.9 kB gzip, first load
  208.5 kB of the 210 kB ceiling, no leaks, no outside requests).

## Not changed, on purpose

- No view change: `packing_list` is text only, like `compare_trips` and `day_trips`.
- No CLI flag: the brief is the MCP tool.
- No dataset change: 198 cities, 2783 sights and 145 rail links are unchanged; every city has
  all 12 climate months, and the missing-climate error is exercised with injected destinations.
