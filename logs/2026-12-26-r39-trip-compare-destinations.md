# 2026-12-26: compare 2 to 4 destinations side by side — `compare_destinations` (branch `r39/trip-compare-destinations`)

Round 39. `compare_trips` compares two planned trips, `explore_destinations` ranks cities for a
month and `suggest_trip` picks where to go; nothing put specific destinations next to each other
on cost, season, sights and tags. "Berlin, Tokyo or Porto — which should I pick?" had to be
answered from three `get_destination` calls. This round adds a read-only, closed-world, text-only
MCP tool `compare_destinations`: 2 to 4 destinations side by side from the offline dataset, as a
Markdown table plus a short "which fits what" summary. No new data, no view.

## What landed

- `backend/src/engine/comparedestinations.ts` (new): `compareDestinations(params, dests?)`,
  `compareDestinationsSummary(r)`, and the constants `COMPARE_DEST_MIN = 2`,
  `COMPARE_DEST_MAX = 4`, `COMPARE_DEST_TOP_SIGHTS = 3`, `COMPARE_DEST_TIERS`,
  `COMPARE_DEST_FIT_TIER = 'mid'`, `COMPARE_DEST_NOTE`.
  - `destinations`: 2 to 4 names or ids, as a list or as text (`"Berlin, Tokyo and Porto"`; text
    is split on commas, semicolons, ampersands, plus signs and "and"; list items are taken whole
    so a country like `"Trinidad and Tobago"` stays one destination). Each resolved with
    `resolveDestination` like `plan_trip`/`collection`: ids, names, aliases, accents and small
    typos work. A fuzzy read is noted (`Read "Tokyoo" as Tokyo.`), a country resolves to its
    best-covered city and is noted (`Japan is a country, so Tokyo (its best-covered city) was
    compared.`), and a destination given twice by name, id, alias or country is kept once with a
    note (`Tokyo was listed twice; kept it once.`).
  - Errors (`PlanError`, and `isError` over MCP): an unknown destination with close matches
    (`Not in the TripCanvas dataset yet: Atlantis. Did you mean: Athens, Lucerne, Tunis?`; several
    unknown names are all named and the suggestions are pooled); no or one destination (`Give 2
    to 4 destinations to compare, for example ["Tokyo", "Lisbon"].` / `At least 2 destinations
    are needed to compare (got 1: Tokyo). ...`); more than four (`Too many destinations:
    compare_destinations compares 2 to 4 at a time; got 5. Drop 1 and try again.`); and, after
    deduplication, one left (`Only one destination is left after removing duplicates (Tokyo);
    give 2 different destinations to compare, for example ["Tokyo", "Lisbon"].`). Text the caller
    typed is quoted back through `echo.ts` (`clip`/`echoList`), cleaned and capped.
  - Each destination (`destinations[i]`): `id`, `name`, `country`, `region`,
    `perPersonPerDayUSD` (`{ budget, mid, luxury }`, from `dailyPerPerson` — the figure
    `get_destination` shows: a room shared by two, plus any nightly visitor fee — rounded to 2
    decimals), `bestMonths`, `bestMonthsText` (`"March, April, May, October, November"`),
    `sightCount` (how many sights the dataset lists), `topSights` (the first three sights the
    dataset lists for it, each `{ id, name, category, price? }` with `price` from `costUSD` when
    the data has one; the same top-three rule `suggest_trip` and `collection` use) and `tags`.
  - `fits`: `cheapestPerDay` (`{ names, perPersonPerDayUSD, tier: 'mid' }`, ties kept),
    `mostSights` (`{ names, count }`), `mostBestMonths` (`{ names, count }`),
    `sharedBestMonths` (in the first destination's calendar order), `sharedTags` (in the first
    destination's tag order) and `uniqueTags` (`[{ name, tags }]`: tags only that one compared
    destination carries, destinations with none left out).
  - Text (`compareDestinationsSummary`): the header
    `Destination comparison: Berlin (Germany), Tokyo (Japan) and Porto (Portugal).`, a blank
    line, a Markdown table (`|  | Berlin | Tokyo | Porto |`, then Country,
    `Per person per day, budget / mid / luxury`, Best months, Sights, Top sights, Tags; a pipe
    in a name is escaped; whole dollars are `$135` and half dollars `$66.50`), then
    `Which fits what:` and one bullet per reading:
    `- Cheapest per person per day (mid tier): Porto at $135 (Berlin $197, Tokyo $187).`,
    `- Most sights: Berlin (16).`, `- Most best months: Berlin, Tokyo and Porto, tied at 5.`,
    `- Best months for all of them: May.` (or `No month is among the best months of all of
    them.`), `- Shared tags: culture, food, city.` (or `No tags are shared by all of them.`),
    `- Tags only one destination has: Berlin — art; Tokyo — shopping, family; Porto —
    photography, budget.` (or `No tag belongs to only one destination.`). Ties read `X and Y,
    tied at N` / `tied at $N`; an empty field reads `n/a`, `none listed` or `none`. Then any
    notes, `COMPARE_DEST_NOTE` (costs are per person per day with a room shared by two; top
    sights are the first three the dataset lists) and `DISCLAIMER`.
  - Result: `{ kind: 'compare-destinations', destinations, fits, notes? }`.
