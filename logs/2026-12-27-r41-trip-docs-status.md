# 2026-12-27: QA of the docs and STATUS after round 40 (branch `r41/trip-docs-status-round40`)

Round 41, docs only: no code, data, snapshot, script or CI change. Checked `README.md`,
`backend/README.md`, `docs/ARCHITECTURE.md`, `docs/EXAMPLES.md`, `docs/UI.md`, `CHANGELOG.md` and
`STATUS.md` (and the one dated figure in `docs/APP_CHECK_FINDINGS.md`) against the round-40 merged
code: the 22 tools, `day_plan`'s description and options, the test and gate numbers, the web-demo
budgets (host.js 233 kB, first load 271 kB), the verified counts and the view QA work.

## What was stale or broken

- **`README.md`**: `check:app` still said "30 of 30 pass on 2026-12-26 after round 38, 4 of 16
  tools called, about 10 s"; on the round-40 merged tree it is **30 of 30, 0 warnings, 0 failed,
  4 of 22 tools called, 18 not called, 4.8 s**. The "Small and testable" bullet said "one 357 kB
  HTML file (106 kB gzipped), the server bundle is about 400 kB (112 kB gzipped)"; the fresh build
  is view **358.69 kB (106.35 kB gzip)** and server `dist/index.js` **492,325 bytes = 492.3 kB
  (136 kB gzip -9; esbuild reports 480.8kb)**. The `collection` paragraph said "omit for all 198
  cities"; the dataset has 202.
- **`backend/README.md`**: the round-39/40 merges left the opening paragraph with the tool list
  twice over (two copies of explore / export / compare, collection / phrasebook, optimize_order /
  split_costs, plus a dangling "plus an"). Rewritten as one sentence naming all 22 tools,
  including `day_plan`, `walking_tour` and `split_costs`. The `split_costs` paragraph had been
  spliced into the middle of `collection`'s (`... No match is a \`No sights match\` split_costs
  divides ... message, not an error.`); moved back after collection's closing sentence. At the
  bottom the data-note sentence was repeated ("`2830 of 2843 sights` sight is an error naming
  it." and a second "2830 of 2843 sights and 145 of 145 ..."); one copy kept.
- **`docs/ARCHITECTURE.md`**: the engine bullet had run together into one very long line after
  the merges and ended in an orphan fragment ("argument, so tests can pass a synthetic city.")
  cut off from the provenance sentence. Rewrapped, with the closing sentence restored
  (`provenance.ts` holds the verified share and the data note that closes every text result; the
  engine takes the dataset as an argument). Added `budget.ts` (`budget_breakdown`), which the
  engine list never named. The Testing table said layout and a11y run "on six fixtures"; both now
  run ten preview pages and the placeholder (layout with the reorder switch on and off; a11y
  light and dark plus the forced-colours check).
- **`CHANGELOG.md`**: two "Every tool result labels what is unverified" bullets, the stale first
  one quoting "2770 of 2783 sights" (the current one is 2830 of 2843); removed. `find_sight`
  said "across all 198 cities" → 202.
- **`STATUS.md`**: the merges had stacked **86 `_Last updated` lines** again and duplicated Health
  rows (4 × Data, 2 × Engine speed, View speed, Package, Web demo), with the MCP surface bullet
  spliced ("sixteen tools ...", an old data note "2769 of 2783", "2770 of 2783" and "2676 of
  2693"), and five stacked Known-gaps item 1s. Rebuilt the top:
  - one `_Last updated` line for this round; the 86 notes folded into `Recent changes` as dated
    entries where they were missing (six round-39 branches: `r39/trip-qa-cli`,
    `r39/trip-qa-engine`, `r39/trip-walking-tour`, `r39/trip-compare-destinations`,
    `r39/trip-split-costs`, `r39/trip-qa-docs`) — the other 80 were already there;
  - `Recent changes` also gains the round-40 five-tool QA (`r40/trip-qa-new-tools`, which had
    updated CHANGELOG and its log but never STATUS) and this docs pass; the phrasebook entry now
    says 58 languages mapped to all 144 countries, 142 covered, 38 with `notCovered` (was 138 of
    140, 36);
  - Health: one row per area with the 2026-12-27 merged-tree numbers (build, types, 670 backend,
    210 view, 189 scripts, 5 worker, smoke 22 tools, examples, e2e, layout 320 cases, a11y 80/80,
    Data with 2830/2843 and 43 corrected / 13 unconfirmed, Web demo with 22 tools and host.js
    228.9 of 233 / first load 267.1 of 271, check:app 30/30 with 4 of 22 tools called);
  - "What ships today": planning engine list completed, view notes Explore/Suggest cards and the
    compare table, MCP surface lists all 22 tools (four draw in the view) and the current data
    note;
  - Known gaps: one Data verification item (2830/2843, 13 unconfirmed with their reasons), then
    the release blockers, rail and smaller items unchanged.

Left as written, on purpose: `docs/UI.md` was already current after the round-40 view QA (the
`#result-status` line for comparisons, the `ul.cmp-climate` label, the QA guards list, the
text-only round-39 tools); `docs/EXAMPLES.md` is gated by `npm run examples`; older dated rows in
STATUS and CHANGELOG keep their history; `CLAUDE.md`'s stale lines stay the owner's call.

