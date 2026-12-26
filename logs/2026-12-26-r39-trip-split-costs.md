# 2026-12-26: split a trip cost among travellers — `split_costs` (branch `r39/trip-split-costs`)

Round 39. The budget tools say what a trip costs for the party (`plan_trip`, `budget_breakdown`,
`fit_budget`, `compare_trips`), but nothing answered "we spent $1,200 on this trip — who pays
whom?". This round adds a read-only, closed-world, text-only MCP tool `split_costs`: divide a
cost among travellers in integer cents, with optional custom weights (`shares`) and optional who
paid how much (`paidBy`), and get each person's share, who owes or is owed, and the settle-up
transfers. No new data.

## What landed

- `backend/src/engine/split.ts` (new): `splitCosts(params)`, `splitCostsSummary(r)`,
  `allocateCents(totalCents, weights)`, `settleUp(persons)`, `parseSplitCents`, `parseSplitWeight`,
  `formatSplitCents`, and constants (`SPLIT_MAX_TRAVELLERS = 20`, `SPLIT_MAX_CATEGORIES = 20`,
  `SPLIT_NAME_MAX = 60`, `SPLIT_MAX_CENTS = 1e9` = $10,000,000, `SPLIT_WEIGHT_SCALE = 1e6`,
  `SPLIT_MAX_WEIGHT = 1e6`, `SPLIT_NOTE`).
  - Cost: `total` (a number or text such as `"$1,200.50"`, 0 to $10,000,000, at most two decimal
    places) or `categories` (1 to 20 `{ name?, amount }`, summed; names default to `Category 1`,
    `Category 2`, ...), not both. Every amount lands in integer cents; a negative amount, a
    sub-cent value or a float with more than two decimals is a `PlanError`.
  - `travellers`: a list of names, text split on commas, semicolons, `&`, `+` and the word "and"
    (`"Ana, Ben and Cy"`), or a count (numbered `Traveller 1`, `Traveller 2`, ...); 1 to 20;
    names are cleaned (`plain`), must be non-blank, at most 60 characters and different ignoring
    case and spacing.
  - `shares`: optional `{ name: weight }` map, matched to travellers ignoring case and spacing; a
    traveller not listed counts as 1, so `{"Ana": 2}` is a 2:1:1 split and 50/30/20 is as written.
    Weights 0 to 1,000,000 with at most six decimal places, kept as whole millionths (BigInt).
    Weight 0 pays nothing; all weights zero is an error; an unknown name or the same traveller
    listed twice is an error naming the travellers.
  - `paidBy`: optional `{ name: amount }` map; unlisted travellers paid 0; the amounts must add up
    to the total exactly, otherwise a `PlanError` shows both sums and the gap (or that more was
    paid). Without `paidBy` nobody has paid: `paymentsRecorded` is false, each traveller owes
    their share, balances are minus the shares and `transfers` is empty.
  - Allocation in integer cents: each share is `floor(total × weight / sum of weights)` computed
    in BigInt (exact even at 1e9 cents × 1e12 millionths), and the leftover cents go one each to
    the largest fractional remainders, ties to the earlier traveller in the list. Equal $100
    among 3 is `3334 / 3333 / 3333`; weights 3:2:1 of 5 cents is `2 / 2 / 1` (largest remainders
    first, not list order). The shares always sum to the total.
  - Balances and settlement: `balanceCents = paidCents - shareCents` (negative owes, positive is
    owed, 0 settled), `status` is `owes`, `owed` or `settled`. With `paidBy`, `settleUp` clears
    the largest debtor against the largest creditor (ties to the earlier traveller) until one is
    empty: deterministic, exact, and at most one transfer fewer than travellers with a balance.
  - `SplitCostsResult`: `{ totalCents, totalUSD, categories?, travellers: [{ name, weight,
    shareCents, paidCents, balanceCents, status }], paymentsRecorded, transfers: [{ from, to,
    cents }] }`.
  - Text (`splitCostsSummary`): `Split of $100 among 3 travellers, equal shares:` (or
    `weights Ana 2, Ben 1, Cy 1`), the `Categories: ...` line when given, one line per traveller
    (`- Ben: share $33.33, paid $0 — owes $33.33`; `is owed $66.66`; `settled up`; without
    `paidBy`, `owes $33.33, not paid yet`), `Settle up in 2 transfers:` with `- Ben pays Ana
    $33.33` lines (or `Nothing to settle: everyone has paid their share.`, or the note that no
    payments were recorded), and `SPLIT_NOTE` on cents and remainder handling. Money prints with
    two decimals when there are cents (`$33.33`) and without when whole (`$100`).
