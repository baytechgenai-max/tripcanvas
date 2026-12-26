# TripCanvas data schema

Every file in `data/destinations/*.json` is a JSON **array of destinations**. The dataset is
hand-curated, offline and key-free: it is what lets TripCanvas plan a trip with zero API calls.

All numbers are **approximate planning estimates**, not live prices. Validate with:

```bash
node scripts/validate-data.mjs                       # everything
node scripts/validate-data.mjs data/destinations/x.json   # one file
```

A complete example lives in `data/examples/destination.example.json` (truncated to 2 POIs;
real entries need at least 6, ideally 8). Allowed vocabulary lives in `data/vocabulary.json`.

Besides the fields below, `scripts/validate-data.mjs` checks across files and against the
verification logs (every failure names the file, record and sight):

- **Unique ids and names.** Destination ids, sight ids and destination names and aliases are
  unique (names and aliases compared ignoring case, spacing and accents; a sight name may repeat
  in another city but not in its own). Accented and plain spellings of one alias (`Quebec`,
  `Québec`) are both fine; exact repeats are not. A country name and its `countryCode` must mean
  the same thing in every file.
- **Coordinates.** `lat` in -90 to 90, `lon` in -180 to 180, at most **4 decimal places**, not
  `0, 0`, and every sight within 90 km of its city centre.
- **Shared sights.** Two sights of different cities within 100 m of each other fail: it is
  either one place listed twice or a coordinate slip. A place that really is a day trip from
  both cities is listed in `KNOWN_SHARED_SIGHTS` in the validator with the reason; the run
  prints it as a `note` (today: Chillon Castle for Geneva and Lausanne, and Nara Park and
  Todai-ji for Kyoto and Nara). Remove the entry when the pair is deduplicated.
- **Verification logs** (`data/verification/<file>.json`, checked for files in
  `data/destinations/`): the log exists and has one entry per sight in the file; every entry is a
  sight of that same file (no unknown ids, no duplicate entries); `checked` is a real
  `YYYY-MM-DD` date not in the future; `status` is `confirmed`, `corrected` or `unconfirmed`;
  `confirmed` and `corrected` entries cite a `source` (a plain-text citation from older logs is
  still accepted, an `http(s)` URL must parse); a `corrected` entry's `note` records
  `lat/lon <oldLat>, <oldLon> -> <newLat>, <newLon>`, its new point is the point in the file
  (within 4-decimal rounding) and its old point is at least 10 m away; an `unconfirmed` entry
  says in `note` what was searched. A verification directory file with no destination file fails
  in a full run.

## Destination

| Field | Type | Notes |
|---|---|---|
| `id` | string | kebab-case, globally unique, e.g. `mexico-city` |
| `name` | string | Common English name |
| `aliases` | string[] (optional) | Other names people type: local names, old names, the island or region |
| `country` | string | English country name |
| `countryCode` | string | ISO 3166-1 alpha-2, upper case |
| `region` | string | One of `vocabulary.regions` |
| `lat`, `lon` | number | City centre, decimal degrees, 4 decimals |
| `timezone` | string | IANA zone, e.g. `Asia/Tokyo` |
| `currency` | string | ISO 4217 code |
| `languages` | string[] | Main local languages |
| `airport` | string (optional) | Main IATA code |
| `tagline` | string | One vivid line, 100 characters max |
| `tags` | string[] | 3 to 8 values from `vocabulary.tags` |
| `bestMonths` | number[] | Months 1-12 that are the best time to visit |
| `climate.avgHighC` | number[12] | Average daily high per month, Jan to Dec, Celsius |
| `climate.rainyDays` | number[12] | Average days with rain per month, Jan to Dec |
| `dailyCostUSD` | object | Three tiers: `budget`, `mid`, `luxury` (see below) |
| `nightlyFeeUSD` | number (optional) | A fee every visitor must pay per person per night, beside the room, such as Bhutan's Sustainable Development Fee. Cite it from the government's own page in the city's source record |
| `minDays`, `idealDays` | integer | Shortest sensible stay and the stay we would recommend |
| `pois` | Poi[] | 6 or more, **ordered most iconic first** |
| `tips` | string[] | 2 to 4 practical, specific tips, 160 characters max each |

