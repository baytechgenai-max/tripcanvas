# Data verification audit — 2026-12-15

Independent audit of the Wikipedia/Wikidata verification pass on branch `data/verify-2026-12-15`
(commit `c7028a0`, 485 → 798 of 888 sights verified). These records are shown to travellers as
"verified against a source", so a false positive (FP) costs more than a sight left unconfirmed.
The audit did not use the matcher's code, log or cache to judge a record: every page was fetched
again and read.

## Result

| | |
|---|---|
| First-run FPs, random sample (non-alias confirmations) | **3 of 60** (5.0%, Wilson 95% CI 1.7–13.7%) |
| First-run FPs, all aliased confirmations (census) | **4 of 50** (8.0%) |
| Corrections | 0 of 2 wrong |
| **Estimated FP rate of the first run, all 313 verified records** | **5.4%** (about 17 records; 95% CI 2.6–11.8%, exact hypergeometric on the sample stratum plus the alias census) |
| FPs fixed in total (sample, census, fresh sample, targeted pass) | 12 downgraded to unconfirmed, 1 re-sourced to the right page |
| Fresh sample after the matcher fix (40 of the 198 unaudited survivors) | 2 of 40 still wrong, both fixed |
| **Estimated residual FP rate of the 301 records the pass now verifies** | **2.6%** (about 8; 95% CI 0–9.6%) |
| Upgrades made by the audit | none |
| **Verified sights** | **786 of 888** (was 798; 485 before the pass) |

Every one of the 313 records has an `https://` source URL (280 Wikipedia, 33 Wikidata) and a
retrieval date (308 on 2026-12-15, 5 on 2026-12-14); every audited source URL resolves.

## Method

1. **Population.** `data/verification/*.json` on the branch diffed against `main`: 313 records went
   from unconfirmed (or absent) to verified: 311 `confirmed`, 2 `corrected`. 50 of the 311 were
   matched through `scripts/verify/aliases.json`, 261 by name or redirect.
2. **Sample.** A seeded (`random.Random(20261215)`) random sample of 60 of the 261 non-alias
   confirmations, stratified by region file in proportion to its share (largest remainder):
   africa-me-oceania-extra 7, africa-me-oceania 6, americas-extra 3, americas 11, asia-extra 3,
   asia-south 11, europe-east 10, europe-extra 9 (asia-east and europe-west had no non-alias
   confirmations). Plus all 62 aliases (50 confirmed, 12 unconfirmed) and both corrections.
3. **Fetch.** For each, with `curl`, sequentially, 3 s apart, under the User-Agent
   `TripCanvas-independent-data-audit/0.1`: the Wikipedia REST page summary for the cited article
   (title, description, coordinates, first paragraph, Wikidata item) and the Wikidata entity
   (`Special:EntityData`: P625 with its stated precision, P31, P131), then English labels for the
   kinds. 124 sights, about 270 requests, no 429s. For an unconfirmed alias the alias page was fetched.
4. **Judgement**, by reading the page, per record:
   - Is the page this sight, in this city? Not a namesake, not the city, not an event or station,
     not a larger place that contains it when the pin marks one building or a smaller area.
     A compound sight ("Plaza de Mayo and Casa Rosada") may cite a page for either part.
   - Is the file point within the tolerance of the class of the thing the pin marks (400 m
     building, 1 km area, 3 km town / island / park / mountain), using the source's point?
   - Is the source point fine enough to judge? The dataset's own rule: a point to 2 decimals or
     whole arc-minutes cannot confirm. Wikidata's stated precision counts as well.
   - Does the record carry the source URL and the date?
5. **Fix and re-run.** The FPs had four systematic causes (below). The matcher was fixed with a
   recorded-fixture test for each, the records were re-derived by rerunning
   `scripts/verify-wikidata.mjs --write` on the pre-pass logs with a copy of the run's own cache
   (`$TMPDIR/tripcanvas-verify-cache`, 1,139 responses; the first rerun reproduced `c7028a0`
   byte for byte; the final rerun made 4 new requests), and each changed record got an audit note.
6. **Re-audit.** A fresh seeded (`20261216`) sample of 40 of the 198 surviving non-alias
   confirmations not audited yet, fetched and judged the same way. A targeted pass then listed
   every surviving confirmation whose page is a settlement, district, island, peninsula or bay
   (47) and read the 19 not yet audited: no further FPs.

## What went wrong in the matcher

1. **A settlement page stood for a sight in it.** "Maungawhau (Mount Eden)" matched the suburb
   "Mount Eden" (the volcano has its own article); "Palermo Soho" matched "Palermo, Buenos Aires",
   the whole barrio, because two of three words agree; "Ponsonby Road" followed its redirect to the
   suburb "Ponsonby"; "English Bay Beach" followed its redirect to the bay (a body of water, its
   point 860 m out). Fix: `settlementStandIn()` in `scripts/verify/match.mjs` turns down a page whose
   Wikidata kinds are all suburb / neighbourhood / town / village (or all bay / sound / sea) unless
   the sight is itself a neighbourhood or bears the page's name, and turns down a settlement page
   whose name is the sight's name minus a distinctive word.
