// Rail timings. A straight line badly underestimates many train trips: Edinburgh to Amsterdam is
// 660 km as the crow flies, but the train runs through London and takes about 9 hours. So trains
// are timed over a small graph of direct services with approximate timetable durations, and a trip
// that changes trains pays a fixed connection allowance per change. Pure data and logic, no I/O.
//
// The durations are approximate fastest typical timetable times, rounded to the tenth of an hour,
// not live schedules. Hubs that are not destinations (Verona, Frankfurt, Hamburg, Vigo, Tsuruga)
// exist so connections route the way real ones do; Milan and Brussels were hubs until they became
// destinations on 2026-12-21.
//
// SOURCES: on 2026-12-21 every link was compared with a published journey time for its fastest
// regular direct service (Wikivoyage and Wikipedia, read at a stated page revision); the
// record, link by link, is data/sources/2026-12-21-rail.json. 55 matched within 15 minutes or 10%,
// 4 were corrected to the source (Seoul-Busan 2.7 -> 2.3, Madrid-Seville 2.6 -> 2.3, Munich-Venice
// 6.7 -> 9, Verona-Rome 3 -> 3.4); the last four links were read on Seat61 (2027 timetables), and
// none is left in UNVERIFIED_RAIL_LINKS (kept for a future link with no source). Twelve links
// were added later that day with the cities of branch r15 (Hiroshima, Nara, Kanazawa, Hakone, Naples,
// Valencia, Granada, and the Tsuruga hub), each with its source in the same record. Thirteen more came on
// 2026-12-22 with the Swiss cities (Zurich, Lucerne, Bern, Interlaken, Geneva): international ones from
// Seat61 (2027) and Wikivoyage, and the five domestic links no guide times from the official Swiss timetable
// for a weekday in January 2027 (via transport.opendata.ch), each in the same record. Twenty-five more
// came later that day with Basel, Lausanne, Lugano and Zermatt (and the Visp hub): Swiss domestic and
// cross-border links from the 2027 timetable, Paris/Frankfurt/Milan links from Seat61 (2027) and the
// Milan-Bern link from Wikivoyage (Switzerland). Eight more came on 2026-12-22 with Taiwan and
// Hong Kong: Taipei to Kaohsiung, Taichung, Tainan and Hualien (THSR and TRA) from Wikivoyage and
// Seat61, and Hong Kong's High Speed Rail to Beijing and Shanghai from Wikivoyage (Hong Kong). Three
// more came on 2026-12-23 with India (the first links there): Mumbai-Jaipur on the 12955/12956
// Superfast Express, Mumbai-New Delhi on the 12951/12952 Tejas Rajdhani and New Delhi-Jaipur on the
// 20977 Vande Bharat, from English Wikipedia; New Delhi is a hub until Delhi is a destination. Five more
// came on 2026-12-23 with Morocco (Casablanca, Rabat, Fez and Marrakech, all destinations): the ONCF
// links Casablanca-Rabat (Al Boraq, 50 min), Casablanca-Fez, Rabat-Fez, Casablanca-Marrakech and
// Rabat-Marrakech, from English Wikipedia and Wikivoyage at recorded revisions; Morocco is its own
// network, and the direct Fez-Marrakech trains run via Casablanca Voyageurs (the graph routes that way
// in 7.0 h, against the 7 h the guides state). Six more came on 2026-12-23 with Vietnam (Hanoi, Hue,
// Hoi An and Ho Chi Minh City, all destinations): the North-South railway's Reunification Express
// trains, timed from Seat61's 2027 southbound and northbound timetables (page last updated 30
// November 2026) and cross-checked against Wikivoyage; Hoi An has no station of its own, so its node
// is Da Nang station, which Seat61's timetable marks "Danang (for Hoi An)". Vietnam is its own
// network, and only Hue-Hoi An (3.0 h door to door) is a same-day train: the other pairs run past
// the 12-hour train limit and fly by default. Hanoi-Ho Chi Minh City routes through Hoi An (Da Nang)
// in 32.4 h, the direct SE1's 32.8 h link would never be chosen, so it is not carried. Five more came
// on 2026-12-23 (r26) extending the European network between cities already on it: Berlin-Vienna
// 8 h (direct ICE 92/93 Berolina and the Berlin-Prague-Vienna Railjet, two to three daily), Frankfurt-
// Vienna 6.5 h (Railjet Express, six daily), Berlin-Budapest 11 h (the one direct train via Brno,
// Prague and Dresden), Florence-Naples 2.8 h (direct Frecciarossa, 2 h 50 min) and Seville-Valencia
// 3.8 h (direct AVE avoiding Madrid, 3 h 50 min), from English Wikivoyage and Wikipedia at recorded
// revisions. Each replaces a slower route with a change (Berlin-Vienna was 8.8 h via Munich,
// Frankfurt-Vienna 8.0 h via Munich, Berlin-Budapest 11.75 h via Prague or Munich, Florence-Naples
// 3.3 h via Rome, Seville-Valencia 4.7 h via Madrid). Five more came on 2026-12-23 (r27): two in Japan
// (Tokyo-Hiroshima 3.8 h, about 3 h 45 min by Nozomi per Wikivoyage Hiroshima; Kyoto-Hiroshima 1.6 h,
// 1 h 36 min per Seat61's Japan table) and three in Europe (Milan-Naples 4.1 h, 4 h 08 min on Italo and
// "from 4 h 20 minutes" on Trenitalia; Venice-Naples 5 h, 4 h 59 min on Italo; Berlin-Paris 7.8 h, the
// direct ICE 3 at 07:05-14:50, 7 h 45 min, on Seat61's 2027 Berlin page). Each replaces a slower route
// with a change (Tokyo-Hiroshima was 4.6 h via Osaka, Kyoto-Hiroshima 2.6 h via Osaka, Milan-Naples
// 5.0 h via Rome, Venice-Naples 5.6 h via Rome, Berlin-Paris 8.7 h via Frankfurt). Berlin-Zurich's direct
// ICE is 8 h 34 min, slower than the graph's 8.3 h via Munich, so it is not carried. Five more came on
// 2026-12-23 (r28), from Seat61's 2027 Berlin, Hamburg and Copenhagen pages: Berlin-Copenhagen 7.1 h
// (direct ComfortJet, 7 h 08 min), Berlin-Basel 7.3 h (direct ICE, 7 h 20 min), Berlin-Bern 8.5 h (direct
// ICE, 8 h 27 min), Copenhagen-Prague 11.2 h (direct ComfortJet, 11 h 12 min) and Hamburg-Prague 5.7 h
// (direct ComfortJet, Hamburg Hbf 09:34 to Prague Holesovice 15:15, 5 h 41 min; Hamburg is a hub). Each replaces
// a slower route with a change (Berlin-Copenhagen was 7.35 h via Hamburg, Berlin-Basel 7.85 h via Frankfurt,
// Berlin-Bern 9.5 h via Frankfurt and Basel, Copenhagen-Prague 12.4 h via Hamburg or Berlin, Hamburg-Prague
// 6.85 h via Berlin), and Berlin-Basel and Berlin-Bern shorten Berlin-Interlaken 10.6 -> 10.1 h,
// Berlin-Lucerne 9.6 -> 9.1 h, Berlin-Lausanne 11.0 -> 10.5 h and Berlin-Geneva 11.75 -> 11.2 h. Hamburg-Stockholm's direct Snalltaget day train (11 h 29 min) is slower than
// the graph's 10.55 h via Copenhagen, so it is not carried. A travel guide or an
// encyclopedia is not an operator timetable and some statements are years old, so read a sourced
// time as "agrees with a citable statement", not as today's timetable. Change a link only with a
// source, and update the record (backend/test/rail.test.ts holds the two in step; see
// data/SCHEMA.md, "Rail timetable").
// backend/test/rail.test.ts keeps the graph sane (symmetric, positive, plausible speeds, connected
// within each network) but cannot tell whether a duration is right.
import type { LatLon } from '../types.js';
import { haversineKm } from './geo.js';

