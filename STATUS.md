# TripCanvas — status

**One line:** an offline-first travel planner that renders as a live globe plus a day-by-day
itinerary inside your AI chat, built on the open MCP Apps standard. No API keys, no accounts,
189 cities and 2648 sights shipped as JSON.

**Stage:** feature-complete 0.1.0, unreleased. The repository
(`baytechgenai-max/tripcanvas`) is public since 2026-12-20, and CI is green on `main` on Linux, macOS and Windows; the owner decided the
open questions on 2026-12-11 (below). Release is blocked on the npm name, the GitHub
organization's name and publishing (Known gaps 2). Not yet run in a real chat host. This file is the single status/progress record — update it in place
rather than adding new ones.

_Last updated: 2026-12-23 (branch `r27/rail-next3`: five more sourced links between cities already on the network, 135 -> 140 links, 136 matches and 4 earlier corrections, all sourced: Tokyo-Hiroshima 3.8 h (Nozomi about 3 h 45 min; Wikivoyage Hiroshima rev 5462942; Seat61's Japan table gives 4 h 01 min), Kyoto-Hiroshima 1.6 h (1 h 36 min; Seat61's Japan table, page last updated 2 September 2026), Milan-Naples 4.1 h (Italo's operator page 4 h 08 min, 19 daily; Trenitalia's operator page from 4 h 20 min), Venice-Naples 5.0 h (Italo's operator page 4 h 59 min, 9 daily) and Berlin-Paris 7.8 h (the direct ICE 3, Berlin Hbf 07:05 to Paris Gare de l'Est 14:50, 7 h 45 min; Seat61's 2027 Berlin page; suspended 14 August to 11 December 2027); each replaces a slower route with a change (Tokyo-Hiroshima was 4.6 h via Osaka, Kyoto-Hiroshima 2.6 h via Osaka, Milan-Naples 5.0 h via Rome, Venice-Naples 5.6 h via Rome, Berlin-Paris 8.7 h via Frankfurt); Milan-Naples also shortens Zurich-Naples to 8.2 h, Geneva-Naples to 9.3 h and Frankfurt-Naples to 12.8 h, and Tokyo-Hiroshima shortens Hiroshima-Hakone to 6.0 h; Berlin-Zurich's direct ICE (8 h 34 min) is recorded under `notCarried` because the graph's route via Munich (8.3 h) is faster; counts updated in README, backend/README, docs/EXAMPLES, data/SCHEMA, the rail record and the live-off snapshot; [log](logs/2026-12-23-r27-rail-next3.md))
_Last updated: 2026-12-23 (branch `r26/rail-next2`: five more sourced links on the European network between cities already on it, 130 -> 135 links, 131 matches and 4 earlier corrections, all sourced: Berlin-Vienna 8 h (direct ICE 92/93 Berolina and the Berlin-Prague-Vienna Railjet, two to three daily; Wikivoyage Vienna rev 5450282), Frankfurt-Vienna 6.5 h (Railjet Express, six daily; Wikivoyage Vienna; Frankfurt is a hub), Berlin-Budapest 11 h (one direct train via Brno, Prague and Dresden; Wikivoyage Budapest rev 5443464), Florence-Naples 2.8 h (direct Frecciarossa, 2 h 50 min; Wikivoyage Florence rev 5447890) and Seville-Valencia 3.8 h (direct AVE avoiding Madrid, 3 h 50 min; Wikipedia High-speed rail in Spain rev 1382500434); each replaces a slower route with a change (Berlin-Vienna was 8.8 h via Munich, Frankfurt-Vienna 8.0 h via Munich, Berlin-Budapest 11.75 h via Prague or Munich, Florence-Naples 3.3 h via Rome, Seville-Valencia 4.7 h via Madrid), and Frankfurt-Vienna shortens Brussels-Vienna to 10.3 h, Amsterdam-Vienna to 11.3 h and London-Vienna to 13.0 h; counts updated in README, backend/README, docs/EXAMPLES, data/SCHEMA, the rail record and the live-off snapshot; [log](logs/2026-12-23-r26-rail-europe.md))
_Last updated: 2026-12-23 (branch `r26/trip-qa`: independent QA of the round-25 changes on `0f06266` — Luanda, Gaborone and Suva's 45 sights against their OpenStreetMap objects, centres, climate (Suva's February rainy days 26 -> 27) and World Bank costs; Vietnam's 5 rail links against Seat61's 2027 timetables and the Wikivoyage/Wikipedia revisions (all times and quotes re-read; 6 pairs routed as logged; the direct SE1 32 h 45 min recorded as `notCarried` with its cross-checks, which the r25 log said were recorded but were not); the 21 settled sights against OSM and Wikidata P625 (the 4 corrections are the Wikidata point, OSM agreeing within 230-672 m); the 4 source-citation fixes in r19-countries3/4/5; 186 cities / 128 countries / 2603 sights / 2561 verified (98%) / 33 corrected / 42 unconfirmed / 130 rail links; widened `docs-counts.test.mjs` (corrected and unconfirmed counts in the STATUS Data row) and `source-citations.test.mjs` (all 33 corrected sights); see `logs/2026-12-23-r26-trip-qa.md`)._
_Last updated: 2026-12-23 (branch `r26/cities-next2`: Port Moresby (Papua New Guinea), Apia (Samoa) and Antananarivo (Madagascar) added as the first cities of their countries — 15 sights each, all 45 confirmed against their OpenStreetMap object (Overpass API; centres from Wikidata P625), climate from Open-Meteo ERA5, daily costs anchored to Suva (1.726, 1.681) and Port Louis (0.644) by the World Bank 2024 price level; 186 -> 189 cities, 128 -> 131 countries, 2603 -> 2648 sights, 2561 -> 2606 verified (98%), 33 corrected; counts updated in provenance.ts, README, backend/README.md, docs/EXAMPLES.md, docs/ARCHITECTURE.md, web-demo-check and the live-off snapshots; see `logs/2026-12-23-r26-cities-next2.md`)._
_Last updated: 2026-12-23 (branch `r25/trip-qa`: independent QA of the round-23 changes on `20c1690` — Morocco's 5 rail links against their 8 cited Wikipedia/Wikivoyage revisions (all quotes and times re-read; 6 pairs routed as logged; Fez-Marrakech 7.5 h door to door flies by default with the 7.5 h via-Casablanca train beside it), the 15 settled sights against Nominatim/OSM and Wikidata (11 OSM objects, 3 Wikidata P625, beirut-raouche corrected 803 m from the old point), no duplicate ids, 183 cities / 2558 sights / 2495 verified (98%) / 125 rail links; fixed two citation records that still cited the old coordinate source — beirut-raouche (r23) and belgrade-zemun (r20) — with a new `scripts/test/source-citations.test.mjs`, and widened `docs-counts.test.mjs` to data/SCHEMA.md, the STATUS top line, the computed percentage, every-sight-has-a-record and the snapshot disclaimer text; see `logs/2026-12-23-r25-trip-qa.md`).
_Last updated: 2026-12-23 (branch `r25/rail-next`: Vietnam on the rail graph, 125 -> 130 links, 126 matches and 4 earlier corrections, all sourced: Hanoi-Hue 12.5 h (SE3), Hanoi-Hoi An 15.1 h (SE3 to Da Nang), Hue-Hoi An 2.5 h (SE2), Hue-Ho Chi Minh City 19.2 h (SE2) and Hoi An-Ho Chi Minh City 16.5 h (SE2 to Da Nang), the fastest direct Reunification Express train either way in Seat61's 2027 southbound and northbound timetables (page last updated 30 November 2026), cross-checked against English Wikivoyage at stated revisions; all four Vietnamese cities are destinations and Vietnam is its own network, Hoi An's node is Da Nang station (25.2 km from the old town; Seat61's "Danang (for Hoi An)"), the direct Hanoi-Ho Chi Minh City SE1 is not carried because the route via Hoi An is 32.4 h, and Hue-Hoi An (3.0 h door to door, the 2 h drive leads) is the one pair inside the 7-hour train-leads threshold; counts updated in README, backend/README, docs/EXAMPLES, data/SCHEMA, the rail record and the live-off snapshot; [log](logs/2026-12-23-r25-rail-vietnam.md))
_Last updated: 2026-12-23 (branch `r25/cities-next`: Luanda (Angola), Gaborone (Botswana) and Suva (Fiji) added as the first cities of their countries — 15 sights each, all 45 confirmed against their OpenStreetMap object (Overpass API; centres from Wikidata P625), climate from Open-Meteo ERA5, daily costs anchored to Windhoek (0.896), Cape Town (0.932) and Port Louis (0.952) by the World Bank 2024 price level; 183 -> 186 cities, 125 -> 128 countries, 2558 -> 2603 sights, 2495 -> 2540 verified (98%), 29 corrected; counts updated in provenance.ts, README, backend/README.md, docs/EXAMPLES.md, docs/ARCHITECTURE.md, web-demo-check and the live-off snapshots; see `logs/2026-12-23-r25-cities.md`)._
_Last updated: 2026-12-23 (branch `r25/verify-more`: the 63 sights still unverified on 2026-12-23 checked against OpenStreetMap (Photon name searches, Swiss Overpass mirror for Switzerland, two early Overpass queries) and the Wikidata entity cache — 17 confirmed (3 by the OSM matcher, 2 against Wikidata P625, 12 reviewed by hand) and 4 corrected (Mileștii Mici Winery, Hisor Fortress, Orheiul Vechi, Ala-Archa National Park); verified 2540 -> 2561 of 2603 (98%), 29 -> 33 corrected; 42 stay unconfirmed with the new evidence in each note; see [log](logs/2026-12-23-r25-verify-more.md))._
_Last updated: 2026-12-23 (branch `r24/trip-qa`: independent QA of the round-22 data — the 8 cities of 2026-12-23 and the India rail links — against the dataset, verification logs and source records: 183 cities, 2558 sights, 2480 verified (2452 confirmed, 28 corrected, 78 unconfirmed), 125 countries, 125 rail links (120 at r22, 5 Morocco at r23); all 120 new sights confirmed on 2026-12-23 with source URLs and dates matching their records; fixed 4 stale statements the round-22 count updates missed (STATUS africa line 37/8 -> 35/10 Wikidata/OSM, docs/EXAMPLES "all 59" / "none of the 59 links" -> 125, README "All 120 of its links" -> 125) and added `scripts/test/docs-counts.test.mjs` so the docs, web-demo-check and both snapshots are checked against the data on every test run; see `logs/2026-12-23-r24-trip-qa.md`).
_Last updated: 2026-12-23 (branch `r23/rail-new`: Morocco on the rail graph, 120 -> 125 links, 121 matches and 4 earlier corrections, all sourced: Casablanca-Rabat 0.8 h (Al Boraq, 50 min), Casablanca-Fez 3.5 h, Rabat-Fez 2.8 h, Casablanca-Marrakech 2.7 h and Rabat-Marrakech 4.0 h; all four Moroccan cities are destinations and Morocco is its own network, the first in Africa; five of its six pairs lead by train, Fez-Marrakech at 7.5 h door to door (via Casablanca) flies by default; counts updated in the rail record, README, backend/README.md, docs/EXAMPLES.md, data/SCHEMA.md and the live-off snapshot; see `logs/2026-12-23-r23-rail-morocco.md`).
_Last updated: 2026-12-23 (branch `r23/verify-rest`: the 78 sights still unverified on 2026-12-23 checked — 14 confirmed (11 against their OpenStreetMap object found by a Nominatim search on the plain sight name: Okahandja, Bishoftu, Mahébourg, Lopinot, Asa Wright Nature Centre, Chacachacare, Lake Atitlán, Lake Como, Vitosha, Täsch, Al Wakrah; 3 against Wikidata P625: Nagamachi Samurai District Q11653513, Gatun Locks Q42884122, Baths of Aphrodite Q22991984) and 1 corrected (beirut-raouche 33.8833, 35.4667 -> 33.8899, 35.4703 from Wikidata Q12219879 Raouche Rocks); 63 stay unconfirmed with the reason in each record; verified 2480 -> 2495 of 2558 (98%), 28 -> 29 corrected; see [log](logs/2026-12-23-r23-verify-rest.md))._
_Last updated: 2026-12-23 (branch `r22/rail-india`: India on the rail graph, 117 -> 120 links, all sourced from English Wikipedia: Mumbai-Jaipur 16.9 h (12955/12956 Superfast Express), Mumbai-New Delhi 15.5 h (12951/12952 Tejas Rajdhani) and New Delhi-Jaipur 3.5 h (20977 Vande Bharat); Mumbai and Jaipur are the destinations and New Delhi is a hub, so the Indian network is real and Delhi gets routes when it is added; the two Mumbai links are over 12 h door to door, so they fly by default; counts updated in the rail record, README, backend/README.md, docs/EXAMPLES.md, data/SCHEMA.md and the live-off snapshot; see `logs/2026-12-23-r22-rail-india.md`).
_Last updated: 2026-12-23 (branch `r22/cities-asia`: Tehran and Isfahan (Iran) and Baghdad (Iraq) added — the first cities of their countries, 45 sights in all, each confirmed against Wikidata P625 of its English Wikipedia item; 175 -> 178 cities, 118 -> 120 countries, 2438 -> 2483 sights, 2360 -> 2405 verified; counts updated in provenance.ts, README, backend/README.md, docs/EXAMPLES.md, docs/ARCHITECTURE.md, web-demo-check and the live-off snapshots; see `logs/2026-12-23-r22-cities-asia.md`)._
_Last updated: 2026-12-23 (branch `r22/cities-africa`: Lusaka (Zambia), Harare (Zimbabwe) and Maputo (Mozambique) added as the first cities of their countries — 15 sights each, all 45 confirmed (35 against Wikidata P625, 10 against their OpenStreetMap object); 175 -> 178 cities, 118 -> 121 countries, 2438 -> 2483 sights, 2360 -> 2405 verified; counts updated in provenance.ts, README, backend/README.md, docs/EXAMPLES.md, docs/ARCHITECTURE.md, web-demo-check and the live-off snapshots; see [log](logs/2026-12-23-r22-cities-africa.md))._
_Last updated: 2026-12-23 (branch `r22/cities-americas`: San Juan (Puerto Rico) and Managua (Nicaragua) added as the first cities of their countries — 15 sights each, all 30 confirmed against OpenStreetMap objects (Overpass API); 181 -> 183 cities, 123 -> 125 countries, 2528 -> 2558 sights, 2450 -> 2480 verified; Caracas (Venezuela) screened and left out because the World Bank has no Venezuelan price level; counts updated in provenance.ts, README, backend/README.md, docs/EXAMPLES.md, docs/ARCHITECTURE.md, web-demo-check and the live-off snapshots; see `logs/2026-12-23-r22-cities-americas.md`).
_Last updated: 2026-12-23 (branch `r21/cities`: Moscow (Russia) added as the 175th city — 16 sights, all 16 confirmed against Wikidata P625 of their English Wikipedia items; 174 -> 175 cities, 117 -> 118 countries, 2422 -> 2438 sights, 2344 -> 2360 verified; counts updated in provenance.ts, README, backend/README.md, docs/EXAMPLES.md, docs/ARCHITECTURE.md, web-demo-check and the live-off snapshots; see `logs/2026-12-22-r21-cities.md`).
_Last updated: 2026-12-22 (branch `r20/verify-sights`: 8 of the 21 sights left unverified on 2026-12-21 settled — 7 confirmed (Al-Khubtha Trail, Granville Island Public Market and Hwaseong Fortress from OpenStreetMap relations, Jatiluwih Rice Terraces from Wikidata, Pisac ruins from Spanish Wikipedia, Taejongdae from Korean Wikipedia, Ada Ciganlija from Wikivoyage) and 1 corrected (Zemun, from the whole-arc-minute English Wikipedia/Wikidata point to Serbian Wikipedia's 44.8418, 20.4089); verified 2336 -> 2344 of 2422 (96% -> 97%), 28 corrected; 13 of the 21 still unconfirmed with the reason in each record; see [log](logs/2026-12-22-r20-verify-sights.md))._
_Last updated: 2026-12-22 (branch `r21/rail-taiwan`: Taiwan and Hong Kong rail links, 109 -> 117, all sourced: Taipei-Kaohsiung 1.6 h, Taipei-Taichung 0.8 h, Taichung-Kaohsiung 0.8 h, Taipei-Tainan 1.8 h (THSR) and Taipei-Hualien 2 h, Tainan-Kaohsiung 0.5 h (TRA) from English Wikivoyage (Seat61 cross-check on Taipei-Kaohsiung), and Hong Kong (West Kowloon) to Beijing 8.2 h and Shanghai 8.5 h on the mainland china network (daytime G trains); Taichung, Tainan, Kaohsiung and Hualien are hubs until cities there are added; see [log](logs/2026-12-22-r21-rail-taiwan.md))._
_Last updated: 2026-12-22 (branch `r19/trip-swiss2`: 4 more Swiss cities (Basel, Lausanne, Lugano, Zermatt), 170 -> 174 cities, 2366 -> 2422 sights, 2284 -> 2336 checked against an outside source, 20 of the 56 new prices are estimates; and 25 train connections, 84 -> 109, all sourced: the Basel hub and direct trains (Zurich-Interlaken 2 h door to door, Geneva-Lucerne, Zurich-Lausanne) from the 2027 Swiss timetable, Geneva-Milan 4.4 h, Bern-Milan 3.2 h, Milan-Basel 4.3 h, Paris-Basel 3.1 h and Paris-Lausanne 3.8 h from Seat61/Wikivoyage; see [log](logs/2026-12-22-r19-swiss2.md))._
_Last updated: 2026-12-22 (branch `r19/trip-ics`: `export_trip` format=ics and the view's Calendar (.ics) button in all three layouts now write one all-day event per day, dated from the trip start date and titled "City, day N: theme", with that day's sights, times, costs, travel and notes in the description; stable UIDs, RFC 5545 escaping/folding, CRLF, no invented clock times; golden `trip.ics` and snapshots refreshed; 6 new tests; see [log](logs/2026-12-22-r19-ics.md))._
_Last updated: 2026-12-22 (branch `r19/trip-short-rail`: legs under 150 km with a sourced train connection now go by train when the traveller asks for the train (`travelMode: 'train'`), at the sourced time, with the drive as the alternative: Zurich-Lucerne is a train (0.7 h sourced, 1.2 h door to door), as are Zurich-Interlaken, Bern-Interlaken and all 12 such pairs (Swiss cities, Kyoto, Osaka, Nara, Tokyo-Hakone). With no mode given, a short hop takes whichever of the sourced train and the drive is quicker (Bern-Zurich, Bern-Geneva and Kyoto-Osaka now go by train; the other 9 stay drives and offer the train). Legs with no train link are unchanged. Engine tests 311/311; log `logs/2026-12-22-r19-short-rail.md`)._
_Last updated: 2026-12-22 (branch `r19/trip-swiss`: Switzerland is covered: 5 cities (Zurich, Lucerne, Bern, Interlaken, Geneva), 165 -> 170 cities, 116 -> 117 countries, 2297 -> 2366 sights, 2216 -> 2284 checked against an outside source, 22 of the 69 new prices are estimates; and 13 train connections, 71 -> 84, all sourced: Seat61 (2027) and Wikivoyage for the international links, the official Swiss timetable for five domestic ones; see [log](logs/2026-12-22-r19-swiss.md))._
_Last updated: 2026-12-22 (branch `r19/trip-countries5`: Bhutan's Sustainable Development Fee (100 USD per adult per night, from the Department of Tourism's site) is now in Thimphu's daily cost and trip totals, through a new `nightlyFeeUSD` field, so a budget search no longer ranks Thimphu at $28 a day; and 5 more cities, each the first in its country (Dushanbe (Tajikistan), Victoria (Seychelles), Lagos (Nigeria), Abidjan (Ivory Coast), Paramaribo (Suriname)), 160 -> 165 cities, 111 -> 116 countries, 2228 -> 2297 sights, 2156 -> 2216 checked against an outside source, 26 of the 69 new prices are estimates; Barbados was screened and left out for want of a World Bank price level; see [log](logs/2026-12-22-r19-countries5.md))._
_Last updated: 2026-12-22 (branch `r19/trip-countries4`: 5 more cities, each the first in its country (Thimphu (Bhutan), Bishkek (Kyrgyzstan), Nassau (Bahamas), Kuwait City (Kuwait), Bandar Seri Begawan (Brunei)), 155 -> 160 cities, 106 -> 111 countries, 2151 -> 2228 sights, 2083 -> 2156 checked against an outside source, 32 of the 77 new prices are estimates; see [log](logs/2026-12-22-r19-countries4.md))._
_Last updated: 2026-12-22 (branch `r19/trip-countries3`: 15 more cities, each the first in its country (Lahore (Pakistan), Dhaka (Bangladesh), Vientiane (Laos), Kigali (Rwanda), Kampala (Uganda), Windhoek (Namibia), Algiers (Algeria), Manama (Bahrain), Riyadh (Saudi Arabia), Skopje (North Macedonia), Chisinau (Moldova), Belize City (Belize), San Salvador (El Salvador), Asuncion (Paraguay), Port of Spain (Trinidad and Tobago)), 140 -> 155 cities, 91 -> 106 countries, 1929 -> 2151 sights, 1879 -> 2083 checked against an outside source, 94 of the 222 new prices are estimates; see [log](logs/2026-12-22-r19-countries3.md))._
_Last updated: 2026-12-21 (branch `r18/trip-maps-export`: `export_trip` and the view's buttons gain KML (Google My Maps, Google Earth), GPX 1.1 (Organic Maps, Maps.me, OsmAnd) and GeoJSON: a numbered pin per stop, a route per day, city centres, dataset coordinates, no network; golden files, XML check, 500-case fuzz; see [log](logs/2026-12-21-r18-maps-export.md))._
_Last updated: 2026-12-21 (branch `r16/trip-countries2`: 14 more cities, each the first in its country (Luxembourg, Bratislava (Slovakia), Baku (Azerbaijan), Almaty (Kazakhstan), Ulaanbaatar (Mongolia), Beirut (Lebanon), Tunis (Tunisia), Addis Ababa (Ethiopia), Port Louis (Mauritius), San José (Costa Rica), Santo Domingo (Dominican Republic), Kingston (Jamaica), Accra (Ghana), Dakar (Senegal)), 126 -> 140 cities, 1707 -> 1929 sights, 77 -> 91 countries, verified 1667 -> 1879 (212 of the 222 new), 93 of the new prices are estimates; see [log](logs/2026-12-21-r16-countries2.md))._
_Last updated: 2026-12-21 (branch `r16/trip-countries`: 20 cities in countries the dataset did not have (Dublin (Ireland), Brussels (Belgium), Riga (Latvia), Vilnius (Lithuania), Valletta (Malta), Bucharest (Romania), Sofia (Bulgaria), Tirana (Albania), Paphos (Cyprus), Tbilisi (Georgia), Yerevan (Armenia), Samarkand (Uzbekistan), Kandy (Sri Lanka), Manila (Philippines), Muscat (Oman), Doha (Qatar), Nairobi (Kenya), Antigua Guatemala (Guatemala), Panama City (Panama), Montevideo (Uruguay)), one city per country, 106 -> 126 cities, 1409 -> 1707 sights, 57 -> 77 countries, verified 1381 -> 1667 (286 of the 298 new), 68 of the new prices are estimates; see [log](logs/2026-12-21-r16-countries.md))._
_Last updated: 2026-12-21 (branch `r15/trip-cities`: 20 more cities for multi-city trips (Hiroshima, Nara, Kanazawa, Hakone, Milan, Naples, Valencia, Granada, Washington, D.C., Boston, New Orleans, Las Vegas, Montreal, Quebec City, Toronto, Cairns, Phuket, Penang, Phnom Penh, Yogyakarta), 86 -> 106 cities, 1139 -> 1409 sights, verified 1118 -> 1381 (263 of the 270 new), 53 new prices are estimates; 12 more sourced rail links (71 of 71, one derived); see [log](logs/2026-12-21-r15-cities.md))._
_Last updated: 2026-12-21 (branch `r14/trip-data`: all 59 of 59 rail links now sourced (the last four from Seat61's 2027 timetables; Verona-Rome corrected 3 -> 3.4 h; Madrid-Lisbon is a rail trip with changes via Badajoz, timed 10 h against 9 h 9 min in the timetable); Storkyrkan's price sourced, 59 estimates left; sights still 1118 of 1139; see [log](logs/2026-12-21-r13-trip-data.md))._
_Last updated: 2026-12-21 (branch `r13/trip-refused`: when the chat app refuses a call from the view (DeepSeek Harness's default `deny`, `approve` after the turn, JSON-RPC -32601, "permission denied"-style wordings), the toast says "The chat app did not let this view call TripCanvas, so nothing changed (…). Ask in the chat instead, for example "re-plan with the Budget tier", or allow this app's tool calls in the chat app's settings", the control goes back, and a waiting request or held move is dropped; same wording as FounderKit and Baton; confirmed in dsh under `deny` on both versions (6/6); view 336,167 bytes (+2,965); [log](logs/2026-12-21-r13-refused.md))._

_Last updated: 2026-12-21 (branch `r13/dsh`: DeepSeek Harness checked by a robot, no model or key: with `dsh-mcp-apps` 0.3.1 on dsh 0.2.3-alpha.4 and 0.3.0-rc.4 both views draw in the tool card in every mode; the view's re-plan works under `allowAppToolCalls: allow`, is refused under the default `deny`, and under `approve` works only while the model's turn runs; the model reads the text summaries only; dsh drops `ui/update-model-context`. `npm run check:dsh` (opt-in), 22/22; [log](logs/2026-12-21-r13-dsh.md))._

_Last updated: 2026-12-21 (branch `r13/trip-size`: the view is 333,202 bytes (99,767 gzip), down from 369,454 (109,047 gzip), so 36,798 bytes of room under the 370,000 budget, which stays; three build-time cuts of SDK code the view never runs (spec-schema registries, ext-apps schema descriptions, unused core modules), no change in pixels or computed styles in any layout, with or without the reorder switch, or on the globe; [log](logs/2026-12-21-r13-view-size.md))._

_Last updated: 2026-12-21 (branch `r13/trip-reorder-race`: the reorder flake in `web:check` (6 of 10 runs before, 20 of 20 after) was the check clicking in the same instant as the scroll that brought the button into the cross-origin view, so Chrome gave the click to the host page; the check now waits for the scrolled frame. Next to it a real bug is fixed: a move pressed while the last one re-plans is kept by stop and distance, not index, so two quick Alt+Down presses move the stop two places (they used to undo each other); the busy panel is `aria-busy`. View 369.45 kB; [log](logs/2026-12-21-r13-reorder-race.md))._

_Last updated: 2026-12-21 (branch `r13/trip-data`: train times sourced, 55 of 59 rail links match or were corrected to a published journey time, 4 have none; trip results say whether their own train times are sourced; sights verified 1073 -> 1118 of 1139 by a reviewed OpenStreetMap pass; 25 of the 85 estimated prices replaced by official or Wikivoyage prices; [log](logs/2026-12-21-r13-trip-data.md))._
_Last updated: 2026-12-21 (branch `r11/check-watch`: `--watch` for the check, `npm run check:app:watch` in the skeleton; see the MCP App check row)._
_Last updated: 2026-12-20 (branch `r9/trip-template`: start a new MCP App with no clone, `npx github:...#<commit> create my-app`, and the README's first screen offers the check, `create`, then TripCanvas; before it, branch `r7c/check`: the check with no clone via `npx github:`, the deprecated-key warning, `--format junit`; before it, branch `r6/trip`: the check from a clone and as a GitHub Action with no npm package; see Recent changes. Before it, 2026-12-19, branch `r4/qa-fix`: the check's QA fixes, see Recent changes; before it, branch `r4/check`: the check's generated arguments, `--json` / `--format github`, a GitHub Action, ext-apps 2.2.0 checks, reruns on the official examples and the portfolio; see Recent changes)._
_Last updated: 2026-12-21 (branch `r11/trip-cities`: 20 more cities for multi-city routes, 1073 of 1139 sights verified; see Recent changes). Before it, 2026-12-20 (branch `r10/trip-live`: optional live weather and exchange rates, off by default, `--live weather,fx`; see Recent changes). Before it, branch `r10/trip-reorder`: reorder days and stops behind a switch that is off by default, `?reorder=on`; see Recent changes). Before it, branch `r10/check`: `--render` draws every UI tool's result and warns when the view shows a successful one as unreadable; `--strict` says on the totals line that warnings fail; see the MCP App check row). Before it, branch `r9/check-action`: the GitHub Action run from another repository, Node.js and Python workflows in its README; before it, branch `r7c/check`: the check with no clone via `npx github:`, the deprecated-key warning, `--format junit`; before it, branch `r6/trip`: the check from a clone and as a GitHub Action with no npm package; see Recent changes. Before it, 2026-12-19, branch `r4/qa-fix`: the check's QA fixes, see Recent changes; before it, branch `r4/check`: the check's generated arguments, `--json` / `--format github`, a GitHub Action, ext-apps 2.2.0 checks, reruns on the official examples and the portfolio; see Recent changes)._

## Health

| Area | State | Evidence |
|---|---|---|
| CI | green | `.github/workflows/ci.yml` on every push and PR: test (Node 20 and 22), browser (e2e, layout, a11y), quickstart. Last checked on `main`: run 49372930526 (commit b80d2db, 2026-12-15), all four jobs green |
| Build | green | CI run 49372930526: view 350.9 kB single HTML (103.3 kB gzip), server `dist/index.js` 75.4 kB. History: view 350.7 kB (103.3 kB gzip; was 385.6 / 108.8 before round 1, 347.2 after; +0.7 kB forced-colour rules in round 2, +2.7 kB for the result gate in round 3), server 70.4 kB on 12-13 (esbuild; 67.3 before round 3, 69.2 before round 4) |
| Types | green | `npm run typecheck` (backend + frontend) |
| Engine tests | green | 98/98 locally on 2026-12-17 (`hexagon3/checker-first`, `/tmp` copy, load ~130); 95/95 in CI run 49372930526 (Node 20 and 22; 86/86 at the 12-13 review). `hostile.test.ts` now bounds sizes, counts and CPU time (`process.cpuUsage`) instead of wall-clock time (it failed at 3061 ms against 2000 ms under load). History: (12-13 review adds 3 in `roundtrip.test.ts`: a request a plan echoes is accepted again and gives back the same trip, incl. the largest legal trips and 150 seeded ones; round 4 adds 4 input-limit tests in `limits.test.ts`, through the real SDK in memory: one over every limit refused with the field and limit named, round 3's floods refused in under 200 ms, requests at the limits accepted, every tool string bounded in the published schema; round 3 adds 6 hostile-input tests: prototype names, bounded and plain echoes, export escaping checked with `ical.js`; adds a 60 000-character destination turned down in under 300 ms, and the data-note check: verified share matches `data/verification/`), incl. 500-case fuzz, dataset invariants, 8 schedule-edge and 8 rail tests (one checks the graph: positive, listed once, one network per link, connected, symmetric routes) |
| View tests | green | 98/98 in CI run 49372930526 (97/97 at the 12-13 review). History: (12-13 review adds 3 in `long-stay.test.mjs`: day steppers on a 45-day stay in every layout): malformed and markup-laden results in every layout (300 real results pass the gate, 600 seeded mutations per layout turned away or rendered cleanly, no element or `innerHTML` from text, oversized results turned away), theme resolution incl. the narrow rule, CSS-scope enforcement, focus targets, radio-group keys and markup, AA colour pairs and no hard-coded theme colours, journey text (`describeLeg`) and every layout rendering it, explore cards turning the globe on hover and focus in every layout, globe pin picking and N/P stepping, the packed land outline round-tripping exactly |
| Script and Worker tests | green | scripts 29/29, Worker 5/5 in CI run 49372930526 (`npm run test:scripts`, `npm run test:worker`; part of `npm test`) |
| MCP smoke | green | stdio + HTTP on a free port, foreign Host rejected, `GET`/`DELETE /mcp` 405, the SDK client connects with no errors, malformed / oversized bodies get JSON-RPC errors (400 / 413, no stack), a second server on a taken port exits 1, "constructor" is an unknown place (round 3), round 3's 3000-interest flood and a 5 MB name refused at validation, 40 unknown interests answer in under 40 kB with no control characters, a request at every limit (~52 kB) fits the HTTP body cap and one over gets the same error over HTTP (round 4), view under the 370 kB budget; also run (with `npm run examples`) against the packed tarball in `/tmp/tc-r2/pack` (12-12 round 2) |
| Examples | green | `docs/EXAMPLES.md` matches live server output |
| In-host e2e | green | AppBridge + headless Chrome: skeleton, narrow auto-pick → saved choice, Classic → Timeline → Compact switch, keyboard focus step and arrow keys in the tier/pace radio groups (plus a failed re-plan), train changes ("via London", taken and offered), Explore by keyboard with calls held in flight, and the globe (pick, N/P, browser keys, right press, reduced motion, no frames when settled, card focus), all in three layouts; no stale globe after the OS colour scheme flips or reduced motion is switched on mid-march (12-13); free ports; malformed results turned away with a toast; runs against any build (`TRIPCANVAS_E2E_VIEW`); the globe section runs alongside the host flow: 13.1–13.6 s (was 18–19), 12 of 12 runs green (8 alone, 4 as concurrent pairs) |
| Layout | green | 128 overflow cases (320/390/768/1100 px, light + dark, three layouts, placeholder, over-budget and rail-with-changes fixtures) + 4 auto-pick cases; 5.5–6 s, contexts side by side (was 13–17 s, 171 s before round 1) |
| Accessibility | green | axe-core 32/32, no violations (three layouts, placeholder, over-budget and rail fixtures); over-budget badge ~7:1 dark / 5.45:1 light; forced colours 6/6: a chosen switch is filled differently from the rest (was 0/6: identical in every layout); 6–7 s (was 12–14) |
| Visual regression | green | panel 36/36 identical to `.ui-snapshot/record-2026-12-12-cpu.json` (the script's default; saved from the loop 5 build), 15 of 15 runs. The 1-in-8-runs pixel flake was GPU rasterization (11 of 2880 GPU captures off by 1–2 levels on corner pixels, 0 of 3240 on the CPU); snapshots now rasterize on the CPU, ~8 s (was 15). The 12-11 `record.json` is retired (Chrome 159 draws selects 4 px wider) |
| Data | amber | 189 cities / 2648 sights validate; verified 2606/2648 (98%: Port Moresby (Papua New Guinea), Apia (Samoa) and Antananarivo (Madagascar) added 2026-12-23 with 15 sights each, all 45 confirmed against OpenStreetMap objects (Overpass API), [log](logs/2026-12-23-r26-cities-next2.md); before that 2561/2603: the 63 sights still unverified on 2026-12-23 checked — 17 confirmed (3 by the OSM matcher: Ngong Hills, Tophet of Salammbô, Matka Canyon; 2 against Wikidata P625: Lausanne-Vidy Roman Museum Q3330776, Kernavė Mounds Q16456278; 12 reviewed by hand against their OpenStreetMap object: Daan Viljoen Game Park, Kokrobite Beach, Lago de Coatepeque, Jardí del Túria, Safed Dara Ski Resort, Bärenpark/Bear park, Higashi-chaya street, Sanctuary of the paphian Aphrodite, Villa Abdelatif, Plaza Mayor Antigua, Lago di Lugano, Parc national des gorges de Rivière Noire) and 4 corrected where two sources agree (Mileștii Mici Winery, Hisor Fortress, Orheiul Vechi, Ala-Archa National Park), 42 still unconfirmed with the reason in each record, [log](logs/2026-12-23-r25-verify-more.md); before that 2540/2603: Luanda (Angola), Gaborone (Botswana) and Suva (Fiji) added 2026-12-23 with 15 sights each, all 45 confirmed against OpenStreetMap objects (Overpass API), [log](logs/2026-12-23-r25-cities.md); before that 2495/2558: the 78 sights still unverified on 2026-12-23 checked — 14 confirmed (11 against their OpenStreetMap object found by a Nominatim search on the plain sight name, 3 against Wikidata P625) and 1 corrected (beirut-raouche from Wikidata Q12219879), 63 still unconfirmed with the reason in each record, [log](logs/2026-12-23-r23-verify-rest.md); before that 2480/2558: San Juan (Puerto Rico) and Managua (Nicaragua) added 2026-12-23 with 15 sights each, all 30 confirmed against OpenStreetMap objects via the Overpass API; Tehran, Isfahan (Iran) and Baghdad (Iraq) added 2026-12-23 with 45 sights, all 45 confirmed against Wikidata P625 of their English Wikipedia items; Lusaka (Zambia), Harare (Zimbabwe) and Maputo (Mozambique) added 2026-12-23 with 15 sights each, all 45 confirmed (35 against Wikidata P625, 10 against their OpenStreetMap object; [log](logs/2026-12-23-r22-cities-africa.md)); Moscow (Russia) added 2026-12-22 with 16 sights, all 16 confirmed against Wikidata P625 of their English Wikipedia items; 13 of the 21 sights left on 2026-12-21 remain unconfirmed — 2026-12-22, 8 of the 21 sights left on 2026-12-21 settled — 7 confirmed from OpenStreetMap relations, Wikidata, Spanish and Korean Wikipedia and Wikivoyage, 1 corrected to Serbian Wikipedia, [log](logs/2026-12-22-r20-verify-sights.md); before them 2336/2422 on 2026-12-21, and 1118/1139 after 45 of the 66 then left were settled by a reviewed OpenStreetMap pass, [log](logs/2026-12-21-r13-trip-data.md)), 33 corrected; checked 2026-12-15 against Wikipedia/Wikidata by `scripts/verify-wikidata.mjs` ([log](logs/2026-12-15-data-verification.md)), independently audited the same night ([review](reviews/2026-12-15-data-verification-audit.md): 12 wrong confirmations downgraded, matcher fixed), then OpenStreetMap as a second source (41 confirmed) and a re-check of the 485 older records (1 downgraded, 1 re-sourced; [log](logs/2026-12-15-osm-recheck.md)); 42 sights still ship labelled as estimates; rail times: 140 of 140 links sourced ([record](data/sources/2026-12-21-rail.json), 2026-12-21) |
| Engine speed | green | plan under a millisecond: 0.15–0.75 ms rerun under load by the 12-15 claims audit; 0.10–0.44 ms in 12-12 round 2 (alternating A/B vs the previous resolver, load ~15): max trip 0.79–0.92 → 0.33–0.44 ms, 8 cities 0.61–0.67 → 0.33–0.39 ms (name lookup cached and bounded); a 90 kB destination 5.6 s → 12 ms over HTTP; round 3 fuzz (6000 engine calls, hostile input): max 86 → 21 ms, no call over 50 ms, responses at most 14 kB (was 1.9 MB) |
| View speed | green | main thread per second (A/B vs loop 5, 12-12): settled 12-city trip 21.5 → 12.3 ms, settled Explore and reduced motion ~6 → 0.0 ms, waiting spin 121 → 64 ms; 40-day re-render about a fifth faster; first paint flat (FCP 52 → 48 ms, globe first frame 28.5 → 30.5 ms, ranges overlap) |
| Package | amber | real `npm pack -w backend` (12-12 round 2): 238.2 kB, 15 files, view byte-identical with all three layouts, tarball smoke + examples OK; packed before the server fixes of rounds 2 and 3, so re-pack at release |
| Web demo | green | live at <https://tripcanvas-30u.pages.dev> (Cloudflare Pages project `tripcanvas`): the real server runs in the page; `npm run web:check` local and `--url` live green (starter trip, presets, re-plan from the view, Explore, typed trip, refused oversized input, axe on the page, no outside requests under CSP `connect-src 'none'`); leak scan clean; first load 186.5 kB gzip (was 319.3): host.js 156.4 + dataset-index.js 21.4 + the Japan chunk 8.7 for the starter trip, other countries' data (91 chunks, 10.6 kB at most) loaded only when a request needs them; 1,346 requests byte-identical to the one-file build; budgets 175 / 30 / 16 per chunk / 200 first load; browser part of `web:check` not run on this branch (load), left to CI, see logs/2026-12-21-r17-regions.md and r15-demo-size.md |
| Hosted endpoint | off | **Taken down 2026-12-15 01:00 HKT** (security review H1: it shared the account's daily Workers quota with live sites; see `key_decisions/2026-12-15-remote-endpoint.md`). No hosted endpoint is running and none is linked from the docs. While it ran (Cloudflare Workers free plan, 2026-12-15): SDK client check `node infra/remote/check-remote.mjs <url>` passed (initialize, 4 tools, `plan_trip`, the `ui://` view); Host check, 100 kB body cap, ~120 req/min per address plus in-code per-address/global/in-flight caps; free plan stops at 100k requests/day. Redeploy only to an isolated account (`infra/remote/README.md`, `ALLOWED_HOSTS` is now a placeholder). Details: `key_decisions/2026-12-15-remote-endpoint.md` |
| MCP App check | green | `npm run check:app` (protocol + the view in `AppBridge`, `--strict`): TripCanvas 21/21 on 2026-12-20 with `view-width` (20/20 on 2026-12-19) (also 20/20 without `--calls`: arguments generated from the schema); `npm run check:app:selftest` 14/14 (13 one-defect views incl. view state and display modes, plus the check's own load-timeout path; run twice on 2026-12-19 under load 50–90: 136 s and 326 s, event-driven, default bounds); 43 offline tests in `scripts/test/app-check*.test.mjs` (args, output formats, the CLI end to end on a stdio fixture, destructive tools, workflow-command injection, no browser / a protocol-breaking server, the package, the Action's steps). Tools with `destructiveHint: true` are not called unless `--call` names them or `--allow-destructive` (QA B-3); every failure path is a finding or the exit-2 error object (`browser` / `internal` codes added). Output for CI: `--json` (versioned, `"version": 1`), `--format github` (annotations + step summary); exit 0 / 1 / 2. ext-apps 2.2.0 checks where an App uses them: entrypoints, display modes, view state (the repo now locks `@modelcontextprotocol/ext-apps` 2.2.0, was 2.0.4). `npm run check:app:package`: the packed 0.2.0 tarball installed in an empty `/tmp` folder passes on TripCanvas, and the GitHub Action's two steps run with bash against it (20/20). Rerun 2026-12-19 on 7 official ext-apps examples and on the portfolio ([docs/APP_CHECK_FINDINGS.md](docs/APP_CHECK_FINDINGS.md): scenario-modeler still throws on an error result; Baton 17/0/0, Vibe Atlas 20/0/0 (was 17/2/0), FounderKit 41/0/0). Round 18 (2026-12-21): `--format sarif` / `--output x.sarif` (SARIF 2.1.0 for GitHub code scanning: one rule per check, one result per non-pass finding, `error` / `warning` / `note`, stable fingerprints, located at line 1 of the nearest `package.json`), the Action's optional `sarif` input and an `upload-sarif` step pinned to a full commit SHA in `tools/mcp-app-check/README.md`; valid against the official OASIS schema in `scripts/test/app-check-sarif.test.mjs`, not uploaded to GitHub from here. From a copy under `~/.cache/vibe-r18`, Node 24, nice 19, load ~60-70, on `main` at the rebase: `npm test` 242 + 125 + 136 + 5 pass (9 new in `scripts/test/app-check-sarif.test.mjs`, the Action's `sarif` input in `app-check-package.test.mjs`), `check:app` 22/22, `check:app:selftest` 25/25 (137.0 s), `check:app:package` OK. Not on npm. From a clone: `npm ci` then `node scripts/app-check.mjs` (README; timed 2026-12-20 from the public repository with an empty npm cache: clone 1.4 s, `npm ci` 3.3 s on Node 24 / 4.3 s on Node 20, a `--render` run on an official example 4.6–5.4 s). The Action runs without npm: `uses: baytechgenai-max/tripcanvas/tools/mcp-app-check@<sha>` with `package` empty runs `npm ci --ignore-scripts` in the copy GitHub downloads and the check from it (2026-12-20); `package` stays optional, never an npm default (QA B-8). First run on GitHub 2026-12-20 in TripCanvas's CI as `uses: ./tools/mcp-app-check` (CI run 50559378892 on `ci/os-matrix`: `npm ci` 1 s, 20/20 in 0.9 s); the remote form a stranger uses, `uses: baytechgenai-max/tripcanvas/tools/mcp-app-check@1a253a6d5568bc412a19c4fee950de9bbd676bc9`, run from two throwaway repositories with act 0.2.99 (fetched from GitHub at that SHA, linux/arm64, Chrome for Testing): a Node.js App 21/21 on Node 22 and 20, a Python App (`mcp` 2.4.0 SDK, `setup-python` 3.12, `python server.py`, no `setup-node`) 19/19, and the Python App with two defects failing the job with two `::error` annotations under `strict` (round 9, [log](logs/2026-12-20-r9-check-action.md)); not yet on a GitHub-hosted runner. Other checkers exist (`mcp-app-debug`, MCPJam `apps conformance`): README "How it compares" Round 6c (2026-12-20, [log](logs/2026-12-20-r6c-connect-errors.md)): a server that cannot be checked says why (not found, or exited with code / signal and the last 20 stderr lines; `--url` refused / timeout / HTTP status), exit 2 kept, 9 new tests in `scripts/test/app-check-connect.test.mjs`; `npm run check:app` builds first when `backend/dist` is missing or stale (`scripts/ensure-built.mjs`), 21/21 in 2 s, 5.9 s with the build on a fresh clone. Round 6e (2026-12-20, [log](logs/2026-12-20-r6e-connect-wait.md)): a server that starts but never answers `initialize` gets a line on stderr after 5 s and the error at 30 s (was about 63 s of silence), naming the lines it wrote to stdout that are not JSON-RPC; `--connect-timeout <seconds>`; 8 new tests in `app-check-connect.test.mjs` (`npm test` 98 + 98 + 105 + 5 pass, typecheck clean, `check:app` 21/21, `check:app:selftest` 17/17 in 66.2 s, load ~100). Round 7 (2026-12-20, [log](logs/2026-12-20-r7-check-wild.md)): the standalone check was run on nine MCP App servers other people built (findings in the mcp-app-check repository); one false positive applies to this copy and is fixed: a tag in the text of a `<script>`, `<style>`, `<textarea>` or `<title>`, or in a comment, is no longer read as something the view loads (open-mcp-apps 0.10.1 failed on `<script src=react>` in a code comment); 1 new test (`npm test` 98 + 98 + 106 + 5 pass, typecheck clean, `check:app` 21/21, `check:app:selftest` 17/17 in 249.6 s, load ~100-190). Round 7c (2026-12-20, [log](logs/2026-12-20-r7c-check-npx.md)): no clone needed: `npx -y github:baytechgenai-max/tripcanvas#<commit> --render -- <cmd>` (root `bin` / `files` / `dependencies` / `prepare`; about 8 s from an empty npm cache, 36 MB installed; `npm run check:app:git` runs it from the checkout's commit through `git+file://`, in CI on Linux with `--render` and on macOS / Windows); `ui-legacy-key` warns on a tool that relies on the deprecated `_meta["ui/resourceUri"]` (no line on TripCanvas or the 20 official examples run over stdio); `--format junit`; `npm test` 98 + 98 + 109 + 5 pass, typecheck clean, `check:app` 21/21, `check:app:selftest` 17/17 in 138.3 s, `check:app:package` green, `check:app:git --render` 21/21 (load ~150). Round 10 (2026-12-20, [log](logs/2026-12-20-r10-check-every-tool.md)): a stranger added a second UI tool (`count_words`) to a `create`d App; `--render` drew only the first tool's result, so the view's "The result could not be read." for `count_words` passed (21/0/0). Now every UI tool that answered gets one render with its `--call` or generated arguments (the first gets every check, each other one a fresh load of its view in the same browser), judged by: no DOM change, the view left exactly as by a made-up result in a shape no view knows (a fingerprint of the DOM, open shadow roots, form values and canvas pixels), an exception, or a log message at level error to the host; a UI tool whose call errored is a skip. Same App now 21 passed, 1 warning, exit 1 under `--strict`; the totals line ends `(--strict: warnings fail)` under `--strict` (text and GitHub log, as the step summary did). TripCanvas 22/22 (explore_destinations now drawn too) in 3.8-4.2 s (was 21/21 in 2.5-2.7 s); a fresh skeleton 18/18; `check:app:selftest` 24/24 in 108.7 s (7 new: 5 render cases, the two-tool fixture App end to end, which fail or pass unnoticed on the old code); `npm test` 98 + 98 + 117 + 5 pass, typecheck clean, `skeleton:check` OK (load ~60-75). Round 11 (2026-12-21, [log](logs/2026-12-21-r11-check-watch.md)): `--watch [paths]` for the edit, rebuild, check loop: the check runs again after every change (default: the folder of the server entry; `npm run check:app:watch` here and in every `create`d App watches `backend/dist,frontend/dist`), 300 ms after the last write, on a fresh server that is stopped with every process it started (stdin closed, then the tree; `taskkill /T` on Windows) before the next; one headless browser for all runs under `--render`; each run ends `Since run N: x new, y fixed, z unchanged` with a line per problem; Ctrl+C ends the server, the browser and the watchers, exit 0. A real `npm run build` in a fresh skeleton (vite, then `rm -rf backend/dist` and esbuild) is one re-run. New `scripts/app-check/watch.mjs` (the same file as the standalone's), `scripts/test/app-check-watch.test.mjs` (4 tests; the end-to-end one edits a fixture server to warn and then to pass, 1.1 s, waits only on output), a self-test case (the view rebuilt under `--watch --render`: browser kept, warning fixed, no browser process left). `npm test` 123 + 114 + 121 + 5 pass, typecheck clean, `check:app` 22/22, `skeleton:check` OK, `check:app:selftest` 25/25 in 94.9 s (load ~20-30). |
| Fork skeleton | green | `npm run skeleton:check`: 25 files (2026-12-20), no travel code, typecheck, build, 5 MCP tests and the AppBridge e2e of the generated App, ~15 s. No clone (round 9): `npx -y github:baytechgenai-max/tripcanvas#<commit> create my-app` writes the same App; `npm run check:create` runs create from the checked-out commit (git+file, short hash, empty npm cache), then `npm install`, build, 5 tests and `check:app --render --strict` in the new App: 42-48 s on Node 20.19 / npm 10.8 and Node 24.22 / npm 11.19 on 2026-12-20 ([log](logs/2026-12-20-r9-create.md)); in CI on Linux, Node 20 and 22 (not yet run on GitHub) |
| Quick start (D4) | green | CI `quickstart` job, last green on `main` in run 49372930526 (first added on branch `ci/quickstart`, PR #1): the README blocks marked `<!-- quickstart -->` run in order on a fresh ubuntu runner with Node 20 (install, build, both HTTP servers, the demo, web:build, web:check), then the stdio server from the README's config, `/health` and MCP over HTTP, the Host allow-list and the demo page are checked; 7 commands, 4 checks, 28 s. No README bug found. `scripts/quickstart-check.mjs`, `logs/2026-12-15-quickstart.md` |
| Container | amber | `tripcanvas:rehearsal-2026-12-11-loop4` (260 MB) predates loop 5; not rebuilt (local VM disk 99% full, no Docker commands run). Build context 1.5 MB |

## What ships today

- **Planning engine:** route ordering + day allocation, closing days, fixed start times,
  day trips, three budget tiers, train mode with flight alternatives (trains only within one rail
  network, timed over a graph of direct services with changes, approximate and unverified
  durations; a leg with no practical train flies with a warning), country tours.
- **View:** canvas globe; three layouts behind a theme contract — Classic (sidebar itinerary),
  Timeline (reading-first vertical timeline) and Compact (one line per day, days open on demand;
  about a quarter of the height). Narrow hosts (≤ 480 px) auto-pick Timeline unless the URL, a
  saved choice or the host chose a layout; configurable via `tripcanvas-ui-narrow`. Skeleton
  state before the first tool result. Tier / pace / mode switches (keyboard radio groups; a change
  made while a call is in flight waits and runs after it); add/remove days and stops; city strip;
  train changes shown in words in every layout ("Train from Edinburgh via London"); exports (.ics,
  Markdown); full screen. Globe: arrows rotate, +/- zoom, N/P step through the cities (announced),
  click a pin to jump to its card (opens Compact's folded day), explore cards turn it on hover and
  keyboard focus, reduced motion respected; it draws only when something changes. Under forced
  colours (Windows High Contrast) the chosen switches use the system highlight. Behind a switch,
  off by default (`?reorder=on`, meta `tripcanvas-ui-reorder`, `window.TRIPCANVAS_UI_REORDER`):
  reorder stops within a day and days within a city by buttons, keys, mouse or touch, re-planned
  through `plan_trip`'s `order`.
- **MCP surface:** `plan_trip`, `explore_destinations`, `get_destination`, `export_trip`, two
  prompts, stdio and stateless HTTP transports. Every result's text ends with the data note
  ("1118 of 1139 sights and 59 of 59 train connections are checked against a published source; the
  rest are unverified estimates") and its `structuredContent` carries `dataQuality`; a trip also
  says which of its own train times are sourced.

## Recent changes

- **2026-12-23, Port Moresby, Apia and Antananarivo added (branch `r26/cities-next2`)** — three more first cities of their countries: **Port Moresby (Papua New Guinea)** and **Apia (Samoa)** in `data/destinations/oceania-png-samoa.json` and **Antananarivo (Madagascar)** in `data/destinations/africa-madagascar.json`, 15 sights each, all 45 confirmed against their OpenStreetMap object (Overpass API `out center tags`, the point or centre 0-7 m from the file point; centres from Wikidata P625; [source record](data/sources/2026-12-23-r26-cities-next2.json), [log](logs/2026-12-23-r26-cities-next2.md)). Climate from Open-Meteo ERA5 (2015-2024); daily costs are an anchor city's tiers scaled by the World Bank 2024 price level `PA.NUS.PRVT.PP / PA.NUS.FCRF` (Port Moresby from Suva, 1.726; Apia from Suva, 1.681; Antananarivo from Port Louis, 0.644); 13 of the 45 sight prices are editorial estimates and 32 are free public places. **186 -> 189 cities, 128 -> 131 countries, 2603 -> 2648 sights, 2561 -> 2606 verified (98%)**, 33 corrected; counts updated in provenance.ts, README, backend/README.md, docs/EXAMPLES.md, docs/ARCHITECTURE.md, scripts/web-demo-check.mjs, STATUS.md and both live-off snapshots.
- **2026-12-23, Luanda, Gaborone and Suva added (branch `r25/cities-next`)** — three more first cities of their countries: **Luanda (Angola)**, **Gaborone (Botswana)** and **Suva (Fiji)**, 15 sights each in `data/destinations/africa-angola-botswana.json` and `data/destinations/oceania-fiji.json`, all 45 confirmed against their OpenStreetMap object (Overpass API `out center tags`, the point or centre 0-7 m from the file point; centres from Wikidata P625; [source record](data/sources/2026-12-23-r25-cities.json), [log](logs/2026-12-23-r25-cities.md)). Climate from Open-Meteo ERA5 (2015-2024); daily costs are an anchor city's tiers scaled by the World Bank 2024 price level `PA.NUS.PRVT.PP / PA.NUS.FCRF` (Luanda from Windhoek, 0.896; Gaborone from Cape Town, 0.932; Suva from Port Louis, 0.952); 11 of the 45 sight prices are editorial estimates and 34 are free public places. **183 -> 186 cities, 125 -> 128 countries, 2558 -> 2603 sights, 2495 -> 2540 verified (98%)**, 29 corrected; counts updated in provenance.ts, README, backend/README.md, docs/EXAMPLES.md, docs/ARCHITECTURE.md, scripts/web-demo-check.mjs, STATUS.md and both live-off snapshots.
- **2026-12-23, the 63 sights still unverified (branch `r25/verify-more`)** — 21 of the 63 settled: 17 confirmed and 4 corrected, so 2540 -> **2561 of 2603 sights verified (98%)**, 29 -> 33 corrected. Overpass was reachable for two queries early on and then at capacity for the rest of the pass, so the OpenStreetMap objects came from Photon location-biased name searches (and the Swiss Overpass mirror for Switzerland); Wikidata came from the entity cache retrieved earlier on 2026-12-23. Confirmed by the OSM matcher: Ngong Hills (node 1239947039, 775 m), Tophet of Salammbô (way 131384754, 10 m), Matka Canyon (node 13373639505, 1.2 km). Confirmed from Wikidata P625: Lausanne-Vidy Roman Museum (Q3330776, 270 m; OSM node 13550918809 agrees within 15 m) and Kernavė Mounds (Q16456278, 125 m; OSM hillfort nodes 75-225 m). Confirmed after hand review (the OSM object is the sight itself; the matcher refused the name or kind): Daan Viljoen Game Park, Kokrobite Beach, Lago de Coatepeque, Jardí del Túria - Tram IV, Safed Dara Ski Resort, Bärenpark (name:en Bear park), Higashi-chaya street, Sanctuary of the paphian Aphrodite (Palaepaphos), Villa Abdelatif, Plaza Mayor (Antigua's Parque Central), Lago di Lugano, Parc national des gorges de Rivière Noire. Corrected where two independent sources agree: Mileștii Mici Winery 46.9, 28.8 -> 46.9193, 28.8226; Hisor Fortress 38.5264, 68.5381 -> 38.4841, 68.5934; Orheiul Vechi 47.3167, 28.9667 -> 47.3014, 28.9725; Ala-Archa National Park 42.5833, 74.4833 -> 42.5475, 74.4846. 42 stay unconfirmed with the new evidence in each note; see [log](logs/2026-12-23-r25-verify-more.md).
- **2026-12-23, the 78 sights still unverified (branch `r23/verify-rest`)** — 15 of the 78 settled: 14 confirmed and 1 corrected, so 2450 -> **2465 of 2528 sights verified (98%)**, 29 corrected. Confirmed from their OpenStreetMap object (found by a Nominatim search on the plain sight name; the city-suffixed query had returned nothing): Okahandja (relation 6160499, 605 m), Bishoftu (node 291079798, 170 m), Mahébourg (node 247166946, 1.4 km), Lopinot (node 2384685772, 1.4 km), Asa Wright Nature Centre (way 1443089293, 2.0 km), Chacachacare (way 12175904, 1.3 km), Lake Atitlán (relation 5781818, 2.7 km), Lake Como (relation 541757, 925 m), Vitosha (node 4938045021, 795 m), Täsch (relation 1685386, 805 m) and Al Wakrah (node 1363470272, 2.7 km). Confirmed from Wikidata P625: Nagamachi Samurai District (Q11653513, 0 m), Gatun Locks (Q42884122, 1 m) and Baths of Aphrodite (Q22991984, 1 m). Corrected: beirut-raouche 33.8833, 35.4667 -> 33.8899, 35.4703 (Wikidata Q12219879 Raouche Rocks, 803 m; OSM relation 7041296 agrees within 40 m; the old point was English Wikipedia's whole-arc-minute point). 63 stay unconfirmed, each with a dated re-check note; the 13 left from 2026-12-21 are among them. No schema, matcher or tolerance change; see [log](logs/2026-12-23-r23-verify-rest.md).
- **2026-12-22, operator check of the four Seat61-timed rail links (branch `r21/rail4`)** — the four links known gap 3 listed (Hamburg-Amsterdam, Madrid-Lisbon, Verona-Florence, Verona-Rome) had already been sourced from Seat61's 2027 timetables in r14, so the rail count stays **109 of 109 sourced** (`RAIL_LINKS_VERIFIED`, `dataQuality.railLinksVerified`). Checked on the operators' own sites: NS International states Amsterdam-Hamburg 5.15 hours (5 h 15 min), Trenitalia states minimum Frecciarossa times of 1 h 31 min (Verona-Florence) and 3 h 18 min (Verona-Rome), Italo states 1 h 32 min and 3 h 10 min; every figure is within the 15-minute-or-10% tolerance, so the graph's hours did not change (Verona-Rome stays 3.4 h). Madrid-Lisbon has no operator figure to add: Renfe returned HTTP 403 (Akamai) and cp.pt was unreachable from this machine; its Seat61 2027 derived 9 h 9 min figure (10 h in the graph, rail trip with changes via Badajoz and Entroncamento) stands. Recorded per link under `operatorStatements` / `operatorCheck` in `data/sources/2026-12-21-rail.json`; see [log](logs/2026-12-22-r21-rail4.md).
- **2026-12-22, the 21 sights left unverified (branch `r20/verify-sights`)** — 8 of the 21 settled: 7 confirmed and 1 corrected, so 2336 -> **2344 of 2422 sights verified (96% -> 97%)**, 28 corrected. Confirmed: Al-Khubtha Trail (OSM relation 15189154, 435 m, inside the 1 km trail tolerance), Granville Island Public Market (OSM relation 7071553, 20 m), Suwon Hwaseong Fortress (OSM relation 21586932, 280 m; Wikidata P625 327 m), Jatiluwih Rice Terraces (Wikidata Q116266189, 380 m), Pisac ruins (Spanish Wikipedia, 245 m; OSM node 65 m), Taejongdae (Korean Wikipedia, 470 m), Ada Ciganlija (Wikivoyage Belgrade listing, 655 m). Corrected: Zemun 44.85, 20.4 -> 44.8418, 20.4089 (sr.wikipedia; the old point was English Wikipedia/Wikidata's whole-arc-minute point). 13 stay unconfirmed with the reason in each record: the 4 experiences with no single place, Waiheke Island, Lamma Island, Coconut Grove and Queenstown Hill Time Walk (just outside tolerance), and Souk el-Attarine, La Boquilla mangroves, the French Concession, Sanur Beach and Nagarkot viewpoint (no OSM object names them; Sanur Beach's unnamed OSM beach polygon is 931 m away). No schema or tolerance change; route/network anchors and unnamed OSM areas are flagged for the owner in [log](logs/2026-12-22-r20-verify-sights.md).
- **2026-12-22, `setup --write crush` / `--remove crush` (branch `r19/trip-crush`)** — Crush (charmbracelet/crush; source read at tag v1.1.0, commit fab3133): `mcp` in its global `crush.json`, `$CRUSH_GLOBAL_CONFIG/crush.json`, else `crush/crush.json` in `$XDG_CONFIG_HOME` or `~/.config` (Windows too); entry `{ type: "stdio", command, args }`, with `$`, backquotes and backslashes before them escaped because Crush shell-expands both; plain JSON (comments and trailing commas refused); the user's `disabled`, `disabled_tools`, `enabled_tools`, `timeout`, `sessionless` kept. One global file (`--global` refused); Crush starts the server in its workspace folder. `setup` prints the crushrc line (`mcp add tripcanvas --command ... --args ...`) and the snippet. Crush draws no MCP Apps views, so the reply and the printed text say the tools answer in text and the globe does not draw there. Crush was not run. Ported from Vibe Atlas fbba57c (setup part only).
- **2026-12-22, `setup --write kimi` / `--remove kimi` (branch `r19/trip-kimi`)** — Kimi CLI (MoonshotAI/kimi-cli; source read at tag 1.52.0, commit 9ab1286): `mcpServers` in `~/.kimi/mcp.json`, or `$KIMI_SHARE_DIR/mcp.json` (taken as given; a relative one from the folder), the `{ command, args }` entry `kimi mcp add` writes; plain JSON, so a file with comments or trailing commas is refused and left as it was. One user file (`--global` refused). `setup` prints the `kimi mcp add --transport stdio tripcanvas -- ...` line and the snippet. No Kimi CLI front end draws MCP Apps views, so the reply and the printed text say the tools answer in text and the globe does not draw there. Kimi CLI was not run. Ported from Vibe Atlas 41b94da (setup part only).
- **2026-12-22, `setup --write qwen` / `--remove qwen` (branch `r19/trip-qwen`)** — Qwen Code (QwenLM/qwen-code, a Gemini CLI fork; source read at tag v0.30.9): `mcpServers` in `~/.qwen/settings.json`, or `$QWEN_HOME/settings.json` (`QWEN_HOME` replaces `~/.qwen`; `~` and relative forms resolved as Qwen Code does), Gemini CLI's `{ command, args }` entry, JSONC comments kept. `setup` prints the `qwen mcp add --scope user tripcanvas ... -- ...` line and the snippet. The reply says to start `qwen` in a trusted folder (an untrusted one connects no MCP server). Qwen Code's Web Shell (`qwen serve`, the desktop app) renders MCP Apps views per its source, so the globe should draw there; the `qwen` terminal answers in text. Qwen Code was not run. Ported from Vibe Atlas c1e08ba (setup part only).
- **2026-12-22, `setup --write continue` / `goose` and `--remove` (branch `r19/trip-continue-goose`)** — Continue: TripCanvas's own block file `.continue/mcpServers/tripcanvas.yaml` in the project, `--global` for `~/.continue/mcpServers/` (`$CONTINUE_GLOBAL_DIR`; a relative one refused), written whole, a file of that name that is not ours refused, `connectionTimeout` kept, `--remove` deletes it after the backup, a `${{` path refused. Goose: an entry under `extensions:` in Goose's `config.yaml` (`~/.config/goose`, `$XDG_CONFIG_HOME/goose`, `%APPDATA%\Block\goose\config`, `$GOOSE_PATH_ROOT/config`), edited as text without a YAML library (`setup-yaml.ts`): comments and other entries kept, `enabled` / `timeout` / `description` kept, anything not plain block-style YAML refused with the line, a missing file not created. Both get absolute Node with `PATH` through npx. Continue's chat and Goose Desktop render MCP Apps views per their source, so the replies say the globe should draw there; neither was run. Ported from Vibe Atlas f474ee2 and 737b60b.
- **2026-12-21, `setup --write zed` / `--remove zed` (branch `r18/zed-setup`)** — Zed's `context_servers` in the project's `.zed/settings.json`, `--global` for Zed's own `settings.json` (`~/.config/zed`, `$XDG_CONFIG_HOME/zed`, `%APPDATA%\Zed`); flat `{ command, args, env? }` entry, JSONC comments and trailing commas kept, an old nested `source: custom` entry replaced, `enabled` / `remote` / `timeout` kept; the reply says Zed starts a project's server only in a trusted worktree and does not draw the globe and the itinerary (tools answer in text). Ported from Vibe Atlas a73c5e2; Zed was not run.
- **2026-12-21, `setup --write roo` / `kilo` (branch `r16/roo-setup`)** — Roo Code (project `.roo/mcp.json`, `--global` `mcp_settings.json` in an editor's `rooveterinaryinc.roo-cline` storage, `--editor code|insiders|vscodium|cursor|windsurf`; plain JSON `mcpServers`, `{ type: stdio, command, args }`; `disabled` / `alwaysAllow` / `timeout` / `watchPaths` / `disabledTools` kept, `${env:...}` / `${workspaceFolder}` paths refused) and Kilo Code (OpenCode-like: the file `kilo mcp add` picks in `.kilo/`, `.kilocode/` or the project, `--global` `$KILO_CONFIG_DIR` / `$XDG_CONFIG_HOME/kilo` / `~/.config/kilo`; key `mcp`, `type: local`, JSONC kept, `timeout` kept, `{env:...}` / `{file:...}` refused) join the hosts; neither draws the globe (tools answer in text); ported from Vibe Atlas ddf1117, from the Roo-Code v3.54.0 and kilocode v7.10.0 sources, neither run; `setup.test.ts` 92 tests (was 71), backend 218 / UI 121 / scripts 127 / worker 5 pass, typecheck, smoke and examples clean.
- **2026-12-21, `setup --write cline` (branch `r15/cline-setup`)** — Cline joins the hosts: `cline_mcp_settings.json`, `mcpServers`, entry `{ type: stdio, command, args }` (plain JSON, so comments are refused; Cline's own `disabled` / `autoApprove` / `timeout` / `metadata` kept); the Cline 4.x file (`~/.cline/data/settings/`, `$CLINE_MCP_SETTINGS_PATH` / `$CLINE_DATA_DIR` / `$CLINE_DIR`) by default, else the first Cline 3.x VS Code-storage file that exists, `--editor shared|code|insiders|vscodium|cursor|windsurf` picks; the globe does not draw in Cline (tools answer in text); read from Cline's source (tags v4.1.30, v3.88.1), Cline not run.
- **2026-12-21, `setup --write copilot` and an opt-in `--vscode-file root` (branch `r14/setup`)** — GitHub Copilot CLI joins the hosts (`$COPILOT_HOME` or `~/.copilot/mcp-config.json`; a terminal, tools answer in text) and `--vscode-file root` writes VS Code's project-root `.mcp.json` (its docs deprecate `.vscode/mcp.json`, removal February 2027); default writes unchanged, same guarantees, sources cited in `setup-write.ts`, neither app run.
- **2026-12-21, connect it in one line: `setup` (branch `r13/trip-setup`)** — no more hand-edited
  JSON. `npx -y github:baytechgenai-max/tripcanvas#main setup` (or `node backend/dist/index.js
  setup` in a clone) prints the config for Claude Desktop, VS Code, Claude Code, Codex, Cursor and
  Gemini CLI with this machine's paths, and says that Claude Desktop and VS Code are the MCP Apps
  hosts where the globe draws. `setup --write <host>` / `--remove <host>` edit that host's file:
  diff shown and a question asked (nothing written without a terminal unless `--yes`), backup to
  `<file>.tripcanvas-<time>.bak`, only the `tripcanvas` entry touched (other servers, comments,
  indentation and line ends kept; add then remove gives the file back byte for byte), re-run is a
  no-op, a stale entry is replaced, a file that does not parse is refused and left alone. Claude
  Code goes through `claude mcp add-json --scope user` when `claude` is on PATH. Each host's docs
  URL is cited in `backend/src/setup-write.ts`. The line is `node <clone>/backend/dist/index.js`,
  or from npx's cache `npx -y github:baytechgenai-max/tripcanvas#<7-char commit> serve`: the root
  bin gained `setup` and `serve`, and a git install now builds the server in `prepare` (view plus a
  self-contained 2.8 MB bundle, `scripts/build-backend.mjs --self-contained`; `install.json`
  records the commit). Without `setup` the server is unchanged (stdio default, `--http`); its
  bundle grew from 100 to 148 kB. Measured: `npx -y git+file://<this checkout>#<commit> setup` from
  an empty npm cache in 9 s (install 40 MB, was 36), and the pinned line it printed answered
  `tools/list` with Claude Desktop's minimal `PATH` (6 s; 7 s cold on Node 20.19 / npm 10.8). Hand
  run in a throwaway HOME for claude-desktop and vscode, server started from the written entry.
  New `backend/test/setup.test.ts` (39 tests, temporary HOME / APPDATA / XDG and project, fake
  `claude`). `npm test` 162 + 114 + 121 + 5 pass, typecheck clean, smoke and examples OK. Not yet
  run inside a real host app; `#main setup` works once this is on GitHub's `main`.
- **2026-12-21, 20 more cities for multi-city routes (branch `r11/trip-cities`)** — the README
  roadmap item. Ljubljana, Zagreb, Split, Kotor, Sarajevo, Belgrade; Stockholm, Oslo, Helsinki,
  Tallinn; Berlin, Krakow; Lima, La Paz, Quito, Santiago; Hue, Hoi An; Casablanca, Rabat (12-16
  sights each, 251 in all). Every coordinate from Wikipedia / Wikidata; climate from Open-Meteo's
  ERA5 archive 2015-2024; daily costs from an anchor city scaled by the World Bank price level;
  76 sight prices and 20 closing days from Wikivoyage listings (some listings are years old), 90
  free public places, 85 prices that found no source marked `estimate` (60 after branch `r13/trip-data` found 25 on official sites and dated Wikivoyage listings, 59 after `r14/trip-data` found Storkyrkan's); durations, blurbs and tips
  are editorial. Per-fact sources in `data/sources/2026-12-21-new-cities.json`. Verification: the
  Wikipedia/Wikidata pass (new `--batch` flag: 50 titles a request; Wikipedia was rate-limiting the
  REST calls) confirmed 238 and corrected 3 (reviewed corrections to the Wikidata point: My Son,
  Omis, Kastela), OpenStreetMap 2 more; 8 logged unconfirmed with the reason. 10 reviewed aliases
  for new sights, 5 for older ones (4 older sights verified: 826 -> 830). Rail: Norway and Slovenia
  join the European network (Copenhagen-Stockholm 5 h, Stockholm-Oslo 5.5 h, Ljubljana-Munich
  6.3 h / Vienna 6 h / Budapest 7.5 h, from Wikivoyage, still unverified); Berlin is a destination.
  No existing plan changed (snapshot diff: the city list in the tool description, the data note
  and explore rankings only). `npm test` 123 + 114 + 117 + 5, typecheck clean, examples OK
  (explore block refreshed), validate:data and verification --strict OK; view 368.02 kB (unchanged,
  budget 370); web demo host.js 329.9 kB gzip (was ~305, budget 360), `web:check` local OK.

- **2026-12-20, live weather and exchange rates, off by default (branch `r10/trip-live`)** — the
  README roadmap item. `--live weather,fx` or `TRIPCANVAS_LIVE` adds to `plan_trip` the Open-Meteo
  forecast (or the same dates over the last three years of records) per city and day, and the
  budget in every city's currency (plus an optional `currency`) at the ECB rates via Frankfurter.
  Keyless; server-side only (the view's CSP stays `connect-src 'none'`); 4 s timeout, in-process
  cache, one-minute back-off; any failure leaves the plan whole and says what is unavailable.
  Marked live with source, licence, credit and fetch time in text and `structuredContent.live`;
  the view shows a Live card only then. Off = byte-identical answers and DOM to 58a296d (snapshot
  tests, fetch counted 0). Tests on a fake network; `npm run live:probe -- --yes` the only real
  call (not in CI). `npm test` 123 + 114 + 117 + 5, typecheck clean, `check:app` 22/22, e2e OK
  (new section 10 with a local stand-in), web:build + web:check OK. View 368.0 kB (budget 370).
  [Log](logs/2026-12-20-r10-trip-live.md).

- **2026-12-20, reorder days and stops behind a switch (branch `r10/trip-reorder`)** — the README
  roadmap item. Off by default; `?reorder=on` (the test host, `npm run demo` and the web demo pass
  their page's parameter to the view), `<meta name="tripcanvas-ui-reorder" content="on">` or
  `window.TRIPCANVAS_UI_REORDER = true` turn it on. Every stop and day in all three layouts gets
  Earlier / Later buttons (44 px; Enter, Space, Alt+Up / Alt+Down) and a drag grip (mouse, pen,
  touch); each move re-plans through `plan_trip` with the new `order` argument, so times, the
  arrival day, closing-day warnings, the budget and the text summary come from the engine; a live
  region says where the item landed, focus follows it, and the model is told. `order` is echoed
  in `request.order` and survives later re-plans and exports. Gates: `npm test` 108 + 109 + 117 + 5,
  typecheck, e2e (new section: keyboard in 3 layouts, mouse and touch drags, refused move), layout
  200 cases (72 with the switch on), a11y (6 more pages), `check:app` 22/22, web:check (new step);
  with the switch off the view renders identically to `main` (ui-snapshot 36/36). View 358.8 →
  365.0 kB. [Log](logs/2026-12-20-r10-trip-reorder.md). The live demo is not redeployed.

- **2026-12-20, start a new MCP App in one command (branch `r9/trip-template`)** — after the auditor's
  suggestion to position the repo as a template: `npx -y github:baytechgenai-max/tripcanvas#<short-hash> create my-app`
  writes the fork skeleton with no clone (one bin, `scripts/cli.mjs`: `create` or the check; `prepare` saves the
  dependency versions and the AppBridge host to `scripts/skeleton/sources.json` for the git install). The new App
  builds, passes its 5 tests and `check:app --render --strict` with no warnings, and has no travel code (scanned).
  `npm run check:create` measures the whole path from an empty npm cache (Node 20 and 24, numbers in the
  [log](logs/2026-12-20-r9-create.md)); CI runs it on Linux in the `browser` (Node 22) and `quickstart` (Node 20) jobs.
  README's first screen: 1 check your MCP App, 2 start a new MCP App, 3 TripCanvas. The README pins `create` to
  `1420ada`, the commit that adds it: it resolves on GitHub only once that commit is pushed unchanged (no rebase
  or squash).
- **2026-12-20, the Action from another repository (branch `r9/check-action`)** — the form a
  stranger pastes, `uses: baytechgenai-max/tripcanvas/tools/mcp-app-check@<full sha>`, run with act
  from throwaway repositories: Node.js 21/21 (Node 22 and 20), Python 19/19 (`setup-python`,
  `python server.py`), and a failing Python App showing the annotations. `tools/mcp-app-check/README.md`
  "In GitHub Actions" now has a full Node.js and a full Python workflow pinned to that SHA with a
  comment per input, an inputs table, and "What a pull request shows" (annotations, step summary).
  A new test keeps the README's workflows pinned to a full SHA and limited to declared inputs. The
  size-limit and hint fixes now give the Python SDK form too. [Log](logs/2026-12-20-r9-check-action.md).

- **2026-12-20, accessibility of the web demo (branch `r8/a11y`)** — audit of tripcanvas-30u.pages.dev at 390 and
  1280 px, light and dark, axe-core inside the view's iframe too. Fixed: **touch targets on phones** (63 controls in the
  view under 44 px: remove buttons 23x22, day steppers 50x23, switches 27 px tall; the page's inputs 31 px, buttons
  34-36 px, the "What the model sees" toggle 20 px; now 44 px under 520 px wide or on any coarse pointer, all three
  layouts); **the globe canvas had a name but no role** (screen readers may skip a bare `<canvas>`; now
  `role="application"`, `aria-roledescription="globe"`); **"+1 day in Osaka" was named "One more day in Osaka"**
  (axe `label-content-name-mismatch`, WCAG 2.5.3; now the visible text is the name); explicit focus rings on the
  page's inputs. Already fine: Tab reaches every control, no trap, reduced motion stops the globe (0 frames in 2 s).
  `web:check` gains a phone pass (44 px targets in page and view, globe role and name, label in name) that fails
  against the live demo; `web:check` OK, `test:ui` 98/98, `test:scripts` 109/109, typecheck, `a11y` OK,
  `layout` OK (128 cases). `logs/2026-12-20-r8-a11y.md`
- **2026-12-20, the check with no clone (branch `r7c/check`)** — `npx -y github:baytechgenai-max/tripcanvas#<commit> --render -- <server command>`
  installs only the check from git (npm runs `npm install` and `prepare` in its temporary clone,
  then packs the root package's `files`), about 8 s from an empty npm cache; CI runs the same from
  each commit through a `git+file://` URL. New warning `ui-legacy-key` for the deprecated
  `_meta["ui/resourceUri"]` key (MCPJam 7.5.0 flags it; mirrored keys from `registerAppTool` are
  fine), and `--format junit`. [Log](logs/2026-12-20-r7c-check-npx.md).

- **2026-12-20, `view-width`: the view at phone width (branch `r6/trip`)** — with `--render` the
  check loads the view again in a 360 px frame with a phone host's context (`platform: "mobile"`,
  touch, `containerDimensions`) and warns when it is wider than its frame, naming the element.
  Why this one: phones are where an inline view has the least room, the MCP Apps host context has
  `platform: "mobile"` for exactly this, and none of the other checkers checks it (their packages
  read). On the 20 official examples that start over stdio, `transcript` is 376 px wide at 360
  (its control row), 19 fit; TripCanvas fits (21/21). Self-test 17/17 here (3 new cases, one
  proving the mobile context reaches the view). The host page (`scripts/e2e/host.ts`) takes extra
  host context from `HOST_CONTEXT` (opt-in). Same check in the standalone repository.

- **2026-12-20, the check without npm (branch `r6/trip`)** — the GitHub Action works from this
  public repository with no npm package: with `package` empty (the default) its install step runs
  `npm ci --ignore-scripts` in the repository GitHub downloads for
  `uses: baytechgenai-max/tripcanvas/tools/mcp-app-check@<sha>` and runs `scripts/app-check.mjs`
  from it (it used to stop with "Set the package input", so the documented workflow could not run
  as written). `package` (a tarball, or an exact version once published) stays optional; an
  `action.yml` copied out of the repository stops with a clear error. The README's "Check your
  MCP App" block is now copy-paste from nothing (clone, `npm ci`, run; Chrome or Chromium; timed).
  `node scripts/app-check.mjs --help` / `--version` exit 0 (they were "unknown option", exit 2).
  The Action's test failed on Windows CI (`core.autocrlf` CRLF in `action.yml`): `parseAction`
  reads CRLF, the tests find Git Bash. Same change in the standalone `mcp_app_check` repository.
  New tests fail on the old code; `check:app:package` runs the Action's steps with the tarball and
  with no package (real `npm ci` in a copy of only the files that path needs): both 20/20 on TripCanvas.

- **2026-12-19, QA fixes for the check (branch `r4/qa-fix`)** — destructive tools (explicit
  `destructiveHint: true`) are no longer called with generated arguments or probed (`--call` /
  `--allow-destructive` to test them); `--format github` defuses workflow commands in server
  strings; no browser or a broken server gives the documented exit-2 error object, never an empty
  stdout or a stack trace; the selftest no longer depends on a 4 s page load; the Action's
  `package` input has no default; README's MCPJam sentence reworded to what the released 7.4.0
  shows. Gate green from `/tmp`. [Log](logs/2026-12-19-qa-fix.md),
  [decision](key_decisions/2026-12-19-app-check-qa-fixes.md).

- **2026-12-19, the check for CI and for ext-apps 2.2.0 (branch `r4/check`)** — arguments
  generated from the input schema are now realistic (formats, lengths, patterns, ranges and steps,
  nested objects and lists, `$ref`, the author's defaults, examples and "for example ..." in
  descriptions; a refused call is tried once more with every optional field, not for destructive
  tools): TripCanvas passes without `--calls` (was 17/1/0 that way). `--json` has a versioned
  shape and `--format github` writes annotations with the fix and a step summary; exit codes
  documented. A composite GitHub Action (`tools/mcp-app-check/action.yml`, file only, needs the
  npm package first). New checks for ext-apps 2.2.0 (entrypoints, display modes, view state),
  reported only for Apps that use them; the repo moves to ext-apps 2.2.0 (view 350.9 → 358.3 kB,
  103 → 106 kB gzip). README: an honest comparison with `mcp-app-debug` and MCPJam, and the 12-17
  review gets a dated correction. Gate green from `/tmp` after a machine restart (load 30–48).
  [Log](logs/2026-12-19-r4-app-check.md).
- **2026-12-17, audit fixes (branch `hexagon3/checker-first`)** — README now leads with
  `mcp-app-check` (what it catches, one command, its real finding on the official
  scenario-modeler example, rerun today), then TripCanvas as the reference App, then travellers;
  everything from Quick start down is byte-identical, `<!-- quickstart -->` blocks included.
  `backend/test/hostile.test.ts` no longer uses wall-clock bounds (sizes, a short-vs-long-input
  same-answer check and CPU time instead; unclipped interests or echoes still fail it). The check
  run on Baton, Vibe Atlas and FounderKit: [docs/APP_CHECK_FINDINGS.md](docs/APP_CHECK_FINDINGS.md).
  [Log](logs/2026-12-17-r3-fixes.md).
- **2026-12-17, hexagon push: the MCP App check** — decided to win developers first (evidence:
  travellers cannot install it today, ext-apps downloads 7.8 M → 45.3 M a month June → November,
  and no starter or framework ships a check of an existing App; correction 2026-12-19: other
  tools do check one, `mcp-app-debug` and MCPJam `apps conformance`, see README "How it
  compares"). `scripts/app-check.mjs`
  (`npm run check:app`) checks any MCP App server, stdio or URL, any language: 12 protocol checks
  (UI tool, MIME type, self-contained view, size, descriptions, hints, input limits, text plus
  `structuredContent`, oversized input refused) and, with `--render`, 5 in the official
  `AppBridge` (handshake, draws the result, error result, network, console), each with its fix.
  The skeleton ships it and `skeleton:check` requires 0 warnings. TripCanvas's view and the
  skeleton's now set `app.onerror` (handler exceptions were swallowed). Fixed: `app-check.mjs` and
  `make-skeleton.mjs` did nothing when started through a symlinked path (macOS `/tmp`).
  [Review and scorecard](reviews/2026-12-17-hexagon.md), [log](logs/2026-12-17-hexagon.md).
- **2026-12-17, README demo clip** — `docs/screenshots/demo-clip.mp4` (10.9 s, 390 kB) and `.gif` (1.4 MB), recorded headless from the local web-demo build (plan a trip, globe turns, tier switch); remake with `scripts/record-clip.mjs` + `scripts/cut-clip.sh`. Not recorded in a real chat host.
- **2026-12-15, host steps and interview kit (docs only)** — README "Use it in your chat app":
  Claude Desktop, VS Code, Claude web and ChatGPT through a `cloudflared` tunnel (with
  `--allow-origin`), DeepSeek Harness (core `dsh` shows no view; `dsh-mcp-apps` limits). Marked not
  yet run in those apps. `docs/USER_INTERVIEWS.md`: the V3 interview kit with an empty results
  table. [log](logs/2026-12-15-hosts-and-interviews.md)
- **2026-12-15, OpenStreetMap pass and re-check** — 786 → 826 of 888 sights verified (93%).
  `scripts/verify-osm.mjs` checks the sights Wikipedia did not settle against OpenStreetMap
  (Nominatim, 1 request/s, cached; rules in `scripts/verify/osm-match.mjs`: same name rules and
  tolerances plus an OSM kind that fits the category; 9 offline tests on recorded responses): 41 of
  102 confirmed, citing the OSM object; no sight moved. Seeded self-check of 20 of them against the
  OSM editing API: 0 wrong. The 485 records verified before 12-15 were re-run through the audited
  matcher: 116 disagreements, each looked up by hand (Wikipedia, Wikidata, OSM): 114 supported, 1
  re-sourced (Brickfields), 1 downgraded (Groot Constantia, 700 m from the estate in two agreeing
  sources). ODbL credit added to `data/SCHEMA.md` and the README.
  [Log](logs/2026-12-15-osm-recheck.md), [decision](key_decisions/2026-12-15-openstreetmap-source.md).
- **2026-12-15, claims fix** — docs only, no code path changed except `check-remote.mjs` (now needs
  a URL) and the Worker's `ALLOWED_HOSTS` (a placeholder). From the
  [claims audit](logs/2026-12-15-claims-fix.md): the placeholder org `ORG-TBD` (a real third-party
  GitHub org) replaced by `baytechgenai-max` in `backend/package.json`, `backend/README.md` and the
  CHANGELOG; `npx tripcanvas-mcp` marked as after the npm release (the name is not registered) with
  the `node …/backend/dist/index.js` form instead; "renders its UI in Claude, ChatGPT …" and "a real
  host" reworded (made for MCP Apps hosts, tested in the official `AppBridge` in headless Chrome, not
  yet in a real host); `infra/remote/README.md` retitled "Deploying your own TripCanvas endpoint
  (none is running)"; README's CI line, server size (75 kB) and this file's test counts, sizes and
  release blockers refreshed from CI run 49372930526. [Log](logs/2026-12-15-claims-fix.md).
- **2026-12-15, data verification audit** — an independent check of the 313 sights the matcher
  verified (random sample of 60, all 62 aliases, both corrections, then a fresh sample of 40 after
  the fix), each against the Wikipedia REST API and Wikidata. False positives in the first run: 3 of
  60 sampled and 4 of 50 aliased confirmations; estimated 5.4% of the 313 (95% CI 2.6–11.8%). Causes:
  a suburb or barrio page taken for a sight in it, a containing island or village lending its 3 km
  tolerance, Wikidata's stated precision ignored, and aliases to larger places. Matcher fixed with 7
  recorded-fixture tests; records re-derived from the run's cache; 12 confirmations downgraded with
  a reason, none upgraded; 9 aliases withdrawn; new `scripts/verify/rejections.json`. Fresh sample
  after the fix: 2 of 40 still wrong (fixed by rejection); estimated residual 2.6% (0–9.6%).
  786/888 verified. [Review](reviews/2026-12-15-data-verification-audit.md).
- **2026-12-15, data verification** — 485 → 786 of 888 sights verified (89%), after the audit above. `scripts/verify-wikidata.mjs`
  checks open sights against the Wikipedia REST/action APIs and Wikidata (P625, P31), cached and
  rate-limited; matching rules in `scripts/verify/match.mjs` with 17 offline tests on recorded
  evidence. Tolerances: 400 m for a single site, 1 km for an area, 3 km for a town, island or park;
  GCJ-02 shifts and coarse source points are flagged, never confirmed. 311 confirmed, 2 corrected
  (Bou Inania Madrasa 405 m, Tianzifang GCJ-02), 90 unconfirmed with a reason each (the audit
  above moved 12 of the 311 back). 62 reviewed aliases (53 after the audit) in `scripts/verify/aliases.json`. Rail times untouched (still estimates).
  [Log](logs/2026-12-15-data-verification.md), [decision](key_decisions/2026-12-15-wikidata-verification.md).
- **2026-12-15, the reference MCP App (decision D6)** — no change to the server, engine or view.
  README gains "The reference MCP App" (each pattern with the files to read) and links the live
  browser demo. `docs/FORK_AS_TEMPLATE.md`: start from a generated
  skeleton (`npm run skeleton -- ../my-app`) or fork and cut down (rename / delete / keep tables).
  Static web demo (`npm run web:build`, `web:check`): the MCP server runs in the page over the SDK's
  in-memory transport, deployed to <https://tripcanvas-30u.pages.dev> and checked there in headless
  Chrome; a leak scan with its own tests guards what gets published. The demo page is shared with
  `npm run demo` and shows what the model sees. Gate: typecheck, build, engine 87/87, view 98/98,
  scripts 5/5, smoke, examples, e2e, layout 128 + 4, a11y, web:check, skeleton:check green;
  `ui-snapshot` differs in 36/36 (layout picker 4 px narrower, same Chrome, view byte-identical to
  the main checkout's build: an environment change, record not re-saved). Decisions in
  [key_decisions/2026-12-15-reference-app.md](key_decisions/2026-12-15-reference-app.md).
  [Log](logs/2026-12-15-reference-app.md).

- **2026-12-13, review of the 12-12 optimize rounds** — no features. Read the four rounds' changes
  for bugs; each suspicion got a failing test first. Fixed: a trip with a city over 30 days (60 in
  Tokyo, 31 in Rome) planned but could not be re-planned or exported from the view (its echoed
  request broke the per-city cap of 30; now 60 in the schema, engine and day steppers, which also
  jumped a 45-day stay to 30); a budget under $0.50 echoed `budgetUSD: 0`, which the schema refuses;
  switching reduced motion on mid-march often froze the route (Chrome drops the change event for a
  media query the loop had just read; the loop now compares); the globe kept its old colours when
  the OS scheme flipped with no host theme. Discarded with evidence: the faster resolver (120 000
  queries identical to a rebuilt old resolver), `topo-pack`, the result gate (12 267 real plans and
  2 000 explores, 0 rejected), the input limits otherwise, ICS folding and Markdown escaping (3 000
  hostile names). Gate: typecheck, build, engine 86/86, view 97/97, smoke, examples, data, e2e,
  layout 128 + 4, a11y, snapshot 36/36. Under heavy load (a game at ~450% CPU) two wall-clock
  budgets tripped on some runs, old and new code alike (A/B in the log).
  [Log](logs/2026-12-13-review.md).
- **2026-12-12, optimize round 4** — no features. Size limits on every tool input (a call by the
  team lead for the owner, [pending owner review](key_decisions/2026-12-12-optimize-calls.md)):
  200 characters per name, interest, sight id or date; 2 000 for `destinations` / `interests` as
  text; 12 cities, 40 interests, 200 excluded sights; days 60 unchanged. Published in the schema
  (`maxLength` / `maxItems`); one over gets a tool error naming the field and the limit
  (`interests: at most 40 items`), over stdio and HTTP, without echoing the input. Round 3's floods
  now stop at validation (0.2–0.3 ms server time); no `docs/EXAMPLES.md` change. HTTP body cap
  stated as 100 kB (unchanged; a request at every limit is ~52 kB) and its 413 names the limit.
  Over stdio the SDK's line reader still dominates multi-MB messages (0.25–0.48 → 0.22–0.41 s).
  [Log](logs/2026-12-12-optimize.md#round-4-input-size-limits).
- **2026-12-12, optimize round 3** — no features. Seeded fuzz of all four tools over stdio, HTTP
  and the engine (hostile unicode, NUL, RTL overrides, prototype names, floods, wrong types, deep
  nesting, repeated keys). Fixes with evidence and regression tests: "constructor" as a destination
  threw inside the resolver and the caller got "alias.split is not a function" (as an interest it
  echoed "function Object() { [native code] }"); typed text was quoted back unbounded (3000 unknown
  interests: 1.9 MB answer, now ~10 kB) and with NUL / RTL overrides (now cleaned, 40 characters,
  five items and "N more", 24 interests read); any unexpected exception's text went to the caller
  (now logged, fixed message); iCalendar let a bare CR or NUL through; typed links / HTML went into
  the Markdown notes unescaped. View: a malformed result threw in every layout (36 of 39 probes) or
  printed "$NaN"; `ui/model.ts` now gates every result (toast, current view kept, bounded DOM).
  e2e 18 → 13 s (globe checks run alongside). [Log](logs/2026-12-12-optimize.md#round-3-hostile-and-extreme-input-exports-the-views-gate-a-faster-e2e).

- **2026-12-12, optimize loop** — no features. Globe: asks for animation frames only while
  something moves (settled Explore / reduced motion ~6 → 0 ms/s), stops off screen, and draws the
  marching route and the waiting spin ~30 times a second at clock speed (settled trip 21.5 → 12.3,
  waiting 121 → 64 ms/s). View 385.6 → 347.2 kB: land arcs packed losslessly
  (`frontend/src/topo-pack.ts`, identical pixels) and unused MCP client modules dropped. Cached
  `Intl` formatters: 40-day re-render ~20% faster (an eager version delayed first paint by ~8 ms
  and was made lazy). Fixes with evidence: `GET`/`DELETE /mcp` answered 404 and the SDK client
  logged "Failed to open SSE stream" on every connection (now 405); a right press on the globe
  started a drag that never ended on macOS; smoke used a fixed port. Gate 4 min 36 s → about a
  minute (layout/a11y no longer wait 1.2 s per page for a globe they do not check).
  [Log](logs/2026-12-12-optimize.md).
- **2026-12-12, optimize round 2** — no features. Snapshot flake root-caused: GPU rasterization
  shifts a few anti-aliased corner pixels now and then (11 of 2880 captures; 0 of 3240 on the CPU),
  so `ui-snapshot` rasterizes on the CPU and records carry browser + raster; the 12-11 record is
  retired and the default is `record-2026-12-12-cpu.json` (15/15 runs green). Release
  re-rehearsed from a real tarball. Fixes with evidence: a 90 kB destination held the server 5.6 s
  (now 12 ms; name lookup also ~2× faster for every plan); malformed / oversized HTTP bodies got an
  HTML page with the stack (now JSON-RPC errors); a taken port printed "listening" and exited 0;
  under forced colours the chosen tier/pace/mode looked like the others in every layout (now the
  system highlight, checked by `npm run a11y`). Layout, a11y and snapshot checks run their contexts
  side by side: gate plus snapshot 61 → 43 s. [Log](logs/2026-12-12-optimize.md#round-2-the-snapshot-flake-the-render-record-release-re-rehearsal-robustness-forced-colours).
- **2026-12-11, owner decisions** — recorded in the ADRs (below). Follow-ups: the data note in
  every tool result and the Markdown export (`backend/src/engine/provenance.ts`, `dataQuality` in
  `structuredContent`, a test that keeps 485/888 in step with the logs, a smoke assertion);
  README, `backend/README.md`, `docs/EXAMPLES.md` (intro only; the quoted output is unchanged),
  `docs/ARCHITECTURE.md`, `data/SCHEMA.md`, CHANGELOG; `backend/package.json` gains `author`
  and placeholder `repository` / `homepage` / `bugs` (`ORG-TBD`, a real third-party org; replaced
  by `baytechgenai-max` on 12-15). `LICENSE` already named
  "TripCanvas contributors" (and the package copy matches).
- **2026-12-11, loop 5** — Interaction pass on Explore and the globe, nine fixes with tests or e2e
  steps: a second change while a call is in flight was dropped (two quick arrows ended on the
  first choice; now the newest waits and runs); keyboard focus on an explore card did not turn the
  globe; clicks were matched to true, not drawn, pin positions (9 of 39 clicks on Kyoto/Osaka picked
  the wrong city or nothing); Ctrl/Alt/Meta keys on the globe were swallowed (page zoom, back);
  no keyboard way to pick a city (N/P now); Compact jumps landed on folded days; reduced motion
  still eased; label halos spiked; the demo's "8 days in Japan" planned 12. Globe redraw: 60 frames
  a second in every state → only on change, plus an offscreen land layer: settled 12-city trip
  122 → 18 ms/s main thread. `docs/screenshots/` regenerated (new "via" set in all three layouts,
  light and dark); README, ARCHITECTURE, UI, SCHEMA brought in line with the code.
  [Log](logs/2026-12-11-loop5.md).
- **2026-12-11, loop 4** — Train changes in the view: all three layouts show "via London" on the
  arrival chip, the alternative chip and Compact's day digest. The text comes from a new
  `ThemeActions.describeLeg` (`frontend/src/ui/legs.ts`), so no layout builds journey text itself;
  trips without changes render identically (36/36). Rail graph sanity test, which found two real
  asymmetries: fractional-hour sums rounded 40 of 562 routes 0.1 h low (Edinburgh → Rome 19.3 h,
  back 19.4 h) and a tie (Berlin ↔ Budapest) gave different changes each way; routes are now summed
  in minutes and searched once per pair (no leg switches between train and flight). Rail durations
  marked unverified in `rail.ts`, `data/SCHEMA.md` and the readiness review. `.dockerignore` cuts
  the build context from 98 MB to 1.5 MB; image rebuilt and smoke-tested.
  [Log](logs/2026-12-11-loop3.md#loop-4-train-changes-in-the-view-rail-graph-sanity-docker-context).
- **2026-12-11, loop 3** — Rail detours: trains are timed over a graph of direct services
  (`backend/src/engine/rail.ts`, approximate timetable durations, 45 min per change, 30 min station
  access) instead of the straight line. Edinburgh → Amsterdam 4.4 h → 9.7 h via London (now flies
  by default, train offered); Madrid → Paris 6.7 → 10.6 h via Barcelona; Paris → Rome 7.0 → 11.7 h
  via Milan; Lisbon → Seville 2.3 h → no practical train; Beijing → Shanghai 6.8 → 5.0 h. Legs name
  their changes (`via`). Train-mode arrival days are timed by the train (they used the flight).
  `docs/EXAMPLES.md` train example updated. UI: tier, pace, mode and style switches are radio
  groups (roving tabindex, arrows, Home/End) in all three layouts; a failed re-plan resyncs the
  switch. Release re-rehearsed: pack, tarball smoke, Docker. [Log](logs/2026-12-11-loop3.md).
- **2026-12-11** — two parallel streams. Engine: 4 planner bugs fixed with 8 regression tests
  (trains across seas, train mode flying silently, overlapping late-day stops, NaN inputs);
  the data validator now rejects fixed starts that run past midnight. Release rehearsal:
  `LICENSE` now ships in the package (236.9 kB), packed tarball and Docker image smoke-tested.
  UI: Classic's CSS moved to a scoped `classic.css` with strict isolation enforced by a test
  (a new layout inherits 8 rules instead of 56; Classic/Timeline pixel-identical, 24/24);
  skeleton replaces the empty paragraph; narrow hosts default to Timeline; third layout Compact.
  UI loop 2: over-budget badge contrast fixed with `--bad`/`--bad-ink` tokens (dark 4.18 → ~7:1)
  and an over-budget a11y fixture; keyboard focus no longer falls to the page after removing a
  stop, Undo, full-screen toggle, city strip or an explore card (12 failing checks → 0); e2e and
  demo use free ports; Compact screenshots in `docs/screenshots/`.
  Dataset verification made no progress (no search route). Logs:
  [data/engine](logs/2026-12-11-data-engine-stream.md), [UI](logs/2026-12-11-ui-stream.md).
- **2026-12-05** — test/optimize pass: 10 frontend tests for theme resolution; benchmark covers
  the max-size trip; Docker image and `npm pack` rehearsed; verification slice of 13 sights
  (2 Beijing GCJ-02 corrections). Coverage 472 → 485 of 888 (55%).
- **2026-12-04** — pluggable UI themes: `frontend/src/ui/` contract + registry, `classic` and
  `timeline` layouts, Layout picker, scoped theme CSS, theme-switch e2e.
- **2026-12-03** — full green suite, Docker image exercised, npm pack with corrected data;
  120 concurrent HTTP calls in 294 ms.
- **2026-12-02/03** — resolver hardening (countries, typos, known-elsewhere), interest
  canonicalisation, train mode, GCJ-02 corrections for China.

## Known gaps / next

1. **Data verification: 42 sights still unconfirmed (known gap)** — 2606/2648 (98%) on 2026-12-23, after Port Moresby (Papua New Guinea), Apia (Samoa) and Antananarivo (Madagascar) were added with 15 sights each, all 45 confirmed against OpenStreetMap objects ([log](logs/2026-12-23-r26-cities-next2.md)); before that 2561/2603, after a pass over the 63 sights still unverified ([log](logs/2026-12-23-r25-verify-more.md)) that settled 21: 17 confirmed — 3 by the OSM matcher (Ngong Hills, Tophet of Salammbô, Matka Canyon), 2 against Wikidata P625 (Lausanne-Vidy Roman Museum Q3330776, Kernavė Mounds Q16456278), and 12 reviewed by hand where the OpenStreetMap object is the sight itself but the name or kind table refused it (Daan Viljoen Game Park, Kokrobite Beach, Lago de Coatepeque, Jardí del Túria, Safed Dara Ski Resort, Bärenpark/Bear park, Higashi-chaya street, Sanctuary of the paphian Aphrodite, Villa Abdelatif, Plaza Mayor Antigua, Lago di Lugano, Parc national des gorges de Rivière Noire) — and 4 corrected where two independent sources agree (Mileștii Mici Winery from Q15625039 + OSM node 9132252839, Hisor Fortress from Q20614705 + OSM way 42488771, Orheiul Vechi from Q2382751 + OSM node 394553269, Ala-Archa National Park from Q40544 + OSM relation 15580081). The 42 left are mostly sights whose point is a whole-arc-minute Wikipedia point and whose OSM object is a settlement or a kind their category refuses, or lies just outside the tolerance (Waiheke Island 6.4 km, Lamma Island 4.4 km, Akagera 4.5 km, Akamas 4.3 km, Sunnegga 4.1 km, Coconut Grove 2.3 km, Blue Mountains, Phang Nga Bay 5.3 km, Parangtritis 1.9 km, Treichville 1.1 km, Gross Barmen 1.4 km), the four experiences with no single place (Fez cooking class, Mi Teleférico, the Fira-Oia trail, the Venice gondola ride), and sights with no OSM object naming them (Souk el-Attarine, La Boquilla mangroves, the French Concession, Sanur Beach, Nagarkot viewpoint, Sadarghat, Tamana Caves, Cartagena, Cricova); each record says why. `node scripts/verification-status.mjs --list` lists them. For a person to decide: a schema rule for route/network anchors and for unnamed OSM areas; the matcher's kind words (no 'reserve', 'lago', 'musée', 'jardí') and kind table (tourism=zoo for a nature sight, tourism=attraction for a neighbourhood); and four OSM candidates 1-2 km outside tolerance (Gross Barmen, Sunnegga, Cricova, Samarkand's historic centre); see the log. Before that pass 2540/2603 (Luanda, Gaborone and Suva added with 15 sights each, all 45 confirmed against OpenStreetMap objects, [log](logs/2026-12-23-r25-cities.md)); before that 2495/2558 (r23 settled 15 of the 78 then left: 14 confirmed, 1 corrected, [log](logs/2026-12-23-r23-verify-rest.md)); before that 2480/2558 (San Juan and Managua added with 15 sights each, all 30 confirmed against OpenStreetMap objects; Tehran, Isfahan and Baghdad added with 45 sights, all 45 confirmed; Lusaka, Harare and Maputo added with 15 sights each, all 45 confirmed; Moscow added 2026-12-22 with 16 sights, all 16 confirmed), after a pass that settled 8 of the 21 the 2026-12-21 OpenStreetMap pass left ([log](logs/2026-12-22-r20-verify-sights.md)): 7 confirmed and 1 corrected (Zemun, to Serbian Wikipedia's 44.8418, 20.4089).
2. **Release blockers** ([readiness review](reviews/2026-12-11-release-readiness.md)):
   - done 12-15: private repository `baytechgenai-max/tripcanvas`; CI enabled and green (run
     49372930526); `backend/package.json` `repository` / `homepage` / `bugs` and the
     `backend/README.md` source link point there (interim home, decision N4 of the 12-15 go-live log);
   - GitHub organization not named: transfer the repository and update those fields;
   - npm name: `tripcanvas-mcp` is free on npm (registry 404 on 12-15) but not reserved; until it is
     published the docs say not to run `npx tripcanvas-mcp`;
   - clean install from the registry after publishing;
   - `mcp-app-check` (the check's package) is also unregistered on npm: reserve it. The Action no
     longer needs it (2026-12-20: with no `package` it runs the check from its own repository) and
     never installs it by default (`key_decisions/2026-12-19-app-check-qa-fixes.md`);
   - then tag v0.1.0 (the first published version; no bump): `.github/workflows/release.yml`
     (round 8, 2026-12-20; runs only on a pushed version tag, checks it against
     `backend/package.json`, runs CI's test job on Node 24 and publishes `backend` with
     `--provenance`; npm-side setup in its header).
   - **owner-gated (O3):** the public copy of the check here is 0.2.0; the standalone
     `mcp_app_check` repository (not public) is 0.3.0. Either port 0.3.0 into TripCanvas, or point
     TripCanvas's README and Action to the standalone repository once it exists. Kept at 0.2.0 here
     on 2026-12-20 because the checker's own launch (repository, version, timing) is decision O3.
3. **Rail durations: 140 of 140 sourced; operator figures checked for three of the four former gaps (2026-12-23)** — the stale text here had said 4 of 59 unsourced; those four (Hamburg-Amsterdam, Madrid-Lisbon, Verona-Florence, Verona-Rome) were sourced from Seat61's 2027 timetables in r14, and the graph has grown to 140 links, all sourced (`data/sources/2026-12-21-rail.json`; `UNVERIFIED_RAIL_LINKS` is empty; Vietnam's five links came from Seat61's 2027 timetable, [log](logs/2026-12-23-r25-rail-vietnam.md); five more came on 2026-12-23 extending Europe between existing cities, [log](logs/2026-12-23-r26-rail-europe.md); five more came on 2026-12-23 between cities already on the network — Tokyo-Hiroshima, Kyoto-Hiroshima, Milan-Naples, Venice-Naples and Berlin-Paris, the European three from Italo's and Trenitalia's operator pages and Seat61's 2027 timetable — [log](logs/2026-12-23-r27-rail-next3.md)). On 2026-12-22 the operators' own sites were read for those four ([log](logs/2026-12-22-r21-rail4.md)): NS International states Amsterdam-Hamburg 5 h 15 min; Trenitalia states minimum Frecciarossa times of 1 h 31 min Verona-Florence and 3 h 18 min Verona-Rome, Italo 1 h 32 min and 3 h 10 min; all agree with the graph within the match tolerance, so no link changed. Madrid-Lisbon still has no operator figure (Renfe returned HTTP 403, cp.pt unreachable on 2026-12-22) and keeps Seat61's derived 2027 timetable figure (9 h 9 min; the graph uses 10 h). Next: an operator figure for Madrid-Lisbon if its sites are reachable, operator figures in place of the guide/encyclopedia ones on the other 121 links, then move the graph to `data/`. Night trains, seasonal works and cross-border fares are not modelled. Morocco has a rail graph since 2026-12-23 (branch `r23/rail-new`, [log](logs/2026-12-23-r23-rail-morocco.md)): 5 sourced links on its own `morocco` network, Casablanca-Rabat 0.8 h (Al Boraq, 50 min), Casablanca-Fez 3.5 h, Rabat-Fez 2.8 h, Casablanca-Marrakech 2.7 h and Rabat-Marrakech 4.0 h, from English Wikipedia and Wikivoyage; all four Moroccan destinations are on it, five of its six pairs lead by train, and Fez-Marrakech at 7.5 h door to door routes via Casablanca and flies by default. India has a rail graph since 2026-12-23 (branch `r22/rail-india`, [log](logs/2026-12-23-r22-rail-india.md)): 3 sourced links — Mumbai-Jaipur 16.9 h (12955/12956 Superfast Express), Mumbai-New Delhi 15.5 h (12951/12952 Tejas Rajdhani) and New Delhi-Jaipur 3.5 h (20977 Vande Bharat), from English Wikipedia; Mumbai and Jaipur are the destinations and New Delhi is a hub until Delhi is a city, and the long Mumbai links (over 12 h door to door) are not offered beside a flight. Taiwan and Hong Kong have one since 2026-12-22 (branch `r21/rail-taiwan`, [log](logs/2026-12-22-r21-rail-taiwan.md)): 8 sourced links, Taipei to the THSR/TRA hubs and Hong Kong (West Kowloon) to Beijing and Shanghai; only Taipei and Hong Kong are destinations there so far, so Taichung, Tainan, Kaohsiung and Hualien are hubs until cities are added, and local MTR lines are not modelled.
4. **Smaller items** — the `ui-snapshot` record differs on this machine since 12-15 (layout picker
   `<select>` 4 px narrower in all 36 cases, same Chrome 159.0.8154.59, view unchanged): re-save it
   after checking the pictures; the demo's Pages address has a `-30u` suffix until a custom domain is attached; re-measure `npm run bench` on a fully idle machine (load ~15 in round 2);
   re-pack (after the server fixes of rounds 2 and 3) and rebuild the Docker image once the VM has disk; the
   `ui-snapshot` record needs re-saving after a Chrome update (`--fixtures-from`, see `docs/UI.md`); the view's footer
   says "planning estimates" but not the verified share (no view change was made for it); a dragged
   globe still projects the land every frame (1.7 ms); the marching route and idle spin run at
   ~30 fps for cost (`SLOW_FRAME_MS` in `globe.ts` if 60 is preferred); update the stale lines in `CLAUDE.md`
   (owner's call; six listed in the [loop 5 log](logs/2026-12-11-loop5.md#stale-lines-in-claudemd-for-the-owner-not-edited), plus the engine list now also misses `provenance.ts` and `echo.ts`, the frontend list `topo-pack.ts` and `ui/model.ts`); review the input size limits added in round 4 ([call](key_decisions/2026-12-12-optimize-calls.md), pending owner review). A multi-megabyte stdio message still costs 0.2–0.4 s in the SDK's line reader before validation (it re-concatenates and rescans its buffer per chunk; its own size cap drops a line without a reply): upstream. From the 12-13 review: a device-pixel-ratio change at the same CSS size (window moved to another display) is not followed by the globe's canvas, and headless Chrome cannot emulate one to test a fix; two wall-clock budgets (`hostile.test.ts` 300 ms, the smoke's 2 s 5 MB refusal) trip under heavy machine load; delete the two probe files `backend/test/_probe_r5.test.ts` and `frontend/test/_probe_model.test.mjs` (the second adds ~10 s or more to `npm test`).

## Owner decisions (2026-12-11)

- **Narrow default:** Timeline at 480 px or less; Compact stays opt-in only and is never a
  default. Revisit with real-host feedback. [ADR §2–3](key_decisions/2026-12-11-ui-isolation-narrow-default-compact.md#2-the-narrow-host-rule-timeline-at-480-px-or-less-below-every-explicit-setting)
- **CSS:** strict per-layout isolation (~35 duplicated rules), no shared primitives sheet. [ADR §1](key_decisions/2026-12-11-ui-isolation-narrow-default-compact.md#1-strict-style-isolation-duplicate-rules-rather-than-share-a-primitives-sheet)
- **Data verification:** skipped for now; unverified sights and rail durations ship labelled as
  estimates with the verified share shown (485/888 then; 826/888 after the 12-15 passes, audit and re-check). Kept as known gaps 1 and 3.
- **Rail thresholds:** the train leads up to 7 h, offered up to 12 h.
- **Rail graph:** stays in the engine for 0.1; moves to `data/` once verified.
- **Release:** 0.1.0 is the first published version, under a GitHub organization; copyright
  "TripCanvas contributors".
- Records: [owner decisions](key_decisions/2026-12-11-owner-decisions.md).

**Still pending:** the GitHub organization's name (the package fields point at the interim
`baytechgenai-max/tripcanvas` until then).

## Verify it

```bash
npm run typecheck && npm run build
npm test                 # engine tests + view tests (theme config, CSS scope)
npm run smoke && npm run examples
npm run e2e              # in-host, needs Chrome
npm run preview && npm run layout && npm run a11y
node --import tsx scripts/ui-snapshot.mjs compare   # render equivalence vs .ui-snapshot/record-2026-12-12-cpu.json
node --import tsx scripts/view-timing.mjs           # view + globe timings; pass builds to A/B them
node scripts/layout-check.mjs .preview/shots        # also screenshots (docs/UI.md says which to copy)
npm run validate:data && npm run verification
npm run bench && npm run report
npm run web:build && npm run web:check              # static demo: leak scan + headless Chrome (-- --url <site> for the live copy)
npm run skeleton:check                              # the fork skeleton builds and passes its own e2e
```

## Pointers

- Product/docs: `README.md`, `docs/UI.md`, `docs/EXAMPLES.md`, `docs/FORK_AS_TEMPLATE.md`.
- Live demo: <https://tripcanvas-30u.pages.dev> (`tripcanvas.pages.dev` belongs to someone else).
- Decisions and reviews: `key_decisions/`, `reviews/`, `logs/`.
- Data: `data/destinations/`, `data/verification/`, `data/SCHEMA.md`.
