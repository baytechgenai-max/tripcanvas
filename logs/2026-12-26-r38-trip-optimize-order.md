# 2026-12-26: best order to visit a list of cities — `optimize_order` (branch `r38/trip-optimize-order`)

Round 38. `plan_trip` orders a trip's cities by nearest neighbour and 2-opt, and `compare_trips`
puts two plans side by side. This round answers the question a traveller asks before booking —
"what is the best order to visit Florence, Rome and Venice, and how much does my order cost me?"
— with a new read-only, closed-world, text-only MCP tool `optimize_order`: every pair of 2 to 8
cities is costed with the planner's own leg builder, every order is checked, and the least total
travel time wins (ties broken alphabetically), compared with the order the caller gave.

## What landed

- `backend/src/engine/planner.ts`: `buildLeg` exported (it was a private helper) so the new tool
  uses the planner's own leg builder — the same train-or-flight-or-drive choice (`legMode`),
  `legFigures` hours, per-person mid-tier cost, CO2, distance and alternatives `plan_trip` uses.
  No change to its behaviour or output.
- `backend/src/engine/order.ts` (new):
  - Constants: `ORDER_MIN_CITIES = 2`, `ORDER_MAX_CITIES = 8`, `ORDER_DEFAULT_DAYS = 7`,
    `ORDER_DEFAULT_TRAVELLERS = 2`, `ORDER_DEFAULT_PACE = 'balanced'`, `ORDER_TIER = 'mid'`,
    `ORDER_MAX_PERMUTATIONS = 40320` (8!).
  - `optimizeOrder(params, dests = allDestinations())`:
    - `cities`: a list or text like `"Florence, Rome and Venice"` (split on commas, semicolons,
      `&`, `+` and "and", cleaned with `plain`), resolved with `resolveDestination` exactly like
      `plan_trip`'s destinations: names, ids, aliases, accents, small typos (a note says how it was
      read), a country as its best-covered city (with a note, like `best_months`). A city listed
      twice is kept once (with a note). Unknown cities are a `PlanError` naming every one, with
      close suggestions (`Not in the TripCanvas dataset yet: Atlantis. Did you mean: ...?`).
      Fewer than 2 (or none, or only duplicates) or more than 8 cities are a `PlanError` with a
      clear message; more than 8 says the search is exact up to 8 cities (40,320 orders).
    - `days` (whole number 1 to `MAX_DAYS` 60, default 7), `travellers` (whole number 1 to
      `MAX_TRAVELLERS` 6, default 2), `pace` (`relaxed`, `balanced`, `packed`, default balanced)
      and `roundTrip` (boolean, default false) are validated; `days` and `pace` frame the answer
      only. Defaults are filled in the result.
    - `start`: optional city from the list (resolved like the cities; a start outside the list is
      a `PlanError`: `start must be one of the cities in the list: London and Paris (got "Madrid").`).
      The best order must begin there. When the caller's list does not begin at the start city,
      the caller's order is rotated to begin there (the same cycle on a round trip) and a note
      says so, so both sides hold the start city fixed.
    - Every ordered pair `(a, b)`, `a ≠ b`, is costed once with `buildLeg(a, b, 'mid')`.
    - Exact search over every permutation (all `n!`; `(n-1)!` when a start city is fixed), with a
      deterministic cap of `ORDER_MAX_PERMUTATIONS` orders checked. Objective: least total travel
      hours (sum of the leg hours, one decimal); a round trip adds the last-to-first leg. Ties are
      broken alphabetically: compare city names in turn (lowercase code-unit order, then the name
      as written, then the id), never the locale or the input order.
    - Comparison: `inputTravelHours` / `inputCostUSD` (whole party, mid tier) for the caller's
      order and `bestTravelHours` / `bestCostUSD` for the best; `savingHours = max(0, input −
      best)` (one decimal); `savingCostPerPersonUSD = input per-person cost − best per-person
      cost`; `savingCostUSD = savingCostPerPersonUSD × travellers`. The quickest order can cost
      more than the given one: the cost saving is then reported negative (the text says so), since
      the objective is travel time, not cost.
    - `legs`: the best order's legs as `buildLeg` returns them (per-person mid-tier `costUSD`),
      each with its `mode` and `hours`; the round trip's return leg is last and flagged
      `return: true`.
    - Result: `{ kind: 'order', inputOrder, bestOrder, inputTravelHours, bestTravelHours,
      savingHours, savingCostUSD, savingCostPerPersonUSD, inputCostUSD, bestCostUSD, legs,
      roundTrip, travellers, days, pace, start?, notes? }` (city names in the orders).
  - `optimizeOrderSummary(r)`: header (`Best order for Rome, Florence and Venice (7 days, 2
    travellers, balanced pace, mid tier):`, adding `round trip` and `starting at X` when set),
    `Your order: ... — 6.3 h, $184 for 2 travellers ($92 per person).`, `Best order: ... — 4.6 h,
    $142 ...`, the saving line (`Saving: 1.7 h and $42 ($21 per person).`; negative cost:
    `Saving: 0.1 h, but the best order costs $28 more ($14 per person).`; zero cost: `at the same
    travel cost`), or when no order is faster `Your order is already the best: no faster order
    visits these cities, so there is nothing to save.`, or for a tie with a different order `Your
    order is already as fast as the best: no order beats 9.5 h. The alphabetical pick Lisbon →
    Madrid → Porto ties it and costs the same.`; the legs numbered (`1. Rome → Florence: train,
    2.0 h, $37.`, `4. Paris → London (return): train, 2.8 h, $50.`), the round-trip line, the
    method/tie note, notes and `DISCLAIMER`.