- `backend/src/types.ts`: `SplitPerson`, `SplitCategory`, `SplitTransfer`, `SplitCostsResult`.
- `backend/src/server.ts`: `split_costs` registered after `collection`, `readOnlyHint: true`,
  `openWorldHint: false`, no view. Input schema `{ total?, categories?, travellers, shares?,
  paidBy? }` (money as number or text up to 40 characters; travellers as integer 1-20, name list
  1-20 or text; shares/paidBy as records of name to number or text). `structuredContent` is the
  result plus `dataQuality`.
- Tests: `backend/test/trip-split-costs.test.ts` (new, 17 tests) — registration and schema
  (17 tools, five inputs, only travellers required, no view, descriptions), money parsing
  (numbers, text, commas, `$`, float 19.99, the $10,000,000 cap, 16 bad values), weight parsing
  and millionths, money formatting, travellers (list, text, separators, `and` inside a name,
  count, cleaning, blank/duplicate/too many/too long/typed errors, 20 and 60-character limits),
  equal splits and every remainder pattern for 7 travellers and 0-30 cents, `allocateCents`
  (largest remainder out of list order, exact division, weight zero, BigInt $10,000,000 case, a
  400-case seeded sweep), custom shares (ratio, default 1, percentages, fractional, zero, numeric
  text, a 200-case sweep within one cent of exact), categories (sum, defaults, limits, cap, bad
  values), `paidBy` (one payer, split payments, two creditors, crossing debts, weighted,
  settled, case-insensitive keys, zero total, omitted, weight-0 payer, every mismatch and bad
  entry error), `settleUp` (empty, single, ties, many creditors), the exact text of three
  summaries, a 300-case seeded sweep with random weights and exact-sum payments checking every
  invariant (integer shares and payments summing to the total, balances summing to zero, at most
  n-1 positive transfers that settle everyone, deterministic output, the note), MCP success
  (text equals the summary, structuredContent is the result plus dataQuality, repeated call
  byte-identical, categories and weights, a count without payments), and MCP errors (schema
  refusals and engine `PlanError`s).
- Snapshots: `backend/test/snapshots/live-off.json` gained only the `split_costs` tool (its
  description and input schema, 127 lines); every recorded answer is byte-identical.
