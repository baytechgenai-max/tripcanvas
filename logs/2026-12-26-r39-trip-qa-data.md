# 2026-12-26: QA validation tooling (branch `r39/trip-qa-data`)

Strengthened `scripts/validate-data.mjs` and added `scripts/test/validate-data.test.mjs`.
No city was added and no verification status was changed.

## What the validator now checks (beyond the existing schema rules)

Every failure names the file, the record and the sight, e.g.
`asia-east.json > [7] beijing > pois[9] beijing-beihai-park: lat 39.92444 has more than 4 decimal places`.

Cross-file checks (new):

- **Unique names.** Destination names and aliases are unique across the dataset, and a city's
  alias may not equal another city's name or alias. Comparison folds case, spacing and accents;
  exact repeats inside one city's `aliases` fail, while accented and plain spellings of one alias
  (`Quebec` / `Québec`, `Benin` / `Bénin`, 11 real pairs) are allowed because both are kept on
  purpose.
- **Unique sight names within a city** (the same name in another city is allowed — 38 real
  cross-city pairs such as `Central Market` are legitimate). Duplicate destination ids, sight
  ids and verification ids were already checked; the existing id checks are kept and tested.
- **Coordinates.** `lat` in -90..90, `lon` in -180..180 (range was checked), at most 4 decimal
  places (new), not `0, 0` (new), and still within 90 km of the city centre. A broken centre no
  longer produces a spurious distance error for every sight.
- **Country consistency.** A `countryCode` must always carry the same `country` name and a
  `country` name the same code across every file.
- **Sights too close across different cities.** Any two sights of different cities within
  100 m fail (`SHARED_SIGHT_KM = 0.1`). A place that really is a day trip from both cities is
  listed in `KNOWN_SHARED_SIGHTS` with its reason and is printed as a `note`; the gate still
  fails on any other pair within 100 m. A test keeps `KNOWN_SHARED_SIGHTS` honest (each pair
  must still exist, in two cities, within 100 m).
- **Field hygiene.** Duplicate `bestMonths`, duplicate `languages` and duplicate `aliases`
  fail; `timezone` must be a real IANA zone (checked with `Intl.DateTimeFormat`); missing
  `climate`, `dailyCostUSD`, `pois` or `tips` now say so by name (instead of a type error for a
  missing object), and `pois` shorter than 6 reports how many it has.

Verification-log checks (new; run for every file in `data/destinations/`, and for any file
passed on the command line that lives there):

- A `data/verification/<file>.json` exists for the destination file; in a full run a verification
  file with no destination file fails; the log is a JSON array of objects.
- One entry per sight in the file (a missing entry names the sight), every entry is a sight of
  that same file (an unknown id or an id that belongs to another file names both), no duplicate
  entries in a log.
- `checked` is a real `YYYY-MM-DD` date (impossible dates such as `2026-02-30` fail) and not in
  the future.
- `status` is `confirmed`, `corrected` or `unconfirmed`.
- `confirmed` and `corrected` entries cite a `source`; an `http(s)` source must parse as a URL
  (plain-text citations from older logs, 73 entries in three files, are still accepted because
  the schema requires a source, not a URL). `unconfirmed` entries must say in `note` what was
  searched (all 14 do).
