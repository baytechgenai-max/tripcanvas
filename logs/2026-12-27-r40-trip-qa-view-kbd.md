# 2026-12-27: QA of the view for keyboard and assistive-technology use (branch `r40/trip-qa-view-kbd`)

Round 40. Frontend QA of the TripCanvas view with the round-39 tools in mind: Tab order through the
globe, itinerary and budget controls; focus visibility; Escape/Enter in dialogs; aria labels and
live-region announcements for new results (`rail_options`, `walking_tour`, `split_costs`,
`phrasebook`, `compare_trips`); heading order; and nothing announced twice. No backend tool, data
or snapshot changed.

## What the audit found

- **No view for the round-39 text tools.** `rail_options`, `walking_tour`, `split_costs` and
  `phrasebook` are registered with `server.registerTool` (no `_meta.ui`), so hosts never open the
  view for them; their answers are plain text for the model. If a host passes one of those results
  to an already-open view, `readModel` turns it away (its `kind` is `rail-options` /
  `compare-destinations`, or there is no `kind` at all), the trip on screen stays, and nothing is
  announced — the model's reply is the only thing a screen reader hears. Locked in by a test.
- **A comparison was silent (fixed).** `compare_trips` does have a view, and a comparison result
  arrives from the host with no control focused. `resultSummary()` returned `''` for it, so the
  panel was replaced silently. It now announces once in `#result-status`: "Trip comparison of
  <A> (A) and <B> (B). <first headline difference>" — both trip titles and who is cheaper per
  person per day at mid tier (the same line the table and the verdict list show). A trip stays
  silent on purpose (the focused switch carries the change; reorder moves use `#move-status`).
- **The comparison's climate list had no name (fixed).** `ul.cmp-climate` gains
  `aria-label="First-city climate"`, like `ul.cmp-verdicts`' "Differences".
- **Dialogs: none.** The view renders no `<dialog>`, no `role="dialog"` / `alertdialog` and no
  `aria-modal`; Escape is handled in one place only (cancelling a reorder drag in `ui/reorder.ts`),
  and Enter/Space on a radio group option is the native button activation (`segmented()`), with
  arrow keys, Home and End moving and selecting.
- **Nothing is announced twice.** `main.ts` owns all five `role="status"` regions (toast, globe
  pick, `#move-status`, `#result-status`, the placeholder caption) and writes `#result-status`
  from one call to `resultSummary(model)`; no layout draws a live region or `aria-live` of its
  own. The e2e already drives the globe, the switch groups with arrows and every view-initiated
  re-plan in all three layouts.
- **Headings and tab order were already sound.** One `h1` per view, no skipped levels, day
  headings outside `<summary>` (existing guard, now also covering the comparison through every
  layout); Tab starts at the globe canvas, then the layout picker and the checked option of each
  switch group (Classic: picker last in its controls row; Timeline and Compact: picker first),
  then the actions, city strip and days; Compact's closed days contribute only their `<summary>`;
  a comparison has one Tab stop (the layout picker). Every control has a focus ring
  (`button`, `select`, `summary`, `.globe`, and the `tabindex="-1"` headings main.ts focuses).

## Tests and docs

- `frontend/test/view-qa.test.mjs` (+10 tests, 40 in the file; `npm run test:ui` 200 → 210):
  - `resultSummary` for a comparison (both titles and the first headline, not the h1 or subtitle
    again; every view kind announced except the two trips, no two sharing a line);
  - the round-39 text-only results (`rail-options`, `walking-tour`, `split-costs`, `phrasebook`,
    `compare-destinations`) are ignored by `readModel`;
  - Tab order per layout: the first four stops are the picker and the checked option of each
    switch group, in order (tier, pace, travel mode), every stop named and enabled, each city
    chip a stop; Compact's closed days out of the order until opened; a comparison's only stop
    is the picker;
  - no dialog role/element and no theme live region in any view; five shell live regions written
    from one place; Escape only cancels a drag;
  - the globe and focused-heading focus rings are in the `style.css` ring test.
- `docs/UI.md`: the `#result-status` paragraph (comparison line, shell ownership, the text-only
  tools), `ul.cmp-climate`'s label, the QA guards list (tab order, dialogs, live regions, focus
  rings, round-39 results).
- `CHANGELOG.md`, `STATUS.md`: round-40 entries.

## Verified (from the cache copy `~/.cache/vibe-r13/r40/trip-qa-view-kbd`)

- `npm run typecheck -w frontend` and `-w backend`: clean.
- `npm run test:ui`: 210/210 pass (before: 200/200); `frontend/test/view-qa.test.mjs` 40/40.
- `npm run build -w frontend`: view 358.69 kB (106.35 kB gzip).
- `npm run a11y` (patched cache copy, Playwright Chromium 1259, on the rebuilt view):
  **80/80 ok, 0 violations** — 37 preview cases (10 samples × 3
  layouts + 2 reorder + the placeholder) × light and dark at 390 px = 74 axe scans (`wcag2a`,
  `wcag2aa`, `best-practice`, contrast on; every comparison page clean in Classic, Timeline and
  Compact in both schemes) plus 6 forced-colours cases (0 chosen switches filled like the rest).
  `A11Y OK`.
- Browser probe of the rebuilt view in Playwright Chromium 1259 (cache copy, `probe40.mjs`):
  - axe at 390 px and 1100 px, light and dark, for `compare`, `trip`, `explore` and `suggest` in
    all three layouts: **48 scans, 0 violations**.
  - `compare` page in every layout: `#result-status` reads "Trip comparison of 6 days in Tokyo &
    Kyoto (A) and 5 days in Lisbon & Porto (B). Cheaper per person per day (mid tier): B, $162 vs
    $171 ($9 a day less)."; `ul.cmp-climate` is "First-city climate"; the page has four shell
    status regions (toast, globe, move-status, result-status) and nothing else.
  - real Tab presses on `trip` from the body: Classic `globe → Mid (radio) → Balanced (radio) →
    Quickest way (radio) → UI theme → +1 day in Osaka → Calendar (.ics) → Markdown → Spreadsheet
    (.csv)`; Timeline and Compact put `UI theme` before the three radios; Compact then goes to
    the city chips and the first open day's `<summary>`. Every stop showed a computed focus ring
    (9/9). ArrowRight on the checked tier radio moves focus to the next option in the same group
    (the standalone page has no host, so its re-plan resyncs to the plan on screen; the hosted
    selection is covered by the e2e keyboard flow).

## Limits

- The e2e host suite was not run from this branch (the shared browser lock stayed busy; the
  change does not touch the host wiring or call paths it drives).