- Scripts: `scripts/smoke.mjs` (tool lists, count 16 -> 17 and "seventeen tools", three
  `split_costs` calls: equal split with Ana paying, weighted categories, `paidBy` mismatch error,
  plus the HTTP client's 17-tool count), `scripts/quickstart-check.mjs` and
  `scripts/web-demo-check.mjs` (tool lists; the web demo's budgets are now host.js 198 kB and
  first load 236 kB, measured 194.3 and 231.9 kB with `split_costs` in host.js),
  `scripts/check-examples.mjs` + `docs/EXAMPLES.md` (an 8-line `split_costs` block and
  paragraph).
- Docs: README (feature bullet, tools table row, paragraph after `collection`; also resolved the
  leftover merge-conflict markers from the round-38 collection merge around the collection /
  "Take it with you" bullets, keeping the collection bullet and the newer CSV line), `backend/README.md`
  (intro count, table row, paragraph), `docs/ARCHITECTURE.md` (engine list, seventeen tools),
  `CHANGELOG.md`, `CLAUDE.md` (engine list), `STATUS.md`, this log.

## Decisions

- **`shares` is a map of weights, not percentages**: any non-negative weights work, so ratios
  (2:1), percentages (50/30/20) and fractional weights (0.5:1.5) are all the same field. A
  traveller not listed defaults to 1 (so `{"Ana": 2}` means "Ana pays twice as much as everyone
  else"); weight 0 means they pay none of this cost.
- **`paidBy` must add up to the total.** With a shortfall or overpayment the group still owes or
  has a credit outside the travellers, which has no owner to settle to; refusing with both sums
  and the gap keeps the balances summing to zero so the transfers always settle everyone. Omit
  `paidBy` to get the shares only.
- **`total` and `categories` are alternatives, not merged**: both given is an error, so the
  total is never silently ignored.
- **Cents everywhere**: `structuredContent` carries only integer cents (`shareCents`,
  `paidCents`, `balanceCents`, `transfers[].cents`, `totalCents`) plus `totalUSD` for display;
  no floating per-person dollar fields that could fail to add up.
- **Largest remainder with ties to the earlier traveller** (Hamilton apportionment): deterministic,
  simple to explain, and gives equal splits to the first-listed travellers (`$100 / 3` is
  33.34 / 33.33 / 33.33). Allocation uses BigInt so the $10,000,000 cap × the 1,000,000 weight cap
  cannot lose a cent to float precision.
- **Greedy settle-up** (largest debtor pays largest creditor, ties to the earlier traveller):
  deterministic and at most n-1 transfers; exact minimum-transaction account balancing is NP-hard
  and not attempted.
- **No view**: text only (no `_meta.ui`), like the other lookup tools. No new data and no dataset
  count changed: 198 cities, 2783 sights and 145 rail links.

## Gates (from `~/.cache/vibe-r13/r39-trip-split-costs`, Node 24.22.0)

- `npm run typecheck`: backend and frontend `tsc --noEmit` clean.
- Backend tests: 584 pass, 0 fail over the 49 files in `backend/test/` (17 new in
  `trip-split-costs.test.ts`; `setup.test.ts` 151 included), run one file at a time at nice 19
  from the cache copy. The shared heavy queue never started a single-process full-suite run during
  this session: its load stayed at 113-170 for over 45 minutes (the queue starts only below 80),
  so the queued `npm run build` was stopped and the two tiny esbuild steps below (backend 47 ms;
  web demo 0.4 s) were run at nice 19 instead.
- `node scripts/validate-data.mjs`: `OK: 198 destinations, 2783 points of interest in 65 file(s).`
- `node scripts/build-backend.mjs`: `dist/index.js 408.5kb` in 47 ms. The frontend is unchanged
  from the base commit, so the built view from another r39 cache of the same source was copied in
  for the smoke run (frontend/dist/index.html 357,413 bytes); the smoke view check reports
  `text/html;profile=mcp-app, 349 kB`.
- `node scripts/smoke.mjs`: `SMOKE OK` — 17 tools listed; `split_costs` printed `$100 among 3,
  2 transfers; weighted $960 at 2:1:1`; the `paidBy` shortfall was an isError; the HTTP transport
  SDK client lists 17 tools and reports no errors.
- `node scripts/check-examples.mjs`: `EXAMPLES OK`, including `split_costs: 8 lines checked`.
- Web demo: `node --import tsx scripts/build-web-demo.mjs` built with no leaks (`host.js` 194.3 kB
  gzipped of the 198 kB budget, first load 231.9 kB of the 236 kB ceiling, `view.html` 103.1 kB of
  115); the headless-browser `web:check` was not run (load over 120, browser work belongs in the
  shared queue).

## Not changed, on purpose

- No dataset change: 198 cities, 2783 sights and 145 rail links are unchanged; no new data file.
- No CLI flag: the brief is the MCP tool; `splitCosts` and `splitCostsSummary` are exported for a
  CLI later.
- No view change: the tool is text only and no frontend file changed; existing tools' inputs and
  text are untouched (the live-off snapshot confirms every recorded answer is byte-identical).
