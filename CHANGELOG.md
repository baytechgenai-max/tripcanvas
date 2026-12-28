# Changelog

## 0.1.0 (unreleased)

First version.

### Server

- Trip-file recovery and resilience QA (round 49): `import_trip` now refuses a checksum-valid
  trip file whose summary contradicts the request on the parts the request alone fixes — party
  size (`travelers`), `pace`, `budgetTier` and `startDate`/`endDate` — because no export from any
  dataset can disagree with the re-plan on those, so a summary that does says the file was edited
  after export (a checksum is not a signature). `checkSummaryAgreesWithPlan` in
  `backend/src/engine/tripfile.ts` runs right after `planTrip` and raises
  `Invalid summary in the trip file: …`; the dataset-derived summary fields (title, total cost,
  cities, stop counts and the day split) are still carried verbatim under `imported.summary` and
  never used to build the trip, so a file exported by an older dataset still re-plans with the
  shipped data (its summary is reported as read). `backend/test/trip-export-import.test.ts`
  gained 7 recovery tests (30 total): every truncation offset of two exported files (843-
  character and a multi-byte/emoji one), trailing garbage vs whitespace / CRLF / CR / BOM /
  re-indented copies and the exact byte-limit boundary, wrong versions (0, 2, `"1"`, 1.5, null,
  true, list, object) and `1.0` as the number 1, older/other-schema shapes (each missing summary
  field, legacy keys at every level, a v0 root, `cities` instead of `destinations`, day stops as
  a list, a v0 format string), lying summaries (the refused request-fixed fields; accepted
  dataset lies that leave the re-planned trip equal to `plan_trip`), files from another dataset
  (unknown city / must-see / avoid refused by the planner, unknown `excludePois` / `order` and
  summary ids ignored), and atomicity (export → corrupt → import fails → export again is
  byte-identical on disk and through the tools; no file written, the destination table
  unchanged, a second import identical). One existing boundary-values test now sets a summary
  that matches its boundary request.
- Security hardening of the exporters, the CLI's file writes and the setup parsers (round 49). The
  eight `export_trip` formats were driven with a hostile trip (tags, quotes, a Markdown link, a
  CDATA end, NUL, bidi in every field, and non-numeric day numbers), CSV formula cells, hostile
  calendar dates and ids, prototype keys in trip files, share tokens and planner arguments, the
  CLI/setup/`app-check` file writes, and the engine's and setup parsers' timings; seven real gaps
  found and fixed, each pinned by a failing-first test. (1) The Markdown export escaped only the
  warnings: the title, city, day, note, sight fields, travel lines and tips went out raw, so a
  field carrying `<script>` or `[x](javascript:...)` became live Markdown HTML; every field is
  escaped now (`mdLine`/`mdBlock`: control and reordering marks dropped, marks backslash-escaped;
  `backend/test/golden/trip.md` refreshed for the one fixture sight named `<fado>`). (2) CSV cells
  starting with `=`, `+`, `-`, `@`, a tab or a CR are read as spreadsheet formulas; `csvField`
  prefixes those with an apostrophe before RFC 4180 quoting (no plain trip value starts with one).
  (3) The iCalendar export took dates and the trip id on trust: a bad day date threw a `RangeError`
  from `addDays`, a hostile start date or trip id added its own lines to the file; dates must now
  be real YYYY-MM-DD (an unusable day date falls back to the start date; `export_trip` refuses a
  calendar without one) and the UID id is cut to one token. (4) The HTML and GPX exports wrote the
  day number and other numbers raw (`id="day-…"`, `<number>`), and a non-numeric day got no KML
  colour; they are escaped now. `backend/test/exporters-hardening.test.ts` (4 tests) pins these.
  (5) `plan --ics/--csv/--html` wrote with `writeFileSync`, which follows a symbolic link, so a
  link planted at the output name redirected the write; it now refuses a symlink (and any
  non-regular file) and its "cannot write" message carries a plain reason, no absolute local
  path. (6) `setup --write`'s `<file>.tripcanvas-<pid>.tmp` was created with `writeFileSync` and
  renamed over the config, so a link planted at that name sent the config to its target and was
  renamed into place; the temp file is created new (`O_EXCL`, counter on a leftover).
  (7) `setup-yaml.ts` counted line numbers by slicing and splitting the whole text on every line
  and searched the line list per entry: a 180 kB config took 22.4 s of CPU; line numbers and
  positions now come from the single scan (linear). Probes that found nothing: prototype keys
  (refused or ignored, `Object.prototype` untouched), JSON/TOML/YAML timings, max-size exports and
  `import_trip`, and MCP error results (no paths or stacks).
- Hardening QA of every tool handler (round 48): all 25 tools driven through a real MCP client
  with garbage arguments — non-record values, wrong types, unknown and prototype keys, oversized
  strings and arrays, deeply nested JSON, bad dates and enums, control and bidi characters — and
  `import_trip` with hostile files (re-signed so the checksum passes). Two real bugs found and
  fixed with failing-first tests. (1) A deeply nested request inside a trip file (a few kB of `[[[`
  or `{"a":{"a":...`) overflowed the stack in the checksum's canonical JSON and came back as an
  internal error; `readTripFile` now refuses a file nested more than `TRIP_FILE_MAX_DEPTH` (16)
  levels deep with a named `PlanError` before anything walks it (`exceedsJsonDepth`, a single
  non-recursive scan that skips strings), and `canonicalJson` is iterative (explicit stack), so no
  depth can overflow it. (2) A `find_sight` query with no letters or digits (`%`, `...`, `—`, an
  emoji) normalized to nothing and matched every sight in the dataset (all 2843); it is now the
  same `Give a sight name or id to search for, for example Louvre.` error as a blank query, while
  punctuation around real letters still searches. `backend/test/fuzz-tools.test.ts` (7 tests,
  1,726 hostile calls: 175 non-record requests, 858 matrix cells over 39 argument fields, 547
  targeted cases, 130 hostile files, and the find_sight/prompt cases) pins both and the rest; `trip-export-import`
  and `trip-find-sight` gained the depth, canonical-JSON and punctuation cases; the `live-off`
  snapshot carries the two description updates.
- `export_trip` format `json` and the new `import_trip` tool: a trip can be saved as a portable
  JSON file and reopened exactly. `export_trip` with `format: "json"` writes
  `<trip-slug>.json` (`application/json`): a JSON object with exactly `format`
  (`"tripcanvas-trip"`), `version` (`1`), `request` (the `plan_trip` arguments that produced the
  trip, in the schema's own key order, plus the live server's optional `currency`, which never
  changes the plan), `summary` (the resolved plan: title, `totalDays`, travelers, pace,
  `budgetTier`, `startDate`/`endDate` when dated, `totalCostUSD`, the cities with id, name,
  country and days, and each day with its day, date when dated, city and stop count) and
  `checksum` (`sha256:` plus the digest of the canonical JSON — object keys sorted at every
  depth — of the first four fields). No clock, randomness or network goes into it: the same trip
  and request always give the same bytes (two-space indentation, final newline), without a start
  date too. `import_trip` (`file`: the whole file as text) is read-only, closed-world and text
  only. It checks the file strictly before planning — at most 131072 UTF-8 bytes, valid JSON, a
  JSON object with exactly those five fields (no missing or unknown key at any level, including
  inside `request`, `summary`, cities, days, destinations and `order`), `format` and `version`,
  the checksum format and value, every `request` value against the same types, limits and enums
  as the `plan_trip` tool schema, and the `summary` shape and arithmetic (days numbered 1 to
  `totalDays`, city days adding up, real `YYYY-MM-DD` dates) — then runs the same `planTrip` on
  the request it carried, so an unknown city or sight is the planner's own error. Every refusal
  is a `PlanError` (a plain error result, never a crash): not text, empty, too large, not JSON,
  wrong format or version, missing or unknown field, out-of-range or wrong-typed value, checksum
  mismatch, unknown city or sight. On success the text is `Imported TripCanvas trip file
  (tripcanvas-trip v1, checksum verified, N bytes): <title>.` followed by `plan_trip`'s summary,
  and `structuredContent` is `plan_trip`'s exact trip (same `id`, days, stops, budget, warnings,
  `avoid`/`leftOut`, `request` echo and `dataQuality`) plus `imported: { format, version,
  checksum, bytes, request, summary }`; re-exporting the imported trip with the request the file
  carried gives the same bytes. Engine: `backend/src/engine/tripfile.ts` (`TRIP_FILE_FORMAT`,
  `TRIP_FILE_VERSION`, `TRIP_FILE_MAX_BYTES`, `buildTripFile`, `tripToJsonFile`, `readTripFile`,
  `importTripFile`, `tripFileSummary`, `tripFileChecksum`, `canonicalJson`, `sha256Hex` — pure JS,
  no Buffer or node:crypto — and `canonicalTripRequest`); `export.ts` gains `json` in
  `EXPORT_FORMATS` and an optional third `request` argument to `exportTrip`. 25 tools, 3 prompts.
- `plan_gaps`: "where is the plan thin?" Takes the same arguments as `plan_trip`, plans the trip
  with the same engine and lays each day out with `day_plan`'s clock (`timeDayDetailed` on the
  plan's own sights: 09:00 start or when free after the arrival journey, the planner's noon lunch
  hour, evening sights held to 18:00 and nightlife to 20:00, dinner before an evening sight or
  from 18:00 after the last, the walk or transit leg between stops and a day trip's drive out and
  back), and reports the holes a traveller would notice without adding any estimate of its own:
  `unplanned-time` (a free stretch of at least 30 minutes inside a day taken by no sight, leg or
  meal slot, with `start`, `end` and `minutes`; the lunch gap and dinner hour are planned meal
  time), `no-sights` (a travel day or an open day), `no-meals` (no meal slot at all), `no-lunch`
  (the meal gap: a day that starts before 13:30 and has no lunch slot because the last sight ends
  before noon, every sight is reached before noon, or the noon stop is held to 18:00), `no-dinner`
  (the last sight ends too late for a dinner hour before midnight), `ends-early` (the last sight
  ends at least 30 minutes before the 18:00 evening hold, with `end` and `minutes`),
  `closed-sight` (the same check and message as `check_trip`), `sight-unplaced` (a sight dropped
  from a day past midnight) and `must-see-unplaced` (on no day). Gaps come in day order, then the
  whole-trip ones; `structuredContent` is `{ kind: "plan-gaps", days, daysWithGaps,
  unplannedMinutes, counts: { total, byCode }, gaps }` plus `dataQuality`, and the text starts
  with the one-line summary and groups the gaps by day and a `Trip` heading. Read-only,
  closed-world, text only, no view.
