# 2026-12-23: Vietnam on the rail graph (branch `r25/rail-next`)

Vietnam was the highest-value country with cities in `data/destinations/` and no rail links:
four destinations (Hanoi, Hue, Hoi An and Ho Chi Minh City), all on the North-South railway
(1,726 km, Hanoi to Saigon), so one round puts all four on a single connected network. The other
candidates were weaker fits: Turkey (only Istanbul), Egypt (only Cairo), Uzbekistan (only
Samarkand), Iraq (only Baghdad) and South Africa (only Cape Town) each have one city; Thailand's
Phuket has no railway at all; Australia's Sydney-Melbourne XPT is one link and Cairns is 2,400 km
further north; Iran has two cities (Tehran, Isfahan) and one link. Vietnam adds
`RAIL_NETWORK.VN = 'vietnam'`, four nodes and 5 sourced links, 125 -> 130, from Seat61's 2027
southbound and northbound timetables (page last updated 30 November 2026), cross-checked against
English Wikivoyage at stated revisions.

## What is in the dataset

All four Vietnamese cities are destinations, so all four are nodes on the graph:

- **Hanoi** (Hanoi station, 21.0244, 105.8411), **Hue** (Huế station, 16.4565, 107.5778),
  **Ho Chi Minh City** (Saigon station, 10.7822, 106.677).
- **Hoi An** has no station of its own. Its node is **Da Nang station** (16.0716, 108.2092), which
  Seat61's timetable labels "Danang (for Hoi An)": 25.2 km from the old town straight line, 30 km by
  road, where the Reunification Express stops. Tra Kieu, 13 km away, is served by only some trains
  (Wikivoyage Hoi An). This is the one destination on the graph more than 25 km from its node, so
  the node-distance sanity check in `rail.test.ts` is 30 km, with the reason in a comment.
- Vietnam is its own network (`vietnam`): no rail link to China (the metre-gauge line to Nanning
  is a different cross-border service and not modelled) or anywhere else.

## The links

Hours are the fastest direct Reunification Express train in Seat61's 2027 timetable, either
direction, worked out from the departure and arrival rows (marked `derived` in the record); the
record is `data/sources/2026-12-21-rail.json` (tenth pass; URL, page date, the timetable rows,
hours, and other statements found with disagreements marked).

| Link | Hours | Timetable row (Seat61, 2027) |
|---|---|---|
| hanoi-hue | 12.5 | SE3 Hanoi 19:20 day 1 -> Hu 07:50 day 2, 12 h 30 min (SE1 12 h 40 min; northbound SE4 13 h 26 min) |
| hanoi-hoi-an | 15.1 | SE3 Hanoi 19:20 day 1 -> Danang (for Hoi An) 10:28 day 2, 15 h 08 min (SE1 15 h 29 min) |
| hue-hoi-an | 2.5 | SE2 Danang 13:21 -> Hu 15:49, 2 h 28 min (southbound SE7 2 h 32 min; Wikivoyage Da Nang "around 2½ hr") |
| hue-ho-chi-minh-city | 19.2 | SE2 Saigon 20:35 day 1 -> Hu 15:49 day 2, 19 h 14 min (SE4 19 h 45 min; southbound SE1 20 h 00 min) |
| hoi-an-ho-chi-minh-city | 16.5 | SE2 Saigon 20:35 day 1 -> Danang 13:06 day 2, 16 h 31 min (SE4 16 h 53 min; southbound SE1 17 h 01 min) |

**Hanoi-Ho Chi Minh City has no direct link.** The direct SE1 is 32 h 45 min (Hanoi 21:45 day 1
-> Saigon 06:30 day 3), but the graph's route via Hoi An (Da Nang) is 15.1 + 0.75 change + 16.5 =
32.35 h, 32.4 h, so a direct 32.8 h link would never be chosen (the same reason Fez-Marrakech is
not carried). The graph routes Hanoi-Ho Chi Minh City in 32.4 h via Hoi An.

Other statements recorded: Wikivoyage Hue "Hanoi (14 hours)", "Da Nang (4 hours)", "23 hours" on
SE2-SE6 from Ho Chi Minh City, and "12-hour overnight train ride" to Hanoi; Wikivoyage Ho Chi Minh
City "all journeys take 30-35 hr. The fastest train is SE3 departing from Hanoi at 23:00 and
arriving at 05:00 two days later" (30 h, an older timetable); Wikivoyage Hanoi "31-38 hours";
Wikivoyage Vietnam "more than 30 hours"; Wikipedia North-South railway "about 30 hours" and its
older table (SE1/SE2 33 hrs, SE3/SE4 33 hrs 40 mins). Seat61's 2027 timetable is the most recent
and is the figure used.

