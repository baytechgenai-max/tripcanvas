# 2026-12-23: the 42 sights still unverified (branch `r27/trip-verify-rest`)

Goal: settle as many as can honestly be settled of the 42 sights that `node scripts/verification-status.mjs --list`
listed on `main` e69881d (2606 of 2648 verified; the 42 left by the r25 pass). Main moved while this pass ran
(the r27 rail merge f55b71b, 140 rail links, and the r27 city additions b24a0b4: Tegucigalpa, Yaoundé and Dili, 192
cities and 2693 sights, 2651 verified, then the r27 QA merge 7803082); the branch is rebased onto 7803082 and the counts below are on that tree. Rules: `data/SCHEMA.md` and
`scripts/verify/` (400 m single site, 1 km area, 3 km large area; name rules; OSM kind table; a source point must be
fine enough; OSM never moves a sight; a correction needs two independent sources agreeing on a better point).
Nothing outward-facing.

## Method

- **OpenStreetMap outlines (OSM API `full`)**: `overpass-api.de` was at capacity for most of the pass (502 / empty
  status), so the island, park, reserve, commune and district outlines were fetched from the OSM API
  (`https://api.openstreetmap.org/api/0.6/<type>/<id>/full`), the ways stitched into rings and the file point tested
  with a point-in-polygon (ray-casting) check. For the Santorini hiking route and the Queenstown Hill Walkway the
  distance from the file point to the route geometry was measured instead. This is the test the 2026-12-15 re-check
  used for Ayutthaya and that the r25 log flagged as the way to settle the islands and parks whose label point lies
  outside tolerance.
