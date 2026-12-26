# 2026-12-26: a themed shortlist of sights across cities — `collection` (branch `r38/trip-sight-collection`)

Round 38. `find_sight` looks up one sight by name, `nearby_sights` lists what is around one city,
`day_trips` gives the top five sights of each reachable city, and `suggest_trip` picks cities.
Nothing answered "which temples are in Kyoto and Tokyo?", "free beaches across the dataset" or
"art sights in Rome, Florence and Venice, must-sees first". This round adds a read-only,
closed-world, text-only MCP tool `collection`: a themed shortlist of sights across one to six
cities (or all 198) filtered by the dataset's own vocabulary (category and interest tag) and free
entry, ranked deterministically (must-see first, then city name, then sight name), with each
sight's entry price and a one-line why. No new data.

## What landed

- `backend/src/engine/collection.ts` (new): `collection(params, dests?)`, `collectionSummary(r)`
  and `vocabWord(raw, accepted)`.
  - `cities`: optional, 1 to 6 names or ids as a list or as text (`"Kyoto and Tokyo"`, split on
    commas, semicolons, ampersands, plus signs and "and"), each resolved with
    `resolveDestination` like `plan_trip`/`best_months`: ids, names, aliases, accents and small
    typos work. Omitted means every covered city. An unknown city is a `PlanError` with close
    matches (`Not in the TripCanvas dataset yet: Atlantis. Did you mean: Athens, Lucerne, Tunis?`);
    a blank or empty list is refused (`Give at least one city (1 to 6), or omit cities to search
    all cities.`). More than six in the engine: the first six are searched and a note says so; a
    repeated city is kept once; a country resolves to its best-covered city and says so; a typo
    match is noted. The schema refuses more than six (or an empty array).
  - `category`: optional; must be one of the dataset's sight categories (`poiCategories` in
    `data/vocabulary.json`: landmark, museum, food, nature, viewpoint, neighborhood, market,
    experience, nightlife, beach, temple). `interest`: optional; must be one of the dataset's tags
    (`tags`: food, culture, history, nature, beach, adventure, nightlife, art, architecture,
    shopping, family, romance, wellness, hiking, wildlife, city, budget, luxury, photography,
    music). Both are matched case-insensitively with accents and punctuation folded and simple
    plurals accepted (`Museums` → museum, `Beaches` → beach), and only against the vocabulary.
    Anything else is a `PlanError` listing the accepted words:
    `Unknown category "castles". Use one of: landmark, museum, food, nature, viewpoint,
    neighborhood, market, experience, nightlife, beach, temple.` /
    `Unknown interest "wine". Use one of: food, culture, ...`. A blank value is refused with the
    list (`Give a category from: ...`). Both given: a sight must match both (AND).
  - `free`: optional boolean; `true` keeps only sights whose `costUSD` is 0 where the data has a
    price (a sight with no price cannot be confirmed free and is left out); omitted or `false`
    leaves all sights. A non-boolean is a `PlanError`; the schema rejects it.
  - `limit`: optional whole number 1 to 50, default 20 (`COLLECTION_DEFAULT_LIMIT`). The schema
    and the engine both enforce it (`limit must be a whole number from 1 to 50.`).
  - Ranking, deterministic: must-see first — a sight is `mustSee` when it is one of the first
    three sights listed for its city in the dataset (`COLLECTION_MUST_SEE = 3`; the files list
    POIs most iconic first, the same top-three rule `suggest_trip` uses) — then city name, then
    sight name, then id. `limit` cuts after the sort.
  - Each match is `{ id, name, city, country, category, description?, price?, mustSee }`:
    `description` is the sight's blurb, or `Tagged <tags>.` when the data has no blurb (the one-line
    why); `price` is `costUSD` when the data has one (0 means free); `mustSee` is the boolean.
  - Result: `{ query: { cities?, category?, interest?, free, limit }, total, count, sights,
    notes? }`. `query.cities` lists the resolved city names in the order given and is omitted when
    all cities were searched; `free` and `limit` are always the effective values. `total` is how
    many matched before `limit`; `count` is `sights.length`.
  - Text (`collectionSummary`): a header naming the theme, the places and the count —
    `Temple sights in Kyoto and Tokyo, grouped by city, must-see first (9):`,
    `Free nightlife sights across all cities, grouped by city, must-see first (showing 5 of 5):` —
    then one heading per city (`Kyoto, Japan`) and one bullet per sight
    (`- Fushimi Inari Taisha (kyoto-fushimi-inari), temple, must-see, free — Thousands of
    vermilion torii gates...`; `$3.50 entry` for a paid sight; `$4 entry`, `free`), cities in
    order of first appearance in the ranking (cities with a must-see first, by name) and must-see
    first within each city. Ends with `COLLECTION_NOTE` (what must-see means, prices are per
    person) and `DISCLAIMER`. No matches is not an error:
    `No sights match: category museum, free only, in Rome and Florence. Try another category,
    interest or city, or omit free.` plus `DISCLAIMER`.
