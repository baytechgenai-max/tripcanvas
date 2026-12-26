# 2026-12-26: the 14 sights still unconfirmed after r29 (branch `r39/trip-verify-sights`)

Goal: settle as many as can honestly be settled of the 14 sights that `node scripts/verification-status.mjs --list`
still listed on the r38 tree (2769 of 2783 verified; the 14 left by the r29 pass,
`logs/2026-12-23-r29-verify-rest2.md`). Rules: `data/SCHEMA.md` and `scripts/verify/` (400 m single site, 1 km
area, 3 km large area; name rules; OSM kind table; a source point must be fine enough; OSM never moves a sight; a
correction needs two independent sources agreeing on a better point; unnamed OSM areas are a policy question, not
something a pass can decide). Tamana Caves stays flagged as a wrong file point for a person. Nothing
outward-facing; no city added, no tool code changed.

## Method

Run on the night of 2026-12-26 (UTC; early hours of 2026-12-27 HKT).

- **What was reachable this time.** The network was different from r29: `overpass-api.de` (with a
  User-Agent), `overpass.openstreetmap.fr`, `overpass.kumi.systems` and `overpass.private.coffee` answered
  Overpass queries (each with a fresh data timestamp of 2026-12-26), so the map
  queries are Overpass, not OSM API map calls; Photon (`photon.komoot.io`) answered; **Wikidata was read
  through the QLever public SPARQL endpoint** (`https://qlever.dev/api/wikidata`, the Wikidata truthy graph,
  its own 30 s/60 s query budget), not `wikidata.org`; **English Wikipedia was not reachable at all**
  (DNS for wikipedia.org and wikidata.org resolves to dead addresses and direct requests time out, and the
  WebFetch tool refused the domain), so the Wikipedia half of the evidence is **DBpedia** (the English
  Wikipedia infobox extraction: `dbpedia.org/sparql` geo:lat/geo:long and `lookup.dbpedia.org` for article
  text). GeoNames' server-rendered place pages still answer, the GeoNames API does not (demo quota); general
  search engines are still unreachable. `cricova.md` was reachable, and its contact page's map plugin data
  (`/wp-json/wpgmza/v1/markers?map_id=1`) gave the official site's own marker coordinates.
- **OpenStreetMap without Overpass rate limits.** Overpass queries were spaced and retried across mirrors
  (some returned 429/504/400 "too busy"). Data (c) OpenStreetMap contributors, ODbL. Photon plain-name
  searches (limit 8-20, location-biased) were run for all 14, and the r29 cached OSM API map files were
  re-read with a proper XML parser where useful (Shanghai, Sanur, La Boquilla, Cricova).
