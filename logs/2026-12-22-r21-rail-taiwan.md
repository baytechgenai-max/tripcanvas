# 2026-12-22: Taiwan and Hong Kong rail links (branch `r21/rail-taiwan`)

The rail graph had no Taiwan or Hong Kong links (`STATUS.md` Known gaps 3, `data/SCHEMA.md`
"Rail timetable": "Taiwan, Hong Kong and India have no rail graph"). This round adds 8 sourced
links, 109 -> 117, all with a published source: 6 for Taiwan (THSR and TRA) and 2 for Hong Kong
(High Speed Rail from West Kowloon to Beijing and Shanghai).

## What is in the dataset

`data/destinations/` has one Taiwan city, **Taipei** (`taipei`, TW), and one Hong Kong city,
**Hong Kong** (`hong-kong`, HK). No other Taiwanese or Hong Kong city is in the dataset, so:

- **Taiwan.** Taipei is on the graph at Taipei Main Station (THSR and TRA). Taichung (THSR Wuri),
  Tainan (THSR Shalun), Kaohsiung (THSR/TRA Zuoying) and Hualien (TRA) are added as **hubs** (not
  destinations yet), like Tsuruga and Visp, so the Taiwan network is a real connected THSR/TRA
  graph and those cities get routes when they are added as destinations. `RAIL_NETWORK.TW`
  (`taiwan`) was already there. The network is not joined to the mainland: there is no train
  across the Taiwan Strait.
- **Hong Kong.** Hong Kong joins the mainland **china** network (`RAIL_NETWORK.HK = 'china'`):
  West Kowloon's High Speed Rail runs through to the mainland, and the dataset's Chinese cities
  are Beijing and Shanghai, so those two links are the ones that do work in `plan_trip` today.
  Hong Kong-Beijing is 8.7 h door to door by train and Hong Kong-Shanghai 9.0 h, so a flight leads
  by default and the train is offered as the alternative; asked for the train, the trip takes the
  direct G train. MTR local lines are not modelled (there is no second Hong Kong destination, and
  the graph is intercity only).

## The links

Hours are the fastest regular direct service as the source states it, rounded to the tenth; the
record is `data/sources/2026-12-21-rail.json` (sixth pass; URL, page revision and revision time or
retrieval date, quote, hours, and other statements found). Wikivoyage pages were read as wikitext
through the MediaWiki API on 2026-12-22. The English Wikipedia API timed out from this machine, so
these eight rest on English Wikivoyage (and Seat61 as a cross-check); none is unverified.

| Link | Hours | Source statement (Wikivoyage revision, 2026-12-22) |
|---|---|---|
| taipei-kaohsiung (THSR) | 1.6 | Taiwan rev 5466139: "It runs between Taipei and Kaohsiung, taking as little as 95 minutes between the two cities." Cross-checks: Kaohsiung rev 5457968 "just 1½ hr"; Rail travel in Taiwan rev 5443678 "90 min" over 345 km; Seat61 Taiwan (page last updated 18 April 2026) "1h40 on the limited-stop trains" |
| taipei-taichung (THSR) | 0.8 | Taichung rev 5439104: "travel time to Taipei and Kaohsiung is as little as 45 minutes" |
| taichung-kaohsiung (THSR) | 0.8 | same Taichung statement ("to Taipei and Kaohsiung ... 45 minutes") |
| taipei-tainan (THSR) | 1.8 | Tainan rev 5466256: "Travel time is about 1 hr 45 min from Taipei"; the page's conventional TRA time, 3½-6 hours, is recorded as disagreeing (slower) |
| taipei-hualien (TRA) | 2.0 | Hualien rev 5440940: "Express trains (Puyuma Express or Tze Chiang Limited Express) take 2 to 3 hours" (journey "from two to three and a half hours") |
| tainan-kaohsiung (TRA) | 0.5 | Kaohsiung rev 5457968: "The journey takes around 30 minutes"; the Tainan page's 1 hour is recorded as disagreeing |
| hong-kong-beijing (HSR) | 8.2 | Hong Kong rev 5468307: "8 hr 10 min from Beijing on the daytime trains"; the 11 hr 27 min overnight sleeper is recorded as disagreeing |
| hong-kong-shanghai (HSR) | 8.5 | Hong Kong rev 5468307: "8½ hr from Shanghai ... on the daytime trains"; Shanghai rev 5467232 gives "about 8 hours" for the G99/G100 |

Summary in the record: 117 links, 113 matches, 4 corrected (the earlier corrections), 0 unverified.
`UNVERIFIED_RAIL_LINKS` stays empty.

## Code, tests and docs

- `backend/src/engine/rail.ts`: `RAIL_NETWORK.HK = 'china'`; nodes `hong-kong`, `taipei`,
  `taichung`, `tainan`, `kaohsiung`, `hualien`; the 8 links; header comment updated.
- `backend/test/rail.test.ts`: 6 new reference journeys (Taipei-Kaohsiung 1.6, Taipei-Hualien 2,
  Taichung-Kaohsiung 0.8, Tainan-Kaohsiung 0.5, Hong Kong-Beijing 8.2, Hong Kong-Shanghai 8.5);
  the four Taiwan hubs added to `HUB_COUNTRY` (`TW`); a new test that Taiwan and Hong Kong are on
  the graph (Taipei's THSR route to Kaohsiung is 1.6 h and verified; Hong Kong-Beijing flies by
  default with the 8.7 h train offered, Hong Kong-Shanghai by train is 9 h door to door direct;
  Taipei-Shanghai has no train).
- Counts 109 -> 117 in `backend/test/snapshots/live-off.json` (railLinksVerified, railLinksTotal
  and the disclaimer text), `README.md`, `backend/README.md`, `docs/EXAMPLES.md`, `data/SCHEMA.md`,
  `STATUS.md` (Data row and Known gaps 3).
- `data/SCHEMA.md`: the "Rail timetable" section now says 117 links, names the Taiwan and Hong Kong
  links, notes the Taiwan hubs and that only India has no rail graph.

## Gates

- `node --import tsx --test backend/test/rail.test.ts`: 11/11 pass (includes the 6 new reference
  journeys, the hub-country check and the new Taiwan/Hong Kong graph test), run from the cache copy
  `~/.cache/vibe-r13/r21-trip-rail-taiwan/`.
- The full gate set (`npm run typecheck && npm run build`, `npm test`, `npm run validate:data &&
  npm run verification`, examples, smoke) was queued through `heavy.sh trip` (log
  `/tmp/r21-rail-tc.log`) but the machine load stayed above 120 (121-318) from 23:58 to 00:05, so
  the queue had not started it when this branch was delivered. Run the gates again after merge;
  only the rail graph, the rail record, tests, snapshots' rail counts and docs changed, and the
  rail test reads the record and holds it to the graph.