- `backend/src/types.ts`: `CollectionSight`, `CollectionQuery`, `CollectionResult`.
- `backend/src/server.ts`: `collection` registered after `fit_budget`, `readOnlyHint: true`,
  `openWorldHint: false`, no view. Input schema `{ cities?, category?, interest?, free?, limit? }`
  (cities: list of 1 to 6 short strings or one text; limit: integer 1-50; free: boolean;
  category and interest: short strings, with the accepted vocabulary in their descriptions and
  the tool description). `structuredContent` is exactly `{ query, total, count, sights }` plus
  `dataQuality` (notes and the engine's extra fields stay out).
- Tests: `backend/test/trip-collection.test.ts` (new, 15 tests) — registration and schema (five
  optional inputs, vocabulary in the descriptions), the category/interest lists equal
  `data/vocabulary.json`, category filter across cities (Rome museums, all museums, Kyoto+Tokyo
  temples exact order and `mustSee`, plurals), interest filter (hiking, free food, culture across
  Rome+Florence, beaches plural, category AND interest), free filter (58 free beaches, paid
  excluded, no matches not an error, `free: false` same as omitted), limit (default 20 of 2783,
  5 of 28, 1, 50, `showing N of M` only when cut), ordering across six calls (must-see first,
  city/name order, mustSee equals the city's first three sights, repeated calls byte-identical),
  every field matches the dataset, unknown category/interest errors with the accepted lists
  (and tag/category are not interchangeable), unknown city and empty cities errors, no-match
  message, MCP text == summary and structured keys, bad input over MCP (engine errors and schema
  refusals), engine validation (limit, free, more than six cities, duplicates, country, typo),
  a synthetic dataset (must-see, tie breaks by id, missing price left out by free, tags
  fallback), and `vocabWord`.
- Snapshots: `backend/test/snapshots/live-off.json` gained only the `collection` tool (its
  description and input schema); every recorded answer is byte-identical.
- Scripts: `scripts/smoke.mjs` (14 tools, annotations, a Kyoto+Tokyo temple call, a castle error,
  a no-match call, HTTP client lists 14), `scripts/quickstart-check.mjs` (tool list),
  `scripts/web-demo-check.mjs` (tool list; budgets updated below),
  `scripts/check-examples.mjs` + `docs/EXAMPLES.md` (a 14-line `collection` block).
- Docs: README (feature bullet, tools table row, paragraph after `nearby_sights`),
  `backend/README.md` (intro count and tools table, paragraph), `docs/ARCHITECTURE.md` (engine
  list, fourteen tools), `docs/EXAMPLES.md`, `CHANGELOG.md` (Tools), `CLAUDE.md` (engine list),
  `STATUS.md`, this log.

## Decisions

- **must-see** is the city's first three sights in the dataset (`COLLECTION_MUST_SEE = 3`). The
  dataset has no must-see flag; POIs are listed most iconic first and `suggest_trip` already calls
  the first three a city's "top sights". The rule is stated in the tool description, the text note
  and the docs so it is never a hidden guess.
- **Vocabulary only**: `category` is checked against `vocabulary.poiCategories` and `interest`
  against `vocabulary.tags`; a tag is not a category and a category is not a tag. The lists are
  constants in `collection.ts` and a test fails if they drift from `data/vocabulary.json` (the
  engine stays pure with no file I/O). Case and a simple plural are folded onto the vocabulary
  word; the synonym map `explore_destinations` uses is deliberately not applied, so an unknown
  word is an error listing the accepted ones rather than a silent guess.
- **Category and interest together are AND** (e.g. museum sights tagged art).
- **`free`** filters only when `true`: a sight with no price in the data is not assumed free. An
  explicit `false` is the same as omitting it.
- **Text grouped by city, structured ranked flat**: `sights` is in strict ranking order (must-see
  first, then city, then sight name, then id) and is what `limit` cuts; the text keeps that
  selection and lists cities in order of first appearance (cities with a must-see sight first)
  with must-see first inside each city, so a city is never split under two headings.
- **`structuredContent` is `{ query, total, count, sights }` plus `dataQuality`** as the brief
  pins; `notes` (capped cities, typo read, country read, duplicate city) stay in the text, as
  `nearby_sights` keeps `total` out of its structured result.
- **No view**: text only (no `_meta.ui`), like the other lookup tools. No new data and no dataset
  count changed: 198 cities, 2783 sights and 145 rail links.

## Gates (from `~/.cache/vibe-r13/r38-trip-sight-collection`, Node 24.22.0, at nice 19)

- `npm run typecheck`: backend and frontend `tsc --noEmit` clean.
- `node --import tsx --test backend/test/*.test.ts`: 532 tests, 532 pass, 0 fail (15 new in
  `trip-collection.test.ts`).
- `node --import tsx --test frontend/test/*.test.mjs`: 157 pass, 0 fail.
- `node --test scripts/test/*.test.mjs`: 144 pass, 0 fail.
- `node --import tsx --test infra/cloudflare/test/*.test.mjs`: 5 pass, 0 fail.
- Built frontend + backend (view 345.66 kB, 103.73 kB gzip; backend bundle 370.5 kB), then
  `node scripts/check-examples.mjs`: all blocks ok, `EXAMPLES OK` (including the 13-line
  `collection` block).
- `node scripts/smoke.mjs`: `SMOKE OK` (14 tools; `collection` temple in Kyoto and Tokyo returned
  9 sights, 5 must-see; a castle category was an isError; a no-match call was not).
- `npm run web:build` and `node scripts/web-demo-check.mjs` (with Playwright's cached Chromium,
  the machine has no Chrome binary; the committed script still uses `channel: 'chrome'`): `web
  demo OK` — host.js 183.8 kB of the 194 kB budget, first load 221.4 kB of the 226 kB ceiling,
  fourteen tools listed in the page, no outside requests, no CSP violations, no page errors.
- `node scripts/quickstart-check.mjs`: 7 README commands and 4 checks passed (the stdio and HTTP
  tool lists both include `collection`, 14 tools).

## Not changed, on purpose

- No dataset change: 198 cities, 2783 sights and 145 rail links are unchanged; no sight or
  vocabulary entry was added.
- No CLI flag: the brief is the MCP tool; `collection` and `collectionSummary` are exported for
  a CLI later.
- No view change: the tool is text only and no frontend file changed; existing tools' inputs and
  text are untouched.