/**
 * Countries where a fast intercity rail network makes the train an obvious choice, keyed to the
 * network they belong to. Trains only run inside one network: there is no rail across the Korea
 * Strait, the Yellow Sea or the Taiwan Strait, while the Channel Tunnel joins Britain to the rest
 * of Europe and Hong Kong's High Speed Rail (West Kowloon) joins mainland China's.
 */
export const RAIL_NETWORK: Readonly<Record<string, string>> = {
  JP: 'japan',
  KR: 'korea',
  CN: 'china',
  HK: 'china', // West Kowloon High Speed Rail runs through to the mainland network
  TW: 'taiwan',
  IN: 'india',
  MA: 'morocco',
  VN: 'vietnam',
  ...Object.fromEntries(['FR', 'GB', 'NL', 'BE', 'DE', 'CH', 'ES', 'PT', 'IT', 'CZ', 'AT', 'HU', 'DK', 'SE', 'NO', 'SI'].map((c) => [c, 'europe'])),
};

/** Time allowed for each change of train: walking between platforms plus a typical wait. */
export const CHANGE_HOURS = 0.75;

/** Getting to the first station and from the last, so train hours compare door to door with flights. */
export const STATION_HOURS = 0.5;

/**
 * Where two cities share a network but the graph has no route (a destination added without rail
 * edges, or a library caller's own city), the straight line is stretched by this much and run at
 * the old average speed. Tests keep every shipped rail city on the graph, so this is a fallback only.
 */