### `dailyCostUSD` tiers

Each tier is `{ stay, food, transport, activities }` in US dollars:

- `stay`: one room for one night (sleeps two). Hostel private / simple guesthouse for `budget`,
  a good 3-4 star hotel for `mid`, 5-star for `luxury`.
- `food`: per person per day.
- `transport`: local transport per person per day.
- `activities`: typical paid activities per person per day.

Tiers must increase: budget total < mid total < luxury total.

`nightlyFeeUSD` is not part of a tier: it is the same in all three. The engine adds it to the per-person
daily cost (`explore_destinations`, `get_destination`, a `maxDailyUSD` cap) and, per traveller and
night, to the stay of a trip budget, so a city with a mandatory fee ranks and costs as a trip there
does. Only Thimphu has one (100 USD, the adult rate for visitors other than Indian nationals,
`data/sources/2026-12-22-r19-countries4.json` under `cities.thimphu.nightlyFee`).

## Poi (point of interest)

| Field | Type | Notes |
|---|---|---|
| `id` | string | `<destination id>-<slug>`, globally unique |
| `name` | string | Name a visitor would search for |
| `lat`, `lon` | number | Real WGS-84 coordinates of the place, 4 decimals, within 90 km of the city centre |
| `category` | string | One of `vocabulary.poiCategories` |
| `durationHours` | number | Typical visit, 0.5 to 8 |
| `costUSD` | number | Entry or typical spend per person, 0 if free |
| `bestTime` | string | One of `vocabulary.timesOfDay` |
| `startTime` | string (optional) | Fixed start as `HH:MM`, only for sights that work at one hour: a sunrise trek, a nightly show. Start plus `durationHours` must end by midnight |
| `closedDays` | number[] (optional) | Weekdays the sight is closed, 0 = Sunday to 6 = Saturday. Given a start date, the planner reorders days to avoid them |
| `tags` | string[] | 1 to 5 values from `vocabulary.tags` |
| `neighborhood` | string (optional) | District name, used to title days |
| `blurb` | string | Concrete and useful, 140 characters max |

## Verification logs

`data/verification/<file>.json` records what has been checked against an outside source. It is an
array with one entry per sight:

```json
{ "id": "lisbon-belem-tower", "checked": "2026-12-03", "status": "confirmed", "source": "https://example.org/belem-tower", "note": "" }
```

- `status` is `confirmed` (matches the source), `corrected` (the data was changed; `note` says
  `lat/lon old -> new`), or `unconfirmed` (searched but no reliable answer).
- `source` is required unless the status is `unconfirmed`.
- Coordinates are WGS-84 (what GPS, Wikipedia and OpenStreetMap use). Mainland China is the trap:
  Chinese map services publish GCJ-02 coordinates, which sit roughly 500 m east of the WGS-84
  point (about +0.005 degrees of longitude in Shanghai, +0.006 in Beijing). The first check of
  Shanghai and Beijing found half the sights carrying that offset. A point about 500 m east of
  its Wikipedia figure in China is a datum error, not a rounding difference.
- Duplicate ids are merged (a checked entry wins), so logs written by several people are safe.

`npm run verification` prints the coverage and checks the logs; `--strict` fails on malformed logs
(this runs in CI), `--fix` merges duplicates, and `--list` prints the ids still to check.

