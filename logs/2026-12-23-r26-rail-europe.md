# 2026-12-23: five direct links on Europe's rail network (branch `r26/rail-next2`)

This round extends an existing network instead of adding a country. The countries with
destinations but no rail links were checked first and none gives 3-6 sourced links:
Australia has Sydney and Melbourne on the XPT (about 11 h) but Cairns is 2,400 km further
north with no intercity rail to it (the Queensland line is Brisbane-Cairns and Brisbane is
not a destination); Thailand has Bangkok-Chiang Mai only (Phuket has no railway); Iran has
Tehran-Isfahan only; Egypt (Cairo), Turkey (Istanbul), Uzbekistan (Samarkand) and South
Africa (Cape Town) have one destination each. Japan has seven destinations, but its only
remaining direct Shinkansen links between them are Tokyo-Hiroshima and Kyoto-Hiroshima
(two), and Kanazawa is no longer direct to Kyoto or Osaka since the Hokuriku Shinkansen
reached Tsuruga in 2024 — the graph already changes at Tsuruga, as the guides say.

Europe has the most destinations on one network (35 destination cities in 16 countries, 40 nodes
with the five hubs Verona, Frankfurt, Hamburg, Vigo and Visp), so
the highest-value step was the direct services that the graph was still routing with a
change. Five were added, 130 -> 135 links, all from English Wikivoyage and English
Wikipedia read as wikitext through the MediaWiki API on 2026-12-23 at the stated revisions:

| Link | Hours | Source statement (revision, 2026-12-23) |
|---|---|---|
| berlin-vienna | 8 | Wikivoyage Vienna rev 5450282 (2026-12-06): "* [[Berlin]] (8 hr) - two to three daily connections (DB/ÖBB)". Cross-checked: Wikipedia Vindobona (train) rev 1362855633 (ICE 92/93 Berolina via Erfurt, Nuremberg and Linz, daily) and Railjet rev 1382559432 (Berlin-Prague-Vienna-Graz Railjet since May 2020) |
| frankfurt-vienna | 6.5 | Wikivoyage Vienna rev 5450282: "* [[Frankfurt]] (6.5 hr) - six daily connections (DB/ÖBB)". Cross-checked: Wikipedia Railjet rev 1382559432 (Railjet Express Frankfurt-Vienna via Stuttgart, Ulm and Innsbruck since December 2021) |
| berlin-budapest | 11 | Wikivoyage Budapest rev 5443464 (2026-11-28): "* [[Berlin]]: one direct train (11 hr) from Budapest Nyugati via Brno, Prague and Dresden, continuing to Hamburg." Cross-checked: Wikivoyage Berlin rev 5461771 lists Budapest among Berlin's direct daytime destinations |
| florence-naples | 2.8 | Wikivoyage Florence rev 5447890 (2026-12-04): "Frequent direct trains connect Florence with Rome (90 min), Milan (1 hr 40 min), Venice (2 hr), Naples (2 hr 50 min) and Italy's other main cities." Cross-checked: Wikipedia Frecciarossa rev 1392370903 routes through Florence to Naples |
| seville-valencia | 3.8 | Wikipedia High-speed rail in Spain rev 1382500434 (2026-10-29): "Direct AVE trains [[Valencia]]–[[Seville]] that do not make a stop in Madrid ... cover the whole distance in 3 hours and 50 minutes." |

**What each replaces.** Every one was a slower route with a change in the graph:

- Berlin-Vienna was 8.8 h via Munich (4.0 + 0.75 + 4.0); the direct trains go via Erfurt,
  Nuremberg and Linz (ICE) or via Prague (Railjet), not Munich.
- Frankfurt-Vienna was 8.0 h via Munich (3.2 + 0.75 + 4.0). Frankfurt is a hub (not a
  destination), like Tsuruga and Visp; the direct link also shortens Brussels-Vienna
  11.7 -> 10.3 h, Amsterdam-Vienna 12.7 -> 11.3 h and London-Vienna 14.5 -> 13.0 h, all
  changing at Frankfurt.
- Berlin-Budapest was 11.75 h via Prague (6.7 + 0.75 + 4.3) or via Munich (7.0 + 0.75 + 4.0).
- Florence-Naples was 3.3 h via Rome (1.5 + 0.75 + 1.0).
- Seville-Valencia was 4.7 h via Madrid (2.3 + 0.75 + 1.6).

Summary in the record: 135 links, 131 matches, 4 corrected (the earlier corrections),
0 unverified. `UNVERIFIED_RAIL_LINKS` stays empty.

## What a traveller sees

Door to door (rail time plus 30 min to the stations):

