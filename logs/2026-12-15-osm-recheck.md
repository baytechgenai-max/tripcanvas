# OpenStreetMap as a second source, and a re-check of the older records — 2026-12-15

Branch `data/recheck-osm` (from `main` at 786 of 888 verified). Scope: `data/verification/`,
`scripts/verify*`, the verified count wherever it is quoted. No coordinate in
`data/destinations/` changed. Rail times were not touched.

## Result

| | |
|---|---|
| Verified sights | **826 of 888 (93%)**, was 786 |
| OpenStreetMap pass, 102 open sights | 41 confirmed, 8 named but outside tolerance or GCJ-02, 53 no OSM object of a fitting kind |
| Self-check of the OSM confirmations | seeded sample of 20 re-read from the OSM editing API: **0 wrong** |
| Re-check of the 485 records verified before 12-15 | 369 agree with the audited matcher, 116 disagree; all 116 looked up by hand |
| Of the 116 | 114 supported by Wikipedia, Wikidata or OSM within tolerance; 1 re-sourced; **1 downgraded** |
| Corrections | 20 (unchanged); nothing moved, nothing upgraded from memory |

## 1. Re-check of the 485 older records

The 485 records written before 2026-12-14 (456 + 11 confirmed, 16 + 2 corrected, from the
12-03 and 12-05 sessions) had never been audited. They cite a mix of sources: Wikipedia, Wikidata,
latlong.net, mapcarta, aroundus, Sygic, beachatlas and a few operator pages.

**Method.** `node scripts/verify-wikidata.mjs --recheck --report out.json` runs the audited matcher
(`scripts/verify/match.mjs`, unchanged) over those sights, read-only (`--recheck` refuses
`--write`). The sight's name, "Name (City)", any alias and the cited Wikipedia title are looked up
50 to a request through the action API (the REST endpoint rate-limited a long run to about one
response per 20 s); then, only where that settles nothing, one full-text search and one geosearch
per sight, 4 s apart, honouring `Retry-After`. Cache first (`$TMPDIR/tripcanvas-verify-cache`,
1,139 → 1,530 responses). A row disagrees when the matcher does not confirm the sight, or
confirms it from a different Wikipedia page than the one the record cites.

**116 disagreements**: no page names the sight under the matcher's rules (93; mostly a kind word
the title lacks, "Gyeongbokgung Palace" vs "Gyeongbokgung", or a citation the matcher cannot read,
`en.wikipedia.com`), outside the tolerance (12; mostly compound sights where the matcher took the
other part, "Colosseum and Roman Forum"), coarse source point (4), a far namesake (3: Land's End
in England, Jakarta's Merdeka Square, Kandy's Temple of the Tooth) and a different page (4).

**Each was decided by hand, never by the matcher.** For every one I looked at the cited page
(Wikipedia action API and Wikidata `wbgetentities`, P625 with its precision), OpenStreetMap
(`node scripts/verify-osm.mjs --recheck --ids ...`, plus targeted Nominatim searches and reverse
lookups of the file point, 1 request/s) and, where the record cites a page with coordinates in it
(beachatlas), that page with `curl`. A record stays when a source puts the sight within the
dataset's tolerance (400 m single site, 1 km area, 3 km large area) or the file point is shown to
be inside the place (a point-in-polygon test on the OSM outline for Ayutthaya). It is downgraded
only when the sources say the point is wrong or the cited source does not support it and nothing
else does.

- **Downgraded: `cape-town-groot-constantia`.** Wikipedia/Wikidata (Q2487774) give -34.0311,
  18.4189, 670 m from the file point; OSM's winery node 12537802201 and farm node 6566067676 give
  -34.0304, 18.4176 and -34.0309, 18.4184, 690–715 m. The sources agree with each other and are
  all outside the 400 m tolerance. In OSM the file point is a car park beside a Groot Constantia
  Road service way among vineyards, perhaps at the edge of the estate. The record cited a trail-run
  event page, which does not place the estate. Now unconfirmed, not moved: a person should pick the
  visitor point.
- **Re-sourced: `kuala-lumpur-little-india-brickfields`.** The cited article "Brickfields, Kuala
  Lumpur" gives 3.0578, 101.7505, 10.8 km from the file point, so it supports nothing. OSM relation
  14402570 "Brickfields" (also "Little India") gives 3.1289, 101.6846, 65 m away. The record now
  cites the OSM relation, with the old source kept in its note.
- The other 114 stay as they are. The table below says what supported each.

Kept but worth a person's look: `havana-habana-vieja` (Wikipedia's label point is 1.0 km away; the
pin is at Plaza de Armas inside the district), `reykjavik-reykjadalur-hot-river` (the pin is the
trailhead at Hveragerði, 2.8 km below the hot river; the old note says so),
`ho-chi-minh-city-central-post-office` (the file point is Wikipedia's 2-decimal figure; OSM's
building is 5 m from it, so it stands).


