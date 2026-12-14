# Data + engine + release stream — 2026-12-11

Scope: `data/`, `backend/`, `infra/`, non-UI `scripts/`. The trip-ui stream edited `frontend/` at the same time,
and this stream did not touch it. `STATUS.md` was left for the lead.

## 1. Dataset verification: blocked, coverage unchanged (485 → 485 of 888, 55%)

No outside source could be reached in this session:

- `WebSearch` returned `400 ... 'web_search_20250305' server tool is not available from the GitHub Copilot backend` on both tries (2 searches used of the 60 budget).
- `WebFetch` returned "Unable to verify if domain ... is safe to fetch" for both en.wikipedia.org and mapcarta.com.
- `curl` to Wikipedia, Wikidata and OSM was denied by the permission classifier.

Nothing was logged from memory, because the verification format requires a real source. The next slices are ready
to work from `npm run verification -- --list`:

- asia-east: 10 left, all with earlier `unconfirmed` notes. Suwon Hwaseong, Elephant Mountain, TST Promenade, Dragon's Back, Lamma,
  French Concession, Nanjing Road, Tianzifang, M50, Mutianyu. The Shanghai and Beijing points need a GCJ-02 check, about +0.005 to +0.006 degrees of longitude.
- asia-extra: 19 left (10 in Busan, 9 in Mumbai).
- americas-extra: 20 left (Los Angeles Walk of Fame, 10 in Miami, 9 in Havana).
- africa-me-oceania-extra shows 7/48 in the report. STATUS.md's slice list leaves it out, so add its 41 to the backlog.

## 2. Engine: 4 bugs fixed, 8 regression tests (54 → 62 engine tests)

Probes covered: every pair of the 66 cities as a 2-city trip at packed and relaxed pace, every city as a 1-day trip at every pace (dated and undated),
and synthetic cities for late fixed starts, long evening stops, all-closed sights and 8-hour sights on arrival days.

| # | Bug | Evidence before | Fix |
|---|---|---|---|
| 1 | **Trains across seas.** Any two "rail countries" within 1,800 km got a train option, so `travelMode:'train'` took the train Seoul→Tokyo (7.3 h), Busan→Osaka, Seoul→Beijing, Taipei→Shanghai, Shanghai→Osaka and Busan→Shanghai. Auto mode offered the same pairs a train alternative. | probe: `seoul tokyo train → train 1159 km 7.3 h` | `RAIL_NETWORK` maps each country to a network (japan, korea, china, taiwan, europe). A train needs both cities on one network. The Channel Tunnel keeps GB in `europe`. |
| 2 | **Train mode flew silently.** When no rail link existed, a train trip flew without saying so. | Sydney→Auckland in train mode: no warning | Warning: "No practical train for X to Y (no rail link, or too far for a day), so that leg flies." |
| 3 | **Overlapping stops late in the day.** The past-midnight clamp pulled a long evening stop back to 18:55 even when the stop before it ended later. On a packed day a 5.5 h club started at 18:25 while the previous stop ran to 19:20. A fixed 23:00 start overlapped the stop after it. The clamp could also start a stop before an arrival. A 7 h evening sight ended at "01:00", before its own start. | probes `full day + 5.5h club packed`, `fixed 23:00 3h` | `timeDay` never moves a stop earlier than the end of the previous stop or the start of the day. A stop that still cannot finish by 23:55 is left out, with a warning naming it, and it is not charged. |
| 4 | **NaN inputs leaked.** `days: NaN` gave `totalDays: NaN` and a "$NaN" budget. `travelers: NaN` and per-city `days: NaN` did the same. The server's zod schema blocks these, but the engine is also a library. | probe3 output | `given()` treats NaN as "not given". The days warning now reads "uses the recommended stay per city". |

Data rule: `scripts/validate-data.mjs` now rejects a `startTime` plus `durationHours` that runs past midnight, and
`data/SCHEMA.md` says so. All 5 current fixed-start sights pass. A test copy with Petra by Night at 23:00 fails as expected.

New tests are in `backend/test/schedule-edges.test.ts`: no cross-sea trains, a long evening stop after a full day, late fixed starts,
the arrival-day floor, a sight closed six weekdays, 1-day trips in all 66 cities × 3 paces × 3 date variants, a 60-day single city, and NaN inputs.
Tests 1, 2 and 8 assert exactly what the probes showed was broken. Tests 3 and 4 cover the same clamp with different shapes,
and reading the old code says they would fail; they were not run against the old code because this is not a git repo and no copy was kept.
Tests 5–7 guard edge shapes that were already correct.

Checked and fine: single-city trips, 1-day trips, all-closed days (each sight warned once, never dropped), and sunrise starts before 09:00.

**Bench** (`npm run bench`). Before the change: max trip 0.59 ms, 8 cities 0.45 ms. After: 0.78–1.15 ms and 0.57–0.87 ms.
The machine was loaded (load average about 13, other agents building), and untouched code moved by the same amount
(explore 0.19 → 0.22–0.31 ms, ics 0.20 → 0.21–0.26 ms). The change adds only O(stops) work, so treat this as noise and re-measure on an idle machine.

## 3. Release rehearsal

All of the items below passed (details in `reviews/2026-12-11-release-readiness.md`):

- build
- `npm pack -w backend` (236.9 kB, 15 files, both themes in the view)
- the packed tarball smoked from `/tmp` (SMOKE OK)
- Docker image built and smoked in the container over HTTP (initialize, tools/list, real plan_trip)

Found and fixed: `LICENSE` was missing from the tarball. The backend README said "three tools" while listing four.
Release blockers: no repo/tag/URL metadata, CI not enabled, clean registry install and npm name check not done (no network),
CHANGELOG not updated (outside this stream's scope), and browser checks still to re-run after the UI stream.

## Gate

`npm run typecheck && npm run build && npm test && npm run smoke && npm run examples && npm run validate:data` is green
(62 engine + 29 view tests). `verification --strict` is green.

## Files changed

- `backend/src/engine/planner.ts`: rail networks, train-mode warning, `timeDay` overflow, NaN inputs
- `backend/test/schedule-edges.test.ts` (new)
- `backend/README.md`: tool count
- `scripts/validate-data.mjs`: startTime must end by midnight
- `scripts/build-backend.mjs`: copies LICENSE into the package
- `data/SCHEMA.md`: startTime rule
- `reviews/2026-12-11-release-readiness.md`, this log (new)

Generated by the build: `backend/LICENSE`. Docker image `tripcanvas:rehearsal-2026-12-11` (local only).

## Left

1. Verification slices once a search route works: asia-east 10, asia-extra 19, americas-extra 20, then the larger files.
2. A rail-distance factor for routes that detour (Edinburgh→Amsterdam is 660 km straight, about 9–10 h by real rail).
3. The release blockers listed in the review.
4. CHANGELOG and STATUS entries for today's fixes. The lead writes these.
