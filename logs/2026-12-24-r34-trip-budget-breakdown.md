# 2026-12-24: where the money goes — `budget_breakdown` (branch `r34/trip-budget-breakdown`)

Round 34. "Where does the budget go for Tokyo and Kyoto in April?" `plan_trip` already computes
`budget.breakdown` (`stay`, `food`, `localTransport`, `activities`, `intercity`), `budget.byCity`
and `budget.alternatives` (the total in all three tiers). This round adds a read-only tool that
plans a `plan_trip` request with the same engine and lays that budget out: each category with its
amount and share of the total, the per-city totals and what the same trip costs in the other two
tiers. The budget is never recomputed.

## What landed

- `backend/src/engine/budget.ts` (new):
  - `BUDGET_TIERS = ['budget', 'mid', 'luxury']` and `BUDGET_CATEGORIES`: the five
    `TripBudget.breakdown` keys with the labels the exports use (`Stay`, `Food`,
    `Local transport`, `Activities`, `Between cities`), in a fixed tie-break order.
  - `budgetBreakdown(input: PlanInput, tier?: BudgetTier, dests = allDestinations())`: validates
    `tier` (anything else is a `PlanError`, `Unknown budget tier "x". Use budget, mid or luxury.`),
    then calls `planTrip(tier ? { ...input, style: tier } : input, dests)` and reads
    `trip.budget` — no arithmetic of its own beyond the percentages. Omit `tier` to get the tier
    `plan_trip` would pick (`style`, then the best tier `budgetUSD` covers, otherwise mid); give
    it to override that choice, even when the request carries `style` or `budgetUSD`.
  - Returns `{ tier, total, perPerson, perPersonPerDay, categories, byCity, alternatives }`:
    - `categories`: all five, `{ name, amount, percent }`, sorted by amount descending (ties keep
      the fixed order above). `percent` is `round(amount / total * 100, 1)` (0 when the total is
      0); the amounts are `plan_trip`'s own rounded figures, so they sum to `total`.
    - `byCity`: `{ name, total }` per city, in trip order (the `id` from `TripBudget.byCity` is
      left out of the tool's shape).
    - `alternatives`: the same `Record<BudgetTier, number>` map `plan_trip` returns (all three
      tier totals, including the chosen tier).
  - `budgetSummary(r)`: a header (`Budget breakdown (Mid tier): $2,067 total, $1,034 per person,
    $172 per person per day.`), a compact table (`| Category | Amount | % of total |`, amounts
    right-aligned, percentages to one decimal), `By city:` with one `- <City>: $<total>` line per
    city, `Other tiers for the same trip:` with one `- <Tier>: $<total> total` line for each of
    the two tiers not chosen, then `DISCLAIMER`.
- `backend/src/server.ts`: `budget_breakdown` registered after `find_sight` and before
  `packing_list`, with `inputSchema: planInput.extend({ tier: Tier.optional() })` (the plan_trip
  schema reused, plus the enum), `readOnlyHint: true`, `openWorldHint: false`, no view.
  `structuredContent` is `{ tier, total, perPerson, perPersonPerDay, categories, byCity,
  alternatives }` plus `dataQuality` (via `asStructured`). Every `PlanError` from `planTrip`
  comes back as the tool's error text unchanged; schema validation refuses a bad `tier` or bad
  request before the engine runs.
- `backend/test/trip-budget-breakdown.test.ts` (new, 12 tests): tool registration, annotations,
  no view, schema properties equal to `plan_trip`'s plus `tier`, `tier` enum and description; the
  default tier is the one `plan_trip` picks (mid; `style: 'luxury'`; `budgetUSD: 1500` picks
  budget at $1,043); for the sample trip (Tokyo, Kyoto, 6 days, April) in all three tiers the
  five categories sum to the total, the percentages sum to 100 ± 0.5 and each percent is its
  share, and the amounts, totals and alternatives equal `plan_trip`'s budget; categories sorted
  largest first (Stay first, Between cities last at mid); per-city totals sum to the total (Tokyo
  $1,083, Kyoto $984; single city Lisbon equals its total); a tier override changes the numbers
  (budget < mid < luxury) and beats `style` and `budgetUSD`; `travellers` change the party totals
  and per-person split as in `plan_trip`; an unknown city is the same `PlanError` and an empty
  `destinations` is a validation error; an invalid tier (`cheap`, `Luxury`, ``, `mid `) is a
  `PlanError` in the engine and a tool validation error over MCP; the exact `structuredContent`
  keys and item keys; the exact text (head, table rows in category order, per-city lines, the
  two other tiers, the disclaimer, and the luxury override listing Budget and Mid instead).
- Snapshots: `backend/test/snapshots/live-off.json` gained only the `budget_breakdown` tool in
  the tools list (211 added lines, nothing removed); every recorded answer is byte-identical.
- Scripts: `scripts/smoke.mjs` (tool list, annotations, a Tokyo/Kyoto mid call, a budget-tier
  call, an invalid tier, nine tools), `scripts/quickstart-check.mjs` and
  `scripts/web-demo-check.mjs` (tool lists; first load 210.8 kB of the 215 kB ceiling, host.js
  173.3 kB of its 175 kB budget), `scripts/check-examples.mjs` and `docs/EXAMPLES.md` (a
  `budget_breakdown` example, 14 lines checked).
- Docs: README (feature bullet, tools table row, paragraph after `packing_list`),
  `backend/README.md` (intro count nine tools, tools table, paragraph), `docs/ARCHITECTURE.md`
  (engine list and nine tools), `docs/EXAMPLES.md`, `CHANGELOG.md` (Server), `STATUS.md`, this log.

## Decisions

- The breakdown is read from `planTrip`, never recomputed: a tier override is the same request
  with `style: tier`, so the schedule, city resolution, `avoid`/`mustSee`/`order`, `travellers`
  and `budgetUSD` handling and every error are `plan_trip`'s own. A test pins each figure to the
  `planTrip` budget for all three tiers.
- Category labels are the ones the Markdown/HTML exports and the view already use (`Stay`,
  `Food`, `Local transport`, `Activities`, `Between cities`), so a reader sees the same words
  everywhere; ties in amount keep that fixed order, so the sort is stable and deterministic.
- `alternatives` is `plan_trip`'s map of all three tier totals, not only the other two: the field
  is the same name and shape as `TripBudget.alternatives`, and the text lists the two tiers not
  chosen. The chosen tier's total is `total`.
- `byCity` is `{ name, total }` as the brief specifies (no `id`); `structuredContent` has exactly
  the brief's keys plus the `dataQuality` every tool carries, no `kind` field.
- Percentages are rounded to one decimal (the amounts are whole dollars, so the shares rarely
  divide evenly); they are a display share of `total`, not a re-derived cost.
- Text only, no view: like `compare_trips`, `day_trips`, `find_sight` and `packing_list`.

## Gates (from `~/.cache/vibe-r13/r34-trip-budget-breakdown`, Node 24.22.0, at nice 19)

- `npm run typecheck`: backend and frontend `tsc --noEmit` clean.
- `node --import tsx --test backend/test/*.test.ts`: 457 tests, 457 pass, 0 fail (12 in
  `trip-budget-breakdown.test.ts`).
- `node --import tsx --test frontend/test/*.test.mjs`: 143 pass, 0 fail.
- `node --test scripts/test/*.test.mjs`: 144 pass, 0 fail.
- `node --import tsx --test infra/cloudflare/test/*.test.mjs`: 5 pass, 0 fail.
- Built frontend + backend (view 340.24 kB, 102.88 kB gzip; backend bundle 318.5 kB), then
  `npm run examples`: all blocks ok, `budget_breakdown: 14 lines checked`, `EXAMPLES OK`.
- `node scripts/smoke.mjs`: `SMOKE OK`.
- `node scripts/quickstart-check.mjs`: 7 README commands and 4 checks passed.
- `npm run web:build` and `npm run web:check`: web demo OK (host.js 173.3 kB gzip of 175, first
  load 210.8 kB of 215, no leaks, no outside requests).

## Not changed, on purpose

- No view change: `budget_breakdown` is text only.
- No CLI flag: the brief is the MCP tool.
- No dataset change: 198 cities, 2783 sights and 145 rail links are unchanged.
- No change to `plan_trip`, `export_trip` or `TripBudget`: the new tool reads the existing budget.
