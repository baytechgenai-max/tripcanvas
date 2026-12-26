# 2026-12-26: St. George's (Grenada), Kingstown (Saint Vincent and the Grenadines), Koror (Palau) and South Tarawa (Kiribati), four more first cities (branch `r39/trip-cities-next`)

Four new destinations in four countries the dataset did not have: **St. George's (Grenada)** in
`data/destinations/americas-grenada.json`, **Kingstown (Saint Vincent and the Grenadines)** in
`data/destinations/americas-saint-vincent.json`, **Koror (Palau)** in
`data/destinations/oceania-palau.json` and **South Tarawa (Kiribati)** in
`data/destinations/oceania-kiribati.json`. 15 sights each (60 in all); every sight is recorded
`confirmed` in `data/verification/americas-grenada.json`,
`data/verification/americas-saint-vincent.json`, `data/verification/oceania-palau.json` and
`data/verification/oceania-kiribati.json`, and the method, sources and editorial notes are in
`data/sources/2026-12-26-r39-cities-next6.json` (retrieved 2026-12-26).

| | Before (`d995168`, 145 rail links) | After |
|---|---|---|
| Countries | 140 | 144 |
| Cities | 198 | 202 |
| Sights | 2783 | 2843 |
| Verified against an outside source | 2769 (99%) | 2829 (100% by rounding; 99.5% exact) |
| Corrected | 42 | 42 |
| Unconfirmed | 14 | 14 |

**Why these four.** The dataset already has every larger first-country candidate that rounds 25-29
screened: Ulaanbaatar, Bishkek, Dushanbe, Yerevan, Tbilisi, Baku, Chisinau, Podgorica, Tirana,
Sarajevo, Skopje, Valletta, Reykjavik, Luxembourg, Nicosia, Port Vila, Honiara, Nuku'alofa, Bandar
Seri Begawan, Thimphu, Vientiane, Phnom Penh, Dhaka, Colombo, Panama City, San Jose, Guatemala
City, Santo Domingo, Port of Spain, Montevideo, Quito, La Paz and Paramaribo are cities; Libreville
(Gabon), Brazzaville (Congo), Praia (Cabo Verde), Monrovia (Liberia), Moroni (Comoros), Djibouti,
Maseru (Lesotho), Bissau, Malabo, São Tomé, Banjul and St John's (Antigua and Barbuda) were
screened and passed over in rounds 27-29. The countries without a city in the dataset that have a
World Bank 2024 price level are, after those, Grenada, Saint Vincent and the Grenadines, Palau,
Kiribati, DR Congo, Burundi, Chad, Central African Republic, Libya, Ukraine, Belarus, Haiti, Mali,
Niger, Burkina Faso and Myanmar. The last eleven are ruled out by travel advice (as recorded in
earlier rounds) and DR Congo likewise (Kinshasa has 1,055 named objects of the kinds used here
within 9 km); Macao is a Special Administrative Region of China. That leaves four countries, on
three continents and two oceans: **Grenada** and **Saint Vincent and the Grenadines** (Eastern
Caribbean), **Palau** (Micronesia) and **Kiribati** (central Pacific). They were screened the same
way as rounds 27-29: named OpenStreetMap objects of the kinds used here within 9 km of the town
(St George's 154, Kingstown 103, Koror 115, South Tarawa 94), and each had enough distinct sights
to fill 15. Koror, not the official capital Ngerulmud (population about 400, with almost no mapped
sights), is Palau's destination: it is the largest town and the base for visitors, and Ngerulmud is
an alias.

Sights, St. George's: Grand Anse Beach, Fort George, Underwater Sculpture Garden, Grenada National
Museum, Market Square, Cathedral of the Immaculate Conception, Fort Frederick, Eric Gairy Botanical
Gardens, St. George's Parish Church, Christ of the Deep, Grand Etang Lake, Grand Etang Forest
Reserve, Annandale Falls, Concord Waterfalls, Seven Sisters Waterfalls. 5 editorial estimates, 10
free public places.

Sights, Kingstown: Fort Charlotte, St George's Cathedral, Assumption Cathedral, Botanical Gardens,
National Trust Old Public Library, Fort Duvernette, Layou Petroglyphs, Sharpes Petroglyphs, Indian
Bay Petroglyphs, War Memorial (Iron Man), Kingstown Market, Indian Bay Beach, Villa Beach, Grand
Bonhomme, Vermont Nature Trail. 3 editorial estimates, 12 free public places.

Sights, Koror: Jellyfish Lake, Belau National Museum, Etpison Museum, Palau Aquarium, Sacred Heart
Church, Nan'yō Shinto Shrine, Ngarachamayong Cultural Center, Belau Art Gallery, Airai Bai, Milky
Way, Natural Arch, Jake SeaPlane, Helmet Wreck, Chandelier Cave, Lake Ngardok. 10 editorial
estimates, 5 free public places.

Sights, South Tarawa: Sacred Heart Cathedral, Bairiki Square, Bairiki Market, Bairiki Public
Library, Itoiningaina Handicraft Center, Tokatarawa Maneaba, Te Taobe Maneaba, St. Paul's
Millennium Church, Beach Red #1, Beach Red #2, Beach Green, U.S. Marine Corps Memorial, NZ
Coastwatchers Memorial, Japanese Control Centre, WWII Bunker. 0 editorial estimates, 15 free
public places. (18 estimates and 42 free public places in all.)

## Method

- **Centres:** the OpenStreetMap place node for each town, which carries the city's Wikidata QID:
  node 246514396 St. George's (Q41547, 12.0535, -61.7518), node 246514507 Kingstown (Q41474,
  13.1562, -61.2280), node 21447751 Koror (Q527748, 7.3433, 134.4767), node 703437318 South Tarawa
  (Q131233, 1.3491, 173.0387), rounded to four decimals. `www.wikidata.org` (and `en.wikipedia.org`)
  were unreachable from this machine on 2026-12-26 (every request timed out), so the Wikidata P625
  points rounds 25-29 used could not be read; the OSM place nodes are the recorded source instead,
  and the QIDs are those tagged on the nodes.
