# What the text looks like

These are real outputs from the built server, captured through MCP calls on 2026-12-03 (the map-format blocks of `export_trip` added on 2026-12-21, the CSV block added on 2026-12-24, the printable HTML page also reachable as `export_trip` with `format: "html"` since 2026-12-26, the `explore_destinations` block refreshed on 2026-12-21, when 20 cities were added and again when 14 more were and on 2026-12-22 when 15 more were, then 5 more, then when Thimphu's nightly fee was counted and 5 more were added, then when Moscow was added, then when Tehran, Isfahan and Baghdad were added, then when Lusaka, Harare and Maputo were added, then when San Juan and Managua were added, then when Luanda, Gaborone and Suva were added, then when Port Moresby, Apia and Antananarivo were added, then when Tegucigalpa, Yaoundé and Dili were added, then when Lomé, Malé and Castries were added, then when Cotonou, San Marino and Roseau were added, then when St. George's, Kingstown, Koror and South Tarawa were added, and the train block's last lines on 2026-12-21, when the train times were sourced; the `check_trip`, `optimize_order` and `collection` blocks added on 2026-12-26, the `rail_options`, `compare_destinations`, `walking_tour` and `split_costs` blocks added on 2026-12-26, the `phrasebook` blocks added on 2026-12-26, the `day_plan` blocks added on 2026-12-27, the `starter_itineraries` blocks added on 2026-12-28, the `plan_gaps` blocks added on 2026-12-28). They are
what a host shows when it does no rendering at all; with MCP Apps the same data drives the globe and
itinerary view. Costs and times are planning estimates, not live prices. Each text result ends with
a one-line note saying so (2831 of 2843 sights and 145 of 145 train connections checked against a
published source; the rest unverified estimates); the blocks below leave that line out.

## `plan_trip`: 4 days in Lisbon, 10 May 2027, two travelers, food lovers, $2,000

```
4 days in Lisbon for 2 (balanced pace, mid budget).
Estimated total: $1,192, about $149 per person per day.
Day 1 - Lisbon: Belem & Graca. 09:00 Jeronimos Monastery; 10:45 Belem Tower; 12:00 Pasteis de Belem; 18:00 Miradouro da Senhora do Monte
Day 2 - Lisbon: Martim Moniz, Alfama & more. 09:00 Tram 28; 10:10 Alfama; 13:20 Sao Jorge Castle; 20:00 Bairro Alto
Day 3 - Lisbon: Sintra. 09:30 Sintra and Pena Palace. Day trip: leave Lisbon by about 08:45 (about 0.5 h each way).
Day 4 - Lisbon: Baixa, Estrela & more. 09:00 Praca do Comercio and Baixa; 10:50 Estrela Basilica and Garden; 13:15 Carmo Convent; 14:35 National Tile Museum (Museu Nacional do Azulejo); 18:00 Time Out Market
```

Notice how it behaves: the Sintra excursion gets its own day, a closed sight is not scheduled on
its closing day when dates are known, and the evenings go to viewpoints and food streets.

## `explore_destinations`: October, food and history, at most $120 per person per day

```
Top 5 of 53 matches for October:
1. Lahore, Pakistan. Strong for food, history. October is prime season. About $75/day per person, under your $120 cap. Highlights: Walled City, Badshahi Mosque, Lahore Fort.
2. Jaipur, India. Strong for food, history. October is prime season. About $76/day per person, under your $120 cap. Highlights: Amber Fort, Hawa Mahal, City Palace.
3. Tehran, Iran. Strong for food, history. October is prime season. About $80/day per person, under your $120 cap. Highlights: Grand Bazaar, Golestan Palace, National Museum of Iran.
4. Hanoi, Vietnam. Strong for food, history. October is prime season. About $81/day per person, under your $120 cap. Highlights: Old Quarter, Temple of Literature, Ho Chi Minh Mausoleum.
5. Tunis, Tunisia. Strong for food, history. October is prime season. About $88/day per person, under your $120 cap. Highlights: Medina of Tunis, Zitouna Mosque, Souk El Attarine.
```

## `explore_destinations` reach mode: what a train reaches from Berlin in 11 hours door to door

```
Reachable from Berlin by train within 11 h door to door: 5 of 13 cities, fastest first.
1. Munich, Germany. 4 h by train, 4.5 h door to door, direct. About $197/day per person (mid). Highlights: Marienplatz and the Glockenspiel, Frauenkirche, Nymphenburg Palace.
2. Prague, Czechia. 4.3 h by train, 4.8 h door to door, direct. About $148/day per person (mid). Highlights: Charles Bridge, Prague Castle, Old Town Square and Astronomical Clock.
3. Amsterdam, Netherlands. 6.2 h by train, 6.7 h door to door, direct. About $229/day per person (mid). Highlights: Rijksmuseum, Anne Frank House, Van Gogh Museum.
4. Copenhagen, Denmark. 7.1 h by train, 7.6 h door to door, direct. About $258/day per person (mid). Highlights: Nyhavn, Tivoli Gardens, The Little Mermaid.
5. Basel, Switzerland. 7.3 h by train, 7.8 h door to door, direct. About $327/day per person (mid). Highlights: Basel Minster, Basel Town Hall, Kunstmuseum Basel.
```

## `plan_trip`: Madrid, Paris and Rome by train

```
10 days: Madrid → Paris → Rome for 2 (balanced pace, mid budget).
Estimated total: $4,618, about $231 per person per day.
Day 1 - Madrid: Paseo del Prado, Retiro & more. 09:00 Thyssen-Bornemisza Museum; 11:15 Retiro Park; 18:00 Gran Via
Day 2 - Madrid: Palacio & Centro. 09:00 Royal Palace of Madrid; 11:40 Plaza Mayor; 13:45 Puerta del Sol; 18:00 Mercado de San Miguel
Day 3 - Madrid: Paseo del Prado, Atocha & more. 09:00 Prado Museum; 13:15 Reina Sofia Museum; 18:00 Templo de Debod
Day 4 - Paris: Open day in Paris [train from Madrid via Barcelona, about 10.6 h]. Travel day: arrive from Madrid and settle in.
Day 5 - Paris: 1st arrondissement, Ile de la Cite & more. 09:00 Louvre Museum; 13:45 Sainte-Chapelle; 14:55 Notre-Dame Cathedral; 18:00 Canal Saint-Martin
Day 6 - Paris: Tuileries, 6th arrondissement & more. 09:00 Musee de l'Orangerie; 10:50 Luxembourg Gardens; 13:35 Musee d'Orsay; 16:25 Marche des Enfants Rouges
Day 7 - Paris: Champs-Elysees, Montmartre & more. 09:00 Arc de Triomphe; 10:25 Sacre-Coeur and Montmartre; 14:20 Pantheon and the Latin Quarter; 18:00 Eiffel Tower
Day 8 - Rome: Piazza di Spagna [train from Paris via Milan, about 11.7 h]. 20:45 Spanish Steps and Pincio Terrace
Day 9 - Rome: Monti, Centro Storico & more. 09:00 Colosseum and Roman Forum; 13:45 Pantheon; 14:30 Capitoline Museums; 18:00 Trevi Fountain
Day 10 - Rome: Vatican, Centro Storico & more. 09:00 Vatican Museums and Sistine Chapel; 13:40 St Peter's Basilica; 15:25 Piazza Navona; 18:00 Trastevere
Notes: Madrid to Paris is a long haul (about 10.6 h door to door). Paris to Rome is a long haul (about 11.7 h door to door).
Both train times are taken from published journey times.
```

`travelMode: "train"` takes the train on every leg that has one (this route would fly by default);
arrival days start after the journey, so a train that gets in at dinner time leaves the day open
or keeps only an evening sight. Each leg also carries the flight as the alternative, with its time,
price and CO2, so a host can show both. Train times come from a graph of direct services, each
timed by the fastest regular service a published source states (all 145; the record is
`data/sources/2026-12-21-rail.json`), plus 45 minutes per change and half an hour to and from the
stations; a leg that changes trains names where (`via`). Neither Madrid to Paris nor Paris to Rome
has a through train: Madrid to Paris is 10.6 h via Barcelona and $159 by rail against 3.8 h and $134
by air, with about a quarter of the CO2 (47 kg against 190 kg). The notes flag both legs as long
hauls, and the last line says the train times are sourced: every link on both routes cites a
published journey time, so `structuredContent.dataQuality` has `railTimesVerified: true` and
`trainTimes: { total: 2, verified: 2 }`. A train time with no timetable behind it would get `false` and a line naming the leg that is an
estimate; none of the 145 links is in that state now (Lisbon to Madrid has no through train, and is
timed as a rail trip with changes via Badajoz from Seat61's 2027 timetable).

## `export_trip`: two days in Kyoto as Markdown

```markdown
# 2 days in Kyoto

2027-04-12 to 2027-04-13 · 2 travelers · balanced pace · mid budget

## Budget

**$570** total, $285 per person, $143 per person per day.

| Item | Estimate |
|---|---:|
| Stay | $160 |
| Food | $220 |
| Local transport | $48 |
| Activities | $142 |

## Itinerary

### Day 1 - Kyoto: Fushimi, Higashiyama & more (2027-04-12)

- **09:00-11:30** Fushimi Inari Taisha (free): Thousands of vermilion torii gates climbing Mt Inari; start before 8am, the full loop takes about two hours.
```

The same tool with `format: "ics"` returns a calendar with one all-day event per day of the trip,
dated from the start date and titled like "Kyoto, day 1: Fushimi & Higashiyama". Each description
lists that day's sights with the plan's own times and costs, the journey between cities and any
notes; all-day DATE events, so no clock time is invented.

The same calendar from the terminal, with no chat client: `plan` prints the Markdown to stdout and
`--ics <file>` writes the `.ics` (with `--ics -` it goes to stdout instead). The first event of
`node backend/dist/index.js plan Kyoto --days 2 --start-date 2027-04-12 --ics kyoto.ics`, CRLF line
endings shown as line breaks and the 75-octet folding left in:

```ics
BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//TripCanvas//Trip export//EN
CALSCALE:GREGORIAN
X-WR-CALNAME:2 days in Kyoto
BEGIN:VEVENT
UID:15wz80u-day-1@tripcanvas
DTSTAMP:20270412T000000Z
DTSTART;VALUE=DATE:20270412
DTEND;VALUE=DATE:20270413
SUMMARY:Kyoto\, day 1: Fushimi\, Higashiyama & more
LOCATION:Kyoto
DESCRIPTION:09:00-11:30 Fushimi Inari Taisha: Thousands of vermilion torii 
 gates climbing Mt Inari\; start before 8am\, the full loop takes about two
  hours. Free.\n11:50-13:20 Kiyomizu-dera: Hillside temple with a wooden st
 age built without nails\; approach through the Sannenzaka lanes\, opens at
  6am. About $3.50 per person.
END:VEVENT
```

The printable page is `export_trip` with `format: "html"` (and the view's **Printable page
(.html)** button), or from the same CLI: `--html <file>` writes it beside the Markdown, and
`--html -` prints it to stdout instead of the Markdown. It is one self-contained HTML file to
print or save as PDF: no scripts, no external resources, the CSS inline in the page, every string
from the trip or the caller HTML-escaped, the title and dates, the summary facts (travelers,
pace, budget tier, hours travelling between cities, CO2e), the cost summary (total, per person,
per person per day, breakdown by category, by city), one `<section class="day">` per day with the
city, the day's sights with their times, names, categories and notes, the journey between cities,
the warnings and tips and the same train-times and data-quality notes the Markdown ends with. It
is a pure function of the trip (no clock is read, so the same trip always gives the same bytes).
The start of `node backend/dist/index.js plan Kyoto --days 2 --start-date 2027-04-12 --html
kyoto.html` (the same bytes as `export_trip` with `format: "html"`; the inline stylesheet is
shortened here):

```html
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>2 days in Kyoto - TripCanvas itinerary</title>
<style>…</style>
</head>
<body>
<main>
<header class="trip">
<p class="kicker">TripCanvas itinerary</p>
<h1>2 days in Kyoto</h1>
<p class="facts">2027-04-12 to 2027-04-13 &middot; 2 travelers &middot; balanced pace &middot; mid budget</p>
</header>
<section class="budget" id="budget">
<h2>Budget</h2>
<p class="total"><strong>$570</strong> total, $285 per person, $143 per person per day.</p>
<table>
<thead><tr><th scope="col">Item</th><th scope="col" class="num">Estimate</th></tr></thead>
<tbody>
<tr><td>Stay</td><td class="num">$160</td></tr>
```

The share link comes from the same CLI: `--share` prints only the link instead of the itinerary,
and `--from-share` plans the trip a link carries, with no flags. For
`node backend/dist/index.js plan Kyoto --days 2 --start-date 2027-04-12 --share`:

```text
https://tripcanvas-30u.pages.dev/view.html#t=AXsiYyI6W1sia3lvdG8iLCJLeW90byIsMl1dLCJzIjoiMjAyNy0wNC0xMiIsInIiOjB9bl1Mxw
```

The token is the request itself (`backend/src/share.ts`): one version byte, the resolved city ids
and days, the dates, travelers, budget, interests and travel mode as compact JSON, and a 4-byte
CRC-32, in unpadded base64url — nothing is stored and no server is asked. The view reads the same
token from its own `#t=` fragment on load and plans it with `plan_trip` instead of the starter
trip; a damaged, cut-short or unknown-version link is ignored and the starter trip renders as
usual, with no error. `backend/test/golden/cli-plan-kyoto.share` pins the link, and
`backend/test/share.test.ts` pins the format.

The rest of the file continues the day's sights in the same description, then day 2's event, and
ends with `END:VCALENDAR`. `backend/test/golden/cli-plan-kyoto.ics` pins the whole file.

The map formats take the same call with `format: "kml"`, `"gpx"` or `"geojson"`. They need no start
date, and every coordinate is the dataset's own, as `longitude,latitude` (KML, GeoJSON) or as
`lat` and `lon` attributes (GPX). The first lines of each, for the same two days in Kyoto (the
estimates note that closes the description is shortened here):

KML (`application/vnd.google-earth.kml+xml`, `.kml`): for Google My Maps and Google Earth. A Folder
for the city centres, then a Folder per day with numbered Placemarks and one LineString through the
day's stops in visit order; one colour per day.

```xml
<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
<Document>
<name>2 days in Kyoto</name>
<description>2027-04-12 to 2027-04-13 · 2 travelers · balanced pace · mid budget
Costs and times are planning estimates from an offline dataset, not live prices. ...</description>
<Style id="day0"><IconStyle><color>ff3c14dc</color><scale>1.1</scale></IconStyle><LabelStyle><scale>0.9</scale></LabelStyle><LineStyle><color>ff3c14dc</color><width>4</width></LineStyle></Style>
<Style id="day1"><IconStyle><color>ffe16941</color><scale>1.1</scale></IconStyle><LabelStyle><scale>0.9</scale></LabelStyle><LineStyle><color>ffe16941</color><width>4</width></LineStyle></Style>
<Style id="city"><IconStyle><color>ff808080</color><scale>1.3</scale></IconStyle><LabelStyle><scale>1.1</scale></LabelStyle></Style>
<Folder>
<name>Cities</name>
<Placemark>
<name>Kyoto</name>
<description>Kyoto, Japan: A thousand years of temples, gardens and geisha lanes in Japan&apos;s old imperial capital.
2 days in Kyoto
Buses are slow and crowded; use the subway, JR and Keihan lines where you can and walk between nearby temples.
Visit big-name temples at opening time or in the last hour; midday crowds are heavy in April and November.
Book rooms months ahead for cherry blossom (early April) and autumn leaves (mid to late November).</description>
<styleUrl>#city</styleUrl>
<ExtendedData><Data name="kind"><value>city</value></Data><Data name="country"><value>Japan</value></Data><Data name="days"><value>2</value></Data></ExtendedData>
<Point><coordinates>135.7681,35.0116,0</coordinates></Point>
</Placemark>
</Folder>
<Folder>
<name>Day 1 - Kyoto: Fushimi, Higashiyama &amp; more (2027-04-12)</name>
...
```

GPX 1.1 (`application/gpx+xml`, `.gpx`): for Organic Maps, Maps.me and OsmAnd. A waypoint per stop
(`D1-1 Fushimi Inari Taisha`, with the sight's category as its type) and one `<rte>` per day. The
metadata time is the start date at 00:00 UTC, and is left out when there is none.

```xml
<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="TripCanvas" xmlns="http://www.topografix.com/GPX/1/1" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="http://www.topografix.com/GPX/1/1 http://www.topografix.com/GPX/1/1/gpx.xsd">
<metadata>
<name>2 days in Kyoto</name>
<desc>2027-04-12 to 2027-04-13 · 2 travelers · balanced pace · mid budget
Costs and times are planning estimates from an offline dataset, not live prices. ...</desc>
<time>2027-04-12T00:00:00Z</time>
<bounds minlat="34.9671" minlon="135.6713" maxlat="35.0394" maxlon="135.785"/>
</metadata>
...
```

GeoJSON (RFC 7946, `application/geo+json`, `.geojson`): for GIS tools and geojson.io. Point features
for the cities and the stops (properties `day`, `order`, `name`, `start`, `end`, `costUSD`, ...) and
a LineString per day; positions are `[longitude, latitude]`.

```json
{
  "type": "FeatureCollection",
  "name": "2 days in Kyoto",
  "features": [
    {
      "type": "Feature",
      "geometry": {
        "type": "Point",
        "coordinates": [135.7681, 35.0116]
      },
      "properties": {
        "kind": "city",
        "name": "Kyoto",
        "country": "Japan",
        "countryCode": "JP",
        "days": 2,
        "tagline": "A thousand years of temples, gardens and geisha lanes in Japan's old imperial capital."
      }
    },
...
```

CSV (RFC 4180, `text/csv`, `.csv`): for Excel, Google Sheets or Numbers. A header row and one row
per stop in visit order — day, date (blank without a start date), city, country, start time, end
time, sight id, sight name, category and `mustSee` (`true`/`false`) — with no summary row. Fields
with a comma, a double quote or a line break are quoted (quotes doubled); rows end in CRLF, and
control characters other than tab and line breaks are dropped. The whole file for the same two
days in Kyoto (from `export_trip` with `format: "csv"`, or `plan Kyoto --days 2 --start-date
2027-04-12 --csv -`; the rows end in CRLF):

```
day,date,city,country,start time,end time,sight id,sight name,category,mustSee
1,2027-04-12,Kyoto,Japan,09:00,11:30,kyoto-fushimi-inari,Fushimi Inari Taisha,temple,false
1,2027-04-12,Kyoto,Japan,11:50,13:20,kyoto-kiyomizudera,Kiyomizu-dera,temple,false
1,2027-04-12,Kyoto,Japan,13:40,15:10,kyoto-nishiki-market,Nishiki Market,market,false
1,2027-04-12,Kyoto,Japan,18:00,19:30,kyoto-gion,Gion District,neighborhood,false
2,2027-04-13,Kyoto,Japan,09:00,10:00,kyoto-kinkakuji,Kinkaku-ji (Golden Pavilion),temple,false
2,2027-04-13,Kyoto,Japan,10:30,12:30,kyoto-arashiyama-bamboo-grove,Arashiyama Bamboo Grove,nature,false
2,2027-04-13,Kyoto,Japan,14:00,15:30,kyoto-nijo-castle,Nijo Castle,landmark,false
2,2027-04-13,Kyoto,Japan,18:00,20:00,kyoto-pontocho,Pontocho Alley,food,false
```

A trip with no stops cannot be exported as CSV and says so (`This trip has no stops to export as
CSV.`).

## `export_trip` format `json`: a portable trip file, and `import_trip` reopening it

JSON (`application/json`, `.json`): a versioned trip file (`format: "tripcanvas-trip"`, `version: 1`)
that `import_trip` reads back and plans again, so a saved trip reopens exactly. It needs no start
date (the summary simply has none). The whole file for the same two days in Kyoto
(`export_trip` with `format: "json"` for `{ destinations: ["Kyoto"], days: 2, startDate:
"2027-04-12" }`, 843 bytes, two-space indentation, a final newline):

```json
{
  "format": "tripcanvas-trip",
  "version": 1,
  "request": {
    "destinations": [
      "Kyoto"
    ],
    "days": 2,
    "startDate": "2027-04-12"
  },
  "summary": {
    "title": "2 days in Kyoto",
    "totalDays": 2,
    "travelers": 2,
    "pace": "balanced",
    "budgetTier": "mid",
    "startDate": "2027-04-12",
    "endDate": "2027-04-13",
    "totalCostUSD": 570,
    "cities": [
      {
        "id": "kyoto",
        "name": "Kyoto",
        "country": "Japan",
        "days": 2
      }
    ],
    "days": [
      {
        "day": 1,
        "date": "2027-04-12",
        "city": "Kyoto",
        "stops": 4
      },
      {
        "day": 2,
        "date": "2027-04-13",
        "city": "Kyoto",
        "stops": 4
      }
    ]
  },
  "checksum": "sha256:6becc13e31c6562b74e5e185c53097be7eeeffdf10b0713f403f69fec52761e3"
}
```

`request` is the `plan_trip` arguments that produced the trip (here `destinations`, `days` and
`startDate`; with live exchange rates the optional `currency` is kept too), in the schema's own key
order, so `import_trip` can plan the same trip again. `summary` is the resolved plan: title,
length, party, pace, budget tier, dates, total cost, the cities with their days, and each day with
its date, city and stop count. `checksum` is `sha256:` and the digest of the canonical JSON (object
keys sorted at every depth, no whitespace) of `format`, `version`, `request` and `summary`, so the
same trip and request always give the same bytes and a reformatted copy still verifies. There is no
clock, randomness or network in it. A currency passed to `export_trip` on a live server is carried
in `request`; it never changes the plan.

`import_trip` takes `{ "file": "<the whole file as text>" }`, checks the file strictly (at most
131072 UTF-8 bytes and at most 16 levels of nested lists and objects, only the known keys at every
level, every value of the right type and in range for the `plan_trip` arguments, a consistent
summary, the checksum, then the planner's own rules) and plans it again through the same engine as
`plan_trip`. It returns the same `structuredContent` as
`plan_trip` plus `imported` (`format`, `version`, `checksum`, `bytes`, `request`, `summary`), and its
text is one line saying what it read followed by `plan_trip`'s own summary. For the file above:

```text
Imported TripCanvas trip file (tripcanvas-trip v1, checksum verified, 843 bytes): 2 days in Kyoto.
2 days in Kyoto for 2 (balanced pace, mid budget).
Estimated total: $570, about $143 per person per day.
Day 1 - Kyoto: Fushimi, Higashiyama & more. 09:00 Fushimi Inari Taisha; 11:50 Kiyomizu-dera; 13:40 Nishiki Market; 18:00 Gion District
```

and the rest is identical to `plan_trip` for the same arguments, down to the trip `id`, warnings and
left-out items. Bad files are a plain error result, never a crash: not JSON (`The trip file is not
valid JSON.`), another format or version, a missing or unknown field, a value out of range, an
unknown city or sight (`Not in the TripCanvas dataset yet: Atlantis.`), a file over the size limit,
or a changed value (`Checksum mismatch: the file was changed or damaged after it was exported
(expected sha256:..., found sha256:...).`).

## `get_destination`: Kyoto (first lines)

```
Kyoto, Japan: A thousand years of temples, gardens and geisha lanes in Japan's old imperial capital.
Best months: March, April, May, October, November. Recommended stay: 2 to 4 days.
Per person per day (room shared by two): budget $67, mid $172, luxury $605.
Average highs by month (C): 9, 10, 14, 20, 25, 28, 32, 33, 29, 23, 17, 11. Rainy days: 7, 8, 11, 10, 11, 13, 13, 9, 11, 9, 7, 7.
Currency JPY; languages: Japanese; time zone Asia/Tokyo; airport KIX.

Sights:
- Fushimi Inari Taisha (temple, 2.5 h, free, best in the morning): Thousands of vermilion torii gates climbing Mt Inari; start before 8am, the full loop takes about two hours.
- Kinkaku-ji (Golden Pavilion) (temple, 1 h, $3.50, best in the morning): Zen temple whose top two floors are covered in gold leaf, reflected in a pond; a one-way path, about 45 minutes.
```

The full record (coordinates, tags, closing days) is in the tool's structured content.

## `compare_trips`: Tokyo and Kyoto (6 days, April) against Lisbon and Porto (5 days, May)

```
Trip comparison (A = 6 days in Tokyo & Kyoto; B = 5 days in Lisbon & Porto). Differences are A minus B.

| | A | B | A - B |
|---|---|---|---|
| Trip | 6 days in Tokyo & Kyoto | 5 days in Lisbon & Porto | |
| Cities | Tokyo, Kyoto | Lisbon, Porto | |
| Days | 6 | 5 | +1 |
| Sights | 22 | 15 | +7 |
| Inter-city travel | 1 leg: train 2.7 h | 1 leg: train 3.4 h | -0.7 h |
| Budget total / per person | $1,043 / $522 | $774 / $387 | +$269 / +$135 |
| Mid total / per person | $2,067 / $1,034 | $1,458 / $729 | +$609 / +$305 |
| Luxury total / per person | $6,077 / $3,039 | $3,502 / $1,751 | +$2,575 / +$1,288 |
| First city best months | Tokyo: March, April, May, October, November | Lisbon: April, May, June, September, October | |
| First city climate | Tokyo: best in March, April, May, October, November; highs 10 to 31°C, 5 to 12 rainy days a month; in April about 19°C with 10 rainy days. | Lisbon: best in April, May, June, September, October; highs 15 to 29°C, 1 to 11 rainy days a month; in May about 22°C with 6 rainy days. | |

Cheaper per person per day (mid tier): B, $146 vs $172 ($26 a day less).
Cheaper in total (mid tier): B, $1,458 vs $2,067 ($609 less).
Inter-city travel time: B has 0.7 h more (3.4 h vs 2.7 h).
Sights: A has more, 22 vs 15 (+7).
Length: A is longer, 6 days vs 5.
```

The same figures are in `structuredContent` (`a`, `b` and `differences`; differences are A minus B).

## `day_trips`: day trips by train from Florence within 3 h one way

```
Day trips by train from Florence, within 3 h one way, fastest first. Round-trip hours are two one-way legs, assuming a same-day return; the rail graph holds typical durations, not a timetable, so check the timetable for departure times and the last train back.
1. Rome, Italy. 1.5 h by train one way, 3 h round trip, direct. Top sights: Colosseum and Roman Forum (rome-colosseum), Vatican Museums and Sistine Chapel (rome-vatican-museums), St Peter's Basilica (rome-st-peters-basilica), Pantheon (rome-pantheon), Trevi Fountain (rome-trevi-fountain).
2. Milan, Italy. 1.9 h by train one way, 3.8 h round trip, direct. Top sights: Milan Cathedral (milan-cathedral), Santa Maria delle Grazie (The Last Supper) (milan-santa-maria-delle-grazie), Galleria Vittorio Emanuele II (milan-galleria), Sforza Castle (milan-sforza-castle), La Scala (milan-la-scala).
3. Venice, Italy. 2.1 h by train one way, 4.2 h round trip, direct. Top sights: Piazza San Marco (venice-piazza-san-marco), St Mark's Basilica (venice-st-marks-basilica), Doge's Palace (venice-doges-palace), Rialto Bridge (venice-rialto-bridge), Gondola Ride (venice-gondola-ride).
4. Naples, Italy. 2.8 h by train one way, 5.6 h round trip, direct. Top sights: Pompeii (naples-pompeii), National Archaeological Museum (naples-archaeological-museum), Spaccanapoli (naples-spaccanapoli), Cappella Sansevero (naples-cappella-sansevero), Castel dell'Ovo (naples-castel-dell-ovo).
```

The same figures are in `structuredContent` (`from`, `maxHours`, `trips`: `city`, `country`, `hours`, `roundTripHours`, `route` with the change cities, empty for a direct train, and `sights` as `{ id, name }`). Round-trip hours are twice the one-way time: a day trip goes out and comes back the same day. The rail graph times typical services, not a timetable, so check the timetable for the first and last train back.

## `find_sight`: find "Sacre Coeur" across every city

```
Sights matching "Sacre Coeur" (2):
1. Sacre-Coeur and Montmartre (paris-sacre-coeur-montmartre), Paris, France.
2. Sacré-Cœur Cathedral (algiers-sacre-coeur), Algiers, Algeria.
```

The same matches are in `structuredContent` (`query`, `city`, `matches`: `id`, `name`, `city`, `country`). Case, accents and punctuation are ignored and small typos are tolerated; exact names come first, then prefix and substring hits, then by city name. Pass `city` to narrow the search to one city. With no match the text names up to 3 close suggestions instead (`No sight matches "Louvre Pyramid". Did you mean: ...?`).

## `nearby_sights`: sights near Kyoto within 150 km (first 5)

```
Sights near Kyoto within 150 km from other cities, nearest first (showing 5 of 28):
1. Minoo Park and Waterfall (osaka-minoo-park), Osaka, Japan. 32.2 km from Kyoto, 0.5 h by train.
2. Heijō Palace (nara-heijo-palace), Nara, Japan. 35.7 km from Kyoto, 0.6 h by train.
3. Tōdai-ji (nara-todai-ji), Nara, Japan. 36.4 km from Kyoto, 0.6 h by train.
4. Mount Wakakusa (nara-mount-wakakusa), Nara, Japan. 36.5 km from Kyoto, 0.6 h by train.
5. Isui-en (nara-isui-en), Nara, Japan. 36.8 km from Kyoto, 0.6 h by train.
Distances are straight-line from the city centre to each sight; train hours are typical durations from the rail graph, not a timetable, and are shown only where a rail link exists.
```

The same figures are in `structuredContent` (`city` as `{ name, country }`, `radiusKm`, and `sights` as `{ id, name, city, country, distanceKm, trainHours? }`, nearest first). `radiusKm` defaults to 150 (1 to 1000) and `limit` to 15 (at most 50); the city's own sights are left out, and `trainHours` is omitted when the rail graph has no link between the two cities. Nothing in range is an empty list with a message (`No sights from other cities are within 1 km of Kyoto. Try a larger radius (up to 1000 km).`), not an error.
## `packing_list`: Tokyo and Kyoto (6 days, April)

```
Packing list for 6 days in Tokyo and Kyoto, April.
Climate used: Tokyo in April: average high 19°C, 10 rainy days; Kyoto in April: average high 20°C, 10 rainy days.

- Clothing layers: Light layers (t-shirt, long-sleeve top and a light jacket) — Tokyo in April has an average high of 19°C; Kyoto in April has an average high of 20°C.
- Rain gear: Umbrella or packable rain jacket — Tokyo in April has 10 rainy days; Kyoto in April has 10 rainy days.
- Trip basics: Passport, ID and booking confirmations — Trip of 6 days in Tokyo and Kyoto for 2 travellers.
- Trip basics: Day bag and comfortable walking shoes — Balanced pace, about 1.8 km of walking a day.
- Trip basics: Sleepwear and toiletries — 5 nights away over 6 days.

Climate figures are monthly averages from the offline dataset, not a forecast.
```

The same figures are in `structuredContent` (`days`, `cities` as `{ city, month, avgHighC, rainyDays }`, one entry per city and month the trip covers, and `categories` as `{ name, items: [{ item, why }] }`). A trip that crosses into a new month lists the city again for that month; a request with neither `startDate` nor `month`, or a month the dataset has no climate figures for, is an error naming what is missing.

## `best_months`: when to go to Tokyo and Kyoto, April, May, October and November

```
Best months for Tokyo and Kyoto, for a 7-day trip, best first:
1. November — Tokyo 17°C, 8 rainy days; Kyoto 17°C, 7 rainy days; score 7.6/10
2. April — Tokyo 19°C, 10 rainy days; Kyoto 20°C, 10 rainy days; score 7.5/10
3. October — Tokyo 22°C, 11 rainy days; Kyoto 23°C, 9 rainy days; score 7.5/10
4. May — Tokyo 23°C, 11 rainy days; Kyoto 25°C, 11 rainy days; score 7.3/10
Best month: November, score 7.6/10.
Score: 10 minus 0.5 per °C the average high is outside 18-26°C and 0.25 per rainy day, averaged across the cities, rounded to one decimal; higher is better.
Climate figures are monthly averages from the offline dataset, not a forecast.
```

The same figures are in `structuredContent` (`cities` as `{ name, country }`, and `months` as `{ month, name, score, cities: [{ name, avgHighC, rainyDays }] }`, best first; ties stay in calendar order). Without `months` all twelve are ranked; `days` (default 7) only frames the answer. An unknown city is an error with close matches.
## `budget_breakdown`: Tokyo and Kyoto (6 days, April), mid tier

```
Budget breakdown (Mid tier): $2,067 total, $1,034 per person, $172 per person per day.

| Category | Amount | % of total |
|---|---:|---:|
| Stay | $830 | 40.2% |
| Food | $690 | 33.4% |
| Activities | $297 | 14.4% |
| Local transport | $144 | 7.0% |
| Between cities | $106 | 5.1% |

By city:
- Tokyo: $1,083
- Kyoto: $984

Other tiers for the same trip:
- Budget: $1,043 total
- Luxury: $6,077 total
```

The same figures are in `structuredContent` (`tier`, `total`, `perPerson`, `perPersonPerDay`, `categories` as `{ name, amount, percent }` largest first, `byCity` as `{ name, total }`, and `alternatives`, the total in every tier). Pass `tier` (`budget`, `mid` or `luxury`) to override the tier `plan_trip` would pick from `style`, `budgetUSD` or its mid default; the text then lists the other two tiers. The categories always sum to the total and the per-city totals to the total.

## `suggest_trip`: where to go in April for 7 days, 2 travellers, $2,500, Japan

```
Where to go in April for 7 days (2 travellers, mid tier, budget $2,500, region Japan):
1. Hiroshima, Japan — score 12.77. April is among its best months. Estimated $2,162 for 7 days for 2 travellers at mid tier, within your $2,500 budget. Suggested cities: Hiroshima and Osaka. Top sights: Hiroshima Peace Memorial Park, Atomic Bomb Dome, Hiroshima Peace Memorial Museum.
2. Osaka, Japan — score 12.75. April is among its best months. Estimated $2,192 for 7 days for 2 travellers at mid tier, within your $2,500 budget. Suggested cities: Osaka and Kyoto. Top sights: Osaka Castle, Dotonbori, Universal Studios Japan.
3. Kyoto, Japan — score 12.73. April is among its best months. Estimated $2,212 for 7 days for 2 travellers at mid tier, within your $2,500 budget. Suggested cities: Kyoto and Osaka. Top sights: Fushimi Inari Taisha, Kinkaku-ji (Golden Pavilion), Kiyomizu-dera.
4. Tokyo, Japan — score 12.66. April is among its best months. Estimated $2,305 for 7 days for 2 travellers at mid tier, within your $2,500 budget. Suggested cities: Tokyo and Hakone. Top sights: Senso-ji Temple, Shibuya Crossing, Meiji Shrine.
5. Nara, Japan — score 12.26. April is among its best months. Estimated $2,170 for 7 days for 2 travellers at mid tier, within your $2,500 budget. Suggested cities: Nara and Kyoto. Top sights: Tōdai-ji, Nara Park, Kasuga-taisha.
Costs are mid-tier planning estimates for the suggested cities for the whole party, including stay, food, local transport, activities and travel between the cities.
```

The same figures are in `structuredContent` (`query` as `{ month, monthName, days, travellers, budget?, region?, interests }`, and `destinations` as `{ id, name, country, region, score, bestMonth, bestMonths, estimatedCost, budgetFit, sights, cities, reason }`, higher score first, ties by name). `month` takes 1-12 or a month name; `days` defaults to 7 (1 to 21); `travellers` defaults to 2 (1 to 6); `region` takes a continent or area or a country (an interest word such as `beach` is read as an interest); `interests` takes a list or text. A `budget` keeps only destinations whose mid-tier estimate fits (and scores more headroom a little higher); when nothing fits, the cheapest come back with `budgetFit: false` and a note. An unknown month, bad input or an unknown region is an error with a clear message.

## `fit_budget`: can Tokyo and Kyoto for 6 days be done for $1,900 for 2 travellers?

```
Budget fit: $1,900 target for 6 days in Tokyo and Kyoto (2 travellers, balanced tier).
Total $2,067 — $167 over budget ($84 per person).
Options to close the gap (each total is the whole party, from plan_trip):
1. Switch to budget style: Use the budget tier instead of the balanced (mid) tier for the same cities and days. Total $1,043 (saves $1,024, $512 per person) — fits, $857 under budget ($429 per person).
2. Budget style, 1 day shorter: Use the budget tier and drop 1 day from Kyoto (3 → 2 days). Total $916 (saves $1,151, $576 per person) — fits, $984 under budget ($492 per person).
3. Balanced style, 1 day shorter: Drop 1 day from Kyoto (3 → 2 days). Total $1,759 (saves $308, $154 per person) — fits, $141 under budget ($71 per person).
4. Balanced style, leave out the 5 priciest sights: Leave out 5 paid sights: Pontocho Alley ($40), Shinjuku Golden Gai ($25), Tsukiji Outer Market ($20), Nishiki Market ($15), Tokyo Skytree ($15). Total $1,885 (saves $182, $91 per person) — fits, $15 under budget ($8 per person).
Totals are planning estimates from plan_trip for the whole party, including stay, food, local transport, activities and travel between cities.
Months are not priced in the dataset (there are no month-by-month costs), so a different month is not offered as a saving.
```

The same figures are in `structuredContent` (`kind: "fit"`, `target`, `total`, `perPerson`, `gap`, `perPersonGap`, `headroom`, `perPersonHeadroom`, `fits`, `travellers`, `days`, `cities` as `{ id, name, days }`, and `options` as `{ kind, label, changes, total, perPerson, saving, perPersonSaving, fits }`, plus `notes` when over budget). `budgetUSD` is required and must be positive; a string such as `"$1,900"` also works. Each option's `total` is a `planTrip` total: `budget-style` is the `budget` tier for the same trip, `budget-shorter` the budget tier one day fewer (never below the cities' minimum days), `mid-shorter` the balanced tier with days dropped from the longest city one at a time until it fits or the minimums are reached, and `mid-drop-sights` the balanced tier with the priciest optional paid sights left out through `avoid` until it fits or none are left, offered only when that costs less than the balanced plan (must-see sights and the caller's `avoid` are kept). A cheaper month is not offered: the dataset has no month-by-month prices, and a note says so. When the balanced total is at or under the target, `fits` is true, `gap` is 0 and `options` is empty. Invalid budgets and unknown cities are errors with a clear message.

## `check_trip`: does 3 days in Beijing at a packed pace actually work?

```
1 warning, 1 info — fix these before booking.

Day 2
  warning (too-packed): Day 2 in Beijing has 11 h of sightseeing (09:00–22:35) — too packed for a packed pace.
  info (late-end): Day 2 in Beijing ends at 22:35 — a very late finish.
```

A clean trip needs no fixing, and its whole text is the summary, the line below and the data note:

```
0 warnings, 0 info — the plan works.

No problems found.
```

The same facts are in `structuredContent`: `kind: "check"`, `ok` (true when there are no warnings; `info` issues do not fail the plan), `counts` as `{ warnings, info, total }`, and `issues`, each `{ severity, code, message }` with `day` when it is about a day and `sight` when it is about a sight. The codes are `too-packed` (more than 10 h of sightseeing, or more than 8 h at a relaxed pace), `early-start` (first stop before 07:00) and `late-end` (last stop after 22:00), `closed-sight` (a sight usually closed on the weekday it is planned; only checked when a `startDate` is given), `empty-day` (no sights that day), `travel-heavy` (more than 6 h of inter-city travel on one day), `duplicate-sight`, `must-see-unplaced` (a `mustSee` the planner could not place) and `over-budget` (the total over `budgetUSD` when given, planned as for `plan_trip`). `check_trip` takes the same arguments as `plan_trip`; unknown cities and bad input are errors as for `plan_trip`. Only what the dataset supports is checked: there are no opening hours beyond the closed weekdays, no ticket availability, no seasonal closures and no day-trip driving hours.

## `optimize_order`: best order for Florence, Rome and Venice

```
Best order for Rome, Florence and Venice (7 days, 2 travellers, balanced pace, mid tier):
Your order: Florence → Rome → Venice — 6.3 h, $184 for 2 travellers ($92 per person).
Best order: Rome → Florence → Venice — 4.6 h, $142 for 2 travellers ($71 per person).
Saving: 1.7 h and $42 ($21 per person).
Legs of the best order (per person, mid tier):
1. Rome → Florence: train, 2.0 h, $37.
2. Florence → Venice: train, 2.6 h, $34.
Travel hours and costs come from the same leg builder plan_trip uses (mid tier; leg costs per person, savings for the whole party). Every order of the cities is checked; ties go to the alphabetical order.
```

The same figures are in `structuredContent` (`kind: "order"`, `inputOrder`, `bestOrder`, `inputTravelHours`, `bestTravelHours`, `savingHours`, `savingCostUSD` for the party, `savingCostPerPersonUSD`, `inputCostUSD`, `bestCostUSD`, `legs` as the planner's leg objects with their per-person mid-tier `costUSD` and the round trip's return leg last and flagged `return`, `roundTrip`, `travellers`, `days`, `pace`, plus `start` and `notes` when they apply). `cities` takes 2 to 8 names or ids (a list or text like "Florence, Rome and Venice"), resolved like `plan_trip`; every order is checked (8! = 40,320 at most, 7! with a `start` city) and ties go to the alphabetically first order. When the given order is already the best (or as fast as the best) the text says so. Unknown cities, fewer than 2 or more than 8 cities and a `start` city not in the list are clear errors.

## `collection`: temple sights in Kyoto and Tokyo

```
Temple sights in Kyoto and Tokyo, grouped by city, must-see first (9):
Kyoto, Japan
- Fushimi Inari Taisha (kyoto-fushimi-inari), temple, must-see, free — Thousands of vermilion torii gates climbing Mt Inari; start before 8am, the full loop takes about two hours.
- Kinkaku-ji (Golden Pavilion) (kyoto-kinkakuji), temple, must-see, $3.50 entry — Zen temple whose top two floors are covered in gold leaf, reflected in a pond; a one-way path, about 45 minutes.
- Kiyomizu-dera (kyoto-kiyomizudera), temple, must-see, $3.50 entry — Hillside temple with a wooden stage built without nails; approach through the Sannenzaka lanes, opens at 6am.
- Ginkaku-ji (Silver Pavilion) (kyoto-ginkakuji), temple, $3.50 entry — Zen temple with a moss garden and raked sand cone at the north end of the Philosopher's Path; quietest right at opening.
- Ryoan-ji (kyoto-ryoanji), temple, $4 entry — Zen temple known for its rock garden of 15 stones on raked gravel; about 20 minutes on foot from Kinkaku-ji.
- Tenryu-ji (kyoto-tenryuji), temple, $3.50 entry — Zen temple with a 14th-century pond garden; its north gate opens straight into the Arashiyama bamboo grove.
Tokyo, Japan
- Meiji Shrine (tokyo-meiji-shrine), temple, must-see, free — Shinto shrine in a 70-hectare planted forest beside Harajuku; the gravel walk from the torii takes 10 minutes.
- Senso-ji Temple (tokyo-sensoji), temple, must-see, free — Tokyo's oldest temple, reached via the Nakamise stall street; arrive before 9am or after dark for thinner crowds.
- Kamakura Great Buddha (Kotoku-in) (tokyo-kamakura-great-buddha), temple, $2 entry — 11 m bronze Buddha cast in 1252, about an hour south by JR; pair it with Hase-dera temple, a five-minute walk away.
Must-see means one of the first three sights listed for its city in the dataset (the most iconic; the top-three rule suggest_trip uses). Prices are per-person entry costs; free means an entry cost of $0.
Costs and times are planning estimates from an offline dataset, not live prices. 2831 of 2843 sights and 145 of 145 train connections are checked against a published source; the rest are unverified estimates.
```

The same figures are in `structuredContent` (`query` as `{ cities?, category?, interest?, free, limit }`, `total`, `count`, and `sights` as `{ id, name, city, country, category, description?, price?, mustSee }`, plus `dataQuality`). `cities` takes 1 to 6 cities as names or ids, a list or text, resolved like destinations; omit it for all cities (then `query.cities` is absent). `category` must be one of the dataset's sight categories (landmark, museum, food, nature, viewpoint, neighborhood, market, experience, nightlife, beach, temple) and `interest` one of its tags (food, culture, history, nature, beach, adventure, nightlife, art, architecture, shopping, family, romance, wellness, hiking, wildlife, city, budget, luxury, photography, music); case and plurals are fine (`Museums` is museum), and anything else is an error listing the accepted words. `free: true` keeps only sights whose entry cost is $0 where the data has a price. `limit` is 1 to 50 (default 20). The ranking is deterministic — must-see first (one of the first three sights listed for its city in the dataset), then by city name and sight name — and the text is grouped by city, must-see first within each. `description` is the sight's one-line blurb (or its tags when there is no blurb), and `price` is the per-person entry cost when the data has one. Unknown cities, categories and interests are errors; no matching sights is an empty list with a `No sights match: ...` message, not an error.

## `rail_options`: getting from London to Paris by rail

```
Rail options from London to Paris, direct links first, then one-change routes, fastest first:
1. Direct: London to Paris, 2.3 h, 344 km. No change of train.
2. One change at Brussels: London to Brussels (2 h), then Brussels to Paris (1.4 h); 4.2 h on the rails including 45 min for the change, 582 km. Allow about 45 min for the change at Brussels. 1.9 h slower than the direct service.
3. One change at Amsterdam: London to Amsterdam (4 h), then Amsterdam to Paris (3.3 h); 8.1 h on the rails including 45 min for the change, 788 km. Allow about 45 min for the change at Amsterdam. 5.8 h slower than the direct service.
Hours are typical durations for the fastest regular direct services on the rail graph plus 45 min for each change of train, not a live timetable; distances are straight-line city-centre distances along the route, not track length. Check the timetable before booking.
Costs and times are planning estimates from an offline dataset, not live prices. 2831 of 2843 sights and 145 of 145 train connections are checked against a published source; the rest are unverified estimates.
```

The same figures are in `structuredContent` (`kind: "rail-options"`, `status`, `from` and `to` as `{ id, name, country? }` or `{ id, name, hub: true }` for a rail hub, `limit`, `options`, `totalOneChange`, `fastest` when the graph's fastest route needs two or more changes, and `notes`, plus `dataQuality`). Each option has `changes` (0 or 1), `via` (the change cities), `legs` (`{ from, to, hours, km }`), `hours` (direct services plus 45 min per change), `km` (the legs' straight-line distances summed) and `notes` (where to change, how much faster or slower than the direct service, whether the change is a hub). `from` and `to` take destination names, ids and aliases, or a rail hub (Frankfurt, Verona, Hamburg, Vigo, Visp, Tsuruga, Delhi, Taichung, Tainan, Kaohsiung, Hualien); an unknown city is an error with close matches. `limit` is 1 to 10 (default 5) and caps the one-change routes only; direct links are always listed. Same city is a plain message, not an error (`status: "same-city"`). With no direct link and no one-change route the text gives the fastest route on the rail graph when it needs more changes (`status: "changes-only"`, `fastest`); with no route at all (different rail networks, or a city not on the rail network) it says what the dataset carries and which places the rail graph reaches from each end (`status: "no-route"`). Every leg is a shipped direct link with its sourced hours; nothing is invented.
## `compare_destinations`: Berlin, Tokyo and Porto side by side

```
Destination comparison: Berlin (Germany), Tokyo (Japan) and Porto (Portugal).

|  | Berlin | Tokyo | Porto |
|---|---|---|---|
| Country | Germany | Japan | Portugal |
| Per person per day, budget / mid / luxury | $80 / $197 / $520 | $73 / $187 / $595 | $57.50 / $135 / $345 |
| Best months | May, June, July, August, September | March, April, May, October, November | April, May, June, September, October |
| Sights | 16 | 14 | 12 |
| Top sights | Brandenburg Gate (landmark), Reichstag Building (landmark), Memorial to the Murdered Jews of Europe (landmark) | Senso-ji Temple (temple), Shibuya Crossing (landmark), Meiji Shrine (temple) | Ribeira (neighborhood), Dom Luis I Bridge (landmark), Livraria Lello (experience) |
| Tags | history, art, culture, nightlife, food, city | food, culture, city, shopping, nightlife, architecture, family | food, culture, history, architecture, city, photography, budget |

Which fits what:
- Cheapest per person per day (mid tier): Porto at $135 (Berlin $197, Tokyo $187).
- Most sights: Berlin (16).
- Most best months: Berlin, Tokyo and Porto, tied at 5.
- Best months for all of them: May.
- Shared tags: culture, food, city.
- Tags only one destination has: Berlin — art; Tokyo — shopping, family; Porto — photography, budget.
Costs are per person per day in USD with a room shared by two. Top sights are the first three sights the dataset lists for each destination.
Costs and times are planning estimates from an offline dataset, not live prices. 2831 of 2843 sights and 145 of 145 train connections are checked against a published source; the rest are unverified estimates.
```

The same figures are in `structuredContent` (`kind: "compare-destinations"`, `destinations` and `fits`, plus `dataQuality`). `destinations` takes 2 to 4 names or ids (a list or text like "Berlin, Tokyo and Porto"), resolved like `plan_trip`: ids, names, aliases and small typos work; a repeated destination is kept once with a note; an unknown one is a `PlanError` with close matches (`Not in the TripCanvas dataset yet: Atlantis. Did you mean: Athens, Lucerne, Tunis?`); fewer than 2 or more than 4 destinations are clear errors (the schema also refuses a list of more than 4 or a name over 200 characters). Each destination carries `id`, `name`, `country`, `region`, `perPersonPerDayUSD` (`{ budget, mid, luxury }`, the `dailyPerPerson` figures `get_destination` shows: a room shared by two, plus any nightly visitor fee), `bestMonths` (1-12), `bestMonthsText`, `sightCount`, `topSights` (the first three sights the dataset lists for it, each `{ id, name, category, price? }`, the same top-three rule `suggest_trip` and `collection` use) and `tags`. `fits` holds `cheapestPerDay` (`{ names, perPersonPerDayUSD, tier: "mid" }`, ties kept), `mostSights` (`{ names, count }`), `mostBestMonths` (`{ names, count }`), `sharedBestMonths`, `sharedTags` and `uniqueTags` (`[{ name, tags }]`, tags only that one destination carries). The table escapes any pipe in a name, and the text closes with the same costs note and disclaimer every tool ends with.
## `day_plan`: day 2 of 3 in Rome, dated Tuesday 4 May 2027

```
Day 2 of 3 in Rome, Italy, Tue 2027-05-04: Vatican, Centro Storico & more
Starts 09:00, ends 19:00. 4 sights, 7 h sightseeing, 3.2 km walked, $27 in entry fees.
09:00-12:30 Vatican Museums and Sistine Chapel (rome-vatican-museums, museum; usually closed on Sundays; open on this date; best in the morning)
   -> 0.48 km, 6 min walk from Vatican Museums and Sistine Chapel
   Lunch 12:40-13:40: An hour left free around noon before the next sight (the planner's lunch gap).
13:40-15:10 St Peter's Basilica (rome-st-peters-basilica, landmark; best in the morning)
   -> 1.62 km, 15 min transit from St Peter's Basilica
15:25-16:25 Piazza Navona (rome-piazza-navona, landmark)
   -> 1.1 km, 15 min walk from Piazza Navona
   Dinner 17:00-18:00: The hour before the evening stop: the planner holds evening sights until 18:00 and nightlife until 20:00.
18:00-19:00 Spanish Steps and Pincio Terrace (rome-spanish-steps-pincio, viewpoint; best in the evening)
Times follow the planner's rules: a day starts at 09:00 (or when you are free after an arrival journey), morning sights come first, an hour is left around noon for lunch, and evening sights start no earlier than 18:00 (nightlife 20:00). Legs are straight-line between the dataset's coordinates: under 1.2 km on foot at 4.5 km/h, otherwise 10 minutes plus 22 km/h for transit. The dataset has no opening hours beyond closed weekdays and fixed start times, so check current hours before you go.
```

The same figures are in `structuredContent` (`kind: "day-plan"`, `mode` `trip-day` or `city-day`, `city`, `day`, `totalDays`, `date?`, `weekday?`, `pace`, `title`, `startsAt`, `endsAt?`, `stops`, `meals`, `walkKm`, `sightseeingHours`, `costUSD`, `travel?`, `returnTravel?`, `dayTrip?`, `dropped`, `notes`, plus `dataQuality`). Each stop is `{ poiId, name, category, arrive, depart, durationHours, costUSD, slot, neighborhood?, blurb, mustSee?, leg?, hoursNote?, meal? }`: its arrival and departure times are the planner's own stop times, `leg` is the straight-line walk (under 1.2 km at 4.5 km/h) or transit (10 min + 22 km/h) from the previous stop, and `hoursNote` carries the dataset's closed weekdays, fixed start time and best time of day. `meals` holds the lunch and dinner slots from the planner's rules: the one-hour lunch gap before a noon sight (or a food or market stop at noon, `kind: "stop"`), and a dinner hour before the evening stop (the planner holds evening sights until 18:00 and nightlife until 20:00) or after the last stop from 18:00.

## `day_plan`: Florence on Monday 3 May 2027, closed sights dropped and replaced

```
Day plan for Florence, Italy, Mon 2027-05-03: Duomo, Centro Storico & more
Starts 09:00, ends 19:00. 3 sights, 4 h sightseeing, 1.7 km walked, $33 in entry fees.
09:00-11:30 Florence Cathedral (Duomo) (florence-duomo, landmark; best in the morning)
   -> 0.61 km, 8 min walk from Florence Cathedral (Duomo)
11:40-12:10 Ponte Vecchio (florence-ponte-vecchio, landmark)
   -> 1.11 km, 15 min walk from Ponte Vecchio
   Lunch 12:25-13:25: An hour left free around noon before the next sight (the planner's lunch gap).
   Dinner 17:00-18:00: The hour before the evening stop: the planner holds evening sights until 18:00 and nightlife until 20:00.
18:00-19:00 Piazzale Michelangelo (florence-piazzale-michelangelo, viewpoint; best in the evening)
Dropped because closed: Uffizi Gallery, usually closed on Mondays; Galleria dell'Accademia, usually closed on Mondays.
Replaced Uffizi Gallery (closed on Mondays) with Ponte Vecchio.
Replaced Galleria dell'Accademia (closed on Mondays) with Piazzale Michelangelo.
Times follow the planner's rules: a day starts at 09:00 (or when you are free after an arrival journey), morning sights come first, an hour is left around noon for lunch, and evening sights start no earlier than 18:00 (nightlife 20:00). Legs are straight-line between the dataset's coordinates: under 1.2 km on foot at 4.5 km/h, otherwise 10 minutes plus 22 km/h for transit. The dataset has no opening hours beyond closed weekdays and fixed start times, so check current hours before you go.
```

With a date (`startDate` for a trip, `date` for a city), sights usually closed on that weekday are dropped from the day and named under `dropped` (reason `closed`, with the weekday; a must-see closed on its only day is included), and the next open sights from the same city fill the gaps, each replacement noted. Sights that would run past midnight are dropped too (reason `time`). Without a date, nothing is dropped and the notes say closing days were not checked. `day` picks the day of a trip planned from `destinations` (default 1); `city` plans one day in that city. An unknown city, a `city` that names two or more places, both or neither of `city` and `destinations`, a `day` outside the trip, and `days` or `day` above 1 with `city` are clear errors.

## `walking_tour`: a 3-hour walking tour of Rome

```
Walking tour of Rome, Italy: 3 sights, 4.31 km on foot, 0.86 h walking + 2 h at sights = 2.86 h of a 3 h budget.
Start and end: Rome centre (41.9028, 12.4964).
1. Trevi Fountain (rome-trevi-fountain), landmark, 0.5 h visit. 1.1 km, 13 min walk from Rome centre.
2. Spanish Steps and Pincio Terrace (rome-spanish-steps-pincio), viewpoint, 1 h visit. 0.57 km, 7 min walk from Trevi Fountain.
3. Pantheon (rome-pantheon), landmark, 0.5 h visit. 0.96 km, 12 min walk from Spanish Steps and Pincio Terrace.
Return: 1.68 km, 20 min walk back to Rome centre.
Left out: 11 sights not within the 3 h budget (Piazza Navona, Campo de' Fiori Market, Capitoline Museums, Trastevere, Aventine Hill and the Orange Garden, Colosseum and Roman Forum, St Peter's Basilica, Vatican Museums and Sistine Chapel, Borghese Gallery, Basilica of St John Lateran, Ostia Antica).
Distances are straight-line between the dataset's shipped coordinates at 5 km/h, so real streets will be a little longer; visit time is each sight's typical duration from the dataset. The loop starts and ends at the city centre.
Costs and times are planning estimates from an offline dataset, not live prices. 2831 of 2843 sights and 145 of 145 train connections are checked against a published source; the rest are unverified estimates.
```

The same figures are in `structuredContent` (`city` as `{ id, name, country }`, `hours`, `speedKmh`, `start` and `end` as `{ name, lat, lon }` of the city centre, `stops` as `{ id, name, category, visitHours, walkKm, walkMinutes }`, `returnLeg` as `{ walkKm, walkMinutes }` when there are stops, `totals` as `{ sights, distanceKm, walkHours, visitHours, totalHours }`, `leftOut` as `{ id, name, reason }` with reason `time`, `limit` or `no-coordinates`, and `notes` when they apply, plus `dataQuality`). `city` resolves like `plan_trip`'s destinations (names, ids, aliases, small typos); an unknown city is an error with close matches. `hours` is the budget for the whole loop, 0.25 to 12 (default 3): starting and ending at the city centre, each step goes to the nearest unvisited sight whose leg out, typical visit time (the sight's `durationHours`) and walk back still fit. At most 8 sights; any others are named as left out (not enough time, or over the cap). A sight with no usable coordinates is left out as `no-coordinates`, and a city with no sights is an empty tour with a note. A budget too small for any sight is an empty tour whose note names the quickest round trip and the smallest budget that works — not an error. Distances are straight-line (haversine) at 5 km/h, so real streets are longer; there are no opening hours, transit or road-following directions.
## `split_costs`: $100 among Ana, Ben and Cy, Ana paid it all

```
Split of $100 among 3 travellers, equal shares:

- Ana: share $33.34, paid $100 — is owed $66.66
- Ben: share $33.33, paid $0 — owes $33.33
- Cy: share $33.33, paid $0 — owes $33.33

Settle up in 2 transfers:
- Ben pays Ana $33.33
- Cy pays Ana $33.33

Amounts are in US dollars. All arithmetic is in whole cents: leftover cents go to the largest fractional remainders, ties to the earlier traveller in the list, so the shares always add up to the total.
```

The same figures are in `structuredContent` (`totalCents`, `totalUSD`, `categories?` as `{ name, cents }`, `travellers` as `{ name, weight, shareCents, paidCents, balanceCents, status }`, `paymentsRecorded` and `transfers` as `{ from, to, cents }`, plus `dataQuality`). Every amount is in integer cents: the hundred dollars here is `totalCents: 10000`, the three shares are `3334`, `3333` and `3333` — the leftover cent goes to the largest fractional remainder, ties to the earlier traveller in the list — and the balances `6666`, `-3333`, `-3333` add up to zero. `status` is `owes`, `owed` or `settled`; `balanceCents` is `paidCents - shareCents`. `total` (a number or text such as `"$1,200.50"`) and `categories` (1 to 20 `{ name?, amount }` parts that are added up) are alternatives, not both. `travellers` is a list of names, text like `"Ana, Ben and Cy"`, or a count (numbered Traveller 1, Traveller 2, ...); names must be different. Optional `shares` gives custom weights by name (`{"Ana": 2}` means a 2:1:1 split; a traveller not listed counts as 1 and weight 0 pays nothing) and optional `paidBy` gives who paid how much by name (unlisted travellers paid 0; the amounts must add up to the total). Without `paidBy` nobody has paid: each traveller owes their share and `transfers` is empty. With `paidBy` the settle-up transfers clear the largest debtor against the largest creditor first (ties to the earlier traveller), at most one transfer fewer than travellers with a balance.
## `phrasebook`: 13 phrases for Kyoto, Japan

```
Essential phrases for Kyoto, Japan: Japanese (日本語), 13 phrases.
- Hello — こんにちは (konnichiwa)
- Please — お願いします (onegaishimasu)
- Thank you — ありがとうございます (arigatō gozaimasu)
- Yes — はい (hai)
- No — いいえ (iie)
- Excuse me — すみません (sumimasen)
- Sorry — すみません (sumimasen)
  Sumimasen covers both "sorry" and "excuse me"; ごめんなさい (gomen nasai) is a more direct apology.
- Goodbye — さようなら (sayōnara)
- How much is this? — いくらですか？ (ikura desu ka?)
- Where is the toilet? — トイレはどこですか？ (toire wa doko desu ka?)
- Help! — 助けてください！ (tasukete kudasai!)
- Water — 水 (mizu)
- Food — 食べ物 (tabemono)

Phrases come from a short offline traveller table (13 per language). Romanisation is a simplified reading guide: for languages written in Latin letters it repeats the phrase, and a note flags the main exceptions. Check a phrasebook or a local speaker before relying on a phrase for anything important.
```

The same phrases are in `structuredContent` (`destination` as `{ id, name, country }`, `country`, `covered`, and `languages` as `{ code, name, nativeName, script, phrases: [{ id, english, local, romanization, note? }] }`, plus `dataQuality`). `destination` takes a city name, id or alias, resolved like destinations; a country name picks its best-covered city and a note says so. Multi-language countries list every language the table has, primary first (German, French and Italian for Switzerland; Arabic and French for Morocco), with a `countryNote` and any `notCovered` local languages the table lacks; a country with no entry returns `covered: false`, `languages: []` and its `notCovered` languages, not an error. Unknown destinations are errors with close matches.

## `phrasebook`: a country with no entry (Thimphu, Bhutan)

```
No phrasebook entry for Thimphu, Bhutan yet: the table has no Dzongkha entry.
Note: Dzongkha is the national language and English is widely used in tourism and education.
The table covers 58 languages in 142 of the 144 countries in the dataset; it does not guess phrases for languages it lacks.
```

`structuredContent` is `{ destination: { id, name, country }, country, covered: false, languages: [], notCovered: ["Dzongkha"], countryNote }` plus `dataQuality`: the table says what it lacks instead of guessing a phrase.

## `starter_itineraries`: ready-made trips to start from

```
TripCanvas starter itineraries (9):
1. Classic Japan (japan-first-trip) — 8 days, Asia: Tokyo → Kyoto → Osaka, Japan.
   Tokyo's neon, Kyoto's temples and Osaka's street food, joined by short bullet-train hops.
   Best months for every city: March, April, May, October, November.
   Plan it: plan_trip with destinations ["Tokyo", "Kyoto", "Osaka"], days 8.
2. Vietnam north to south (vietnam-north-to-south) — 10 days, Asia: Hanoi → Hue → Hoi An → Ho Chi Minh City, Vietnam.
   Hanoi's Old Quarter, Hue's citadel, Hoi An's lantern-lit lanes and Ho Chi Minh City's energy.
   Best months for every city: March.
   Plan it: plan_trip with destinations ["Hanoi", "Hue", "Hoi An", "Ho Chi Minh City"], days 10.
3. Italy's big three (italy-big-three) — 9 days, Europe: Rome → Florence → Venice, Italy.
   Ancient Rome, Renaissance Florence and Venice's canals on Italy's classic rail line.
   Best months for every city: April, May, June, September, October.
   Plan it: plan_trip with destinations ["Rome", "Florence", "Venice"], days 9.
4. Central Europe by rail (central-europe-by-rail) — 8 days, Europe: Prague, Czechia → Vienna, Austria → Budapest, Hungary.
   Prague's old town, Vienna's palaces and Budapest's thermal baths, three capitals by train.
   Best months for every city: May, June, September, October.
   Plan it: plan_trip with destinations ["Prague", "Vienna", "Budapest"], days 8.
5. Morocco's imperial cities (morocco-imperial-cities) — 8 days, Africa: Fez → Rabat → Casablanca → Marrakech, Morocco.
   Fez's medina, Rabat and Casablanca on the Atlantic, and Marrakech's souks, all linked by train.
   Best months for every city: April, May, October.
   Plan it: plan_trip with destinations ["Fez", "Rabat", "Casablanca", "Marrakech"], days 8.
6. Peru: Lima and the Andes (peru-lima-and-cusco) — 7 days, Americas: Lima → Cusco, Peru.
   Lima's food scene and Cusco's Inca heartland, gateway to Machu Picchu.
   No month is a best month for every city; best_months can rank the months for this trip.
   Plan it: plan_trip with destinations ["Lima", "Cusco"], days 7.
7. Eastern Canada (eastern-canada) — 8 days, Americas: Toronto → Montreal → Quebec City, Canada.
   Toronto's skyline, Montreal's neighbourhoods and Quebec City's walled old town.
   Best months for every city: June, July, August, September.
   Plan it: plan_trip with destinations ["Toronto", "Montreal", "Quebec City"], days 8.
8. Jerusalem and Petra (jerusalem-and-petra) — 6 days, Middle East: Jerusalem, Israel → Petra, Jordan.
   Jerusalem's Old City and the rock-cut ruins of Petra in one trip.
   Best months for every city: March, April, May, October, November.
   Plan it: plan_trip with destinations ["Jerusalem", "Petra"], days 6.
9. Australia's east coast (australia-east-coast) — 10 days, Oceania: Sydney → Melbourne → Cairns, Australia.
   Sydney Harbour, Melbourne's laneways and the Great Barrier Reef from Cairns.
   Best months for every city: October.
   Plan it: plan_trip with destinations ["Sydney", "Melbourne", "Cairns"], days 10.
Starter itineraries are ready-made examples, not fixed plans: call plan_trip with a starter's destinations and days to get its day-by-day itinerary, then change days, dates, travellers, pace, budget or interests there. Every city is a destination in the offline dataset; best months are the months that are among the dataset's best months for every city on the trip.
```

The same nine starters are in `structuredContent` (`kind: "starter-itineraries"`, `query`, `total`, `count` and `itineraries` as `{ id, name, pitch, region, days, destinations: [{ id, name, country }], plan: { destinations, days }, bestMonths }`, plus `dataQuality`). Every destination is a city id from the shipped dataset in visit order (never invented), `days` is the whole trip length, and `plan` holds the arguments to give `plan_trip` — each starter plans with no warnings in the order listed. `bestMonths` is the months that are among the dataset's best months for every city on the trip; Peru's Lima and Cusco share none, so `bestMonths` is empty and the text says so instead of picking a month. Optional filters narrow the list: `id` (an id or name, case, accents and hyphens folded; a small typo is read when one starter is clearly closest; an unknown name is an error with close matches), `region` (`asia`, `europe`, `americas`, `africa`, `middle-east` or `oceania`) and `maxDays` (1 to 60).

## `starter_itineraries`: one starter by id

```
TripCanvas starter itineraries (1 of 9, matching "japan-first-trip"):
1. Classic Japan (japan-first-trip) — 8 days, Asia: Tokyo → Kyoto → Osaka, Japan.
   Tokyo's neon, Kyoto's temples and Osaka's street food, joined by short bullet-train hops.
   Best months for every city: March, April, May, October, November.
   Plan it: plan_trip with destinations ["Tokyo", "Kyoto", "Osaka"], days 8.
```

`query` is `{ id: "japan-first-trip" }`, `total` 9 and `count` 1. An `id` with filters that exclude it (or a `maxDays` or `region` no starter fits) returns an empty list with a `No starter itineraries match` message, not an error; an unknown `id`, `region` or out-of-range `maxDays` is a clear error.

## `plan_gaps`: gaps in 3 days in Rome starting Monday 3 May 2027

```
1 gap in 3 days — 1 day with gaps: 1 unplanned-time (3 h 25 m).
Day 3
  unplanned-time: Day 3 in Rome has 3 h 25 m unplanned, 13:35–17:00 (after lunch, before dinner).
```

## `plan_gaps`: gaps in 3 days in Tokyo starting Monday 3 May 2027

```
5 gaps in 3 days — 3 days with gaps: 1 closed-sight, 3 unplanned-time (5 h 58 m), 1 ends-early.
Day 1
  closed-sight: Day 1 in Tokyo: Tokyo National Museum is usually closed on Mondays (Mon 2027-05-03).
  unplanned-time: Day 1 in Tokyo has 1 h 55 m unplanned, 16:05–18:00 (after Tokyo National Museum, before dinner).
  ends-early: Day 1 in Tokyo: the last sight, Tokyo National Museum, ends at 16:05, 1 h 55 m before the 18:00 evening hold.
Day 2
  unplanned-time: Day 2 in Tokyo has 1 h 16 m unplanned, 15:44–17:00 (after Harajuku and Omotesando, before dinner).
Day 3
  unplanned-time: Day 3 in Tokyo has 2 h 47 m unplanned, 16:13–19:00 (after Yanaka Old Town and Yanaka Ginza, before dinner).
```

The same gaps are in `structuredContent` (`kind: "plan-gaps"`, `days`, `daysWithGaps`, `unplannedMinutes`, `counts: { total, byCode }` and `gaps` as `{ code, message, day?, start?, end?, minutes?, sight? }`, plus `dataQuality`). `plan_gaps` takes the same arguments as `plan_trip`, plans the trip with `planTrip` and lays each day out with the clock `day_plan` uses (`timeDayDetailed` on the plan's own stops) — adding no estimates: every time and minute comes from that plan and day layout. Each gap has a code and a message naming the day and city (or the sight): `unplanned-time` (a free stretch of at least 30 minutes inside a day, between the day's start and the end of its last stop or meal slot, taken by no sight, leg or meal slot; `start`, `end` and `minutes`; the planner's lunch gap and dinner hour are planned meal time), `no-sights` (a travel day or an open day), `no-meals` (no meal slots at all), `no-lunch` (the meal gap: a day with sights that starts before 13:30 and has no lunch slot), `no-dinner` (the last sight ends too late for a dinner hour before midnight), `ends-early` (the last sight ends at least 30 minutes before the 18:00 evening hold; `end` and `minutes`), `closed-sight` (the same check and message as `check_trip`, only with a `startDate`), `sight-unplaced` (a sight dropped from a day because it would run past midnight) and `must-see-unplaced` (a `mustSee` the planner could not place on any day; no `day`, listed under `Trip`). Gaps come in day order then the whole-trip ones; the text starts with the one-line summary (`0 gaps in 3 days — the plan has no holes to fill.` for a plan with none, then `No gaps found.`) and groups the gaps by day and a `Trip` heading. Unknown cities and bad input are errors as for `plan_trip`.
