# 2026-12-23: Lusaka, Harare and Maputo, the first cities of Zambia, Zimbabwe and Mozambique (branch `r22/cities-africa`)

Three new destinations in three countries the dataset did not have: **Lusaka (Zambia)**,
**Harare (Zimbabwe)** and **Maputo (Mozambique)**, in
`data/destinations/africa-zambia-zimbabwe-mozambique.json`. 15 sights each (45 in all); every
sight is recorded `confirmed` in `data/verification/africa-zambia-zimbabwe-mozambique.json`, and
the method, sources and editorial notes are in `data/sources/2026-12-23-r22-cities-africa.json`
(retrieved 2026-12-23).

| | Before (`62c2e99`) | After |
|---|---|---|
| Countries | 118 | 121 |
| Cities | 175 | 178 |
| Sights | 2438 | 2483 |
| Verified against an outside source | 2360 (96.8%) | 2405 (96.9%) |
| Corrected | 28 | 28 |

Lusaka: Lusaka National Museum, Freedom Statue, Embassy Park Presidential Burial Site, Chilenje
House 394, Cathedral of the Holy Cross, Child Jesus Cathedral, Cairo Road, National Archives of
Zambia, Oliver Tambo Heritage House, Kabwata Cultural Village, Soweto Market, Kalimba Reptile
Park, Munda Wanga Botanical Gardens, Lilayi Elephant Nursery, Lusaka National Park.
Harare: National Heroes' Acre, National Gallery of Zimbabwe, Zimbabwe Museum of Human Sciences,
Eastgate Centre, Sacred Heart Cathedral, Cathedral of St Mary and All Saints, Africa Unity Square,
Harare Gardens, National Botanic Garden, Mukuvisi Woodlands, Chapungu Sculpture Park, Balancing
Rocks, Mbare Musika, National Archives of Zimbabwe, Lake Chivero Recreational Park.
Maputo: Maputo Central Railway Station, Fort Nossa Senhora da Conceição, Cathedral of Our Lady of
the Immaculate Conception, Casa de Ferro, Praça da Independência, Maputo City Hall, Maputo
Central Market, Museu de História Natural, Tunduru Gardens, Museu da Revolução, Museu Nacional
de Arte, Vila Algarve, Maputo–Katembe Bridge, Praça dos Heróis Moçambicanos, Inhaca Island.

25 of the 45 sights are free public places (`0` in the file and `free public place` in the
source record); the other 20 carry editorial estimates (`estimate`).

## Method

- **Sources reachable.** On 2026-12-23 `en.wikipedia.org` and `www.wikidata.org` did not resolve
  from this machine (DNS answered with wrong addresses, e.g. 31.13.x and 103.102.166.224; the
  real Wikimedia address answered TCP but stalled at the TLS handshake), and so did
  `nominatim.openstreetmap.org`. Reachable: the **QLever Wikidata index**
  (`https://qlever.cs.uni-freiburg.de/api/wikidata`, a mirror of Wikidata with P625, labels,
  descriptions and the enwiki sitelinks), the **Overpass API** (`overpass.openstreetmap.fr`;
  overpass-api.de was at capacity and kumi.systems had no database), Open-Meteo and the World
  Bank API. This is the round-21 method (Wikidata P625 of the English Wikipedia item) read
  through the mirror; 10 sights take the point of their OpenStreetMap object instead (the 8
  whose Wikidata item has no P625, and 2 where the OSM object is the better point; see below).
- **Centres:** Wikidata Q3881 Lusaka (-15.4167, 28.2833), Q3921 Harare (-17.8292, 31.0522),
  Q3889 Maputo (-25.9689, 32.5733).