- **Sight coordinates: all 60 from their OpenStreetMap object** (Overpass API, `out center tags`,
  through `overpass-api.de` and the `maps.mail.ru/osm/tools/overpass`, `overpass.private.coffee`
  and `overpass.kumi.systems` mirrors, which returned 429/504 on some queries; those were retried).
  Every OSM object was picked by name near the centre, and its `wikidata` tag recorded where it has
  one (22 of the 60: 10 in St. George's, 4 in Kingstown, 7 in Koror, 1 in South Tarawa). The file
  point is the OSM node's point or the way's centre (Overpass `out center`), rounded to four
  decimals; every file point is 0-7 m from its source point (largest 7 m, two in Koror). The
  verification note gives the OSM object's own name, its tags, the OSM Wikidata tag where present,
  the source point, the distance and the tolerance class (400 m single site, 1000 m area).
  - St. George's: 15 objects — 6 nodes (Underwater Sculpture Garden, Grenada National Museum,
    Christ of the Deep, Annandale Falls, Concord Waterfalls, Seven Sisters Waterfalls) and 9 ways
    (Grand Anse Beach, Fort George, Market Square, Cathedral of the Immaculate Conception, Fort
    Frederick, Eric Gairy Botanical Gardens, St. George's Parish Church, Grand Etang Lake, Grand
    Etang Forest Reserve). Fort George is mapped as a way tagged `place=neighbourhood` +
    `tourism=attraction` covering the fort hill above the Carenage (about 120 m across); the way is
    used and the 1000 m area tolerance applies. Grand Anse Beach, Fort George, Grand Etang and the
    two waterfall sites outside town are 3-9 km from the centre.
  - Kingstown: 15 objects — 5 nodes (Fort Duvernette, Layou Petroglyphs, Sharpes Petroglyphs, War
    Memorial (Iron Man), Grand Bonhomme) and 10 ways (Fort Charlotte, St George's Cathedral, Assumption Cathedral,
    Botanical Gardens, National Trust Old Public Library, Indian Bay Petroglyphs, Kingstown Market,
    Indian Bay Beach, Villa Beach, Vermont Nature Trail). The Fort Charlotte way with
    `historic=fort` is used rather than the bare `historic=yes` way beside it. Layou and
    Grand Bonhomme are 6.8-7.4 km from the centre.
  - Koror: 15 objects — 9 nodes (Palau Aquarium, Nan'yō Shinto Shrine, Belau Art Gallery, Airai
    Bai, Milky Way, Natural Arch, Jake SeaPlane, Helmet Wreck, Chandelier Cave) and 6 ways (Jellyfish Lake, Belau National Museum, Etpison Museum, Sacred Heart Church,
    Ngarachamayong Cultural Center, Lake Ngardok) — 9 nodes and 6 ways. Jellyfish Lake
    (`Ongeim'l Tketau`, `name:en=Jellyfish Lake`) and Lake Ngardok are 23 km from Koror, Airai Bai
    9.4 km, the Milky Way 9.7 km and the Natural Arch 13.6 km; the rest are within 4.2 km.
  - South Tarawa: 15 objects — 6 nodes (Beach Red #1, Beach Red #2, Beach Green, U.S. Marine Corps
    Memorial, NZ Coastwatchers Memorial, Japanese Control Centre) and 9 ways (Sacred Heart
    Cathedral, Bairiki Square, Bairiki Market, Bairiki Public Library, Itoiningaina Handicraft
    Center, Tokatarawa Maneaba, Te Taobe Maneaba, St. Paul's Millennium Church, WWII Bunker). The
    centre is the South Tarawa town node; Bairiki is about 7 km west, Bikenibeu 4 km east, and the
    Betio sights 10-13.4 km west along the atoll.
- **Climate:** Open-Meteo ERA5 archive at the centre, 2015-2024, the same query as rounds 21-22,
  25-29: mean daily maximum per month and mean days with at least 1 mm (count scaled to a
  30.4375-day month). Grid elevation 49 m (St. George's), 7 m (Kingstown), 8 m (Koror), 8 m (South
  Tarawa).
  - St. George's highs 27, 27, 28, 29, 29, 29, 28, 29, 29, 29, 28, 28; rainy days 15, 13, 14, 13,
    15, 21, 23, 23, 20, 21, 23, 19.
  - Kingstown highs 28, 28, 28, 29, 29, 29, 29, 29, 30, 30, 29, 28; rainy days 16, 13, 15, 13, 15,
    20, 23, 23, 20, 21, 23, 16.
  - Koror highs 29 in every month; rainy days 24, 22, 22, 25, 27, 29, 27, 27, 28, 28, 29, 27.
  - South Tarawa highs 28, 28, 28, 28, 29, 29, 29, 29, 29, 29, 29, 28; rainy days 17, 18, 19, 20,
    19, 18, 18, 12, 13, 10, 11, 16.
- **Daily costs:** an anchor city's tiers scaled by the World Bank 2024 price level
  `PA.NUS.PRVT.PP / PA.NUS.FCRF` (the method of rounds 19, 22, 25-29):
  - **St. George's** from Castries: Grenada 1.70258 / 2.7 = 0.6306; Saint Lucia 1.60520 / 2.7 =
    0.5945; factor 1.061. Budget $104, mid $321, luxury $1,041 a day in total.
  - **Kingstown** from Castries: Saint Vincent and the Grenadines 1.70945 / 2.7 = 0.6331; Saint
    Lucia 0.5945; factor 1.065. Budget $105, mid $321, luxury $1,045 a day in total.
  - **Koror** from Malé: Palau 0.99347 / 1 = 0.9935; Maldives 9.45390 / 15.38920 = 0.6143; factor
    1.617. Budget $147, mid $428, luxury $1,795 a day in total.
  - **South Tarawa** from Suva: Kiribati 0.93443 / 1.51536 = 0.6166; Fiji 0.92626 / 2.26830 =
    0.4084; factor 1.510. Budget $121, mid $316, luxury $1,028 a day in total.
  Each tier's four components are scaled and rounded separately, as in rounds 22 and 25-29; the
  anchor tiers are themselves planning estimates.
- Durations, best times, tags, taglines, blurbs and tips are editorial; sight prices are editorial
  estimates or free public places. No closing days are set (the same known gap as rounds 21-29).
  Opening hours recorded in OSM (Belau National Museum, Etpison Museum, Palau Public Library,
  Bairiki Public Library) are in the verification notes. Palau's airport (ROR) is in Airai, a few
  kilometres from Koror; Kiribati's (TRW) is at Bonriki on South Tarawa.
- Tests: every sight id is under 50 characters; the longest is
  `south-tarawa-itoiningaina-handicraft-center` (43). No new alias collides: "Grenada", "St.
  George's", "Saint Vincent and the Grenadines", "Saint Vincent", "Palau", "Ngerulmud", "Kiribati",
  "Tarawa" and "Bairiki" were unused (`invariants.test.ts` resolves every alias to its own city).
  The October explore block in docs/EXAMPLES stays at 53 matches and the same top five: the four
  new cities' mid per-person daily cost (St. George's $161, Kingstown $161, Koror $214, South
  Tarawa $158) is above the $120 cap.

