# 2026-12-27: the 12 sights still unconfirmed after r41 (branch `r42/trip-verify-remaining`)

Goal: one more pass over the 12 sights that `node scripts/verification-status.mjs --list` still listed on
the main tree (2831 of 2843 verified, 43 corrected). Rules: `data/SCHEMA.md` and `scripts/verify/` (400 m
single site, 1 km area, 3 km large area; name rules; OSM kind table; a source point must be fine enough; OSM
never moves a sight; a correction needs two independent sources agreeing on a better point; unnamed OSM areas
are a policy question, not something a pass can decide). A sight is settled only when a published source point
lies within its tolerance or two independent sources agree on a better point; a wrong confirm is worse than an
honest unconfirmed. Nothing outward-facing; no city added, no tool code changed.

## Result

| | |
|---|---|
| Verified sights | 2831 of 2843 (100% by rounding), 43 corrected — **unchanged** |
| Of these 12 | **0 settled**, 12 still unconfirmed |
| Files changed | `logs/2026-12-27-r42-trip-verify-remaining.md` and `STATUS.md` only — no data, verification record, count, snapshot or test changed |

No sight could be settled honestly this pass, so the brief's no-change outcome applies: no `data/destinations`
or `data/verification` file was edited, no count moved (2831 of 2843, 43 corrected), and `provenance.ts`,
the snapshots, golden files, README, backend/README, docs/EXAMPLES, docs/ARCHITECTURE, docs/SCHEMA,
CHANGELOG.md and `scripts/web-demo-check.mjs` are unchanged. The new evidence below is for a person and for
the next pass.

## Method

- **What was reachable this time.** `overpass-api.de` answered (Overpass data timestamps 2026-12-26T23:22Z to
  23:53Z for the combined queries); Photon (`photon.komoot.io`) answered (a few names got HTTP 400 on burst);
  DBpedia (`dbpedia.org/sparql`, `dbpedia.org/data/...`, `lookup.dbpedia.org`) answered; **QLever**
  (`qlever.dev/api/wikidata`, the Wikidata truthy graph) answered one label/P625/P31 query at 2026-12-26
  23:44Z and then refused with 429 (the shared anonymous budget, "retry in ..." and then nginx 429), so no
  second Wikidata read was made; `wikipedia.org`, `wikidata.org` and `nominatim.openstreetmap.org` are
  still unreachable (DNS); WebSearch returned a backend error and WebFetch refused `wikidata.org`, so neither
  tool was usable. The r41 official-site reads (visitmorocco.com, visitTrinbago, ntb.gov.np, miteleferico.bo)
  stand; `visitbali.id` answers but its search page is a 404 and indonesia.travel's Sanur URL is a 404, and
  no official page with a coordinate was found.
- **New this pass: the GeoNames country dumps.** `https://download.geonames.org/export/dump/<CC>.zip` (the
  country files built 2026-12-26, CC BY 4.0) for the ten countries the 12 sights are in — ID (Indonesia),
  TT (Trinidad and Tobago), NP (Nepal), TH (Thailand), TJ (Tajikistan), CO (Colombia), IT (Italy), BO
  (Bolivia), MA (Morocco) and CN (China) — downloaded to a temp directory and searched locally by name and
  alternate names and by distance to each file point. The GeoNames search page HTML gave the US matches
  (`geonames.org/search.html?q=Coconut+Grove&country=US`, 36 markers) and repeated the CN ones. The dumps
  list every feature a GeoNames name search ranks below its top 15 — which is how the one real find below
  (Varzob gorge) was missed by r41.
- **OpenStreetMap.** One Overpass query per place-based sight around its file point (radius 500 m to 12 km,
  by kind and by name), plus a query around the GeoNames Varzob gorge point, parsed with the repo's
  `distanceM`. All names and tolerances were checked with the repo's own `toleranceClass` and `namesMatch`
  (`scripts/verify/match.mjs`) and the kind table in `scripts/verify/osm-match.mjs`.
- **Dates.** This pass ran on 2026-12-27 early morning HKT, which is 2026-12-26 UTC; the GeoNames files are
  the 2026-12-26 build and the Overpass data timestamps are 2026-12-26T23:xxZ.

## New evidence this pass (none of it settles a sight)

