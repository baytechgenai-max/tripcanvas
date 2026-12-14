# ADR 2026-12-04 — Pluggable UI themes

Status: accepted · implementation in progress (three build agents + review running;
see `logs/2026-12-04-work-log.md`).

## Context

The view was one 574-line `frontend/src/main.ts` that mixed four concerns: the MCP App
wiring, the canvas globe, app state (current trip/explore result, focus restoration,
toasts), and the markup for two screens. The user asked for a UI layer that is
*switchable, pluggable and configurable*, with components as isolated as practical,
and for a visibly better layout and interaction.

Any refactor has to keep three things working, because they are the product:

1. the e2e suite drives the view inside a real AppBridge host and selects on the
   current markup (`section.day`, `h2.cardtitle`, `button.x`, `.seg`, `button.cta`, …);
2. the globe scrolls to `#city-<id>` / `#x-<id>` when a point is picked;
3. accessibility checks (axe-core), keyboard focus restoration after each re-plan,
   the standalone `window.tripcanvas.render` hook and fullscreen repaint.

## Decision

Split the view into three layers and make the middle one replaceable:

```
frontend/src/
  main.ts            app shell: MCP client, globe, state, toasts, focus, theme resolution
  ui/types.ts        Theme contract: ViewModel, ThemeActions, Theme
  ui/dom.ts          shared primitives: h(), money(), price(), fmtDate(), segmented(), themePicker()
  ui/config.ts       theme resolution + persistence
  ui/registry.ts     the only module that knows every theme
  themes/classic.ts  today's sidebar layout (default)
  themes/timeline.ts second layout: reading-first vertical timeline
  themes/timeline.css  scoped under .panel[data-theme-id="timeline"]
```

### The contract

```ts
interface Theme {
  id: string; name: string; description: string;
  render(container: HTMLElement, model: ViewModel, actions: ThemeActions): void;
}
```

- `render` replaces the container's children and owns no other DOM.
- Themes are **pure views**. They never call the server, touch the globe, or read
  module-level state; every effect goes through `ThemeActions` (`plan`, `explore`,
  `replan`, `exportTrip`, `requestFullscreen`, `setTheme`, `focusCity`, `scrollTo`,
  `can('fullscreen' | 'download')`).
- The app shell re-renders the current model on every state change (tool result,
  theme switch, fullscreen toggle) by calling `theme.render` again. No theme keeps
  state across renders.

### DOM contract (the interface the tests and the globe use)

- Trip: `h1` = trip title; each day is `section.day` with `h2.cardtitle`
  ("Day N · City · Title"); first day of a city has `id="city-<destinationId>"`.
- Explore: cards are `section.day` with `id="x-<cityId>"`.
- Controls keep accessible names: "Budget tier", "Pace", "Between cities",
  "UI theme", and in explore "Month", "Region", "Travel style".
- Arrival legs: `div.travel` with `span.chip` and optional `span.chip.alt`.
- Remove stop: `button.x`, aria-label starting "Remove ".
- Actions row: `div.actions` with `button.ghost` ("Calendar (.ics)", "Markdown",
  "Full screen"), plus undo/add-day when applicable.

This is deliberately the *current* markup, so the e2e suite is a regression test for
the refactor rather than something to rewrite alongside it.

### Config precedence

`?theme=` in the URL → `localStorage["tripcanvas.ui.theme"]` → page
`<meta name="tripcanvas-ui-theme">` → `window.TRIPCANVAS_UI_THEME` → `classic`.

The URL wins but is **not persisted**: demos and screenshot scripts can force a layout
without hijacking the visitor's last choice. `localStorage` access is wrapped in
try/catch because sandboxed preview frames and private windows can throw.

### Isolation rules

- A theme = one `.ts` module (plus one optional CSS file). No theme imports another.
- `frontend/src/style.css` is the shared base: tokens, page chrome and the default panel styling
  that Classic uses. A theme's *own* CSS is an override layer, scoped under
  `.panel[data-theme-id="<id>"]`, which `main.ts` sets on every paint. Timeline ships
  `timeline.css` this way; Classic ships none. (Follow-up: extract Classic's panel rules into a
  scoped `classic.css` before a third theme lands.)