- A `corrected` entry's `note` records the move as `lat/lon <oldLat>, <oldLon> -> <newLat>,
  <newLon>` (the form 40 of the 42 corrected entries already used); the new point must be the
  point in the file within 4-decimal rounding (0.00011 degrees) and the old point at least 10 m
  away.

`validateDataset({ rootDir, files, today })` is exported for tests; running the script directly
is unchanged (`node scripts/validate-data.mjs [file ...]`), as is the final `OK: N destinations,
M points of interest in K file(s).` line. Notes (the two known shared sights) are printed above
it. Files outside `data/destinations/` still get the schema and cross-file checks but no
verification check (there is no log to compare with).

## What the new checks found

`npm run validate:data` before the change: `OK: 198 destinations, 2783 points of interest in
65 file(s).` With the new checks in place and before the two safe fixes: `FAILED: 5 problem(s) in
65 file(s).` (3 coordinate-precision errors on the two Beijing sights and 2 corrected-note
errors), with the two shared sights printed as notes. After the fixes: `OK: 198 destinations,
2783 points of interest in 65 file(s).` with the same 2 notes, exit 0.

Against the dataset as it stood (198 cities, 2783 sights, 65 files, 65 logs):

| Finding | Records | Action |
|---|---|---|
| 5-decimal coordinates (schema: 4 decimals) | `beijing-beihai-park` (39.92444, 116.38306), `beijing-old-summer-palace` (40.00722, 116.2925) | **Fixed**: rounded to 4 decimals (39.9244, 116.3831 and 40.0072, 116.2925), the same rounding their Wikipedia sources carry and every other point already follows; well under the 400 m tolerance |
| Corrected note without the `lat/lon old -> new` form | the same two Beijing verification entries | **Fixed**: note now starts with `lat/lon 39.9255, 116.389 -> 39.9244, 116.3831.` / `lat/lon 40.008, 116.2982 -> 40.0072, 116.2925.`; the rest of each note, its status, source and date are unchanged |
| Sights of two cities 24 m apart | `kyoto-nara-park-todaiji` (Kyoto) is 24 m from `nara-todai-ji` (Nara) | **Reported, not changed**: the Kyoto entry (checked 2026-12-03, Wikidata Q460367, indexed 10th of 14) is a day-trip listing of Nara's Todaiji; Nara now also lists its own. Kept in `KNOWN_SHARED_SIGHTS` until the lead decides whether Kyoto keeps the day trip |
| Same place listed in two cities at 0 m | `geneva-chillon` and `lausanne-chillon-castle` (Chateau de Chillon, in Veytaux) | **Reported, not changed**: both cities' lists and source records (`2026-12-22-r19-swiss.json`, `-swiss2.json`) chose it as a day trip; kept in `KNOWN_SHARED_SIGHTS` |

Nothing else was found: no duplicate destination ids, names or aliases, no duplicate sight names
within a city, no duplicate sight or verification ids, no out-of-range or `0, 0` coordinates, no
country name/code disagreement, no missing or unknown verification entries, no bad or future
`checked` dates, no bad status, no missing source, and no corrected note whose new point
disagrees with the file (42 corrected: 40 already had the `lat/lon old -> new` form and all 42
new points match the file).

Reported but outside this validator's scope (seen while checking): the older verification logs
cite `https://en.wikipedia.com/...` (22) and `https://wikipedia.com/...` (3) instead of
`wikipedia.org`; the validator accepts any parsable `http(s)` URL, so those are not flagged.

## Gates

Run from `~/.cache/vibe-r13/r39-trip-qa-data/repo` (rsync of the worktree, `node_modules`
symlinked from the main checkout, Node 24.22.0). The first pass went through the shared heavy
queue (`sh ~/.cache/vibe-r13/heavy.sh trip ...`). Machine load stayed 110–190, so the queue
paused the job whenever load passed 120: it finished typecheck, build, validate:data,
verification, examples and the backend suite (566 pass, but `test/allow-origin.test.ts` was
SIGSTOPped mid-test and hit its 60000 ms timeout: 1 cancelled, job exit 1), then sat paused in
`test:ui` for over 20 minutes. The job was stopped and the rest of the gates were run in the
same cache copy at `nice -n 19` (the way the round-24 QA log did), which does not pause tests.

First pass (heavy queue):

- `npm run typecheck`: exit 0 (backend and frontend).
- `npm run build`: exit 0.
- `npm run validate:data`: exit 0 — `OK: 198 destinations, 2783 points of interest in 65 file(s).`
  (2 notes: the two known shared sights).
