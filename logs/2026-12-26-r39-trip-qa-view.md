# 2026-12-26: QA hardening of the view — contrast, wrapping, focus rings, reduced motion, live results (branch `r39/trip-qa-view`)

Round 39. A frontend QA audit of the TripCanvas view against the checklist the round was given:
keyboard access, focus, aria labels, long destination names and 20-day itineraries overflowing,
dark/light themes, empty states and reduced motion. No backend tool or data changed.

## What landed

- **Remove button (`button.x`) contrast (all three layouts).** The × was drawn at 50% opacity
  (Classic, Timeline) or 60% (Compact) on `--fg2`: 2.05:1 / 2.22:1 / 2.43:1 in light and 2.72:1 /
  3.02:1 / 3.35:1 in dark — below WCAG AA 4.5:1 for the × text in light on all three. It now uses
  `--fg2` at full opacity: 5.33:1 light, 6.84:1 dark. Hover switches to `--fg` on the `--bg2` fill.
  Guarded in `frontend/test/view-qa.test.mjs` (no `opacity` on any `.x` rule).
- **Long destination and sight names wrap instead of widening a column.** `.panel` now carries
  `overflow-wrap: break-word; overflow-wrap: anywhere` (inherited by every layout), so a long
  unbroken city, sight or hostile 2 000-character word breaks inside its column and shrinks in
  flex rows (day headings, card titles) instead of pushing a card or the page sideways; the toast
  wraps long words too. Already fine: journey chips (`white-space: normal; max-width: 100%`) and
  the horizontal city-strip scroller in every layout; the audit keeps them that way.
- **Classic's switch pill at 320 px with five-figure prices.** On a 20-day luxury trip (6
  travellers: `Budget $19,020`, `Mid $30,648`, `Luxury $86,496`) Classic's `.seg` squeezed its
  labels onto two lines instead of scrolling. It now takes Timeline's rule (`max-width: 100%;
  overflow-x: auto; overflow-y: hidden; scrollbar-width: thin`) with `flex: none` buttons, and the
  shared `.seg button` never wraps its label.
- **Focus rings inside scrollers.** The switch pill (Timeline's pill, Classic's new pill scroller,
  Compact's scrolling `.controls` row) and the scrolling city-strip chips clipped an outside focus
  ring at the scroller edge. `.seg button:focus-visible` and each theme's
  `.citystrip button:focus-visible` now draw the ring inside the control (`outline-offset: -2px`);
  the checked option, on the accent fill, takes the ink colour (`--accent-ink`) so the ring stays
  visible (5.2:1+ on its fill by the token test).
- **Compact phone touch targets: disclosures.** Compact folds each day and the Explore interests
  into `<details>`; their `<summary>` elements were ~17–21 px tall on phones while every button and
  select was already 44 px. They join the `min-height/min-width: 44px` phone rule. The shared focus
  ring now covers `summary:focus-visible` too (previously only the browser default).
- **Reduced motion.** The skeleton pulse was already off under `prefers-reduced-motion: reduce`,
  and the globe/scroll code honors it in script, but the busy dim (`#app.busy .panel`,
  `transition: opacity 0.15s`) and the toast fade (`transition: opacity 0.2s`) still animated.
  Both are `transition: none` in the reduce block; a test now fails if any `animation` or
  `transition` in `style.css` or a theme sheet has no reduce stand-in.
- **Classic cost bar hidden from assistive tech.** Classic's `.bar` was the one layout without
  `aria-hidden="true"` on the decorative cost bar whose figures the legend repeats as text
  (Timeline and Compact already had it). Now all three match; the live-off DOM snapshot changed in
  exactly those three `<div.bar>` lines (`frontend/test/live-off.test.mjs` comment updated).
- **Explore/Suggest results are announced.** Changing a filter re-renders the panel and returns
  focus to the filter, so the new ranking (or "No destinations match those filters.") reached a
  screen reader silently. A new polite live region `#result-status` (`role="status"`) is filled by
  `resultSummary()` in `frontend/src/ui/announce.ts`: Explore's subtitle ("Top 6 of 53 matches"),
  the suggested destination names (`Suggested 5 destinations for April: Lima, Santiago, Tehran,
  Tunis, Valletta.`), or the server's no-match note. A trip result clears it (the focused switch
  carries the change; reorder moves keep `#move-status`).