2. **A containing place lent its tolerance.** The class came from the sight's name *plus the
   matched page's title and Wikidata kinds*, so "Palm Jumeirah" (artificial archipelago) gave
   The View at The Palm 3 km, "Nagarkot" (village) gave the Nagarkot viewpoint 3 km, and even a
   "gay village" kind made Palermo a 3 km "village". Fix: the page sets the class only when it is
   the sight itself (`samePlace()`, same words); otherwise the class comes from the sight.
3. **Wikidata's stated precision was ignored.** A P625 value printed as -36.8412, 174.756 but
   stated to 0.011 deg (about 1.2 km) passed as fine. Fix: precision of 0.005 deg or worse is
   coarse (`COARSE_DEG`), and `verify-wikidata.mjs` now keeps the precision.
4. **Aliases to larger places, and broken aliases.** 9 of 62 aliases were withdrawn: 3 pointed at
   the island, village or town around a building (The View at The Palm, Nagarkot viewpoint, Wadi
   Musa restaurants), 1 at a subdistrict for a beach (Seminyak), 1 at a disambiguation page (Museo
   de la Revolución), 1 redirects to a company (Skyline Queenstown), 3 do not exist (Victoria
   Street, Kamari and Perissa). An alias still bypasses the name rules by design, so a wrong alias
   is a person's mistake to catch in review; `data/SCHEMA.md` now says an alias must name the sight.

Two FPs from the fresh sample are not caught by any rule (a neighbourhood with exactly the garden's
name; a small peninsula around one market building). They are listed in the new
`scripts/verify/rejections.json` (id, rejected page titles, why), which `decide()` honours, so a
rerun cannot re-confirm them.

Tests: `scripts/test/verify-match.test.mjs` has 7 new tests on evidence recorded from the real
APIs (`scripts/test/fixtures/verify-evidence.json`, 10 new fixtures). Each fails on the matcher of
`c7028a0` (checked by running the new test file against the old `match.mjs`, with a stub for the new `samePlace` export so the file loads). One old assertion
changed: Juhu Beach is now turned down as a suburb page before its coarse point is looked at; it
stays unconfirmed either way and the coarse rule keeps its own test.

## Records changed

| Sight | Found by | Was | Now | Why |
|---|---|---|---|---|
| `auckland-mount-eden` | sample | suburb article "Mount Eden" | confirmed, re-sourced to "Maungawhau / Mount Eden" (75 m) | wrong page; the right page confirms it (checked by hand) |
| `buenos-aires-palermo-soho` | sample | confirmed | unconfirmed | whole barrio |
| `auckland-viaduct-harbour` | sample | confirmed | unconfirmed | Wikidata point stated to 0.011 deg |
| `dubai-the-view-at-the-palm` | alias census | confirmed | unconfirmed | island for a building |
| `kathmandu-nagarkot` | alias census | confirmed | unconfirmed | village for a viewpoint, 1.1 km |
| `petra-wadi-musa-restaurants` | alias census | confirmed | unconfirmed | town for restaurants |
| `busan-taejongdae` | alias census (the fix) | confirmed | unconfirmed | both sources whole arc-minute |
| `rio-de-janeiro-jardim-botanico` | fresh sample | confirmed | unconfirmed | neighbourhood, not the garden |
| `vancouver-granville-island-public-market` | fresh sample | confirmed | unconfirmed | peninsula for one building |
| `auckland-ponsonby-road` | targeted (distance scan) | confirmed | unconfirmed | suburb, not the road |
| `vancouver-english-bay-beach` | targeted (distance scan) | confirmed | unconfirmed | the bay, 860 m out in the water |
| `auckland-mission-bay` | the fix (collateral) | confirmed | unconfirmed | page is the suburb; not shown wrong, needs a beach source |
| `queenstown-hill-time-walk` | the fix (collateral) | confirmed | unconfirmed | right page; 1.2 km is outside a hill trail's 1 km. Judged acceptable under the mountain class; left for a person |

Each downgraded record keeps the matcher's note and ends with "Audit 2026-12-15 (...): <why>".
Nothing was moved and nothing was upgraded (checked: no record unconfirmed in `c7028a0` is
verified now). Two of the 12 (Mission Bay, Queenstown Hill) are conservative losses, not known
errors: under the audit's own reading they count as correct, so the FP figures above exclude them.

## Per-item findings

FP = false positive. Distances are from my own fetch: WP = Wikipedia's article point, WD = Wikidata
P625 ("coarse" when its stated precision is 0.005 deg or worse). "Tolerance applied" is the class
the first run used.

### Random sample (60 of 261 non-alias confirmations)

