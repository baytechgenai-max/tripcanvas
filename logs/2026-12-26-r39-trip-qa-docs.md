# 2026-12-26: QA of the docs after the round-38 merges (branch `r39/trip-qa-docs`)

Round 39, docs/examples only (no code, data or snapshots changed). Checked `README.md`, `docs/`,
`backend/README.md`, `CHANGELOG.md` and `STATUS.md` against the code, the dataset and the check
scripts (`scripts/check-examples.mjs`, `scripts/verification-status.mjs`, `scripts/test/docs-counts.test.mjs`,
`scripts/smoke.mjs`, `scripts/app-check.mjs`, `scripts/quickstart-check.mjs --list`).

## What was stale or broken

- **`README.md` had unresolved merge markers** (`<<<<<<< HEAD` / `=======` / `>>>>>>> a7d7cba`)
  around the `collection` feature bullet (lines 346–360). They hid the `collection` bullet from the
  rendered page and kept two older "Take it with you" bullets (one without CSV, one without HTML)
  beside the current one. Resolved by keeping the `collection` bullet and the current "Take it with
  you" bullet above it; all three markers and the two old duplicates are gone.
- **`README.md` server bundle size**: said "about 78 kB"; the built `backend/dist/index.js` is
  402,080 bytes (402.1 kB; 112 kB gzipped). Corrected.
- **`README.md` `check:app` counts**: said 21 of 21 in about 2 s. The check on the merged round-38
  tree passes **30 of 30** (0 warnings, 0 failed; 4 of 16 tools called) in 10.3 s. Updated (and the
  same dated figure in `docs/APP_CHECK_FINDINGS.md`).
- **`docs/ARCHITECTURE.md`**: the engine list still said rail durations "are approximate and not
  yet checked against timetables, so they ship as estimates" (all 145 links are sourced since
  2026-12-21); it repeated `answer what that graph can reach ... (railReach)` twice; the paragraph
  held two merge-joined fragments (a tail of `packing_list` and an older export list without the
  HTML page); and `ui/download-file` omitted `.csv` and `.html`. All repaired.
- **`backend/README.md`**: merge leftovers in the `avoid`/`returnToStart` paragraph ("sight is an
  error naming it." repeated; the data note split across two places and repeated); the License
  line still said "the repository is private for now" (public since 2026-12-20). Fixed.
- **`CHANGELOG.md`**: two `- Tools: plan_trip, ...` bullets; the first was the pre-HTML export list
  and the second the current one. Removed the stale duplicate.
- **`STATUS.md` top**: 72 stacked `_Last updated:` lines (one or more per branch, including three
  variants of `r27/cities-next3`); two `Data` rows (one for 198/2783 with mismatched "33 corrected"
  and "42 ... estimates", one for the old 192/2693 counts with "42 corrected" and "14 ... estimates");
  two "2769 of 2783 ..." data notes in "What ships today"; the MCP surface bullet listed only the four
  original tools and said rail durations were "approximate and unverified"; the View bullet's export
  list was missing CSV, HTML and the map formats; `Recent changes` started at r30 and duplicated the
  Tegucigalpa entry, with rounds 31–38 only in the `_Last updated` pile; Known gaps had two item 1s
  (17 unconfirmed/2676/2693 and 14 unconfirmed/2769/2783); Health rows carried 12-13 to 12-17 numbers
  (98 engine, 98 view, 29 script, build 350.9 kB / 75.4 kB, web demo 197.4 kB, check 21/21).
  Rebuilt the top: one `_Last updated` line for this round, the 70 distinct round notes folded into
  `Recent changes` as dated entries sorted newest first (all 112 entries), the duplicate rows and
  gaps removed, the Data row's figures aligned with the data (42 corrected, 14 unconfirmed, 14
  estimates), "What ships today" updated to sixteen tools, sourced rail times and every export, and
  the Health rows refreshed with the 2026-12-26 numbers below.
- **`docs/EXAMPLES.md`**: intro now names the `optimize_order` and `collection` blocks (added
  2026-12-26) beside `check_trip`.
- Summary of `docs/EXAMPLES.md` and `docs/UI.md`: the 22 documented tool calls, the 4 CLI blocks and
  the export button list match the server and `frontend/src/ui/dom.ts`; `README.md`'s CLI flag list
  matches `plan --help` and its 16-row tool table matches the 16 registered tools.

Left as written, on purpose: `docs/HOST_RUNS.md` says "the four tools" in its dated 2026-12-21
DeepSeek Harness run — that was true at the time; and older dated rows in `STATUS.md` keep their
history after the new evidence.

## Gates (cache copy `~/.cache/vibe-r13/r39-trip-qa-docs`, Node 24.22.0, merged round-38 tree)

- `npm run typecheck`: clean (backend + frontend).
- `npm run build`: view 357.41 kB single HTML (106.13 kB gzip); server `dist/index.js` 402,080 bytes
  (esbuild 392.7kb; 112 kB gzip).
- `node scripts/check-examples.mjs`: `EXAMPLES OK` (22 tool-call blocks + `plan --ics -`,
  `--csv -`, `--html -`, `--share`; `export_trip` html equals `plan --html -`).
- `npm run smoke`: `SMOKE OK` (16 tools over stdio and HTTP).
- `npm run validate:data`: `OK: 198 destinations, 2783 points of interest in 65 file(s)`.
- `node scripts/verification-status.mjs --strict`: `TOTAL 2769 / 2783 points of interest verified
  against an outside source (99%), 42 corrected`, no problems; 14 unconfirmed.
- `node --test scripts/test/*.test.mjs`: 144 pass, 0 fail (includes `docs-counts.test.mjs` 7/7
  after the edits).
- `node --import tsx --test backend/test/*.test.ts` (via the shared queue): 567 pass, 0 fail.
- `APP_CHECK_CHANNEL=chromium lockf /tmp/headless-browser.lock npm run check:app`: 30 passed,
  0 warning(s), 0 failed — 4 of 16 tools called, 12 not called, 10.3 s.
- View tests: 170/170 on the round-38 merged run; worker tests 5/5; `web:check` 16 tools, first load
  228.3 kB of the 232 budget (round-38 merged log). `scripts/quickstart-check.mjs --list`: 7
  README commands parsed.

## Not changed, on purpose

- No code, data, snapshots, CI or frontend changes; docs and this log only.