## Left out

- Screened and passed over: Kinshasa (DR Congo, 1,055 named objects of the kinds used here within
  9 km, but travel advice rules it out for now); Bujumbura (Burundi), N'Djamena (Chad) and Bangui
  (Central African Republic) for travel-advice reasons; Libya and Ukraine likewise; Belarus
  (Minsk), Haiti, Mali, Niger, Burkina Faso and Myanmar were already passed over in earlier rounds.
  Earlier screenings stand (Libreville, Brazzaville, Praia, Monrovia, Moroni, Djibouti, Maseru,
  Bissau, Malabo, São Tomé, Banjul, Honiara, Port Vila, Nuku'alofa, St John's; Pristina, Bridgetown,
  Willemstad and Oranjestad have no World Bank 2024 PPP conversion factor; Macao is a Special
  Administrative Region of China). With these four added, no other country without a city in the
  dataset has both a World Bank 2024 price level and enough mapped sights.
- St. George's: Mount Qua Qua, Grand Etang Forest Museum, View Crater Lake, Beausejour Lookout,
  Quarantine Point Park, Camerhogne Park, Clarke's Court Rum Distillery, Westerhall Rum Estate,
  Spice Basket, Laura Herb and Spice Garden, Mount Hartman National Park and Dove Sanctuary, Fort
  Jeudy Blowhole, St Andrews Church, Mount Maitland, Mount Sinai, Mount Melville, Mount Airy and
  Bay Gardens have OSM objects but were left out to keep 15 sights.