- `backend/src/types.ts`: `OptimizeOrderResult`.
- `backend/src/server.ts`: `optimize_order` registered after `fit_budget` (read-only, closed-world,
  text only, no view). Input schema `optimizeOrderInput`: `cities` as a list of 1 to 8 strings
  (max 200 characters) or text (max 2,000), plus optional `days` (1-60), `travellers` (1-6),
  `start` (max 200), `roundTrip` and `pace`. Fewer than 2, more than 8 in text, unknown cities and a
  bad `start` reach the engine and come back as its `PlanError` text; out-of-range days/travellers,
  an unknown pace, a non-string `roundTrip` and a list over 8 items are refused by the schema.
  `structuredContent` is the result plus `dataQuality`.
- Tests: `backend/test/trip-optimize-order.test.ts` (new, 12 tests) — registration and schema;
  3-city case where the best order differs (`Florence, Rome, Venice` → `Rome, Florence, Venice`,
  6.3 h → 4.6 h, saving 1.7 h and $42 for 2 travellers); 4-city case where the best order differs
  (`Paris, London, Amsterdam, Brussels` → `Amsterdam, Brussels, Paris, London`, 9.7 h → 7.1 h,
  saving 2.6 h and $20 for 2 or $40 for 4, plus the 1-traveller text); the given order already
  best (`Lisbon, Madrid, Porto`, 0 saving) and its reverse tying on hours; round trip (3-city
  cycle, 4-city different best cycle with the return leg last, negative cost saving, rotation tie);
  start city (rotation note, id start, start first, errors for a start outside the list/empty/non-
  string, round trip with start); savings arithmetic from `buildLeg` and brute-force agreement
  over every permutation including the alphabetical tie-break; 8 cities (40,320-order search,
  input-order independence, fixed start); 1 city, 9 cities, duplicates, unknown city, text list,
  ids, fuzzy name, country name, days/travellers/pace/roundTrip validation; determinism (repeated
  and shuffled inputs, alphabetical tie across all input orders); MCP text/structuredContent/
  `isError` cases; summary formatting.
- Snapshots: `backend/test/snapshots/live-off.json` gained only the `optimize_order` tool (its
  description and input schema); every recorded answer is byte-identical.
- Scripts: `scripts/smoke.mjs` (tool list and annotations, a 3-city call, an already-best call,
  an unknown-city error, fourteen tools), `scripts/quickstart-check.mjs` and
  `scripts/web-demo-check.mjs` (tool lists; the web-demo budget comment notes host.js 184.3 kB of
  194 kB and first load 221.8 kB of 226 kB, budgets unchanged),
  `scripts/check-examples.mjs` + `docs/EXAMPLES.md` (an 8-line `optimize_order` block).
