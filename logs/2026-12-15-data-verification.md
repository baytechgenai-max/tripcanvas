# Data verification against Wikipedia and Wikidata — 2026-12-15

> **Audit follow-up (same night):** an independent audit found 12 of this pass's confirmations
> wrong or too coarse; they are unconfirmed again and the matcher is fixed. The count is now
> **786 of 888**. See `reviews/2026-12-15-data-verification-audit.md`. The numbers below are this
> pass as first run.

Branch `data/verify-2026-12-15`. Scope: `data/`, `scripts/verify*`, the verified count in
`backend/src/engine/provenance.ts` and the docs that quote it. Train times were not touched: all
54 rail links remain unverified estimates.

## Result

Verified sights went from **485 to 798 of 888 (55% → 90%)**. 403 sights were open; 311 are now
confirmed, 2 were corrected, and 90 stay unconfirmed with a reason in their log entry.
Corrections in the whole dataset: 18 → 20.

| Log file | Before | After | Still unconfirmed |
|---|---|---|---|
| africa-me-oceania-extra | 7 / 48 | 42 / 48 | 6 |
| africa-me-oceania | 60 / 112 | 99 / 112 | 13 |
| americas-extra | 28 / 48 | 45 / 48 | 3 |
| americas | 41 / 112 | 96 / 112 | 16 |
| asia-east | 102 / 112 | 105 / 112 | 7 |
| asia-extra | 29 / 48 | 45 / 48 | 3 |
| asia-south | 42 / 112 | 95 / 112 | 17 |
| europe-east | 42 / 112 | 94 / 112 | 18 |
| europe-extra | 23 / 72 | 65 / 72 | 7 |
| europe-west | 111 / 112 | 112 / 112 | 0 |
| **Total** | **485 / 888** | **798 / 888** | **90** |

## Method

`scripts/verify-wikidata.mjs` (matching rules in `scripts/verify/match.mjs`):

1. For each open sight, ask the Wikipedia REST page summary for its name (and for a reviewed alias
   and "Name (City)"). If that settles nothing, run one Wikipedia full-text search for
   "Name City" and one geosearch for pages within 5 km of the file point.
2. Fetch Wikidata (`wbgetentities`) for every page that could be the sight: coordinates (P625),
   instance of (P31, with English labels) and official website (P856).
3. Pick the page that names the sight (rules below) and compare its point with the file point.
4. Write the result into `data/verification/<file>.json` in the existing format. `source` is the
   Wikipedia article URL, or the Wikidata item URL when the coordinates came from Wikidata (the
   REST summary omits coordinates for some articles). `checked` is the date the response was
   retrieved, in Hong Kong time (2026-12-14 for the first responses before midnight, 2026-12-15
   for the rest). The note names the page, the point, the distance, the Wikidata kinds and whether
   Wikidata's point agrees.

The script can only write `confirmed` or `corrected` with a source URL and a retrieved date; both
`decide()` and `correction()` throw without a date, and the tests check it. A sight is moved only
when a person lists it in `scripts/verify/corrections.json`.

Requests were sequential with a 1.5 s pause (REST) or 4 s (action API and Wikidata), honouring
`Retry-After` on 429 and slowing down by 1 s after each 429. The client identifies itself as
`TripCanvas-data-verifier/0.1`. Every response is cached under `$TMPDIR/tripcanvas-verify-cache`
(about 1,140 responses), so reruns cost nothing. The API limited this address often (about 60
429s over three hours), so a full fresh run takes about two hours.

### What counts as naming the sight

- Word overlap (Dice) of at least 0.6 between the sight's name and the page title, ignoring
  accents, plurals, stop words, the city's name and a "(qualifier)" or ", Place" suffix, with at
  least one distinctive shared word. A match on generic words only ("Great Market Hall") must be
  near-total (0.85).
- If the sight's name says what kind of place it is (market, beach, temple, in English and the
  local languages) and the title does not, or the other way round, it is not a match:
  "Mercado de Coyoacan" is not the borough "Coyoacán".
- A title that adds a building kind the name lacks (museum, club, station, school...) or two or
  more distinctive words is another place: "Coconut Grove" is not "First Coconut Grove
  Schoolhouse", "Buyukada" is not "Museum of the Princes' Islands".