- `ui/registry.ts` is the single place that lists themes for the app; `scripts/themes.mjs` is the
  matching list for preview/layout/a11y so those checks follow registry additions. A new theme
  touches the registry, the scripts list, and one new file pair — nothing else.
- Static imports only. The view ships as one self-contained HTML file with no network
  requests, so runtime `import()` or fetching theme modules is not an option.

## Shipped themes

| id | name | role |
| --- | --- | --- |
| `classic` | Classic | Today's sidebar: globe on the left, dense itinerary panel, segmented controls. Default so existing users and screenshots are unaffected. |
| `timeline` | Timeline | Reading-first single column: sticky header, day rail with big day numbers, budget as one summary line. Proves the abstraction changes structure, not just color. |

## Consequences

Good:

- Layout can change without touching MCP, globe or state; a third theme is ~2 files.
- The e2e suite now also proves theme switching (switch to timeline, h1 unchanged,
  day cards still present, switch back).
- Interaction improvements (clearer day cards, sticky controls, better typography)
  land in `classic` without forking the app.

Costs / risks:

- Markup is duplicated between themes by design. `classic` stays byte-faithful; a
  shared partial layer would have made the "pure view" contract leaky.
- Divergence risk: a new feature must be added to every theme. Mitigated by the DOM
  contract and by e2e running in `classic` plus a timeline smoke step.
- Theme choice persistence is best-effort (blocked storage falls back silently).

## Alternatives rejected

- **CSS variables only.** Cheap, but cannot change structure (sidebar vs. timeline),
  and the user explicitly asked for a switchable layout layer.
- **Two app entry points.** Duplicates MCP wiring and globe code; every bug fixed twice.
- **Runtime-loaded theme modules.** Breaks the single-file, offline, no-network build.
- **Server-driven UI config.** Would put layout decisions in `structuredContent`,
  coupling the backend to presentation and breaking non-App hosts' plain-text path.
- **Web component per theme.** Shadow DOM would isolate styles but also break the
  document-level focus restoration, print styles and the globe's `scrollTo` targets.

## Follow-ups

- Add a third theme (candidate: "Atlas", map-first with a collapsible day list) once
  the contract has survived a release. First extract Classic's panel rules from
  `style.css` into a scoped `classic.css` so a third theme inherits only tokens and
  chrome, not Classic's look.
- Keep `docs/UI.md` as the how-to for adding a theme; this ADR records the why.

## Post-review changes (same day)

The independent review found no contract breaks, but five things were fixed before
calling it done:

1. **Globe reset on layout switch / fullscreen.** `setTheme` and `toggleFullscreen`
   called `paint()`, which re-fit the globe and threw away the visitor's rotation and
   zoom. `main.ts` now separates `renderPanel()` (panel only) from `paint()` (panel +
   globe), and both controls use `renderPanel()`.
2. **Theme ids were duplicated in three scripts.** `scripts/themes.mjs` is now the one
   list of preview layouts; `preview.mjs`, `layout-check.mjs` and `a11y-check.mjs`
   import it, so a new theme is one edit, not four.
3. **Isolation docs did not match Classic.** Documented `style.css` as the inherited
   base and a theme's own CSS as the scoped override layer (see the follow-up above).
4. **Config wording.** README/CHANGELOG said any of `?theme=`, meta tag or window hook
   "can pin one"; only `?theme=` overrides a remembered choice. Corrected.
5. **Stale size and coverage numbers.** README bundle size updated to the measured
   356 kB / 104 kB gzipped; CHANGELOG coverage corrected 469 → 472 sights.

Verified after the changes: typecheck and build clean, 54 tests, smoke, examples,
e2e (including classic → timeline → classic), layout 48/48 and a11y 12/12 in both
layouts.
