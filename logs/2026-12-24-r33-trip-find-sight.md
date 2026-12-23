# 2026-12-24: find a sight anywhere in the dataset — `find_sight` (branch `r33/trip-find-sight`)

Round 33. The planner already matched sight names for `mustSee` and `avoid` (`resolveSight`), and
`get_destination` lists the sights of one named city, but nothing answered "where is the Louvre?":
which city holds a sight, and what is its id to pass to `plan_trip`. This round adds a read-only,
text-only MCP tool `find_sight` that searches every sight's name and id across all 198 cities,
ignoring case, accents and punctuation and tolerating small typos, optionally narrowed to one city.

## What landed

- `backend/src/engine/findsight.ts`: `findSight(params, dests?)` and `findSightSummary(result)`.
  - `query`: a sight name or id, or part of one, 1 to 60 characters (`FIND_SIGHT_QUERY_MAX = 60`).
    Cleaned with `plain()` (control and reordering characters become spaces, whitespace collapsed)
    and capped with `head()`; empty or whitespace-only is a `PlanError` ("Give a sight name or id
    to search for, for example Louvre."). The schema refuses `""`, a missing query and anything
    over 60 characters before the engine runs.
  - `city` (optional): resolved with `resolveDestination`, so names, ids, aliases, accents and
    small typos work ("Sarajevo", "sarajevo", "Sarajev"); a city not in the dataset is a
    `PlanError` with close matches, the same message `day_trips` gives ("Not in the TripCanvas
    dataset yet: Atlantis. Did you mean: Athens, Lucerne, Tunis?"). A blank city is the same as
    none.
  - Matching reuses `resolveSight`'s keys (`sightKeys`, now exported from `search.ts`: the id with
    hyphens as spaces, the name, and the parts of a combined name such as "Colosseum" for
    "Colosseum and Roman Forum") and its `typoDistance` rules (one slip for names of 5 to 9
    letters, two from 10, adjacent swaps counting once, and a slip rarely changes the first
    letter). Keys are folded locally for the letters Unicode decomposition leaves whole, so
    "Sacre Coeur" finds "Sacré-Cœur Cathedral" (œ -> oe) as well as "Sacre-Coeur and Montmartre".
  - Rank, closest first:
    1. exact name or id ("central park" -> Central Park in New York);
    2. exact part of a combined name ("colosseum" -> "Colosseum and Roman Forum");
    3. prefix ("louvre" -> "Louvre Museum"; "natural history" -> "Natural History Museum ...");
    4. substring at a word start, then substring anywhere ("tower" -> Eiffel Tower);
    5. the query mentions a whole sight name ("the louvre museum on a rainy day"): the longer
       name mentioned ranks first, so the Louvre beats "… and Museum";
    6. a small typo, by edits ("Coloseum", "Eifel Tower", "Eiffel Towre", "Sagrada Famila",
       "Louvre Musuem").
    Ties go by city name, then sight name, then id. A typo is offered only when nothing matches
    as typed (as in `resolveSight`), so a real hit is never drowned in near misses.
  - Up to `FIND_SIGHT_LIMIT = 20` matches, each `{ id, name, city, country }`; `total` is how many
    matched before the limit. No per-sight "how to get there" hint: the dataset has no transit
    field for a sight (only a neighbourhood), and inventing one would ship an unverified fact.
  - No match is an empty list, not an error, with up to 3 close suggestions (`suggestions`, text
    only): sights sharing a word with the query first ("louvre pyramid" -> Louvre Museum (Paris),
    La Pyramide (Abidjan), Saqqara and the Step Pyramid (Cairo)), otherwise those within the typo
    cap of the whole query. Suggestions come from the city searched; when that city has none they
    come from the whole dataset, labelled with the city ("No sight matches \"louvre\" in London.
    Did you mean: Louvre Museum (Paris)?"). Nothing close gives a plain
    `No sight matches "xyzzy". Try a different spelling or a shorter word.`
  - Text: a numbered list, `Sights matching "louvre" (1):` / `1. Louvre Museum (paris-louvre),
    Paris, France.`, or `(showing 20 of N)` when the limit cut the list, closed by `DISCLAIMER`.
- `backend/src/server.ts`: `find_sight` registered with `server.registerTool` (text only, no
  `_meta.ui`, like `compare_trips` and `day_trips`), `readOnlyHint: true`, `openWorldHint: false`.
  Input `{ query: 1..60 characters (required), city: short() optional }`. `structuredContent` is
  exactly `{ query, city, matches }` (`city` is the resolved city name, or `null` when every city
  was searched) plus `dataQuality`; `total` and `suggestions` stay out of it.
- `backend/src/engine/search.ts`: `sightKeys` exported (no behaviour change) for `findsight.ts`;
  nothing else changed.
- Tests: `backend/test/trip-find-sight.test.ts` (10 tests): tool schema, annotations and no view;
  "louvre" finds Louvre Museum in Paris by name, id and case, with exact text and
  `structuredContent`; accents ("Sacre Coeur", "sacré-cœur", "SACRE COEUR", "Musee National" ->
  Musée National); city filter narrows (3 Sacred Heart Cathedrals -> Sarajevo only, by name, id and
  typo; Paris filter; a London no-match suggests from the whole dataset; unknown city error; blank
  city = none); typos tolerated (`Coloseum`, `Eifel Tower`, `Eiffel Towre`, `Sagrada Famila`,
  `Louvre Musuem`, two slips on a long name, first-letter change refused); ranking (a synthetic
  dataset pins exact name, exact part, prefix by city name, substring; real data: "central park",
  "natural history", query-mentions-name); the 20-match limit and "(showing 20 of N)"; no-match
  message with suggestions and the plain message; empty / missing / over-60-character query
  rejected, whitespace-only rejected by the engine, 60 characters accepted; every hit across ten
  queries is a real sight with its dataset name, city and country, and a city filter only returns
  that city's sights.
- Snapshots: `backend/test/snapshots/live-off.json` re-recorded — only the tools list gained
  `find_sight`; every recorded answer is byte-identical. Header comment notes r33.
- Scripts: `scripts/smoke.mjs` (tool list now seven, annotations, a real `find_sight` call for
  "Sacre Coeur", a city-narrowed call and a no-match call, HTTP tool count 6 -> 7),
  `scripts/quickstart-check.mjs` (expected tools), `scripts/web-demo-check.mjs` (exact tool list
  now seven; first-load ceiling 210 -> 215 kB because `find_sight` in the server bundle takes
  host.js to 170.7 kB and the first load to 208.3 kB, noted in the comment),
  `scripts/check-examples.mjs` (example block added).
- Docs: README (tools table, feature bullet, the paragraph after `day_trips`),
  `backend/README.md` (seven tools, table row, paragraph), `docs/ARCHITECTURE.md` (engine list,
  seven tools), `docs/EXAMPLES.md` (a `find_sight` block), `CHANGELOG.md`, `STATUS.md`, this log.

## Reference answers pinned by the tests

| Query | City | Matches |
|---|---|---|
| `louvre` | none | `paris-louvre` Louvre Museum, Paris, France |
| `Sacre Coeur` | none | `paris-sacre-coeur-montmartre` (exact part), `algiers-sacre-coeur` Sacré-Cœur Cathedral |
| `sacred heart` | none | Sacred Heart Cathedral in Harare, Sarajevo, Suva (by city name) |
| `sacred heart` | `Sarajevo` / `sarajevo` / `Sarajev` | `sarajevo-sacred-heart-cathedral` only |
| `Coloseum` | none | `rome-colosseum` |
| `Eifel Tower` | none | `paris-eiffel-tower` |
| `museum` | none | 271 sights, first 20: the three "… and Museum" (exact part, by city) then "Museum of …" (prefix, by city) |
| `Louvre Pyramid` | none | no match: Did you mean: La Pyramide (Abidjan), Louvre Museum (Paris), Saqqara and the Step Pyramid (Cairo)? |
| `xyzzy` | none | no match, no suggestions: `No sight matches "xyzzy". Try a different spelling or a shorter word.` |
| `louvre` | `London` | no match: Did you mean: Louvre Museum (Paris)? |
| `louvre` | `Atlantis` | error: `Not in the TripCanvas dataset yet: Atlantis. Did you mean: Athens, Lucerne, Tunis?` |

## Decisions

- A new engine file `findsight.ts` rather than more of `search.ts`: it needs `PlanError` from
  `planner.ts`, which imports `search.ts`, so putting it in `search.ts` would make that import a
  cycle. `sightKeys` is exported from `search.ts` so the search uses the same keys `resolveSight`
  does.
- Exact-name tiers: a full id or name match, then a part of a combined name (so "Colosseum"
  ranks "Colosseum and Roman Forum" as an exact hit, as `resolveSight` treats it). Prefix comes
  before substring at a word start before substring anywhere; ties go by city name, as the brief
  asks.
- A typo matches only when nothing matches as typed: with a real hit present, near misses by edit
  distance are noise. A query that mentions a whole sight name ("the louvre museum on a rainy
  day") is a strong match ranked by the length of the name it mentions.
- Suggestions prefer sights that share a word with the query (with the same first-letter typo
  slack) over unrelated names that happen to be a few edits away; when the city searched has none,
  the whole dataset is offered and the city is shown, so a wrong-city filter still leads somewhere.
- No "how to get there" hint: no per-sight transit data exists to draw on; the brief allows
  skipping it.
- `city` in `structuredContent` is the resolved dataset name (like `day_trips`'s `from`) or `null`
  when absent, so the shape is always `{ query, city, matches }`; `total` and `suggestions` are
  used by the text only.

## Gates (from `~/.cache/vibe-r13/r33-trip-find-sight`, Node 24.22.0, at nice 19)

- `npm run typecheck`: backend and frontend `tsc --noEmit` clean.
- `node --import tsx --test test/*.test.ts` (backend, via `heavy.sh trip`): 432 tests, 432 pass,
  0 fail (10 in the new file).
- `node --import tsx --test frontend/test/*.test.mjs`: 143 pass, 0 fail.
- `node --test scripts/test/*.test.mjs`: 144 pass, 0 fail.
- `npm run build` (frontend single-file view + backend bundle `backend/dist/index.js` 307.7 kB),
  then `node scripts/smoke.mjs`: `SMOKE OK` (seven tools, `find_sight` called over stdio, HTTP
  transport, seven tools listed by the SDK client).
- `node scripts/check-examples.mjs`: all blocks ok, `EXAMPLES OK` (12 examples including
  `find_sight`).
- `npm run web:build` then `node scripts/web-demo-check.mjs`: `web demo OK` (first load 208.3 kB
  of the 215 kB ceiling, host.js 170.7 kB; seven tools listed in the page; no outside requests, no
  CSP violations, no page errors).
- `node scripts/quickstart-check.mjs`: 7 README commands and 4 checks passed (tools list includes
  `find_sight`).

## Not changed, on purpose

- No web view or frontend change: `find_sight` has no UI resource (`_meta.ui` stays undefined),
  and the view's layouts and snapshots are untouched.
- No CLI subcommand: the brief is the MCP tool; `findSight` and `findSightSummary` are exported
  for a CLI later.
- `plan_trip`, `export_trip`, `explore_destinations`, `compare_trips` and `day_trips` inputs and
  text are untouched; no golden moved.
- No dataset, count or provenance change: 198 cities, 2783 sights, 145 rail links.