- Kingstown: Buccament Petroglyphs, Petit Bonhomme, Mount Saint Andrew, Kings Hill Forest Reserve,
  Montreal Estate Gardens, Buccament Beach, Brighton Salt Pond Beach, Argyle Beach, Mt. Pleasant
  Beach, Cannash Beach, Methodist Church, Victoria Park Playing Field, Rillin Hill, Kingstown
  Baptist Church and the other town churches have OSM objects but were left out to keep 15 sights.
- Koror: the Palau International Coral Reef Centre office (beside the Palau Aquarium) and Palau
  Public Library, Asahi Baseball Field, Icebox Park, Long Island Park, Fish Market, Mother and
  Child Stone, Skylight cave, Cathedral Cave, Tarzan cave, the other WWII wrecks in the lagoon
  (Chuyo Maru, Ryuko Maru, Amatsu Maru, Urakami Maru, Hafa Adai, LST, Raizan Maru and others),
  Kokusai Communication Station, Japanese Pineapple Factory, Melekeok Bai, Meteu 'L Klechem,
  Bisbusech War Canoe, Ngardok Nature Reserve, Stone platform, Tomb Malsol, Blue Devil Beach, Long
  Beach, Paradies Corner, Kaigun Sho and the many limestone lakes and peaks have OSM objects but
  were left out to keep 15 sights; hotels and guest houses were not screened.