- **bali-sanur-beach** (file point -8.6835, 115.2655; area tolerance 1 km) — the ID dump has exactly two
  beach entries (T BCH) near the file point: **7350989 "Sanur"** (alternate names "Sanur Beach" (en), "Pantai
  Sanur" (id)) at -8.67462, 115.26405, **1000.2 m** north (0.2 m outside the 1 km tolerance, unchanged from
  r41), and **7350990 "Sindhu"** (alternate names "Pantai Sindhu", "Sindhu Beach") at -8.68430, 115.26450,
  **141.4 m** from the file point. The second is a different-named beach section (Sindhu) of the Sanur
  shore; under the name rules "Sanur Beach" against "Sindhu Beach" shares only the generic word "beach"
  (Dice 0.5, no distinctive word) and "Sindhu" / "Pantai Sindhu" share none, so it does not name the sight.
  Overpass (2026-12-26T23:22Z) still shows the beach unnamed (relation 9811086 centre 931.3 m; way 593854275
  941.9 m); Photon for "Sanur Beach" and "Pantai Sanur" returns resorts, restaurants and a street, no
  natural=beach named Sanur. Wikidata Q1789991 "Sanur Beach" (beach) P625 -8.683333, 115.266667 is 129.6 m
  away but a whole-arc-minute point (precision 0.0167 deg per r27), too coarse. No fine source point within
  1 km names the sight; stays unconfirmed by 0.2 m.
- **port-of-spain-tamana-caves** (file point 10.35, -61.1833; area tolerance 1 km) — the TT dump has no
  cave feature and no "Tamana Caves" entry at all (the only cave in Trinidad and Tobago is Saut d'Eau Cave,
  far to the west); it lists Mount Tamana (3573636, T HLL, 10.46524, -61.20062), Tamana Hill (3573633, T HLL,
  10.46814, -61.19655), Guaico Tamana (P PPL) and Ward of Tamana. Overpass (2026-12-26T23:30Z) within 7 km
  of the OSM peak Mount Tamana (node 13384555487, 10.46905, -61.19444) finds only peaks, the Tamana roads
  (Tamana Hill Road, Tamana Section 2 Road, Guaico Tamana Road, Tamana Road) and no natural=cave* or
  tourism=cave_entrance. The file point is 13.3 km south of the OSM peak (12.95 km from GeoNames Mount
  Tamana). DBpedia's "Tamana caves" article (owl:sameAs Q7680675) carries geo 10.35, -61.1833 — the same
  whole-arc-minute point as the file point — while its text places the caves on Mount Tamana's northern
  slope. Still flagged as a wrong file point for a person.
- **fez-souk-el-attarine** (file point 34.0648, -4.9745; area tolerance 1 km) — the MA dump has **10992693
  "Leattarine"** (P PPLX, section of populated place) at 34.06618, -4.97527, **169.0 m** from the file point:
  the Attarine quarter, not the souk. Its name is one token ("leattarine"), so it does not match "Souk
  el-Attarine" (Dice 0; "Attarine" alone would also fail the kind rule), and a section of populated place is
  not a kind a market can be. Overpass (2026-12-26T23:36Z) within 900 m lists 34 marketplace objects; the
  named ones are Kessaria (way 575930179, 26 m), Souk el Henna (node 2312523280, 93 m), Fondouk Tazi, Qaat
  Smen, Kessaria Sarrajine and the tanneries — none named Attarine. The only Attarine-named OSM objects are
  the Al-Attarine Madrasa (relation 8164757, 93 m, place_of_worship) and a history board node 11309973079
  "Souk Âttarine" (66.2 m, tourism=information, in the NEVER list, and the word is in `description` not
  `name`). The Wikidata label query (23:44Z) found no item for "Souk el-Attarine", "Souk el Attarine" or
  "Attarine". Stays unconfirmed.
- **miami-coconut-grove** (file point 25.7286, -80.242; area tolerance 1 km) — GeoNames US has **4151460
  "Coconut Grove"** (P PPL, populated place, population 20,076, alt "Bay Heights") at 25.71260, -80.25699,
  **2328.1 m** south-west (outside 1 km). Its published bbox (25.69461-25.73059 N, -80.27696 to -80.23703 E)
  does cover the file point, but a bbox is not a point. The other 33 GeoNames "Coconut Grove" matches within
  6 km are places and POIs — Coconut Grove School (113 m), Library (245 m), Post Office (323 m), Sailing
  Club Marina (396 m), Bay Front Park (407 m), Mini Park (676 m), hotels, the Convention Center, the
  Playhouse, the stations — none the neighbourhood; the populated place is the only settlement entry.
  Overpass (2026-12-26T23:36Z) within 4 km finds no place or boundary object named Coconut Grove (the
  Dinner Key neighbourhood node 4587815805 is 732 m east); Wikidata Q1018680 (neighborhood) P625 25.716667,
  -80.25 is 1550.1 m south-west (outside 1 km; 833.6 m from the GeoNames point), and Q5139824 is the
  Metrorail station 1282.5 m north. Stays unconfirmed.
