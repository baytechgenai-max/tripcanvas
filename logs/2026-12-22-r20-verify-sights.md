# 2026-12-22: the 21 sights left unverified (branch `r20/verify-sights`)

Goal: settle as many as can honestly be settled of the 21 sights that known gap 1 listed after the
2026-12-21 reviewed OpenStreetMap pass (4 experiences with no single place, 7 that OSM put just
outside the tolerance, 10 with no OSM object for the sight). Rules: `data/SCHEMA.md` and
`scripts/verify/` (400 m single site, 1 km area, 3 km large area; name rules; OSM kind table;
source point fine enough; OSM confirms but never moves a sight).

Method. Search engines and `WebSearch` were not reachable from this machine; the reachable sources
were the MediaWiki APIs (English, Spanish, Korean, Serbian and other Wikipedias, English and French
Wikivoyage, Wikidata), Nominatim (lookups only, kept to a handful of requests) and Overpass API
(`overpass.openstreetmap.fr`, because `overpass-api.de` answered 502 at capacity), read one request
at a time. The Overpass queries went round the file point (150-7000 m) for names in English and the
local language, category tags, and hiking routes. Everything below was retrieved on 2026-12-22.

## Result

| | |
|---|---|
| Verified sights | 2336 -> **2344 of 2422 (96% -> 97%)**, 28 corrected (was 27) |
| Of these 21 | **8 settled** (7 confirmed, 1 corrected), **13 still unconfirmed** |
| Of the 1139-sight pre-r15 set | 1118 -> 1126 of 1139 |
| Gates | see the end of this note |

## Settled (8)