export const FALLBACK_DETOUR = 1.25;
const FALLBACK_KMH = 170;

/** Station locations (approximate city centres). Destination nodes match `data/destinations`. */
export const RAIL_NODES: Readonly<Record<string, LatLon>> = {
  // Japan, Korea, China
  tokyo: { lat: 35.6812, lon: 139.7671 },
  kyoto: { lat: 35.0116, lon: 135.7681 },
  osaka: { lat: 34.6937, lon: 135.5023 },
  hiroshima: { lat: 34.3914, lon: 132.4519 },
  nara: { lat: 34.6844, lon: 135.805 },
  kanazawa: { lat: 36.5611, lon: 136.6564 },
  hakone: { lat: 35.1894, lon: 139.0247 },
  tsuruga: { lat: 35.6447, lon: 136.0767 }, // hub, not a destination: Hokuriku Shinkansen meets the Thunderbird
  seoul: { lat: 37.5665, lon: 126.978 },
  busan: { lat: 35.1796, lon: 129.0756 },
  // Taiwan: Taipei is a destination; the other four are hubs (not destinations yet) on the THSR and TRA
  taipei: { lat: 25.0478, lon: 121.5171 }, // Taipei Main Station (THSR and TRA)
  taichung: { lat: 24.1117, lon: 120.616 }, // hub: THSR Taichung (Wuri)
  tainan: { lat: 22.9243, lon: 120.2849 }, // hub: THSR Tainan (Shalun)
  kaohsiung: { lat: 22.6876, lon: 120.3071 }, // hub: THSR and TRA Zuoying
  hualien: { lat: 23.9927, lon: 121.6009 }, // hub: TRA Hualien
  'hong-kong': { lat: 22.3036, lon: 114.165 }, // West Kowloon Station (High Speed Rail)
  beijing: { lat: 39.9042, lon: 116.4074 },
  shanghai: { lat: 31.2304, lon: 121.4737 },
  // India: Mumbai and Jaipur are destinations; New Delhi is a hub (not a destination yet)
  mumbai: { lat: 18.9696, lon: 72.8194 }, // Mumbai Central (MMCT)
  jaipur: { lat: 26.9196, lon: 75.7878 }, // Jaipur Junction (JP)
  delhi: { lat: 28.643, lon: 77.2197 }, // hub: New Delhi (NDLS)
  // Morocco (r23): all four Moroccan destinations are on the ONCF network
  casablanca: { lat: 33.5895, lon: -7.5922 }, // Casa Voyageurs
  rabat: { lat: 34.016, lon: -6.8367 }, // Rabat-Ville (Al Boraq stops at Rabat Agdal, 3 km south)
  fez: { lat: 34.0474, lon: -5.0057 }, // Fes-Ville
  marrakech: { lat: 31.6305, lon: -8.0175 }, // Marrakech
  // Vietnam (r25): Hanoi, Hue and Saigon stations; Hoi An has no station of its own, so its node is
  // Da Nang station, 25.2 km from the old town (30 km by road), where the expresses stop and which
  // Seat61's timetable labels "Danang (for Hoi An)". Tra Kieu, 13 km away, is served by only some trains.
  hanoi: { lat: 21.0244, lon: 105.8411 }, // Hanoi station (Ga Ha Noi)
  hue: { lat: 16.4565, lon: 107.5778 }, // Hue station
  'hoi-an': { lat: 16.0716, lon: 108.2092 }, // Da Nang station (the rail gateway for Hoi An)
  'ho-chi-minh-city': { lat: 10.7822, lon: 106.677 }, // Saigon station (Ga Sai Gon)
  // Europe: destinations
  london: { lat: 51.5074, lon: -0.1278 },
  edinburgh: { lat: 55.9533, lon: -3.1883 },
  paris: { lat: 48.8566, lon: 2.3522 },
  amsterdam: { lat: 52.3676, lon: 4.9041 },
  madrid: { lat: 40.4168, lon: -3.7038 },
  barcelona: { lat: 41.3874, lon: 2.1686 },
  seville: { lat: 37.3891, lon: -5.9845 },
  valencia: { lat: 39.47, lon: -0.3764 },
  granada: { lat: 37.175, lon: -3.6 },
  lisbon: { lat: 38.7223, lon: -9.1393 },
  porto: { lat: 41.1579, lon: -8.6291 },
  rome: { lat: 41.9028, lon: 12.4964 },
  naples: { lat: 40.8358, lon: 14.2486 },
  milan: { lat: 45.4864, lon: 9.2041 },
  florence: { lat: 43.7696, lon: 11.2558 },
  venice: { lat: 45.4408, lon: 12.3155 },
  munich: { lat: 48.1351, lon: 11.582 },
  vienna: { lat: 48.2082, lon: 16.3738 },
  prague: { lat: 50.0755, lon: 14.4378 },
  budapest: { lat: 47.4979, lon: 19.0402 },
  copenhagen: { lat: 55.6761, lon: 12.5683 },
  berlin: { lat: 52.5251, lon: 13.3694 },
  stockholm: { lat: 59.3294, lon: 18.0686 },
  oslo: { lat: 59.9133, lon: 10.7389 },
  ljubljana: { lat: 46.0514, lon: 14.5061 },
  brussels: { lat: 50.8358, lon: 4.336 },
  zurich: { lat: 47.3744, lon: 8.5411 },
  lucerne: { lat: 47.0523, lon: 8.3059 },
  bern: { lat: 46.9481, lon: 7.4475 },
  interlaken: { lat: 46.6872, lon: 7.8649 },
  geneva: { lat: 46.2017, lon: 6.1469 },
  basel: { lat: 47.5474, lon: 7.5896 },
  lausanne: { lat: 46.5168, lon: 6.6291 },
  lugano: { lat: 46.0044, lon: 8.9473 },
  zermatt: { lat: 46.0236, lon: 7.7483 },
  // Europe: hubs that are not destinations
  verona: { lat: 45.429, lon: 10.982 },
  frankfurt: { lat: 50.1071, lon: 8.6638 },
  hamburg: { lat: 53.553, lon: 10.0067 },
  vigo: { lat: 42.235, lon: -8.713 },
  visp: { lat: 46.2942, lon: 7.8815 }, // hub, not a destination: Matterhorn Gotthard Bahn from Zermatt meets the Intercity lines
};