- `starter_itineraries`: ready-made example trips a new user can start from. Lists the 9 named
  starter itineraries in `data/starter-itineraries.json` across all six regions — Classic Japan
  (8 days: Tokyo → Kyoto → Osaka), Vietnam north to south (10 days), Italy's big three (9 days),
  Central Europe by rail (8 days), Morocco's imperial cities (8 days), Peru: Lima and the Andes
  (7 days), Eastern Canada (8 days), Jerusalem and Petra (6 days) and Australia's east coast
  (10 days). Each is `{ id, name, pitch, region, days, destinations: [{ id, name, country }],
  plan: { destinations, days }, bestMonths }`: the cities in visit order resolved from the shipped
  dataset (never invented), the days the trip takes, a one-line pitch, the months that are among
  the dataset's best months for every city on the trip (empty when the cities share none, as Lima
  and Cusco do) and `plan`, the arguments to give `plan_trip`. Optional `id` picks one starter by
  id or name (case, accents and hyphens folded; a small typo is read when one is clearly closest;
  a name that matches none is an error with close matches), `region` narrows to `asia`, `europe`,
  `americas`, `africa`, `middle-east` or `oceania` (a leading "the" and "Middle East" accepted; an
  unknown region is an error listing them) and `maxDays` (1 to 60) keeps starters of at most that
  many days. No match is an empty list with a message, not an error. `structuredContent` is
  `{ kind: "starter-itineraries", query, total, count, itineraries }` plus `dataQuality`. Text
  only, read-only and closed-world. Also adds the MCP prompt `starter-trip` (optional `itinerary`
  and `details`): it calls `starter_itineraries`, picks a starter and passes its destinations and
  days to `plan_trip`. The build copies `data/starter-itineraries.json` into `backend/assets/data`,
  `scripts/validate-data.mjs` checks every destination id against the dataset, and the static web
  demo bundles the table.