- `node scripts/verification-status.mjs --strict`: exit 0 — `2769 / 2783 points of interest
  verified against an outside source (99%), 42 corrected.`
- `npm run examples`: `EXAMPLES OK`.
- `npm test -w backend`: 566 pass, 0 fail, 1 cancelled (the pause-induced timeout above).

Second pass (same tree, `nice -n 19`, after the first pass's timeout and the queue pause):

- `node scripts/validate-data.mjs`: exit 0 — `OK: 198 destinations, 2783 points of interest in
  65 file(s).` (2 notes).
- `node scripts/verification-status.mjs --strict`: exit 0 — 2769 / 2783 (99%), 42 corrected.
- `node scripts/check-examples.mjs`: `EXAMPLES OK`, exit 0.
- `npm run test:ui`: 170/170, 0 fail, exit 0.
- `npm run test:worker`: 5/5, 0 fail, exit 0.
- `npm run smoke`: `SMOKE OK`, exit 0 (16 tools; resource `text/html;profile=mcp-app`, 349 kB;
  stdio and HTTP).
- `npm test -w backend`: 567/567, 0 fail, 0 cancelled, exit 0 (17.1 s).
- `npm run test:scripts` (final tree, after the STATUS/README/SCHEMA edits): 172/172 (144
  before + 28 in `scripts/test/validate-data.test.mjs`), 0 fail — includes `docs-counts` 7/7
  with the new STATUS row.

## Notes for the lead

- Decision wanted, not changed here: `kyoto-nara-park-todaiji` (Kyoto, 10th of 14 sights,
  checked 2026-12-03 against Wikidata Q460367) is 24 m from `nara-todai-ji` (Nara). It is a
  Kyoto day-trip listing of Nara's Todaiji; if Kyoto keeps it, the `KNOWN_SHARED_SIGHTS` entry
  stays (with the reason); if it is dropped, remove the sight, its verification entry and the
  `KNOWN_SHARED_SIGHTS` entry (the test fails when an entry goes stale).
- `geneva-chillon` and `lausanne-chillon-castle` are the same point, 0 m apart; both source
  records (`data/sources/2026-12-22-r19-swiss.json`, `-swiss2.json`) list Chillon Castle as a
  day trip, so it is kept in `KNOWN_SHARED_SIGHTS`. `kyoto-nara-park-todaiji` and
  `geneva-chillon` are also the two sights whose own city centre is far (36 km, 64 km).
- If a new city adds a sight within 100 m of another city's sight, `validate:data` now fails
  with both ids and the distance; a genuine shared day trip goes in `KNOWN_SHARED_SIGHTS` with
  a reason. The 100 m threshold is `SHARED_SIGHT_KM` in the validator.
- Data edits are only the two Beijing sightings' coordinates (4-decimal rounding, under 5 m)
  and the two Beijing verification notes' new `lat/lon old -> new` prefix; no status, source,
  date, count or city changed.
- Older verification logs cite `en.wikipedia.com` (22) and `wikipedia.com` (3) while
  `wikipedia.org` is the canonical host; not flagged by the validator and not changed here.
- A new verification entry must now have a `note` when `unconfirmed` and a `lat/lon old -> new`
  note when `corrected`; whoever writes verification logs this round should follow that.

## Files

- `scripts/validate-data.mjs` — rewritten with the checks above, `validateDataset()` export.
- `scripts/test/validate-data.test.mjs` — 28 tests: clean dataset, every new rule (with the
  record named), CLI exit codes on the real dataset and on temp fixtures, and guards on the real
  dataset (`validateDataset()` has no errors; every `KNOWN_SHARED_SIGHTS` pair still exists).
- `data/destinations/asia-east.json`, `data/verification/asia-east.json` — the five safe fixes.
- `data/SCHEMA.md` — the new rules are documented next to the validate commands.
- `docs/ARCHITECTURE.md`, `README.md` — one line each describing the validator.