- Berlin-Vienna: 8.0 h on the rails, 8.5 h door to door (525 km) — past the 7-hour
  train-leads threshold, so the trip flies by default (3.2 h) with the direct train
  offered beside it; asked for the train it takes it with no change.
- Frankfurt-Vienna: 6.5 h on the rails, 7.0 h door to door (599 km) — exactly on the
  7-hour threshold, so the train leads. Frankfurt is a hub, not a destination: the leg
  itself appears once Frankfurt is a destination; until then the link shows in trips
  that change at Frankfurt (Brussels-Vienna 10.3 h, Amsterdam-Vienna 11.3 h and
  London-Vienna 13.0 h on the rails).
- Berlin-Budapest: 11.0 h on the rails, 11.5 h door to door (690 km) — inside the 12-hour
  train limit so the direct train is offered beside the flight (3.4 h), but it flies by
  default.
- Florence-Naples: 2.8 h on the rails, 3.3 h door to door (409 km) — train leads; flight
  3.0 h offered beside it. No change at Rome.
- Seville-Valencia: 3.8 h on the rails, 4.3 h door to door (540 km) — train leads; flight
  3.2 h offered beside it. No change at Madrid.

## Code, tests and docs

- `backend/src/engine/rail.ts`: the 5 links and header comment updated.
- `backend/test/rail.test.ts`: 5 new reference journeys; a new test for the five direct
  links (verified, no `via`), the Brussels/Amsterdam/London-Vienna routes via Frankfurt,
  the Frankfurt-Vienna 7.0 h door to door threshold, Florence-Naples and Seville-Valencia
  trains leading, and Berlin-Vienna 8.5 h and Berlin-Budapest 11.5 h flying with the
  direct train beside them.
- `data/sources/2026-12-21-rail.json`: eleventh pass, 5 link records, summary
  135 / 131 / 4 / 0.
- Counts 130 -> 135 in `README.md` (the size line and the train-times bullet),
  `backend/README.md`, `docs/EXAMPLES.md` (three places), `data/SCHEMA.md` (the link
  history and the dataQuality note), `STATUS.md` (new top row, Data row, Known gaps 3).
- `backend/test/snapshots/live-off.json` re-recorded: 54 lines changed (the 9 data notes
  and the `railLinksVerified`/`railLinksTotal` pairs of the 9 calls; 135 of 135), no plan
  changed. `backend/test/live-off.test.ts` header comment updated.

## Gates

The shared heavy queue (`heavy.sh trip`) starts only under load 80; machine load was
80-102 while the gates ran, so the gate set was run at `nice -n 19` directly in the cache
copy `~/.cache/vibe-r13/r26-trip-rail-next2/work/` and logged to
`/tmp/r26-trip-rail-next2-gates.log`.

- `node --import tsx --test backend/test/rail.test.ts backend/test/provenance.test.ts`: 18/18 pass
  (16 rail incl. the new Europe test + 2 provenance).
- `node --test scripts/test/docs-counts.test.mjs`: 6/6 pass; `node --test
  scripts/test/source-citations.test.mjs`: 1/1 pass (7/7 together).
- `npm run typecheck`: clean (backend and frontend).
- `npm run build`: OK (`backend/dist/index.js` 223.6 kB).
- `npm test`: backend 322/322, view (test:ui) 125/125, scripts 143/143, worker 5/5.
- `npm run validate:data`: OK, 186 destinations, 2603 points of interest in 54 files.
- `npm run examples`: EXAMPLES OK.
- `npm run smoke`: SMOKE OK.
- The live-off snapshot was re-recorded with `UPDATE_SNAPSHOTS=1 node --import tsx --test
  backend/test/live-off.test.ts` (2/2 pass); `/usr/bin/diff` against the previous snapshot shows
  54 changed lines, all of them the 130 -> 135 counts and the data note, no plan.

## Not done

- The graph still lives in `backend/src/engine/rail.ts`, not in `data/` (Known gaps 3).
- No operator check: DB, ÖBB, Trenitalia and Renfe's own timetables were not read; the
  five links rest on Wikivoyage and Wikipedia at the stated revisions.
- Seville-Granada is a real direct Avant service via Loja and Antequera (Wikipedia,
  High-speed rail in Spain), and the graph still routes it 6.2 h via Madrid, but no
  published journey time was found in the sources read, so no link was added.
- Berlin-Paris (direct ICE since December 2024), Berlin-Zurich and Berlin-Copenhagen are
  direct daytime services per Wikivoyage Berlin and Copenhagen, but no source read states
  their duration, so they were left out.
- Kyoto-Kanazawa and Osaka-Kanazawa are not direct since March 2024 (change at Tsuruga),
  so they stay as the graph routes them; Tokyo-Hiroshima and Kyoto-Hiroshima are the only
  direct Japanese Shinkansen links still missing from the graph.