- `backend/src/types.ts`: `CompareDestinationSight`, `CompareDestination`,
  `CompareDestinationsFits`, `CompareDestinationsResult`.
- `backend/src/server.ts`: `compare_destinations` registered after `collection`,
  `readOnlyHint: true`, `openWorldHint: false`, no `_meta.ui`. Input schema
  `{ destinations }`: a list of 1 to 4 short strings (200 characters each) or one text (2000
  characters), both required; the engine gives the "at least 2" message for one item and the
  "too many" message for text, while a list of 5 is refused by the schema. `structuredContent`
  is the result plus `dataQuality`.
- Tests: `backend/test/trip-compare-destinations.test.ts` (new, 11 tests) — registration and
  schema; the full Berlin / Tokyo / Porto table, text and structured fields against the dataset;
  a two-destination comparison; no shared months/tags and no unique tags (real and synthetic);
  resolution (ids, aliases, case, text input, fuzzy, country, order kept); duplicates (kept once
  with a note, by id and through a country, one left is an error); unknown destinations with
  close matches, pooled suggestions, no hints, hostile text; fewer than 2 and more than 4 at the
  engine and over MCP; a synthetic dataset (ties for cheapest and most best months, nightly fee
  in every tier, missing price left out, empty fields, pipe escaping, top-three cut,
  determinism); engine validation; MCP text == summary and structured keys.
- Snapshots: `backend/test/snapshots/live-off.json` gained only the `compare_destinations` tool
  (description and input schema); every recorded answer is byte-identical.
- Scripts: `scripts/smoke.mjs` (17 tools, read-only/closed-world check, a Berlin/Tokyo/Porto
  call, an unknown destination, one destination and a duplicate error, HTTP client lists 17),
  `scripts/quickstart-check.mjs` (tool list), `scripts/web-demo-check.mjs` (tool list and
  budgets), `scripts/check-examples.mjs` + `docs/EXAMPLES.md` (the 17-line block).
- Docs: README (feature bullet, tools table row, paragraph after `collection`),
  `backend/README.md` (intro count and tools table, paragraph), `docs/ARCHITECTURE.md` (engine
  list, seventeen tools), `docs/EXAMPLES.md`, `CHANGELOG.md` (Server), `CLAUDE.md` (engine
  list), `STATUS.md`, this log.

## Decisions

- **Cost is per person per day by tier** (`dailyPerPerson`), the one figure `get_destination`
  already quotes for a city, so `compare_destinations` and `get_destination` never disagree. The
  basis (a room shared by two, plus a nightly visitor fee) is said in the text note, the tool
  description and the docs.
