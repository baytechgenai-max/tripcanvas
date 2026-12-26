# 2026-12-27: adversarial QA of the five round-39 tools (branch `r40/trip-qa-new-tools`)

Round 40. A hostile-input audit of the five tools added in round 39 — `rail_options`
(`backend/src/engine/railoptions.ts`), `compare_destinations` (`comparedestinations.ts`),
`walking_tour` (`walk.ts`), `split_costs` (`split.ts`) and `phrasebook` (`phrasebook.ts`) — through
the engine and over MCP (in-memory client): empty, unknown, blank, control-character and 200/201-
character and 2000-character inputs; single-element, max-element and over-limit lists; duplicate
destinations; ties; missing and partial languages; odd whitespace and accented city names;
out-of-range options (hours 0 / 0.2499 / 12.01 / NaN / Infinity, negative and zero weights, 0 and
21 travellers, 1 traveller, 20 travellers, $10,000,000 and $10,000,000.01, sub-cent amounts);
and invalid input as text + `structuredContent`. None of the five takes a date, so month-edge
dates do not apply to them. The sweep found and fixed two wrong-number
defects, two misleading-text defects, and a failing repo gate (`npm run examples`) whose cause
was stale phrasebook counts; the phrasebook coverage test and the `validate-data` phrasebook
checks were reviewed and tightened.

## What was wrong and what changed

1. **`walking_tour` could report `totalHours` over the budget.** The fit check used the raw walk
   and visit hours, but the reported totals round `walkHours` and `visitHours` to 0.01 each before
   adding them. A budget with more than two decimals could therefore be overrun by the reported
   total: Abidjan at 2.8875 h came back with `totalHours: 2.89`, Almaty at 3.0483 h with 3.05,
   Antananarivo at 2.9972 h with 3, Roseau at 2.836 h with 2.84, Sofia at 4.966 h with 4.97 and
   Barcelona at 5.9869 h with 5.99 (10 of 80,800 seeded random budgets; 0 on 2-decimal budgets,
   which is why the grid test missed it). The CHANGELOG and `WALK_NOTE` promise totals "never over
   the budget" and the text printed "= 2.89 h of a 2.89 h budget". A sight is now accepted only
   when the loop's reported totals (rounded walk km, rounded visit hours, rounded sum) fit the
   budget; sub-cent budgets now stop one sight earlier where they must, 2-decimal budgets are
   unchanged, and the "Try at least X h" suggestion of the empty-tour note still fits for every
   city × 10 fractional budgets. Rounding walk km and visit hours cannot push a 2-decimal budget
   over (a rounded total only exceeds its exact value by < 0.01 and a 2-decimal budget is a grid
   point), so no existing 2-decimal expectation moved.