- **kathmandu-nagarkot** (file point 27.715, 85.52; point tolerance 400 m) — the NP dump has **1283018
  "Nagarkot"** (P PPLA4, 27.71522, 85.52075) at 77.8 m, the settlement (a populated place cannot stand for a
  viewpoint), the Nagarkot wards (7800118, 7814010-7814018, 10316847), a Nagarkot locality (8010269) and two
  hotels; no viewpoint, tower or attraction feature. Overpass (2026-12-26T23:30Z) within 6 km lists every
  tourism=viewpoint: 4430216290 "End of Nagarkot Panoramic hiking trail" 1018.7 m, 1492203719 (unnamed)
  1021.6 m, 13716324301 "180° Viewing Point of Himalayas" 1187 m, 6002021097 "Panoramic view" 1595 m, and
  the named tower node 1398437048 "Nagarkot Tower" / "Nagarkot Trigonometry Tower" (tourism=viewpoint,
  man_made=tower) 2538.6 m beside the peak node 5554725036 (2.55 km); the hamlet node 316984476 is 391.2 m.
  Nothing of the viewpoint kind lies within 400 m. DBpedia "Nagarkot" 27.7236, 85.5247 (1.06 km) and Wikidata
  Q1025470 (village; ward) 27.718333, 85.518055 (417.1 m) are the settlement. Stays unconfirmed.
- **phuket-phang-nga-bay** (file point 8.2833, 98.6; area tolerance 1 km) — the TH dump has **1151463 "Ao
  Phangnga"** (H SD sound; alt "Panga Bay", "Phuket Bay") at 8.26667, 98.55, **5804.3 m** south-west, and
  nothing else named for the bay within 15 km (the nearest other bays are Ao Nao 3.6 km, Ao Ton To 4.7 km,
  Ao Muang 5.2 km). Overpass (2026-12-26T23:35Z) within 12 km finds the OSM bay node 2463498683 "Phang Nga
  Bay" (natural=bay, wikidata Q717765) at 8.29167, 98.55277, **5279.6 m** away, and the Ao Phang-nga
  National Park boundary 8.57 km. Wikidata Q717765 P625 8.283333, 98.6 and DBpedia's point 8.2833, 98.6 are
  the file point (whole arc-minutes). No finer point within 1 km. Stays unconfirmed.
- **dushanbe-varzob** (file point 38.7736, 68.8178; area tolerance 1 km) — **the one real new find**: the TJ
  dump has **1220193 "Varzobskoye Ushchel'ye"** (T GRGE, gorge; elevation ~2277 m; whole arc-minutes, 38°44′00″N
  68°52′00″E) at 38.73333, 68.86667, **6165.2 m** south-east of the file point. r41's GeoNames name search
  did not show it (its top 15 ranks other Varzob entries); the dump does. It is beyond the 1 km area
  tolerance (and beyond 3 km), it is a coarse whole-arc-minute point, and it is the only source for it:
  Overpass (2026-12-26T23:53Z) around the gorge point finds only a waterfall node 8093197417 (1.9 km) and the
  Varzob river way 338108613 (2.6 km), no valley or gorge; the Wikidata label query found no "Varzob Gorge";
  DBpedia lookup for "Варзобское ущелье" returns only Darial Gorge and Boom Gorge. The file point is the
  village Varzob (GeoNames 1220197 P 38.77369, 68.81776, 10.6 m; OSM village node 2503858409 197 m; Wikidata
  Q2997247 2.3 m). Stays unconfirmed.
- **shanghai-french-concession** (file point 31.2046, 121.4385; area tolerance 1 km) — the CN dump and the
  GeoNames search page have **12060793 "Shanghai French Concession (historical)"** (P PPLH, historical
  populated place) at 31.23315, 121.48618, **5535.0 m** north-east; its bbox (31.21516-31.25114 N,
  121.46514-121.50722 E) does not contain the file point. The only other match is 12070093 "French Police
  Station (historical)" 6061.9 m. Wikidata Q2571993 (P625 31.223, 121.469) is 3549.5 m north-east and
  1985.5 m from the GeoNames point — the two sources do not agree on one point and neither is within
  tolerance. Overpass (2026-12-26T23:36Z) within 4 km finds no district named 法租界 or French Concession,
  only the former courthouse 2.64 km, a former police-station building 1.3 km and today's 街道 subdistricts;
  Wukang Mansion (way 293434151), which the blurb names, is 493 m from the file point. Stays unconfirmed.