`node scripts/verify-wikidata.mjs` checks the ids still to check against Wikipedia and Wikidata and,
with `--write`, records the results (tolerances: 400 m for a single site, 1 km for an area, 3 km
for a town, island or park; rules in `scripts/verify/match.mjs`). It confirms only with a source
URL and the date it was retrieved. Names that do not match their article go in
`scripts/verify/aliases.json`; pages a person found are not the sight go in
`scripts/verify/rejections.json`; a sight is moved only when a person lists it in
`scripts/verify/corrections.json`. An alias must name the sight itself, not the suburb, town or
island it is in. For a large batch of new sights add `--batch`: titles are looked up 50 to a request on
the action API (as `--recheck` does) instead of one REST summary call each, which Wikipedia
rate-limits on a long run. See `logs/2026-12-15-data-verification.md` and the audit in
`reviews/2026-12-15-data-verification-audit.md`.

`node scripts/verify-osm.mjs` is the second source for sights Wikipedia does not settle: it searches
OpenStreetMap through Nominatim (at most one request per second, one at a time, every response
cached, per the [Nominatim usage policy](https://operations.osmfoundation.org/policies/nominatim/))
and, with `--write`, records a confirmation that cites the OSM object
(`https://www.openstreetmap.org/node|way|relation/<id>`) and the date it was retrieved. The rules
are in `scripts/verify/osm-match.mjs`: the same name rules and tolerances as the Wikipedia pass,
plus an OSM kind that fits the sight's category (a beach is `natural=beach`, never the suburb of
the same name, a bus stop or a car park). OSM objects a person found are not the sight go in
`scripts/verify/rejections.json` under `osm`. The OSM pass never moves a sight: coordinates in
`data/destinations/` are not taken from OpenStreetMap. See `logs/2026-12-15-osm-recheck.md`.

To re-check older records, `node scripts/verify-wikidata.mjs --recheck --report out.json` runs the
matcher over the sights verified before 2026-12-14 and lists where it disagrees, and
`node scripts/verify-osm.mjs --recheck --ids a,b` gives OpenStreetMap's view of given sights. Both
are read-only: a disagreement is for a person to judge, not a downgrade.

Records whose `source` is an `openstreetmap.org` URL cite OpenStreetMap data, © OpenStreetMap
contributors, available under the [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/)
(see <https://www.openstreetmap.org/copyright>). Their notes quote the OSM object's name, tags
and point as evidence.

## Sources of the newer cities

`data/sources/<date>-<name>.json` lists, for cities added with sourced facts, where each fact came
from: the centre and every sight's coordinates (Wikipedia or Wikidata URL and retrieval date), the
climate (the Open-Meteo archive request), the daily-cost anchor and price-level factor, and each
sight's price and closing days (the Wikivoyage listing and its last edit, `free public place`, or
`estimate`). The first is `2026-12-21-new-cities.json` (see
`logs/2026-12-21-r11-new-cities.md`). Validators do not read it; it is the citation record.
`2026-12-21-r15-cities.json` does the same for the twenty cities added later that day (see
`logs/2026-12-21-r15-cities.md`). `2026-12-21-r16-countries.json` does the same for the cities, each the first of its country, added after them (see `logs/2026-12-21-r16-countries.md`; it also records why a few sights were left out). `2026-12-21-r16-countries2.json` does the same for the 14 cities, each the first of its country, added after those (see `logs/2026-12-21-r16-countries2.md`). `2026-12-22-r19-swiss.json` does the same for the five Swiss cities (see `logs/2026-12-22-r19-swiss.md`), and `2026-12-22-r19-swiss2.json` for the four added after them (Basel, Lausanne, Lugano, Zermatt; see `logs/2026-12-22-r19-swiss2.md`). `2026-12-21-rail.json` does the same for the train times (see "Rail timetable" below); unlike the
others, a test (`backend/test/rail.test.ts`) holds the engine's rail graph to it.

## Rail timetable (in the engine, not in `data/`)

Train times come from a small graph of direct services in `backend/src/engine/rail.ts`:
`RAIL_NODES` (stations: destinations plus a few hubs that are not destinations, such as Verona
and Tsuruga) and `RAIL_LINKS` (`[from, to, hours]`, each running both ways). A trip is timed over the
fastest route, plus 45 min per change and 30 min to reach and leave the stations, and its changes
are shown as "via London" in the view, the text summary and both exports.

**Where the durations come from.** Each link is the fastest regular direct service as a published
source states it. On 2026-12-21 every link was compared with English Wikivoyage (the "Get in / By
train" sections of both cities and the country rail-travel guides), English Wikipedia (articles on
the lines and services) and, for the links those left open, Wikivoyage in German, Italian, French,
Dutch and Spanish, read at a recorded
page revision; and, for the last four, Seat61's 2027 timetables (a travel-advice site that states the year its pages are current for), cited by URL and retrieval date; the record, link by link, is `data/sources/2026-12-21-rail.json`: the source URL, revision and retrieval date, the statement as
quoted, the hours it gives, and other statements found, including ones that disagree. A link
matches when it is within 15 minutes or 10% of the source, whichever is larger; otherwise the source
wins. Result: 55 matched and 4 were corrected (Seoul-Busan 2.7 -> 2.3 h, Madrid-Seville 2.6 -> 2.3 h,
Munich-Venice 6.7 -> 9 h, so Munich to Venice now changes at Verona, and Verona-Rome 3 -> 3.4 h); no
link is left unsourced (`UNVERIFIED_RAIL_LINKS` in `rail.ts` is empty, and is where a future link
without a source goes, with its reason in the record). Twelve links added later that day with the r15 cities (Hiroshima, Nara,
Kanazawa, Hakone, Naples, Valencia, Granada and the Tsuruga hub, where trains from Kyoto and Osaka
meet the Hokuriku Shinkansen) are sourced the same way; Kanazawa-Tsuruga is `derived` from two
stated Tokyo times on the same line. Thirteen more came on 2026-12-22 with the first Swiss cities
(Zurich, Lucerne, Bern, Interlaken, Geneva): Paris-Zurich, Paris-Geneva, Milan-Zurich, Munich-Zurich,
Frankfurt-Zurich, Vienna-Zurich and Zurich-Geneva from Seat61's 2027 pages or Wikivoyage, Bern-Interlaken
from Wikivoyage, and the five domestic links no guide times (Zurich-Bern, Zurich-Lucerne, Bern-Geneva,
Bern-Lucerne, Lucerne-Interlaken) from the official Swiss timetable itself: the fastest direct train on
Tuesday 12 January 2027, as returned by the public API transport.opendata.ch (the record cites the exact
request and the train it returned, `kind: "timetable query"`). Twenty-five more came later the same day
with Basel, Lausanne, Lugano and Zermatt and the Visp hub: the Swiss links from the same 2027 timetable
query (including Zurich-Interlaken, Geneva-Lucerne and Zurich-Lausanne direct, so those trips no longer
change at Bern and pay the 45-minute allowance), Paris-Basel, Paris-Lausanne, Frankfurt-Basel,
Milan-Basel and Milan-Geneva from Seat61's 2027 pages, and Milan-Bern from Wikivoyage. Eight more came on 2026-12-22 with Taiwan and Hong Kong: Taipei to Kaohsiung (THSR, 95 min; Seat61 1h40 limited-stop), Taichung and Tainan and Tainan-Kaohsiung, and Taipei to Hualien (TRA express, 2 h), from English Wikivoyage; and Hong Kong (West Kowloon) to Beijing (8.2 h) and Shanghai (8.5 h), the daytime High Speed Rail trains, from Wikivoyage. Only Taipei is a Taiwan destination so far, so Taichung, Tainan, Kaohsiung and Hualien are hubs on the graph (like Tsuruga and Visp) until cities there are added; Hong Kong is on the mainland China network. Three more came on 2026-12-23 with India, the first links there: Mumbai-Jaipur on the 12955/12956 Superfast Express (16 h 55 min, 16.9 h), Mumbai-New Delhi on the 12951/12952 Tejas Rajdhani (15 h 32 min, 15.5 h) and New Delhi-Jaipur on the 20977 Vande Bharat (3 h 32 min, 3.5 h), from English Wikipedia at the stated revisions (the Delhi-Jaipur sentence is marked citation needed, so Wikivoyage's slower Shatabdi 4 h 25 min and Delhi page's 'about 4 hours' are recorded as disagreeing). Mumbai and Jaipur are the destinations, so New Delhi is a hub (like Tsuruga and Visp) until Delhi is added; Indian Railways' trains are slow next to flights, so the two Mumbai links are over 12 h door to door and are not offered beside a flight. Five more came on 2026-12-23 with Morocco (branch `r23/rail-new`, [log](logs/2026-12-23-r23-rail-morocco.md)), its first rail links and its own `morocco` network: Casablanca-Rabat 0.8 h (Al Boraq, 50 min, from Wikipedia's Rail transport in Morocco; the 2020 column's 30 min is a plan for the high-speed track into Casablanca and is recorded as disagreeing), Casablanca-Fez 3.5 h, Rabat-Fez 2.8 h (2 h 45 min), Casablanca-Marrakech 2.7 h (2 h 39 min) and Rabat-Marrakech 4.0 h, all Al Atlas trains from Wikivoyage at stated revisions. All four Moroccan cities are destinations, so Morocco has no hubs; the direct Fez-Marrakech trains run via Casablanca Voyageurs and the graph routes that way (7.0 h against the 7 h the guides state), and Fez-Marrakech at 7.5 h door to door is the one Moroccan pair past the 7-hour train-leads threshold. Five more came on 2026-12-23 with Vietnam (branch `r25/rail-next`, [log](logs/2026-12-23-r25-rail-vietnam.md)), its first rail links and its own `vietnam` network: Hanoi-Hue 12.5 h (SE3, 12 h 30 min), Hanoi-Hoi An 15.1 h (SE3 to Da Nang, 15 h 08 min), Hue-Hoi An 2.5 h (SE2, 2 h 28 min; Wikivoyage Da Nang "around 2½ hr"), Hue-Ho Chi Minh City 19.2 h (SE2, 19 h 14 min) and Hoi An-Ho Chi Minh City 16.5 h (SE2 to Da Nang, 16 h 31 min), the fastest direct Reunification Express train either direction in Seat61's southbound and northbound 2027 timetables (page last updated 30 November 2026), cross-checked against English Wikivoyage at stated revisions. All four Vietnamese cities are destinations; Hoi An has no station of its own, so its node is Da Nang station (Seat61's "Danang (for Hoi An)", 25.2 km from the old town), and the direct Hanoi-Ho Chi Minh City SE1 (32 h 45 min) is not carried because the graph's route via Hoi An is 32.4 h. Hue-Hoi An (3.0 h door to door) is the only pair inside the 7-hour train-leads threshold; the rest are past the 12-hour train limit and fly by default. Five more came on 2026-12-23 extending the European network between cities already on it (branch `r26/rail-next2`, [log](logs/2026-12-23-r26-rail-europe.md)): Berlin-Vienna 8 h (the direct ICE 92/93 Berolina and the Berlin-Prague-Vienna-Graz Railjet, two to three daily), Frankfurt-Vienna 6.5 h (Railjet Express, six daily), Berlin-Budapest 11 h (one direct train via Brno, Prague and Dresden), Florence-Naples 2.8 h (2 h 50 min, direct Frecciarossa) and Seville-Valencia 3.8 h (3 h 50 min, direct AVE avoiding Madrid), from English Wikivoyage (Vienna, Budapest, Florence) and Wikipedia (High-speed rail in Spain) at stated revisions; each replaces a slower route with a change, and Frankfurt-Vienna (Frankfurt is a hub) also shortens Brussels, Amsterdam and London to Vienna. Five more came on 2026-12-23 between cities already on the network, two in Japan and three in Europe (branch `r27/rail-next3`, [log](logs/2026-12-23-r27-rail-next3.md)): Tokyo-Hiroshima 3.8 h (about 3 h 45 min by Nozomi, Wikivoyage Hiroshima; Seat61's Japan table gives 4 h 01 min), Kyoto-Hiroshima 1.6 h (1 h 36 min, Seat61's Japan table), Milan-Naples 4.1 h (4 h 08 min on Italo's operator page; Trenitalia's operator page says from 4 h 20 min), Venice-Naples 5.0 h (4 h 59 min on Italo's operator page) and Berlin-Paris 7.8 h (the direct ICE 3, Berlin Hbf 07:05 to Paris Gare de l'Est 14:50, 7 h 45 min, on Seat61's 2027 Berlin page; it is suspended 14 August to 11 December 2027). Each replaces a slower route with a change (Tokyo-Hiroshima was 4.6 h via Osaka, Kyoto-Hiroshima 2.6 h via Osaka, Milan-Naples 5.0 h via Rome, Venice-Naples 5.6 h via Rome, Berlin-Paris 8.7 h via Frankfurt); Milan-Naples also shortens Zurich-Naples to 8.2 h, Geneva-Naples to 9.3 h and Frankfurt-Naples to 12.8 h, and Tokyo-Hiroshima shortens Hiroshima-Hakone to 6.0 h. Berlin-Zurich's direct ICE (8 h 34 min) is recorded under `notCarried` because the graph's route via Munich (8.3 h) is faster. Five more came on 2026-12-23 between cities already on the network (branch `r28/trip-rail-next4`, [log](logs/2026-12-23-r28-rail-next4.md)), from Seat61's 2027 Berlin, Hamburg and Copenhagen pages: Berlin-Copenhagen 7.1 h (direct ComfortJet, Copenhagen 06:13 to Berlin Hbf 13:21, 7 h 08 min), Berlin-Basel 7.3 h (direct ICE, 7 h 20 min centre to centre), Berlin-Bern 8.5 h (direct ICE with 0 changes, 8 h 27 min), Copenhagen-Prague 11.2 h (direct ComfortJet, 11 h 12 min) and Hamburg-Prague 5.7 h (direct ComfortJet, Hamburg Hbf 09:34 to Prague Holesovice 15:15, 5 h 41 min; Hamburg is a hub). Each replaces a slower route with a change (Berlin-Copenhagen was 7.35 h via Hamburg, Berlin-Basel 7.85 h via Frankfurt, Berlin-Bern 9.5 h via Frankfurt and Basel, Copenhagen-Prague 12.4 h via Hamburg or Berlin, Hamburg-Prague 6.85 h via Berlin); Berlin-Basel and Berlin-Bern also shorten Berlin-Interlaken to 10.1 h, Berlin-Lucerne to 9.1 h, Berlin-Lausanne to 10.5 h and Berlin-Geneva to 11.2 h. Hamburg-Stockholm's direct Snalltaget day train (11 h 29 min) is recorded under `notCarried` because the graph's route via Copenhagen (10.6 h) is faster. 145 links in all.
The change time is still a flat 45 minutes per change (`CHANGE_HOURS`): no published source gives a
typical wait per station, and a timetable query's layover belongs to one departure, so no per-station or
per-link change time is stored. Direct links are the sourced way to keep a through train off the
allowance. Four of the sources are Seat61's: Hamburg-Amsterdam
(5.3 h against Seat61's "as little as 5h15"; its sample timetable shows direct trains at 4 h 49 min,
which run only because of trackwork diversions throughout 2027, so they are recorded as disagreeing
statements), Verona-Florence (1 h 32 min) and Verona-Rome (3 h 21 min, from the page's Frecciarossa
times). Madrid-Lisbon has no through train since the Sud Express stopped in 2020: its link is a
rail trip with changes via Badajoz and Entroncamento (no bus), 10 h in the graph against 9 h 9 min
worked out from Seat61's westbound timetable (the figure is marked `derived` in the record, since
the page states no total; the faster eastbound 8 h 47 min needs a connection the page calls "not
guaranteed"). A travel guide or an encyclopedia is not an operator timetable, and some statements are
years old: a sourced time agrees with a citable statement, it is not today's timetable, so read
the times like the dataset's costs, good enough to choose between a train and a flight, not to
catch a train. On 2026-12-22 the four Seat61-timed links were also checked on the operators'
own websites (`operatorStatements` in the record): NS International states Amsterdam-Hamburg
5 h 15 min (5.3 h in the graph), Trenitalia states minimum Frecciarossa times of 1 h 31 min
Verona-Florence (1.5 h) and 3 h 18 min Verona-Rome (3.4 h), and Italo states 1 h 32 min and
3 h 10 min; all agree with the graph within the match tolerance, so no link changed. Madrid-Lisbon
has no operator figure: Renfe's site returned HTTP 403 and cp.pt was unreachable from this machine
(`operatorCheck` in the record), so its Seat61 2027 derived figure stands. Night trains, seasonal
engineering works and cross-border fares are not modelled.
India's Indian Railways network was added on 2026-12-23 (branch `r22/rail-india`, [log](logs/2026-12-23-r22-rail-india.md)): three sourced links, Mumbai-Jaipur 16.9 h, Mumbai-New Delhi 15.5 h and New Delhi-Jaipur 3.5 h; only Mumbai and Jaipur are destinations, so New Delhi is a hub, and the long Mumbai links are not offered beside a flight. Taiwan and Hong Kong were added on 2026-12-22 (Taiwan's local MRT lines are not modelled, only intercity THSR and TRA).
Vietnam's North-South railway was added on 2026-12-23 (branch `r25/rail-next`, [log](logs/2026-12-23-r25-rail-vietnam.md)): five sourced links from Hanoi, Hue, Hoi An (at Da Nang station) and Ho Chi Minh City, timed from Seat61's 2027 timetable; only Hue-Hoi An is a same-day train.

