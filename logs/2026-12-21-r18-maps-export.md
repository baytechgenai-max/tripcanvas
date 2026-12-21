# 2026-12-21, r18: map exports (KML, GPX, GeoJSON)

Branch `r18/trip-maps-export`. A traveller can now take a trip into a map app: `export_trip` and the
view's buttons write KML (Google My Maps, Google Earth), GPX 1.1 (Organic Maps, Maps.me, OsmAnd) and
GeoJSON (GIS tools) next to Markdown and iCalendar. Coordinates are the dataset's own; nothing is
looked up and there is no network or clock. The Markdown and iCalendar code is untouched, and goldens
for both (made from the old code) pin them byte for byte.

## What the files hold

- **KML 2.2** (`application/vnd.google-earth.kml+xml`, `.kml`): a Folder of city centres, then a Folder
  per day with numbered Placemarks ("1. Fushimi Inari Taisha": time, duration, cost, neighbourhood, the
  sight's tip, and the closing note when the plan warned the sight is usually closed that weekday) and
  one LineString through the day's stops in visit order. One Style per day colour holds the pin and the
  line; `ExtendedData` carries day, order, times, cost and category for My Maps and GIS columns.
  Coordinates are `lon,lat,0`.
- **GPX 1.1** (`application/gpx+xml`, `.gpx`): metadata (name, description, bounds, time = the start date
  at 00:00 UTC, left out when the trip has no date, so the file never depends on the clock), a `<wpt>`
  per stop (`D1-1 Name`, desc, type = category) and one `<rte>` per day with its stops in order.
  Element order follows `gpx.xsd`; longitude 180 is written -180 (the schema excludes 180).
- **GeoJSON** (RFC 7946, `application/geo+json`, `.geojson`): Point features for cities (`kind: city`)
  and stops (`kind: stop`, day, order, name, start, end, durationHours, costUSD, category, city, date,
  neighborhood, blurb, poiId, closedNote), a LineString per day (`kind: route`), `[lon, lat]`, simplestyle
  `stroke` / `marker-color` in the KML day colours. The description (with the estimates note) is the last
  member, so the first lines of the file are the first features.
- A day with one stop has a pin and no line (KML and GeoJSON need two points); a coordinate that is not
  finite or off the globe is left out of every format. Names are one line, XML-forbidden characters and
  lone surrogates dropped, and `& < > " '` written as the five XML entities.
- The map formats need no start date (the calendar still does).

## Where

`backend/src/engine/maps.ts` (new, specs cited in its header), `export.ts` (format list, file names and
types), `server.ts` (schema enum, tool description). View: `exportButtons()` in `frontend/src/ui/dom.ts`
is the one list of five buttons, spread into the actions row of all three layouts (no innerHTML); each
goes through the same `exportTrip` and `downloadFile` path, and the "chat app cannot save files" toast
names the format ("export the trip as a KML map file for Google My Maps").

## Tests

- `backend/test/maps.test.ts` (13 tests): goldens for a hand-written 3-city trip (Lisbon, Madrid, Paris;
  `backend/test/golden/`, the dataset's verification counts replaced by a marker so they do not move
  with the dataset; refresh with `UPDATE_GOLDEN=1`), the dependency-free XML check
  (`backend/test/xml-check.ts`, itself tested with 15 malformed documents), KML and GPX schema essentials
  (namespaces, element order, lon/lat order, ranges, styles resolve, route counts), GeoJSON validity (types,
  `[lon, lat]`, no null or NaN, LineString of two or more), escaping, control characters, MIME types and
  extensions, a dataset trip, and a 500-case seeded fuzz (all three formats parse and carry every stop).
- `frontend/test/export-buttons.test.mjs` (4): five buttons, one order and wording, in every layout.
- Snapshots refreshed on purpose: `backend/test/snapshots/live-off.json` (only the `export_trip`
  description and `format` enum changed), `frontend/test/snapshots/live-off-dom.json` (three added
  buttons per layout and a `title` on every export button).
- `scripts/smoke.mjs` (the three formats over stdio), `scripts/e2e-host.mjs` (the three downloads
  through the host), `scripts/check-examples.mjs` and `docs/EXAMPLES.md` (first lines of each format).

## Numbers

| | Before | After |
|---|---|---|
| `npm test` backend / ui / scripts / worker | 218 / 121 / 127 / 5 | 231 / 125 / 127 / 5 |
| View (`frontend/dist/index.html`) | 336,167 bytes | 336,274 bytes (+107; budget 370,000) |
| Web demo `host.js` gzip | 156.4 kB | 159.2 kB (budget 175) |

Gates run here: build, `npm test`, typecheck, `npm run smoke`, `npm run examples`, `npm run check:app`
(22 passed), `validate:data`, `web:build` (no leaks). Not run here: `e2e`, `layout`, `a11y` and
`web:check`, because the machine's 1-minute load was above 50 and other headless Chrome processes were
running; CI's browser and quickstart jobs run them after the push. The new e2e step is unproven until then.

## Limits

- No Google My Maps or Organic Maps was opened: the files were checked against the specifications and
  by the tests above, not in the apps. The apps have their own limits on features per layer and file
  size; a very long trip may need splitting, which has not been tried.
- KML icons are the default pin tinted per day, with no icon image URL, so the file makes no request.
- Times are floating local times in the description text; no `TimeStamp`, since a KML or GPX time
  without a zone would read as UTC.