- `day_plan`: an hour-by-hour plan for one day. Give `destinations` with `day` (1 to the trip's
  length, default 1; any `plan_trip` argument such as `days`, `startDate`, `month`, `pace`,
  `interests`, `mustSee`, `avoid`, `travelMode`, `excludePois` or `order` works) for a day of a
  trip, or `city` (a name, id or alias) with optional `date` (YYYY-MM-DD) for one day in a city.
  The trip is planned with the same engine and the day is timed with the planner's clock: 09:00
  start (or when you are free after the arrival journey), morning sights first, a lunch hour
  around noon, evening sights from 18:00 and nightlife from 20:00. Each stop has `arrive` and
  `depart`, category, price, `leg` from the previous stop (straight-line; under 1.2 km on foot at
  4.5 km/h, otherwise transit at 10 min + 22 km/h) and `hoursNote` (closed weekdays, fixed start,
  best time of day); `meals` holds the lunch gap (or a food/market stop at noon) and the dinner
  hour before the evening stop or after the last stop, on the same 5-minute clock (no slot starts
  before the leg from the previous sight arrives, and no lunch is shown at or after 18:00: an
  evening food or market stop held to 18:00, or the planner's noon gap landing at dinner time,
  keeps the planner's stop time but gets no lunch slot). With a date, sights usually closed that
  weekday are dropped (`dropped`, reason `closed`) and the next open sights from the same city
  fill the gaps; sights past midnight are dropped as `time`, whether the day plan or the planner
  leaves them out. A `city` that names more than one place ("Rome and Florence") is an error.
  Also carries the arrival leg, the day trip's leave-by time (only when the day laid out is a day
  trip: a closed day-trip sight replaced by a sight in town drops the planner's leave-by note),
  walking km, sightseeing hours and entry fees. `structuredContent` is
  `{ kind: "day-plan", mode, city, day, totalDays, date?, weekday?, pace, title, startsAt, endsAt?,
  stops, meals, walkKm, sightseeingHours, costUSD, travel?, returnTravel?, dayTrip?, dropped,
  notes }` plus `dataQuality`. Text only, read-only and closed-world.
- `walking_tour`: "a 3-hour walking tour of Rome". Takes `city` (a name, id or alias) and an
  optional `hours` budget (0.25 to 12, default 3) for the whole loop. Starting and ending at the
  city centre (the dataset's coordinates), it takes the nearest unvisited sight from the current
  point whose straight-line leg at 5 km/h, typical visit time (`durationHours`) and walk back to
  the centre still fit, until no sight fits or the 8-sight cap is reached. Each stop gives `id`,
  `name`, `category`, `visitHours`, `walkKm` (to 0.01 km) and `walkMinutes`; the return leg,
  `totals` (`sights`, `distanceKm`, `walkHours`, `visitHours`, `totalHours`, never over the
  budget) and `leftOut` (every other sight with reason `time`, `limit` or `no-coordinates`) are
  included, plus `start`/`end` (the city centre) and `speedKmh`. The text is a header, a
  `Start and end:` line, one numbered line per stop with its leg, the return leg, the left-out
  line, the distance note and the disclaimer. A city with no sights is an empty tour with a note;
  a budget too small for any sight is an empty tour whose note names the quickest round trip and
  the smallest budget that works; an unknown city is an error with close matches. Text only,
  read-only and closed-world.
- `phrasebook`: essential phrases for a destination's main local language(s), from the shipped
  offline table `data/phrases.json` (58 languages, 144 countries: 142 with an entry, Bhutan and
  Ethiopia without). Takes `destination` (a city name, id or alias, resolved like `plan_trip`;
  a country name picks its best-covered city and says so) and returns 13 phrases — hello,
  please, thank you, yes, no, excuse me, sorry, goodbye, how much is this, where is the toilet,
  help, water and food — each with the English meaning, the local script and a simplified
  romanised reading guide (notes flag register and dialect where they matter). Multi-language
  countries list every language the table has, primary first (German, French and Italian for
  Switzerland; Arabic and French for Morocco), with a note and the `notCovered` local languages
  it lacks; a country without an entry returns `covered: false` with its `notCovered` languages
  instead of guessing. `structuredContent` is `{ destination: { id, name, country }, country,
  covered, languages: [{ code, name, nativeName, script, phrases }], notCovered?, countryNote?,
  notes? }` plus `dataQuality`. An unknown destination is an error with close matches. Text
  only, read-only and closed-world.
- Optional live adapters, off by default: `--live weather,fx` (or `TRIPCANVAS_LIVE`) adds live
  weather (Open-Meteo: the forecast within 16 days, otherwise the same dates averaged over the last
  three years of records) and exchange rates (ECB reference rates via Frankfurter: every city's
  currency, plus a `currency` argument that exists only while rates are on) to `plan_trip`. Both
  are keyless. Values are marked live with source, licence, credit and fetch time in the text and
  in `structuredContent.live`; `plan_trip` is then open-world. Server-side only, 4 s timeout per
  request, cached in the process, a failing service left alone for a minute; any failure leaves the
  plan whole and says what is unavailable. With the adapters off every answer is byte-identical to
  before (snapshot tests) and no fetch happens. `npm run live:probe -- --yes` is the only real call,
  never in CI.
- `check_trip`: "does this plan actually work?" Takes the same arguments as `plan_trip`
  (`destinations`, `days`, `startDate`, `month`, `pace`, `travellers`, `interests`, `mustSee`,
  `avoid`, `returnToStart` and the rest, including `budgetUSD`), plans the trip with `planTrip`
  and checks the plan for the problems a traveller should know before booking. Each issue has
  `severity` (`warning` or `info`), `code`, a short `message` naming the day or sight, and where
  it applies `day` and `sight`: `too-packed` (warning; more than 10 h of sightseeing in a day, or
  more than 8 h at a relaxed pace), `early-start` and `late-end` (info; first stop before 07:00,
  last stop after 22:00), `closed-sight` (warning; a sight usually closed on its scheduled
  weekday, from the dataset's closure days, checked when a `startDate` is given), `empty-day`
  (info; a day with no sights), `travel-heavy` (warning; more than 6 h of inter-city travel in
  one day), `duplicate-sight` (warning; the same sight twice), `must-see-unplaced` (warning; a
  `mustSee` the planner could not place) and `over-budget` (warning; the total over `budgetUSD`
  when given). The plain text starts with the one-line summary (`0 warnings, 0 info — the plan
  works.`; `N warning(s), M info — fix these before booking.` otherwise) and lists the issues
  grouped by day, then a `Trip` group; `structuredContent` is `{ kind, ok, counts: { warnings,
  info, total }, issues }` plus `dataQuality`, with `ok` true when there are no warnings. A
  clean trip returns `ok: true` with no issues; unknown cities and bad input are errors as for
  `plan_trip`. Only what the dataset supports is checked: there are no opening hours beyond the
  closed weekdays, no ticket availability, no seasonal closures and no day-trip driving hours.
  Text only, read-only and closed-world.
- Tools: `plan_trip`, `explore_destinations`, `get_destination`, `export_trip` (Markdown, CSV with one row per stop — day, date, city, country, start and end time, sight id, name, category, mustSee; RFC 4180 quoting and CRLF, blank date without a start date, a trip with no stops refused with a message — a self-contained printable HTML page, `format: "html"`: inline CSS and a print stylesheet, no scripts and no external resources, every string HTML-escaped, the title and dates, the totals, per person and travel hours, the cost breakdown by category, one section per day with its sights, times, categories and notes, tips and the data-quality footer, no start date needed — iCalendar with one all-day event per day, and the map formats KML 2.2, GPX 1.1 and GeoJSON, RFC 7946: a numbered pin per stop, a route line per day, city centres, dataset coordinates; open them in Excel, Google Sheets or Numbers, Google My Maps, Google Earth, Organic Maps, Maps.me, OsmAnd or a GIS tool).
- `compare_destinations`: 2 to 4 destinations side by side. `destinations` takes names or ids,
  a list or text like "Berlin, Tokyo and Porto", resolved like `plan_trip`; a small typo or a
  country (its best-covered city) is noted, a destination given twice is kept once with a note,
  an unknown one is an error with close matches, and fewer than 2 or more than 4 are clear errors.
  For each destination: `id`, `name`, `country`, `region`, `perPersonPerDayUSD` (`budget`, `mid`,
  `luxury`: a room shared by two plus any nightly visitor fee), `bestMonths`, `bestMonthsText`,
  `sightCount`, `topSights` (the first three sights the dataset lists for it, each with `id`,
  `name`, `category` and `price` when the data has one) and `tags`. The text is a Markdown table
  (one column per destination) plus "Which fits what": cheapest per person per day at mid tier,
  most sights, most best months, best months shared by all, shared tags and the tags only one
  destination carries (ties named). `structuredContent` is `{ kind: "compare-destinations",
  destinations, fits: { cheapestPerDay, mostSights, mostBestMonths, sharedBestMonths, sharedTags,
  uniqueTags }, notes? }` plus `dataQuality`. Text only, read-only and closed-world.
- `collection`: a themed shortlist of sights across cities. Optional `cities` (1 to 6 names or
  ids; omit for all cities), `category` (the dataset's sight categories: landmark, museum, food,
  nature, viewpoint, neighborhood, market, experience, nightlife, beach, temple) or `interest`
  (the dataset's tags: food, culture, history, nature, beach, adventure, nightlife, art,
  architecture, shopping, family, romance, wellness, hiking, wildlife, city, budget, luxury,
  photography, music), `free` (only sights whose entry cost is $0 where the data has a price)
  and `limit` (1 to 50, default 20). Matching sights are ranked must-see first (a city's first
  three sights in the dataset, the same top-three rule `suggest_trip` uses), then by city name
  and sight name; each has `id`, `name`, `city`, `country`, `category`, `description` (its blurb,
  or its tags when it has no blurb), `price` when the data has one and `mustSee`. The text is
  grouped by city (`- Fushimi Inari Taisha (kyoto-fushimi-inari), temple, must-see, free — ...`),
  and `structuredContent` is `{ query: { cities?, category?, interest?, free, limit }, total,
  count, sights }` plus `dataQuality`. An unknown city, category or interest is a clear error
  listing the accepted vocabulary; no matches is a `No sights match` message, not an error. Text
  only, read-only and closed-world.
- `rail_options`: how do I get from city A to city B by rail? Takes `from` and `to` (a destination
  name, id or alias, or a rail hub on the graph: Frankfurt, Verona, Hamburg, Vigo, Visp, Tsuruga,
  Delhi, Taichung, Tainan, Kaohsiung, Hualien) and optional `limit` (1 to 10, default 5), which
  caps the one-change routes and never the direct links. `options` holds the direct train links
  first, then every one-change route via a hub with a direct link to both cities, fastest first
  (ties by hub name); each has `changes` (0 or 1), `via`, `legs` (`{ from, to, hours, km }`),
  `hours` (the direct services plus 45 min per change), `km` (the legs' straight-line distances
  summed) and `notes` (where to change, how much faster or slower than the direct service, and
  whether the change is a hub). The text is one numbered line per option, then the notes and the
  rail caveat; `structuredContent` is `{ kind: "rail-options", status, from, to, limit, options,
  totalOneChange, fastest?, notes? }` plus `dataQuality`. `status` is `ok`, `changes-only` (the
  graph's fastest route needs two or more changes and is returned as `fastest`), `no-route`
  (different rail networks or a city not on the rail network: the notes say what the dataset
  carries and which places the rail graph reaches from each end) or `same-city` (a plain message,
  not an error). Every leg is a link of the rail graph with its sourced hours; nothing is
  invented. Text only, read-only and closed-world.
- `split_costs`: split a trip cost among travellers in integer cents. Take `total` (a number or
  text such as "$1,200.50", 0 to $10,000,000, at most two decimal places) or `categories` (1 to
  20 `{ name?, amount }` parts whose amounts are added up), not both; `travellers` as names (a
  list or text like "Ana, Ben and Cy") or a count (numbered Traveller 1, ...; 20 at most; names
  must be different, case and spacing ignored when matching the maps); optional `shares` custom
  weights by name (0 to 1,000,000 with at most six decimal places; unlisted count as 1, weight 0
  pays nothing) and optional `paidBy` amounts by name (unlisted pay 0; they must add up to the
  total). Each share is `floor(total × weight / sum of weights)` in integer cents (BigInt), the
  leftover cents going to the largest fractional remainders, ties to the earlier traveller, so
  the shares always add up to the total. `structuredContent` is `{ totalCents, totalUSD,
  categories?, travellers: [{ name, weight, shareCents, paidCents, balanceCents, status }],
  paymentsRecorded, transfers: [{ from, to, cents }] }` plus `dataQuality`, with `status` owes,
  owed or settled. With `paidBy` the answer adds the settle-up transfers (largest debtor pays
  largest creditor first, at most one fewer than travellers with a balance); without it nobody
  has paid and `transfers` is empty. Bad amounts, duplicate names, unknown map names, all-zero
  weights and `paidBy` that does not add up to the total are clear errors. Text only, read-only
  and closed-world.
- `fit_budget`: "can I do this trip for $X, and what would it take?" Takes the trip arguments of
  `plan_trip` (`destinations`, `days`, `travellers`, `pace`, `interests`, `mustSee`, `avoid`,
  `returnToStart`, `startDate`, `month`) plus a required `budgetUSD`, the target total for the
  whole group. Plans the trip at the balanced (`mid`) tier with `planTrip`: at or under the target
  it returns `fits: true`, the `headroom` and `perPersonHeadroom`; over, the `gap` and up to 5
  `options`, each re-planned by `planTrip` with `label`, `changes`, `total`, `perPerson`,
  `saving`, `perPersonSaving` and `fits`: the `budget` tier (`budget-style`), the budget tier one
  day shorter (`budget-shorter`, never below the cities' minimum days), the balanced tier with
  days dropped from the longest city one at a time (`mid-shorter`), and the balanced tier with
  the priciest optional paid sights left out through `avoid` until it fits or none are left
  (`mid-drop-sights`; must-see sights and the caller's `avoid` are kept). A cheaper month is not
  offered because the dataset has no month-by-month prices; a note says so. Invalid budgets
  (zero, negative or not a number) and unknown cities are clear errors. Text only, read-only and
  closed-world; `structuredContent` is `{ kind, target, total, perPerson, gap, perPersonGap,
  headroom, perPersonHeadroom, fits, travellers, days, cities, options }` plus `dataQuality`.
- `optimize_order`: "what is the best order to visit these cities?" Takes `cities` (2 to 8 names
  or ids, a list or text, resolved like `plan_trip`), optional `days` (default 7, framing only),
  `travellers` (1 to 6, default 2, the party the cost saving is priced for), `start` (a city from
  the list the best order must begin at), `roundTrip` (default false: the last leg returns to the
  first city) and `pace` (framing only). Every ordered pair is costed with the planner's own leg
  builder (`buildLeg` at the balanced mid tier: the same train-or-flight choice, hours and
  per-person cost `plan_trip` uses), every permutation is checked (8! = 40,320 at most; 7! with a
  start city) and the least total travel time wins, ties broken alphabetically so the answer is
  deterministic. When `start` is given the caller's order is rotated to begin there, with a note.
  The text and `structuredContent` compare the given order with the best: `inputOrder`,
  `bestOrder`, `inputTravelHours`, `bestTravelHours`, `savingHours`, `savingCostUSD` for the
  party (`savingCostPerPersonUSD`, `inputCostUSD`, `bestCostUSD`), `legs` (mode, hours and
  per-person cost; the return leg last and flagged `return`), `roundTrip`, `travellers`, `days`,
  `pace`, and `start`/`notes` when present. The text says so when the given order is already the
  best (or as fast as the best) and lists each leg's mode and hours. Unknown cities, fewer than 2
  or more than 8 cities, a start city not in the list and bad days, travellers or pace are clear
  errors. Read-only, closed-world, text only; `structuredContent` carries `dataQuality`.
- `suggest_trip`: "where should I go?" from constraints. Takes `month` (1-12 or a month name,
  required), optional `days` (1 to 21, default 7), total `budget` in USD for the whole trip,
  `travellers` (1 to 6, default 2), `region` (continent, area or country; an interest word such
  as beach is read as an interest) and `interests` (list or text). Ranks up to 5 destinations,
  higher score first then by name: monthly climate (0-10, the `best_months` rule) plus a bonus
  for a best month (or shoulder month), matched interests and budget headroom. Each suggestion
  has `score`, `bestMonth`, `bestMonths`, `estimatedCost` (mid-tier `plan_trip` total for the
  suggested cities, one or two from 4 days, for those days and travellers), `budgetFit`
  (true/false/null), `sights`, `cities`, `reason`, and the destination's `lat` and `lon`. A budget
  filters out what does not fit; if nothing fits, the cheapest come back marked over budget with a
  note. An unknown month, bad input or an unknown region is a clear error. Read-only and
  closed-world, with the view attached (`_meta.ui`); the plain-text summary stays for hosts
  without MCP Apps. `structuredContent` is `{ query, destinations }` plus `dataQuality`.
- `compare_trips`: two trip options side by side. Takes `a` and `b`, both `plan_trip` requests
  (both required, same arguments), plans each with the same engine and returns, per side: cities
  in order, days, all three budget tiers (total and per person), inter-city travel by mode and
  hours, the number of sights, the must-see sights the request listed (`mustSee`, names, in
  planning order; empty when none were asked for) and a short best-month/climate note for the first
  city. The text is
  a compact table (A, B, A minus B) with the headline differences: cheaper per person per day and
  in total at the mid tier, more inter-city travel time, more sights, longer trip. Plan errors name
  the side that failed (`Trip A:` or `Trip B:`), and validation errors point at `a` or `b`.
  Read-only and closed-world, with the view attached (`_meta.ui`); the plain-text table stays for
  hosts without MCP Apps, and `structuredContent` carries the same figures plus `dataQuality` and
  `mustSee`.
- `day_trips`: "what can I do as a day trip from Florence?" Takes `city` (a name, id or alias) and
  optional `maxHours`, the longest one-way train time in hours (0.5 to 6; default 2). Uses the
  same rail graph as `explore_destinations` reach mode and lists every covered city reachable
  from there within the limit, fastest first: the hours on the rails, the round-trip hours
  (twice the one-way time: the outbound and return legs, a same-day return assumed), the route
  (the change cities, empty for a direct train) and the top 5 sights of the city with their ids.
  An unknown city is an error with close matches; a city with no rail links, or nothing within
  the limit, is an empty list with a note. The text is a numbered list that says to check the
  timetable for the first and last train (the graph has typical durations, not a timetable);
  `structuredContent` is `{ from, maxHours, trips }` plus `dataQuality`. Text only, read-only and
  closed-world.
- `budget_breakdown`: where the money goes for a trip. Takes the same arguments as `plan_trip`
  plus an optional `tier` (`budget`, `mid` or `luxury`; omit it for the tier `plan_trip` would
  pick from `style`, `budgetUSD` or its mid default), plans the trip with the same engine and
  reads its budget — the figures are never recomputed. Returns the total, `perPerson` and
  `perPersonPerDay`, the five categories (`Stay`, `Food`, `Local transport`, `Activities`,
  `Between cities`) with `amount` and `percent` of the total, sorted largest first (ties keep
  that order), the per-city totals and `alternatives`, the total in every tier. The text is a
  compact table (`| Category | Amount | % of total |`), one line per city and the other two
  tiers; `structuredContent` is `{ tier, total, perPerson, perPersonPerDay, categories:
  [{ name, amount, percent }], byCity: [{ name, total }], alternatives }` plus `dataQuality`.
  Every `plan_trip` rule and error applies; an invalid tier is refused by the schema. Text only,
  read-only and closed-world.
- `find_sight`: find a sight anywhere in the dataset. Takes `query` (a sight name or id, or part
  of one, 1 to 60 characters) and optional `city` (a name, id or alias to narrow the search;
  unknown is an error with close matches). Searches every sight's name and id across all 202
  cities, ignoring case, accents and punctuation and tolerating small typos like `mustSee`
  (`Sacre Coeur` finds "Sacre-Coeur and Montmartre" in Paris and "Sacré-Cœur Cathedral" in
  Algiers; `Coloseum`, `Eifel Tower`). Exact names and ids rank first, then the parts of a
  combined name, prefix and substring hits, then typos; ties go by city name. Returns up to 20
  matches as a numbered list, each with the sight id, name, city and country; `structuredContent`
  is `{ query, city, matches }` (`city` null when every city was searched) plus `dataQuality`.
  With no match the text says `No sight matches "..."` and names up to 3 close suggestions (from
  the city searched, or from the whole dataset labelled with the city). No transit hint: the
  dataset has no per-sight directions. Text only, read-only and closed-world.
- `packing_list`: a packing list from the trip's climate. Takes the same arguments as `plan_trip`
  (same schema, same engine), plans the trip and reads the dataset's monthly climate for the
  months each city's days fall in (a stay that crosses into a new month is read for both):
  clothing layers for the average highs (warm above 24°C, mild 14 to 24°C, cool 5 to 14°C, cold
  below 5°C), rain gear from 10 rainy days (waterproof shoes from 15), sun protection when a
  month is hot (28°C or more) or warm and sunny (above 24°C, 6 rainy days or fewer), and trip
  basics from the plan (days, cities, pace, travellers). The text is one bullet list, each item
  with a short `why` naming the temperatures and rainy days it comes from, closed by a note that
  the figures are monthly averages, not a forecast (no medical claims);
  `structuredContent` is `{ days, cities: [{ city, month, avgHighC, rainyDays }], categories:
  [{ name, items: [{ item, why }] }] }` plus `dataQuality`. A request with neither `startDate`
  nor `month`, or a city-month with no climate data, is a clear error. Text only, read-only and
  closed-world.
- `best_months`: when should I go? Ranks the months for a city or a trip, best first, from the
  dataset's monthly climate. Takes `cities` (1 to 6 names or ids, as a list or text like "Tokyo
  and Kyoto", resolved like destinations; unknown is an error with close matches), optional
  `months` (1-12) to restrict the ranking and `days` (1 to 60, default 7, the trip length the
  answer is framed for). Each city-month is scored from 0 to 10: 10 minus 0.5 per °C the average
  high is outside 18-26°C and 0.25 per rainy day, never below 0; several cities are averaged and
  rounded to one decimal. The text is a numbered list with each city's average high and rainy
  days (`1. November — Tokyo 17°C, 8 rainy days; Kyoto 17°C, 7 rainy days; score 7.6/10`), the
  best month line and the scoring rule; `structuredContent` is `{ cities: [{ name, country }],
  months: [{ month, name, score, cities: [{ name, avgHighC, rainyDays }] }] }` plus
  `dataQuality`. Ties stay in calendar order. Text only, read-only and closed-world.
- `nearby_sights`: what else is near this city? Takes `city` (a name, id or alias, resolved like
  destinations; unknown is an error with close matches), optional `radiusKm` (1 to 1000,
  default 150) and optional `limit` (1 to 50, default 15). Lists the sights of every other
  covered city within that straight-line (haversine) distance of this city's centre, nearest
  first, with the city's own sights left out. Each sight carries `id`, `name`, `city`, `country`,
  `distanceKm` (from the centre, to 0.1 km) and `trainHours`, the one-way time on the rail graph
  when a link exists between the two cities (omitted when none does). The text is a numbered
  list, closed by the distance note and disclaimer; `structuredContent` is `{ city: { name,
  country }, radiusKm, sights }` plus `dataQuality`. Nothing in range is an empty list with a
  message, not an error. Text only, read-only and closed-world.
- `explore_destinations` answers "what can I reach from here by train?": `fromCity` (resolved like
  any city name, id or alias) keeps only the cities on that city's rail graph, and `maxHours`
  (0.5 to 48, door to door: rail time plus the 30-minute station allowance) limits them. Results
  are ranked by time on the rails rather than by score, each carrying `railHours`, `railVia` and
  `doorToDoorHours` in `structuredContent` (Berlin to Basel 7.3 h direct; Berlin to Interlaken
  10.1 h via Basel; Tokyo to Hiroshima 3.8 h). The text names each route and both times, and every
  layout shows the rail line on the card. A city with no rail links, or none within the limit, is
  an empty list with a note — never a tool error.
- CLI: `tripcanvas-mcp plan ...` plans a trip in the terminal with the same engine and dataset
  (no chat client needed), prints the Markdown itinerary (or `--json`), and `--ics <file>` writes
  the calendar as an iCalendar file — one all-day VEVENT per day, dated from `--start-date`, CRLF
  line endings, 75-octet folding, RFC 5545 TEXT escaping, fixed DTSTAMP — or prints it to stdout
  with `--ics -`. `--csv <file>` also writes the trip as a CSV spreadsheet — a header row and one
  row per stop, RFC 4180 quoting, CRLF, no start date needed — or prints it to stdout with
  `--csv -`. `--html <file>` also writes a printable page — one self-contained HTML file, no
  scripts and no external resources, CSS inline with a light print stylesheet, every string
  HTML-escaped, the title and dates, the totals, per person and travel hours, the cost summary,
  one section per day with the city, sights, times, categories and notes and the journey between
  cities, and the same train-times and data-quality notes as the text output; now the same bytes
  `export_trip` returns for `format: "html"`; deterministic and no start date required — or prints
  it to stdout with `--html -`. Flags for destinations,
  days, start date, travelers, style, budget, pace, interests, travel mode and month;
  `plan --help`. `--share` prints a share link instead of the itinerary
  (`https://tripcanvas-30u.pages.dev/view.html#t=<token>`, or `--base <url>`), and
  `--from-share <token>` plans the trip a link carries with no other flags. The token is the
  request — resolved city ids and days, dates, travelers, budget, interests, travel mode — as one
  version byte, compact JSON and a CRC-32 in base64url (`share.ts`): no account, no stored copy,
  the same request always the same token. Versions, checksums, size and every field are checked on
  the way back, and a link someone typed or cut short returns an error instead of throwing. Exit
  status: 0 when the plan was printed (or the link made), 1 when a file could not be written, 2 for
  a bad option or a trip that cannot be planned. `--ics -` needs `--start-date` exactly as
  `--ics <file>` does (it used to print an empty VCALENDAR and exit 0). A value flag followed by
  another option (`--ics --share`, `--days --json`, `--from-share --json`) is a missing value and
  names the option instead of taking it as the value (which wrote a file named `--share`); `--json`
  beside `--ics -`, `--csv -` or `--html -` is refused rather than silently ignored; `--budget`
  accepts plain dollars only (`0x10` and `1e3` are refused). `plan --help` documents `-d` and the
  exit codes.
- Prompts: `plan-a-trip`, `where-to-go`.
- Transports: stdio and stateless Streamable HTTP with a Host header allow-list. `GET` and `DELETE`
  on `/mcp` answer 405 (they answered 404, and the MCP SDK client reported "Failed to open SSE
  stream: Not Found" on every connection).
- Destinations and interests are accepted as lists or as free text ("Tokyo, Kyoto and Osaka").
- Country names and common forms ("USA", "UK", "two weeks in Italy") resolve to the best-covered
  city, and everyday interest words ("beaches", "night life", "kids") map onto the dataset's tags.
  An interest that matches nothing is reported instead of being dropped silently.
- A country given on its own with days to spare becomes a tour of its cities ("Italy" for 14 days
  plans Rome, Florence and Venice); beside one of its own cities it adds a different one.
- Typos are read (swapped letters included) without turning other places into covered cities:
  "Dublin", "Zurich", "Sofia" and "Naples, Italy" are reported as not covered, with suggestions.
- A very long destination string is turned down in milliseconds: the typo check compared it
  letter by letter with every city name, so one 90 kB request held the server for 5.6 s (now 12 ms;
  same results on 20 000 sample queries). Name lookup also keeps each city's normalised names and
  uses three rolling rows for the typo distance, which halves planning time (max trip 0.79–0.92 →
  0.33–0.44 ms, 8 cities 0.61–0.67 → 0.33–0.39 ms).
- HTTP: a malformed or oversized body gets a JSON-RPC error (`-32700` parse error, 400; `-32600`,
  413) instead of Express's HTML error page, which carried the stack and local file paths outside
  production. A port that is taken or invalid now stops the server with a message and a non-zero
  exit; a taken port printed "listening" and exited 0.
- Hostile input: "constructor" as a destination (or `get_destination` name) threw inside the
  resolver and the caller got "alias.split is not a function"; as an interest it was reported as
  `"function Object() { [native code] }"` ("__proto__" as `"[object Object]"`). Lookups now use own
  keys only, and any unexpected error is logged and answered with a fixed message instead of its
  text. Typed text quoted back in warnings and errors is cleaned and capped (no NUL or right-to-left
  override, 40 characters, five items and "N more"): 3000 unknown interests gave a 1.9 MB answer and
  now about 10 kB. At most 24 interests are read (the rest are named as left out), and unknown sight
  ids in `excludePois` are not echoed back in the trip's `request`.
- Exports: iCalendar text values turn a bare CR into `\n` and drop other control characters (a bare
  CR or NUL went out raw); in the Markdown export, typed text in the notes is escaped, so a typed
  link or HTML tag shows as text.
- Input size limits on every tool, published in the schemas (`maxLength` / `maxItems`): 200
  characters per city name, interest, sight id, date or `get_destination` name; 2 000 for
  `destinations` or `interests` written as text; at most 12 cities (unchanged), 40 interests and 200
  excluded sights. A call over a limit gets a tool error naming the field and the limit, for
  example `interests: at most 40 items`, over stdio and HTTP alike, and nothing of the input is
  echoed. The HTTP body cap is now stated (100 kB, as before; a request at every limit is about
  52 kB) and its 413 says "the limit is 100 kB". Pending owner review
  (`key_decisions/2026-12-12-optimize-calls.md`).
- Planning-engine hardening (round 39 QA): a city written with its country or region stays one
  city in free text and in lists — `"Tokyo, Japan"` plans Tokyo only (it used to add Kyoto),
  `"New York, USA"` plans New York only (it used to add San Francisco), `"Washington, D.C."` and
  `"Port of Spain, Trinidad and Tobago"` no longer fail on the comma, and `"Chicago, Illinois"`
  works; `resolveDestination` accepts a country code or alias after a city and a small typo
  (`"Barcelna, Spain"` is Barcelona). `optimize_order` no longer splits a list item on its comma
  and counts its 2-to-8 limit on different cities, so a repeated name does not make eight cities
  "too many". `fit_budget`'s `mid-drop-sights` option is offered only when leaving sights out
  costs less than the balanced plan (removing a planned sight can let a lower-ranked but pricier
  one take its place: 108 of 1,782 single-city fits used to offer an option that raised the
  total). Wrong-typed engine input (a bad `pace` or `style`, a null or non-string destination
  item, non-string interests, a numeric `startDate`) is a `PlanError` or ignored instead of a
  `TypeError`. `startDate` years 0-99 no longer silently become 1900-1999 (`0050-06-15` was
  planned as 1950-06-15), and a trip whose last day would pass 9999 is planned undated instead of
  returning a malformed `endDate` (`+010000-02`). `best_months` reads city text the same way.

### Planning

- Round trips: `plan_trip` (and `export_trip`, and `PlanInput`) take `returnToStart` (boolean,
  default false). On a trip of two or more cities the last leg travels from the final city back to
  the first with the same mode and alternatives; it is appended to `legs` flagged `return: true`,
  charged per person to the between-cities budget (total, per-person and the last city's share, in
  all three tiers), counted in the CO2 and distance totals, and attached to the last day as
  `returnTravel` (beside `travel`, so a one-day last city keeps its arrival). The text summary
  shows `[return train to Tokyo from Kyoto, about 2.7 h]` on the last day, and Markdown, HTML,
  iCalendar and KML add a `Return: ...` line; GPX and GeoJSON have no day descriptions and are
  unchanged. A single-city trip has nothing to return from and says so in the notes. The view does
  not draw the return leg but echoes `returnToStart`, so a re-plan keeps it. With the flag absent
  the output is byte-identical to before (only the tool schemas and the `plan_trip` description
  moved in the live-off snapshot).

- Must-see sights: `plan_trip` (and `export_trip`, and `PlanInput`) take `mustSee`, up to 12 sight
  names or ids (`["Colosseum", "rome-colosseum"]`). They resolve through a new `resolveSight` in
  `search.ts`, matching like city names: accents and punctuation ignored, small typos tolerated
  (adjacent swaps count once), parts of a combined name (`"Colosseum"` for `"Colosseum and Roman
  Forum"`), and the cities already in the trip winning ties. Every must-see is scheduled in its
  city and flagged `mustSee: true` on its stop; one the usual pick would leave out is placed on a
  suitable day, and ordinary stops are trimmed if the day would otherwise run past midnight. A
  sight in a city the request did not name adds that city at the end of the trip with a warning,
  and gets at least a day; one that cannot fit even on a day of its own (a late arrival into a
  one-day stay, or two full-day sights on one day) adds a day in its city and says so. Closing
  days are respected: a must-see closed on its first day moves to
  an open day, and one closed on the only available day stays in with a `(must-see)` note. An
  unknown sight is a `PlanError` naming the text (with suggestions), never dropped. The schema
  refuses more than 12 items or non-strings; the engine reads the first 12 and warns. The text
  summary adds `Must-see: <name> (Day N, City)` and lists them all, `structuredContent` flags the
  stops, the three layouts show a `Must-see` chip, Markdown/HTML exports mark the stop, and the
  echoed `request.mustSee` carries the resolved ids so a re-plan keeps them. With no `mustSee` the
  output is byte-identical to before (only the tool schemas and the `plan_trip` description moved
  in the live-off snapshot).

- Avoided sights and cities: `plan_trip` (and `export_trip`, and `PlanInput`) take `avoid`, up to 24
  sight names or ids and/or city names (`["Colosseum", "Porto"]`). Each item is read as a sight
  (`resolveSight`, like `mustSee`: accents, small typos and combined names; exact hits beat looser
  ones) or as a city (`resolveDestination`; a country name is not a city). An avoided sight never
  appears in any day; an avoided city is left out of the trip and the notes say so; a city whose
  every sight was avoided is dropped too and said so. Unknown text is a `PlanError` naming every
  unmatched item (with suggestions), and a sight that is both `mustSee` and `avoid` — or a
  must-see in an avoided city — is a `PlanError` naming it. The schema refuses non-strings and more
  than 24 items; the engine reads the first 24 and warns. The text summary adds `Left out: ...`,
  `structuredContent` carries `avoid` (resolved ids) and `leftOut` (`cities` with reason `avoided`
  or `no-sights`, `sights` with city), the echoed `request.avoid` keeps them for a re-plan, and
  Markdown/HTML exports list what was left out in the notes. With no `avoid` the output is
  byte-identical to before (only the tool schemas and the `plan_trip` description moved in the
  live-off snapshot).

- Party size for the budget: `plan_trip` (and `export_trip`, and the planner's `PlanInput`) take
  `travellers`, a whole number from 1 to 6 — the party the three tiers are priced for. The stay
  counts one room per two people (`ceil(travellers / 2)`, the rule the budget already used), food,
  local transport, activities and the journeys between cities are per person, and every tier and
  `budget.total` is the total for the group; `budget.perPerson` and `budget.perPersonPerDay` split
  it back, and each layout's budget card now names the party (`$1,029 per person · party of 2 ·
  $171 per person per day`). The schema refuses 0, 7 and fractions; the engine, used as a library,
  clamps to 1-6 and says so in a warning, like days. `travelers` is the older spelling of the same
  argument and still takes 1 to 12; `travellers` wins when both are given, with a warning. With
  neither, the numbers are exactly as before: the live-off snapshot and every budget golden are
  byte-identical, and only the tool schemas moved.

- Reorder days and stops: `plan_trip` (and `export_trip`) take `order`, the traveller's own
  sequence of days and stops per city (`[{ city, days: [[sight ids]] }]`, at most 24 ids a day and
  200 in all). The engine keeps it, re-times every day, keeps the journey on the city's first day,
  warns about closing days instead of swapping, drops listed sights the plan no longer has, adds
  planned ones the order does not list to their day, resets a city whose number of days changed
  (with a warning), and echoes the order it applied in `request.order` so later re-plans keep it.

- A city can take the whole trip (up to 60 days). A city's own days were capped at 30, so a trip
  with a longer stay (60 days in Tokyo, 31 in Rome) planned fine but could not be re-planned or
  exported from the view: the request it echoed was refused (`destinations.0.days: Too big`).
- A budget under 50 cents counts as $1: it was rounded to 0, which the echoed request could not
  send again.
- Route ordering (first stop fixed, nearest neighbour plus 2-opt) and day allocation by ideal stay.
- Days grouped by distance; evening sights attached one per day; day trips kept apart from city days
  and timed from arrival, with a note saying when to leave.
- Fixed start times (sunrise treks, night shows) and closing days: with a start date, days are
  reordered and single sights moved off the days they are closed.
- Three budget tiers with a per-city split; the best tier that fits a budget is chosen and suggested.

- `travelMode: "train"` takes the train on every leg that has a rail option (most of Europe, Japan,
  Korea, China); each leg then carries the flight as an alternative, with its time, price and CO2.
  A train needs both cities on one rail network (Europe including Great Britain, Japan, Korea,
  China, Taiwan), so there are no trains across seas such as Seoul to Tokyo. A leg with no rail
  link flies, with a warning that says so.
- Train times come from a graph of direct services with approximate timetable durations, plus
  45 minutes per change and half an hour to and from the stations, instead of the straight line.
  A trip that changes trains says where (`via` on the leg, and in the text and both exports).
  Edinburgh to Amsterdam was a 4.4 h train; it is now about 9.7 h via London and flies by default.
  A train leads when it takes 7 h or less door to door and is offered as the alternative up to 12 h.
  Train fares and CO2 follow the route's length.
  Each duration is the fastest regular direct service as a published source states it: on
  2026-12-21 all 59 links were compared with Wikivoyage (English, then other languages for the gaps) and Wikipedia (55 matched within 15 minutes
  or 10%, 4 corrected: Seoul-Busan 2.3 h, Madrid-Seville 2.3 h, Munich-Venice 9 h so that trip
  now changes at Verona, Verona-Rome 3.4 h; the last four links were found on Seat61's 2027
  timetables, and Madrid-Lisbon is a rail trip with changes via Badajoz, not a through train). The record, with each URL, page
  revision and quote, is `data/sources/2026-12-21-rail.json`, and a test holds the graph to it
  (see `data/SCHEMA.md`, "Rail timetable").
- Every tool result labels what is unverified: its text ends with "2831 of 2843 sights and 145 of
  145 train connections are checked against a published source; the rest are unverified
  estimates", the Markdown export ends with the same note, and `structuredContent.dataQuality`
  carries `estimates`, `verifiedSights`, `totalSights`, `railLinksVerified`, `railLinksTotal` and
  `railTimesVerified`. A trip result (`plan_trip`, `export_trip`) also carries `trainTimes:
  { total, verified }` and sets `railTimesVerified` to true only when it quotes train times and
  every one comes from sourced links (false otherwise, as it always was before); its text and the
  Markdown export add a line naming the legs whose train time is an estimate. Tests keep the
  numbers in step with `data/verification/` and the rail record.
- A train route reads the same both ways: the same time, length and changes (reversed). Times were
  summed in fractional hours, so half-tenths could round down, in one direction (Edinburgh to Rome
  19.3 h, back 19.4 h) or both (London to Barcelona); and Berlin to Budapest, which ties via Munich
  or Prague, showed different changes each way. Routes are now summed in whole minutes and searched
  once per pair: 40 of 562 station-to-station routes read 0.1 h more (London to Barcelona 10.1 → 10.2 h
  door to door) and one changes its "via". No leg switches between train and flight.
- In train mode, arrival days are timed by the train rather than by the flight it replaced, and a
  train that gets in after a full working day leaves only the evening.
- A stop never starts before the previous one ends or before the day starts. A stop that cannot
  finish by 23:55 is left out, with a warning naming it, and is not charged.
- When the engine is used as a library, `NaN` for days, travelers or a city's days counts as not
  given, instead of producing `NaN` totals and a "$NaN" budget.

### View

- Pin a stop as a must-see right in the view (round 48): every stop now ends with a shared pair
  of controls (`stopButtons()` in `frontend/src/ui/mustsee.ts`): a 44 by 44 px star toggle
  (`button.pin`, `aria-label="Must-see: <sight>"`, `aria-pressed`, `☆` / `★`) beside the Remove
  button, in a `.stopctl` column in all three layouts. Pressing it re-plans through the server
  with the sight's id added to `plan_trip`'s `mustSee` (up to 12, the planner's limit: at the cap
  an unpinned stop's toggle is disabled with `title="Up to 12 must-see sights"`); pressing it
  again takes the sight out. The server guarantees the sight a day, keeps it when the day fills
  and flags its stop `mustSee: true`, which is the existing `Must-see` chip (`span.chip.must`),
  so pinning an ordinary stop shows the chip at once. The view keeps no pin state: a stop is
  pinned when the plan flags it or the echoed `request.mustSee` lists it (by id or, from an older
  echo or share link, by name). Removing a pinned stop also unpins it in the same patch
  (`removePatch`), because the planner lets a must-see win over `excludePois` and the stop would
  come back otherwise. `#move-status` announces the result once the new plan lands ("Pinned
  <sight> as a must-see; it is on day 2 at 09:00.", "… it moved to …", "… but it no longer fits
  in the plan; see the notes.", "Unpinned <sight>; it is no longer a must-see.", "… and left the
  plan.", "Left out of the plan: <sights>." when the re-plan dropped other stops), and
  `ui/update-model-context` tells the model what was pinned and the new `request.mustSee` to pass
  back to `plan_trip`. The toggle's class and accessible name do not change with its state, so
  focus stays on it after the re-render (Enter or Space, in every layout); a call made while
  another is in flight waits and re-reads the toggle on the plan that lands. A refused call says
  what to ask instead ("pin Gion as a must-see", "unpin Gion as a must-see"; removing a pinned
  stop still says "re-plan without Gion"). `.pin` and `.stopctl` are shared base components
  (`frontend/src/style.css`: 44 px target, secondary-text token at full opacity, accent when
  pressed, forced-colour `Highlight` pair). `readModel` now bounds the echoed
  `request.mustSee` to 12 entries. Tests: new `frontend/test/pin.test.mjs` (16), one more in
  `view-qa.test.mjs` (44), and new assertions in `refused.test.mjs` and
  `hostile-model.test.mjs` (view suite 217 → 234); the `live-off` DOM snapshot refreshed for the
  new `.stopctl` group. e2e: a
  `must-see` step (pin, chip, announcement, model context, unpin) and Enter / Space pin and
  unpin in the keyboard flow of all three layouts; `layout-check.mjs` measures every `.pin` at
  44 px; the static web demo check (`scripts/web-demo-check.mjs`) pins and unpins through the
  in-page server, which now loads every data chunk when a request carries `mustSee` or `avoid`
  (the planner resolves sights across every city, and unloaded cities in the demo are stand-ins
  without ids, so a must-see request used to fail there with an internal error; found by the new
  pin step). `docs/UI.md`: "Pinning stops as must-see" and the contract updates.
- Adversarial QA of the view (round 45), seven fixes with failing-first tests: Classic no longer
  throws on a trip with no cities (an empty, zero-day itinerary left the panel blank); `readModel`
  now names a bad `startDate` / `endDate` / `days[].date` (must be a real `YYYY-MM-DD` day) and a
  weather month outside 1-12, instead of letting `fmtDate` / `monthName` throw RangeError in every
  layout; the per-city `+ day` stepper is disabled when the city has 60 days or the trip already
  totals 60 (it used to ask the server for a 61st day, which it refuses); Timeline's switch
  buttons keep their width (`flex: none`), so long price labels scroll inside the pill instead of
  shrinking and overlapping at 320 px (a 60-day luxury trip for 12 travellers); the view follows
  the host's `hostContext.displayMode` (a host that opens the view full screen, or leaves full
  screen on its own, no longer leaves a stale "Exit full screen" button and `.fs` layout); and a
  re-render during an in-flight call (a layout switch by keyboard, a full-screen toggle) keeps
  `aria-busy` until the call lands. e2e: host-driven `setContext({ displayMode })` step and an
  `aria-busy`-across-layout-switch step. `docs/UI.md`: host context and full screen, the day
  stepper contract, gate dates/months and the QA guards. Tests: view-qa 43, hostile-model 11,
  long-stay 6 (view suite 210 → 217).
- QA of the view for keyboard and assistive-technology use with the round-39 tools (round 40):
  a `compare_trips` result is now announced once in the `#result-status` live region as "Trip
  comparison of <A> (A) and <B> (B). <first headline difference>" (it arrives from the host with
  no control focused, so before this the replaced view was silent); the comparison's
  `ul.cmp-climate` list is labelled "First-city climate"; the round-39 text-only tools
  (`rail_options`, `walking_tour`, `split_costs`, `phrasebook`, `compare_destinations`) have no
  view and their results are turned away by `readModel` with nothing announced. QA found no
  other defect: there are no dialogs in the view (Escape only cancels a reorder drag), themes draw
  no live region of their own (the shell owns five `role="status"` regions), and axe reports 0
  violations across every preview page in all three layouts, light and dark. New tests in
  `frontend/test/view-qa.test.mjs` (10 more, 40 total): the comparison announcement, the round-39
  results ignored, Tab order in every layout (picker and one stop per switch group first, closed
  Compact days out of the order until opened, a comparison's only stop is the picker), no dialog
  or theme live region in any view, the five shell live regions, and the globe / focused-heading
  focus rings.
- QA hardening of the view across all three layouts (round 39): the remove `×` button on a stop
  now keeps the secondary-text token at full opacity (`--fg2`, 5.3:1 light and 6.8:1 dark) instead
  of 50–60% opacity (2.1–2.4:1); long unbroken destination, sight and hostile names wrap inside
  their column (`overflow-wrap: anywhere` on `.panel`, inherited by every layout); Classic's
  budget/pace/travel switch pill scrolls inside itself on a narrow frame when five-figure prices
  exceed the width (as Timeline's and Compact's already did) and its buttons no longer wrap their
  labels; focus rings on the switch pill and on the scrolling city-strip chips draw inside the
  control (`outline-offset: -2px`; the checked option takes the ink colour) so the scroller cannot
  clip them; Compact's day and Interests `<summary>` disclosures are 44 px touch targets on phones
  like its buttons; disclosure summaries get the shared accent focus ring; Classic's cost bar is
  `aria-hidden` like the other layouts (the legend repeats its figures); the busy dim and toast
  fade are `transition: none` under `prefers-reduced-motion: reduce` like the skeleton pulse; and
  Explore and Suggest results announce themselves in a new polite live region `#result-status`
  (`resultSummary()` in `ui/announce.ts`: the matches line, or the suggested destination names, or
  the no-match note), because a filter re-query returns focus to the filter. New
  `frontend/test/view-qa.test.mjs` (30 tests) renders every layout with a 20-day six-city trip
  over the dataset's longest names and with the empty Explore and Suggest results, checks
  accessible names, roles, heading order, the reorder movers and the stylesheet guards
  (wrapping, scrolling pills, `×` contrast, forced colours, reduced motion, focus rings).
- `compare_trips` results render as a side-by-side comparison table in every layout: `h1` "Trip
  comparison", the A-minus-B note and the layout picker, then `table.cmp-table` with a row per
  figure — trip titles, cities, days, sights, inter-city travel hours (with the leg summary),
  total and per-person cost for the budget, mid and luxury tiers, first-city best months and the
  must-see sights requested — showing Trip A, Trip B and the signed difference (A minus B). The
  differences are highlighted: a non-zero difference cell is marked `.cmp-different` and a tie
  `.cmp-same`, and the cheaper side of each price row carries `.cmp-lower` and a **Lower** tag in
  words. Under the table the headline differences (`ul.cmp-verdicts`, the same wording as the
  plain-text table) and the first cities' climate notes. `ui/compare.ts` holds the rows, the
  headline, the formatters and the shared table/verdict builders; `readModel` gates the comparison
  shape (`kind: 'comparison'`, both sides, the differences; `mustSee` optional so an older result
  still renders, reading `None requested`). A malformed comparison is named and not rendered, and
  the table on screen stays. The demo page gains a `#compare` button ("Compare two trips": the
  form's trip against the same cities two days fewer on the budget tier), the in-page server loads
  both sides' data chunks, and `npm run web:check` exercises the table, the highlighted
  differences and a malformed comparison ignored.
- A **Printable page (.html)** export button beside the other export buttons in every layout: it
  downloads the same self-contained page `export_trip` returns for `format: "html"`, for paper or
  PDF. The export buttons now number seven (`Calendar (.ics)`, `Markdown`, `Spreadsheet (.csv)`,
  `Printable page (.html)`, `Map (.kml)`, `Route (.gpx)`, `GeoJSON`).
- `suggest_trip` results render as destination cards in every layout, reusing the explore-card
  pattern: `h1` "Where to go in <Month>", the query line, any notes, and one card per destination
  (`id="s-<id>"`, pinned on the globe and turning it on hover and keyboard focus) with the name and
  country, an estimated-cost chip, a Within budget / Over budget chip when a budget was given, the
  reason, the top sights and a **Plan this trip** button. The button calls `plan_trip` for that
  destination with the suggest call's days, travellers, month, interests and budget at the mid
  tier (`ui/suggest.ts`: `suggestPlanArgs`, `suggestSubtitle`); the model context updates when the
  trip lands, and a refused call says so in words ("plan 7 days in Lima") like the explore
  buttons. `readModel` gates the suggest shape (a malformed payload is named and not rendered; at
  most 5 destinations, 3 sights and 2 cities). The demo page gains a "Suggest a trip" button, and
  `npm run web:check` exercises the cards, the plan button and a refusal.
- A share link opens the trip it carries: on load the view reads `#t=<token>` from its own address
  and plans that trip with `plan_trip` instead of waiting for the model (`ui/share.ts`, the server's
  `share.ts` codec, so a link written by the CLI is read by the page). A damaged, cut-short or
  unknown-version link is ignored — the starter trip renders as usual, with no error and no console
  noise. Opened as the view file on its own, where nothing can plan, it hands the token to the demo
  page beside it.
- The budget card names the party it divides between: `$1,029 per person · party of 2 · $171 per
  person per day` in Classic and Timeline, and `$1,029 per person · party of 2` on Compact's one
  line. One traveller needs no label (per person and total are the same). The group total, the
  split and the tier buttons are unchanged otherwise.
- Must-see stops: a stop flagged `mustSee` by the server shows a `Must-see` chip after its price
  in Classic, Timeline and Compact; ordinary stops are unchanged, and the DOM gate accepts the
  optional flag.
- A "Live" card in every layout, only when a trip carries live values from the server: the weather
  per city and the budget in other currencies, with the credit and fetch time. Without them every
  layout's DOM is byte-identical to before (snapshot test). The view still requests nothing.
- Reorder days and stops, behind a switch that is off by default (`?reorder=on`, the
  `tripcanvas-ui-reorder` meta tag or `window.TRIPCANVAS_UI_REORDER`; the test host, `npm run demo`
  and the web demo pass their page's `?reorder=` to the view). In every layout: Earlier / Later
  buttons (44 px; Enter, Space, Alt+Up / Alt+Down) and a drag grip for mouse, pen and touch on each
  stop and day; each move re-plans through `plan_trip` with `order`, a live region says where the
  item landed and at what time, focus follows it, and `ui/update-model-context` tells the model what
  moved. With the switch off nothing is drawn.

- The day steppers move one day on any stay; on a city over 30 days "One day fewer" asked for 30.
- The globe follows the system light / dark setting when the host gives no theme (it kept the old
  colours), and switching reduced motion on while the route marches brings it to rest (it often
  froze mid-march: Chrome drops the change event for a media query the page has just read).
- Malformed tool results are turned away with a toast and the current view stays: a missing field
  or a null day threw inside every layout (the placeholder kept spinning), a string amount printed
  "$NaN", and nothing bounded how many cards a result could ask for.
- Canvas globe with auto-zoom, label placement, keyboard control and reduced-motion support.
- Itinerary with tier and pace switches, add or drop a day per city, remove and restore stops,
  city strip, per-day cost and walking distance, weather and season per city.
- A "By train" switch next to the pace one; the other mode stays visible on each arrival day.
- Every layout says where a train changes, in words: "Train from Edinburgh via London · 9.7 h",
  and "or Train via London · 9.7 h" when the train is the alternative; Compact's one-line day
  digest names it too. The journey text comes from one place, `ThemeActions.describeLeg`, so
  layouts no longer build it themselves; a leg without changes reads exactly as before.
- Explore view with month, region, travel style and interest filters, and planning straight from a card.
- Export buttons, full screen, light and dark themes, print styles.
- Switchable layouts: Classic (the sidebar itinerary), Timeline (a reading-first vertical
  timeline) and Compact (one line per day with the full day on demand, for small inline frames),
  chosen from the Layout picker and remembered per browser. `?theme=` overrides a
  remembered choice; a host `<meta>` tag or `window.TRIPCANVAS_UI_THEME` sets the default for a
  visitor who has not picked yet. Each layout's CSS is scoped to its `data-theme-id` and inherits
  nothing from another layout; only tokens and page chrome are shared.
  See [docs/UI.md](docs/UI.md).
- In a frame 480 px wide or less, a visitor with no saved or host-set layout gets Timeline.
  Hosts can change or turn off the rule with `<meta name="tripcanvas-ui-narrow">` or
  `window.TRIPCANVAS_UI_NARROW`.
- An itinerary outline shows before the first result, and names the trip once the tool input arrives.
- Keyboard focus returns to the control that was used after each re-plan.
- The tier, pace, travel-mode and travel-style switches are radio groups: one Tab stop each, arrow
  keys move and select, Home and End jump to the ends. A re-plan that fails puts the switch back.
- Focus lands on a sensible control after removing a stop, Undo, the full-screen toggle, the city
  strip and planning from an explore card, in all three layouts.
- The over-budget badge uses new `--bad` / `--bad-ink` tokens and meets WCAG AA in every layout
  and theme (dark mode was 4.18:1); its light-mode colour changes slightly.
- A second change made while a re-plan or re-query is in flight (two quick arrow presses in a
  switch, a second filter) waits and runs when the first lands, instead of being dropped; only the
  newest waits, and a waiting re-plan applies to the plan on screen at that moment.
- Keyboard focus on an explore card turns the globe to its city, as hovering does, in every layout.
- The globe: N and P step through the cities (turning to each, ringing its pin, scrolling to its
  card and naming it for screen readers) with focus kept on the globe; a click picks the pin where
  it is drawn, so cities drawn apart (Kyoto and Osaka) no longer pick the wrong one or nothing; keys
  with Ctrl, Alt or Meta are left to the browser (page zoom and back were swallowed); a jump from
  the globe or the city strip opens Compact's folded day.
- Reduced motion: the globe jumps to a new trip instead of easing to it for about a second, and
  follows the setting if it changes while the view is open.
- The globe draws only when something changed, and keeps the land on an offscreen layer while only
  the route moves: a settled view costs 5–18 ms of main-thread time per second instead of about
  120 (12-city trip, 18 vs 122 ms/s). Label halos have round joins, which removes the white spikes
  beside some city names (the M of Madrid).
- The globe asks for animation frames only while something moves (a settled Explore view or any
  view under reduced motion now costs about 0.1 ms of main-thread time per second instead of 6),
  stops while scrolled out of view or in a hidden tab, and draws its slow motions (a settled
  trip's marching route, the idle spin while waiting for the first result) about 30 times a second
  at a speed set by the clock rather than the display's refresh rate (12-city trip 22 → 12 ms/s;
  waiting spin 121 → 64 ms/s).
- A right press on the globe no longer starts a drag. On macOS the context menu takes the release,
  so the globe followed the bare mouse and ignored new trips and explore cards until the next
  click; a drag whose release went elsewhere now ends at the next move with no button down.
- The view is 347 kB (102 kB gzipped) instead of 386 kB: the land outline ships as packed text and
  is unpacked losslessly at start-up (identical globe pixels), and parts of the MCP client package
  the view never uses (its `Client`, OAuth and schema-validator modules) are left out. Dates,
  months and prices reuse their formatters, so re-rendering a 40-day trip takes about a fifth less
  time.
- Forced colours (Windows High Contrast): the chosen tier, pace and travel mode, and pressed filter
  chips, use the system highlight. The mode drops the accent fill, so the chosen button looked like
  the others in all three layouts.

### Data

- 202 cities and 2843 points of interest, with closing days where well known (86 and 1139 until
  2026-12-21; 66 and 888 before that).
- 20 cities added on 2026-12-21 so common multi-city routes can be planned: Ljubljana, Zagreb,
  Split, Kotor, Sarajevo, Belgrade (the Balkans, with Dubrovnik); Stockholm, Oslo, Helsinki,
  Tallinn (with Copenhagen); Berlin and Krakow; Lima, La Paz, Quito, Santiago (with Cusco); Hue and
  Hoi An (Hanoi to Ho Chi Minh City); Casablanca and Rabat (with Marrakech and Fez). Coordinates
  from Wikipedia / Wikidata, climate from Open-Meteo's ERA5 archive (2015-2024), daily costs from
  an anchor city scaled by the World Bank price level, sight prices and closing days from
  Wikivoyage listings where found (otherwise marked estimates); every source is listed per city
  and per sight in `data/sources/2026-12-21-new-cities.json`. 243 of their 251 sights are verified
  by the Wikipedia/Wikidata and OpenStreetMap passes (3 moved by reviewed corrections); the other 8
  are logged unconfirmed with the reason. Norway and Slovenia join the European rail network
  (Copenhagen-Stockholm-Oslo, Ljubljana-Munich / Vienna / Budapest, times from Wikivoyage, still
  unverified estimates), and Berlin is now a destination. Four older sights were verified through
  reviewed aliases on the same day (1073 of 1139 verified, 94%). Later that day a reviewed
  OpenStreetMap pass with local names (Nominatim, bounded to the city) settled 45 of the 66 left:
  42 confirmed and 3 moved (Nanjing Road, which carried the GCJ-02 shift; Groot Constantia, to the
  manor house and cellar; Onsen Hot Pools, to the operator's address): 1118 of 1139 (98%).
- Verification logs in `data/verification/`; run `npm run verification` for current coverage.
  As of 2026-12-15, 826 of 888 sights (93%) are checked against an outside source and 20 were
  corrected, including a GCJ-02 datum fix across Shanghai and Beijing (points roughly 500 m east
  of their WGS-84 position). Coordinates are WGS-84; see `data/SCHEMA.md`.
- An independent audit of that pass (`reviews/2026-12-15-data-verification-audit.md`) found 12
  confirmations against the wrong page, a larger place or a coarse point; they are unconfirmed
  again (798 -> 786), and the matcher no longer makes those mistakes.
- OpenStreetMap is a second source (`scripts/verify-osm.mjs`, Nominatim at one request a second,
  cached; rules in `scripts/verify/osm-match.mjs`, tested offline on recorded responses). It
  confirmed 41 of the 102 sights Wikipedia did not settle, citing the OSM object and the date
  (786 -> 827); it never moves a sight. Records citing OSM credit OpenStreetMap contributors (ODbL).
- A consistency re-check of the 485 sights verified before 2026-12-15 found 116 the Wikipedia
  matcher could not confirm; each was looked up by hand (Wikipedia, Wikidata, OSM). 114 are
  supported, one was re-sourced (Brickfields: the cited article's point is 10.8 km off) and one was
  downgraded (Groot Constantia: two agreeing sources put the estate 700 m away), 827 -> 826.
  See `logs/2026-12-15-osm-recheck.md`.
- `scripts/verify-wikidata.mjs` checks the remaining sights against Wikipedia and Wikidata (cached,
  rate-limited requests; matching rules in `scripts/verify/match.mjs`, tested offline on recorded
  evidence). It writes "confirmed" only with a source URL and a retrieval date, and moves a sight
  only when a person has listed it in `scripts/verify/corrections.json`.
- The data validator rejects a fixed start time whose duration runs past midnight.

### Tooling

- Round 48 workflow coverage extended in the browser checks (round 49):
  - `scripts/preview.mjs` adds a `pinned` preview sample (the 8-day Japan trip with two stops
    pinned as must-see: pressed `.pin` toggles and two `Must-see` chips); `layout-check.mjs` and
    `a11y-check.mjs` walk it in every layout at 320/390/768/1100 px (and axe at 390 px, light and
    dark), and the forced-colours pass compares a pressed star's fill with an unpressed one
    (`Highlight` / `HighlightText`).
  - `scripts/e2e-host.mjs` has a 390 px phone section with touch in every layout: `.pin` targets
    are 44 px, a tap pins and unpins (pressed state, chip, `#move-status` with `role="status"`,
    model context naming the sight and `request.mustSee`) with no horizontal overflow before or
    after the chip, and Enter / Space pin and unpin with focus kept on the toggle. It also runs
    `export_trip` json → `import_trip` through the host (the reopened trip renders with its
    Must-see chip) and checks that a damaged file is an error result that leaves the trip on
    screen. The held-call `aria-busy` step now holds the call for 1500 ms instead of 400 ms
    (a layout switch took longer than 400 ms under load and the step timed out).
  - `scripts/web-demo-check.mjs`: the must-see click step scrolls first, lets both documents
    draw and retries when the click is routed to the host page's `<iframe>` element (the
    cross-origin scroll race the reorder step already documents; it timed out on one of two
    baseline runs on this machine); the phone section pins and unpins with the keyboard at 390 px (44 px,
    no overflow, focus kept, live region); and the `import_trip` step now goes through
    `window.host.show` as a model's call would: a damaged file is toasted and leaves the starter
    trip up, then the exported file reopens, the view renders the 3-day itinerary and the globe
    with the Must-see chip, and the model panel shows the `Imported TripCanvas trip file …`
    line — still with no outside requests, no CSP violations and no page errors.
- `mcp-app-check --output` refuses a symbolic link (or anything that is not a regular file) at the
  report path, which `writeFileSync` would follow (round 49; `writeOutputFile` in
  `scripts/app-check.mjs`, one script test).
- The static web demo reopens saved trips (round 48 hardening QA): `scripts/web-demo-check.mjs`
  gained an `import_trip` step — on a fresh page, export a Tokyo trip with a must-see, reopen it,
  compare the reopened trip with `plan_trip`'s `structuredContent` and the request and summary
  with the file's, and check a malformed file is refused — and found a demo-only bug of the same
  class as round 48's `mustSee`/`avoid` fix: the in-page server preloaded chunks only for
  `plan_trip`/`export_trip`/`compare_trips` and requests with a top-level `mustSee` or `avoid`, so
  a trip file whose request carries a must-see made the planner resolve sights against unloaded
  stand-in cities and fail with a `TypeError` ("TripCanvas hit an internal error"). The step
  failed that way on the demo built before the fix (and passed when first placed on the main page,
  where earlier steps had loaded every chunk: the committed step opens its own page), and passes
  after it: `import_trip` now loads every chunk first (`scripts/web-demo/in-page-server.ts`, like
  `suggest_trip`), which also covers a trip file naming cities or sights no argument reveals. The
  server-side fixes and the new fuzz test are in the Server section.
- Round-47 merged-tree QA of `starter_itineraries`, the `starter-trip` prompt and `plan_gaps` (2026-12-28):
  no behaviour change and no new bug found; docs and STATUS only. README and
  `docs/APP_CHECK_FINDINGS.md`: the MCP App check line is now the round-47 run (30 of 30, 4 of 24 tools
  called, 5.3 s; the new tools have no view, so `scripts/app-check.calls.json` still names the four UI
  tools). STATUS: one Health table again (rounds 45-46 had left two copies of the Types to Visual
  regression rows) with the round-47 numbers. [Log](logs/2026-12-28-r47-trip-qa.md).
- Command-line hardening across the scripts (round 39, 2026-12-26): `scripts/validate-data.mjs`
  gains `--help`/`-h` (exit 0) and refuses an unknown option with exit 2 and the usage (it used to
  treat `--nope` as a file name and report `cannot parse JSON - ENOENT`); a file it cannot read
  (missing, a folder, no permission) is reported as `cannot read file` with exit 2, separate from
  invalid JSON (exit 1). `scripts/verification-status.mjs` gains `--help` and refuses unknown
  options with exit 2 (a mistyped `--stirct` used to run unstrict and exit 0), documents `--fix`
  and `--list` in its usage, and `--list` no longer crashes with a stack trace on a malformed or
  non-array log (it is reported like the other modes, and fails only with `--strict`).
  `scripts/quickstart-check.mjs` answers `--help`/`--list` and refuses an unknown option with
  exit 2 before it can start an install or build. `scripts/app-check.mjs` names the missing value
  for `--calls`, `--url` and `--output` instead of taking the next option as the value, and says
  when a `--calls` file is a folder, unreadable or not valid JSON. Tests in
  `scripts/test/data-cli.test.mjs` (12) and `scripts/test/app-check-output.test.mjs` (1); backend
  CLI tests in `backend/test/cli-plan.test.ts`. [Log](logs/2026-12-26-r39-trip-qa-cli.md).
- `--format sarif` for the MCP App check (round 18, 2026-12-21, the same change as the standalone
  mcp-app-check): the findings as SARIF 2.1.0 for GitHub code scanning (one rule per check with the
  fix as its help, one result per warning, failure or skip: `error` / `warning` / `note`, passes are
  not results; every result at line 1 of the nearest `package.json`, with stable
  `partialFingerprints`), same exit codes. New `--output <file>` (`.sarif`, `.xml`, `.json`, `.md`
  by extension), the Action's optional `sarif` input, and a README step with
  `github/codeql-action/upload-sarif` pinned to a full commit SHA. `scripts/app-check/sarif.mjs`;
  tests validate against the official OASIS schema.
- The MCP App check says how much of the App it covered (round 13, 2026-12-21, the same change as
  the standalone mcp-app-check): the totals line ends with the tool coverage, `— all 13 tools
  called` or `— 2 of 13 tools called, 11 not called (destructive: pass --allow-destructive or
  give them arguments in --calls)`, in text, the GitHub log and step summary and JUnit (a
  `coverage` property); `--json` adds `coverage` within version 1. A UI tool the model can call
  that was not called (destructive, no arguments given) is a `coverage` warning, so `--strict`
  fails on it; app-only tools and tools without a view are counted, not warned about. A `--calls`
  / `--call` entry for a tool the server does not list is a `calls-unknown-tool` warning that
  lists the server's tools (it used to be dropped without a word); an entry for a tool the check
  does not call is a `calls-unused` skip. TripCanvas's own run: `2 of 4 tools called, 2 not called
  (without a view: ...)`, still 0 warnings under `--strict`.
- Start a new MCP App with no clone (round 9, 2026-12-20):
  `npx -y github:baytechgenai-max/tripcanvas#<commit> create my-app` writes the fork skeleton (one
  tool with a view, stdio and HTTP, MCP tests, the AppBridge e2e, the check) into `my-app`; then
  `npm install`, `npm run build`, `npm test`, `npm run check:app`. The root `bin` is now
  `scripts/cli.mjs`, still the one bin `mcp-app-check` (so `npx` knows what to run): `create` writes
  the App, anything else is the check, as before. `prepare` also saves the dependency versions and
  the AppBridge host source (`scripts/skeleton/sources.json`, gitignored), which a git install does
  not pack. `npm run check:create` runs the whole path from the checked-out commit through a
  `git+file` URL with an empty npm cache; CI runs it on Linux on Node 20 and 22. The README's first
  screen offers the check, `create`, then TripCanvas. [Log](logs/2026-12-20-r9-create.md).
- The MCP App check runs with no clone and no npm package (round 7c, 2026-12-20):
  `npx -y github:baytechgenai-max/tripcanvas#<commit> --render -- <server command>`. The root
  package.json gains `bin` (`mcp-app-check`), `files` (only the check), `dependencies`
  (`@modelcontextprotocol/client`; `playwright-core` moved up from devDependencies) and `prepare`
  (bundles the AppBridge host into the gitignored `scripts/app-check/host.js`, which npm runs in
  its temporary clone). About 8 s from an empty npm cache, 36 MB installed. CI runs it from the
  checked-out commit (`npm run check:app:git`, a `git+file://` URL) on Linux with `--render`, and
  on macOS and Windows. [Log](logs/2026-12-20-r7c-check-npx.md).
- The check warns (`ui-legacy-key`) when a tool names its view only under the deprecated
  `_meta["ui/resourceUri"]` (ext-apps 2.2.0: "deprecated, for backward compatibility"), or under
  both keys with different values; both keys with one value, as `registerAppTool` writes them,
  get no line. `--format junit` (JUnit XML, as in the standalone 0.3.0).
- The MCP App check says why a server could not be checked (2026-12-20): the command was not found
  (`ENOENT`), or it started and exited before it answered (exit code or signal, the last 20 lines
  of its stderr, the command to run on its own); for `--url`, connection refused, a timeout or the
  HTTP status. It printed only "Could not connect: Connection closed". Still exit 2.
- A server that starts but never answers `initialize` (round 6e, 2026-12-20): after 5 s a line on
  stderr says the check is still waiting and when it gives up; the error comes at 30 s (was about
  63 s of silence: the SDK's 60 s request timeout, then waits for an exit that never came) and
  names the lines the server wrote to stdout that are not JSON-RPC, which the SDK skips without a
  word. `--connect-timeout <seconds>` changes the 30 s.
- `npm run check:app` and `check:app:package` build the server first when `backend/dist` is
  missing or older than its sources (`scripts/ensure-built.mjs`), so the README's run works right
  after `npm ci`; CI builds first, so nothing builds twice.
- Engine tests including a 500-case seeded fuzz test and an independent iCalendar parse.
- Smoke test over real MCP (stdio and HTTP), in-host end-to-end test in headless Chrome, browser demo,
  layout and accessibility checks, a check that the documented examples still match the server,
  benchmark, dataset report, Dockerfile and CI workflow.
- A test that fails when a layout's CSS is unscoped or reaches outside its panel, a render-equivalence
  check for CSS refactors (`scripts/ui-snapshot.mjs`) and an A/B view-timing script (`scripts/view-timing.mjs`).
- The npm package includes `LICENSE` (MIT, copyright TripCanvas contributors) and carries
  `repository`, `homepage` and `bugs` fields pointing at `github.com/baytechgenai-max/tripcanvas`,
  the interim home until the project's GitHub organization is named.
- The e2e test and the browser demo pick free ports, so parallel runs cannot collide.
- Tests fail when a colour pair misses AA or a theme stylesheet hard-codes a colour.
- Rail tests pin approximate timetable durations, keep every shipped rail city on the rail graph,
  and check every pair of rail cities for the default-mode and alternative rules. A graph test checks
  every link is positive, listed once and inside one network, every network is connected, and every
  route is symmetric.
- The preview, layout and accessibility checks include a train trip with changes (`rail`); the e2e
  test checks the "via" text in all three layouts, for the train taken and the train offered.
- The e2e test drives Explore with the keyboard in all three layouts, with requests held in flight,
  and the globe (pick, N / P, browser keys, reduced motion, card focus) on the standalone view; it
  can run against another build (`TRIPCANVAS_E2E_VIEW`) and saves `docs/screenshots/demo.png`. The
  layout check also saves a screenshot of each layout scrolled to a train change. The view timing
  script reports the globe's first frame and the settled view's main-thread cost.
- The layout and accessibility checks wait for fonts and a rendered frame instead of a fixed 1.2 s
  per page (the globe is not part of either check; screenshots still wait): 171 → 25 s and
  56 → 19 s, so the whole local gate runs in about a minute instead of 4.5 min. The e2e test also
  checks that a settled globe asks for no animation frames, and the view timing script reports a
  settled Explore view and a trip under reduced motion.
- The accessibility check also renders each layout in forced-colours mode and fails when a chosen
  switch is filled like the others. Smoke checks the HTTP error bodies and that a second server on
  a taken port exits 1.
- `scripts/ui-snapshot.mjs` rasterizes on the CPU: on the GPU path about 1 run in 8 failed on a few
  anti-aliased corner pixels with no change in the build (11 of 2880 captures; 0 of 3240 on the
  CPU). Records note the browser and raster path, the default is `record-2026-12-12-cpu.json`, and
  `--fixtures-from` re-baselines an old record's trip data under a new browser.
- The layout, accessibility and render-equivalence checks run their widths and colour schemes side
  by side in separate browser contexts and print the same report in the same order: 12.8–16.6 →
  5.5–6.0 s, 12.3–14.2 → 6.3–7.4 s and 14.9–15.4 → 7.8–8.3 s (alternating runs). The local gate
  with the snapshot compare takes about 43 s.
- The browser demo's "8 days in Japan" button plans 8 days (it planned the ideal 12).
- `.dockerignore` leaves out the browser-check output (`.ui-snapshot/`, `.preview-extremes/`) and
  project records, so the Docker build context is 1.5 MB instead of 98 MB.