/**
 * Direct services: [from, to, hours of the fastest regular service]. Each runs both ways. The source
 * of every duration is in data/sources/2026-12-21-rail.json.
 */
export const RAIL_LINKS: ReadonlyArray<readonly [string, string, number]> = [
  // Japan: Tokaido Shinkansen (Nozomi)
  ['tokyo', 'kyoto', 2.2],
  ['tokyo', 'osaka', 2.5],
  ['kyoto', 'osaka', 0.5],
  ['osaka', 'hiroshima', 1.3],
  ['kyoto', 'nara', 0.6],
  ['osaka', 'nara', 0.8],
  ['tokyo', 'kanazawa', 2.5],
  ['kanazawa', 'tsuruga', 0.6],
  ['kyoto', 'tsuruga', 1],
  ['osaka', 'tsuruga', 1.3],
  ['tokyo', 'hakone', 1.4],
  // Japan (r27): the two direct Sanyo/Tokaido Shinkansen links still missing between destinations
  ['tokyo', 'hiroshima', 3.8], // Nozomi, about 3 h 45 min (Wikivoyage, Hiroshima); Seat61 table 4 h 01 min
  ['kyoto', 'hiroshima', 1.6], // Nozomi, 1 h 36 min (Seat61, Japan)
  // Korea: KTX
  ['seoul', 'busan', 2.3],
  // China: Beijing-Shanghai high-speed line
  ['beijing', 'shanghai', 4.5],
  // Hong Kong: High Speed Rail from West Kowloon to the mainland (r21), daytime G trains
  ['hong-kong', 'beijing', 8.2],
  ['hong-kong', 'shanghai', 8.5],
  // Taiwan (r21): THSR on the west coast, TRA to Hualien and Tainan-Kaohsiung
  ['taipei', 'kaohsiung', 1.6],
  ['taipei', 'taichung', 0.8],
  ['taichung', 'kaohsiung', 0.8],
  ['taipei', 'tainan', 1.8],
  ['taipei', 'hualien', 2],
  ['tainan', 'kaohsiung', 0.5],
  // India (r22): the Mumbai Central-Jaipur Superfast, the Mumbai-New Delhi Rajdhani and the Delhi-Jaipur Vande Bharat
  ['mumbai', 'jaipur', 16.9], // 12955/12956 Superfast Express, 16 h 55 min (Wikipedia)
  ['mumbai', 'delhi', 15.5], // 12951/12952 Tejas Rajdhani, 15 h 32 min (Wikipedia)
  ['delhi', 'jaipur', 3.5], // 20977 Vande Bharat, 3 h 32 min (Wikipedia, New Delhi-Jaipur main line)
  // Morocco (r23): ONCF's Al Boraq (Rabat-Casablanca) and Al Atlas long-distance trains
  ['casablanca', 'rabat', 0.8], // Al Boraq, 50 min (Wikipedia, Rail transport in Morocco)
  ['casablanca', 'fez', 3.5], // Al Atlas, 3.5 h (Wikivoyage, Fez)
  ['rabat', 'fez', 2.8], // Al Atlas, 2 h 45 min (Wikivoyage, Fez)
  ['casablanca', 'marrakech', 2.7], // Al Atlas, 2 h 39 min (Wikivoyage, Morocco)
  ['rabat', 'marrakech', 4], // Al Atlas, about 4 h (Wikivoyage, Rabat)
  // Vietnam (r25): the North-South railway's Reunification Express, from Seat61's 2027 timetable
  // (southbound and northbound); the fastest direct train either way is the link's time. No direct
  // Hanoi-Ho Chi Minh City link: the direct SE1 is 32.8 h, beaten by the graph's 15.1 + 0.75 + 16.5
  // = 32.35 h via Hoi An (Da Nang), so it would never be chosen (as with Fez-Marrakech).
  ['hanoi', 'hue', 12.5], // SE3 Hanoi 19:20 -> Hue 07:50, 12 h 30 min
  ['hanoi', 'hoi-an', 15.1], // SE3 Hanoi 19:20 -> Da Nang 10:28, 15 h 08 min
  ['hue', 'hoi-an', 2.5], // SE2 Da Nang 13:21 -> Hue 15:49, 2 h 28 min (SE7 southbound 2 h 32 min)
  ['hue', 'ho-chi-minh-city', 19.2], // SE2 Saigon 20:35 -> Hue 15:49, 19 h 14 min
  ['hoi-an', 'ho-chi-minh-city', 16.5], // SE2 Saigon 20:35 -> Da Nang 13:06, 16 h 31 min (SE1 southbound 17 h 01 min)
  // Britain and the Channel Tunnel
  ['edinburgh', 'london', 4.4],
  ['london', 'paris', 2.3],
  ['london', 'brussels', 2],
  ['london', 'amsterdam', 4],
  // North-west Europe
  ['paris', 'brussels', 1.4],
  ['paris', 'amsterdam', 3.3],
  ['brussels', 'amsterdam', 1.9],
  ['brussels', 'frankfurt', 3],
  ['paris', 'frankfurt', 3.8],
  ['paris', 'munich', 5.7],
  ['frankfurt', 'amsterdam', 4],
  ['frankfurt', 'munich', 3.2],
  ['frankfurt', 'hamburg', 3.7],
  ['frankfurt', 'berlin', 4.1],
  ['hamburg', 'berlin', 1.8],
  ['hamburg', 'amsterdam', 5.3],
  ['berlin', 'amsterdam', 6.2],
  ['hamburg', 'copenhagen', 4.8],
  ['munich', 'berlin', 4],
  ['munich', 'hamburg', 5.6],
  // Iberia: no through train Madrid-Lisbon (about 10 h with changes via Badajoz); Porto via Vigo
  ['paris', 'barcelona', 6.6],
  ['barcelona', 'madrid', 2.7],
  ['madrid', 'seville', 2.3],
  ['madrid', 'valencia', 1.6],
  ['barcelona', 'valencia', 3],
  ['madrid', 'granada', 3.1],
  ['barcelona', 'seville', 5.5],
  ['madrid', 'lisbon', 10],
  ['madrid', 'vigo', 4.3],
  ['vigo', 'porto', 2.4],
  ['lisbon', 'porto', 2.9],
  // Italy and the Alps
  ['paris', 'milan', 7.2],
  ['milan', 'florence', 1.9],
  ['milan', 'venice', 2.4],
  ['milan', 'rome', 3.2],
  ['milan', 'verona', 1.2],
  ['florence', 'rome', 1.5],
  ['rome', 'naples', 1],
  ['florence', 'venice', 2.1],
  ['verona', 'venice', 1.2],
  ['verona', 'munich', 5.4],
  ['verona', 'florence', 1.5],
  ['verona', 'rome', 3.4],
  ['rome', 'venice', 3.8],
  ['munich', 'venice', 9],
  // Central Europe
  ['munich', 'vienna', 4],
  ['munich', 'prague', 5.8],
  ['munich', 'budapest', 7],
  ['vienna', 'prague', 4],
  ['vienna', 'budapest', 2.7],
  ['vienna', 'venice', 7],
  ['prague', 'budapest', 6.7],
  ['prague', 'berlin', 4.3],
  // Scandinavia
  ['copenhagen', 'stockholm', 5],
  ['stockholm', 'oslo', 5.5],
  // Slovenia
  ['ljubljana', 'munich', 6.3],
  ['ljubljana', 'vienna', 6],
  ['ljubljana', 'budapest', 7.5],
  // Switzerland (r19): the domestic links without a guide figure are timed from the 2027 Swiss timetable
  ['zurich', 'bern', 0.9],
  ['zurich', 'lucerne', 0.7],
  ['zurich', 'geneva', 2.9],
  ['bern', 'geneva', 1.9],
  ['bern', 'interlaken', 0.9],
  ['bern', 'lucerne', 1],
  ['lucerne', 'interlaken', 1.8], // Luzern-Interlaken Express over the Brunig pass: metre gauge with rack sections
  ['paris', 'zurich', 4.1],
  ['paris', 'geneva', 3.2],
  ['milan', 'zurich', 3.3],
  ['munich', 'zurich', 3.5],
  ['frankfurt', 'zurich', 3.9],
  ['vienna', 'zurich', 7.9],
  // Switzerland (r19, second Swiss round): Basel hub, Lausanne, Lugano, Zermatt (via the Visp hub) and the
  // direct trains that keep the common trips off a change; timed from the 2027 timetable
  ['zurich', 'basel', 0.9],
  ['basel', 'bern', 0.9],
  ['basel', 'lucerne', 1],
  ['basel', 'interlaken', 2],
  ['basel', 'lausanne', 2.4],
  ['geneva', 'lausanne', 0.7],
  ['lausanne', 'bern', 1.2],
  ['zurich', 'lausanne', 2.2],
  ['zurich', 'interlaken', 2], // direct IC 81, no change at Bern
  ['geneva', 'lucerne', 3.1], // direct IR 15, no change at Bern
  ['zurich', 'lugano', 1.9],
  ['lucerne', 'lugano', 2.5],
  ['lugano', 'milan', 1.3],
  ['lugano', 'basel', 2.9],
  ['zermatt', 'visp', 1.2],
  ['visp', 'bern', 1],
  ['visp', 'basel', 2],
  ['visp', 'zurich', 2.1],
  ['visp', 'geneva', 2.3],
  ['paris', 'basel', 3.1],
  ['paris', 'lausanne', 3.8],
  ['frankfurt', 'basel', 3],
  ['milan', 'basel', 4.3],
  ['milan', 'geneva', 4.4],
  ['milan', 'bern', 3.2],
  // Europe (r26): direct services between cities already on the network, from English Wikivoyage
  // (Vienna, Budapest, Florence) and Wikipedia (High-speed rail in Spain) at recorded revisions
  ['berlin', 'vienna', 8], // direct ICE 92/93 and Berlin-Prague-Vienna Railjet, 8 h (Wikivoyage, Vienna)
  ['frankfurt', 'vienna', 6.5], // Railjet Express, 6.5 h, six daily (Wikivoyage, Vienna)
  ['berlin', 'budapest', 11], // one direct train via Brno, Prague and Dresden, 11 h (Wikivoyage, Budapest)
  ['florence', 'naples', 2.8], // direct Frecciarossa, 2 h 50 min (Wikivoyage, Florence)
  ['seville', 'valencia', 3.8], // direct AVE avoiding Madrid, 3 h 50 min (Wikipedia, High-speed rail in Spain)
  // Europe (r27): direct services between cities already on the network, from the operators (Italo and
  // Trenitalia) and Seat61's 2027 timetable
  ['milan', 'naples', 4.1], // direct Frecciarossa/Italo, 4 h 08 min (Italo); Trenitalia "from 4 h 20 minutes"
  ['venice', 'naples', 5], // direct Frecciarossa/Italo, 4 h 59 min (Italo)
  ['berlin', 'paris', 7.8], // direct ICE 3, Berlin Hbf 07:05 -> Paris Gare de l'Est 14:50, 7 h 45 min (Seat61, 2027)
  // Europe (r28): direct services from Seat61's 2027 Berlin, Hamburg and Copenhagen pages (retrieved 2026-12-23)
  ['berlin', 'copenhagen', 7.1], // direct ComfortJet, Copenhagen 06:13 -> Berlin Hbf 13:21, 7 h 08 min (Seat61, Copenhagen)
  ['berlin', 'basel', 7.3], // direct ICE every 2 h, Berlin-Basel 7 h 20 min centre to centre (Seat61, Berlin)
  ['berlin', 'bern', 8.5], // direct ICE with 0 changes, Berlin-Bern 8 h 27 min (Seat61, Berlin)
  ['copenhagen', 'prague', 11.2], // direct ComfortJet, Copenhagen 06:13 -> Prague Hlavni 17:25, 11 h 12 min (Seat61, Copenhagen)
  ['hamburg', 'prague', 5.7], // direct ComfortJet, Hamburg Hbf 09:34 -> Prague Holesovice 15:15, 5 h 41 min (Seat61, Hamburg)
];