- **cartagena-la-boquilla-mangroves** (file point 10.4786, -75.4925; point tolerance 400 m) — the CO dump
  has **3679730 "La Boquilla"** (P PPL, 10.47931, -75.49195) at 99.2 m — the fishing village, not the
  mangroves — and 3679729 "Boca La Boquilla" (H INLT, alt "Boca de la Cienaga de La Virgen") at 10.48333,
  -75.5, 974.2 m, and 3667242 "Ciénaga de Tesca" (H LGN, alt "Cienaga de La Virgen") at 10.4252, -75.50537,
  6102.3 m; no mangrove feature. Overpass (2026-12-26T23:35Z) within 2.5 km still shows the mangrove scrub
  nature reserves as unnamed leisure=nature_reserve ways (108210807 280.5 m, 108210812 389 m, 108211408,
  108211397, 112550621); the named reserve relation 2250405 "Mangle" is 1392 m, the named tunnel attraction
  "Quebrada Tunel de la Felicidad" 1828 m (and Tunel hacia Punta Icaco 2274 m, La cueva del manglar 2487 m).
  Wikidata Q113665723 "La Boquilla" (human settlement) is 373.4 m, Q5770988 "Ciénaga de la Virgen" (lagoon)
  3649.7 m. The unnamed reserves within 400 m remain a policy question for a person; stays unconfirmed.
- **fez-cooking-class** — a class with no venue or operator named in the record or blurb; no source to place
  it; nothing new this pass. Stays unconfirmed.
- **la-paz-mi-teleferico** (file point -16.5, -68.15; point tolerance 400 m) — the BO dump has no teleférico
  or cable-car feature at all: only "Estación El Alto" (S RSTN) 1777.3 m and "Estación Kenko" (S RSTN)
  9130.5 m. Overpass and Wikidata stand as in r41 (Q16472522, the network, P625 -16.5, -68.15 is the file
  point, whole arc-minutes); a ten-line network has no single point and the schema has no network anchor.
  Stays unconfirmed.
- **venice-gondola-ride** (file point 45.4339, 12.3369; point tolerance 400 m) — the IT dump has **12689446
  "Traghetto Gondole Molo"** (H DCK, dock; note "Eine Überfuhrstelle (Traghetto)") at 45.43316, 12.33998,
  254.0 m — a traghetto (public gondola ferry) landing, not the sight: the name does not match "Gondola
  Ride", the kind is a dock, and the record names no operator. Stays unconfirmed.

## For the owner / lead (not changed here)

- **port-of-spain-tamana-caves** needs a person: the file point is the article's own whole-arc-minute
  coordinate (10.35, -61.1833), 13.3 km south of Mount Tamana; the caves are on the northern slope and no
  source gives the entrance.
- **dushanbe-varzob**: the file point is the village Varzob (GeoNames 1220197); GeoNames' only gorge entry
  "Varzobskoye Ushchel'ye" (1220193, T GRGE) is 6.2 km east-south-east at 38.73333, 68.86667, a whole-arc-minute
  point with no second source. A person may decide whether the sight is the village/road valley or that gorge
  (and would then need a finer second source).
- **bali-sanur-beach**: GeoNames 7350989 "Sanur" is 0.2 m outside the 1 km tolerance; the file point sits
  about 112 m offshore (r39); GeoNames 7350990 "Sindhu" (141 m) is a section beach with a different name;
  Wikidata Q1789991 and the Wikipedia point are whole-arc-minutes.
- **miami-coconut-grove**: the GeoNames populated place 4151460 point is 2.33 km south-west but its published
  bbox covers the file point; a person may decide whether a bbox may stand for a neighbourhood (no precedent
  in `data/verification` for bboxes as points).
- **shanghai-french-concession**: GeoNames' historical concession is 5.5 km north-east and Wikidata's is
  3.55 km north-east (1.99 km from each other); the dataset point is at Wukang Road, which the blurb names;
  a former district has no single point.
- **fez-souk-el-attarine**: GeoNames "Leattarine" (PPLX) is the quarter 169 m away; the OSM "Souk Âttarine"
  history board is 66 m away (tourism=information, NEVER); no named souk object exists in OSM.
- The unnamed OSM areas at Sanur (beach relation 9811086, centre 931 m) and La Boquilla (reserve ways 280-554 m)
  remain a policy question for a person.

## Gates

Run in the worktree for the light checks and in the cache copy `~/.cache/vibe-r13/r42-trip-verify` (rsync
of the worktree, `node_modules` symlinked from the main checkout; Node 24.22.0) for the script tests.

- `node scripts/verification-status.mjs --strict`: **2831 / 2843 (100%), 43 corrected**, exit 0; `--list` names
  the same 12 ids in 10 files (unchanged).
- `npm run validate:data`: OK, 202 destinations, 2843 points of interest in 69 file(s), phrasebook 58
  languages in 142 of 144 countries (unchanged).
- `npm run test:scripts`: **189/189** (incl. `docs-counts.test.mjs` 8/8).
- Leak scan of `git diff main...HEAD` for home-directory paths, usernames and e-mail patterns: clean (the
  only absolute paths are the `~/.cache/...` placeholders above).
- Not re-run, because no code, data, snapshot or count changed (no test churn on a no-change pass): build,
  typecheck, backend / UI / Worker tests, examples, smoke, web:check.
