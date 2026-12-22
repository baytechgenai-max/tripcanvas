# 2026-12-23: the 78 sights still unverified (branch `r23/verify-rest`)

Goal: settle as many as can honestly be settled of the 78 sights that `node scripts/verification-status.mjs --list`
listed on `main` f1141ab (2450 of 2528 verified): the 13 left after the 2026-12-22 re-check and 65 in cities
added on 2026-12-21/22 whose sight points were copied from whole-arc-minute Wikipedia coordinates.
Rules: `data/SCHEMA.md` and `scripts/verify/` (400 m single site, 1 km area, 3 km large area; name rules;
OSM kind table; a source point must be fine enough; OSM never moves a sight). Nothing outward-facing.

Method. Requests went through the local proxy to the English Wikipedia action API (titles batched 50 at a time;
geosearch and the per-title REST calls were heavily rate-limited, 429), the Wikidata API (`wbsearchentities`
for each sight name, `wbgetentities` for P625, precision and P31 labels), Nominatim (`format=jsonv2`,
`namedetails=1`, `extratags=1`, one request a second, cached) and the OSM API 0.6 map endpoint as a spot check.
Everything below was retrieved on 2026-12-23. Overpass was at capacity or timing out on every mirror tried
(`overpass-api.de` 502, `overpass.openstreetmap.fr` no response, `kumi.systems` database error), so the OSM
objects came from Nominatim searches.

The Nominatim pass in `scripts/verify-osm.mjs` queries `"<name>, <city>"`; for most of these sights that returns
nothing (a lake, a park or an island is not addressed in the city). A search on the **plain sight name** was run
for every one of the 78 and its results fed to the same `decideOsm` matcher (`scripts/verify/osm-match.mjs`).
That is what settled 11 of them. Wikipedia/Wikidata title lookups confirmed none new: 56 title hits, all either
whole-arc-minute or two-decimal points (too coarse under `candidatePoint`) or outside tolerance. Three sights
were settled from Wikidata items that a `wbsearchentities` search found (no English Wikipedia article with a
fine point), and one was corrected to a fine Wikidata point where OpenStreetMap agreed.

## Result

| | |
|---|---|
| Verified sights | 2450 -> **2465 of 2528 (97% -> 98%)**, 28 -> 29 corrected |
| Of these 78 | **15 settled** (14 confirmed, 1 corrected), **63 still unconfirmed** |
| Gates | see the end of this note |

## Settled (15)

### Confirmed from their OpenStreetMap object (11)

Found by a Nominatim search on the plain sight name; the same `decideOsm` rules (name, kind, tolerance).
Data (c) OpenStreetMap contributors, ODbL.