/**
 * Links whose duration no published source was found for (reasons in data/sources/2026-12-21-rail.json).
 * A route over any of them is not `verified`. Empty since the Seat61 pass of 2026-12-21. Madrid-Lisbon
 * has no through train at all: its link stands for a rail trip with changes via Badajoz and
 * Entroncamento (about 9 h in Seat61's 2027 timetable), and it is sourced as that.
 */
export const UNVERIFIED_RAIL_LINKS: ReadonlyArray<readonly [string, string]> = [
];

/** Order-free key of a link. */
export const railLinkKey = (a: string, b: string): string => (a < b ? `${a}|${b}` : `${b}|${a}`);
const unverifiedLinks = new Set(UNVERIFIED_RAIL_LINKS.map(([a, b]) => railLinkKey(a, b)));

/** How many links have a duration checked against a published source, of how many. */
export const RAIL_LINKS_VERIFIED = RAIL_LINKS.filter(([a, b]) => !unverifiedLinks.has(railLinkKey(a, b))).length;
export const RAIL_LINKS_TOTAL = RAIL_LINKS.length;

export interface RailRoute {
  /** Time on the rails: services plus CHANGE_HOURS per change (no station access). */
  hours: number;
  /** Track-ish length: the sum of each service's straight line, never less than the direct line. */
  km: number;
  /** Where the trip changes trains, as display names (empty for a direct service). */
  via: string[];
  /** Every service on the route has a duration checked against a published source. */
  verified: boolean;
}