| # | Sight | Category | Page cited by the first run | Distance from the file point (my fetch) | Tolerance applied | Verdict | Note |
|---|---|---|---|---|---|---|---|
| 1 | `queenstown-fergburger` | food | Fergburger | WP 80 m, WD 105 m | 400 m | OK |  |
| 2 | `dubai-frame` | viewpoint | Dubai Frame | WP 5 m, WD 5 m | 400 m | OK |  |
| 3 | `sydney-art-gallery-of-nsw` | museum | Art Gallery of New South Wales | WP 30 m, WD 25 m | 400 m | OK |  |
| 4 | `petra-siq` | nature | Siq | WP 610 m, WD 145 m (coarse) | 1.0 km | OK | Wikipedia point 611 m (the gorge is 1.2 km long); Wikidata's is coarse (0.01 deg). Inside 1 km. |
| 5 | `sydney-bondi-beach` | beach | Bondi Beach | WP 35 m, WD 35 m | 3.0 km | OK | Page is the beach and its suburb (one article). The first run applied 3 km (suburb); 1 km is right, still inside. |
| 6 | `sydney-royal-botanic-garden` | nature | Royal Botanic Garden, Sydney | WP 45 m, WD 235 m | 1.0 km | OK |  |
| 7 | `jerusalem-mahane-yehuda` | market | Q2918531 (Wikidata, for 'Mahane Yehuda Market') | WD 65 m | 1.0 km | OK |  |
| 8 | `fez-al-qarawiyyin` | temple | University of al-Qarawiyyin | WP 15 m, WD 15 m | 400 m | OK |  |
| 9 | `jerusalem-dead-sea` | nature | Ein Bokek | WP 35 m, WD 135 m | 3.0 km | OK | Page is the Ein Bokek resort strip, which the name gives. |
| 10 | `melbourne-torquay-bells-beach` | nature | Q627886 (Wikidata, for 'Bells Beach') | WD 125 m | 3.0 km | OK | Compound name; the pin is at Bells Beach. |
| 11 | `auckland-mount-eden` | viewpoint | Mount Eden | WP 75 m, WD 965 m | 3.0 km | **FP** | FP: wrong page. 'Mount Eden' is the suburb (Wikidata: suburb); the volcano is 'Maungawhau / Mount Eden'. Re-sourced to the volcano's article by the fixed matcher (75 m). |
| 12 | `jerusalem-via-dolorosa` | neighborhood | Via Dolorosa | WP 5 m, WD 5 m | 1.0 km | OK |  |
| 13 | `auckland-viaduct-harbour` | neighborhood | Q16903758 (Wikidata, for 'Wynyard Quarter') | WD 185 m (coarse) | 3.0 km | **FP** | FP: coarse source. The only point is Wikidata's for Wynyard Quarter, stated precision 0.011 deg (about 1.2 km); the dataset's own rule says such a point cannot confirm. Downgraded. |
| 14 | `buenos-aires-museo-nacional-de-bellas-artes` | museum | Museo Nacional de Bellas Artes (Buenos Aires) | WP 5 m, WD 5 m | 400 m | OK |  |
| 15 | `vancouver-canada-place` | landmark | Canada Place | WP 20 m, WD 25 m | 1.0 km | OK |  |
| 16 | `cartagena-san-pedro-claver` | temple | Iglesia de San Pedro Claver, Cartagena | WP 40 m, WD 40 m (coarse) | 400 m | OK |  |
| 17 | `buenos-aires-palacio-barolo` | viewpoint | Palacio Barolo | WP 15 m, WD 15 m | 400 m | OK |  |
| 18 | `vancouver-art-gallery` | museum | Vancouver Art Gallery | WP 5 m, WD 30 m | 400 m | OK |  |
| 19 | `cusco-ollantaytambo` | landmark | Ollantaytambo | WP 40 m, WD 40 m | 400 m | OK | Article covers the town and the Inca site together. |
| 20 | `buenos-aires-el-ateneo-grand-splendid` | landmark | El Ateneo Grand Splendid | WP 15 m, WD 15 m | 400 m | OK |  |
| 21 | `cartagena-rosario-islands` | beach | Rosario Islands | WP 1.3 km, WD 1.3 km | 3.0 km | OK | Archipelago; 1.3 km inside 3 km. |
| 22 | `vancouver-sea-to-sky-gondola` | viewpoint | Sea to Sky Gondola | WP 115 m, WD 115 m | 400 m | OK |  |
| 23 | `buenos-aires-palermo-soho` | neighborhood | Q1018128 (Wikidata, for 'Palermo, Buenos Aires') | WD 65 m | 3.0 km | **FP** | FP: broader area. 'Palermo, Buenos Aires' is the whole barrio (about 17 km2); 'Palermo Soho' redirects to a section of it. Downgraded. |
| 24 | `rio-de-janeiro-tijuca-national-park` | nature | Tijuca National Park | WP 295 m, WD 300 m | 3.0 km | OK |  |
| 25 | `miami-lincoln-road` | neighborhood | Lincoln Road | WP 90 m, WD 90 m | 1.0 km | OK |  |
| 26 | `los-angeles-walk-of-fame` | landmark | Q71719 (Wikidata, for 'Hollywood Walk of Fame') | WD 385 m | 1.0 km | OK | Walk spans about 2 km of sidewalk; 385 m inside 1 km. |
| 27 | `miami-bayside-marketplace` | market | Bayside Marketplace | WP 5 m, WD 5 m | 1.0 km | OK |  |
| 28 | `mumbai-marine-drive` | viewpoint | Marine Drive, Mumbai | WP 160 m, WD 160 m | 1.0 km | OK |  |
| 29 | `busan-gwangalli-beach` | beach | Gwangalli Beach | WP 5 m, WD 5 m | 1.0 km | OK |  |
| 30 | `mumbai-csmvs` | museum | Q1071500 (Wikidata, for 'Chhatrapati Shivaji Maharaj Vastu Sangrahalaya') | WD 5 m | 400 m | OK |  |
| 31 | `jaipur-hawa-mahal` | landmark | Hawa Mahal | WP 0 m, WD 10 m | 400 m | OK |  |
| 32 | `jaipur-birla-mandir` | temple | Birla Mandir, Jaipur | WP 10 m, WD 5 m (coarse) | 400 m | OK |  |
| 33 | `bali-tirta-empul` | temple | Tirta Empul | WP 110 m, WD 95 m (coarse) | 400 m | OK |  |
| 34 | `kathmandu-pashupatinath` | temple | Pashupatinath Temple | WP 80 m, WD 20 m | 400 m | OK |  |
| 35 | `bali-tanah-lot` | temple | Tanah Lot | WP 40 m, WD 10 m | 400 m | OK |  |
| 36 | `siem-reap-angkor-national-museum` | museum | Angkor National Museum | WP 25 m, WD 20 m (coarse) | 400 m | OK |  |
| 37 | `hanoi-st-josephs-cathedral` | landmark | St. Joseph's Cathedral, Hanoi | WP 25 m, WD 20 m (coarse) | 400 m | OK |  |
| 38 | `jaipur-albert-hall-museum` | museum | Albert Hall Museum | WP 10 m, WD 10 m (coarse) | 400 m | OK |  |
| 39 | `kathmandu-durbar-square` | landmark | Kathmandu Durbar Square | WP 40 m, WD 65 m | 1.0 km | OK |  |
| 40 | `jaipur-nahargarh-fort` | viewpoint | Nahargarh Fort | WP 5 m, WD 40 m | 400 m | OK |  |
| 41 | `hanoi-hoa-lo-prison` | museum | Hỏa Lò Prison | WP 70 m, WD 20 m | 400 m | OK |  |
| 42 | `istanbul-topkapi-palace` | museum | Topkapı Palace | WP 175 m, WD 175 m | 400 m | OK |  |
| 43 | `istanbul-basilica-cistern` | landmark | Basilica Cistern | WP 40 m, WD 0 m | 400 m | OK |  |
| 44 | `dubrovnik-cavtat` | neighborhood | Cavtat | WP 290 m, WD 290 m | 1.0 km | OK |  |
| 45 | `athens-national-archaeological-museum` | museum | National Archaeological Museum, Athens | WP 45 m, WD 45 m | 400 m | OK |  |
| 46 | `dubrovnik-stradun` | neighborhood | Stradun (street) | WP 50 m, WD 45 m (coarse) | 1.0 km | OK |  |
| 47 | `istanbul-suleymaniye-mosque` | temple | Süleymaniye Mosque | WP 15 m, WD 15 m | 400 m | OK |  |
| 48 | `budapest-matthias-church` | temple | Matthias Church | WP 5 m, WD 5 m | 400 m | OK |  |
| 49 | `istanbul-spice-bazaar` | market | Spice Bazaar | WP 25 m, WD 25 m | 1.0 km | OK |  |
| 50 | `budapest-margaret-island` | nature | Margaret Island | WP 65 m, WD 65 m | 3.0 km | OK |  |
| 51 | `vienna-cafe-central` | food | Café Central | WP 15 m, WD 15 m | 400 m | OK |  |
| 52 | `munich-alte-pinakothek` | museum | Alte Pinakothek | WP 5 m, WD 10 m | 400 m | OK |  |
| 53 | `munich-residenz` | museum | Munich Residenz | WP 45 m, WD 60 m | 400 m | OK |  |
| 54 | `edinburgh-greyfriars` | landmark | Greyfriars Kirkyard | WP 20 m, WD 35 m | 1.0 km | OK |  |
| 55 | `seville-santa-cruz` | neighborhood | Santa Cruz, Seville | WP 115 m, WD 115 m | 1.0 km | OK |  |
| 56 | `venice-caffe-florian` | food | Caffè Florian | WP 80 m, WD 70 m | 400 m | OK |  |
| 57 | `venice-peggy-guggenheim` | museum | Peggy Guggenheim Collection | WP 55 m, WD 15 m | 400 m | OK |  |
| 58 | `edinburgh-national-museum` | museum | National Museum of Scotland | WP 20 m, WD 20 m | 400 m | OK |  |
| 59 | `venice-accademia` | museum | Gallerie dell'Accademia | WP 20 m, WD 30 m | 400 m | OK |  |
| 60 | `edinburgh-grassmarket` | neighborhood | Grassmarket | WP 25 m, WD 25 m | 1.0 km | OK |  |