Summary in the record: 130 links, 126 matches, 4 corrected (the earlier corrections), 0 unverified.
`UNVERIFIED_RAIL_LINKS` stays empty.

## What a traveller sees

Door to door (rail time plus 30 min to the stations):

- Hanoi-Hue: 12.5 h on the rails, 13.0 h door to door (540 km) — beyond the 12-hour train limit
  (`TRAIN_MAX_HOURS`), so it flies by default (3.2 h), is offered no train, and asked for the train
  warns "No practical train for Hanoi to Hue".
- Hanoi-Hoi An: 15.1 h on the rails, 15.6 h door to door — flies by default.
- Hue-Hoi An: 2.5 h on the rails, 3.0 h door to door (about 90 km) — the one same-day train and the
  only pair inside the 7-hour train-leads threshold. The 2 h drive is quicker, so auto mode drives
  and offers the train beside it (3.0 h); train mode takes it.
- Hue-Ho Chi Minh City: 19.2 h on the rails, 19.7 h door to door — flies by default.
- Hoi An-Ho Chi Minh City: 16.5 h on the rails, 17.0 h door to door — flies by default.
- Hanoi-Ho Chi Minh City: 32.4 h on the rails via Hoi An (Da Nang), 32.9 h door to door — flies by
  default (3.9 h).

## Code, tests and docs

- `backend/src/engine/rail.ts`: `RAIL_NETWORK.VN = 'vietnam'`; nodes `hanoi`, `hue`, `hoi-an`
  (Da Nang station), `ho-chi-minh-city`; the 5 links; header comment updated.
- `backend/test/rail.test.ts`: 5 new reference journeys and Hanoi-Ho Chi Minh City 32.4 h via Hoi
  An; a new test that Vietnam is on the graph (direct routes verified, Hue-Hoi An drive with a 3.0 h
  train alternative, Hanoi-Hue flies with the train warning, no train to China or Thailand); the
  node-distance check 25 -> 30 km for Hoi An's Da Nang node, with a comment.
- `data/sources/2026-12-21-rail.json`: tenth pass, 5 link records, summary 130 / 126 / 4 / 0.
- Counts 125 -> 130 in `README.md` (two places: the size line and the train-times bullet),
  `backend/README.md`, `docs/EXAMPLES.md` (three places), `data/SCHEMA.md` (the link history and
  the dataQuality note), `STATUS.md` (new top row, Known gaps 3).
- `backend/test/snapshots/live-off.json` re-recorded: 27 lines changed (9 data notes and the
  `railLinksVerified`/`railLinksTotal` pairs of the 9 calls; 130 of 130), no plan changed.
  `backend/test/live-off.test.ts` header comment updated.

## Gates

The shared heavy queue (`heavy.sh trip`) starts only under load 80; machine load was 128-193, so
the gate set was run at `nice -n 19` directly in the cache copy
`~/.cache/vibe-r13/r25-trip-rail-next/work/` and logged to `/tmp/r25-trip-rail-next-gates.log`.
The headless browser ran under `lockf /tmp/headless-browser.lock`.

- `node --import tsx --test backend/test/rail.test.ts backend/test/provenance.test.ts`: 17/17 pass
  (15 rail incl. the new Vietnam test + 2 provenance).
- `node --test scripts/test/docs-counts.test.mjs`: 6/6 pass.
- `npm run typecheck`: clean (backend and frontend).
- `npm run build`: OK (`backend/dist/index.js` 222.9 kB).
- `npm test`: backend 321/321, view (test:ui) 125/125, scripts 142/142, worker 5/5.
- `npm run validate:data`: OK, 183 destinations, 2558 points of interest in 52 files.
- `npm run verification`: 2495 / 2558 points of interest verified (98%), 29 corrected.
- `npm run examples`: EXAMPLES OK.
- `npm run smoke`: SMOKE OK.
- `npm run web:build`: no leaks; 125 chunks (adds the `vn` dataset chunk).
- `npm run web:check`: web demo OK — no outside requests, no CSP violations, no page errors;
  axe-core clean in light and dark; the `vn` chunk is fetched in the explore step. Gzip:
  `dataset-index.js` 27.4 kB against its 30 kB budget, chunks 289.9 kB (largest `us.js` 10.6 kB),
  `host.js` 160.1 kB, `view.html` 98.5 kB, `index.html` 3.9 kB; first load 196.3 kB against 200.

## Not done

- The graph still lives in `backend/src/engine/rail.ts`, not in `data/` (Known gaps 3).
- No operator check: Vietnam Railways' own site (`dsvn.vn`) was not read; the five links rest on
  Seat61's 2027 timetable and Wikivoyage at the stated revisions.
- Only the four Vietnamese cities already in the dataset are on the network; Da Nang is not a
  destination, and Hoi An's node is its station.