// Costs are summed in whole minutes, not fractional hours: floating-point sums depend on the order
// of addition, so A to B and B to A could round to different tenths (19.3 h one way, 19.4 h back).
const CHANGE_MINUTES = Math.round(CHANGE_HOURS * 60);
const adjacency = new Map<string, Array<{ to: string; minutes: number }>>();
const linkHours = new Map<string, number>();
for (const [a, b, hours] of RAIL_LINKS) {
  linkHours.set(railLinkKey(a, b), hours);
  for (const [x, y] of [[a, b], [b, a]] as const) {
    if (!adjacency.has(x)) adjacency.set(x, []);
    adjacency.get(x)!.push({ to: y, minutes: Math.round(hours * 60) });
  }
}

const routeCache = new Map<string, RailRoute | null>();
const pathCache = new Map<string, string[]>();
const reachCache = new Map<string, RailReach[]>();

/** Hours of the direct link between two nodes, or undefined when the graph has no direct link. */
export function railLinkHours(a: string, b: string): number | undefined {
  return linkHours.get(railLinkKey(a, b));
}

/** Node ids with a direct link to `id`, in the order RAIL_LINKS lists them (empty off the graph). */
export function railNeighbours(id: string): readonly string[] {
  return (adjacency.get(id) ?? []).map((e) => e.to);
}