### All 62 aliases (`scripts/verify/aliases.json`, as of `c7028a0`)

| # | Sight | Category | Page cited by the first run | Distance from the file point (my fetch) | Tolerance applied | Verdict | Note |
|---|---|---|---|---|---|---|---|
| 1 | `athens-monastiraki-flea-market` | market | Monastiraki | WP 185 m, WD 185 m | 1.0 km | OK | Page is the flea-market neighbourhood itself (its first sentence). |
| 2 | `bali-seminyak-beach` | beach | (none) | WD 1.1 km | - | n/a (unconfirmed) | Alias is the subdistrict, not the beach: withdrawn. |
| 3 | `bali-tirta-gangga` | landmark | Tirta Gangga | WP 25 m, WD 40 m | 400 m | OK |  |
| 4 | `bali-ulun-danu-beratan` | temple | Pura Ulun Danu Bratan | WP 45 m, WD 510 m | 400 m | OK | Wikipedia 45 m; Wikidata 510 m off (sources disagree; Wikipedia matches the temple on the shore). |
| 5 | `beijing-great-wall-mutianyu` | landmark | Mutianyu | WP 990 m, WD 990 m | 1.0 km | OK | Wall section about 2 km long; 990 m, just inside 1 km. |
| 6 | `buenos-aires-bosques-de-palermo` | nature | Parque Tres de Febrero | WP 325 m, WD 325 m | 1.0 km | OK |  |
| 7 | `busan-beomeosa` | temple | Beomeosa | WP 5 m, WD 80 m | 400 m | OK |  |
| 8 | `busan-haedong-yonggungsa` | temple | Haedong Yonggungsa | WP 5 m, WD 5 m | 400 m | OK |  |
| 9 | `busan-taejongdae` | nature | Q490572 (Wikidata, for 'Taejongdae') | WD 10 m (coarse) | 3.0 km | **FP** | FP: coarse source. Wikipedia gives 35°03'N 129°05'E (whole arc-minutes) and Wikidata states precision 0.011 deg; the first run took the Wikidata point as fine. Downgraded. |
| 10 | `cartagena-bocagrande-beach` | beach | Bocagrande | WP 435 m, WD 435 m | 1.0 km | OK | Page is the narrow beach neighbourhood; 435 m inside 1 km. |
| 11 | `copenhagen-kodbyen` | food | Kødbyen | WP 40 m, WD 40 m | 3.0 km | OK |  |
| 12 | `copenhagen-round-tower` | viewpoint | Q1140534 (Wikidata, for 'Rundetaarn') | WD 5 m | 400 m | OK |  |
| 13 | `cusco-cristo-blanco` | viewpoint | Pukamuqu | WP 70 m, WD 65 m (coarse) | 3.0 km | OK | Page is the hill the statue stands on; 70 m. |
| 14 | `cusco-moray-maras` | landmark | Moray (Inca ruin) | WP 200 m, WD 105 m | 400 m | OK |  |
| 15 | `cusco-plaza-de-armas` | landmark | Cusco Cathedral | WP 95 m, WD 95 m | 1.0 km | OK | Compound; the cathedral stands on the plaza, 95 m. |
| 16 | `dubai-marina-walk` | neighborhood | Dubai Marina | WP 390 m, WD 390 m | 1.0 km | OK | Promenade runs round the marina district; 390 m. |
| 17 | `dubai-the-view-at-the-palm` | viewpoint | Palm Jumeirah | WP 750 m, WD 605 m | 3.0 km | **FP** | FP: broader area. Alias to 'Palm Jumeirah', the whole archipelago, 750 m away, given its 3 km tolerance; the pin marks one building (The View). Alias withdrawn, downgraded. |
| 18 | `dubrovnik-cathedral` | temple | Dubrovnik Cathedral | WP 15 m, WD 15 m (coarse) | 400 m | OK |  |
| 19 | `dubrovnik-lokrum` | nature | Q277389 (Wikidata, for 'Lokrum') | WD 355 m | 3.0 km | OK |  |
| 20 | `dubrovnik-mount-srd` | viewpoint | (none) | WP 150 m, WD 150 m (coarse) | - | n/a (unconfirmed) | Right page; coarse point (0.01 deg). Stays unconfirmed. |
| 21 | `edinburgh-victoria-street` | neighborhood | (none) | - | - | n/a (unconfirmed) | Alias page does not exist (404): withdrawn. |
| 22 | `fez-el-bali-medina` | neighborhood | Fes el Bali | WP 420 m, WD 420 m | 1.0 km | OK | Old town; 420 m inside 1 km. |
| 23 | `fez-el-jdid-royal-palace` | landmark | Royal Palace of Fez | WP 235 m, WD 105 m | 400 m | OK |  |
| 24 | `hanoi-old-quarter` | neighborhood | (none) | - | - | n/a (unconfirmed) | Right page; it has no coordinates. Stays unconfirmed. |
| 25 | `havana-catedral` | temple | Q15043487 (Wikidata, for 'Havana Cathedral') | WD 305 m | 1.0 km | OK | Wikidata point 305 m; inside 400 m even as a building. |
| 26 | `havana-finca-vigia` | museum | Finca Vigía | WP 5 m, WD 5 m | 400 m | OK |  |
| 27 | `havana-museo-de-la-revolucion` | museum | (none) | - | - | n/a (unconfirmed) | Alias is a disambiguation page: withdrawn. |
| 28 | `hong-kong-dragons-back` | nature | (none) | WP 1.1 km, WD 1.1 km | - | n/a (unconfirmed) | Right page; 1.1 km off. Stays unconfirmed. |
| 29 | `istanbul-buyukada` | experience | Büyükada | WP 2.0 km, WD 2.0 km | 3.0 km | OK | The sight is the island; 2.0 km inside 3 km. |
| 30 | `jaipur-galta-ji` | temple | (none) | WP 26.7 km, WD 95 m | - | n/a (unconfirmed) | Right page; Wikipedia's point is 27 km off (article error). Stays unconfirmed. |
| 31 | `jerusalem-dome-of-the-rock` | temple | Dome of the Rock | WP 10 m, WD 15 m | 1.0 km | OK |  |
| 32 | `kathmandu-asan-bazaar` | market | Asan, Kathmandu | WP 25 m, WD 25 m | 1.0 km | OK |  |
| 33 | `kathmandu-nagarkot` | viewpoint | Nagarkot | WP 1.1 km, WD 415 m | 3.0 km | **FP** | FP: broader area. Alias to the village 'Nagarkot', 1.1 km away (Wikipedia and Wikidata 880 m apart), given a village's 3 km; the sight is a viewpoint. Alias withdrawn, downgraded. |
| 34 | `kathmandu-swayambhunath` | temple | Swayambhunath | WP 30 m, WD 30 m | 400 m | OK |  |
| 35 | `melbourne-mcg-tour` | landmark | Melbourne Cricket Ground | WP 15 m, WD 5 m | 400 m | OK |  |
| 36 | `miami-art-deco-historic-district` | neighborhood | Miami Beach Architectural District | WP 710 m, WD 710 m | 1.0 km | OK | Same district (NRHP name); 710 m. |
| 37 | `miami-frost-science` | museum | Phillip and Patricia Frost Museum of Science | WP 45 m, WD 40 m | 400 m | OK |  |
| 38 | `mumbai-csmt` | landmark | Chhatrapati Shivaji Terminus | WP 5 m, WD 10 m | 400 m | OK |  |
| 39 | `munich-hofbrauhaus` | food | Hofbräuhaus am Platzl | WP 35 m, WD 5 m | 400 m | OK |  |
| 40 | `petra-colonnaded-street` | landmark | Great Temple (Petra) | WP 30 m, WD 35 m | 1.0 km | OK | Compound; the pin is at the Great Temple (30 m). |
| 41 | `petra-high-place-of-sacrifice` | viewpoint | Jebel al-Madhbah | WP 330 m, WD 330 m | 3.0 km | OK | Page is the mountain whose summit is the High Place; 330 m. |
| 42 | `petra-little-petra` | landmark | Q2284751 (Wikidata, for 'Little Petra') | WD 45 m | 400 m | OK |  |
| 43 | `petra-monastery` | landmark | Ed-Deir, Petra | WP 45 m, WD 20 m | 400 m | OK |  |
| 44 | `petra-shobak-castle` | landmark | Q1362749 (Wikidata, for 'Montreal (castle)') | WD 20 m | 400 m | OK |  |
| 45 | `petra-wadi-musa-restaurants` | food | Wadi Musa | WP 105 m, WD 100 m (coarse) | 3.0 km | **FP** | FP: broader area. Alias to the town 'Wadi Musa' (latitude to 2 decimals) for a group of restaurants. Alias withdrawn, downgraded. |
| 46 | `queenstown-hill-time-walk` | viewpoint | Queenstown Hill | WP 1.2 km, WD 1.2 km | 3.0 km | OK | Right page (the hill, a 'mountain' on Wikidata); 1.2 km inside 3 km. The fixed matcher gives a hill trail 1 km, so it went back to unconfirmed (collateral, not judged wrong). |
| 47 | `queenstown-kawarau-bridge-bungy` | experience | Kawarau Gorge Suspension Bridge | WP 0 m, WD 0 m | 400 m | OK |  |
| 48 | `queenstown-skyline-gondola` | viewpoint | (none) | WP 530 m | - | n/a (unconfirmed) | Alias redirects to the company 'Skyline Enterprises': withdrawn. |
| 49 | `queenstown-tss-earnslaw` | experience | (none) | - | - | n/a (unconfirmed) | Right page (a ship; no coordinates). Stays unconfirmed. |
| 50 | `rio-de-janeiro-lapa` | nightlife | Carioca Aqueduct | WP 50 m, WD 50 m | 400 m | OK |  |
| 51 | `rio-de-janeiro-selaron-steps` | landmark | Escadaria Selarón | WP 110 m, WD 45 m | 1.0 km | OK |  |
| 52 | `santorini-akrotiri` | landmark | Akrotiri (prehistoric city) | WP 35 m, WD 40 m | 1.0 km | OK |  |
| 53 | `santorini-fira` | neighborhood | Fira | WP 385 m, WD 385 m | 3.0 km | OK |  |
| 54 | `santorini-kamari-beach` | beach | (none) | - | - | n/a (unconfirmed) | Alias page does not exist (404): withdrawn. |
| 55 | `santorini-nea-kameni` | experience | (none) | WP 615 m, WD 615 m (coarse) | - | n/a (unconfirmed) | Right page; coarse point. Stays unconfirmed. |
| 56 | `santorini-perissa-beach` | beach | (none) | - | - | n/a (unconfirmed) | Alias page does not exist (404): withdrawn. |
| 57 | `santorini-pyrgos` | neighborhood | Pyrgos Kallistis | WP 50 m, WD 55 m | 3.0 km | OK |  |
| 58 | `seville-cathedral` | landmark | Seville Cathedral | WP 5 m, WD 20 m | 400 m | OK |  |
| 59 | `shanghai-m50-creative-park` | museum | 50 Moganshan Road | WP 260 m, WD 580 m (coarse) | 1.0 km | OK | Wikipedia 260 m; Wikidata point coarse (0.0105 deg) at 580 m. Not a GCJ-02 pattern (offset is north). |
| 60 | `siem-reap-old-market` | market | Old Market (Siem Reap) | WP 50 m, WD 65 m (coarse) | 1.0 km | OK |  |
| 61 | `sydney-blue-mountains` | nature | Q2007217 (Wikidata, for 'Three Sisters (Australia)') | WD 420 m | 3.0 km | OK | Compound; Three Sisters 420 m from the Echo Point lookout pin. |
| 62 | `vienna-kahlenberg` | viewpoint | Q697119 (Wikidata, for 'Kahlenberg') | WD 290 m | 3.0 km | OK |  |