## 2. OpenStreetMap as a second source for the 102 open sights

Decision record: `key_decisions/2026-12-15-openstreetmap-source.md`.

**Client.** `scripts/verify-osm.mjs` searches Nominatim
(`/search?format=jsonv2&namedetails=1&extratags=1&addressdetails=1&limit=10`) for "Name, City",
then for each part of a bracketed name ("Galta Ji, Jaipur", "Monkey Temple, Jaipur"), at most three
searches per sight, stopping at the first confirmation. One request at a time, at least 1.1 s
apart, a generic descriptive User-Agent (`TripCanvas-data-verifier/0.1 (...)`, no names or
emails), back-off on 429/5xx (one 503, waited 30 s), every response cached in
`$TMPDIR/tripcanvas-osm-cache`. The pass made 117 searches, the re-check of older records 152 more and the hand checks about 50
searches and reverse lookups, all sequential.

**Rules** (`scripts/verify/osm-match.mjs`, pure functions):

1. One of the object's names (name, name:en, int_name, official_name, alt_name) names the sight
   under the Wikipedia pass's `namesMatch` (word overlap, kind words, extra distinctive words).
2. Its OSM kind fits the category: a table per category (a beach is `natural=beach` or a
   boardwalk, a market `amenity=marketplace`, a shop or a market street, a temple a place of
   worship or a historic building...). Bus stops, stations, car parks, ferry terminals, offices,
   hotels and information boards never count.
3. Not the city itself, and not a suburb or town standing in for a sight in it (the audit's
   `settlementStandIn`, fed the OSM place type), so "Palermo" is not "Palermo Soho".
4. Within 90 km of the city centre.
5. Within the same tolerance classes as the Wikipedia pass; the OSM kind sets the class only when
   the object is the sight itself. Mainland China points shifted east like GCJ-02 are flagged.
6. OSM objects a person found are not the sight go in `scripts/verify/rejections.json` under `osm`.

A confirmed record cites `https://www.openstreetmap.org/<type>/<id>` and the HK date of the
response, names the object, its tags and point, and ends "Data (c) OpenStreetMap contributors,
ODbL". An unconfirmed record keeps its Wikipedia note and gets the OSM finding appended.

**Reviewed before writing.** The first run confirmed 40. Reading all of them, one was wrong in
spirit: Venice's "Gondola Ride" matched an untagged attraction node called "Gondola Ride" 370 m
away; an activity done across the city cannot be placed by one node, so the node is rejected in
`rejections.json`. The kind table then gained three entries after reading what it turned down:
`water=lake` for nature (Lake Hayes), a boardwalk for beaches, and a road for a food street
(Ponsonby Road). It stayed strict elsewhere: adding `tourism=attraction` for markets would have
let "Prianka Ubud art market", a different object with an extra word in its name, confirm Ubud
Art Market. Final: 41 confirmed.

**Tests.** `scripts/test/verify-osm.test.mjs`, 9 tests, no network, replaying 15 recorded
Nominatim responses (`scripts/test/fixtures/osm-evidence.json`): a confirmation cites the object
and the date and no record is written without a date; alternative names; wrong kinds (a booking
office, a service road "to Jaigarh Fort", a bay for a beach, a name with an extra word, an admin
area for a garden); a barrio standing in for its corner; the class following the object only when
it is the sight; GCJ-02; the Venice rejection; a far namesake; the query list.

### The 41 OSM confirmations