- **Wikidata through QLever.** P625, P31 and labels for the items already cited and for exact-label lookups
  in en/fr/de/es/ru/zh/ar/ms/id (Q12217367, Q16472522, Q1018680, Q1789991, Q1025470, Q717765, Q2997247,
  Q2658784, Q7166859, Q15212003, Q1139983, Q113665723, Q19739056, Q2571993, Q110754397, Q21790039, plus
  candidates such as "Varzob Gorge", "Nagarkot Tower", "Souk el-Attarine", "French Concession" and "La
  Boquilla"). QLever does not expose P625 precision here, so the precision figures quoted are the ones
  already recorded in the r23/r27 notes.
- Files edited by script (`apply-r39.mjs` in the cache copy): `data/destinations/europe-moldova.json`,
  `data/verification/*.json` (the 13 notes and the one corrected record), `scripts/verify/corrections.json`,
  `data/sources/2026-12-22-r19-countries3.json` (the Cricova citation).

## Result

| | |
|---|---|
| Verified sights | 2769 -> **2770 of 2783 (100%)**, 42 -> **43 corrected** |
| Of these 14 | **1 settled** (corrected), **13 still unconfirmed** |
| Gates | see the end of this note |

## Corrected (1)

1. **chisinau-cricova — corrected** 47.1333, 28.8667 -> **47.1487, 28.8603**.
   The old point is the whole-arc-minute town point 47°08′N 28°52′E, 1.78 km south of the cellars' visitor
   entrance. **Source A — the official site's own map.** `https://cricova.md/en/contacte/` (read 2026-12-26)
   embeds a WP Google Maps map whose marker data, served at
   `https://cricova.md/wp-json/wpgmza/v1/markers?map_id=1`, carries two markers:
   - id 2, "Combinatul de Vinuri \"Cricova\"", Str. Petru Ungureanu 1 — 47.138334, 28.855404 (the
     administrative/winery complex);
   - id 3, "Beciurile Cricova" (the cellars) — **47.148738, 28.860349**.

   The contact page (English and Romanian) and the excursions page give the tourist complex's address as
   **str. Chișinăului 124** (MD-2084) and the administrative building as str. Petru Ungureanu 1; the page's
   JSON-LD "Cricova Wine Cellars" geo point (47.1381, 28.8617) is attached to the Petru Ungureanu 1 address
   and is 477 m from the site's own Petru Ungureanu 1 marker, so the map markers are the finer official data.
   **Source B — OpenStreetMap.** The visitor complex is mapped at Strada Chișinău 126 around the same spot:
   - way 687045959 "Combinatul de Vinuri „Cricova”" (name:en "Cricova Wine Tour Start Point", tourism=attraction,
     website https://cricova.md/en/tours/, addr:housenumber 126 Strada Chișinău), centre 47.14854, 28.86036 —
     **22 m** from the official "Beciurile Cricova" marker;
   - way 687045957 "Cricova entrance" (amenity=parking, 20 spaces) 47.14831, 28.86105 — 71 m;
   - node 6440451281 "Combinatul de Vinuri „Cricova”" (shop=wine, addr 126 Strada Chișinău) 47.14816, 28.86138 — 101 m;
   - node 12620360834 "Complexul Turistic „Regatul Vinului”" (amenity=restaurant, addr 126 Strada Chișinău)
     47.14848, 28.86039 — 29 m, and node 12620360838 "Terasa Regatul Vinului" (cafe) — 93 m;
   - way 1363059803 "Combinatul de Vinuri „Cricova”" (industrial=winery, landuse=industrial) 47.14807, 28.85999 — 79 m;
   - relation 8269798 "Combinatul de vinuri \"Cricova\" S.A." (industrial=winery, landuse=industrial, website
     cricova.md) centre 47.13808, 28.85575 — 39 m from the official Petru Ungureanu 1 marker, i.e. the
     production/administrative site the other official marker names.

   Two independent sources (the official site's own map marker and OpenStreetMap's tour start) agree on the
   cellars' visitor entrance about 1.7 km north of the old point. Moved to the official "Beciurile Cricova"
   marker rounded to 4 decimals; the OSM tour start is 22 m away, within the 400 m tolerance for a single
   site. Note for a person: OSM numbers the visitor buildings 126 Strada Chișinău while the site says 124,
   and OSM also has a detached building numbered 124 (way 1363059758, 47.14510, 28.86509) 541 m south-east
   of the tour entrance — the two addresses name the same compound on Strada Chișinău, but the house number
   differs by two. Source record: `data/sources/2026-12-22-r19-countries3.json` (was en.wikipedia "Cricova",
   the town article at the old point).

## Still unconfirmed (13)

Each record now carries the r39 evidence in its note. By reason:

- **No single place (3):**
  - fez-cooking-class: a class with no venue named in the record or blurb; a Photon plain-name search for
    "Medina Cooking Class" returns cooking classes in Kochi, Chiang Mai, Penang and Phuket, none in Fez; no
    OSM cooking class or cookery school within 1.5 km (r27, r29) and no Wikidata item. There is no point to
    verify until the record names a venue or operator; the schema has no anchor for a class held in a riad
    kitchen.
  - la-paz-mi-teleferico: Overpass around La Paz finds the operator's office only (relation 8703331 "Empresa
    Estatal de Transporte por Cable Mi Teleférico", office=transport, 1.29 km, website miteleferico.bo,
    wikidata Q16472522), one line as a route relation (4043211 "Teleferico Linea Roja: Estación Central →
    Estación 16 de Julio", 760 m, operator Mi Teleférico, wikidata Q104373325), ticket shops, station parking
    and the aerialway lines; no object for the network and no route_master. Wikidata Q16472522 (P31 urban
    aerial tramway network) P625 -16.5, -68.15 is a whole-arc-minute point at the file point. A ten-line
    network has no single point and the schema has no network anchor.
  - venice-gondola-ride: a Photon plain-name search returns only node 11951742170 "Gondola Ride"
    (tourism=attraction) 370 m away, in `scripts/verify/rejections.json` since 2026-12-15 (one station among
    many; gondolas leave from stations all over Venice), and node 11951884769 "Gondola spot" 259 m; no
    operator is named and the blurb says "agree the price and route before stepping in": an activity, not a
    place.
- **Only unnamed OSM areas within tolerance (2) — a policy question for a person (r20, r21, r29):**
  - bali-sanur-beach: the unnamed natural=beach multipolygon relation 9811086 (11 outer members) is the sand
    strip between the coastline (seaward edge; coastline ways 715196643 and 545201693, both outer members)
    and the landward edge way 705434120 along Jalan Pantai Sindu. At the file's latitude the coastline is at
    lon 115.2645 and the landward edge at 115.2642, so the file point -8.6835, 115.2655 lies **99 m
    east-north-east** of the nearest ring segment (-8.6842, 115.26495) and about 112 m east of the shoreline,
    in the shallow reef flat offshore. **This corrects the r29 note**, which put the point 98 m west of the
    ring "between the beach and Jalan Pantai Sindu": the Jalan Pantai Sindu ways 37374840, 594414759 and
    1531985324 are 345-550 m west. The relation centre -8.69187, 115.26520 is 931 m south (inside the 1 km
    area tolerance, but the polygon is unnamed and does not contain the point). No natural=beach is named
    Sanur within 3 km; the only named beach is node 1572432793 "public beach" (name:en "Hyatt Reef") 2.28 km
    south. Wikidata Q1789991 "Sanur Beach"/"Pantai Sanur" (P31 beach) P625 -8.6833, 115.2667 is the
    whole-arc-minute point (134 m north-east, also offshore; DBpedia "Sanur, Bali" the same); Q19739056
    "Sanur" (P31 kelurahan, P625 -8.684388, 115.258074, 822 m west) is the administrative village and cannot
    stand for the beach; German Wikipedia "Sanur" -8.6928, 115.2647 is the village 1.04 km south. For a
    person: the file point appears to sit about 100 m offshore; a nudge onto the sand (about -8.6835,
    115.2644) would need a decision, as no two sources agree on a better point.
  - cartagena-la-boquilla-mangroves: the file point is in the village (169 m from "Parque", 199 m from the
    baseball pitch); the mangrove scrub nature reserves (leisure=nature_reserve, natural=scrub) are unnamed:
    way 108210807 centre 10.47812, -75.48994 (285 m, nearest node 231 m), 108210812 (383 m), 108211408
    (454 m), 112550621 (459 m); "Caño Luisa" is the channel 322 m east (way 790256214); the named mangrove
    tunnels are 1.1-2.5 km north-east ("Quebrada Tunel Chagó" 1.11 km, "Quebrada Tunel de la Felicidad"
    tourism=attraction 1.83 km, "Tunel hacia Punta Icaco" tourism=attraction 2.27 km, "La cueva del manglar"
    2.49 km) and "Ecotours" is a way 935 m away; the village node 703211074 "La Boquilla" (place=locality,
    373 m; Wikidata Q113665723, P31 human settlement, P625 10.47604, -75.49471) cannot stand for the
    mangroves. The named tunnels lie beyond the 400 m point tolerance for an experience; the unnamed reserves
    within it need a person's rule for unnamed OSM areas.
- **No OSM object named for the sight and no fine source (8):**
  - fez-souk-el-attarine: Overpass within 500 m lists the medina marketplaces — way 575930179 "Kessaria"
    25 m (wikidata Q124053499, wikipedia=en:Kissariat al-Kifah), way 575372868 unnamed 40 m, relation 8161900
    unnamed 60 m, more unnamed amenity=marketplace ways and relations 130-305 m — plus the Al-Attarine
    Madrasa (relation 8164757, node 3217569206) 95 m and "Souk el Henna" (node 2312523280) 95 m; none is
    named Attarine. Wikidata (QLever) has only Q12217367 "Souk El Attarine" in Tunis (36.7977, 10.1711);
    DBpedia's "Souk El Attarine" article (36.7976, 10.1711) is the souk of Tunis; the Arabic article
    "سوق العطارين (فاس)" has no coordinate. No source names the Fes souk at a point.
  - shanghai-french-concession: an Overpass query within 150 m finds the Wuxing Road/Hengshan Road bus stop
    (85 m), Kangping Road (125 m), Wanping Road (145 m) and Wuxing Road (155 m) without naming the
    concession; the OSM map call of 2026-12-23 over the block (cached) has no object for the former
    concession, and the only object named after it within 3 km is "法租界会审公廨旧址" (the former French
    Concession Mixed Court site, tourism=attraction, 2.64 km); Wukang Mansion (way 293434151, 496 m) and
    Wukang Road (way 47451483, 526 m) are inside it. Wikidata Q2571993 "French concession of Shanghai" (zh
    上海法租界; P31 Shanghai concession) P625 31.223, 121.469 is 3.55 km north-east and remains the only
    Wikidata item of the name (Q28416356 is a disambiguation page); DBpedia extracts no coordinate from the
    English article. A large former district has no single OSM object to test.
  - miami-coconut-grove: Overpass within 4 km and an is_in at the file point find no boundary or place
    polygon for Coconut Grove (only the City of Miami, county and state bounds); the only place object named
    Coconut Grove is node 154217332 (place=neighbourhood, 25.7126, -80.2570, 2.33 km south-west, website
    coconutgrove.com, wikidata Q1018680); the nearest other neighbourhood is "Dinner Key" (place=neighbourhood,
    730 m east). CocoWalk (node 2498529919, 5 m) and Peacock Park (335 m) sit at the file point, the
    CocoWalk/Peacock Park centre the blurb names. Wikidata Q1018680 (P31 neighborhood) P625 25.7167, -80.25
    and DBpedia's "Coconut Grove" article give the same point 1.55 km south-west. Both are outside the 1 km
    tolerance for an area and nothing named for the neighbourhood lies within 1 km; no two sources agree on a
    better point.
  - kathmandu-nagarkot: Overpass within 6 km lists every tourism=viewpoint: node 4430216290 "End of Nagarkot
    Panoramic hiking trail" 1.02 km (27.72020, 85.52852), node 1492203719 unnamed 1.02 km (27.72337,
    85.52428), node 13716324301 "180° Viewing Point of Himalayas" 1.19 km, node 6002021097 "Panoramic view"
    1.59 km (27.70078, 85.52214), node 4429160089 "Nature trail (finishing point)" 1.76 km and node
    1398437048 "Nagarkot Tower" (name:en "Nagarkot Trigonometry Tower", man_made=tower) 2.54 km at 27.69217,
    85.51990 beside the peak node 5554725036 "Nagarkot" (natural=peak, ele=2150, 2.55 km); no
    tourism=viewpoint lies within the 400 m tolerance of the file point. The hamlet node 316984476
    (place=hamlet, 391 m), Wikidata Q1025470 "Nagarkot" (P31 village, ward of Nepal, P625 27.71833,
    85.51806, 417 m) and DBpedia's "Nagarkot" (27.7236, 85.5247, 1.06 km) are the settlement, which cannot
    stand for a viewpoint.
  - phuket-phang-nga-bay: Overpass within 30 km — the only object named for the bay is node 2463498683
    "Phang Nga Bay" (natural=bay, wikidata Q717765, wikipedia en:Phang Nga Bay) 8.29167, 98.55277, 5.3 km
    west, outside the 1 km tolerance for a bay; the other natural=bay nodes nearby are smaller named bays
    of the same coast (Ao Nao 3.7 km, Ao Ton To 4.4 km, Ao Muang 5.2 km, Ao Chin Chang 5.3 km, Ao Nam
    6.7 km); relation 12092904 "Ao Phang-nga National Park" (boundary=national_park, wikidata Q1817242) has
    its centre 8.24011, 98.53549 8.6 km south-west, and a point-in-polygon test on its outline (two outer
    ways, 256 points) shows the file point 8.2833, 98.6 is **outside** it; is_in at the file point returns
    the province, country, timezone and the Selat Melaka strait, and the OSM map call of 2026-12-23 around
    the point showed open water with Ko Mak Noi island (way 23492414) and its pier. Wikidata Q717765 P625
    8.2833, 98.6 and DBpedia's "Phang Nga Bay" point 8.2833, 98.6 are the whole-arc-minute point, the file
    point; GeoNames 1151463 "Ao Phangnga" 8.26667, 98.55 is 5.8 km south-west. No source gives a finer point
    within 1 km.
  - dushanbe-varzob: Overpass within 25 km lists every object named Varzob — village node 2503858409
    "Варзоб" (place=village, 38.77528, 68.81850, 195 m, wikidata Q2997247), Varzobqala village (1.02 km),
    the Varzob river ways (name "Варзоб", wikidata Q2658784, at 9.9-25.6 km), "Varzob climbing area" (way
    1390295641, natural=rock, 6.0 km), Varzob District (relation 3281939, 6.8 km), Varzob Lake (11.0 km),
    Varzob Cascade HPP-1/2/3 (12-21 km), Varzob-2 toll plaza (16.4 km), Varzob Bazaar (17.7 km) and Varzob
    Alplager (22.2 km); the only natural=valley in the query is "Субоши (Обибоши)" 24.5 km north-west. No OSM
    object for the gorge; Wikidata has Q2997247 "Varzob" (human settlement, P625 38.7736, 68.8178, the file
    point) and Q2658784 "Varzob" river (P625 at two points, 68.77497, 38.490304 and 68.785182, 39.024835),
    no item named Varzob Gorge; DBpedia has no "Varzob Gorge" article (the lookup returns the Varzob
    Dushanbe football club).
  - bandar-seri-begawan-peradayan: Overpass within 14 km finds no boundary=protected_area, no
    leisure=nature_reserve and no object named for the reserve; named nearby: "Sungai Peradayan" river ways
    (1.0-1.2 km, wikidata Q21790061), "Bukit Patoi" peak node 13835046031 (4.74614, 115.17920, 1.45 km,
    wikidata Q21790039), "Bukit Peradayan" peak node 13835046032 (4.72543, 115.16558, 2.74 km) and
    "Peradayan Paddy Field" (2.24 km); the file point lies inside an unnamed natural=wood multipolygon
    (relation 4488900, 41 rings, 187 km²). Wikidata Q7166859 "Peradayan Forest Recreation Park" (P31
    forest, protected area) P625 4.75, 115.167 and DBpedia's "Peradayan Forest Reserve" point 4.75, 115.1667
    are the same whole-arc-minute point as the file point (precision 0.009 deg, coarse); the two peaks the
    blurb names are summits, not the reserve (Wikidata Q110754397 4.74991, 115.18333 and Q21790039 4.7467,
    115.1783).
- **Left for a person, with the evidence recorded (1):**
  - **port-of-spain-tamana-caves — the file point looks wrong.** Overpass within 12 km of Mount Tamana (OSM
    peak node 13384555487, natural=peak, 10.46905, -61.19444) finds no natural=cave_entrance, no
    tourism=cave_entrance and no object named Tamana or Cave besides the peak and the Tamana roads; within
    2.5 km of the peak are the peak, Tamana Section 2 Road, Guaico Tamana Road and Tamana Road, and the
    nearest village is "Four Roads Tamana" 3.0 km south-west of the summit. DBpedia's extract of English
    Wikipedia "Tamana caves" reads "Tamana caves (or Tamana cave) is a cave system located on the northern
    slope of [Mount Tamana] in eastern...", and its geo point for the article is 10.35, -61.1833, the same
    whole-arc-minute point as the file point (13.3 km south of the peak). A person should move it to Mount
    Tamana's northern slope (about 10.470-10.475, -61.193); not guessed here.

## For the owner / lead (not changed here)

- **Cricova**: the official contact page has three coordinate facts that disagree: the map markers (the
  winery at Petru Ungureanu 1: 47.138334, 28.855404; the cellars "Beciurile Cricova": 47.148738, 28.860349)
  and the JSON-LD point (47.1381, 28.8617, attached to the Petru Ungureanu 1 address, 477 m from the
  site's own marker for that address). OSM's winery polygon relation 8269798 sits 39 m from the Petru
  Ungureanu marker, and OSM's tour start 22 m from the "Beciurile Cricova" marker. The correction uses the
  cellars marker (what the blurb describes). OSM numbers the visitor buildings 126 Strada Chișinău while
  the site says 124.
- **Sanur Beach**: the r29 note had the side of the beach wrong; the file point is about 112 m east of the
  shoreline in the reef flat and the sand polygon is 99-140 m west. No source gives a better point; a nudge
  onto the sand is a person's call (see the record).
- **Policy questions still blocking 5 of the 13**: a route/network anchor (Mi Teleférico), an unnamed OSM
  object of the right kind within tolerance (Sanur Beach, La Boquilla Mangroves), and a way to record an
  activity or class with no venue (Fez cooking class, Venice gondola ride) — the same questions r20, r21
  and r29 raised.
- **Sources**: what is reachable from this machine has narrowed (wikipedia.org and wikidata.org do not
  resolve to real addresses; WebFetch refuses them; search engines are unreachable). The QLever Wikidata
  endpoint (`qlever.dev/api/wikidata`, SPARQL over the truthy graph, 30 s query budget per 60 s) and DBpedia
  (`dbpedia.org/sparql`, `lookup.dbpedia.org`) worked and are good fallbacks; Overpass came back (with
  rate limits across mirrors) after r29 found it hung. Recording these in a short note in `scripts/`
  docs would save the next pass the probing.

## Gates

Run from a cache copy of this branch under `~/.cache/vibe-r13/r39-trip-verify-sights/repo` (node_modules
symlinked from the main checkout) through the shared queue `sh ~/.cache/vibe-r13/heavy.sh trip <cmd>` (load
80-135 during the pass; the jobs waited for a slot and ran one after another; Node 24.22.0). The built
`dist/` files are not committed.

- `npm run build`: OK; view `dist/index.html` 357.41 kB (106.13 kB gzip); server `dist/index.js` 392.7 kB.
- `npm run typecheck`: clean (backend and frontend).
- `npm run validate:data`: OK, 198 destinations, 2783 points of interest in 65 files.
- `node scripts/verification-status.mjs --strict`: **2770 / 2783 (100%), 43 corrected**, exit 0 (was 2769 /
  2783 (99%), 42 corrected). `--list` now names 13 ids in 11 files.
- `npm test`: backend 567/567, view (ui) 170/170, scripts 144/144 (incl.
  `scripts/test/docs-counts.test.mjs` and `scripts/test/source-citations.test.mjs`), Worker 5/5; exit 0.
- `npm run examples`: `EXAMPLES OK`.
- `npm run smoke`: `SMOKE OK` (16 tools listed, view resource 349 kB).
- Snapshot and golden refreshed on this tree in the cache copy, then copied back:
  `UPDATE_SNAPSHOTS=1 node --import tsx --test backend/test/live-off.test.ts` changed
  `backend/test/snapshots/live-off.json` only in the counts (9 × `verifiedSights` 2769 -> 2770 and 9 × the
  data note; the file is identical after normalising those two strings, so no plan changed).
  `UPDATE_GOLDEN=1 node --import tsx --test backend/test/cli-plan.test.ts` changed one line of
  `backend/test/golden/cli-plan-kyoto.html` (the 2770 of 2783 disclaimer). The frontend snapshot
  (`frontend/test/snapshots/live-off-dom.json`) carries no sight count and is unchanged.
- Counts updated: `backend/src/engine/provenance.ts` (`VERIFIED_SIGHTS` 2770), `backend/test/snapshots/live-off.json`,
  `backend/test/golden/cli-plan-kyoto.html`, README (both places, now **2770 of 2783 (100%)**),
  `backend/README.md`, `docs/EXAMPLES.md`, `scripts/web-demo-check.mjs`, STATUS.md (Last updated, Data row,
  MCP surface note, Recent changes, Known gaps 1), CHANGELOG.md (data note). `docs/ARCHITECTURE.md` quotes
  no sight count.