- Docs: README (feature bullet, tools table row, paragraph after `fit_budget`),
  `backend/README.md` (intro count and tools table, paragraph), `docs/ARCHITECTURE.md` (engine
  list, fourteen tools), `docs/EXAMPLES.md`, `CHANGELOG.md` (Tools), `CLAUDE.md` (engine list),
  `STATUS.md`, this log.

## Decisions

- One leg builder: every pair goes through the exported `buildLeg` at `mid`, so the hours and
  costs are exactly what `plan_trip` would quote for those legs (including the train graph, short
  hops by road and the alternatives). No new dataset fields and no new travel maths.
- The objective is total travel hours, as the brief says. When the quicker order costs more, the
  cost saving is negative and the text says the best order costs $X more; a slower order is never
  preferred for being cheaper.
- Ties are broken alphabetically by the sequence of city names (then id) and the search always
  checks the same set of permutations, so the best order is deterministic and independent of the
  order the caller typed; for a round trip the alphabetical rotation of the best cycle wins.
- A `start` city fixes the first city. The caller's order is rotated to begin there so the two
  orders are comparable under the same constraint; the note says what rotation was applied.
- With no faster order the text says "already the best"; when the given order ties the best time
  but is a different sequence, it says "already as fast as the best" and names the alphabetical
  pick (the previous sentence would be misleading if it hid a different `bestOrder`).
- The search is capped at 8 cities (8! = 40,320) with a deterministic permutation counter; more
  than 8 is refused before any leg is built rather than approximated.
- `savingCostUSD` and the input/best cost fields are for the whole party at the mid tier, like
  `plan_trip`'s totals; each `leg.costUSD` stays per person, like every other leg in the API.

## Gates (from `~/.cache/vibe-r13/r38-trip-optimize-order`, Node 24.22.0, at nice 19)

- `npm run typecheck`: backend and frontend `tsc --noEmit` clean.
- `node --import tsx --test backend/test/*.test.ts`: 529 tests, 529 pass, 0 fail (12 new in
  `trip-optimize-order.test.ts`).
- `node --import tsx --test frontend/test/*.test.mjs`: 157 pass, 0 fail.
- `node --test scripts/test/*.test.mjs`: 144 pass, 0 fail.
- `node --import tsx --test infra/cloudflare/test/*.test.mjs`: 5 pass, 0 fail.
- Built frontend + backend (view 345.66 kB, 103.73 kB gzip; backend bundle 372.5 kB), then
  `npm run examples`: all blocks ok, `EXAMPLES OK` (including the 8-line `optimize_order` block).
- `node scripts/smoke.mjs`: `SMOKE OK` (14 tools; optimize_order Rome first saves 1.7 h and $42;
  already-best order named; unknown city `isError`).
- `npm run web:build` and `node scripts/web-demo-check.mjs` (with `executablePath` pointed at
  Playwright's cached Chromium-1259 in the cache copy; the committed script keeps channel `chrome`):
  web demo OK — no leaks; gzip host.js 184.3 kB of its 194 kB budget, dataset-index.js 28.9 kB,
  140 chunks 317.4 kB (largest us.js 10.6 kB), view.html 100.8 kB, index.html 4.1 kB, first load
  221.8 kB of the 226 kB ceiling; every browser step passed (budgets were left unchanged; the first
  attempt timed out on one wait under load 128 and passed on rerun).
- `node scripts/quickstart-check.mjs`: `npm install`, `npm run build`, the stdio server and its
  tool list (`expectTools` with fourteen tools) and both `start:http` servers passed; the run was
  then paused by `heavy.sh` under load > 120 (other jobs on the machine) and hit the 900 s
  background limit at the `npm run demo` step, and a retry could not get a `trip` heavy slot
  (both held by other jobs, load about 180). The remaining steps it would run were run directly:
  `npm run web:build` + `node scripts/web-demo-check.mjs` passed, and `scripts/smoke.mjs` passed.

## Not changed, on purpose

- No dataset change: 198 cities, 2783 sights and 145 rail links are unchanged.
- No CLI flag: the brief is the MCP tool.
- No view change: the tool is text only, and no existing API was renamed or removed.