- Pages whose every Wikidata kind is an event, a work or a station (a bombing, a film, a metro
  station) never stand for a sight, nor does the city's own article, nor a namesake more than 90 km
  from the city centre (the dataset's own rule).
- A Wikipedia redirect from the sight's name counts as naming it ("Qorikancha" → "Coricancha").
- `scripts/verify/aliases.json` (62 entries) names the page for sights whose name does not match
  their article ("The Monastery (Ad Deir)" → "Ed-Deir, Petra", "Hofbrauhaus" → "Hofbräuhaus am
  Platzl", not the state brewery 8.8 km away that "Hofbrauhaus" redirects to). An alias only picks
  the page; the distance check still applies, and the note says "matched by a reviewed alias".
  50 aliased sights were confirmed; 12 aliases found no page with coordinates or a point outside
  the tolerance, and those sights stay unconfirmed.

### Distance thresholds

| Class | Tolerance | Applies to | Why |
|---|---|---|---|
| Single site | 400 m | buildings, monuments, temples, museums, restaurants | Wikipedia puts the point on the building or its grounds; big complexes span a few hundred metres; earlier passes accepted up to about 300 m. 400 m still rejects the ~500 m GCJ-02 shift. |
| Area | 1 km | districts, streets, squares, parks, gardens, beaches, markets, hills (by category, name words or Wikidata kind) | The tolerance earlier passes used for areas. |
| Large area | 3 km | towns, villages, islands, national parks, mountains, lakes, valleys (by name words or Wikidata kind) | Their Wikipedia point is a centroid or a summit; the file point is usually the town centre, pier or trailhead. |

Also:

- Mainland China: a file point 350–750 m from the source and mostly east of it is flagged as a
  GCJ-02 shift, never confirmed.
- A source point given to 2 decimals or whole arc-minutes (about ±0.5–1 km) cannot confirm or
  correct anything; a finer Wikidata point is used instead when there is one.
- City: every accepted page lies within 90 km of the city centre, and most within a few km, so the
  city in the dataset is right for every confirmed sight.
- Kind: the note records the first three Wikidata kinds. Twenty confirmed sights have a Wikidata
  kind worded differently from the dataset category (Dolmabahçe Palace is a "palace", the dataset
  calls it a museum; Ta Prohm is an "archaeological site", the dataset says temple). All of these
  read as the visitor-facing category, so no category was changed.

## Corrections (2)

| Sight | Old | New | Source | Why |
|---|---|---|---|---|
| `fez-bou-inania-madrasa` | 34.0624, -4.9784 | 34.0619, -4.9828 | [Wikipedia: Bou Inania Madrasa](https://en.wikipedia.org/wiki/Bou_Inania_Madrasa) | Wikipedia and Wikidata agree; the madrasa sits about 100 m from Bab Bou Jeloud (confirmed within 40 m), the old point was about 405 m further east along Talaa Kebira. |
| `shanghai-tianzifang` | 31.2088, 121.4692 | 31.21, 121.4647 | [Wikipedia: Tianzifang](https://en.wikipedia.org/wiki/Tianzifang) | Wikipedia and Wikidata agree; the old point sat about 430 m east and 130 m south, the GCJ-02 shift seen in the other Shanghai corrections. |

## Still unconfirmed (90), by reason

- **No page with coordinates names the sight (67).** Mostly experiences and small places with no
  article: a gondola ride, a cooking class, Petra by Night, Shotover Jet, Pub Street, Buza Bar,
  several Cartagena, Cusco, Dubrovnik and Santorini markets and beaches. Each note lists the
  nearest titles seen.
- **Source point too coarse (11):** Waiheke Island, One Tree Hill, Lake Hayes, Tigre delta, Lamma
  Island, Juhu Beach, Sanur Beach, Bat Trang, Nea Kameni, Mount Srd, Coconut Grove.
- **Outside the tolerance (10).** Sources disagree with each other or name a bigger thing than the
  sight: Suwon Hwaseong (Wikipedia and Wikidata 960 m apart), Imperial Citadel of Thang Long
  (815 m apart), Jaigarh Fort (Wikipedia gives the same point as Amber Fort), Museum of Prehistoric
  Thera (470 m apart), Szentendre (municipality centroid 4 km from the old town), Matosinhos,
  Seminyak Beach, Dragon's Back, Shanghai French Concession, Galta Ji (the Wikipedia point is 27 km
  away, so the article's coordinates look wrong, not the file's). None was moved.
- **GCJ-02 suspect (1 left):** Nanjing Road Pedestrian Street. The source point is for the whole
  6 km road, so it cannot say where the pedestrian street's point should be.
- **Namesake far away (1):** Cartagena's Parque del Centenario matched only Gibraltar's.

Run `node scripts/verify-wikidata.mjs --review` to print each one with its note.

## Tests and gates

`scripts/test/verify-match.test.mjs` (17 tests, no network) replays evidence recorded from the
real APIs in `scripts/test/fixtures/verify-evidence.json` (11 sights) and checks the rules above:
names across accents and qualifiers, generic-only and kind-word mismatches, namesakes, wrong-kind
pages, coarse points, the GCJ-02 flag, aliases that still need the distance check, and that no
verified record is written without a source URL and a retrieved date.

One engine test changed with the data. `regressions.test.ts` "a lone short sight in town borrows
a neighbour" asserted that the last day of a packed 3-day Fez trip has two or more stops. With Bou
Inania on its Wikipedia point the grouping shifts and day 3 becomes the Volubilis day trip, alone,
which the borrow rule deliberately leaves alone (5 h, 50 km out). The test now checks the rule
itself on every day: a day with one stop must be a day trip (4 h or more, or over 15 km out). It
still fails if a short sight in town is left alone.

Gate on this branch (load average about 20–30):

| Check | Result |
|---|---|
| `npm test` | engine 95/95, view 98/98, scripts 22/22 (17 new) |
| `npm run validate:data` | OK, 66 destinations, 888 sights |
| `node scripts/verification-status.mjs --strict` | exit 0, 798 / 888, 20 corrected |
| `npm run examples` | EXAMPLES OK (no quoted output changed; the intro's count was updated) |
| `npm run typecheck -w backend` | exit 0 |

Build note: on this machine esbuild's `build()` hangs on any entry under `~/Documents` because
listing `/Users/<user>/Documents` itself blocks for this shell (macOS privacy prompt; `ls` of that
folder takes 20 s and fails). `transform()` and the tests are unaffected. The backend bundle for
`npm run examples` was built from a copy of the worktree under `/tmp` (same sources, data copied
byte for byte). Not a code problem; a shell with Documents access builds normally.

## Left for later

- The 90 unconfirmed sights need another source (OpenStreetMap, the venue's own site) or a person
  who knows the city. Nanjing Road and the French Concession need an OSM way, not a point.
- The rail graph (54 links) is still unverified; this pass did not touch it.
- The hosted web demo shows the count it was built with until it is rebuilt and redeployed.