2. **`compare_destinations` broke dataset place names in free text.** It kept its own comma/"and"
   splitter instead of `splitPlaces` (the helper `plan_trip` gained in round 39), so
   `"Chicago, Illinois and Lisbon"` failed with `Not in the TripCanvas dataset yet: Illinois.`,
   `"Washington, D.C. and Lisbon"` with `Not in the TripCanvas dataset yet: D.C..`, and
   `"Trinidad and Tobago and Tokyo"` with `Tobago`. List input always worked; free text is
   documented as accepted ("a list or text like \"Tokyo, Kyoto and Lisbon\""). The text path now
   uses `splitPlaces(plain(input), dests)`, so `Chicago, Illinois`, `Washington, D.C.`,
   `Tokyo, Japan`, `Osaka, Japan`, `Trinidad and Tobago` and `Port of Spain, Trinidad and Tobago`
   stay one place each, and combinations with other cities compare them.
   `splitPlaces` itself was also fixed for a country with "and" whose name spans more than one
   word per side: `"Saint Vincent and the Grenadines and Tokyo"` split into three chunks and
   `"Port of Spain, Trinidad and Tobago and Tokyo"` into four. `andCountryPhrase` now matches the
   country's other words across chunks (and after a comma prefix) and re-joins them with " and ";
   this also fixes `plan_trip` for those texts. Single-place text ("Saint Vincent and the
   Grenadines") already worked and still does.

3. **`compare_destinations` repeated and miscounted its duplicate note.** A destination listed
   three times gave `"Tokyo was listed twice; kept it once."` once per extra copy (twice for
   three copies). Notes are now built in reading order and each repeat is stated once with the
   real count: `"Tokyo was listed 3 times; kept it once."` (two copies keep the existing
   `"listed twice"` wording).

4. **`split_costs` read malformed money strings as different amounts.** `parseSplitCents` deleted
   every comma and all whitespace before matching digits, so `total: "$1,2,3"` became **$123**,
   `"1,00"` became **$100**, `"1 2"` became **$12** and `"1\u202e2"` (control character between
   the digits) became **$12** — all returned as normal splits with `structuredContent`. Text
   amounts are now only accepted as plain digits or proper three-digit thousands groups after a
   one-to-three-digit first group, with an optional leading `$` (and spaces after it) and up to
   two decimals: `"$1,200.50"`, `" $ 1,234.56 "`, `"1,000,000.00"` and `"1200.5"` still work;
   `"1,2,3"`, `"1,00"`, `"12,34"`, `"1,,200"`, `"1,2000"`, `"1,200,00"`, `"1 2"`, `"$1 200"` and
   the control-character form are now clear PlanErrors in `total`, `categories[].amount` and
   `paidBy`. `parseSplitCents(-0)` now returns `0` (was `-0`).

5. **Stale phrasebook coverage counts broke `npm run examples`.** `data/phrases.json` covers 58
   languages in **142 of the 144** countries (Bhutan and Ethiopia have no entry; 38 countries
   carry `notCovered`: the 2 gaps and 36 partial), but `docs/EXAMPLES.md` still said "138 of the
   140", so `scripts/check-examples.mjs` reported `STALE phrasebook: 3 lines checked, 1 not on
   the page`. `README.md` (four places), `backend/README.md`, `CHANGELOG.md` and the current
   `STATUS.md` note had the same 140/138 figures (and "36 countries carry notCovered" for 38).
   All updated. `scripts/test/docs-counts.test.mjs` (which guarded dataset and rail counts but not
   phrasebook coverage) gains a test reading `data/phrases.json` and checking the coverage figures
   in README, `backend/README.md`, CHANGELOG, STATUS and `docs/EXAMPLES.md`.

6. **`validate-data` phrasebook checks tightened to match the phrasebook test.** The check in
   `scripts/validate-data.mjs` accepted things `backend/test/trip-phrasebook.test.ts` refuses:
   phrase text with leading/trailing spaces or control characters/newlines, language name fields
   that are only `trim()`-non-empty, phrase keys in the wrong order, repeated language codes in a
   country, a gap country without `notCovered`, repeated `notCovered` entries, a `notCovered`
   language that is also shown (the engine silently drops that claim), untrimmed `notCovered` or
   country notes, and a blank top-level `note`. All are now errors, mirroring the test. The check
   now runs for any full-run root that contains `data/phrases.json` (it previously ran only for
   the repo root), so the new `validate-data.test.mjs` tests can exercise it on temp datasets;
   a temp root without `phrases.json` is still skipped. The real dataset passes unchanged.

### Phrasebook coverage test

`backend/test/trip-phrasebook.test.ts` was re-read: its structure/coverage test still makes sense
and matches the data (13 phrase ids in order for all 58 languages, trimmed one-line text with no
control characters, countries equal to the dataset's 144, no repeated language per country, gaps
have a note and `notCovered`, every language used, 1 ≤ gaps ≤ 10 — currently 2, 58 ≥ 50,
`phrasebookCoverage` = 58/142/144). It did not catch stale counts in prose because it only reads
`data/phrases.json`; the new `docs-counts` test covers the prose.

## What the sweep checked and found clean

- **`rail_options`**: all 4,692 ordered pairs of the 69 rail nodes (58 destinations + 11 hubs):
  0 failures; status agrees with the graph path (`ok` 30 direct/one-change with a 2+-change
  fastest, `changes-only` 732, `no-route` 39,336); A→B and B→A give the same status, options,
  hours and km with the route reversed; direct hours equal the graph link, one-change hours equal
  the two links plus 45 min rounded to tenths, one-change options sorted ascending with ties by
  hub name, `fastest` never slower than a listed option and never with < 2 changes, `limit`
  (1–10, default 5) caps one-change routes only, the "Showing the N fastest of M" note matches;
  all 202×202 destination-id pairs: no NaN/undefined text, no-route always carries notes. Same
  city (including `Japan`/`Tokyo` and `New Delhi`/`Delhi`), hubs as endpoints (`Frankfurt`,
  `Verona`, `Delhi`, `Tsuruga`…), hub aliases (`frankfurt am main`, `new delhi`), hub prefix
  `fran` (suggestions include Frankfurt), unknown cities (typos suggest hubs: `Frankfurtt` →
  Frankfurt, `Veroona` → Verona), off-network destinations (`Bangkok`, `Abidjan`), mapped
  network without a link (`Nara` is a node; `Bangkok` is not), other networks (`Tokyo`→`London`),
  blank/non-string `from`/`to`, `limit` 0 / 11 / 1.5 / NaN / `"2"` (engine PlanError, schema
  refusal over MCP), hostile text cleaned.
- **`compare_destinations`**: every one of the 201 destinations compared with Tokyo (0
  NaN/undefined, 0 errors), 2/3/4 destinations, 5 refused (engine and schema), single element
  refused, duplicates via name / case / alias / country (kept once), duplicates leaving one
  refused, mixed-case and accented text (`Zürich, Kraków and København`), control characters,
  blank items and non-string list items, unknown names with pooled deduplicated suggestions,
  ties (cheapest, most sights, most best months) and "no shared month/tag" texts, pipe escaping,
  every 202-destination phrasebook/compare text ends with the note and disclaimer. Non-string
  list items are still ignored (pinned by an existing test); 5 raw entries including a duplicate
  are still refused by the raw count (the "Drop N" advice works out).
- **`walking_tour`**: every city × 7 default-grid budgets and 400 seeded random 4-decimal budgets:
  stops + left out = all sights, no repeats, ≤ 8, totals reconcile with legs, text arithmetic
  `walk + visit = total` and `≤ budget`, no NaN; 3-decimal sweep in the new test. Hours 0 /
  -1 / 0.1 / 0.2499 / 12.01 / NaN / Infinity / string / null, blank and 200-char cities, unknown
  and typo cities, country and "contains" reads (silent, like `day_trips`/`nearby_sights`,
  pinned by the resolution test), all-no-coordinates and no-sights synthetic cities, ties by
  name then id, the 8-sight cap, the empty-tour suggestion. Noted, not changed: the greedy
  "nearest fitting sight first" rule is not monotone in the budget (Berlin 7.25 h gives 5 stops,
  7.30 h gives 3, because Museum Island's 4 h visit now fits first; 72 of 202 cities show some
  drop on a 0.05 h grid). The tool description documents this rule; changing it would be a
  feature rewrite.
- **`split_costs`**: 1,500 seeded splits (1–8 travellers, 0/1/custom/fractional/zero weights,
  with and without `paidBy`, totals to $10,000) checked against the text: header total, per-line
  share/paid, shares sum = total, balances sum = 0, transfer sum = debt, positive transfers,
  ≤ n−1 transfers; 20 travellers × 20 categories × 20 shares / 20 `paidBy` entries ($10,000,000
  cap, 19 transfers); ties to the earlier traveller; $100/3 = 33.34/33.33/33.33; 0 travellers,
  21, 2.5, `travellers: 5` as a single number vs `[5]`; 1 traveller with and without `paidBy`;
  zero total; categories (empty, 21, missing amount, null item, both total and categories, sum
  over the cap, blank/long names, default names); shares/paidBy (unknown, blank, duplicate by
  case, array, null, negative, > 1,000,000, 7 decimals, `"$"` in weights); text names
  ("Ana, Ben and Cy", "&", "+", ";", "AND", "Fernando" not split); unicode and emoji names;
  blank/duplicate/over-long names; huge amounts ($10,000,000 ok, +0.01 refused, $9,999,999.99).
- **`phrasebook`**: every one of the 202 destinations (13 phrases × languages, ids in order,
  text starts with the place and ends with the note), every dataset country name resolves, 0
  countries differ between cities, 0 phrase-count or notCovered contradictions, 0 NaN text;
  blank / missing / non-string / 200-char / hostile destinations; accented and multi-space names;
  city ids and aliases, `City, Country` forms, fuzzy and "contains"; country reads note which
  city they chose (`USA` → New York, `UK` → London, `Czechia` → Prague, `Türkiye` → Istanbul);
  multi-language countries (Switzerland de/fr/it + Romansh gap, Belgium, Hong Kong, Singapore),
  partial coverage (Kandy: English shown, Sinhala and Tamil `notCovered`; Valletta; Kigali),
  gaps (Thimphu, Addis Ababa), and synthetic tables with missing codes, missing phrases and an
  unknown country.
- **MCP error shape for all five**: every invalid call comes back `isError: true` with a plain
  message and no `structuredContent`; schema refusals name the field and limit (`limit: Too big`,
  `hours: Too small`, `destinations: at most 4 items`, `from: at most 200 characters`, etc.);
  the `sized()` union keeps the "at most N" message for lists and text; no internal errors or
  crashes. Engine-only calls with `null` params still throw a `TypeError` (the MCP schemas always
  pass an object, as for the other engines).

## Tests and gates

- New tests (all failing first on `e53fa76`, then passing):
  `backend/test/trip-walking-tour.test.ts` (fractional-hours budget test),
  `backend/test/trip-compare-destinations.test.ts` (comma/"and" text test; thrice-listed note;
  the MCP comma test), `backend/test/trip-split-costs.test.ts` (malformed money strings in
  `parseSplitCents` and over MCP), `backend/test/trip-qa-hardening.test.ts` (two `splitPlaces`
  cases) — 7 failing tests before the fixes; `scripts/test/validate-data.test.mjs` (3 phrasebook
  tests) — 3 failing before the validator change; `scripts/test/docs-counts.test.mjs`
  (phrasebook coverage guard).
- `npm test`: backend **655/655**, ui **200/200**, scripts **189/189**, worker **5/5**.
- `npm run typecheck`: clean (backend + frontend). `npm run build`: view `dist/index.html`
  358.51 kB (106.32 kB gzip), backend `dist/index.js` 459.1 kB.
- `npm run smoke`: SMOKE OK (21 tools, stdio + HTTP). `npm run examples`: EXAMPLES OK.
  `npm run validate:data`: OK, 202 destinations, 2843 points of interest in 69 file(s), a
  phrasebook of 58 languages in 142 of 144 countries (2 with no entry).
  `node scripts/verification-status.mjs --strict`: 2830/2843 verified, 43 corrected, RC 0.
- `node --test scripts/test/docs-counts.test.mjs`: 8/8.

## Left as is (noted, not bugs in scope)

- `walking_tour` stop count is not monotone in the budget (greedy rule, documented above).
- `compare_destinations` unknown names ending in a period read `D.C..` (`echoList` adds the
  sentence period after the name); shared with other tools' error text.
- `compare_destinations` checks the 4-destination limit before de-duplicating, so 5 raw entries
  with a duplicate are refused by the raw count.
- `phrasebook` header says "N phrases each" using the first language's count; the table and the
  validator guarantee all 13 for every language.
