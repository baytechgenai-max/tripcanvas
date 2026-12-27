# 2026-12-27: documentation and claims audit of main (branch `r46/trip-docs-round45`)

Round 46, docs only: no code, data, snapshot, view, script or CI change. Audited `README.md`,
`STATUS.md`, `CHANGELOG.md`, `CLAUDE.md`, `CONTRIBUTING.md`, `backend/README.md`, `docs/*.md`,
`data/SCHEMA.md` and `tools/mcp-app-check/README.md` against the tree at `main` (`1cfe877`). The
facts were measured in a cache copy (`~/.cache/vibe-r13/r46-trip-docs-round45`, Node 24.22.0): the
built server, `npm run report`, `npm run verification -- --list` / `--strict`, `npm run
validate:data`, `npm run build`, `npm run web:build`, and the dataset at each data commit read with
`git archive` and counted the way `scripts/verification-status.mjs` counts.

## What was stale or wrong, and what changed

| Where | Was | Now (measured) |
|---|---|---|
| `README.md` "Small and testable" | server bundle "about 492 kB (136 kB gzipped)" | "about 495 kB (137 kB gzipped)": `backend/dist/index.js` is **494,796 bytes = 494.8 kB** (137,036 bytes `gzip -9`; esbuild reports 483.2kb); the view is 358,693 bytes = 358.69 kB (vite: 106.35 kB gzip) as before |
| `README.md` CI Action line | "`npm ci` 1 s, 21 of 21 pass" (measured 2026-12-20) | "30 of 30 pass on 2026-12-27 after round 40, the same check and calls file as `npm run check:app`": `npm run check:app` on this tree is 30 passed, 0 warnings, 0 failed, 4 of 22 tools called, 18 not called, and `tools/mcp-app-check/action.yml` runs the same `scripts/app-check.mjs --render --strict --calls scripts/app-check.calls.json -- node backend/dist/index.js` (only `--format github` differs). The 2026-12-20 history is kept |
| `README.md` "About the data", Lomé / Malé / Castries | "14 of the 45 sight prices are estimates and 31 are free public places" | "10 of the 45 sight prices are estimates and 35 are free public places": `data/sources/2026-12-23-r28-cities-next4.json` has 10 sights with `cost.source: "estimate"` (Lomé 4, Malé 2, Castries 4) and 35 `free public place` (11, 13, 11); the destination files agree (10 sights with `costUSD > 0`). The 14/31 figures belong to round 27 (Tegucigalpa, Yaoundé, Dili), whose bullet already says 14/31 and does match its source record |
| `CHANGELOG.md` Data headline | "86 cities and 1139 points of interest ... (66 and 888 until 2026-12-21)" | "202 cities and 2843 points of interest ... (86 and 1139 until 2026-12-21; 66 and 888 before that)": the 0.1.0 Data section is the changelog of what ships, and 86/1139 was the state of round 15 only |
| `STATUS.md` Health, MCP App check row | "43 offline tests in `scripts/test/app-check*.test.mjs`" | "88 offline tests": 88/88 pass in `scripts/test/app-check-args/connect/output/package/sarif/watch.test.mjs` and `app-check.test.mjs` |
| `STATUS.md` Recent changes, r22/cities-africa | "175 -> 178 cities, 118 -> 121 countries, 2438 -> 2483 sights, 2360 -> 2405 verified" (repeated asia's transition) | "178 -> 181 cities, 120 -> 123 countries, 2483 -> 2528 sights, 2405 -> 2450 verified" (the commit after asia's: 178/120/2483/2405 at `c43a486` to 181/123/2528/2450 at `afa09a1`) |
| `STATUS.md` Recent changes, r27/cities-next3 | "189 -> 195 cities, 131 -> 137 countries, 2648 -> 2738 sights, 2606 -> 2696 verified (99%)" | "189 -> 192 cities, 131 -> 134 countries, 2648 -> 2693 sights, 2606 -> 2651 verified (98%)" (as the round's own log and the tree at `3372590` have it; the 192 -> 195 step is r28's) |
| `STATUS.md` Recent changes, r28/trip-cities-next4 | "14 of the 45 sight prices ... estimates and 31 are free public places ... 2651 -> 2721 verified (99%), 33 corrected" | "10 ... and 35 ..." and "33 -> 40 corrected" (the verify-25 pass `a8ae24e` is in the same merged tree: 40 corrected at `1a83ca6`) |
| `STATUS.md` Recent changes, r29/trip-cities-next5 | "2721 -> 2766 verified (99%), 40 corrected" | "2724 -> 2769 verified (99%), 40 -> 42 corrected" (2724/42 at `43df11e` to 2769/42 at `85dbf9d`; the round log's 2766 was its branch base) |
| `STATUS.md` Recent changes, r39/trip-cities-next | "2769 -> 2830 verified (100% by rounding), 42 corrected" | "..., 43 corrected" (Cricova Winery, corrected in `05bbbb3`, is before this commit: 43 corrected at `ae6f8f0`) |

After those five changes the `from -> to` chain in `STATUS.md` Recent changes reads, in merge
order: 86/1139 (1118 verified) -> 106/1409 -> 126/1707 -> 140/1929 -> 155/2151 -> 160/2228 ->
165/2297 -> 170/2366 -> 174/2422 (2344) -> 175/2438 (2360) -> 178/2483 (2405) -> 181/2528 (2450)
-> 183/2558 (2480) -> 186/2603 (2540 -> 2561) -> 189/2648 (2606) -> 192/2693 (2651 -> 2676) ->
195/2738 (2721 -> 2724) -> 198/2783 (2769 -> 2770) -> 202/2843 (2830 -> 2831). The counts were
read from the data and verification trees at the 20 commits concerned, not from the commit
messages.

## What was checked and matches

- **Tools.** `tools/list` on the built server: **22 tools**, all `readOnlyHint: true`,
  `openWorldHint: false`; **4 with `_meta.ui.resourceUri = ui://tripcanvas/view.html`**
  (`plan_trip`, `explore_destinations`, `suggest_trip`, `compare_trips`); **2 prompts**
  (`plan-a-trip`, `where-to-go`); **1 resource** (`ui://tripcanvas/view.html`,
  `text/html;profile=mcp-app`). `backend/src/server.ts` registers all 22; README (table and
  how-it-works), `backend/README.md`, `docs/ARCHITECTURE.md`, `STATUS.md` "What ships today" and
  `CHANGELOG.md` say twenty-two.
- **Dataset.** `npm run validate:data`: `OK: 202 destinations, 2843 points of interest in 69
  file(s), a phrasebook of 58 languages in 142 of 144 countries (2 with no entry)`.
  `npm run report`: files 69, cities 202, sights 2843 (14.1 per city), regions europe 62, asia 47,
  americas 42, africa 29, middle-east 12, oceania 10; categories landmark 822 ... nightlife 19;
  best per person/day budget **$23-$160 (median $67)**, mid **$65-$380 (median $166)**, luxury
  **$181-$1211 (median $490)**. The docs quote the tier names and the room-shared-by-two rule,
  not dataset-wide ranges, and those still match. 144 distinct countries in the data.
- **Verification.** `--strict` and `--list`: `TOTAL 2831 / 2843 points of interest verified against
  an outside source (100%), 43 corrected`, exit 0; `--list` adds **12 ids**: fez-souk-el-attarine,
  fez-cooking-class, la-paz-mi-teleferico, miami-coconut-grove, port-of-spain-tamana-caves,
  cartagena-la-boquilla-mangroves, shanghai-french-concession, bali-sanur-beach,
  kathmandu-nagarkot, phuket-phang-nga-bay, dushanbe-varzob, venice-gondola-ride. STATUS Data
  row and Known gaps 1, README, `backend/README.md`, `docs/EXAMPLES.md`, `data/SCHEMA.md` and
  CHANGELOG agree (12 unconfirmed, 12 ship as estimates, 43 corrected).
- **Rail.** `RAIL_LINKS` has **145 links over 69 nodes**, `UNVERIFIED_RAIL_LINKS` is empty:
  "145 of 145" in every doc that quotes it (README's "145 sourced direct links over 69 station
  nodes", STATUS, EXAMPLES, SCHEMA) matches.
- **README "About the data" sight-price counts** for the 2026-12-21..26 batches, counted from
  `data/sources/*.json`: r15 53/270, r16 68/298, r16-2 93/222, swiss 22+20 = 42/125, r25 11/34,
  r26 13/32, r27 14/31, r29 13/32, r39 18/42, and the "all N are estimates or free public places"
  bullets (Moscow 16, Tehran/Isfahan/Baghdad 45, Lusaka/Harare/Maputo 45, San Juan/Managua 30,
  Luanda/Gaborone/Suva 45) all match. Only the r28 bullet was wrong (fixed above).
- **Scripts.** 45 names in root `package.json` `scripts`; every `npm run <x>` named in the docs
  exists (27 distinct). README's Development list and `CLAUDE.md`'s Commands list match the
  scripts they name (`build`, `test`, `validate:data`, `verification` with `--strict`/`--fix`/
  `--list`, `report`, `smoke`, `examples`, `e2e`, `demo`, `web:build`, `web:check`,
  `skeleton:check`, `check:create`, `layout`, `a11y`, `bench`, `preview`, `typecheck`,
  `start:http`). The workspace-prefixed `backend:*` / `frontend:*` scripts are npm-internal and
  not documented, as before.
- **Doc-run commands.** `node backend/dist/index.js plan --help` and `setup --help` exit 0; the
  hosts `setup` lists (claude-desktop, vscode, claude-code, codex, cursor, gemini, opencode,
  copilot, cline, roo, kilo, zed, continue, goose, qwen, kimi, crush) are the ones README
  describes; `node scripts/app-check.mjs --help`, `validate-data.mjs --help`,
  `verification-status.mjs --help` exit 0; `quickstart-check.mjs --list` shows the same 7
  commands. The npx one-liners are pinned to `d7211c6`, which is in the history and contains
  `scripts/cli.mjs`, `create-app.mjs`, `app-check.mjs`, `make-skeleton.mjs` and
  `tools/mcp-app-check`.
- **docs/EXAMPLES.md.** `npm run examples`: `EXAMPLES OK` — 30 tool-call blocks, 3 CLI formats
  (`plan --ics -`, `--csv -`, `--html -`), `export_trip html` byte-identical to `plan --html -`,
  and `plan --share`; the phrasebook counts and the data note in the page are the current ones.
- **Commit shas.** README's only sha is `d7211c6` (2026-12-20, "Reorder: e2e touch drag on
  screen..."); STATUS's own-repo refs (`5401c73`, `b80d2db`) exist. The other hex strings the
  sweep flagged are other projects' commits in STATUS (kimi-cli `9ab1286`, Crush `fab3133`, ...),
  in `docs/APP_CHECK_FINDINGS.md` (Baton, Vibe Atlas, FounderKit) and KML colour codes in
  EXAMPLES, not TripCanvas commits.
- **Sizes and counts in STATUS.** Build row: `backend/dist/index.js` 494,796 bytes (137,036
  gzip -9), view 358,693 bytes (106.35 kB gzip per vite) match this build. Web demo row, computed
  with `web-demo-check.mjs`'s own method (`zlib.gzipSync`): host.js 229.3 of 233, dataset-index.js
  29.4 of 30, view.html 103.3 of 115, index.html 4.3 of 6, 144 chunks largest us.js 10.6 of 16,
  first load 267.5 of 271 — all identical to the row. Test counts in the History clauses only
  grow going forward (engine 86 -> 95 -> 567 -> 653 -> 655 -> 668 -> 670 -> 677 -> 678, scripts
  144 -> 185 -> 189, check 20 -> 21 -> 26 -> 30).
- **Message notes in README** (npm install timings, check runs on the official examples, host
  runs in `docs/HOST_RUNS.md`) are dated reports of runs not repeated here (no network, and
  Playwright's Chrome is not installed system-wide); left as written.

## Gates (cache copy `~/.cache/vibe-r13/r46-trip-docs-round45`, Node 24.22.0, `main` 1cfe877)

- `npm run validate:data`: OK, 202 destinations, 2843 points of interest in 69 files, 58 languages
  in 142 of 144 countries (exit 0).
- `npm run verification -- --strict`: `TOTAL 2831 / 2843 ... (100%), 43 corrected`, exit 0;
  `--list`: same totals plus the 12 ids above, exit 0.
- `npm run examples` (after the build): `EXAMPLES OK`, 35 `ok` lines, exit 0.
- `npm run build`: view `dist/index.html` 358.69 kB (106.35 kB gzip), 358,693 bytes; backend
  `dist/index.js` 494,796 bytes (494.8 kB, 137,036 gzip -9; esbuild 483.2kb), exit 0.
- `npm run web:build`: exit 0, no leaks — index.html 11.3 kB, host.js 796.7 kB, dataset-index.js
  145.2 kB, 144 chunks 753.7 kB, view.html 350.3 kB (raw KiB); gzip numbers under "matches"
  above. `web:check` not run (browser lock held by another agent).
- `node --test scripts/test/docs-counts.test.mjs`: 8/8, exit 0 (rerun after the doc edits).
- `node --test scripts/test/app-check*.test.mjs`: 88/88, exit 0.
- `check:app` (`APP_CHECK_CHANNEL=chromium node scripts/app-check.mjs --render --strict --calls
  scripts/app-check.calls.json -- node backend/dist/index.js`, under `/tmp/headless-browser.lock`
  with the cached Playwright Chromium 1255): **30 passed, 0 warning(s), 0 failed — 4 of 22 tools
  called, 18 not called**, 36.3 s (machine load 136). The first 8 attempts hit the lock (exit 75,
  another agent's run); the ninth got it. 36.3 s is load, not a regression: 4.8 s was measured on
  a quiet machine in round 41.

Not run: full `npm test`, `typecheck`, `smoke`, `e2e`, `layout`, `a11y`, `web:check` — doc-only
changes, and other agents were running the heavy suites.

## Noticed, deliberately left

- `logs/2026-12-23-r28-cities-next4.md` repeats the 14/31 slip ("5 editorial estimates, 10 free
  public places" for Castries; its own numbers then sum to 11, not 14): a dated round log, history
  like other dated logs. The README bullet it fed is fixed.
- `infra/github/workflows/ci.yml` is behind `.github/workflows/ci.yml`: it lacks the `ci/**`
  push trigger, the `uses: ./tools/mcp-app-check` step and the `os` job (macOS/Windows). README,
  `docs/FORK_AS_TEMPLATE.md` and `CLAUDE.md` call it "the copy for forks". It is a CI file, not a
  doc, and was not changed here.
- `STATUS.md` QA entries (e.g. `r27/trip-qa-r26`, `r24/trip-qa`) keep the counts of the branch
  and commit they name ("on `e69881d`"); only the city-add entries above were made to chain.
- `README.md` "For travellers" has the "Take it with you." bullet twice: the current one (CSV,
  HTML, share link) and an older, shorter one. Both are accurate; a duplicate, not a false claim,
  so it was left for a tidy-up pass.
- `CLAUDE.md`'s known-stale lines (engine list missing `provenance.ts`/`echo.ts`, frontend list,
  the infra CI copy line) stay the owner's call, as STATUS Known gaps 4 says.
- README's `#d7211c6` pin is kept; it resolves and contains the `create`/check CLI.