- **Plain-name searches**: Nominatim (jsonv2, `namedetails=1`, `extratags=1`, limit 10, plain sight name, the name
  with the city and the name's bracketed parts, one request per second) and Photon (`photon.komoot.io`, location
  biased, limit 50, plain name, name + city, and `osm_tag` filters for the category's kinds) were both reachable and
  were run again for all 42 on 2026-12-23, with the r25 Photon cache read alongside. Every candidate was measured and
  read against the repo's own `decideOsm` (`scripts/verify/osm-match.mjs`), and the ones it refuses were read by hand.
- **Wikidata and Wikipedia**: `wbsearchentities` / `wbgetentities` (P625, precision, P31, sitelinks) and the
  coordinates of every Wikipedia language edition with a sitelink for the candidate items were fetched on
  2026-12-23; the Wikimedia API rate-limited bursts (HTTP 429), so requests were spaced and retried.
- The destination files, verification logs, `scripts/verify/corrections.json` and the `data/sources` citations of
  the seven moved sights were edited by script (`apply-r27.mjs` in the cache copy, plus a textual edit of
  `data/sources/*.json` validated with Python `json.loads`).

Everything below was retrieved on 2026-12-23 (HKT).

## Result

| | |
|---|---|
| Verified sights | 2651 -> **2676 of 2693 (99%)** (on b24a0b4; 2606 -> 2631 of 2648 on e69881d), 33 -> **40 corrected** |
| Of these 42 | **25 settled** (18 confirmed, 7 corrected), **17 still unconfirmed** |
| Gates | see the end of this note |

## Confirmed by a point-in-polygon test on the OSM outline (12)

Each of these is an OpenStreetMap relation or way whose outline is the sight itself and which contains the file
point; the matcher's distance check compared the relation's label point (its centroid or a node in the middle of
the area) with the file point and refused them as outside tolerance. Data (c) OpenStreetMap contributors, ODbL.

1. **auckland-waiheke-island — confirmed.** OSM [relation 2567806](https://www.openstreetmap.org/relation/2567806)
   "Waiheke Island" (`place=island`, `wikidata=Q909136`) is a multipolygon of the coastline; the file point -36.788,
   175.017 (Oneroa) lies inside it, 257 m from the coast. The label point -36.7931, 175.0884 is 6.4 km east (the
   middle of the island).
2. **kigali-akagera — confirmed.** OSM [relation 20127015](https://www.openstreetmap.org/relation/20127015) "Akagera
   National Park" (`boundary=protected_area`, `leisure=nature_reserve`, `protect_class=2`, `wikidata=Q116715`) is the
   park polygon; the file point -1.6333, 30.7833 lies inside it, 3.9 km from the edge. The label point -1.6463,
   30.7448 is 4.5 km west, outside 3 km.
3. **abidjan-treichville — confirmed.** OSM [relation 3308305](https://www.openstreetmap.org/relation/3308305)
   "Treichville" (`boundary=administrative`, `admin_level=8`, `place=municipality`, `wikidata=Q493643`) is the
   commune polygon; the file point 5.3, -4 lies inside it, 697 m from the edge. The label point 5.306, -4.0081 is
   1.1 km away (just outside 1 km). Wikidata Q23219900 "Treichville" (department) P625 5.30147, -4.00518 is 596 m
   from the file point.
4. **abidjan-bingerville — confirmed.** OSM [relation 3377922](https://www.openstreetmap.org/relation/3377922)
   "Bingerville" (`boundary=administrative`, `admin_level=7`, `wikidata=Q863795`) is the town polygon; the file point
   5.35, -3.9 lies inside it, 2.0 km from the edge. The Mairie de Bingerville (node 5174497492) is 1.35 km away.
5. **asuncion-itaugua — confirmed.** OSM [relation 3710875](https://www.openstreetmap.org/relation/3710875)
   "Distrito de Itauguá" (`boundary=administrative`, `admin_level=6`, `place=town`, `name:en="District of Itauguá"`,
   `wikidata=Q1093634`) is the town polygon; the file point -25.3833, -57.3333 lies inside it, 994 m from the edge.
   The label point -25.3947, -57.3533 is 2.4 km away.
6. **hong-kong-lamma-island — confirmed.** OSM [relation 12926172](https://www.openstreetmap.org/relation/12926172)
   "南丫島 Lamma Island" (`place=island`, `name:en="Lamma Island"`, `wikidata=Q931179`) is a multipolygon of the
   coastline; the file point 22.2262, 114.1113 at Yung Shue Wan lies 12 m from the outline (inside after a 25 m nudge
   north; the outline is a simplified coastline), well within 3 km. The label point 22.2095, 114.1497 is 4.4 km east.
7. **phuket-phi-phi-islands — confirmed.** OSM [relation 6099530](https://www.openstreetmap.org/relation/6099530)
   "หมู่เกาะพีพี" (`place=archipelago`, `name:en="Phi Phi Islands"`) is a multipolygon of the islands; the file point
   7.7333, 98.7667 lies inside the Phi Phi Don polygon, 10 m from the coast. The label point 7.7522, 98.7767 is 2.4 km
   north.
8. **nassau-paradise-island — confirmed.** OSM [way 32897843](https://www.openstreetmap.org/way/32897843) "Paradise
   Island" (`place=island`, `natural=coastline`, `old_name="Hog Island"`, `wikidata=Q3181503`) is the island outline;
   the file point 25.0833, -77.3333 lies inside it, 5 m from the south shore. The label point 25.0834, -77.3063 is
   2.7 km east.
9. **nassau-arawak-cay — confirmed.** OSM [way 191817556](https://www.openstreetmap.org/way/191817556) "Arawak Cay"
   (`place=island`, `natural=coastline`, `wikidata=Q15186654`) is the island outline; the file point 25.0833, -77.3667
   lies inside it, 126 m from the shore (label point 435 m east).
10. **paphos-akamas-peninsula — confirmed.** OSM [relation 14980373](https://www.openstreetmap.org/relation/14980373)
    "Χερσόνησος Ακάμα" (`name:en="Akamas Peninsula"`, `boundary=protected_area`, `leisure=nature_reserve`,
    `ref:natura2000=4000010`) is the reserve polygon; the file point 35.04, 32.32 lies inside it, 1.6 km from the edge.
    The label point 35.0014, 32.3227 is 4.3 km south.
11. **muscat-muttrah — confirmed.** OSM [relation 19169124](https://www.openstreetmap.org/relation/19169124) "مطرح"
    (`boundary=administrative`, `admin_level=8`, `name:en="Matrah"`, `alt_name:en` includes "Muttrah" and "Mutrah",
    `place=city`, `wikipedia=en:Muttrah`) is the wilayat polygon; the file point 23.6167, 58.5667 lies inside it, 467 m
    from the edge. The label point 23.6234, 58.5589 is 1.1 km north.
12. **kingston-blue-mountains — confirmed.** OSM
    [relation 17870130](https://www.openstreetmap.org/relation/17870130) "Blue and John Crow Mountains National Park"
    (`boundary=national_park`, `natural=wood`, `wikidata=Q4930049`) is the national park polygon; the file point 18.1,
    -76.6667 lies inside it, 2.0 km from the edge. The label point 18.0739, -76.5552 is 12.1 km east. The national
    park is the protected area of the Blue Mountains range the sight is; OSM Blue Mountain Peak (node 4056839403) is
    11.0 km south-east; the file point is English Wikipedia's and Wikidata Q885808's whole-arc-minute point for the
    range.

## Confirmed after hand review (6)

Each is an OpenStreetMap object that is the sight itself, within the tolerance, which the matcher refuses on its
name or kind table. Data (c) OpenStreetMap contributors, ODbL.

13. **lagos-badagry — confirmed.** OSM [node 501517604](https://www.openstreetmap.org/node/501517604) "Badagry"
    (`place=city`) 6.4167, 2.8846, 145 m; within 400 m (single site). The sight is the old lagoon port town of
    Badagry itself (the blurb names its slave-trade museums and the Point of No Return), not a landmark inside a town;
    the destination is Lagos, 55 km east; the matcher refuses `place=city` for the landmark category only.
14. **abidjan-jacqueville — confirmed.** OSM [node 1225951579](https://www.openstreetmap.org/node/1225951579)
    "Jacqueville" (`place=town`, `name:en="Jackville"`, `wikidata=Q6121011`) 5.2077, -4.4195, 905 m; within 1 km
    (beach, area). The sight is the coastal town on the strip between the lagoon and the ocean (the blurb says so);
    the Mairie de Jacqueville is 420 m from the file point; the matcher refuses `place=town` for the beach category.
15. **port-louis-blue-bay — confirmed.** OSM [node 6352890485](https://www.openstreetmap.org/node/6352890485)
    "Blue Bay Marine Park" (`tourism=attraction`) -20.4451, 57.7100, 40 m; within 400 m. The node carries the sight's
    exact name and is the marine park itself; the matcher refuses `tourism=attraction` for the beach category only.
    Wikidata Q107094318 P625 sits at the file point (precision 0.0096 deg, coarse).
16. **samarkand-shakhrisabz-historic-centre — confirmed.** OSM
    [way 68678018](https://www.openstreetmap.org/way/68678018) "Shahrisabz Shahrining Tarixiy Markazi"
    (`name:en="Historic Centre of Shakhrisyabz"`, `leisure=park`, `heritage:operator=whc`, `ref:whc=885`) centre
    39.0553, 66.8303; the file point 39.05, 66.8333 lies 241 m from the polygon (outside it by 241 m; within 400 m).
    The way is the UNESCO historic centre itself; the matcher refuses the transliteration (Shakhrisyabz/Shakhrisabz)
    and `leisure=park` for the landmark category.
17. **queenstown-hill-time-walk — confirmed.** OSM
    [way 297020383](https://www.openstreetmap.org/way/297020383) "Queenstown Hill Walkway" (`highway=track`) and its
    continuations 404110551, 404110553, 404110556, 355234009, 404110552, 794585391, 355234008 run from Belfast Terrace
    (-45.0251, 168.6720) to the summit (OSM peak node 3235799661, -45.0087, 168.6924); the file point -45.017, 168.683
    lies 117 m from the track, within 1 km (a walk, area). The Time Walk is the walkway of that name on Queenstown
    Hill; the matcher refuses the name (city word aside, "hill time walk" vs "hill walkway") and the track has no
    single point.
18. **santorini-fira-oia-hike — confirmed.** OSM
    [relation 15877154](https://www.openstreetmap.org/relation/15877154) "Santorini Trail 09 - The Ledge of the
    Caldera" (`route=hiking`, `network=lwn`, `ref=09`, from Fira via Imerovigli to Oia, `distance=10`) is the trail
    itself; its 73 way segments pass 78 m from the file point 36.4329, 25.4223 (nearest point 36.4326, 25.4215),
    within 1 km. The relation's centre 36.4410, 25.4026 is 2.0 km west, which is why the distance check refused it.

## Corrected (7)

Each moved to the finer source point where two independent sources agree; listed in `scripts/verify/corrections.json`,
applied to `data/destinations/`, and the `data/sources` citation of each updated (source, retrieved 2026-12-23,
previous, note).

19. **windhoek-gross-barmen — corrected** -22.1, 16.75 -> **-22.1111, 16.7472**.
    [German Wikipedia "Gross Barmen"](https://de.wikipedia.org/wiki/Gross_Barmen) gives -22.11111, 16.74722, 1.27 km
    north-east of the old point (Wikidata Q1351026's whole-arc-minute P625, precision 0.0167 deg). OSM places the
    resort there: node 175438465 "Gross Barmen Resort" (`tourism=hotel`) -22.1115, 16.7454, 190 m from the German
    Wikipedia point; node 5535443253 "Gross Barmen" (`place=hamlet`) -22.1124, 16.7473, 145 m; way 520064047 "Gross
    Barmen Hot Spring" (`natural=hot_spring`) centre -22.1117, 16.7451, 225 m; node 5069656437 "Gross Barmen
    Reception" 130 m. Source record: `data/sources/2026-12-22-r19-countries3.json` (was Q1351026).
20. **kigali-nyanza — corrected** -2.35, 29.7333 -> **-2.3517, 29.7508**.
    [Wikidata Q528679](https://www.wikidata.org/wiki/Q528679) "Nyanza" (city in Rwanda) P625 -2.351667, 29.750833
    (precision 0.000278 deg), 1.96 km east of the old whole-arc-minute Wikipedia point. OSM node 281680652 "Nyanza"
    (`place=city`, `capital=4`) -2.3525, 29.7505 is 95 m from the Wikidata point and 1.93 km from the old one. Source
    record: `data/sources/2026-12-22-r19-countries3.json` (was en.wikipedia "Nyanza, Rwanda").
21. **abidjan-grand-bassam — corrected** 5.2, -3.7333 -> **5.1958, -3.7364**.
    [Dutch Wikipedia "Grand-Bassam"](https://nl.wikipedia.org/wiki/Grand-Bassam) gives 5.195833, -3.736389 (580 m
    south-west of the old whole-arc-minute point); OSM node 538899295 "Quartier France" (`place=suburb`, `heritage=1`,
    `heritage:operator=whc`, `ref:whc=1322-001`, `whc:inscription_date=2012`) at 5.1964919, -3.7367979, 90 m from the
    Dutch Wikipedia point, is the UNESCO World Heritage component the sight describes. The modern town node
    1593622307 "Grand-Bassam" (`place=city`) is 2.0 km north-east (German Wikipedia agrees at 5.212844, -3.743198).
    Source record: `data/sources/2026-12-22-r19-countries5.json` (was en.wikipedia "Grand-Bassam").
22. **abidjan-assinie — corrected** 5.1333, -3.3333 -> **5.1356, -3.2906**.
    [Wikidata Q2867185](https://www.wikidata.org/wiki/Q2867185) "Assinie-Mafia" (commune of Ivory Coast) P625
    5.135569, -3.290577 (precision 0.0000028 deg), 4.74 km east; OSM relation 19408391 "Assinie-Mafia"
    (`boundary=administrative`, `place=town`) is 5.1351, -3.2917, 135 m from the Wikidata point; its boundary passes
    218 m from the old point, which lies outside the commune in the lagoon. French and Romanian Wikipedia "Assinie"
    give 5.123611, -3.277778 (near the village Assinie France, OSM node 2977900999 at 5.1266, -3.2758), 1.95 km
    south-east along the same beach strip and 6.2 km from the old point. Source record:
    `data/sources/2026-12-22-r19-countries5.json` (was en.wikipedia "Assinie-Mafia").
23. **chisinau-saharna — corrected** 47.6833, 28.95 -> **47.695, 28.9656**.
    [Wikidata Q675184](https://www.wikidata.org/wiki/Q675184) "Saharna Monastery" P625 47.695, 28.965556 (precision
    0.000278 deg), 1.75 km north-east of the old whole-arc-minute Saharna Nouă commune point. OSM way 58509529
    "Mănăstirea Saharna" (`amenity=monastery`, `wikidata=Q675184`) centre 47.6949, 28.9651 is 40 m from the Wikidata
    point and 1.71 km from the old one. The sight is the monastery and its waterfalls on the Nistru gorge (the blurb
    says so). Source record: `data/sources/2026-12-22-r19-countries3.json` (was en.wikipedia "Saharna Nouă").
24. **yogyakarta-parangtritis — corrected** -8.0167, 110.35 -> **-8.0254, 110.3288**.
    [Indonesian Wikipedia "Pantai Parangtritis"](https://id.wikipedia.org/wiki/Pantai_Parangtritis) gives -8.0253993,
    110.3287713 (2.53 km south-west of the old whole-arc-minute point, which is 1.6 km inland from the beach). OSM way
    364274285 "Pantai Parangtritis" (`natural=beach`, `name:en="Parangtritis beach"`, `wikidata=Q105624140`) is the
    beach polygon along the coast (centre -8.0273, 110.3370, lon 110.3257 to 110.3450); the Indonesian Wikipedia point
    lies 69 m from that polygon and inside its bounding box. Source record: `data/sources/2026-12-21-r15-cities.json`
    (was en.wikipedia "Parangtritis").
25. **zermatt-sunnegga — corrected** 45.9833, 7.75 -> **46.0169, 7.7703**.
    [Wikidata Q1771753](https://www.wikidata.org/wiki/Q1771753) "Sunnegga" (mountain in Switzerland) P625 46.016944,
    7.770306 (precision 0.000028 deg), 4.06 km north-east of the old point, which is the coarse P625 of Wikidata
    Q7640544 "Sunnegga Paradise ski area" (precision 0.0129 deg). OSM places Sunnegga there: node 4338405329
    "Sunnegga" (`place=locality`, `wikidata=Q1771753`) 46.0172, 7.7698, 50 m; node 632377709 "Sunnegga"
    (`aerialway=station`) 46.0174, 7.7699, 65 m; node 8404986452 "Sunnegga" (`aerialway=station`) 46.0169, 7.7709,
    45 m; node 241069447 "Sunnegga" (`amenity=restaurant`) 46.0171, 7.7700, 30 m; way 217951135 "Sunnegga"
    (`building=yes`) 46.0174, 7.7700. The sight is the sun terrace reached by funicular (the blurb says so), at the
    Sunnegga station, not the whole ski area. Source record: `data/sources/2026-12-22-r19-swiss2.json` (was
    en.wikipedia "Sunnegga Paradise ski area").

## Still unconfirmed (17)

Each record carries a dated note with the new evidence. By reason:

- **OSM object is a settlement or a kind the category refuses and lies outside tolerance (9):** coconut-grove
  (neighbourhood node 154217332, 2.33 km; Wikidata Q1018680 1.55 km), nagarkot (hamlet node 316984476, 390 m, a
  settlement; the two OSM viewpoints are 1.02 km and 2.54 km away; fr.wikipedia and Q1025470 put the village at
  27.7184, 85.5190), varzob (village node 2503858409, 197 m; Wikidata Q2997247 is the village at the file point),
  la-boquilla-mangroves (village node 703211074, 373 m; Ciénaga de la Virgen 3.0-3.1 km), cricova (town relation
  18967527, 217 m; OSM winery polygon 8269798 centre 970 m, the file point 837 m outside it; Wikidata Q15212003
  1.26 km and 700 m from the OSM polygon; OSM tour start way 687045959 1.76 km north — no two fine sources agree),
  peradayan (Bukit Peradayan peak 2.7 km, one of the reserve's peaks; no reserve object; Q7166859 coarse 0.009 deg),
  phang-nga-bay (bay node 2463498683, 5.3 km), ussher-fort (only the bus stop node 5024303419, 82 m; Ussher Town
  189 m; no fort object; Q2424003 coarse 0.009 deg), sadarghat (the river-port node 13001984428 "BIWTA Dhaka River
  Port, Sadarghat" is 660 m away, outside the 400 m point tolerance for a single site; the ferry terminal way 332507445 is
  660 m; Q99429850 has no coordinate, Q7397575 is 545 m away and coarse).
- **No single place (3):** fez-cooking-class (no venue named), la-paz-mi-teleferico (a ten-line network), venice-gondola-ride (the one node is rejected in `rejections.json`).
- **No OSM object naming the sight, and Wikipedia/Wikidata only at coarse or arc-minute precision (5):**
  fez-souk-el-attarine (only the Al-Attarine Madrasa 93 m; Q12217367 is the souk of Tunis), san-jose-cr-cerro-de-la-muerte
  (no peak within 35 km; national park 12.6 km; Q4391501 arc-minute), port-of-spain-tamana-caves (Mount Tamana 13.3 km;
  no cave entrance; Q7680675 arc-minute), shanghai-french-concession (no OSM object; Q2571993 P625 31.223, 121.469 is
  3.55 km north-east), bali-sanur-beach (no named natural=beach; the beach is an unnamed polygon; Q1789991 arc-minute).

## For the owner / lead (not changed here)

- **Point-in-polygon for area sights.** Twelve of the 18 confirmations rest on the OSM outline containing the file
  point, which the matcher does not test (it compares the label point). A `contains` check in `scripts/verify-osm.mjs`
  for `place=island`, `boundary=administrative`, `boundary=protected_area`, `boundary=national_park` and
  `leisure=nature_reserve` relations would let these be confirmed mechanically; for routes and tracks
  (`route=hiking`, `highway=track`) the same goes for the distance to the geometry.
- **Kind table.** The hand-reviewed confirmations refused by kind alone are `place=island` for beach/food/experience
  sights (Paradise Island, Arawak Cay, Phi Phi Islands), `place=city`/`place=town` for a landmark or beach that is the
  town itself (Badagry, Jacqueville, Bingerville), `boundary=administrative` for a landmark town (Bingerville),
  `leisure=park` for a UNESCO landmark (Historic Centre of Shakhrisyabz), and `tourism=attraction` for a marine park
  (Blue Bay). Same policy question as r25.
- **Route and network anchors.** The Santorini trail (route relation 15877154) and the Queenstown Hill Walkway
  (a chain of track ways) are confirmed against the route geometry; the schema still has no anchor for a route or a
  network such as Mi Teleférico, and the Fira-Oia trail would need it to be confirmed by script.
- **Cricova.** The OSM winery polygon (relation 8269798, 47.1381, 28.8558), the OSM tour start (way 687045959,
  47.1485, 28.8604) and Wikidata Q15212003 (47.133, 28.85) disagree by 0.7-1.8 km; a person should decide which is
  the visitor entrance before it is moved.

## Gates

Run from a copy under `~/.cache/vibe-r13/r27-trip-verify-rest/repo` (node_modules symlinked from the main checkout), on the
tree rebased onto `main` 7803082 (192 cities, 2693 sights, 140 rail links; it includes 2c4e634, the CI fix for the
offline weather test's Tokyo host assertion, and the docs-counts guards for the MCP surface note and CHANGELOG).
The machine load was 64-290 throughout, so the shared queue (`heavy.sh`, which starts a job only while the 1-minute load is under 80) was
blocked; the build, typecheck, tests and smoke were run at `nice -n 19` directly in the cache copy, as the brief allows.

- `npm run build`: OK; view `dist/index.html` 336.28 kB (101.40 kB gzip), unchanged; server `dist/index.js` 224.3 kB.
- `npm run typecheck`: clean.
- `npm run validate:data`: OK, 192 destinations, 2693 points of interest in 59 files.
- `node scripts/verification-status.mjs --strict`: **2676 / 2693 (99%), 40 corrected**, exit 0, no malformed-log problems.
- `npm test`: backend 325/325, view (ui) 125/125, scripts 144/144 (incl. `scripts/test/docs-counts.test.mjs` 7/7 and
  `scripts/test/source-citations.test.mjs` 1/1), Worker 5/5; exit 0.
- `npm run examples`: OK. `npm run smoke`: OK.
- Snapshots (on the merged tree): `UPDATE_SNAPSHOTS=1 node --import tsx --test backend/test/live-off.test.ts` refreshed;
  the diff against main is only the sight counts (9 `verifiedSights` 2651 -> 2676 and 9 data notes, 18 lines), no plan
  changed. `UPDATE_SNAPSHOTS=1 node --import tsx --test frontend/test/live-off.test.mjs`: unchanged (no diff).
- Counts updated: `backend/src/engine/provenance.ts` (`VERIFIED_SIGHTS` 2676), `backend/test/snapshots/live-off.json`,
  README (both places), `backend/README.md`, `docs/EXAMPLES.md`, `scripts/web-demo-check.mjs`, STATUS.md (Data row,
  known gap 1, recent changes, last updated, MCP surface note), CHANGELOG.md (data note). `docs/ARCHITECTURE.md` quotes the city count only (unchanged).