1. **petra-al-khubtha-trail — confirmed.** OpenStreetMap
   [relation 15189154](https://www.openstreetmap.org/relation/15189154) "Al-Khubtha Trail"
   (`route=hiking`, `ref=2`, `distance=3.5` km) centre 30.3263, 35.4499, 435 m from the file point;
   within the 1 km area tolerance (trail). The relation is the hiking route itself; OSM node
   2533830031 "Treasury from above" (`tourism=viewpoint`) is 10 m from the file point. Nominatim had
   not returned the route relation; Overpass did.
2. **vancouver-granville-island-public-market — confirmed.** OSM
   [relation 7071553](https://www.openstreetmap.org/relation/7071553) "Granville Island Public
   Market" (`amenity=marketplace`, `type=site`, website granvilleisland.com/public-market) centre
   49.2725, -123.1352, 20 m from the file point; within the 400 m single-site tolerance. Wikivoyage
   "Kitsilano and Granville Island" lists the Public Market at 1669 Johnston St, 49.2726, -123.1356
   (45 m); Wikidata Q114841864 gives 49.2724, -123.1351 (25 m).
3. **seoul-suwon-hwaseong-fortress — confirmed.** OSM
   [relation 21586932](https://www.openstreetmap.org/relation/21586932) "수원 화성 / Hwaseong
   Fortress" (`historic=fort`, `type=site`, `ref:whc=817`) centre 37.2823, 127.0167, 280 m from the
   file point; within 400 m (the file point is at Hwaseong Haenggung palace inside the walls).
   Wikidata Q482423 P625 (37.2807, 127.0102, precision 0.000003 deg) is 327 m away. English
   Wikipedia's 37.2722, 127.0083 (the UNESCO listing's figure) is 1.2 km away and stays out.
4. **bali-jatiluwih-rice-terraces — confirmed.** [Wikidata Q116266189](https://www.wikidata.org/wiki/Q116266189)
   "Jatiluwih Rice Terraces" (tourist attraction in Bali; P31 Subak, geographical feature, group of
   physical objects) P625 -8.3670247, 115.1305008, precision 1e-7 deg, 380 m from the file point;
   within the 1 km area tolerance (terraces). OSM node 12969144602 "Jatiluwih Rice Terraces" is
   35 m away but `amenity=events_venue`, a kind that does not fit a nature sight.
5. **cusco-pisac — confirmed.** Spanish Wikipedia
   ["Písac (sitio arqueológico)"](https://es.wikipedia.org/wiki/P%C3%ADsac_(sitio_arqueol%C3%B3gico))
   gives -13.408886, -71.842872, 245 m from the file point; within 400 m. A compound sight ("Pisac
   Ruins and Market"): the file point and the blurb's hilltop ruins are the archaeological complex,
   the market is in the town 1.7 km below. OSM node 1728416402 "Pisaq" (`alt_name=Pisac`,
   `historic=archaeological_site`) is 65 m from the file point. The English Wikipedia "Písac"
   article (Wikidata Q950398) is the town, not the ruins.
6. **busan-taejongdae — confirmed.** Korean Wikipedia
   [태종대](https://ko.wikipedia.org/wiki/%ED%83%9C%EC%A2%85%EB%8C%80) (the scenic park at the
   southern tip of Yeongdo, Korean Scenic Site No. 17) gives 35.053611, 129.085833, 470 m from the
   file point; within the 1 km area tolerance (park). English Wikipedia and Wikidata Q490572 give
   only a whole-arc-minute point; OSM's Taejongdae Resort Park way 131451630 centre is 1.03 km and
   its observation tower node 1480695712 is 475 m.
7. **belgrade-ada-ciganlija — confirmed.** Wikivoyage
   [Belgrade](https://en.wikivoyage.org/wiki/Belgrade) (revision 5463878, 2026-12-18) lists "Ada
   Ciganlija" (a river island in the Sava, 6 km by 700 m, now a park and recreation area with a lake
   and gravel beach) at lat 44.788, long 20.395, 655 m from the file point; within the 1 km area
   tolerance (beach). sr.wikipedia "Ада Циганлија" (44.7930, 20.4124) is 1.46 km and OSM relation
   14675466 (`natural=peninsula`) 1.5 km by its Nominatim centroid; both out.
8. **belgrade-zemun — corrected** 44.85, 20.4 -> **44.8418, 20.4089**. The old point is English
   Wikipedia's and Wikidata Q189419's P625 value given to whole arc-minutes (44°51′N 20°24′E,
   precision 0.0167 deg, about ±1 km), in the northern part of Zemun by Cara Dušana street; it is
   too coarse to confirm itself, and every fine source puts the centre 1.1-1.2 km east-south-east:
   [sr.wikipedia "Земун"](https://sr.wikipedia.org/wiki/%D0%97%D0%B5%D0%BC%D1%83%D0%BD) gives
   44.84181, 20.40889 (1.15 km), and OSM node 158636400 "Земун" (`place=suburb`) is 44.8444,
   20.4124 (1.16 km from the old point, 400 m from the new one, on the old town's main street).
   Moved to the sr.wikipedia point (a Wikipedia point, not an OSM coordinate; listed in
   `scripts/verify/corrections.json`; applied by hand because `verify-wikidata.mjs` reads English
   Wikipedia, where the point is coarse).

## Still unconfirmed (13)

Experiences with no single place (data/SCHEMA.md has no anchor for them; not changed here):

1. **fez-cooking-class** — a class (souk shopping plus cooking in a riad kitchen, no venue named in
   the blurb); no operator page found.
2. **la-paz-mi-teleferico** — OSM has the network (aerialway lines, pylons and stations tagged
   `network=Mi Teleférico`; nearest station node 3077974536 "Cementerio / Ajayuni" 355 m,
   "Central / Taypi Uta" 1.10 km), but one station is one point of a ten-line network, not the
   sight.
3. **santorini-fira-oia-hike** — OSM maps the trail as route
   [relation 15877154](https://www.openstreetmap.org/relation/15877154) "Santorini Trail 09 - The
   Ledge of the Caldera" (`route=hiking`, from Fira, via Imerovigli, to Oia, `distance=10` km),
   whose centre 36.4410, 25.4026 is 1.97 km from the file point (in Imerovigli), outside the 1 km
   tolerance for a trail area; a 10 km route has no single point.
4. **venice-gondola-ride** — gondolas leave from many stations; the one OSM attraction named
   "Gondola Ride" is rejected in `scripts/verify/rejections.json`.

OSM puts just outside the tolerance:

5. **auckland-waiheke-island** — OSM relation 2567806 (`place=island`, Wikidata Q909136) gives
   -36.7931, 175.0884 by Nominatim (bbox centre 175.0922), 6.4 km east of the file point, outside
   the 3 km tolerance; Wikidata P625 (-36.8, 175.1) is coarse and Wikivoyage (-36.80, 175.08) is
   5.8 km away. The file point is the Oneroa/Matiatia (visitor) end of a 19 km island.
6. **hong-kong-lamma-island** — OSM relation 12926172 (`place=island`) gives 22.2095, 114.1497 by
   Nominatim, 4.4 km from the file point, outside 3 km. (Its Overpass bounding-box centre
   22.2095, 114.1314 is 2.79 km, inside 3 km; the OSM pass uses Nominatim's point. Node
   10092048776 "南丫島 Lamma Island" (`place=suburb`) is 559 m away, but a suburb node is not a kind
   of nature sight.)
7. **miami-coconut-grove** — OSM neighbourhood node 154217332 is 2.33 km away (25.7126, -80.2570);
   Wikipedia/Wikidata Q1018680 (25.7167, -80.25) are whole-arc-minute points, Wikivoyage
   Miami/Coconut Grove has the same coarse point. (Its mapframe is centred 87 m from the file point,
   but that is a map setting, not a coordinate for the neighbourhood.)
8. **queenstown-hill-time-walk** — OSM has the track as ways named "Queenstown Hill Walkway"
   (nearest, way 297020383, 272 m) and hiking route relation 6057127 "Queenstown Hill" (centre
   950 m), but no object named the Time Walk; Wikipedia/Queenstown Hill (summit, -45.0083,
   168.6928) is 1.23 km away, outside the 1 km tolerance for a trail area.

Sights OSM has no object (or no matching name) for:

9. **bali-sanur-beach** — OSM has an unnamed `natural=beach` relation 9811086 whose centre
   -8.6919, 115.2652 is 931 m south of the file point (inside the 1 km area tolerance, but it has
   no name to match the sight), and no named beach (node "pantai sanur" is a `leisure=marina`
   1.12 km north); Wikipedia "Sanur, Bali"/Wikidata Q1789991 (-8.6833, 115.2667) are
   whole-arc-minute points; de.wikipedia (-8.6928, 115.2647) is 1.04 km away.
10. **fez-souk-el-attarine** — OSM marketplace nodes 1360122234 "Kessaria" (30 m) and 2312523280
    "Souk el Henna" (95 m), and the Al-Attarine Madrasa (93 m), but no object named Souk
    el-Attarine; French Wikivoyage mentions the souk only in the madrasa's description.
11. **cartagena-la-boquilla-mangroves** — OSM has unnamed mangrove scrub/nature reserve 280-390 m
    away, `natural=wetland`+`wetland=mangrove` 2.3 km south, and named mangrove-tunnel attractions
    "Tunel hacia Punta Icaco" (2.27 km) and "Tunel hacia Morro e'medio" (2.53 km); the village node
    703211074 "La Boquilla" (373 m) cannot stand for the mangroves.
12. **shanghai-french-concession** — no OSM object for the former concession (only individual
    buildings named after it, nearest 1.3 km); Wikidata Q2571993 (31.223, 121.469) is 3.55 km
    north-east; the file point is 22 m from Wukang Mansion (en.wikipedia 31.2045, 121.4383; WGS-84,
    no GCJ-02 offset) and 367 m from Wukang Road (31.2076, 121.4401), but those name a building
    and a street inside the concession, not the concession; Wikivoyage Shanghai/French Concession's
    geo point (31.2139, 121.4486) is 1.41 km away.
13. **kathmandu-nagarkot** — OSM has `tourism=viewpoint` "Nagarkot Tower" (node 1398437048,
    2.54 km south at the 2,150 m summit) and the peak "Nagarkot" (2.55 km); the hamlet node
    316984476 (390 m) cannot stand for a viewpoint; English Wikipedia "Nagarkot" (village, 27.7236,
    85.5247) is 1.06 km away, German Wikipedia (27.6923, 85.5204) 2.52 km, Wikivoyage Nagarkot
    (27.7187, 85.5186) 435 m, just outside the 400 m tolerance for a viewpoint.

## For the owner / lead (not changed here)

- **Route and network anchors.** `data/SCHEMA.md` defines tolerances only for a point (400 m),
  an area (1 km) and a large area (3 km); a record has no field for a route or a network. Two
  sights are now known to be mapped in OSM as `route=hiking` relations (Fira-Oia as relation
  15877154, 10 km; Al-Khubtha as relation 15189154, confirmed because its centre falls within
  1 km), and Mi Teleférico as a network of aerialway ways. A rule such as "a route may be confirmed
  against an OSM route relation when the file point lies on the route (or within X of its
  geometry)" would settle Fira-Oia; that is a schema and matcher change for a person to decide.
- **Unnamed OSM objects.** Sanur Beach is mapped as an unnamed `natural=beach` multipolygon with
  its centre 931 m from the file point (inside 1 km). The name rule blocks it; a reviewed exception
  for an unnamed object of the right kind that contains the point would settle it. Lamma Island
  has the reverse case: its `place=island` relation is 4.4 km by Nominatim's centroid but 2.79 km
  by its Overpass bounding-box centre, so which point stands for an island relation matters.
- **Coconut Grove** has a Wikivoyage district mapframe 87 m from the file point but no coordinate
  for the neighbourhood itself within 1 km; left alone rather than treat a map setting as a source.
- **Nagarkot**: the file point is the village on the ridge; the OSM viewpoint tower is 2.5 km
  south at the summit and English/German Wikipedia disagree on where "Nagarkot" is (village vs
  tower). A correction to the tower would be a judgement call, not made here.

## Gates

Run from a copy under `~/.cache/vibe-r13/r20-verify-sights/repo` through `heavy.sh trip`
(`node_modules` copied from the main checkout; load 75-146, the job waited for the queue):

- `npm run build`: OK; view `dist/index.html` 336.28 kB (101.40 kB gzip), unchanged; server
  `dist/index.js` 218.9 kB.
- `npm run typecheck`: clean.
- `npm run validate:data`: OK, 174 destinations, 2422 points of interest in 47 files.
- `node scripts/verification-status.mjs --strict`: **2344 / 2422 (97%), 28 corrected**, no
  malformed-log problems.
- `npm test`: engine 317/317, view 125/125, scripts 136/136, Worker 5/5.
- `npm run examples`: OK (all 8 blocks). `npm run smoke`: OK.
- Counts updated for the new total: `backend/src/engine/provenance.ts` (`VERIFIED_SIGHTS` 2344),
  `backend/test/snapshots/live-off.json` (only the sight counts), README, `backend/README.md`,
  `docs/EXAMPLES.md`, `scripts/web-demo-check.mjs`, STATUS.md.
- `belgrade-zemun` moved in `data/destinations/europe-balkans-north.json` from 44.85, 20.4 to
  44.8418, 20.4089; listed in `scripts/verify/corrections.json`.