/** "brussels" -> "Brussels": node ids are city slugs. */
export const railNodeName = (id: string): string => id.split('-').map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');

/** Node ids along the fastest route between two nodes, start to end, or undefined when none exists. */
export function railPath(fromId: string, toId: string): string[] | undefined {
  if (fromId === toId || !adjacency.has(fromId) || !adjacency.has(toId)) return undefined;
  if (fromId > toId) {
    const there = railPath(toId, fromId);
    return there && [...there].reverse();
  }
  railRoute(fromId, toId);
  return pathCache.get(`${fromId}>${toId}`);
}

/** Fastest route on the rail graph between two node ids, or undefined when none exists. */
export function railRoute(fromId: string, toId: string): RailRoute | undefined {
  if (fromId === toId || !adjacency.has(fromId) || !adjacency.has(toId)) return undefined;
  // Each pair is searched once, in a fixed order, and the other direction is that route reversed.
  // Two routes can tie (Berlin to Budapest is 11.75 h via Munich or via Prague), and a search from
  // each end could pick a different one, so the way back would show other changes and distance.
  if (fromId > toId) {
    const there = railRoute(toId, fromId);
    return there && { ...there, via: [...there.via].reverse() };
  }
  const key = `${fromId}>${toId}`;
  if (!routeCache.has(key)) routeCache.set(key, dijkstra(fromId, toId));
  return routeCache.get(key) ?? undefined;
}

