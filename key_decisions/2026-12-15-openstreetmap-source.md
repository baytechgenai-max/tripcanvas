# 2026-12-15 — OpenStreetMap as a second verification source

**Status:** decided by the data agent for this pass; open to owner review.

## Context

After the Wikipedia/Wikidata pass and its audit, 102 of 888 sights had no verified record. Most
have no Wikipedia article with coordinates (markets, beaches, bars, trails, streets) or the article
gives a point too coarse to judge. OpenStreetMap maps most of them as their own objects, with names
and a kind (`natural=beach`, `amenity=marketplace`). Nominatim, the OSM search service, was
reachable from this machine.

## Decision

1. OpenStreetMap is accepted as a source for a "confirmed" record, through
   `scripts/verify-osm.mjs`. The record cites the OSM object URL
   (`https://www.openstreetmap.org/<node|way|relation>/<id>`) and the date the response was
   retrieved, like every verified record.
2. The rules are code in `scripts/verify/osm-match.mjs`, tested offline on recorded Nominatim
   responses (`scripts/test/verify-osm.test.mjs`). They reuse the Wikipedia pass's name rules,
   tolerance classes, settlement stand-in rule, 90 km city rule and GCJ-02 flag, and add one of
   their own: the OSM kind must fit the sight's category (a table per category; transport stops,
   stations, car parks, offices and lodging never count).
3. The OSM pass never moves a sight. No coordinate in `data/destinations/` is taken from
   OpenStreetMap; OSM only confirms the point the dataset already has. A sight OSM places outside
   the tolerance stays unconfirmed with the finding in its note.
4. Client behaviour follows the Nominatim usage policy: at most one request per second, one at a
   time, a descriptive generic User-Agent, at most three searches per sight, every response cached,
   no bulk geocoding. The full run made 117 searches.
5. Attribution: records citing OSM say "Data (c) OpenStreetMap contributors, ODbL" in their note,
   and `data/SCHEMA.md` and the README's license section credit OpenStreetMap under the ODbL 1.0.
   Because no OSM coordinates are copied into the dataset, the dataset itself is not a derivative
   database of OSM; the verification notes quote a few facts per object as evidence.
6. A person can shut out an OSM object that is not the sight in `scripts/verify/rejections.json`
   (`osm: ["node/<id>"]`), as for Wikipedia titles.

## Consequences

41 of the 102 sights are confirmed from OSM (786 → 827 of 888; 826 after the re-check of the older
records). A seeded sample of 20 of them was re-checked by hand against the OSM editing API: 0
wrong. A generic OSM point named like an activity ("Gondola Ride" in Venice) would pass the name and
distance rules; the review rejected it, and such names need the same care as aliases.
If a later pass wants to move sights to OSM points, that is a separate decision: it would make the
coordinates a derivative of OSM data and bring the ODbL share-alike terms into the dataset.
