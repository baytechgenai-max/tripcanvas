# tripcanvas-mcp

Plan trips on a live globe inside your AI chat. A travel MCP App built on
[MCP Apps](https://github.com/modelcontextprotocol/ext-apps): twenty-five tools plan an itinerary,
explore destinations, look up a city, export to a calendar, a CSV spreadsheet, a printable HTML
page, a map or a portable JSON trip file that `import_trip` reopens exactly, compare two trips side by side, compare 2 to 4 destinations side by side, list day
trips by train, find a sight anywhere in the dataset, list the sights near a city, collect a
themed shortlist of sights across cities, list the rail routes between two cities, look up
traveller phrases for a destination's language, build a packing list from the trip's climate, rank
the best months to go, suggest where to go from a month and budget, fit a trip to a target budget,
check a planned trip for problems, find the gaps in a plan, find the best order to visit 2 to 8 cities, plan one day hour
by hour, build a walking tour of one city, break down a trip's budget, split a trip cost among
travellers and list ready-made starter itineraries to begin from, plus an interactive globe view for hosts that support MCP Apps (plan, explore, suggest
and compare results). So far the view has been tested in the official `AppBridge` in headless
Chrome, not yet in a real chat host.

No API keys, no network calls: everything plans from the curated dataset bundled in this package.

## Run

**Not on npm yet.** The `tripcanvas-mcp` name is not registered, so do not run
`npx tripcanvas-mcp` until the npm release. Until then, build from a checkout of the repository
and run the built file:

```bash
node /absolute/path/to/tripcanvas/backend/dist/index.js            # stdio, for desktop clients
node /absolute/path/to/tripcanvas/backend/dist/index.js --http     # Streamable HTTP on 127.0.0.1:3001/mcp
```

Plan a trip from the terminal, with no chat client, and write it as an iCalendar file, a CSV
spreadsheet or a printable HTML page, or get a link that reopens it in the view:

```bash
node /absolute/path/to/tripcanvas/backend/dist/index.js plan "Kyoto, Osaka" --days 5 --start-date 2027-04-12 --ics kyoto.ics
node /absolute/path/to/tripcanvas/backend/dist/index.js plan "Kyoto, Osaka" --days 5 --start-date 2027-04-12 --csv kyoto.csv
node /absolute/path/to/tripcanvas/backend/dist/index.js plan "Kyoto, Osaka" --days 5 --start-date 2027-04-12 --html kyoto.html
node /absolute/path/to/tripcanvas/backend/dist/index.js plan "Kyoto, Osaka" --days 5 --start-date 2027-04-12 --share
node /absolute/path/to/tripcanvas/backend/dist/index.js plan --from-share "https://tripcanvas-30u.pages.dev/view.html#t=..."
node /absolute/path/to/tripcanvas/backend/dist/index.js plan --help
```

It prints the Markdown itinerary to stdout and, with `--ics <file>`, writes one all-day VEVENT per
day (or prints the calendar to stdout with `--ics -`); a calendar needs `--start-date`. With
`--csv <file>` it writes the trip as a CSV spreadsheet (or prints it to stdout with `--csv -`): a
header row and one row per stop (day, date, city, country, start time, end time, sight id, sight
name, category, mustSee), RFC 4180 quoting for commas, quotes and line breaks, CRLF row endings,
and a blank date column without `--start-date`. With
`--html <file>` it also writes a self-contained printable page (or prints it to stdout with
`--html -`, the same bytes `export_trip` returns for `format: "html"`): no scripts, no external
resources, CSS inline with a print stylesheet, every string HTML-escaped, the title and dates,
totals, per person and travel hours, the cost breakdown, one section per day with its sights,
times, categories, notes and journey, plus the train-times and data-quality notes; it is
deterministic and needs no start date. `--json` prints
the whole trip as JSON. `--share` prints only the link, `https://tripcanvas-30u.pages.dev/view.html#t=<token>`
(`--base <url>` for another host): the token is the trip request in one versioned, checksummed
base64url string (`src/share.ts`), so no server or account is involved; `--from-share` takes a
token, its `#t=` fragment or the whole link and plans that trip with no other flags. Other flags:
`--destinations` (or `-d`), `--days`, `--travelers`, `--style`, `--budget`, `--pace`, `--interests`,
`--travel-mode`, `--month`. Exit status: 0 when the plan was printed (or the link made), 1 when a
file could not be written, 2 for a bad option or a trip that cannot be planned (the message says
why, then the usage). A value flag followed by another option (`--ics --share`) is a missing value,
`--json` cannot share stdout with `--ics -`, `--csv -` or `--html -`, and a calendar needs
`--start-date` whether it is written to a file or printed with `--ics -`.

Over HTTP the server is stateless: `POST /mcp` only (`GET` and `DELETE` answer 405, which MCP
clients take as "no server stream, no session").

Desktop client configuration:

```json
{
  "mcpServers": {
    "tripcanvas": { "command": "node", "args": ["/absolute/path/to/tripcanvas/backend/dist/index.js"] }
  }
}
```

After the npm release, `npx tripcanvas-mcp` (and `"command": "npx", "args": ["-y", "tripcanvas-mcp"]`)
will do the same without a checkout.

Flags: `--http`, `--port <n>`, `--host <address>`, `--help`; subcommands `setup` and `plan`. Environment: `PORT`, `HOST`,
`TRIPCANVAS_ALLOWED_HOSTS` (comma-separated Host allow-list), `TRIPCANVAS_DATA_DIR`,
`TRIPCANVAS_PHRASES_FILE`, `TRIPCANVAS_STARTERS_FILE`, `TRIPCANVAS_VIEW_HTML`.

## Tools

| Tool | What it does |
|---|---|
| `plan_trip` | Day-by-day itinerary with route, timings, opening-day awareness and a three-tier budget |
| `explore_destinations` | Rank cities by month, interests, region and daily cost; with `fromCity` and `maxHours`, the cities reachable by train from there, fastest first |
| `get_destination` | Details for one city: climate, costs, sights, tips |
| `export_trip` | Markdown, CSV (one row per stop), printable HTML page, iCalendar, KML, GPX or GeoJSON output, or a portable JSON trip file (`format: "json"`: format `tripcanvas-trip`, version 1, the `plan_trip` arguments, the resolved summary of days, cities and dates, and a deterministic sha256 checksum) |
| `import_trip` | Reopen a saved trip: takes the JSON trip file `export_trip` writes (`file`, text), checks it strictly (131072 UTF-8 bytes at most, at most 16 levels of nested lists and objects, known fields only, every value in range, checksum verified) and plans it again through the same engine as `plan_trip`, returning the same text and `structuredContent` plus `imported` (format, version, checksum, bytes, request, summary) |
| `compare_trips` | Two `plan_trip` requests side by side: cities, days, the three budget tiers (total and per person), inter-city travel (mode and hours), sights, the must-see sights requested and first-city best months and climate, with a text table of the differences (A minus B); the view draws it as a side-by-side table |
| `day_trips` | Day trips by train from one city within `maxHours` one way (default 2, at most 6), fastest first: one-way and round-trip hours, the change cities on the route and the top 5 sights of each city |
| `day_plan` | An hour-by-hour plan for one day: day `day` of a trip from `destinations` (same arguments as `plan_trip`) or one day in a `city` (with optional `date`). Stops with arrive and depart times, the walk or transit leg from the previous stop (under 1.2 km at 4.5 km/h, otherwise 10 min + 22 km/h), and an opening-hours note (closed weekdays, fixed start, best time); lunch and dinner slots from the planner's rules; closed sights dropped and named, with open sights from the same city filling the gaps; arrival leg and day-trip leave-by time |
| `find_sight` | Find a sight anywhere in the dataset by name or id (case, accents and small typos ignored), optionally narrowed to one `city`: up to 20 matches with id, name, city and country; close suggestions when nothing matches; a query with no letters or digits is an error asking for a sight name |
| `nearby_sights` | Sights of other covered cities within `radiusKm` straight-line kilometres of one city's centre (default 150, 1-1000), nearest first, up to `limit` (default 15, at most 50): id, name, city, country, distance in km and train hours where a rail link exists; the city's own sights are left out |
| `collection` | A themed shortlist of sights across cities: optional `cities` (1-6, default all), `category` or `interest` (the dataset's sight categories and tags), `free` (only $0 entry) and `limit` (1-50, default 20), ranked must-see first then by city and sight name: id, name, city, country, category, a one-line why, entry price and mustSee; grouped by city in the text |
| `rail_options` | Rail routes between two cities: direct links first, then one-change routes via a hub, fastest first — hours on the rails (45 min per change), distance in km, legs and notes; `from` and `to` are destinations or rail hubs, `limit` (1-10, default 5) caps the one-change routes; same city and no route are plain messages, a multi-change fastest route is `fastest`, unknown cities are errors |
| `compare_destinations` | 2 to 4 destinations side by side: country, per-person-per-day cost at the budget, mid and luxury tiers (room shared by two), best months, sight count, top 3 sights (category and entry price) and tags; a text table plus a "Which fits what" summary (cheapest per day at mid tier, most sights, most best months, best months shared by all, shared tags, tags only one carries); duplicates kept once with a note, unknown destination errors with close matches, fewer than 2 or more than 4 refused |
| `walking_tour` | A walking loop over one city's sights: `city` (name, id or alias) and optional `hours` budget (0.25-12, default 3) for walking at 5 km/h plus each sight's typical visit time. Starts and ends at the city centre; each step takes the nearest unvisited sight whose leg out, visit time and walk back still fit; at most 8 sights. Per stop: id, name, category, visit hours, leg km and walking minutes; return leg and totals; left-out sights with reason (time, limit, no-coordinates) |
| `phrasebook` | Essential phrases for a destination's main local language(s) from the offline table `data/phrases.json` (58 languages, 144 countries): 13 phrases with local script, romanised reading guide and English meaning; a country with no entry says so with the languages it lacks |
| `packing_list` | A packing list from the climate of the months a trip covers: clothing layers by temperature band, rain gear, sun protection and trip basics, each item with the figures behind it; takes the same arguments as `plan_trip` |
| `best_months` | Rank the months for 1 to 6 cities, best first, from the monthly climate: average high (18-26°C is comfortable) and rainy days, scored 0-10 with the per-city figures behind each score; optional `months` (1-12) and `days` (default 7) |
| `suggest_trip` | Where should I go? Ranks up to 5 destinations for a month (1-12 or a name) and optional `days` (1-21, default 7), total `budget` in USD, `travellers` (1-6, default 2), `region` (continent, area or country) and `interests`: score, best-month match, estimated mid-tier cost for the party, budget fit, top sights, one or two suggested cities and a reason |
| `fit_budget` | Can I do this trip for $X? Plans the trip at the balanced tier and compares the whole-party total with a required `budgetUSD`: headroom when it fits, or the gap and up to 5 options that close it (budget tier, budget tier one day shorter, balanced tier one day shorter at a time, balanced tier without the priciest optional sights), each with its new total, whether it fits and the saving; takes the trip arguments of `plan_trip` |
| `check_trip` | Does this plan actually work? Plans the trip with the same arguments as `plan_trip` and checks it: `too-packed`, `early-start`, `late-end`, `closed-sight` (with a start date), `empty-day`, `travel-heavy`, `duplicate-sight`, `must-see-unplaced` and `over-budget`, each with severity (warning or info), code and a message; `ok` is true with no warnings |
| `plan_gaps` | Where is the plan thin? Plans the trip with the same arguments as `plan_trip` and lays each day out with `day_plan`'s clock, then reports the holes a traveller would notice: `unplanned-time` (30 minutes or more taken by no sight, leg or meal slot, with `start`, `end`, `minutes`), `no-sights`, `no-meals`, `no-lunch` (the meal gap), `no-dinner`, `ends-early` (last sight 30+ min before the 18:00 evening hold), `closed-sight`, `sight-unplaced` and `must-see-unplaced`, each with a message; `days`, `daysWithGaps`, `unplannedMinutes` and `counts` by code |
| `optimize_order` | What is the best order to visit these cities? Takes 2 to 8 cities (names or ids, resolved like `plan_trip`), optional `days` (default 7), `travellers` (1-6, default 2), `start` (a city from the list to start at), `roundTrip` (default false) and `pace`. Costs every pair with the planner's leg builder (train, flight or drive; balanced mid-tier cost), checks every order (8! = 40,320 at most) and returns the least-total-travel-time order, ties broken alphabetically, against the order given: both orders' hours and cost, the saving in hours and for the party in USD (per person too), and each leg's mode and hours; says so when the given order is already the best |
| `budget_breakdown` | Where the money goes for a trip: the five budget categories with amount and % of the total (largest first), the total per person and per person per day, the per-city totals and the other two tiers; takes the same arguments as `plan_trip` plus an optional `tier` (`budget`, `mid` or `luxury`) |
| `split_costs` | Split a trip cost among travellers in integer cents: a `total` or a list of named `categories` (summed), `travellers` as names or a count, optional custom weights `shares` (unlisted count as 1, weight 0 pays nothing) and optional `paidBy` (must add up to the total): each traveller's share, paid and balance (owes, is owed or settled) plus the settle-up transfers; leftover cents go to the largest fractional remainders, ties to the earlier traveller |
| `starter_itineraries` | Ready-made example trips to start from: 9 named itineraries from `data/starter-itineraries.json` across all six regions (Classic Japan 8 days: Tokyo → Kyoto → Osaka, and eight more), each with its cities in visit order, `days`, a one-line pitch, the months that are best for every city and the `plan_trip` arguments to plan it; optional `id` (id or name, small typos read), `region` (asia, europe, americas, africa, middle-east, oceania) and `maxDays` (1-60); every city is resolved from the shipped dataset |

`compare_trips` takes `a` and `b`, both `plan_trip` requests, and returns the same numbers
`plan_trip` gives for each (differences are A minus B), plus `mustSee` on each side: the names of
the must-see sights the request listed, in planning order (empty when none were asked for). A plan
error names the side that failed. The tool points at the view: the comparison is drawn as a
side-by-side table with the differences highlighted.

`day_trips` takes `city` (a name, id or alias) and optional `maxHours` (0.5 to 6; default 2) and
uses the same rail graph as `explore_destinations` reach mode: every covered city within the
one-way limit, fastest first, with the round-trip hours (twice the one-way time, a same-day
return assumed), the change cities on the route (`route`, empty for a direct train) and the top
sights with their ids. An unknown city is an error with close matches; a city with no rail links
is an empty list with a note. The graph is not a timetable, so the text says to check the
timetable for the first and last train.

`find_sight` takes `query` (a sight name or id, 1 to 60 characters) and optional `city` (a name,
id or alias; unknown is an error with close matches) and searches every sight's name and id in
all 202 cities. Case, accents and punctuation are ignored and small typos are tolerated like
`mustSee`; exact names and ids come first, then the parts of a combined name, prefix and substring
hits, then typos, ties by city name. Up to 20 matches come back as a numbered list with the sight
id, name, city and country; `structuredContent` is `{ query, city, matches }` (`city` is null when
every city was searched). With no match the text names up to 3 close sights (from the city
searched, or from the whole dataset labelled with the city when the city has none). A query with
no letters or digits (`%`, `...`, an emoji) is a `PlanError` asking for a sight name instead of a
search that matches every sight.

`nearby_sights` takes `city` (a name, id or alias; unknown is an error with close matches),
optional `radiusKm` (1 to 1000, default 150) and optional `limit` (1 to 50, default 15). It lists
the sights of every other covered city within that straight-line (haversine) distance of this
city's centre, nearest first, with the city's own sights left out. Each sight has `id`, `name`,
`city`, `country`, `distanceKm` (to 0.1 km) and `trainHours`, the one-way time on the rail graph
when a link exists between the two cities (omitted when none does). The text is a numbered list
and `structuredContent` is `{ city: { name, country }, radiusKm, sights }`; nothing in range is
an empty list with a message, not an error.
`collection` builds a themed shortlist of sights across cities. It takes optional `cities` (1 to
6 names or ids, a list or text; omit for all cities), optional `category` (landmark, museum,
food, nature, viewpoint, neighborhood, market, experience, nightlife, beach, temple) or
`interest` (food, culture, history, nature, beach, adventure, nightlife, art, architecture,
shopping, family, romance, wellness, hiking, wildlife, city, budget, luxury, photography, music)
— case and a plural are accepted, anything else is an error listing the accepted words —
optional `free` (only $0 entry where the data has a price) and optional `limit` (1 to 50, default
20). Matches are ranked must-see first (a city's first three sights in the data), then by city
name and sight name; each sight has `id`, `name`, `city`, `country`, `category`, `description`,
`price` and `mustSee`. The text is grouped by city; `structuredContent` is `{ query: { cities?,
category?, interest?, free, limit }, total, count, sights }`. No match is a `No sights match`
message, not an error.
`split_costs` divides a trip cost among travellers in integer cents. Give `total` (a number or
text such as "$1,200.50") or `categories` (1 to 20 `{ name?, amount }` parts that are added up),
not both; `travellers` as names (a list or text) or a count (numbered Traveller 1, ...; 20 at
most); optional `shares` weights by name (unlisted count as 1, weight 0 pays nothing) and optional
`paidBy` amounts by name (unlisted pay 0; they must add up to the total). Every share is
`floor(total × weight / sum of weights)` in integer cents, leftover cents to the largest
fractional remainders, ties to the earlier traveller; with `paidBy` the settle-up transfers pay
the largest creditor from the largest debtor first (at most n-1). `structuredContent` is `{
totalCents, totalUSD, categories?, travellers: [{ name, weight, shareCents, paidCents,
balanceCents, status }], paymentsRecorded, transfers: [{ from, to, cents }] }`. Text only.
`rail_options` answers "how do I get from city A to city B by rail?" from the shipped rail
graph (145 sourced direct links). `from` and `to` take a destination name, id or alias, or a rail
hub (Frankfurt, Verona, Hamburg, Vigo, Visp, Tsuruga, Delhi, Taichung, Tainan, Kaohsiung,
Hualien); `limit` (1 to 10, default 5) caps the one-change routes, never the direct links.
`options` is the direct links first, then up to `limit` one-change routes via a hub linked to both
cities, fastest first (ties by hub name); each has `changes`, `via`, `legs`, `hours` (direct
services plus 45 min per change), `km` (the legs' straight-line distances summed) and `notes`.
`structuredContent` is `{ kind: "rail-options", status, from, to, limit, options,
totalOneChange, fastest?, notes? }` plus `dataQuality`; `status` is `ok`, `changes-only` (the
graph's fastest route needs two or more changes: it is `fastest`), `no-route` (different rail
networks or off the network: the notes say what is carried and what the rail graph reaches from
each end) or `same-city` (not an error). Every leg is a link in the rail graph; nothing is
invented.
`compare_destinations` compares 2 to 4 destinations side by side. `destinations` takes names or
ids, a list or text (split on commas, semicolons, ampersands, plus signs and "and"), resolved like
`plan_trip`; a small typo or a country (read as its best-covered city) is noted, a destination
given twice is kept once with a note, an unknown one is an error with close matches, and fewer
than 2 or more than 4 are clear errors. Each destination has `id`, `name`, `country`, `region`,
`perPersonPerDayUSD` (`budget`, `mid`, `luxury`; a room shared by two plus any nightly visitor
fee), `bestMonths`, `bestMonthsText`, `sightCount`, `topSights` (the first three sights in the
data, with `id`, `name`, `category` and `price` when the data has one) and `tags`. The text is a
Markdown table one column per destination, then "Which fits what": cheapest per person per day
(mid tier), most sights, most best months, best months shared by all, shared tags and the tags
only one destination carries. `structuredContent` is `{ kind: "compare-destinations",
destinations, fits: { cheapestPerDay, mostSights, mostBestMonths, sharedBestMonths, sharedTags,
uniqueTags }, notes? }`.
`day_plan` takes `destinations` with `day` (1 to the trip's length, default 1) for a day of a
planned trip, or `city` (a name, id or alias) with optional `date` (YYYY-MM-DD) for one day in a
city; the plan arguments of `plan_trip` are accepted. The day is planned with the same engine and
laid out with the planner's timing rules: it starts at 09:00 (or when you are free after an
arrival journey), morning sights first, a lunch hour around noon, evening sights from 18:00
(nightlife 20:00). Each stop is `{ poiId, name, category, arrive, depart, durationHours,
costUSD, slot, neighborhood?, blurb, mustSee?, leg?, hoursNote?, meal? }` with its `leg` from the
previous stop and its `hoursNote`; `meals` holds the lunch and dinner slots on the 5-minute
clock (no slot starts before the leg from the previous sight arrives; a dinner before the evening
stop needs at least 30 minutes; no lunch is shown at or after 18:00, so a food or market stop the
evening hold puts at 18:00, or the planner's noon gap at dinner time, gets no lunch slot). When
the day is dated, sights usually closed that weekday are
dropped (`dropped`, reason `closed`) and open sights from the same city fill the gaps; sights
past midnight are dropped as `time`, both the day plan's own and the planner's (reported with
`(must-see)` in the text when one was asked for). Unknown cities, a `city` that names two or more
places, both or neither of `city` and `destinations`, a `day` outside the trip, and `days` or
`day` above 1 with `city` are errors. `structuredContent` is `{ kind: "day-plan", mode, city, day,
totalDays, date?, weekday?, pace, title, startsAt, endsAt?, stops, meals, walkKm,
sightseeingHours, costUSD, travel?, returnTravel?, dayTrip?, dropped, notes }`. It has no view.
`walking_tour` takes `city` (a name, id or alias; unknown is an error with close matches) and an
optional `hours` budget (0.25 to 12, default 3) for the whole loop. Starting and ending at the
city centre (the dataset's `lat`/`lon`), it adds the nearest unvisited sight from the current
point whose leg out, typical visit time (`durationHours`) and walk back still fit, until none
fits or the cap of 8 stops is reached. Distances are straight-line (haversine) from the shipped
coordinates at 5 km/h; each stop is `{ id, name, category, visitHours, walkKm, walkMinutes }`,
`returnLeg` is `{ walkKm, walkMinutes }`, `totals` is `{ sights, distanceKm, walkHours,
visitHours, totalHours }` (never over the budget) and `leftOut` names every other sight with its
reason (`time`, `limit` or `no-coordinates`). A city with no sights, or a budget too small for
any sight, is an empty tour with a note, not an error; `structuredContent` is `{ city, hours,
speedKmh, start, end, stops, returnLeg?, totals, leftOut, notes? }`. It has no view.
`phrasebook` takes `destination` (a city name or id, a country name picking its best-covered
city) and returns 13 essential phrases for the country's main local language(s) from
`data/phrases.json`: hello, please, thank you, yes, no, excuse me, sorry, goodbye, how much is
this, where is the toilet, help, water and food, each with the local script, a romanised reading
guide and the English meaning. Multi-language countries list every language the table has
(German, French and Italian for Switzerland) with a note on the ones it lacks (`notCovered`); a
country without an entry (Bhutan, Ethiopia) returns `covered: false` and its `notCovered`
languages, not an error. `structuredContent` is `{ destination: { id, name, country }, country,
covered, languages, notCovered?, countryNote?, notes? }`.
`starter_itineraries` lists the ready-made starter itineraries in `data/starter-itineraries.json`:
9 named example trips across all six regions (Classic Japan, 8 days: Tokyo → Kyoto → Osaka;
Vietnam north to south, 10 days; Italy's big three, 9 days; Central Europe by rail, 8 days;
Morocco's imperial cities, 8 days; Peru: Lima and the Andes, 7 days; Eastern Canada, 8 days;
Jerusalem and Petra, 6 days; Australia's east coast, 10 days). Each is `{ id, name, pitch,
region, days, destinations: [{ id, name, country }], plan: { destinations, days }, bestMonths }`:
cities in visit order resolved from the dataset (never invented), the days the trip takes, a
one-line pitch, the months that are among the dataset's best months for every city (empty when
the cities share none) and the arguments for `plan_trip`. Optional `id` (an id or name, case,
accents and hyphens folded; a small typo read when one starter is clearly closest; a name that
matches none is an error with close matches), `region` (`asia`, `europe`, `americas`, `africa`,
`middle-east` or `oceania`; unknown is an error listing them) and `maxDays` (1 to 60) narrow the
list; no match is an empty list with a message. `structuredContent` is `{ kind:
"starter-itineraries", query, total, count, itineraries }`. The MCP prompt `starter-trip`
(optional `itinerary`, `details`) picks a starter from the tool and plans it with `plan_trip`.
`export_trip` with `format: "json"` writes a portable trip file and `import_trip` reopens it. The
file is a JSON object with exactly `format` (`"tripcanvas-trip"`), `version` (`1`), `request` (the
`plan_trip` arguments that produced the trip, in the schema's key order, plus the live server's
optional `currency`, which never changes the plan), `summary` (title, `totalDays`, travelers,
pace, budget tier, `startDate`/`endDate` when dated, `totalCostUSD`, the cities with id, name,
country and days, and each day with its day number, date when dated, city and stop count) and
`checksum` (`sha256:` and the digest of the canonical JSON — object keys sorted at every depth —
of the first four fields). Nothing reads a clock, randomness or the network, so the same trip and
request always give the same bytes (two-space indentation, final newline; the file name is the
trip slug and `.json`, MIME type `application/json`). `import_trip` takes `{ "file": "<the whole
file as text>" }` and calls `planTrip` on the request it carried. Read-only, closed-world, no
view. Before planning it refuses, with a `PlanError` (a plain error result, never a crash): not
text, empty, over 131072 UTF-8 bytes, nested more than 16 levels deep (lists and objects), invalid
JSON, not a JSON object, a missing or unknown field at any level (root, `request`, `summary`,
cities, days, destinations, order), another `format` or
`version`, a checksum that is not `sha256:` + 64 lowercase hex digits or does not match, a
`request` value of the wrong type or out of range for the `plan_trip` arguments (1 to 60 days,
1 to 6 `travellers`, 1 to 12 `travelers`, 1 to 12 destinations, 40 interests, 200 `excludePois`,
12 `mustSee`, 24 `avoid`, the `order` bounds, a three-letter `currency`), and a `summary` whose
shape or arithmetic is wrong (days numbered 1 to `totalDays`, city days adding up, real
`YYYY-MM-DD` dates) or whose party size, pace, budget tier or dates disagree with the re-planned
trip (what the request alone fixes; title, cost, cities, stops and the day split are
dataset-derived, reported as read and never compared). Then the planner's own rules apply
(unknown city or sight, a sight both must-see and avoided). On success the text is `Imported TripCanvas trip file (tripcanvas-trip v1,
checksum verified, N bytes): <title>.` followed by `plan_trip`'s summary, and `structuredContent`
is `plan_trip`'s exactly (same id, days, stops, budget, warnings, `avoid`/`leftOut`, `request`
echo, `dataQuality`) plus `imported: { format, version, checksum, bytes, request, summary }`.
Re-exporting the imported trip with the request the file carried gives the same bytes.
It has no view.
`packing_list` takes the same arguments as `plan_trip`, plans the trip with the same engine and
reads the dataset's monthly climate for the months each city's days fall in: clothing layers for
the average highs (warm above 24°C, mild 14 to 24°C, cool 5 to 14°C, cold below 5°C), rain gear
from 10 rainy days (waterproof shoes from 15), sun protection when a month is hot (28°C or more)
or warm and sunny (above 24°C, 6 rainy days or fewer), and trip basics from the plan (days,
cities, pace, travellers). The text is one bullet list with a `why` per item; `structuredContent`
is `{ days, cities: [{ city, month, avgHighC, rainyDays }], categories: [{ name, items: [{ item, why }] }] }`.
A request with neither `startDate` nor `month`, or a month with no climate data, is an error.

`best_months` takes `cities` (1 to 6 names or ids, as a list or text, resolved like destinations)
and optional `months` (1-12) and `days` (default 7, framing only). Each month is scored per city
from the dataset's average high and rainy days: 10 minus 0.5 per °C outside 18-26°C and 0.25 per
rainy day, averaged across the cities and rounded to one decimal. Months come back best first
(ties in calendar order) with the figures behind the score; the text is a numbered list, the best
month line and the rule, and `structuredContent` is `{ cities: [{ name, country }], months: [{
month, name, score, cities: [{ name, avgHighC, rainyDays }] }] }`. An unknown city is an error
with close matches.

`suggest_trip` takes `month` (1-12 or a name such as October, required), optional `days` (1 to 21,
default 7), total `budget` in US dollars for the whole trip, `travellers` (1 to 6, default 2),
`region` (a continent or area such as Europe, or a country such as Japan; an interest word such
as beach is read as an interest) and `interests` (a list or text; only destinations matching at
least one are kept). Each destination is scored from the month's climate (0-10, the `best_months`
rule) plus 5 when the month is among its best months (2 next to one), for matched interests and
for budget headroom. The estimated cost is the mid-tier `plan_trip` total for the suggested
cities (one, or two from 4 days when a train links one) for those days and travellers. A budget
filters out destinations that do not fit; if none fit, the cheapest come back marked over budget
with a note. Up to 5 destinations come back, higher score first then by name; the text is a
numbered list and `structuredContent` is `{ query, destinations: [{ id, name, country, region,
score, bestMonth, bestMonths, estimatedCost, budgetFit, sights, cities, reason, lat, lon }] }`.
The tool points at the view: the suggestions are drawn as destination cards on the globe, each
with a Plan this trip button that calls `plan_trip` for that destination with the same days,
party, month, interests and budget. An unknown month, bad input or an unknown region is an error
with a clear message.
`fit_budget` takes the trip arguments of `plan_trip` plus a required `budgetUSD` (the target
total for the whole group; a positive number or text such as `"$2,500"`), plans the trip at the
balanced tier and compares the total with the target. At or under it returns `fits: true`, the
`headroom` (and `perPersonHeadroom`); over, the `gap` and up to 5 `options` that close it, each
re-planned by `planTrip`: `budget-style`, `budget-shorter` (one day fewer, never below the
cities' minimum days), `mid-shorter` (days dropped from the longest city one at a time) and
`mid-drop-sights` (the priciest optional paid sights left out through `avoid`, offered only while
that costs less than the balanced plan). Each option has
`label`, `changes`, `total`, `perPerson`, `saving`, `perPersonSaving` and `fits`. A cheaper month
is not offered (the dataset has no month-by-month prices) and a note says so.
`structuredContent` is `{ kind, target, total, perPerson, gap, perPersonGap, headroom,
perPersonHeadroom, fits, travellers, days, cities, options }`; invalid budgets and unknown cities
are clear errors.
`check_trip` takes the same arguments as `plan_trip` (including `budgetUSD`), plans the trip with
`planTrip` and checks the plan against the data the planner already reads. Each issue has a
`severity` (`warning` or `info`), a `code`, a short `message` naming the day or sight, and where it
applies `day` and `sight`: `too-packed` (over 10 h of sightseeing, over 8 h at a relaxed pace),
`early-start` (before 07:00) and `late-end` (after 22:00), `closed-sight` (a sight closed on its
scheduled weekday, checked when a `startDate` is given), `empty-day`, `travel-heavy` (over 6 h of
inter-city travel on one day), `duplicate-sight`, `must-see-unplaced` and `over-budget` (the
total over `budgetUSD` when given). Only what the data supports is checked: opening hours beyond
the closed weekdays, ticket availability, seasonal closures and day-trip driving hours are not in
the dataset. The text starts with the one-line summary (`0 warnings, 0 info — the plan works.`)
and lists the issues grouped by day; `structuredContent` is `{ kind, ok, counts: { warnings,
info, total }, issues }` and `ok` is true when there are no warnings. A clean trip is `ok: true`
with no issues; unknown cities and bad input are errors as for `plan_trip`.
`plan_gaps` takes the same arguments as `plan_trip`, plans the trip with `planTrip` and lays each
day out with `day_plan`'s clock (`timeDayDetailed`: 09:00 start or when free after the arrival
journey, the planner's noon lunch hour, evening sights held to 18:00 and nightlife to 20:00,
dinner before an evening sight or from 18:00 after the last, the walk or transit leg between
stops and a day trip's drive out and back) on the plan's own sights. It reports the holes a
traveller would notice, reading every time and minute from those results: the meal gap and
unplanned time. Each gap has a `code`, a `message` naming the day and city (or the sight), and
where they apply `day`, `start`, `end`, `minutes` and `sight`: `unplanned-time` (a free stretch
of at least 30 minutes inside a day taken by no sight, leg or meal slot, with `start`, `end` and
`minutes`; the lunch gap and dinner hour are planned meal time), `no-sights` (a travel day or an
open day), `no-meals` (a day with no meal slots at all), `no-lunch` (a day with sights that
starts before 13:30 and has no lunch slot: the last sight ends before noon, every sight is
reached before noon, or the noon stop is held to 18:00 by the evening rule), `no-dinner` (the
last sight ends too late for a dinner hour before midnight), `ends-early` (the last sight ends at
least 30 minutes before the 18:00 evening hold, with `end` and `minutes`), `closed-sight` (the
same check and message as `check_trip`, with a `startDate`), `sight-unplaced` (dropped from a
day past midnight) and `must-see-unplaced` (on no day; no `day`). Gaps come in day order then
the whole-trip ones; `structuredContent` is `{ kind: "plan-gaps", days, daysWithGaps,
unplannedMinutes, counts: { total, byCode }, gaps }` and the text starts with the one-line
summary (`0 gaps in 3 days — the plan has no holes to fill.`), then the gaps grouped by day and a
`Trip` group. Unknown cities and bad input are errors as for `plan_trip`.
`optimize_order` takes `cities` (2 to 8 names or ids, a list or text, resolved like destinations),
optional `days` (default 7, framing only), `travellers` (1 to 6, default 2), `start` (a city from
the list the best order begins at), `roundTrip` (default false) and `pace` (framing only). Every
pair is costed with `buildLeg` at the mid tier (the planner's train-or-flight choice), every order
is checked (8! = 40,320 at most, 7! with a start city), and the least total travel time wins, ties
broken alphabetically (then by id). When `start` is given the caller's order is rotated to begin
there (with a note). The result compares the given order with the best: `inputTravelHours`,
`bestTravelHours`, `savingHours`, `savingCostUSD` for the party (and `savingCostPerPersonUSD`,
`inputCostUSD`, `bestCostUSD`), the best order's `legs` (per-person mid-tier `costUSD`, the round
trip's return leg last and flagged `return`), `roundTrip`, `travellers`, `days`, `pace`, and
`start` and `notes` when present. The text says whether the given order is already the best (or
as fast as it), and lists each leg's mode, hours and cost. Unknown cities, fewer than 2 or more
than 8 cities, a `start` outside the list and bad `days`, `travellers` or `pace` are clear errors.
`budget_breakdown` takes the same arguments as `plan_trip` plus an optional `tier` (`budget`,
`mid` or `luxury`; omit it for the tier `plan_trip` would pick), plans the trip with the same
engine and reads its budget. It returns the total, `perPerson` and `perPersonPerDay`, the five
categories (`Stay`, `Food`, `Local transport`, `Activities`, `Between cities`) with `amount` and
`percent` of the total, sorted largest first, the per-city totals and `alternatives` (the total
in every tier). The text is a compact table, one line per city and the other two tiers; an
unknown tier is refused and every `plan_trip` error applies.

Costs and times are planning estimates from an offline dataset, not live prices. `plan_trip` and
`export_trip` take `travellers` (a whole number from 1 to 6) for the party the budget is priced
for: the stay counts one room per two people, everything else is per person, and the three tiers
are totals for the group; `travelers` is the older spelling and still takes 1 to 12. `mustSee` takes
up to 12 sight names or ids (accents and small typos tolerated); each is scheduled and flagged
`mustSee: true` on its stop, a sight in a city not named adds that city at the end, and an unknown
sight is an error naming it. `avoid` takes up to 24 sight names or ids and/or city names: an
avoided sight never appears in any day, an avoided city is left out (and said so), a city with
every sight avoided is dropped too, and an unknown item or a sight in both `mustSee` and `avoid`
is an error naming it; `structuredContent` carries `avoid` and `leftOut`. `returnToStart` (boolean, default false) comes back to the first city:
on two or more cities the leg from the last city to the first joins `legs` (flagged `return: true`),
the between-cities budget and the last day as `returnTravel`, and shows in the text summary and the
Markdown, HTML, calendar and KML exports; a single city has nothing to return from and says so in
the notes. 2831 of 2843 sights
and 145 of 145 train connections are checked against a published source; the rest are unverified
estimates. Every result says so in its text and in `structuredContent.dataQuality`; a planned trip
also says which of its own train times are sourced (`trainTimes`, `railTimesVerified`).

## License

MIT, copyright TripCanvas contributors. Source: https://github.com/baytechgenai-max/tripcanvas
(the interim home until the project's GitHub organization is named; the repository is public since 2026-12-20).