## What was checked and matches

- **Tool counts**: 22 in `backend/src/server.ts`, `scripts/smoke.mjs`, `scripts/web-demo-check.mjs`
  and the tests; README tool table and how-it-works cover all 22 (added in rounds 39-40), and the
  two `day_plan` blocks are in EXAMPLES. `docs/UI.md` lists the four view tools and the text-only
  tools correctly.
- **`day_plan`**: schema `dayPlanInput` (planInput with `destinations` optional plus `day` 1..MAX_DAYS
  int, `city`, `date`), description (09:00 start or arrival, morning first, noon lunch hour,
  evening 18:00, nightlife 20:00, 1.2 km walk at 4.5 km/h else transit 10 min + 22 km/h, closure
  drops and replacements) and `structuredContent` fields match README, backend/README,
  docs/ARCHITECTURE, CHANGELOG and EXAMPLES.
- **Phrasebook and dataset counts** in README, backend/README, CHANGELOG, STATUS and EXAMPLES:
  `scripts/test/docs-counts.test.mjs` 8/8.

## Gates (cache copy `~/.cache/vibe-r13/r41/trip-docs-status-round40`, Node 24.22.0, round-40 merged tree)

- `npm run build`: view `dist/index.html` **358.69 kB (106.35 kB gzip)**; backend
  `dist/index.js` **492,325 bytes (480.8kb esbuild; 136 kB gzip -9)**.
- `npm run examples`: `EXAMPLES OK` — 22 tool-call blocks (including both `day_plan` blocks),
  `plan --ics -`, `--csv -`, `--html -`, `--share` and `export_trip html` all match the fresh build.
- `npm run typecheck`: clean (backend + frontend).
- `npm test`: backend **670/670**, ui **210/210**, scripts **189/189**, worker **5/5**.
- `npm run smoke`: `SMOKE OK` (22 tools over stdio and HTTP).
- `npm run validate:data`: `OK: 202 destinations, 2843 points of interest in 69 file(s), a
  phrasebook of 58 languages in 142 of 144 countries (2 with no entry)`.
- `node scripts/verification-status.mjs --strict`: `TOTAL 2830 / 2843 points of interest verified
  against an outside source (100%), 43 corrected`, RC 0.
- `node --test scripts/test/docs-counts.test.mjs`: 8/8.
- `APP_CHECK_CHANNEL=chromium npm run check:app` (under the browser lock): **30 passed, 0
  warning(s), 0 failed — 4 of 22 tools called, 18 not called, 4.8 s**, RC 0.
- `npm run preview`, then `npm run a11y` and `npm run layout` (patched cache copies pointing at
  the cached Playwright Chromium 1259, under the lock): `A11Y OK`, **80/80** (74 axe scans + 6
  forced colours); `LAYOUT OK: 320 overflow cases (72 with the reorder switch on, 44 px targets),
  4 auto-pick cases`.
- `npm run web:build && npm run web:check` (patched cache copy, under the lock): 22 tools listed;
  host.js 228.9 kB of 233, dataset-index.js 29.4 of 30, view.html 103.3 of 115, index.html 4.3 of
  6, 144 chunks (largest us.js 10.6 kB), first load 267.1 kB of the 271 ceiling; leak scan clean;
  `web demo OK`, RC 0.
- `npm run e2e` (patched cache copy, under the lock): `E2E OK`, RC 0.

## Not changed, on purpose

- No code, data, snapshots, scripts, CI or frontend changes; docs and this log only.