What the tools say about it: every result's `structuredContent.dataQuality` carries
`railLinksVerified` and `railLinksTotal` (145 of 145), and its text ends with the same counts. A
result with a trip (`plan_trip`, `export_trip`) also carries `trainTimes: { total, verified }`,
counting each leg that quotes a train time (by train, or a train offered beside a flight), and
`railTimesVerified` is `true` only when there is at least one and every one runs over sourced links;
a result with no train time keeps it `false`, as before. The text summary and the Markdown export
add a line saying which train times are sourced, naming the legs that are estimates.

When you check or change a link:

1. Find a published statement of the fastest regular direct service: the operator's own page,
   Wikipedia's article on the line or service, or Wikivoyage. Round to the tenth of an hour.
2. Change `RAIL_LINKS` and its entry in the rail record together (hours, source, quote, revision,
   retrieval date); a link with no source goes in `UNVERIFIED_RAIL_LINKS` with the reason in the
   record. `backend/test/rail.test.ts` fails when the two disagree, or when a link is more than
   15 minutes or 10% off its source.
3. Run `npm test -w backend`. `backend/test/rail.test.ts` also fails if a link is not positive, is
   listed twice, joins two networks, runs faster than 320 km/h or slower than 25 km/h (Lucerne-Interlaken, a mountain line, runs about 29), or leaves a
   network disconnected; it checks that every pair on a network routes the same both ways (hours,
   distance, and the changes reversed); and it holds 11 reference journeys to ±0.3 h, so a
   deliberate change there needs its expected value updated too.
4. Run `npm run examples`: `docs/EXAMPLES.md` quotes a train journey and which of its times are
   sourced, and fails if either moved.

How the planner uses the result (constants in `backend/src/engine/planner.ts`): a train leads when
it takes 7 h or less door to door (`TRAIN_DEFAULT_MAX_HOURS`) and is offered beside the flight up
to 12 h (`TRAIN_MAX_HOURS`).

## Contributing a city

1. Add it to the file for its region (or start a new file).
2. Run the validator until it passes.
3. Check coordinates against a source and add entries to the verification log.
4. Open a pull request. Coordinates and costs are reviewed by a human before merge.