### Both corrections

| # | Sight | Category | Page cited by the first run | Distance from the file point (my fetch) | Tolerance applied | Verdict | Note |
|---|---|---|---|---|---|---|---|
| 1 | `fez-bou-inania-madrasa` | landmark | Bou Inania Madrasa | WP 5 m, WD 35 m | moved | OK | Correction checked: Wikipedia 5 m and Wikidata 35 m from the new point; the madrasa is 100 m from Bab Bou Jeloud. |
| 2 | `shanghai-tianzifang` | neighborhood | Tianzifang | WP 5 m, WD 60 m (coarse) | moved | OK | Correction checked: Wikipedia 3 m from the new point; the old point was the GCJ-02 shift (+0.0045 lon). |

### Fresh sample after the fix (40 of 198 surviving, unaudited non-alias confirmations)

| # | Sight | Category | Page cited by the first run | Distance from the file point (my fetch) | Tolerance applied | Verdict | Note |
|---|---|---|---|---|---|---|---|
| 1 | `dubai-etihad-museum` | museum | Etihad Museum | WP 195 m, WD 195 m | 400 m | OK |  |
| 2 | `sydney-manly-ferry` | experience | Manly Beach | WP 810 m, WD 810 m | 1.0 km | OK | Compound; the pin is at the south end of Manly Beach, 810 m from the article's mid-beach point (beach about 1.5 km long). |
| 3 | `petra-byzantine-church` | landmark | Q2408771 (Wikidata, for 'Byzantine Church (Petra)') | WD 90 m | 400 m | OK |  |
| 4 | `sydney-queen-victoria-building` | landmark | Queen Victoria Building | WP 5 m, WD 30 m | 400 m | OK |  |
| 5 | `sydney-paddys-markets` | market | Paddy's Markets | WP 30 m, WD 10 m | 1.0 km | OK |  |
| 6 | `melbourne-st-kilda-beach` | beach | St Kilda Pier | WP 650 m, WD 665 m | 1.0 km | OK | Compound; pier point 650 m from the beach pin. |
| 7 | `jerusalem-old-city` | neighborhood | Old City of Jerusalem | WP 210 m, WD 210 m | 1.0 km | OK |  |
| 8 | `melbourne-eureka-skydeck` | viewpoint | Eureka Tower | WP 40 m, WD 40 m | 400 m | OK |  |
| 9 | `fez-al-attarine-madrasa` | landmark | Al-Attarine Madrasa | WP 25 m, WD 20 m | 400 m | OK |  |
| 10 | `rio-de-janeiro-confeitaria-colombo` | food | Q18479573 (Wikidata, for 'Confeitaria Colombo') | WD 165 m | 400 m | OK |  |
| 11 | `buenos-aires-plaza-de-mayo` | landmark | Plaza de Mayo | WP 70 m, WD 70 m | 1.0 km | OK |  |
| 12 | `vancouver-queen-elizabeth-park` | nature | Queen Elizabeth Park, British Columbia | WP 180 m, WD 180 m | 3.0 km | OK |  |
| 13 | `vancouver-granville-island-public-market` | market | Granville Island | WP 205 m, WD 135 m | 3.0 km | **FP** | FP: broader area. 'Granville Island' is the whole peninsula and shopping district; the sight is one market building. Listed in rejections.json, downgraded. |
| 14 | `rio-de-janeiro-jardim-botanico` | nature | Jardim Botânico, Rio de Janeiro | WP 500 m, WD 500 m | 1.0 km | **FP** | FP: wrong page. 'Jardim Botânico, Rio de Janeiro' is the neighbourhood named after the garden (Wikidata: neighbourhood). Listed in rejections.json, downgraded. |
| 15 | `rio-de-janeiro-santa-teresa` | neighborhood | Santa Teresa, Rio de Janeiro | WP 500 m, WD 500 m | 1.0 km | OK |  |
| 16 | `rio-de-janeiro-ipanema-beach` | beach | Ipanema | WP 380 m, WD 360 m | 1.0 km | OK | Wikidata item is both beach and neighbourhood. |
| 17 | `miami-bill-baggs-cape-florida` | beach | Bill Baggs Cape Florida State Park | WP 5 m, WD 5 m | 1.0 km | OK |  |
| 18 | `havana-plaza-de-la-revolucion` | landmark | Plaza de la Revolución | WP 50 m, WD 205 m | 3.0 km | OK | Wikipedia article is the square (51 m); its Wikidata item is the municipality, which gave it 3 km. |
| 19 | `busan-dongbaekseom` | nature | Dongbaekseom | WP 0 m, WD 5 m | 3.0 km | OK |  |
| 20 | `mumbai-haji-ali-dargah` | temple | Haji Ali Dargah | WP 0 m, WD 305 m | 400 m | OK | Wikipedia's point (72.81, 2 decimals) is the file point itself; Wikidata's fine point is 305 m away, inside 400 m. |
| 21 | `siem-reap-banteay-kdei` | temple | Banteay Kdei | WP 20 m, WD 30 m | 400 m | OK |  |
| 22 | `hanoi-museum-of-ethnology` | museum | Vietnam Museum of Ethnology | WP 0 m, WD 30 m (coarse) | 400 m | OK |  |
| 23 | `kathmandu-kopan-monastery` | temple | Kopan Monastery | WP 115 m, WD 115 m | 400 m | OK |  |
| 24 | `siem-reap-ta-prohm` | temple | Ta Prohm | WP 15 m, WD 15 m | 400 m | OK |  |
| 25 | `hanoi-temple-of-literature` | temple | Temple of Literature, Hanoi | WP 60 m, WD 60 m | 400 m | OK |  |
| 26 | `jaipur-city-palace` | museum | City Palace, Jaipur | WP 15 m, WD 35 m | 400 m | OK |  |
| 27 | `jaipur-jal-mahal` | landmark | Jal Mahal | WP 25 m, WD 20 m | 3.0 km | OK |  |
| 28 | `budapest-house-of-terror` | museum | House of Terror | WP 0 m, WD 10 m | 400 m | OK |  |
| 29 | `copenhagen-frederiksberg-gardens` | nature | Frederiksberg Gardens | WP 55 m, WD 35 m | 1.0 km | OK |  |
| 30 | `istanbul-balat-fener` | neighborhood | Fener | WP 250 m, WD 250 m | 1.0 km | OK |  |
| 31 | `istanbul-istiklal-avenue` | neighborhood | İstiklal Avenue | WP 75 m, WD 75 m | 1.0 km | OK |  |
| 32 | `istanbul-dolmabahce-palace` | museum | Dolmabahçe Palace | WP 100 m, WD 100 m | 400 m | OK |  |
| 33 | `santorini-ancient-thera` | landmark | Ancient Thera | WP 110 m, WD 30 m | 400 m | OK |  |
| 34 | `copenhagen-glyptotek` | museum | Ny Carlsberg Glyptotek | WP 35 m, WD 35 m | 400 m | OK |  |
| 35 | `venice-doges-palace` | museum | Doge's Palace | WP 25 m, WD 15 m | 400 m | OK |  |
| 36 | `munich-neuschwanstein` | landmark | Neuschwanstein Castle | WP 30 m, WD 30 m | 400 m | OK |  |
| 37 | `edinburgh-botanic-garden` | nature | Royal Botanic Garden Edinburgh | WP 50 m, WD 50 m | 1.0 km | OK |  |
| 38 | `edinburgh-castle` | landmark | Edinburgh Castle | WP 60 m, WD 55 m | 400 m | OK |  |
| 39 | `venice-piazza-san-marco` | landmark | Piazza San Marco | WP 70 m, WD 65 m | 1.0 km | OK |  |
| 40 | `munich-nymphenburg` | landmark | Nymphenburg Palace | WP 25 m, WD 25 m | 1.0 km | OK |  |