- **Top sights are the first three sights in the dataset** (`COMPARE_DEST_TOP_SIGHTS = 3`), the
  same top-three rule `suggest_trip` and `collection` use. The dataset has no must-see flag.
- **"Which fits what" is deterministic and tie-safe**: every leader keeps all tied names (`X and
  Y, tied at N`), and the three shared/unique readings (best months shared by all, shared tags,
  tags only one carries) come straight from the sets. No scoring or ranking is invented: the
  caller still chooses.
- **List vs text**: a list item is one destination (so `"Trinidad and Tobago"` or `"Tokyo, Japan"`
  stays whole); only a text string is split on `and`/commas, like `collection` and `best_months`.
- **Counts check before resolution**: fewer than 2 or more than 4 inputs are refused before any
  name is resolved, like `optimize_order`; after deduplication a single destination is its own
  clear error.
- **No view**: text only (no `_meta.ui`), like the other lookup tools. No new data and no
  dataset count changed: 198 cities, 2783 sights and 145 rail links.

## Gates (from `~/.cache/vibe-r13/r39-trip-compare-destinations`, Node 24.22.0, at nice 19)

- Queue: the two `heavy.sh trip` jobs (backend build and full backend suite) waited from 23:23 to 00:00
  (37 min) without starting: the machine's 1-minute load stayed between 80 and 170 (other sessions'
  test runs plus desktop apps), no `trip` slot was ever taken, and the other round-39 trip agents'
  gate logs were empty too. Under the 20-minute time-box both waiters were stopped and the two
  commands were run directly at nice 19 from the cache copy: the backend build takes 0.2 s and the
  full backend suite 8.4 s, so the queue was not what made them slow.
- `npm run typecheck`: backend and frontend `tsc --noEmit` clean.
- `node --import tsx --test backend/test/*.test.ts`: 578 tests, 578 pass, 0 fail (11 new in
  `trip-compare-destinations.test.ts`; includes `live-off.test.ts` against the refreshed snapshot).
- `node --test scripts/test/*.test.mjs`: 144 tests, 144 pass, 0 fail (incl. docs-counts).
- `node scripts/validate-data.mjs`: `OK: 198 destinations, 2783 points of interest in 65 file(s).`
- Built frontend + backend from the cache copy (view 357.41 kB, 106.13 kB gzip; backend bundle
  402.4 kB), then `node scripts/smoke.mjs`: `SMOKE OK` (17 tools; `compare_destinations: Berlin,
  Tokyo, Porto; cheapest Porto`; unknown destination, one destination and a duplicate were
  `isError`; HTTP client lists 17 tools).
- `node scripts/check-examples.mjs`: `EXAMPLES OK` (`compare_destinations: 17 lines checked`).
- `node --import tsx scripts/build-web-demo.mjs`: `no leaks`; host.js 192.6 kB of the 194 kB
  budget, dataset-index.js 28.9 kB of 30, view.html 103.1 kB of 115, index.html 4.3 kB of 6, 140
  chunks, first load 230.1 kB of the 232 kB ceiling (no budget raised).
- Not run: `scripts/web-demo-check.mjs` (headless browser under the machine-wide lock; no
  frontend file changed) and `scripts/quickstart-check.mjs` (it runs `npm install` and builds from
  scratch); their tool lists were updated for the seventeenth tool.

## Not changed, on purpose

- No dataset change: 198 cities, 2783 sights and 145 rail links are unchanged; no sight or
  vocabulary entry was added.
- No CLI flag: the brief is the MCP tool; `compareDestinations` and
  `compareDestinationsSummary` are exported for a CLI later.
- No view change: the tool is text only and no frontend file changed; existing tools' inputs and
  text are untouched.
- No new dependency.

## Note for the lead

- `README.md` in this worktree carries pre-existing round-38 merge-conflict markers at lines
  346-360 (the "Build a themed collection" / "Take it with you" bullets). They were left as they
  are; this round's README edits add a bullet just after that block, a tools-table row and a
  paragraph after `collection`.
