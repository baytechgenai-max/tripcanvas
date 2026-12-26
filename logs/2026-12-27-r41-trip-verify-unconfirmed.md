# 2026-12-27: the 13 sights still unconfirmed after r39 (branch `r41/trip-verify-unconfirmed`)

Goal: settle as many as can honestly be settled of the 13 sights that `node scripts/verification-status.mjs --list`
still listed on the r40 tree (2830 of 2843 verified; the 13 left by the r39 pass,
`logs/2026-12-26-r39-trip-verify-sights.md`). Rules: `data/SCHEMA.md` and `scripts/verify/` (400 m single site, 1 km
area, 3 km large area; name rules; OSM kind table; a source point must be fine enough; OSM never moves a sight; a
correction needs two independent sources agreeing on a better point; unnamed OSM areas are a policy question, not
something a pass can decide). Tamana Caves stays flagged as a wrong file point for a person. Nothing outward-facing;
no city added, no tool code changed.

## Method

- **What was reachable this time.** Overpass answered on `overpass-api.de` (data timestamp 2026-12-26T21:59:54Z for
  the combined query and 2026-12-26T22:14:01Z for La Paz); `wikipedia.org` and `wikidata.org` still time out and
  QLever (`qlever.dev/api/wikidata`, `qlever.cs.uni-freiburg.de`) answered HTTP 429 — its anonymous query budget
  (600 s per 3600 s, shared client) was used up, "retry in ~450 s" — so **no new Wikidata read was made**; DBpedia
  SPARQL and `lookup.dbpedia.org` answered; **GeoNames place pages and the GeoNames name search**
  (`geonames.org/search.html`, whose page embeds the markers as JSON) answered after retries (it answers 503 "site
  is busy" under burst); search engines are not usable from this machine (Bing served an unrelated Chinese page for
  every query) and the WebSearch / WebFetch tools are unavailable, so official sites were searched through their
  own search or WordPress REST API: `visitmorocco.com`, `visittrinbago.tt` (visitTrinidad), `ntb.gov.np` (Nepal
  Tourism Board), `forestry.gov.bn` (Brunei Forestry Department), `miteleferico.bo` (script-rendered only),
  `coconutgrove.com` (behind an Anubis bot check).
- **OpenStreetMap.** One combined Overpass query around all 13 file points (plus a La Paz-only query for the
  cable network), parsed with the repo's `distanceM` and `toleranceClass` from `scripts/verify/match.mjs`.
- **GeoNames.** Name searches for every sight's name and local variants (Peradayan/Perdayan/Patoi, Attarine,
  Coconut Grove, Tamana, Nagarkot, Sanur, Phang Nga Bay/Phangnga, Varzob, La Boquilla/Cienaga de la Virgen,
  Teleferico, French Concession). This is where the one new find came from.
- **Notes and dates.** This pass ran on 2026-12-27 early morning HKT, which is still 2026-12-26 UTC. The `checked`
  field carries **2026-12-26** because `npm run validate:data` rejects a `checked` date later than today's UTC date
  (`todayIso` in `scripts/validate-data.mjs` is the UTC date); the note prefixes read `(2026-12-27, r41)`.

## Result

| | |
|---|---|
| Verified sights | 2830 -> **2831 of 2843 (100% by rounding)**, 43 corrected |
| Of these 13 | **1 settled** (confirmed), **12 still unconfirmed** |
| Remaining list | 12 ids in 10 files |

## Confirmed (1)