| Sight | OSM object | Kind | Distance | Class |
|---|---|---|---|---|
| `melbourne-hosier-lane` | [way/13858293](https://www.openstreetmap.org/way/13858293) 'Hosier Lane' | highway=service | 25 m | 1.0 km |
| `auckland-fish-market` | [way/1485551949](https://www.openstreetmap.org/way/1485551949) 'Auckland Fish Market' | amenity=marketplace | 265 m | 1.0 km |
| `auckland-one-tree-hill` | [node/60667158](https://www.openstreetmap.org/node/60667158) 'Maungakiekie / One Tree Hill' | natural=peak | 120 m | 3.0 km |
| `auckland-mission-bay` | [way/25468875](https://www.openstreetmap.org/way/25468875) 'Mission Bay Beach' | natural=beach | 210 m | 1.0 km |
| `auckland-ponsonby-road` | [way/1183559180](https://www.openstreetmap.org/way/1183559180) 'Ponsonby Road' | highway=secondary | 195 m | 1.0 km |
| `dubai-kite-beach` | [way/89658654](https://www.openstreetmap.org/way/89658654) 'كايت بيتش' (also named 'Kite Beach') | natural=beach | 85 m | 1.0 km |
| `petra-royal-tombs` | [way/115515462](https://www.openstreetmap.org/way/115515462) 'Royal Tombs' | historic=tomb | 290 m | 400 m |
| `petra-museum` | [way/156571190](https://www.openstreetmap.org/way/156571190) 'Petra Museum' | tourism=museum | 80 m | 400 m |
| `queenstown-skyline-gondola` | [way/30471443](https://www.openstreetmap.org/way/30471443) 'Skyline Gondola' | aerialway=gondola | 275 m | 400 m |
| `queenstown-lake-hayes` | [way/8109260](https://www.openstreetmap.org/way/8109260) 'Waiwhakaata / Lake Hayes' | water=lake | 110 m | 3.0 km |
| `queenstown-kiwi-park` | [way/248085277](https://www.openstreetmap.org/way/248085277) 'Kiwi Birdlife Park' | tourism=zoo | 255 m | 1.0 km |
| `havana-museo-de-la-revolucion` | [way/23872614](https://www.openstreetmap.org/way/23872614) 'Museo de la Revolución' | tourism=museum | 35 m | 400 m |
| `mexico-city-mercado-de-coyoacan` | [way/96972452](https://www.openstreetmap.org/way/96972452) 'Mercado de Coyoacán' | amenity=marketplace | 95 m | 1.0 km |
| `vancouver-english-bay-beach` | [way/86340299](https://www.openstreetmap.org/way/86340299) 'English Bay Beach' | natural=beach | 40 m | 1.0 km |
| `cusco-san-pedro-market` | [way/66325451](https://www.openstreetmap.org/way/66325451) 'Mercado de San Pedro' | amenity=marketplace | 65 m | 1.0 km |
| `cusco-san-blas` | [node/900137962](https://www.openstreetmap.org/node/900137962) 'San Blas' | place=neighbourhood | 35 m | 1.0 km |
| `cusco-museo-inka` | [node/965131815](https://www.openstreetmap.org/node/965131815) 'Museo Inka' | tourism=museum | 20 m | 400 m |
| `cusco-centro-de-textiles-tradicionales` | [way/530179415](https://www.openstreetmap.org/way/530179415) 'Centro de textiles tradicionales del Cusco' | tourism=museum | 125 m | 400 m |
| `buenos-aires-palermo-soho` | [node/4308292130](https://www.openstreetmap.org/node/4308292130) 'Palermo Soho' | place=neighbourhood | 230 m | 1.0 km |
| `cartagena-getsemani` | [relation/19139197](https://www.openstreetmap.org/relation/19139197) 'Getsemaní' | boundary=administrative | 90 m | 1.0 km |
| `taipei-elephant-mountain` | [node/274937904](https://www.openstreetmap.org/node/274937904) '象山' (also named 'Elephant Mountain') | natural=peak | 485 m | 1.0 km |
| `hong-kong-tsim-sha-tsui-promenade` | [way/605420842](https://www.openstreetmap.org/way/605420842) '尖沙咀海濱花園 Tsim Sha Tsui Promenade' | leisure=garden | 430 m | 1.0 km |
| `mumbai-juhu-beach` | [way/151253238](https://www.openstreetmap.org/way/151253238) 'Juhu Beach' | natural=beach | 660 m | 1.0 km |
| `bali-tegallalang-rice-terraces` | [way/123203251](https://www.openstreetmap.org/way/123203251) 'Tegallalang Rice Terraces' | tourism=attraction | 265 m | 1.0 km |
| `bali-seminyak-beach` | [relation/17822273](https://www.openstreetmap.org/relation/17822273) 'Pantai Seminyak' (also named 'Seminyak Beach') | natural=beach | 795 m | 1.0 km |
| `bali-campuhan-ridge-walk` | [way/827349577](https://www.openstreetmap.org/way/827349577) 'Campuhan Ridge Walk' | highway=path | 535 m | 1.0 km |
| `hanoi-old-quarter` | [node/11090978626](https://www.openstreetmap.org/node/11090978626) 'Khu phố cổ' (also named 'Old Quarter') | place=quarter | 145 m | 1.0 km |
| `hanoi-water-puppet-theatre` | [way/1190941789](https://www.openstreetmap.org/way/1190941789) 'Nhà hát Múa rối nước Thăng Long' (also named 'Thang Long Water Puppet Theatre') | amenity=theatre | 5 m | 400 m |
| `hanoi-imperial-citadel` | [way/1582902152](https://www.openstreetmap.org/way/1582902152) 'Hoàng thành Thăng Long' (also named 'Imperial Citadel of Thang Long') | historic=castle | 120 m | 400 m |
| `siem-reap-pub-street` | [node/4279278591](https://www.openstreetmap.org/node/4279278591) 'Pub Street' | tourism=attraction | 20 m | 1.0 km |
| `jaipur-galta-ji` | [node/566816025](https://www.openstreetmap.org/node/566816025) 'Galtaji' (also named 'Monkey Temple') | amenity=place_of_worship | 80 m | 400 m |
| `athens-central-market` | [way/152257802](https://www.openstreetmap.org/way/152257802) 'Βαρβάκειος Αγορά' (also named 'Varvakios Market') | amenity=marketplace | 75 m | 1.0 km |
| `santorini-kamari-beach` | [relation/453972](https://www.openstreetmap.org/relation/453972) 'Kamari Beach' | natural=beach | 275 m | 1.0 km |
| `santorini-prehistoric-thera-museum` | [way/142786287](https://www.openstreetmap.org/way/142786287) 'Μουσείο Προϊστορικής Θήρας' (also named 'Museum of Prehistoric Thera') | tourism=museum | 110 m | 400 m |
| `dubrovnik-buza-bar` | [node/897464872](https://www.openstreetmap.org/node/897464872) 'Buža Bar' | amenity=bar | 70 m | 400 m |
| `dubrovnik-gruz-market` | [node/5009847696](https://www.openstreetmap.org/node/5009847696) 'Placa Gruž' (also named 'Gruž Market') | amenity=marketplace | 305 m | 1.0 km |
| `copenhagen-torvehallerne` | [way/77037963](https://www.openstreetmap.org/way/77037963) 'Torvehallerne' | amenity=marketplace | 10 m | 1.0 km |
| `seville-mercado-triana` | [way/696646033](https://www.openstreetmap.org/way/696646033) 'Mercado de Triana' | amenity=marketplace | 30 m | 1.0 km |
| `seville-rinconcillo` | [node/747665815](https://www.openstreetmap.org/node/747665815) 'El Rinconcillo' | amenity=restaurant | 285 m | 400 m |
| `venice-rialto-market` | [way/233887039](https://www.openstreetmap.org/way/233887039) 'Mercato di Rialto' (also named 'Rialto Market') | amenity=marketplace | 10 m | 1.0 km |
| `edinburgh-victoria-street` | [way/416314343](https://www.openstreetmap.org/way/416314343) 'Victoria Street' | highway=pedestrian | 70 m | 1.0 km |

Still open after OSM: 8 where OSM names the sight but puts it outside the tolerance or shows a
GCJ-02 shift (Waiheke Island 6.4 km to the island centroid, Gibbston Valley Wines 3.5 km, Onsen Hot
Pools 615 m, Coconut Grove 2.3 km, a Dragon's Back mountain-bike trail 1.0 km, Lamma Island 4.4 km,
Miami Beach Boardwalk 1.6 km, Nanjing Road 495 m west), and 53 with no OSM object of a fitting
kind. None was moved.

## 3. Self-check of the new OSM confirmations

A seeded sample (mulberry32, seed 20261215, Fisher–Yates over the 41 sorted ids, first 20) was
re-verified by hand from the raw source: each object fetched from the OSM editing API
(`api.openstreetmap.org/api/0.6/<type>/<id>[/full].json`, not Nominatim), its tags read, and the
file point measured against every node of its geometry.

| Sight | Object, tags | File point vs geometry | Verdict |
|---|---|---|---|
| auckland-fish-market | way 1485551949, amenity=marketplace, Auckland Fish Market, wikidata Q122962032 | 215 m from the nearest node, 262 m from the centre | right (market, 1 km; also under 400 m) |
| auckland-mission-bay | way 25468875, natural=beach, Mission Bay Beach | 189 m from the beach edge | right |
| auckland-one-tree-hill | node 60667158, natural=peak, Maungakiekie / One Tree Hill | 119 m | right |
| auckland-ponsonby-road | way 1183559180, highway=secondary, Ponsonby Road | 161 m from this segment | right (street) |
| buenos-aires-palermo-soho | node 4308292130, place=neighbourhood, Palermo Soho | 231 m | right |
| cartagena-getsemani | relation 19139197, admin_level 10, Getsemaní | 91 m from the centre, inside the outline | right |
| copenhagen-torvehallerne | way 77037963, amenity=marketplace | 20 m | right |
| cusco-centro-de-textiles-tradicionales | way 530179415, tourism=museum | 119 m from the building | right (single site, 400 m) |
| dubrovnik-buza-bar | node 897464872, amenity=bar, Buža Bar | 72 m | right |
| dubrovnik-gruz-market | node 5009847696, amenity=marketplace, Placa Gruž (alt Gruž Market) | 306 m | right (market, 1 km) |
| hanoi-old-quarter | node 11090978626, place=quarter, Khu phố cổ (en Old Quarter) | 147 m | right |
| havana-museo-de-la-revolucion | way 23872614, tourism=museum, wikidata Q1781364 | 9 m from the building | right |
| hong-kong-tsim-sha-tsui-promenade | way 605420842, leisure=garden, Tsim Sha Tsui Promenade | 117 m from the outline | right (promenade, 1 km) |
| mumbai-juhu-beach | way 151253238, natural=beach, Juhu Beach | 54 m from the beach | right |
| petra-royal-tombs | way 115515462, historic=tomb, Royal Tombs | 133 m from the nearest node | right (400 m) |
| queenstown-skyline-gondola | way 30471443, aerialway=gondola, Skyline Gondola | 5 m from the base station | right |
| santorini-kamari-beach | relation 453972, natural=beach, wikidata Q25167276 | 43 m | right |
| seville-mercado-triana | way 696646033, amenity=marketplace, wikidata Q5637661 | 11 m | right |
| taipei-elephant-mountain | node 274937904, natural=peak, 象山 (en Elephant Mountain) | 485 m from the summit; the pin is the trailhead | right (mountain, 1 km) |
| vancouver-english-bay-beach | way 86340299, natural=beach, wikidata Q1342795 | 49 m | right |

**Error count: 0 of 20** (95% upper bound about 15% by the rule of three on 20). Close
calls, all inside their tolerance: the textile centre and the Royal Tombs pins are 120–130 m off
the mapped building, Gruž market 300 m off its node. Every sampled object carries the name, the
kind and the city the record says.

## Gate

| Check | Result |
|---|---|
| `npm test` | engine 95/95, view 98/98, scripts 38/38 (9 new OSM tests), worker 5/5 |
| `npm run validate:data` | OK, 66 destinations, 888 sights |
| `node scripts/verification-status.mjs --strict` | exit 0, 826 / 888 (93%), 20 corrected |
| `npm run examples` | EXAMPLES OK (built from a `/tmp` copy of the worktree: esbuild hangs under `~/Documents` here) |
| `npm run typecheck -w backend` | exit 0 |

Counts updated to 826 in `backend/src/engine/provenance.ts` (checked by `provenance.test.ts`),
README (both places), `backend/README.md`, `docs/EXAMPLES.md`, `scripts/web-demo-check.mjs`,
CHANGELOG and STATUS. The hosted web demo shows the count it was built with until it is rebuilt
and redeployed (not done here).

## Left for later

- 62 sights unconfirmed, each with its reason. Most need a person who knows the city; a few could
  take a reviewed OSM alias (local names such as "Plaža Banje", "Pantai Sanur") the way
  `aliases.json` does for Wikipedia.
- Groot Constantia needs a person to choose the visitor point (homestead or the file's car park).
- `verify-osm.mjs` has no alias file yet; add one only with the same review as Wikipedia aliases.

## Re-check: the 116 disagreements and what decided each

| Sight | Matcher | What I checked | Decision |
|---|---|---|---|
| `melbourne-lygon-street` | no page names it | OSM way 190863997 Lygon Street 355 m (street, 1 km); cited address geocode 60 m | kept |
| `cape-town-cape-point` | outside tolerance | Wikipedia 'Cape Point' 66 m (the matcher took the Cape of Good Hope part, 2.0 km); OSM Cape Point Lighthouse 17 m | kept |
| `cape-town-old-biscuit-mill` | no page names it | OSM way 1010789594 Old Biscuit Mill (landuse=retail) 12 m | kept |
| `cape-town-camps-bay-beach` | no page names it | OSM way 5087973 Camps Bay Beach (natural=beach) 25 m; the matcher's page was the coarse suburb point | kept |
| `cape-town-groot-constantia` | outside tolerance | Wikipedia/Wikidata 670 m and OSM winery and farm nodes 690-715 m, agreeing with each other; the cited source is a trail-run event page; file point is a car park among vineyards | **downgraded** |
| `marrakech-medina-souks` | no page names it | OSM way 47205589 Souk Semmarine 175 m | kept |
| `marrakech-le-jardin-secret` | no page names it | OSM way 448190360 Le Jardin Secret 80 m | kept |
| `marrakech-maison-de-la-photographie` | no page names it | OSM node 4838054203 (tourism=gallery) 155 m | kept |
| `marrakech-ourika-valley` | outside tolerance | compound sight: Wikipedia 'Sti Fadma' (redirect from Setti Fatma) 31 m, Wikidata 26 m; the valley centroid is 15 km off | kept |
| `cairo-saqqara` | no page names it | Wikipedia 'Pyramid of Djoser' 29 m, 'Saqqara' 24 m | kept |
| `zanzibar-nungwi-beach` | no page names it | cited beachatlas page states -5.7238, 39.2951, 455 m (beach, 1 km) | kept |
| `zanzibar-jozani-forest` | no page names it | Wikipedia 'Jozani Chwaka Bay National Park' about 475 m (park, 3 km); OSM Jozani Forest (natural=wood) 2.5 km | kept |
| `zanzibar-prison-island` | no page names it | Wikipedia 'Changuu' 35 m; OSM islet 75 m | kept |
| `zanzibar-slave-market-cathedral` | no page names it | Wikipedia 'Christ Church Cathedral, Zanzibar' about 120 m | kept |
| `zanzibar-paje-beach` | no page names it | Wikipedia/Wikidata 'Paje, Zanzibar' 60 m (village on the beach, 1 km) | kept |
| `zanzibar-kizimbani-spice-farms` | no page names it | Wikidata Kizimbani 280 m (the article's own point is off-island, as the old note says); old note cites the OSM farm polygon | kept |
| `zanzibar-kendwa-beach` | no page names it | cited beachatlas page states -5.7540, 39.2869, about 305 m; Wikipedia 'Kendwa' 55 m | kept |
| `zanzibar-old-fort` | no page names it | Wikipedia 'Old Fort of Zanzibar' 108 m (cited as en.wikipedia.com, so the matcher never looked it up) | kept |
| `zanzibar-jambiani-beach` | no page names it | cited beachatlas page states -6.3208, 39.5486, about 145 m | kept |
| `zanzibar-mnarani-turtle-pond` | no page names it | OSM node 8420172817 'Mnarani Marine Turtles Conservation Pond' 135 m (the node the old note cites) | kept |
| `dubai-al-fahidi` | no page names it | OSM way 542042595 Al Fahidi Historical Neighbourhood (tourism=attraction) 65 m | kept |
| `chicago-architecture-river-cruise` | no page names it | OSM Chicago's First Lady ferry nodes at 112 E Lower Wacker 104-115 m | kept |
| `chicago-lou-malnatis` | no page names it | OSM way 210671706 Lou Malnati's at 439 N Wells St 26 m | kept |
| `miami-wynwood-walls` | no page names it | OSM way 311836305 Wynwood Walls 15 m | kept |
| `havana-habana-vieja` | no page names it | Wikipedia 'Old Havana' label point 1.0 km; the pin is at Plaza de Armas inside the district, as the old note says; kept | kept |
| `havana-callejon-de-hamel` | no page names it | OSM node 3375130434 Callejón de Hamel 135 m | kept |
| `new-york-9-11-memorial-and-museum` | different page | same article (the cited title redirects to the page the matcher found), 26 m | kept |
| `san-francisco-ferry-building-marketplace` | no page names it | OSM way 558731934 San Francisco Ferry Building 21 m | kept |
| `san-francisco-mission-district` | source point coarse | Wikipedia/Wikidata point (to 2 decimals) 457 m; OSM reverse lookup puts the pin on Folsom Street in the Mission | kept |
| `san-francisco-lands-end` | namesake far away | OSM way 250220741 Lands End Trail 110 m (the matcher's page was Land's End, England) | kept |
| `mexico-city-xochimilco` | no page names it | OSM: pin in central Xochimilco, 346 m from Embarcadero Belem and 420 m from Embarcadero San Cristobal | kept |
| `tokyo-yanaka` | no page names it | OSM way 737745076 Yanaka Ginza 44 m | kept |
| `tokyo-kamakura-great-buddha` | no page names it | OSM way 606025831 Kotoku-in 23 m | kept |
| `tokyo-ameyoko` | no page names it | OSM node 4496960001 Ameya Yokocho (amenity=marketplace) 53 m | kept |
| `kyoto-arashiyama-bamboo-grove` | no page names it | OSM relation 17656638 Arashiyama Bamboo Grove 30 m | kept |
| `kyoto-gion` | no page names it | OSM relation 9541222 Gion (boundary=historic) 320 m | kept |
| `kyoto-philosophers-path` | no page names it | OSM way 196173122 Philosopher's Walk 181 m | kept |
| `osaka-kuromon-market` | no page names it | OSM way 172887224 Kuromon-Ichiba Market 35 m | kept |
| `osaka-shinsekai` | no page names it | OSM way 254319878 Tsutenkaku 4 m | kept |
| `osaka-minoo-park` | no page names it | OSM node 962963605 Minoh Waterfall 40 m (the node the old note cites) | kept |
| `osaka-museum-of-housing-and-living` | no page names it | OSM node 4419665990 20 m | kept |
| `osaka-namba-yasaka-shrine` | no page names it | OSM way 637023828 15 m | kept |
| `seoul-gyeongbokgung` | no page names it | Wikipedia 'Gyeongbokgung' 36 m; OSM relation 5501517 35 m | kept |
| `seoul-bukchon-hanok-village` | source point coarse | Wikipedia 51 m (an arc-minute point, so the matcher calls it coarse); neighbourhood, 1 km | kept |
| `seoul-n-seoul-tower` | no page names it | Wikipedia 'Namsan Seoul Tower' 7 m | kept |
| `seoul-myeongdong` | no page names it | Wikipedia 'Myeong-dong' 89 m | kept |
| `seoul-changdeokgung` | no page names it | OSM palace polygon 338 m from its centre; the pin is in the grounds, as the old note says | kept |
| `seoul-cheonggyecheon` | outside tolerance | OSM Cheonggye Plaza (the stream's start) 7 m; the Wikipedia point is 2.5 km along the 10.9 km stream | kept |
| `seoul-bongeunsa` | no page names it | OSM way 74010857 55 m | kept |
| `taipei-yongkang-street` | no page names it | OSM way 28473513 Yongkang Street 60 m | kept |
| `taipei-beitou-hot-springs` | no page names it | OSM way 256190307 Beitou Hot Spring Museum 23 m | kept |
| `taipei-dihua-street` | outside tolerance | OSM relation 7362354 Dihua Street shopping area 101 m; the Wikipedia point is the street's north end | kept |
| `taipei-maokong-gondola` | no page names it | OSM way 207691612 Maokong gondola Maokong station 71 m | kept |
| `hong-kong-star-ferry` | no page names it | Wikipedia 'Star Ferry Public Transport Interchange' 61 m | kept |
| `hong-kong-temple-street-night-market` | no page names it | Wikipedia 68 m; OSM marketplace 15 m | kept |
| `hong-kong-mid-levels-escalator-soho` | outside tolerance | Wikipedia 'Central-Mid-Levels escalator' 8 m (its bottom end); the matcher's page was the Mid-Levels district | kept |
| `hong-kong-chi-lin-nunnery-nan-lian-garden` | different page | compound sight: Wikipedia 'Chi Lin Nunnery' 67 m (cited), 'Nan Lian Garden' 125 m | kept |
| `hong-kong-ladies-market` | no page names it | OSM way 880780511 Ladies Market 105 m | kept |
| `shanghai-tower` | no page names it | OSM way 165792123 Shanghai Tower 29 m (corrected record) | kept |
| `shanghai-zhujiajiao` | no page names it | Wikipedia 'Zhujiajiao' 3 m (corrected record) | kept |
| `beijing-houhai-hutongs` | no page names it | Wikipedia 'Houhai' 2 m (corrected record) | kept |
| `beijing-quanjude-qianmen` | no page names it | OSM node 4301877989 Quanjude, 30 Qianmen Street, 10 m (corrected record) | kept |
| `beijing-lama-temple` | no page names it | OSM way 24825312 Yonghe Temple 145 m (corrected record) | kept |
| `kuala-lumpur-merdeka-square` | namesake far away | Wikipedia 'Independence Square (Kuala Lumpur)' 5 m (the matcher's page was Jakarta's Merdeka Square) | kept |
| `kuala-lumpur-tower` | no page names it | Wikidata Q745016 6 m | kept |
| `kuala-lumpur-jalan-alor` | no page names it | OSM way 730058972 Jalan Alor 5 m | kept |
| `kuala-lumpur-national-mosque` | no page names it | Wikipedia 'National Mosque of Malaysia' 6 m | kept |
| `kuala-lumpur-little-india-brickfields` | no page names it | the cited article's point is 10.8 km away; OSM relation 14402570 Brickfields (also Little India) 65 m | **re-sourced** |
| `ho-chi-minh-city-central-post-office` | source point coarse | OSM way 39514793 Saigon Central Post Office 5 m (Wikipedia's point is only to 2 decimals) | kept |
| `bangkok-ayutthaya` | outside tolerance | pin inside OSM way 79265090, the Ayutthaya Historical Park polygon (point-in-polygon test); Wikidata 1.3 km | kept |
| `bangkok-pak-khlong-talat` | no page names it | Wikipedia 'Pak Khlong Talat' 90 m | kept |
| `chiang-mai-sunday-walking-street` | no page names it | OSM: Ratchadamnoen Road Soi 4 262 m; old note cites two sources within 60 m | kept |
| `chiang-mai-doi-inthanon` | different page | Wikipedia 'Doi Inthanon National Park' 470 m (park, 3 km); cited mountain page gives the summit, about 50 m | kept |
| `chiang-mai-nimman` | no page names it | OSM: Nimmanhaemin Soi 7 objects 81 m | kept |
| `chiang-mai-city-arts-cultural-centre` | no page names it | Wikidata Q18808485 (the cited item) about 40 m | kept |
| `singapore-buddha-tooth-relic-temple` | namesake far away | OSM way 47298635 0 m (the matcher's page was Kandy's Temple of the Tooth) | kept |
| `singapore-sentosa` | no page names it | Wikipedia 'Sentosa' 879 m (island, 3 km) | kept |
| `singapore-joo-chiat-katong` | no page names it | Wikipedia 'Joo Chiat Road' 426 m (area, 1 km) | kept |
| `singapore-macritchie-treetop-walk` | no page names it | OSM way 71211354 TreeTop Walk 106 m | kept |
| `prague-castle` | source point coarse | OSM way 1568419131 Prague Castle 10 m | kept |
| `prague-old-town-square` | no page names it | Wikipedia 'Old Town Square' 7 m, 'Prague astronomical clock' 61 m | kept |
| `prague-letna-beer-garden` | no page names it | OSM relation 4469371 Letna beer garden (amenity=biergarten) 40 m | kept |
| `prague-naplavka` | no page names it | OSM way 938201517 Novomestska naplavka 11 m | kept |
| `vienna-hofburg` | no page names it | Wikipedia 'Hofburg' 29 m | kept |
| `vienna-prater` | no page names it | Wikipedia 'Wiener Riesenrad' 7 m | kept |
| `dubrovnik-city-walls` | no page names it | Wikidata Walls of Dubrovnik about 184 m (wall circuit) | kept |
| `copenhagen-christiansborg-palace` | different page | Wikipedia 'Christiansborg Palace (1st)' 25 m, OSM 60 m; the cited article itself has no point | kept |
| `porto-clerigos-tower` | no page names it | OSM way 247168260 Clerigos Tower 10 m | kept |
| `porto-bolhao-market` | no page names it | OSM relation 3046626 Mercado do Bolhao 40 m | kept |
| `porto-gaia-cellars` | no page names it | OSM Sandeman lodge (amenity=bar) 119 m; area of several lodges | kept |
| `porto-serralves` | no page names it | OSM way 167487344 Museu de Serralves 25 m (corrected record) | kept |
| `madrid-templo-debod` | no page names it | Wikipedia 'Temple of Debod' 9 m | kept |
| `paris-sacre-coeur-montmartre` | no page names it | Wikidata Q28785 Sacre-Coeur 12 m | kept |
| `london-soho-west-end` | outside tolerance | Wikipedia 'Soho' 220 m (the matcher took the West End part, 625 m) | kept |
| `amsterdam-canal-cruise` | no page names it | OSM: the pin is Pier 6 on the Damrak, a canal-boat pier | kept |
| `amsterdam-nine-streets` | no page names it | Wikipedia 'Negen Straatjes' 57 m | kept |
| `barcelona-la-boqueria` | no page names it | Wikipedia 'La Boqueria' 40 m | kept |
| `barcelona-picasso-museum` | no page names it | OSM way 188938001 Museu Picasso 25 m | kept |
| `barcelona-barceloneta-beach` | no page names it | OSM relation 7333373 Platja de la Barceloneta 110 m | kept |
| `barcelona-carrer-de-blai` | no page names it | OSM way 893988164 Carrer de Blai 128 m | kept |
| `barcelona-casa-mila` | no page names it | OSM relation 8974896 Casa Mila 15 m | kept |
| `barcelona-mnac-montjuic` | outside tolerance | Wikipedia 'Museu Nacional d'Art de Catalunya' 25 m (the matcher took the Montjuic part, 780 m) | kept |
| `barcelona-montserrat` | no page names it | Wikipedia 'Santa Maria de Montserrat Abbey' 40 m | kept |
| `lisbon-tram-28` | no page names it | OSM Praca Martim Moniz 12-49 m (the Martim Moniz terminus) | kept |
| `lisbon-pasteis-de-belem` | outside tolerance | OSM node 398922337 Pasteis de Belem 10 m (the matcher's page was the Belem parish) | kept |
| `lisbon-miradouro-senhora-do-monte` | no page names it | OSM node 14243536001 35 m | kept |
| `rome-colosseum` | outside tolerance | Wikipedia 'Colosseum' 11 m (the matcher took the Roman Forum part, 620 m) | kept |
| `rome-campo-de-fiori` | no page names it | Wikipedia 'Campo de' Fiori' 20 m | kept |
| `florence-duomo` | no page names it | Wikipedia 'Florence Cathedral' 76 m | kept |
| `florence-uffizi` | no page names it | Wikipedia 'Uffizi' 56 m | kept |
| `reykjavik-thingvellir` | outside tolerance | Wikidata Q107370 324 m (the Hakid visitor centre); Wikipedia's park point 4.5 km | kept |
| `reykjavik-geysir` | no page names it | Wikipedia 'Geysir' 393 m (geothermal area) | kept |
| `reykjavik-harpa` | no page names it | Wikipedia 'Harpa (concert hall)' 14 m | kept |
| `reykjavik-old-harbour-grandi` | no page names it | OSM Grandi (landuse=industrial) 385 m; harbour district | kept |
| `reykjavik-laugardalslaug` | no page names it | Wikipedia 'Laugardalslaug' 41 m | kept |
| `reykjavik-reykjadalur-hot-river` | no page names it | OSM: the pin is the trailhead path at Hveragerdi; the Reykjadalur valley is 2.8 km up the trail, as the old note says (pins vary by 2 km); kept as the access point | kept |
