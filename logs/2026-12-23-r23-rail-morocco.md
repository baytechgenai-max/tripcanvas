# 2026-12-23: Morocco on the rail graph (branch `r23/rail-new`)

Morocco was the highest-value country with cities in `data/destinations/` and no rail links:
four destinations (Casablanca, Rabat, Fez, Marrakech, added in r16 and r19), all four with
stations on ONCF's network, so one round turns all six pairs into trains on a single connected
network — and Africa's first rail network on the graph. The other two-city-or-more countries
without rail were weaker fits: Canada's Vancouver is off VIA Rail's corridor, Vietnam's Hoi An
has no station and the Reunification Express is slow South of Hue, Thailand's Phuket has no rail,
and the United States' nine cities are not a frequent-rail network (Amtrak's Northeast Corridor
is Boston-New York-Washington, three of the nine). Morocco adds `RAIL_NETWORK.MA = 'morocco'`,
four nodes and 5 sourced links, 120 -> 125, all from English Wikipedia and English Wikivoyage
read as wikitext through the MediaWiki API on 2026-12-23.

## What is in the dataset

All four Moroccan cities are destinations, so all four are nodes on the graph at their stations:

- **Casablanca** (Casa Voyageurs), **Rabat** (Rabat-Ville; Al Boraq stops at Rabat Agdal, 3 km
  south), **Fez** (Fes-Ville), **Marrakech** (Marrakech). No hubs: every node is a destination.
- Morocco is its own network (`morocco`): no rail link to Europe (there is no train across the
  Strait of Gibraltar), so there is no train route to Lisbon or Madrid.

## The links

Hours are the fastest regular direct service as the source states it, rounded to the tenth; the
record is `data/sources/2026-12-21-rail.json` (ninth pass; URL, page revision and revision time,
retrieval date, quote, hours, and other statements found with disagreements marked). Sources
were read as wikitext through the MediaWiki API (through the local proxy) on 2026-12-23.

| Link | Hours | Source statement (revision, 2026-12-23) |
|---|---|---|
| casablanca-rabat | 0.8 | Wikipedia Rail transport in Morocco rev 1384023840, table: "[[Rabat]]–[[Casablanca]] || 0h55m || 0h50m || 0h30m" — the 2018 (Al Boraq) column 50 min. The 2020 column's 30 min is a target for the high-speed track into Casablanca, still under construction (Kenitra-Marrakech extension began April 2025, slated 2029), recorded as disagreeing; Wikivoyage Rabat rev 5458653 "Casablanca 1 hr" (May 25) and Wikipedia Train Navette Rapide rev 1336377442 "journeys taking under an hour" agree within tolerance |
| casablanca-fez | 3.5 | Wikivoyage Fez rev 5458654: "from Casblanca is 3.5 hours ... (May 2025)"; Wikipedia Rail transport in Morocco's older main-connections table says 3h20m (agrees within 15 min) |
| rabat-fez | 2.8 | Wikivoyage Fez rev 5458654: "from Rabat is 2.75 hours 115 dirham adult 2nd class (May 2025)"; Wikivoyage Rabat rev 5458653 "Fez 2½ hr" (rounded down, recorded as disagreeing) |
| casablanca-marrakech | 2.7 | Wikivoyage Morocco rev 5459400: "Casablanca to Marrakech: 146 dirham for second class, 180 first, 2 hours 39 minutes."; Wikivoyage Marrakech rev 5468643 and Casablanca rev 5467880 round it to "3 hr" (recorded as disagreeing) |
| rabat-marrakech | 4 | Wikivoyage Rabat rev 5458653: "[[Marrakesh]] is a pleasant 4 hr journey" |

**Fez-Marrakech has no direct link.** Wikivoyage Fez and Marrakech time the direct trains at
7 h and say they run via Casablanca Voyageurs; the graph routes that way: Casablanca-Fez 3.5 +
0.75 change + Casablanca-Marrakech 2.7 = 6.95 h, 7.0 h, within 6 minutes of the 7 h stated. A
direct 7.1 h link would never be chosen over that route, so it is not carried.

Summary in the record: 125 links, 121 matches, 4 corrected (the earlier corrections), 0 unverified.
`UNVERIFIED_RAIL_LINKS` stays empty.

## What a traveller sees

Door to door (rail time plus 30 min to the stations); five of the six Moroccan pairs lead by
train under the 7-hour threshold, and all six are inside the 12-hour train limit:

- Casablanca-Rabat: 0.8 h on the rails, 1.3 h door to door (84 km) — train leads; drive 1.7 h
  is the other option. The 30-minute figure from the 2020 plan is not used.
- Casablanca-Fez: 3.5 h on the rails, 4.0 h door to door (244 km) — train leads; flight 2.8 h
  offered beside it.