1. **bandar-seri-begawan-peradayan — confirmed** at 4.75, 115.1667 (point unchanged).
   [GeoNames 1820279 "Hutan Simpan Perdayan"](https://www.geonames.org/1820279/hutan-simpan-perdayan.html)
   (alternate name **"Peradayan Forest Reserve"**; feature class L, code RESF, forest reserve; Temburong, Brunei)
   gives **4.74340, 115.17322**, about **1.03 km** from the file point — inside the 3 km tolerance for a large area
   ("Forest Reserve" in the name, `toleranceClass` = large). The entry's edit history (2026-03-10) records the
   rename from "Peradayan Forest Reserve" to "Hutan Simpan Perdayan" and a move of 1.03 km to this point. The point
   lies between the two peaks the blurb names: OSM Bukit Patoi (node 13835046031, 4.74614, 115.17920) 1.45 km
   north-east and OSM Bukit Peradayan (node 13835046032, 4.72543, 115.16558) 2.7 km south. OpenStreetMap still has
   no object for the reserve (Overpass, 2026-12-26T21:59Z data: no boundary=protected_area, no leisure=nature_reserve,
   no named reserve; the file point sits in an unnamed natural=wood multipolygon). For a person: the Brunei Forestry
   Department's "Parks of Interest" page lists the Temburong forest recreation park as **Bukit Patoi (997 ha)**
   without a coordinate and does not use the name Peradayan. No data value changed: the file point stays where it
   was, now backed by a named, fine source point within tolerance.

## Still unconfirmed (12)

Each record now carries the r41 evidence appended to its note.

- **New source point, but 0.2 m outside the tolerance (1) — for a person:**
  - **bali-sanur-beach**: GeoNames
    [7350989 "Sanur"](https://www.geonames.org/7350989/sanur.html) (alternate names "Sanur Beach" (en), "Pantai
    Sanur" (id); feature class T, code BCH, beach) gives -8.67462, 115.26405, at the northern end of the same
    beach — **1000.2 m** from the file point, i.e. **0.2 m outside the 1 km area tolerance** (`distanceM` 1000.2,
    tolerance 1000). Overpass (2026-12-26T21:59Z) still shows the beach unnamed (relation 9811086; way 593854275
    942 m north). Stays unconfirmed: the tolerance is the rule, and the file point is still about 112 m offshore
    (r39). A person may wish to move the sight onto the sand or accept the GeoNames point.
- **Wrong file point, now also confirmed from the official tourism board (1):**
  - **port-of-spain-tamana-caves**: the official visitTrinbago attraction page "Mount Tamana"
    (`visittrinbago.tt/attractions/mount-tamana`, read 2026-12-27 through the site's WordPress REST API) says the
    caverns are "located on its northern slope", "Off Tamana Road, Sangre Grande", and gives no coordinate (its
    "View on Map" link is a Google Maps short link that does not resolve from here). Overpass
    (2026-12-26T21:59Z) within 6 km of the OSM peak Mount Tamana (node 13384555487, 10.46905, -61.19444) finds no
    natural=cave_entrance, tourism=cave_entrance or natural=cave — only the peak and the Tamana roads. The file
    point 10.35, -61.1833 is 13.3 km south of the mount; still left for a person to place on the northern slope.
- **No object named for the sight and no source point within tolerance (7):**
  - **fez-souk-el-attarine**: `visitmorocco.com` search for "Attarine" returns only a Marrakech souks article;
    Overpass within 400 m still lists only the marketplaces way 575930179 "Kessaria" (25 m), node 2312523280
    "Souk el Henna" (95 m) and unnamed amenity=marketplace ways and relations.
  - **miami-coconut-grove**: GeoNames name search for "Coconut Grove" (Florida) returns no neighbourhood or
    populated-place entry — only parks, schools, hotels, marinas, a library and the Metrorail station (nearest,
    "Coconut Grove Bay Front Park" at 25.72593, -80.23922, 407 m); Overpass within 2 km finds no boundary or place
    object named Coconut Grove ("Dinner Key" neighbourhood node 4587815805 is 732 m east).
  - **kathmandu-nagarkot**: the Nepal Tourism Board page "Nagarkot Sunrise & Sunset View"
    (`ntb.gov.np/en/nagarkot-sunrise-and-sunset`) mentions the view tower and gives no coordinate; GeoNames name
    search for "Nagarkot" returns only wards and two hotels; Overpass within 600 m finds no tourism=viewpoint.
  - **phuket-phang-nga-bay**: GeoNames name search for "Phang Nga Bay" returns only "Ao Phangnga" (sound, 1151463)
    at 8.26667, 98.55, 5.8 km south-west; Overpass within 4 km finds no natural=bay (nearest "Ao Nao" node
    5891949355, 3.7 km south-east).
  - **dushanbe-varzob**: GeoNames name search for "Varzob" (Tajikistan) lists only the populated place 1220197
    (38.77369, 68.81776, the file point), the stream, the district, the canal and a hydroelectric plant; Overpass
    within 2.5 km finds no natural=valley or natural=gorge; DBpedia lookup for "Varzob Gorge" and "Варзобское
    ущелье" returns no such article.
  - **shanghai-french-concession**: DBpedia's "Shanghai French Concession" article carries no coordinate; Overpass
    within 600 m finds no object named 法租界 or French Concession; Wikidata was not readable today (QLever rate
    limit), the r39 reading of Q2571993 (3.55 km north-east) stands.
  - **cartagena-la-boquilla-mangroves**: GeoNames has no entry for the mangroves (nearest "Boca La Boquilla" inlet
    at 10.48333, -75.5, 974 m, and "Cienaga de Tesca" lagoon at 10.4252, -75.50537, 6.1 km); Overpass within
    500 m still shows the mangrove scrub nature reserves as unnamed leisure=nature_reserve ways (108210807 285 m,
    108210812, 108211397, 108211408, 112550621) — the unnamed-area rule is a policy question for a person.
- **No single place (3):**
  - **fez-cooking-class**: no venue or operator named in the record or blurb; no point to verify.
  - **la-paz-mi-teleferico**: the operator's site `miteleferico.bo` serves only a script-rendered app; Overpass
    (2026-12-26T22:14Z) around La Paz finds the lines as route=aerialway relations (e.g. 4043211 Línea Roja), the
    stations and the operator's office (relation 8703331, 1.29 km), with one route_master in the area (9817279, a
    bus route) and none for the cable network; a ten-line network has no single point and the schema has no network
    anchor.
  - **venice-gondola-ride**: Overpass around San Marco still finds only the rejected tourism=attraction node
    11951742170 "Gondola Ride" (370 m), node 11951884769 "Gondola spot" (258 m) and gondola traghetto crossings
    (way 952112466 "Gondola Traghetto Dogana", 244 m); no operator named, no single point.

## Counts updated (2830 -> 2831 of 2843; 13 -> 12 unconfirmed)

- `data/verification/*.json`: 13 records (1 confirmed with the GeoNames source, 12 unconfirmed with the r41 note
  appended; all `checked` 2026-12-26).
- `backend/src/engine/provenance.ts` (`VERIFIED_SIGHTS` 2830 -> 2831).
- `backend/test/snapshots/live-off.json` (regenerated with `UPDATE_SNAPSHOTS=1`: 9 x `verifiedSights` and 9 x the
  data note; identical after normalising those two strings), `backend/test/golden/cli-plan-kyoto.html`
  (`UPDATE_GOLDEN=1`: one disclaimer line). The frontend snapshot carries no sight count.
- README (both places), `backend/README.md`, `docs/EXAMPLES.md` (5), `CHANGELOG.md` (data note),
  `scripts/web-demo-check.mjs`, STATUS.md (a new `_Last updated` line and Data row, the MCP surface data-note quote,
  a Recent changes bullet, Known gaps 1). `docs/ARCHITECTURE.md` quotes no sight count.

## Gates

Run in the worktree with `node_modules` symlinked from the main checkout (Node 24.22.0, `nice -n 19`; load ~11-14).

- `npm run build`: OK; view `dist/index.html` 358.69 kB (106.35 kB gzip); server `dist/index.js` 480.8 kB.
- `npm run typecheck`: clean (backend and frontend).
- `npm run validate:data`: OK, 202 destinations, 2843 points of interest in 69 file(s), phrasebook 58 languages in
  142 of 144 countries.
- `node scripts/verification-status.mjs --strict`: **2831 / 2843 (100%), 43 corrected**, exit 0 (was 2830 / 2843,
  43 corrected, 13 unconfirmed). `--list` now names 12 ids in 10 files.
- `npm run test:scripts`: 189/189 (incl. `docs-counts.test.mjs` 8/8).
- `npm test -w backend`: 670/670. `npm run test:ui`: 210/210. `npm run test:worker`: 5/5.
- `npm run examples`: `EXAMPLES OK`.
- `npm run smoke`: `SMOKE OK` (22 tools listed, view resource 350 kB).