## Estimates

- First run, stratified: 261 × 3/60 + 4 (alias census) + 0 (corrections) ≈ 17.05 of 313 = 5.4%.
  The exact 95% interval for the number of FPs among the 261 given 3 of 60 sampled is 4–33, so the
  rate is 2.6–11.8% of the 313. The 40-sight fresh sample (2 FPs) agrees.
- After the fix: of the 198 surviving non-alias confirmations not in the first sample, 40 were read
  and 2 were wrong (5%; 95% interval for the 198: 2–31). Removing those 2 leaves an expected 7.9
  FPs among the 158 unread, 2.6% of the 301 verified records of this pass (0–9.6%). Aliases and the
  sampled records are fully read, so they add none.
- The residual is concentrated where the audit found the errors: pages for a larger place. The
  targeted read of all 19 unaudited survivors of that kind found none, so the true residual is
  likely at the low end.

## Not done

- No coordinates were moved and nothing was upgraded. Mission Bay Beach, Queenstown Hill Time Walk,
  Taejongdae (coarse sources), Haji Ali Dargah (the file point is Wikipedia's 2-decimal point; it
  stays confirmed because Wikidata's fine point is 305 m away) and Ulun Danu Beratan (Wikipedia and
  Wikidata 510 m apart) would benefit from an OpenStreetMap check.
- The audit did not re-check the 485 sights verified before this pass.
- Rail times remain unverified estimates.

## Gate (on `review/data-verify` after merging `main`)

| Check | Result |
|---|---|
| `npm test` | engine 95/95, view 98/98, scripts 29/29 (24 matcher tests, 7 new) + 5/5 |
| `npm run validate:data` | OK, 66 destinations, 888 sights |
| `node scripts/verification-status.mjs --strict` | exit 0, 786 / 888, 20 corrected |
| `npm run examples` | EXAMPLES OK (built from a `/tmp` copy; esbuild hangs under `~/Documents` on this machine) |
| `npm run typecheck`, `npm run smoke` | exit 0, SMOKE OK (same `/tmp` copy) |

Counts updated to 786 in `backend/src/engine/provenance.ts` (checked by `provenance.test.ts`),
README, backend README, `docs/EXAMPLES.md`, `scripts/web-demo-check.mjs`, CHANGELOG and STATUS.
The hosted web demo shows the count it was built with until it is rebuilt.