## Tests and fixtures

- `frontend/test/view-qa.test.mjs` (new, 30 tests): renders every layout with a 20-day six-city
  trip over the dataset's longest city names and with the empty Explore and Suggest results, and
  reads the stylesheets as source:
  - accessible names and roles: every button named (`aria-label` or text) and `type="button"`,
    every select/nav/group/radiogroup labelled, one checked option and one tab stop per radio
    group, no positive `tabindex`, nothing focusable inside `aria-hidden`;
  - one `h1` per view and no skipped heading level; no heading inside `<summary>`;
  - the 20-day trip: all 20 day headings, every city and stop present, one "Remove <sight>"
    button per stop, the five-figure luxury label in the switch; with reorder on, every mover
    named "Move … earlier/later" with a title, grips `aria-hidden`, day groups "Day N order",
    first stop's Earlier and last stop's Later disabled;
  - empty states: the no-match line (Explore) or the server note (Suggest), filters and layout
    picker kept, no Plan button;
  - `resultSummary()` output for each view;
  - CSS guards: `.panel` wrapping, journey-chip wrapping and city-strip scrolling in every
    layout, a narrow-frame overflow guard for the switch pill in each, inside focus rings for the
    pill and the city strip, `×` contrast (no opacity), forced-colours Highlight rules in every
    sheet, and every motion rule matched by a reduce stand-in.
- `scripts/preview.mjs`: three new samples, generated for every layout — `long` (20 days,
  6 travellers, luxury, over Bandar Seri Begawan, Antigua Guatemala, Washington, D.C., Ho Chi
  Minh City, Luxembourg City and Rio de Janeiro), `nothing` (Explore filtered to no matches) and
  `none` (Suggest for Oceania with the luxury interest: no destinations, one note). Each sample
  has a guard so a dataset change cannot silently turn it into a non-case.
- `scripts/layout-check.mjs`, `scripts/a11y-check.mjs`: both page lists now include `long`,
  `nothing` and `none` (10 sample pages × 3 layouts + reorder + placeholder = 40 layout cases;
  a11y 37 pages × light/dark + 6 forced-colours cases).
- `docs/UI.md`: sample list, the `#result-status` live region, the QA guards section.
- `CHANGELOG.md`: View entry for round 39.

## Verified (from the cache copy `~/.cache/vibe-r13/r39-trip-qa-view`)

- `npm run typecheck -w frontend` and `-w backend`: clean.
- `frontend/test/view-qa.test.mjs`: 30/30 pass; `css-scope`, `tokens`, `live-off` (snapshot
  refreshed: 3 lines) pass; `scripts/test/docs-counts.test.mjs` 7/7 pass.
- `npm run validate:data`: OK (198 destinations, 2783 points of interest in 65 files).
- `npm run smoke`: SMOKE OK (16 tools; resource 349 kB).
- Baseline before the edits: `npm run build` rc 0 (view 357.41 kB, 106.13 kB gzip), `npm run
  test:ui` 170/170.
- Browser probe on the pre-change build (Playwright Chromium, 320 and 390 px, light and dark, all
  three layouts): `long`, `nothing`, `none` had no horizontal overflow and no clipped text
  (PROBE OK) — so the long-name / 20-day cases did not overflow in the browser; the defects in
  that area were Classic's two-line switch pill and the unclipped-word protection added now.

## Limits

- The shared queue was saturated when the post-change build and browser checks were queued (two
  long `r39` gate jobs held both slots; 1-minute load 100–196 from a local game and other
  agents): the post-change `npm run build`, `npm run layout`, `npm run a11y`, full `test:ui`
  after the edits and the e2e were not run here. They should be run by the lead on merge; the
  new samples add 9 cases per width/scheme to `layout` and 6 pages to `a11y`.