- **Sight coordinates:** 35 sights from Wikidata P625: 30 of the item linked to the English
  Wikipedia article, and 5 of the item itself (Munda Wanga Environmental Park in Lusaka; the
  Museu de História Natural, Museu da Revolução, Museu Nacional de Arte and Praça dos Heróis
  Moçambicanos in Maputo have a Wikidata item and P625 but no English article). 10 from their
  OpenStreetMap object: Lusaka National Museum (way/288801150), Freedom Statue
  (node/1150426134), Kabwata Cultural Village (way/551772102), Soweto Market (way/101226136),
  Kalimba Reptile Park (way/157390183), Lilayi Elephant Nursery (way/591706234), Harare Gardens
  (node/10795058908), Africa Unity Square (way/25821085) — the 8 whose Wikidata item has no
  P625 — plus Lusaka National Park (relation/9465845, the mapped park that carries
  wikidata=Q22080882; its centre is 4.5 km from the item's P625 point, and the park is about
  10 km across) and the National Archives of Zimbabwe (node/5397707516, on Ruth Taylor Road
  with the archive website; the item's P625 point is 4.5 km away in Borrowdale). A cross-check
  of every Wikidata point against the nearest similarly named OSM object found the rest within
  830 m (the big parks and reserves) or 120 m (the rest). Each file point is its source point
  rounded to 4 decimals (0 m); the verification note gives the source, the P625 or OSM point
  and the tolerance class (400 m single site, 1 km area, 3 km large area).
- **Climate:** Open-Meteo ERA5 archive at the centre, 2015-2024, the same query as round 21:
  mean daily maximum per month and mean days with at least 1 mm (count scaled to a 30.4375-day
  month). Grid elevation 1280 m (Lusaka), 1481 m (Harare), 23 m (Maputo).
- **Daily costs:** the tiers of an anchor city already in the dataset, scaled by the World Bank
  2024 price level `PA.NUS.PRVT.PP / PA.NUS.FCRF` (the round-19 method):
  Lusaka from Windhoek, 0.28917 / 0.39944 = 0.724 (budget $58, mid $149, luxury $482 a day);
  Maputo from Cape Town, 0.39263 / 0.42021 = 0.934 (budget $77, mid $201, luxury $654).
  Harare takes Lusaka's tiers (factor 1.0): Zimbabwe has no 2024 value in the World Bank series
  (the last is 2021, during hyperinflation). Round 21 scaled Moscow by the raw
  `PA.NUS.PRVT.PP` ratio; that ratio cannot be compared across currencies here (the metical
  factor 25.09 against the rand 7.70 would make Maputo 3.3 times Cape Town), so the price-level
  ratio is used and said so in the source record. The anchor tiers are planning estimates.
- **Sight costs, durations, best times, tags, taglines, blurbs and tips are editorial.** No
  closing days are set, so the planner does not avoid a museum's weekly closing day (the same
  known gap as round 21). `closedDays` is the next improvement.
- **Tests:** `backend/test/limits.test.ts` requires every sight id to be shorter than 50
  characters (`id.length * 4 < 200`); the Maputo cathedral's id was shortened to
  `maputo-cathedral-of-the-immaculate-conception` (44) to fit.

## Counts updated

`backend/src/engine/provenance.ts` (VERIFIED_SIGHTS 2405, TOTAL_SIGHTS 2483), README (three
places and an About-the-data bullet for the three cities), `backend/README.md`,
`docs/EXAMPLES.md` (the disclaimer line and the October explore header, 47 -> 49 matches; the
top five are unchanged), `docs/ARCHITECTURE.md` (178 cities), `scripts/web-demo-check.mjs`
(2405 of 2483), the two `live-off` snapshots (re-recorded on purpose with `UPDATE_SNAPSHOTS=1`:
the covered-cities list, the data note, `dataQuality` and the explore match counts 175 -> 178
change; no plan changes), `STATUS.md`.

## Gates

Run from a copy under `~/.cache/vibe-r13/r22-cities-africa` (esbuild and tsx hang under
`~/Documents`), Node 24.22.0. The shared queue was blocked: `heavy.sh trip` waited with the
1-minute load at 147-227 for several minutes (three other `heavy.sh trip` jobs were already
waiting and no slot opened), so the gates below were run directly at `nice -n 19` in the cache
copy, as the brief allows.

- `npm run validate:data`: OK, 178 destinations, 2483 points of interest in 49 files.
- `node scripts/verification-status.mjs --strict`: OK, 2405 / 2483 (97%), 28 corrected.
- `npm run typecheck`: clean (backend and frontend).
- `npm run build`: OK; view `dist/index.html` 336.28 kB (101.40 kB gzip), server
  `dist/index.js` 219.9 kB.
- `npm run examples`: OK, all 8 blocks (`explore_destinations` October header 47 -> 49 matches).
- `npm test`: backend 318/318, view 125/125, scripts 136/136, Worker 5/5.
- `npm run web:build`: no leaks, 121 chunks; `dataset-index.js` 26.8 kB gzip against its 30 kB
  budget (26.3 kB with 175 cities), largest chunk `us.js` 10.6 kB against 16 kB, first load
  195.3 kB against 200. (`web:check` needs headless Chrome under the browser lock and was not
  run in this round.)

## Not done

- Livingstone (Zambia), Luanda (Angola) and Gaborone (Botswana) were screened but not added: the
  round preferred three fully verified capitals to more partial ones. Livingstone has few
  sights with Wikipedia articles (the falls themselves sit on the Zimbabwe side of the border in
  the articles' coordinates); Luanda and Gaborone have thinner OSM/Wikidata coverage for sights.
- No closing days for any of the 45 sights (same gap as round 21).
- No rail links: none of the three cities has a link in the engine's rail graph (none were
  sourced this round).
- `npm run web:check` and `npm run e2e` (headless Chrome) were not run.