function dijkstra(from: string, to: string): RailRoute | null {
  // Cost of reaching a node = service hours + a change allowance before every service but the first.
  const best = new Map<string, number>([[from, 0]]);
  const prev = new Map<string, string>();
  const done = new Set<string>();
  for (;;) {
    let node: string | undefined;
    for (const [n, h] of best) if (!done.has(n) && (node === undefined || h < best.get(node)!)) node = n;
    if (node === undefined) return null;
    if (node === to) break;
    done.add(node);
    const base = best.get(node)! + (node === from ? 0 : CHANGE_MINUTES);
    for (const e of adjacency.get(node) ?? []) {
      const h = base + e.minutes;
      if (!done.has(e.to) && h < (best.get(e.to) ?? Infinity)) {
        best.set(e.to, h);
        prev.set(e.to, node);
      }
    }
  }
  const path = [to];
  while (path[0] !== from) path.unshift(prev.get(path[0])!);
  pathCache.set(`${from}>${to}`, path);
  let km = 0;
  for (let i = 1; i < path.length; i++) km += haversineKm(RAIL_NODES[path[i - 1]], RAIL_NODES[path[i]]);
  // Minutes to tenths of an hour, rounding halves up in both directions alike.
  let verified = true;
  for (let i = 1; i < path.length; i++) if (unverifiedLinks.has(railLinkKey(path[i - 1], path[i]))) verified = false;
  return {
    hours: Math.round(best.get(to)! / 6) / 10,
    km: Math.max(km, haversineKm(RAIL_NODES[from], RAIL_NODES[to])),
    via: path.slice(1, -1).map(railNodeName),
    verified,
  };
}

export interface RailReach {
  /** Node id of the city reached. */
  id: string;
  /** Time on the rails: services plus CHANGE_HOURS per change (no station access). */
  hours: number;
  /** Track-ish length along the route, never less than the direct line. */
  km: number;
  /** Where the trip changes trains, as display names (empty for a direct service). */
  via: string[];
  /** Every service on the route has a duration checked against a published source. */
  verified: boolean;
}

/**
 * Every node reachable from `fromId` on the graph, fastest first. This is one search from the
 * start, not a search per city: costs are summed in whole minutes and rounded once, like a single
 * railRoute, so a city's hours here equal what railRoute(from, to) reports. Empty when the city
 * has no rail links at all (it is not in a rail network, or no link touches it).
 */
export function railReach(fromId: string): RailReach[] {
  if (!adjacency.has(fromId)) return [];
  let reach = reachCache.get(fromId);
  if (!reach) reachCache.set(fromId, (reach = reachAll(fromId)));
  return reach;
}

function reachAll(from: string): RailReach[] {
  // Same model as dijkstra(): a node's cost is services plus a change allowance before every
  // service but the first. One pass settles every node, and `prev` keeps each route for `via`.
  const best = new Map<string, number>([[from, 0]]);
  const prev = new Map<string, string>();
  const done = new Set<string>();
  for (;;) {
    let node: string | undefined;
    for (const [n, h] of best) if (!done.has(n) && (node === undefined || h < best.get(node)!)) node = n;
    if (node === undefined) break;
    done.add(node);
    const base = best.get(node)! + (node === from ? 0 : CHANGE_MINUTES);
    for (const e of adjacency.get(node) ?? []) {
      const h = base + e.minutes;
      if (!done.has(e.to) && h < (best.get(e.to) ?? Infinity)) {
        best.set(e.to, h);
        prev.set(e.to, node);
      }
    }
  }
  const out: RailReach[] = [];
  for (const [to, minutes] of best) {
    if (to === from) continue;
    const path = [to];
    while (path[0] !== from) path.unshift(prev.get(path[0])!);
    let km = 0;
    let verified = true;
    for (let i = 1; i < path.length; i++) {
      km += haversineKm(RAIL_NODES[path[i - 1]], RAIL_NODES[path[i]]);
      if (unverifiedLinks.has(railLinkKey(path[i - 1], path[i]))) verified = false;
    }
    out.push({
      id: to,
      hours: Math.round(minutes / 6) / 10,
      km: Math.max(km, haversineKm(RAIL_NODES[from], RAIL_NODES[to])),
      via: path.slice(1, -1).map(railNodeName),
      verified,
    });
  }
  out.sort((a, b) => a.hours - b.hours || a.id.localeCompare(b.id));
  return out;
}

/** Same network, by country code. */
export function sameRailNetwork(a: { countryCode: string }, b: { countryCode: string }): boolean {
  return RAIL_NETWORK[a.countryCode] !== undefined && RAIL_NETWORK[a.countryCode] === RAIL_NETWORK[b.countryCode];
}

/**
 * Door-to-door train time and route length between two cities on one network: the graph route
 * plus STATION_HOURS when there is one, otherwise the stretched straight line. Undefined when the
 * cities share no network.
 */
export function trainTrip(
  a: { id: string; countryCode: string },
  b: { id: string; countryCode: string },
  straightKm: number,
): { hours: number; km: number; via: string[]; timetabled: boolean; verified: boolean } | undefined {
  if (!sameRailNetwork(a, b)) return undefined;
  const route = railRoute(a.id, b.id);
  if (route) return { ...route, hours: Math.round((route.hours + STATION_HOURS) * 10) / 10, timetabled: true };
  const km = straightKm * FALLBACK_DETOUR;
  return { hours: Math.round((km / FALLBACK_KMH + STATION_HOURS) * 10) / 10, km, via: [], timetabled: false, verified: false };
}
