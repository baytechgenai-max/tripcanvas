# 2026-12-23: the 63 sights still unverified (branch `r25/verify-more`)

Goal: settle as many as can honestly be settled of the 63 sights that `node scripts/verification-status.mjs --list`
listed on `main` 20c1690 (2495 of 2558 verified; the 63 left by the r23 pass). Rules: `data/SCHEMA.md` and
`scripts/verify/` (400 m single site, 1 km area, 3 km large area; name rules; OSM kind table; a source point must be
fine enough; OSM never moves a sight; a correction needs two independent sources agreeing on a better point).
Nothing outward-facing.

## Method

- **Overpass** was reachable for two queries at about 04:30 HKT (`overpass-api.de`, 55 slots free) and then at
  capacity (`502 Gateway Timeout`) for the rest of the pass, about 04:36-05:30 HKT; the other public mirrors had no
  database (`overpass.private.coffee`, `overpass.kumi.systems`), timed out (`overpass.openstreetmap.fr`,
  `maps.mail.ru`, `overpass.openstreetmap.ru`) or did not resolve (`overpass.osm.jp`). **overpass.osm.ch** (the
  Swiss mirror) answered and gave the full tags of the four Swiss objects. Two Overpass answers were obtained
  (`nairobi-ngong-hills`: `Ngong Hill` peaks; `accra-ussher-fort`: bus stop and street).
- **Photon** (`photon.komoot.io`, a geocoder over OpenStreetMap data) was reachable and was the main source of OSM
  objects: a plain-name search for each of the 63 (limit 30), then location-biased searches around the file point
  (limit 50) on the distinctive word of the sight's name with the kind keys of its category as `osm_tag` filters,
  plus targeted plain-name searches for the remaining namesakes. Each result is an OSM object (node/way/relation
  id, key=value, point); the evidence was decided by the repo's own `decideOsm` (`scripts/verify/osm-match.mjs`),
  where it confirms, and read by hand where it does not.
- **Wikidata / Wikipedia / Nominatim** were not reachable now (DNS for those hosts returns wrong addresses and the
  connections time out; `WebFetch` and `WebSearch` are blocked too). The Wikidata entities used below come from the
  **entity cache the r23 pass fetched on 2026-12-23** (`wbsearchentities` and `wbgetentities` for the same sights):
  two of them confirm (Lausanne-Vidy Roman Museum Q3330776, Kernavė Mounds Q16456278), four are the Wikidata half
  of the corrections, and the rest were re-read for candidates. The r23 Nominatim plain-name cache for the 63 was
  re-run through `decideOsm`: it confirms none of them (15 are outside tolerance, the rest have no name match).
- The destination files and verification logs were edited by script (`apply-r25.mjs` in the cache copy); the four
  moves were made by hand and listed in `scripts/verify/corrections.json`.

Everything below was retrieved on 2026-12-23 (HKT).

## Result

| | |
|---|---|
| Verified sights | 2495 -> **2516 of 2558 (98%)**, 29 -> 33 corrected |
| Of these 63 | **21 settled** (17 confirmed, 4 corrected), **42 still unconfirmed** |
| Gates | see the end of this note |

## Confirmed by the OSM matcher (3)

Data (c) OpenStreetMap contributors, ODbL.