- South Tarawa: Galloping Gus (a B-24 bomber wreck below the surface, position approximate), the
  Church of Jesus Christ of Latter-day Saints chapels, Kaotitaeka Church, SDA Betio Church, Betio
  Town Council, the other maneaba (Tenimanraoi Maneaba, Betio Maneaba and others), WWII Defensive
  Positions, WWII Defensive Bunker, the numbered World War II Gun Batteries and Pillboxes, Beach
  Red #3, Beach Black #1 and #2, Miss Bee Haven, Probable USMC Landing Craft, Domestic Ferry Pier
  and the Tourism Authority of Kiribati have OSM objects but were left out to keep 15 sights.

## Counts updated

`backend/src/engine/provenance.ts` (VERIFIED_SIGHTS 2829, TOTAL_SIGHTS 2843),
`backend/src/server.ts` (the `find_sight` description: 202 cities), `backend/test/trip-find-sight.test.ts`
(198 -> 202) and `backend/test/trip-collection.test.ts` (2783 -> 2843), README (the size lines, the
four "198 cities" mentions and the About-the-data bullet for the four cities), `backend/README.md`,
`docs/EXAMPLES.md` (the disclaimer line and the history sentence; the October explore block is
unchanged at 53 matches), `docs/ARCHITECTURE.md` (202 cities), `scripts/web-demo-check.mjs` (2829
of 2843), `CHANGELOG.md` (the data-note quote), the two `live-off` snapshots (re-recorded on
purpose with `UPDATE_SNAPSHOTS=1`: the covered-cities list, the data note, `dataQuality` and the
explore match counts 198 -> 202 change; no plan changes), `STATUS.md`. The stray conflict markers
left in README.md by the round-38 `collection` merge (`<<<<<<< HEAD` ... `>>>>>>> a7d7cba`, around
the "Build a themed collection" and "Take it with you" bullets) were resolved while editing it:
the collection bullet and the newer CSV "Take it with you" bullet are kept, the older duplicate
dropped.

## Gates

Run from a copy under `~/.cache/vibe-r13/r39-trip-cities-next/repo` (esbuild hangs under
`~/Documents`), Node 24.22.0; the heavy steps went through the shared queue (`heavy.sh trip`, which
waited for load to drop and paused once while it was over 120).

- `npm run validate:data`: OK, 202 destinations, 2843 points of interest in 69 files.
- `npm run verification -- --strict`: OK, 2829 / 2843 (100% by rounding; 99.5% exact), 42 corrected;
  `americas-grenada.json` 15 / 15, `americas-saint-vincent.json` 15 / 15, `oceania-palau.json`
  15 / 15, `oceania-kiribati.json` 15 / 15.
- `node --test scripts/test/docs-counts.test.mjs scripts/test/source-citations.test.mjs`: 8/8 pass.
- `npm run typecheck`: clean (backend and frontend).
- `npm run build`: OK; server `dist/index.js` 392.7 kB.
- `npm run examples`: OK, all 27 blocks (the disclaimer line reads 2829 of 2843; the October
  explore block still reads "Top 5 of 53 matches").
- `npm test`: pass, 0 fail — backend 567, view 170, scripts 144 (including
  `scripts/test/docs-counts.test.mjs` 7/7 and `scripts/test/source-citations.test.mjs` 1/1),
  Worker 5 (886 tests).
- `npm run smoke`: OK.
- `npm run web:build`: OK, no leaks, 144 chunks (`dataset-index.js` 145.2 kB, view.html 349.0 kB);
  first load 228.9 kB gzip (host.js 190.8 + dataset-index 29.4 + the Japan chunk 8.7) against the
  232 kB ceiling. The browser part of `web:check` was left to CI (load), as in rounds 27-29.
- Test fixes that came with the new data: `backend/test/trip-find-sight.test.ts` (its "sacred
  heart" query now finds five cities — Koror's Sacred Heart Church and South Tarawa's Sacred Heart
  Cathedral joined Harare, Sarajevo and Suva; 198 -> 202 in the description and the city count),
  `backend/test/trip-collection.test.ts` (2783 -> 2843; the free-beach filter 58 -> 61, for Grand
  Anse, Indian Bay and Villa beaches), and the HTML golden `backend/test/golden/cli-plan-kyoto.html`
  (only the data-note line changed, 2769 of 2783 -> 2829 of 2843).