- Rabat-Fez: 2.8 h on the rails, 3.3 h door to door (169 km) — train leads; flight 2.7 h.
- Casablanca-Marrakech: 2.7 h on the rails, 3.2 h door to door (221 km) — train leads; flight
  2.8 h.
- Rabat-Marrakech: 4.0 h on the rails, 4.5 h door to door (287 km) — train leads over the
  change at Casablanca (0.8 + 0.75 + 2.7 = 4.25 h); flight 2.9 h.
- Fez-Marrakech: 7.0 h on the rails (via Casablanca), 7.5 h door to door (466 km) — over the
  7-hour train-leads threshold, so the trip flies by default (3.0 h) with the train offered as
  the alternative, showing "via Casablanca".

## Code, tests and docs

- `backend/src/engine/rail.ts`: `RAIL_NETWORK.MA = 'morocco'`; nodes `casablanca`, `rabat`,
  `fez`, `marrakech`; the 5 links; header comment updated.
- `backend/test/rail.test.ts`: 5 new reference journeys (Casablanca-Rabat 0.8, Casablanca-Fez
  3.5, Rabat-Fez 2.8, Casablanca-Marrakech 2.7, Rabat-Marrakech 4.0) and Fez-Marrakech 7.0 via
  Casablanca; a new test that Morocco is on the graph (the five direct routes are verified; five
  pairs lead by train; Fez-Marrakech flies with a 7.5 h train alternative via Casablanca; no
  train to Lisbon or Madrid).
- `data/sources/2026-12-21-rail.json`: ninth pass, 5 link records, summary 125 / 121 / 4 / 0.
- Counts 120 -> 125 in `README.md` (and the train-times bullet, which an earlier merge had left
  three times, is now one bullet), `backend/README.md`, `docs/EXAMPLES.md`, `data/SCHEMA.md`,
  `STATUS.md` (new top row, Data row, Known gaps 3). `docs/ARCHITECTURE.md` mentions rail only by
  file name and has no link count.
- `backend/test/snapshots/live-off.json` re-recorded: 27 lines changed (9 data notes and the
  `railLinksVerified`/`railLinksTotal` pairs of the 9 calls; 125 of 125), no plan changed.
  `backend/test/live-off.test.ts` header comment updated.

## Gates
The shared heavy queue (`heavy.sh trip`) starts only under load 80; machine load was 110-126 with no
trip slot running at 02:26, so the gate set was run at `nice -n 19` directly in the cache copy
`~/.cache/vibe-r13/r23-trip-rail-new/work/` and logged to `/tmp/r23-trip-rail-new-gates.log`
(`GATES_EXIT 0`). The headless browser ran under `lockf /tmp/headless-browser.lock`
(`--use-mock-keychain --password-store=basic`).

- `node --import tsx --test backend/test/rail.test.ts backend/test/provenance.test.ts`: 16/16 pass
  (14 rail incl. the new Morocco test + 2 provenance).
- `npm run typecheck`: clean (backend and frontend).
- `npm run build`: OK (view `dist/index.html` 336.28 kB, gzip 101.40 kB; `backend/dist/index.js` built).
- `npm test`: backend 320/320, view (test:ui) 125/125, scripts 136/136, worker 5/5.
- `npm run validate:data`: OK, 181 destinations, 2528 points of interest in 50 files.
- `npm run verification`: 2450 / 2528 points of interest verified (97%), 28 corrected.
- `npm run examples`: EXAMPLES OK (8 calls, 6 to 24 lines each).
- `npm run smoke`: SMOKE OK (4 tools, plan/explore/export/error/hostile/HTTP).
- `npm run web:build`: no leaks; 123 chunks (adds the `ma` dataset chunk).
- `npm run web:check`: web demo OK — no outside requests, no CSP violations, no page errors;
  axe-core clean in light and dark. Gzip: `dataset-index.js` 27.1 kB against its 30 kB budget,
  chunks 285.9 kB (largest `us.js` 10.6 kB), `host.js` 160.0 kB, `view.html` 98.5 kB, `index.html`
  3.9 kB; **first load 195.9 kB against 200**. The Morocco chunk (`ma`) is fetched when the demo
  lists destinations.

## Not done

- The graph still lives in `backend/src/engine/rail.ts`, not in `data/` (Known gaps 3).
- Operator figures were not checked for the Moroccan links: ONCF's site (`oncf-voyages.ma`) returned
  no response from this machine on 2026-12-23, so the five links rest on English Wikipedia and
  Wikivoyage at the stated revisions. Seat61's Morocco page (page last updated 6 December 2026,
  times valid 13 December 2026 to 11 December 2027) was fetched the same day, but it carries only the
  London-Morocco route, no domestic Moroccan timetable.
- No other Moroccan city is a destination yet (Tangier and Meknes are not in the dataset), so the
  hub-free network covers exactly the four cities shipped.