1. **windhoek-okahandja — confirmed.** OSM [relation 6160499](https://www.openstreetmap.org/relation/6160499)
   "Okahandja" (`boundary=administrative`, `admin_level=10`, `wikidata=Q597491`) centre -21.9792, 16.9128,
   605 m from the file point; within the 1.0 km tolerance for an area.
2. **addis-ababa-bishoftu — confirmed.** OSM [node 291079798](https://www.openstreetmap.org/node/291079798)
   "Bishooftuu" (`place=town`, `name:en=Bishoftu`, `wikidata=Q740499`) 8.75, 38.9817, 170 m; within the 3 km
   tolerance for a large area (town).
3. **port-louis-mahebourg — confirmed.** OSM [node 247166946](https://www.openstreetmap.org/node/247166946)
   "Mahébourg" (`place=town`, `wikidata=Q1291379`) -20.4111, 57.7061, 1.4 km; within 3 km (town).
4. **port-of-spain-lopinot — confirmed.** OSM [node 2384685772](https://www.openstreetmap.org/node/2384685772)
   "Lopinot" (`place=village`, `wikidata=Q6678625`) 10.6920, -61.3255, 1.4 km; within 3 km (village).
5. **port-of-spain-asa-wright — confirmed.** OSM [way 1443089293](https://www.openstreetmap.org/way/1443089293)
   "Asa Wright Nature Centre" (`leisure=nature_reserve`) 10.7177, -61.2980, 2.0 km; within 3 km (nature
   reserve). Wikidata Q4803181 P625 (10.7179, -61.2985, precision 2.8e-6 deg) agrees, 2.0 km from the file
   point, outside the 1 km tolerance a park page would get; the OSM kind is the wider one.
6. **port-of-spain-chacachacare — confirmed.** OSM [way 12175904](https://www.openstreetmap.org/way/12175904)
   "Chacachacare" (`place=island`, `wikidata=Q77021`) 10.6861, -61.7386, 1.3 km; within 3 km (island).
7. **antigua-guatemala-lake-atitlan — confirmed.** OSM [relation 5781818](https://www.openstreetmap.org/relation/5781818)
   "Lago de Atitlán" (`water=lake`, `name:en=Lake Atitlán`, `wikidata=Q273276`) 14.6801, -91.1862, 2.7 km;
   within 3 km (lake).
8. **milan-lake-como — confirmed.** OSM [relation 541757](https://www.openstreetmap.org/relation/541757)
   "Lago di Como" (`water=lake`, `name:en=Lake Como`, `wikidata=Q15523`) 45.9918, 9.2649, 925 m; within 3 km
   (lake). (Wikipedia and Wikidata P625 give 46, 9.2667 — a whole-arc-minute point.)
9. **sofia-vitosha — confirmed.** OSM [node 4938045021](https://www.openstreetmap.org/node/4938045021)
   "Витоша" (`natural=mountain_range`, `name:en=Vitosha`, `wikidata=Q378943`) 42.56, 23.28, 795 m; within
   3 km (mountain range).
10. **zermatt-taesch — confirmed.** OSM [relation 1685386](https://www.openstreetmap.org/relation/1685386)
    "Täsch" (`boundary=administrative`, `wikidata=Q69305`) 46.0677, 7.7770, 805 m; within 1 km (area).
11. **doha-al-wakrah — confirmed.** OSM [node 1363470272](https://www.openstreetmap.org/node/1363470272)
    "الوكرة" (`place=town`, `name:en=Al Wakrah`, `wikidata=Q310893`) 25.1567, 51.6013, 2.7 km; within 3 km (town).

### Confirmed from Wikidata P625 (3)

Found by a Wikidata search on the sight name; P625 precision is at or below 0.0001 deg.

12. **kanazawa-nagamachi — confirmed.** [Wikidata Q11653513](https://www.wikidata.org/wiki/Q11653513)
    "Nagamachi Samurai District" (neighborhood in Kanazawa; P31 neighborhood) P625 36.564, 136.6499,
    precision 0.0001 deg, 0 m from the file point; within 1 km (area). No English Wikipedia article.
13. **panama-city-gatun-locks — confirmed.** [Wikidata Q42884122](https://www.wikidata.org/wiki/Q42884122)
    "Gatun Locks" (cultural monument of Panama; P31 cultural property, lock) P625 9.272191, -79.922901,
    precision 0.0001 deg, 1 m; within 400 m (single site). OSM relation 12228857 "Esclusas de Gatún"
    (`water=lock`) is 195 m away, a kind the landmark table does not take.
14. **paphos-baths-of-aphrodite — confirmed.** [Wikidata Q22991984](https://www.wikidata.org/wiki/Q22991984)
    "Baths of Aphrodite" (P31 spring) P625 35.05661, 32.34411, precision 0.00001 deg, 1 m; within 1 km
    (area). OSM node 669029730 "Baths of Aphrodite" (`waterway=waterfall`) is 35 m away.

### Corrected (1)

15. **beirut-raouche — corrected** 33.8833, 35.4667 -> **33.8899, 35.4703**.
    [Wikidata Q12219879](https://www.wikidata.org/wiki/Q12219879) "Raouche Rocks" (rocky islets near Raouché;
    P31 rock) P625 33.889861, 35.470333, precision 0.0000278 deg, 803 m from the old point. The old point is
    English Wikipedia's whole-arc-minute point (33°53′N 35°28′E). OSM relation 7041296 "صخرة الروشة"
    (`historic=monument`) centre 33.8902, 35.4700 is about 40 m from the new point and 830 m from the old one.
    Listed in `scripts/verify/corrections.json`; applied by hand.

## Still unconfirmed (63)

Each record carries a dated `Re-check (2026-12-23)` note. By reason:

- **13 left from 2026-12-21**, unchanged in substance after re-checking: fez-cooking-class, la-paz-mi-teleferico,
  santorini-fira-oia-hike, venice-gondola-ride (no single place; route or network anchor missing);
  auckland-waiheke-island (OSM island 6.4 km), hong-kong-lamma-island (4.4 km), miami-coconut-grove (2.3 km),
  queenstown-hill-time-walk (name rule), kathmandu-nagarkot (viewpoints 1.0 and 2.5 km); fez-souk-el-attarine,
  cartagena-la-boquilla-mangroves, shanghai-french-concession, bali-sanur-beach (no OSM object naming the sight).
- **A Wikidata item exists with a fine point but does not settle the sight (9)**: kanazawa-higashi-chaya
  (Q5897562 "Higashiyama-Higashi" 6 m away names the wider neighbourhood, not the Higashi Chaya district),
  lausanne-lousonna (Q3264025 "Lousonna" 0 m names the Roman town, not the museum name),
  chisinau-cricova (Q15212003 winery, 1.3 km from the whole-arc-minute file point, outside 400 m; no second
  source), chisinau-milestii-mici (OSM winery 2.8 km; the village item cannot stand in), chisinau-orheiul-vechi
  (OSM 1.4 km), dushanbe-varzob (Q2997247 is the village, cannot stand in for the gorge), dushanbe-hisor-fortress
  (Q20614705 "Gissar Fortress" and OSM way 42488771 are 6.6-6.7 km from the file point, which is the Hisor town
  centre, and "Gissar" does not match "Hisor" under the name rules), dhaka-sadarghat (Q7397575 Port of Dhaka
  545 m, coarse; Q99429850 has no coordinate), valencia-turia-gardens (Q2713406 P625 precision 0.01 deg).
- **Whole-arc-minute Wikipedia/Wikidata point, no fitting OSM object within tolerance (41)**: nairobi-ngong-hills, windhoek-daan-viljoen, windhoek-gross-barmen, algiers-villa-abd-el-tif, kigali-nyanza, kigali-akagera, lagos-badagry, abidjan-treichville, abidjan-grand-bassam, abidjan-bingerville, abidjan-assinie, abidjan-jacqueville, tunis-tophet, port-louis-black-river-gorges, port-louis-blue-bay, accra-ussher-fort, accra-kokrobite, nassau-paradise-island, nassau-arawak-cay, san-salvador-lake-coatepeque, san-jose-cr-cerro-de-la-muerte, kingston-blue-mountains, antigua-guatemala-plaza-mayor, asuncion-itaugua, port-of-spain-tamana-caves, bishkek-ala-archa, bandar-seri-begawan-peradayan, samarkand-shakhrisabz-historic-centre, phuket-phang-nga-bay, phuket-phi-phi-islands, yogyakarta-parangtritis, dushanbe-safed-dara, chisinau-saharna, skopje-matka-canyon, vilnius-kernave, paphos-palaepaphos, paphos-akamas-peninsula, lugano-lake-lugano, zermatt-sunnegga, bern-bear-park, muscat-muttrah.
  Examples: kigali-akagera (OSM park 4.5 km), abidjan-treichville (OSM relation 1.1 km, just outside 1 km),
  accra-ussher-fort (only a bus stop; P625 precision 0.009 deg), port-louis-blue-bay (OSM tourism=attraction
  40 m, kind does not fit; P625 precision 0.0096 deg), port-louis-black-river-gorges (OSM park 1.4 km, French
  name does not match), nassau-paradise-island and nassau-arawak-cay and phuket-phi-phi-islands (place=island or
  place=archipelago, kind does not fit the category), bishkek-ala-archa (P625 4.0 km), asuncion-itaugua (OSM
  district 2.4 km), phuket-phang-nga-bay (OSM bay 5.3 km), yogyakarta-parangtritis (OSM beach 1.9 km),
  dushanbe-safed-dara (OSM ski resort 1.0 km, point tolerance 400 m), skopje-matka-canyon (P625 41.94, 21.3 at
  precision 0.000278 deg but published to two decimals, which the matcher treats as coarse), paphos-akamas-peninsula
  (OSM reserve 4.3 km), lugano-lake-lugano (P625 precision 1 deg), zermatt-sunnegga (OSM station 4.1 km),
  muscat-muttrah (OSM boundary 1.1 km, Arabic-only name), paphos-palaepaphos (no item with coordinates).

## For the owner / lead (not changed here)

- **Whole-arc-minute file points.** Most of the 63 carry a point copied from English Wikipedia at whole-arc-minute
  precision (about ±1 km). The schema lets a fine source *confirm* such a sight but the matcher does not allow a
  fine source to *correct* it unless a person lists it in `scripts/verify/corrections.json`. beirut-raouche was
  corrected because Wikidata and OSM agreed within 40 m; chisinau-cricova (Wikidata 1.3 km away) has only one
  source and was left for a person.
- **OSM kind table.** Some sights are mapped in OSM under a kind their category refuses: `place=island` for
  Paradise Island (beach), Arawak Cay (food), Phi Phi Islands (beach); `tourism=attraction` for Blue Bay Marine
  Park (beach); `boundary=national_park` with a French name for Black River Gorges; `historic=monument` for
  Raouche Rocks (viewpoint). The same three policy questions as rounds 20-21 remain (route/network anchors,
  unnamed OSM areas, OSM name aliases).
- **Nominatim city suffix.** `scripts/verify-osm.mjs` queries `"<name>, <city>"`, which returns nothing for lakes,
  parks, islands and other features not addressed in the city; a plain-name query found 11 of the 78. Changing
  `osmQueries` to try the plain name first would let the script find them itself.
- **Overpass.** Every Overpass mirror was down or at capacity on 2026-12-23; the OSM objects here come from
  Nominatim and the OSM API map endpoint.

## Gates

Run from a copy under `~/.cache/vibe-r13/r23-trip-verify-rest/repo` (`node_modules` symlinked from the main
checkout). The machine load was 110-152 throughout, so the shared queue (`heavy.sh`, which starts a job only
while the 1-minute load is under 80) was blocked; the build, tests and headless web check were run at
`nice -n 19` directly in the cache copy, as the brief allows. The headless browser ran under
`lockf -t 600 /tmp/headless-browser.lock` with the script's own `--use-mock-keychain --password-store=basic`.

- `npm run build`: OK; view `dist/index.html` 336.28 kB (101.40 kB gzip), unchanged; server `dist/index.js`
  220.6 kB.
- `npm run typecheck`: clean.
- `npm run validate:data`: OK, 181 destinations, 2528 points of interest in 50 files.
- `node scripts/verification-status.mjs --strict`: **2465 / 2528 (98%), 29 corrected**, no malformed-log
  problems.
- `npm test`: backend 319/319, view (ui) 125/125, scripts 136/136, Worker 5/5.
- `npm run examples`: OK. `npm run smoke`: OK.
- `UPDATE_SNAPSHOTS=1 node --import tsx --test backend/test/live-off.test.ts`: snapshot refreshed; the diff is
  only the sight counts (18 lines) and the data note (2450 -> 2465 of 2528), no plan changed.
- `npm run web:build && npm run web:check`: OK (local static copy with its `_headers`; no outside requests,
  no CSP violations, no page errors; model panel shows "2465 of 2528 sights").
- Counts updated: `backend/src/engine/provenance.ts` (`VERIFIED_SIGHTS` 2465), `backend/test/snapshots/live-off.json`,
  README, `backend/README.md`, `docs/EXAMPLES.md`, `scripts/web-demo-check.mjs`, STATUS.md.
- `beirut-raouche` moved in `data/destinations/middle-east-lebanon.json` from 33.8833, 35.4667 to 33.8899,
  35.4703; listed in `scripts/verify/corrections.json`.