1. **nairobi-ngong-hills — confirmed.** OSM [node 1239947039](https://www.openstreetmap.org/node/1239947039)
   "Ngong Hill" (`natural=peak`) -1.4051, 36.6381, 775 m from the file point; within the 3.0 km tolerance for a
   large area (hill range). The name matches under the plural rule ("Ngong Hills" = "Ngong Hill"); the second peak
   node 1239946649 is 1.8 km away. Found by the location-biased Photon search for "ngong" (the Nominatim search
   missed it). The file point is Wikipedia's and Wikidata Q1861057's whole-arc-minute -1.4, 36.6333.
2. **tunis-tophet — confirmed.** OSM [way 131384754](https://www.openstreetmap.org/way/131384754) "Tophet de
   Salammbô" (`historic=archaeological_site`) 36.8414, 10.3230, 10 m; within 400 m (single site). Wikidata
   Q3108571 "Tophet of Carthage" P625 36.8415, 10.3231 (precision 0.01 deg) sits at the file point but is coarse.
3. **skopje-matka-canyon — confirmed.** OSM [node 13373639505](https://www.openstreetmap.org/node/13373639505)
   "Canyon Matka" (`tourism=attraction`) 41.9505, 21.2994, 1.2 km; within the 3.0 km tolerance for a large area
   (canyon). The file point 41.94, 21.3 is Wikidata Q2278990's P625 published to two decimals (about +-1 km, too
   coarse to confirm itself).

## Confirmed from Wikidata P625 (2)

4. **lausanne-lousonna — confirmed.** [Wikidata Q3330776](https://www.wikidata.org/wiki/Q3330776) "Lausanne-Vidy
   Roman Museum" (archaeological museum in Lausanne; P31 Q3329412, Q1497649, Q1081138) P625 46.51891, 6.59879,
   precision 0.000278 deg, 270 m from the file point; within 400 m (single site). OSM node 13550918809 "Musée
   romain de Lausanne-Vidy" (`tourism=museum`, `wikidata=Q3330776`, website lausanne.ch) centre 46.51896, 6.59867
   is about 15 m from the Wikidata point (the OSM name is French, which the matcher's kind words lack; it is not
   needed). English Wikipedia's "Lousonna" (Q3264025, 0 m) names the Roman town, not the museum.
5. **vilnius-kernave — confirmed.** [Wikidata Q16456278](https://www.wikidata.org/wiki/Q16456278) "Kernavė Mounds"
   (hillforts in Lithuania; P31 hillfort) P625 54.8825, 24.85139, precision 0.000278 deg, 125 m from the file
   point; within 1.0 km (area). OSM has the hillforts as `tourism=attraction` nodes "Pilies kalnas" 1715016458
   (54.8834, 24.8512, 75 m), "Mindaugo sostas" 1715016466 (155 m) and "Lizdeikos kalnas" 1690273903 (225 m); the
   town relation 3683570 "Kernavė" (`place=town`) is 420 m away. The sight's blurb names the hillforts and
   settlement.

## Confirmed after hand review (12)

Each of these is an OpenStreetMap object that is the sight itself and lies within the tolerance, but which the
matcher refuses on a name or kind technicality; they were read by hand, as the 2026-12-15 re-check did ("each was
decided by hand, never by the matcher"). Data (c) OpenStreetMap contributors, ODbL.

6. **windhoek-daan-viljoen — confirmed.** OSM [way 161961177](https://www.openstreetmap.org/way/161961177) "Daan
   Viljoen Game Park" (`leisure=nature_reserve`) centre -22.5283, 16.9714, 740 m; within 3.0 km (a reserve). The
   object is the reserve itself under its other common name (Game Park); the matcher refuses only because
   "reserve" is not one of its kind words while "park" is. Wikipedia and Wikidata Q1156470 P625 give the
   whole-arc-minute -22.5333, 16.9667.
7. **accra-kokrobite — confirmed.** OSM [way 242206468](https://www.openstreetmap.org/way/242206468) "Kokrobite
   Beach" (`natural=beach`) centre 5.4963, -0.3626, 610 m; within 1.0 km (beach). The sight is the beach at
   Kokrobite (category beach; the blurb calls it the beach village); the OSM name adds the kind word "Beach",
   which the matcher refuses. Village node 132104571 "Kokrobite" (`place=village`) is 325 m away.
8. **san-salvador-lake-coatepeque — confirmed.** OSM [relation 6501443](https://www.openstreetmap.org/relation/6501443)
   "Lago de Coatepeque" (`water=lake`) centre 13.8633, -89.5473, 795 m; within 3.0 km (lake). "Lago de Coatepeque"
   is the Spanish name of Lake Coatepeque; the lake's extent (-89.574 to -89.522, 13.834 to 13.892) surrounds the
   file point. Wikidata Q3045228 "Coatepeque Caldera" P625 13.87, -89.55 sits at the file point, precision
   0.000278 deg, but published to two decimals, which the matcher treats as coarse.
9. **valencia-turia-gardens — confirmed.** OSM [way 151433474](https://www.openstreetmap.org/way/151433474) "Jardí
   del Túria - Tram IV" (`leisure=park`) centre 39.4797, -0.3862, 41 m; within 1.0 km (gardens). "Jardí del Túria"
   is the Valencian name of Turia Gardens, mapped in segments Tram I to VI (Tram V 389 m, Tram III 728 m).
   Wikidata Q2713406 "Turia Garden" P625 39.4801, -0.386109 (precision 0.01 deg, coarse) sits at the file point.
10. **dushanbe-safed-dara — confirmed.** OSM [node 7745694578](https://www.openstreetmap.org/node/7745694578)
    "Safed Dara Ski Resort" (`leisure=sports_centre`) 38.8594, 68.9953, 150 m; within 400 m (single site). The
    sight is the Safed Dara ski resort (the blurb says so); the node adds the kind words "Ski Resort", which the
    matcher refuses as two extra distinctive words. The resort polygon way 782511316 "Safed Dara"
    (`leisure=ski_resort`) centre 38.8536, 69.0026 is 1.0 km away; node 9733428517 "safeddara"
    (`tourism=alpine_hut`) is 75 m away. Wikidata Q7678461 P625 precision 0.115 deg (coarse).
11. **bern-bear-park — confirmed.** OSM [way 313876050](https://www.openstreetmap.org/way/313876050) "Bärenpark"
    (`name:en="Bear park"`, `tourism=zoo`, `wikidata=Q20850350`, website tierpark-bern.ch) centre 46.9477,
    7.4591, 45 m; within 400 m (single site). The `name:en` "Bear park" is the sight's name exactly; the kind is
    `tourism=zoo`, which the nature kind table does not list (it lists `tourism=attraction` and `viewpoint`). Old
    bear pit way 523340227 "Bear pit" (`historic=bear_pit`) is 5 m away. Tags read from the Swiss Overpass mirror.
12. **kanazawa-higashi-chaya — confirmed.** OSM [node 2146147848](https://www.openstreetmap.org/node/2146147848)
    "Higashi-chaya street (Geisha district)" (`tourism=attraction`) 36.5726, 136.6667, 47 m; within 1.0 km
    (district). The name matches the sight under the name rules; the kind `tourism=attraction` is not in the
    neighbourhood kind table. Node 1305571947 "ひがし茶屋街" (`highway=traffic_signals`) is 198 m away; Wikidata
    Q5897562 "Higashiyama-Higashi" (6 m) names the wider neighbourhood.
13. **paphos-palaepaphos — confirmed.** OSM [way 29372351](https://www.openstreetmap.org/way/29372351) "Sanctuary
    of the paphian Aphrodite" (`tourism=museum`, `leisure=common`) centre 34.7068, 32.5736, 117 m; within 400 m
    (single site). The sight Palaepaphos is the Sanctuary of Aphrodite at Old Paphos (the blurb says so), and this
    is the sanctuary and its museum; the OSM name does not share words with "Palaepaphos". Village relation
    8421354 "Kouklia" is 171 m away; Wikidata Q55339028 "Paphos" (ancient city-state) P625 34.7078, 32.5735
    (precision 0.0109 deg, coarse) sits at the file point.
14. **algiers-villa-abd-el-tif — confirmed.** OSM [way 273321488](https://www.openstreetmap.org/way/273321488)
    "Villa Abdelatif" (`historic=castle`) centre 36.7448, 3.0731, 28 m; its extent (lon 3.0724 to 3.0738, lat
    36.7443 to 36.7452) contains the file point. "Abdelatif" is the same Arabic name (Abd al-Latif) as "Abd-el-Tif",
    which the matcher tokenizes differently; Wikidata Q3558439 "Villa Abd-el-Tif" P625 36.7450387, 3.0733039
    (precision 0.0112 deg, coarse) is 4 m from the file point.
15. **antigua-guatemala-plaza-mayor — confirmed.** OSM [way 1116324166](https://www.openstreetmap.org/way/1116324166)
    "Plaza Mayor" (`leisure=park`) centre 14.5568, -90.7337, 386 m; within 1.0 km (area). This is Antigua's
    central square, next to the Palacio del Ayuntamiento and the cathedral ruins (Museo de Santiago), matching the
    blurb; the file point is 380 m north by the Iglesia de Santa Teresa. The OSM name "Plaza Mayor" differs from
    "Parque Central"; Wikidata "Parque Central" is a disambiguation page.
16. **lugano-lake-lugano — confirmed.** OSM [relation 1342576](https://www.openstreetmap.org/relation/1342576)
    "Lago di Lugano" (`water=lake`, `wikidata=Q14418`) gives 45.9697, 8.9598 (centroid) or 45.9696, 8.9920
    (bounding-box centre, Swiss Overpass mirror), 1.6 to 2.5 km; within 3.0 km (lake). "Lago di Lugano" is the
    Italian name of Lake Lugano; OSM has no `name:en` (also Lac de Lugano, Luganersee, Ceresio). Wikidata Q14418
    P625 46, 9 has precision 1 deg (coarse).
17. **port-louis-black-river-gorges — confirmed.** OSM
    [relation 7419511](https://www.openstreetmap.org/relation/7419511) "Parc national des gorges de Rivière
    Noire" (`boundary=national_park`, `natural=wood`) centre -20.4084, 57.4262, 1.36 km; within 3.0 km (national
    park). The French name is the official name of Black River Gorges National Park (Rivière Noire is Black
    River); the matcher's names do not match across the translation. OSM node 296150500 "Black River Peak"
    (`natural=peak`) is 1.29 km away. Wikipedia and Wikidata Q2421766 P625 give the whole-arc-minute -20.4167,
    57.4167.

## Corrected (4)

Each moved to the Wikidata point where two independent sources agree; listed in `scripts/verify/corrections.json`
and applied to `data/destinations/`.

18. **chisinau-milestii-mici — corrected** 46.9, 28.8 -> **46.9193, 28.8226**.
    [Wikidata Q15625039](https://www.wikidata.org/wiki/Q15625039) "Mileștii Mici" (winery in Moldova) P625
    46.91932, 28.82264, precision 1e-8 deg, 2.75 km from the old point; the old point is the whole-arc-minute
    46°54′N 28°48′E at the village. OSM node 9132252839 "Milestii Mici Winery" (`tourism=attraction`) 46.9209,
    28.8206 is 230 m from the Wikidata point and 2.8 km from the old one; node 4891164122 (`shop=alcohol`) is at
    46.9212, 28.8199.
19. **dushanbe-hisor-fortress — corrected** 38.5264, 68.5381 -> **38.4841, 68.5934**.
    [Wikidata Q20614705](https://www.wikidata.org/wiki/Q20614705) "Gissar Fortress" P625 38.484061, 68.593416,
    precision 1e-6 deg, 6.7 km from the old point, which is the Hisor town centre. OSM way 42488771 "Hisar
    Fortress" (`tourism=attraction`) 38.4849, 68.5926 is 118 m from the Wikidata point and 6.6 km from the old
    one; OSM way 253653643 "Hisor Fortress Museum" (`tourism=museum`) 38.4821, 68.5942 is beside it. Hisor, Hisar
    and Gissar are transliterations of the same name.
20. **chisinau-orheiul-vechi — corrected** 47.3167, 28.9667 -> **47.3014, 28.9725**.
    [Wikidata Q2382751](https://www.wikidata.org/wiki/Q2382751) "Old Orhei" (historical and archaeological complex)
    P625 47.301389, 28.9725, precision 0.000278 deg, 1.76 km from the old point, which is English Wikipedia's
    whole-arc-minute point for "Old Orhei" (47.31666667, 28.96666667). OSM node 394553269 "Orheiul Vechi"
    (`tourism=attraction`, tagged `wikidata=Q2382751`) 47.3057, 28.9749 is 513 m from the Wikidata point and 1.37 km
    from the old one; Wikidata Q108260641 "Orheiul Vechi Fort" P625 47.3094, 28.9733 is 955 m from the old point.
    The two sources agree the cliff-top complex by the Răut river is 1.4-1.8 km south-south-east of the old point.
21. **bishkek-ala-archa — corrected** 42.5833, 74.4833 -> **42.5475, 74.4846**.
    [Wikidata Q40544](https://www.wikidata.org/wiki/Q40544) "Ala-Archa National Park" P625 42.547516, 74.484558,
    precision 1e-6 deg, 3.98 km from the old point, which is English Wikipedia's whole-arc-minute point
    (42°35′N 74°29′E). OSM relation 15580081 "Ala-Archa Nature Park" (`boundary=national_park`) centre 42.5431,
    74.4792 is 659 m from the Wikidata point and 4.48 km from the old one.

## Still unconfirmed (42)

Each record carries a dated note with the new evidence. By reason:

- **A fitting OSM object lies outside the tolerance (14):** auckland-waiheke-island (island relation 6.4 km),
  kigali-akagera (park relation 4.5 km), abidjan-treichville (commune relation 1.1 km, just outside 1 km),
  abidjan-grand-bassam (lighthouse "Phare de Grand-Bassam" 595 m, point tolerance 400 m), abidjan-bingerville
  (clinic "PMI Bingerville" 1.2 km), miami-coconut-grove (neighbourhood node 2.3 km), phuket-phang-nga-bay (bay
  node 5.3 km), yogyakarta-parangtritis (beach 1.9 km), samarkand-shakhrisabz-historic-centre (leisure=park
  "Historic Centre of Shakhrisyabz" 730 m, point tolerance 400 m, spelling differs), hong-kong-lamma-island
  (island relation 4.4 km; the 2.3 km "Lamma Island Family Walk" is a footway, not the island),
  paphos-akamas-peninsula (reserve relation 4.3 km), zermatt-sunnegga (station and locality nodes 4.1 km; the
  file point is the coarse P625 of Q7640544 "Sunnegga Paradise ski area"), muscat-muttrah (boundary relation
  1.1 km; place=neighbourhood "Mutayrah" 498 m, spelling differs), windhoek-gross-barmen (resort, hot spring and
  hamlet 1.36-1.49 km north-east, outside the 1 km area tolerance).
- **A settlement or a kind the category refuses (19):** lagos-badagry (place=city node 145 m), kigali-nyanza
  (place=city 1.9 km), abidjan-jacqueville (place=town "Jackville" 905 m), abidjan-assinie (place=town 4.6 km),
  asuncion-itaugua (place=town 2.4 km), dushanbe-varzob (place=village 195 m), bali-sanur-beach (no named
  natural=beach; "pantai sanur" is a marina), kathmandu-nagarkot (place=hamlet 390 m; the viewpoint "Nagarkot
  Tower" 2.5 km), nassau-paradise-island (beach "Paradise Beach" 910 m is not the island; place=island refused
  for a beach), nassau-arawak-cay (place=island 435 m; "Fish Fry at Arawak Cay" 895 m adds two words),
  phuket-phi-phi-islands (place=archipelago 2.4 km), dhaka-sadarghat (ferry terminal 660 m; "BIWTA Dhaka River
  Port, Sadarghat" natural=beach 660 m adds words), chisinau-saharna (villages 955 m and 2.0 km, monastery
  1.7 km), bandar-seri-begawan-peradayan (no reserve object; "Bukit Peradayan" peak 2.7 km),
  cartagena-la-boquilla-mangroves (no object naming the mangroves), fez-souk-el-attarine (only the Al-Attarine
  Madrasa 95 m), shanghai-french-concession (no object names the concession), accra-ussher-fort (bus stop 80 m;
  Wikidata P625 coarse), port-louis-blue-bay (tourism=attraction 40 m, kind refused).
- **No single place (4):** fez-cooking-class, la-paz-mi-teleferico, santorini-fira-oia-hike (route relation
  15877154 centre 1.97 km, a 10 km route), venice-gondola-ride (the one "Gondola Ride" node is rejected).
- **No fitting OSM object and Wikipedia/Wikidata only at coarse or arc-minute precision (5):**
  san-jose-cr-cerro-de-la-muerte (no peak object found by Photon), kingston-blue-mountains,
  port-of-spain-tamana-caves, queenstown-hill-time-walk (no "Time Walk" object), chisinau-cricova (Wikidata
  Q15212003 1.3 km west; OSM winery relation 8269798 970 m north-west and tour start 1.76 km north — the two
  do not agree on one point).

## For the owner / lead (not changed here)

- **Matcher kind words and OSM names.** `GENERIC` in `scripts/verify/match.mjs` lacks `reserve` and the French
  `musée`/`musee` (it has `museo`, `museu`, `markt`): adding them would let the matcher confirm Daan Viljoen Game
  *Reserve* against OSM's Game *Park* and the OSM node "Musée romain de Lausanne-Vidy" (the museum is already
  confirmed from Wikidata Q3330776). The other hand-reviewed sights fail on the word-overlap threshold or the
  extra-words rule, not only on kind words: "Lago de Coatepeque" (0.50) and "Lago di Lugano" (no shared word
  after the city name is dropped), "Jardí del Túria - Tram IV" (0.33), "Kokrobite Beach", "Safed Dara Ski
  Resort", "Villa Abdelatif", "Plaza Mayor" (no shared word), "Parc national des gorges de Rivière Noire" (0.40),
  "Sanctuary of the paphian Aphrodite". A reviewed OSM alias file (the way `aliases.json` works for Wikipedia,
  proposed in the 2026-12-15 OSM re-check log) is the cleaner fix for those; no matcher change was made here.
- **OSM kind table.** `tourism=zoo` is refused for a nature sight (Bärenpark, 45 m, `name:en="Bear park"`),
  `tourism=attraction` for a neighbourhood (Higashi-chaya street, 47 m), and `place=city/town` for a landmark
  (Badagry 145 m, Grand-Bassam, Bingerville, Jacqueville). Same policy question as r23.
- **Point-in-polygon.** With Overpass at capacity for most of the pass, the island and park outlines could not be
  fetched; a point-in-polygon test on the OSM outline (as for Ayutthaya on 2026-12-15) would likely settle
  hong-kong-lamma-island (file point at Yung Shue Wan, 22.2262, 114.1113), auckland-waiheke-island (Oneroa,
  -36.788, 175.017), kigali-akagera and paphos-akamas-peninsula. `overpass-api.de` was answering again at about
  05:30 HKT; retry when it has slots.
- **Candidates for a person.** chisinau-cricova (Wikidata Q15212003 47.133, 28.85; OSM winery relation 8269798
  47.1379, 28.8558; OSM tour start 47.1485, 28.8604), zermatt-sunnegga (Sunnegga station 46.0169, 7.7709; the file
  point is the coarse P625 of Q7640544), windhoek-gross-barmen (resort/hot spring cluster 1.4 km north-east),
  samarkand-shakhrisabz-historic-centre (OSM "Historic Centre of Shakhrisyabz" 730 m; if a historic centre is an
  area and the spelling variants match, it is inside 1 km).
- **Wikidata/Wikipedia/Nominatim reachability.** They were reachable from this machine earlier on 2026-12-23 (r23)
  and are not now; the Wikidata confirmations above use the cached entity responses from the same day.

## Gates

Run from a copy under `~/.cache/vibe-r13/r25-trip-verify-more/repo` (node_modules symlinked from the main checkout). The machine load was 88-125 throughout, so the shared queue (`heavy.sh`, which starts a job only while the 1-minute load is under 80) was blocked; the build, tests and web build were run at `nice -n 19` directly in the cache copy, as the brief allows.

- `npm run build`: OK; view `dist/index.html` 336.28 kB (101.40 kB gzip), unchanged; server `dist/index.js` 221.4 kB.
- `npm run typecheck`: clean.
- `npm run validate:data`: OK, 183 destinations, 2558 points of interest in 52 files.
- `node scripts/verification-status.mjs --strict`: **2516 / 2558 (98%), 33 corrected**, exit 0, no malformed-log problems.
- `npm test`: backend 320/320, view (ui) 125/125, scripts 142/142 (incl. `scripts/test/docs-counts.test.mjs` 6/6), Worker 5/5.
- `npm run examples`: OK. `npm run smoke`: OK.
- `UPDATE_SNAPSHOTS=1 node --import tsx --test backend/test/live-off.test.ts`: snapshot refreshed; the diff is only the sight counts (9 `verifiedSights` 2495 -> 2516 and 9 data notes, 18 lines), no plan changed. `UPDATE_SNAPSHOTS=1 node --import tsx --test frontend/test/live-off.test.mjs`: unchanged (the DOM snapshot carries no verified count).
- `npm run web:build`: OK (no leaks). `npm run web:check` (under `lockf -t 300 /tmp/headless-browser.lock`, at `nice -n 19`): OK on the first try; local static copy with its `_headers`, no outside requests, no CSP violations, no page errors; the model panel shows "2516 of 2558 sights".
- Counts updated: `backend/src/engine/provenance.ts` (`VERIFIED_SIGHTS` 2516), `backend/test/snapshots/live-off.json`, README (both places), `backend/README.md`, `docs/EXAMPLES.md`, `scripts/web-demo-check.mjs`, STATUS.md (Data row, known gap 1, recent changes).
- Moved in `data/destinations/`: `europe-moldova.json` (chisinau-milestii-mici 46.9, 28.8 -> 46.9193, 28.8226; chisinau-orheiul-vechi 47.3167, 28.9667 -> 47.3014, 28.9725), `asia-tajikistan.json` (dushanbe-hisor-fortress 38.5264, 68.5381 -> 38.4841, 68.5934), `asia-bhutan-kyrgyzstan-brunei.json` (bishkek-ala-archa 42.5833, 74.4833 -> 42.5475, 74.4846); listed in `scripts/verify/corrections.json`.

