# UI themes

The panel beside the globe is a **theme**: a self-contained layout that renders the current
`ViewModel` and asks the app to do things through a small actions interface. The globe, the MCP
client, toasts and focus handling stay in `main.ts` and are the same for every layout.

Three layouts ship today:

| id | name | What it is |
|---|---|---|
| `classic` | Classic | The original sidebar itinerary: controls row, budget card, day cards in a column. The default. |
| `timeline` | Timeline | A reading-first vertical timeline with a connecting line, built to stay readable at 320 px. Picked automatically for frames 480 px wide or less (see below). |
| `compact` | Compact | A one-screen summary for small inline frames: one-line days that open on demand, controls on one scrolling row, short explore and suggest cards in a grid. A 40-day trip is about 3,900 px tall at 390 px, against about 19,400 in Classic. |

All three appear in the view's Layout picker (`select[aria-label="UI theme"]`), so switching never
depends on one theme's markup.

Classic and Timeline on desktop (1100 px):

| Classic | Timeline |
|---|---|
| ![Classic trip](screenshots/trip.png) | ![Timeline trip](screenshots/trip-timeline.png) |
| ![Classic explore](screenshots/explore.png) | ![Timeline explore](screenshots/explore-timeline.png) |

Compact, at phone width (390 px) and on desktop (1100 px), light and dark:

| Compact, 390 px light | Compact, 390 px dark |
|---|---|
| ![Compact trip at 390 px, light](screenshots/trip-compact-light-390.png) | ![Compact trip at 390 px, dark](screenshots/trip-compact-dark-390.png) |

| Compact, desktop light | Compact, desktop dark |
|---|---|
| ![Compact trip on desktop, light](screenshots/trip-compact-light-desktop.png) | ![Compact trip on desktop, dark](screenshots/trip-compact-dark-desktop.png) |

Train changes in words, in all three layouts at 390 px (Edinburgh → Amsterdam → Paris → Madrid by
train: "Train from Edinburgh via London"; Compact shows it in the folded day's one-line digest):

| | Classic | Timeline | Compact |
|---|---|---|---|
| light | ![Classic, train via London, light](screenshots/via-classic-light-390.png) | ![Timeline, train via London, light](screenshots/via-timeline-light-390.png) | ![Compact, trains via London and Barcelona, light](screenshots/via-compact-light-390.png) |
| dark | ![Classic, train via London, dark](screenshots/via-classic-dark-390.png) | ![Timeline, train via London, dark](screenshots/via-timeline-dark-390.png) | ![Compact, trains via London and Barcelona, dark](screenshots/via-compact-dark-390.png) |

To regenerate them: `npm run build && npm run preview && node scripts/layout-check.mjs .preview/shots`.
The layout check saves a viewport screenshot (2x) of every case at 320, 390 and 1100 px as
`<page>-<layout>-<scheme>-<width>.png`, plus, for the `rail` page, one scrolled to its first train
change as `rail-<layout>-<scheme>-<width>-via.png`. Copy:

| docs/screenshots/ | from .preview/shots/ |
|---|---|
| `trip.png`, `trip-timeline.png` | `trip-classic-light-1100.png`, `trip-timeline-light-1100.png` |
| `explore.png`, `explore-timeline.png` | `explore-classic-light-1100.png`, `explore-timeline-light-1100.png` |
| `trip-compact-<scheme>-390.png`, `trip-compact-<scheme>-desktop.png` | `trip-compact-<scheme>-390.png`, `trip-compact-<scheme>-1100.png` |
| `via-<layout>-<scheme>-390.png` | `rail-<layout>-<scheme>-390-via.png` |

`demo.png` (the README's browser demo) comes from the e2e run: `node scripts/e2e-host.mjs
/tmp/host.png docs/screenshots/demo.png` saves the demo page with its "8 days in Japan" preset.

## The contract (`frontend/src/ui/types.ts`)

```ts
type ViewModel =
  | { kind: 'trip'; trip: Trip }
  | { kind: 'explore'; explore: ExploreResult }
  | { kind: 'suggest'; suggest: SuggestTripResult }
  | { kind: 'comparison'; comparison: CompareResult };

interface Theme extends ThemeInfo {
  id: string;          // stable id, also the data-theme-id value
  name: string;        // picker label
  description: string; // picker tooltip / gallery text
  render(container: HTMLElement, model: ViewModel, actions: ThemeActions): void;
}
```

`render` replaces the container's children. The container is the existing `.panel` element;
`main.ts` sets `data-theme-id="<id>"` on it and re-renders the same model when the theme changes.
A theme owns nothing else in the document.

`ThemeActions` is the only way out of a theme:

- `plan(args)` / `explore(args)` — ask the server to plan a trip (explore and suggest cards) or re-rank destinations.
- `replan(patch, done?)` — re-plan the current trip with a patch to its echoed request. `done`
  is an optional `PlannedPin` (from the must-see toggle, `ui/mustsee.ts`): once the new plan is on
  screen its `announce(next)` is written to `#move-status` and its `note` goes to the model.
- `exportTrip('markdown' | 'ics' | 'csv' | 'html' | 'kml' | 'gpx' | 'geojson')`, `requestFullscreen()` — host features. Spread `exportButtons(actions)` (from `ui/dom.ts`) into the actions row for the seven export buttons rather than writing them by hand: one list of labels, one download path.
- `setTheme(id)` — switch layouts; `themePicker(actions)` calls this and main.ts remembers the choice.
- `focusCity(lat, lon)` — turn the globe to a city. Explore and suggest cards call it on hover and
  when keyboard focus enters the card: spread `showOnGlobe(actions, lat, lon)` (from `ui/dom.ts`) into
  the card's props rather than wiring `onmouseenter` alone, which left keyboard users behind.
- `scrollTo(id)` — jump to `city-<id>` / `x-<id>` (the city strip). It scrolls, opens the card if
  the layout folds it (a `<details>` that is a direct child of the card, as in Compact), and moves
  keyboard focus to the card's first `h2`, like an in-page link. Globe picks scroll and open the
  same cards but leave focus on the globe.
- `move({ kind: 'stop', day, from, to })` / `move({ kind: 'day', day, to })` — re-plan with a stop
  moved inside its day or a day moved among its city's days (see "Reordering days and stops").
- `can('fullscreen' | 'download' | 'reorder')` — whether the host supports a feature. `fullscreen`
  hides the Full screen button; `reorder` is the reorder switch, off by default; `download` is true
  when the host has `downloadFile`, and is not used to hide the export buttons: those stay in the
  actions row and, without `downloadFile`, a press explains why nothing was saved (see "When the
  chat app refuses the view's calls").
- `describeLeg(leg)` — the text for a journey between cities (`LegText`: `chip`, `alt`, `short`,
  `via`), including where a train changes: `Train from Edinburgh via London · 9.7 h · $110 per
  person`, `or Train via London · 9.7 h · $110`. Layouts show this text rather than building their
  own from the leg, so a new field reaches every layout from one place
  (`frontend/src/ui/legs.ts`). A direct leg reads as it always did; the changes are words, not an
  icon, so screen readers and the text-only digest carry them too.
- `themes` and `currentTheme` — what the picker needs.

Themes never call the server, the globe or the MCP client directly, and never use `innerHTML`; all
user-facing text is set as text nodes. A theme can trust the model's shape: `main.ts` hands it only
results that pass `readModel` (`frontend/src/ui/model.ts`: every field a layout reads, finite
numbers, known enum values, at most 60 days, 12 cities, 24 explore results, 5 suggestions, a comparison of two trips and 2 000 characters per text; dates are real `YYYY-MM-DD` days and a weather
month is a whole number 1-12, because `fmtDate()` and `monthName()` throw on anything else). A field a new theme starts to read belongs in that check; `frontend/test/hostile-model.test.mjs`
renders seeded malformed and markup-laden results in every registered theme.

## Which theme loads (`frontend/src/ui/config.ts`)

`resolveTheme()` checks, in order, and returns the id with its source:

1. `?theme=<id>` in the URL (`url`) — previews, screenshots, demos; not persisted.
2. `localStorage['tripcanvas.ui.theme']` (`saved`) — the visitor's last picker choice.
3. `<meta name="tripcanvas-ui-theme" content="<id>">` (`meta`) — a deploy-time default set by the host page.
4. `window.TRIPCANVAS_UI_THEME` (`window`) — an embedding hook set before the view loads.
5. **The narrow-host rule** (`narrow`) — when the frame is 480 px wide or less, `timeline`.
6. `classic` (`default`), the built-in default.

1–2 are the visitor's choice and 3–4 the embedder's; both always beat the automatic pick in 5,
which only fills in when nobody has chosen. An automatic pick (5 or 6) is measured again at the
first paint, once the host has sized the frame, and then kept for the life of the view, so the
layout never flips under the visitor when the frame resizes or goes full screen. A width of 0
(a frame with no size yet) never triggers it. The panel carries the outcome as
`data-theme-source`, which the e2e and layout checks assert.

The narrow rule is configurable with `<meta name="tripcanvas-ui-narrow" content="...">` or
`window.TRIPCANVAS_UI_NARROW` (the meta tag wins):

| value | effect |
|---|---|
| `off` (also `none`, `false`, or `false` as a JS value) | no automatic pick |
| `compact` | pick Compact instead, at the default 480 px |
| `600` or `600px` | keep Timeline, up to 600 px |
| `compact 400` | both |
| `{ theme: 'compact', maxWidth: 400 }` | the same, as an object (window hook only) |

Anything unreadable keeps the default rule. An unknown theme id falls back to Classic through
`themeById()` in `frontend/src/ui/registry.ts`.

## Reordering days and stops (`frontend/src/ui/reorder.ts`, behind a switch)

Off by default: the switch changes what every visitor sees, so it stays off until a host or
embedder turns it on. `reorderEnabled()` in `frontend/src/ui/config.ts` reads, in order:

1. `?reorder=on` in the view's URL (`off` turns it off again). The test host and the web demo
   pass their own page's `?reorder=` to the view, so the web demo at `/?reorder=on` (live at
   <https://tripcanvas-30u.pages.dev/?reorder=on> after its next deploy) and `npm run demo` at
   `http://127.0.0.1:4173/?reorder=on` show it; without the parameter both look as before;
2. `<meta name="tripcanvas-ui-reorder" content="on">` in the host page;
3. `window.TRIPCANVAS_UI_REORDER = true` (or `"on"`) set before the view loads.

On-values are `on`, `true`, `1`, `yes`; off-values `off`, `false`, `0`, `no`; anything else is
skipped. With the switch off no layout draws a single extra element (the view tests compare the
trees; the e2e, layout and web-demo checks assert there are none).

With it on, every stop of a day with two or more stops, and every day of a city with two or more
days, gets a `.mv` group: a drag grip (`.grip`) and two buttons, `↑` "Move <name> earlier" and `↓`
"Move <name> later" (days: "Move day N earlier / later", in a group named "Day N order"). Each
target is 44 by 44 px on every screen. The keyboard uses the buttons (Enter or Space, and Alt+Up /
Alt+Down on either button); the grip is hidden from screen readers and drags with a mouse, a pen
or a finger (`touch-action: none`; Escape cancels). Stops move within their day; days move among
their own city's days (the city's journey stays on its first day, whichever day sits there).

Every move is a re-plan: `main.ts` turns it into the `order` argument of `plan_trip` with
`planMove()` (pure, tested in `frontend/test/reorder.test.mjs`) and sends the trip's request with
it. The engine keeps the traveller's sequence and re-times every day, so times, the arrival day,
closing-day warnings, the budget and the text summary for hosts without MCP Apps all come from the
server. It echoes the order it applied in `trip.request.order`, so every later switch, removal or
export keeps it. When the plan lands, `#move-status` (a live region) says where the item went
("Moved Gion to stop 1 of 3 on day 2, now at 09:00."), and `ui/update-model-context` tells the model
what moved and that `request.order` carries the order. Focus stays on the moved stop's button (by
name; at an end of the list it moves to the other button); a moved day changes number, so focus
follows it to `data-move-day="<new day>"`. A refused call redraws the plan as it was.

While a re-plan is in flight the panel is dimmed, takes no pointer input and carries
`aria-busy="true"`. A move made then from the keyboard waits for it, kept by what moves and how
far (`holdMove()` / `resolveHeld()` in `ui/reorder.ts`) rather than by index, which the new plan
may give to another stop: two quick Alt+Down presses on one stop move it two places. `#move-status`
says "Moving <name> once the current change lands.", and if the move no longer fits the new plan
(the stop is gone, or already at the end) it says so instead of moving something else.

A theme opts in with four helpers and no CSS of its own (`.mv` and `.grip` are shared components in
`style.css`): `stopDrag(actions, day)` and `stopMover(actions, day, index)` on each stop's `li`
(the mover inside the stop's body), `dayDrag(actions, day)` and `dayMover(actions, trip, day)` on
each `section.day`. All return nothing while the switch is off. Compact puts the day mover inside
the day's fold, so a closed day stays one line.

How `order` is applied (`arrangeDays()` in `backend/src/engine/planner.ts`): the plan still decides
which sights a city gets; the order decides on which of the city's days and in what sequence. A
listed sight the plan no longer has (removed, or a slower pace) is dropped; a planned sight the
order does not list joins the end of the day the plan gave it; a city whose number of days changed
gets the planner's order back, with a warning saying so. A day overfilled by moves keeps what fits
before midnight and names the rest in the warnings.

## Pinning stops as must-see (`frontend/src/ui/mustsee.ts`)

Every stop in every layout has a must-see toggle beside its Remove button: pin a stop the
traveller does not want to lose and the view re-plans through `plan_trip` with that sight's id
added to `mustSee` (up to 12, the planner's `MAX_MUST_SEE`); unpin it and the id comes out. The
server decides what a must-see does: it guarantees the sight a day in its city, keeps it when a
day fills up, moves it off a day it is usually closed on, and sets `mustSee: true` on its stop,
which is the `Must-see` chip (`span.chip.must`) all three layouts already draw. The view keeps no
pin state of its own: a stop is pinned when the plan flags it or the echoed `request.mustSee`
lists it (by id, or by name from an older echo or a share link).

`planPin(t, stop)` is pure and returns the `PlannedPin`: the `mustSee` list to send (`patch`),
the direction (`pin`), the note for the model (it names the sights in the new `mustSee` and says
to pass `request.mustSee` back to `plan_trip`), and `announce(next)`, which reads the new plan:
`Pinned Gion as a must-see; it is on day 2 at 09:00.` (`it moved to …` when the pin did move
it), `Unpinned Gion; it is no longer a must-see.` (or `… and moved to …` / `… and left the
plan.`), and `Left out of the plan: <sights>.` when the re-plan dropped other stops. A pinned
stop that no longer fits is announced as such (`… but it no longer fits in the plan; see the
notes.`) rather than pretending it is on a day. The announcement goes to `#move-status` (the
shell's live region), the note goes to the host through `ui/update-model-context`, and the panel
carries `aria-busy="true"` (dimmed, no pointer input) while the call is in flight, the same as
every other re-plan.

The cap: when the echoed `mustSee` already lists 12 sights, the toggle of a stop that is not
pinned is `disabled` with `title="Up to 12 must-see sights"`; a pinned stop can always be
unpinned. Removing a pinned stop sends both `excludePois` and the shortened `mustSee` in one
patch (`removePatch`), so the stop is really removed; removing an ordinary stop sends only
`excludePois`. A re-plan made while another call is in flight waits as before and is applied to
the plan on screen when the current one lands.

The control is a shared component like the reorder movers: `.pin` and `.stopctl` live in
`frontend/src/style.css`, built only by `ui/mustsee.ts`. The toggle is 44 by 44 px on every
screen (`.pin`), takes the secondary-text token at full opacity and the accent token when
pressed (`aria-pressed="true"`), has a `Highlight` pair under `forced-colors: active`, and sits
above the Remove button in the stop's `.stopctl` column so the text column keeps its width at
320 px. `frontend/test/pin.test.mjs` covers the pure half and the DOM in every layout; the e2e's
`must-see` step pins and unpins in Classic, its keyboard flow does the same with Enter and Space
in all three layouts, and its 390 px touch section taps and presses Enter/Space on the toggle in
every layout (44 px targets, no horizontal overflow, focus kept, `#move-status` announcing);
`layout-check.mjs` measures every `.pin` at 44 px on the `pinned` preview (two pinned stops, so
the Must-see chips are laid out at 320/390/768/1100 px) and `a11y-check.mjs` scans that preview
and checks its pressed and unpressed stars differ under forced colours; the static web demo check
pins and unpins through the in-page server and with the keyboard at 390 px. A refused call
says what to ask instead (`pin Gion as a must-see`, `unpin Gion as a must-see`, or for removing a
pinned stop `re-plan without Gion`).

## Live values (`frontend/src/ui/live.ts`, only when the server sends them)

When the server runs with its optional live adapters (`--live weather,fx`, off by default; see the
README), a trip carries `live.weather` and / or `live.fx`. Every layout puts `liveCard(t)` right
after its budget: a `section.livecard` (`aria-label="Live values"`) with a "Live" badge, one line
per city's weather and per currency, and the sources' credit and fetch time. `liveCard` returns
`null` without a `live` block (or with one not marked `live: true`), so a layout renders exactly
what it did before (`frontend/test/live-off.test.mjs` compares every layout's DOM with a snapshot
taken before the card existed). The card reads the block defensively (any field may be missing or
of the wrong type) and caps its lines. The view never fetches anything: the values arrive in the
tool result, and a re-plan keeps the currency the model asked for (`liveArgs`).

## Keyboard focus across re-renders (`frontend/src/ui/focus.ts`)

Every re-plan, layout switch and full-screen toggle replaces the panel, so the focused control is
destroyed. `main.ts` records it first and `pickFocus()` chooses where focus goes after the render:

1. the same control, matched by its accessible name or the first word of its text (a tier, pace or
   layout switch, a `+ day` stepper, an explore filter). If it is now disabled (`− day` at one
   day), the nearest usable control after it;
2. otherwise a control of the same element and classes at the same position: after removing a stop,
   the stop that took its place (or the previous one, if the next is inside a closed day); after
   `Undo`, the button now first in the actions row; `Full screen` becomes `Exit full screen`;
3. otherwise the new view's `h1` (an explore or suggest card's plan button became a trip).

Focus is read when the result lands, not when the call started, so a second key pressed while the
first request was in flight is the one that counts. Focus never falls back to the document body.
Themes get this for free as long as controls keep
stable names and classes (the DOM contract below). `frontend/test/focus.test.mjs` covers the choice;
the e2e's "keyboard flow" step drives every case with Enter or Space in all three layouts.

## Host context and full screen (`main.ts`)

The shell follows `hostContext.displayMode` whenever the host sends one (`applyContext` and
`syncDisplayMode`): a host may open the view already full screen, or leave full screen from its own
chrome (Esc, its own close button), and `#app.fs`, the panel's `data-fs` and the `Full screen` /
`Exit full screen` label follow, keeping focus on the button. `requestDisplayMode`'s answer is what
the view sets when the toggle itself asks for a change. The e2e's "full screen" step has the host
set `fullscreen` and then `inline` through `bridge.setHostContext` (round 46: the view used to keep
`.fs` and "Exit full screen" after the host went inline, and ignored a host that started full
screen).

While a call is in flight the panel carries `aria-busy="true"` (and `#app.busy` dims it and takes
pointer input away). A re-render during the call — the layout picker or the full-screen toggle used
from the keyboard — keeps `aria-busy` until the call lands, as `callTool`'s `finally` clears it.

A filter that re-queries Explore or Suggest re-renders the panel and returns focus to the filter,
so the new list would otherwise change silently for a screen reader. `#result-status` is a polite
live region (`role="status"`) filled by `resultSummary()` in `frontend/src/ui/announce.ts`:
Explore's subtitle ("Top 6 of 53 matches", "No destinations match those filters."), the names of
the suggested destinations (or the server's no-match note), or for a comparison both trip titles
and the first headline difference ("Trip comparison of 6 days in Tokyo & Kyoto (A) and 5 days in
Lisbon & Porto (B). Cheaper per person per day (mid tier): B, ...") — a comparison arrives from the
host with no control focused, so that line is its only announcement. A trip result clears it,
because the focused switch carries the change and reorder moves and must-see pins have their own
`#move-status` line. The shell (`main.ts`) owns every live region — toast, globe pick, move, result and the
placeholder caption; a layout draws none, so one event is never announced twice. The round-39
tools `rail_options`, `walking_tour`, `split_costs`, `phrasebook` and `compare_destinations`, and
round 47's `starter_itineraries` and `plan_gaps`, are text only (no `_meta.ui`, so no view opens
for them); should a host pass one of their results to
an open view, `readModel` turns it away (its `kind` is not a view model, or it has none), the view
on screen stays and nothing is announced. Round 48's `import_trip` is text only too (no view
opens for it), but its `structuredContent` is a `trip` — the same as `plan_trip`, plus
`imported` — so if a host passes it to an open view, the view renders the reopened trip (the
three layouts ignore the extra `imported` field); an error result (a refused file) is toasted as
a re-plan's error is and the view on screen stays.

## QA guards in `npm test` (`frontend/test/view-qa.test.mjs`)

Alongside the browser checks, every layout is rendered in Node with the long and empty fixtures
below and the stylesheets are read as source:

- every button has an accessible name (`aria-label` or text) and `type="button"`; every `select`,
  `nav`, `role="group"` and `role="radiogroup"` is labelled; a radio group has one checked option and
  one tab stop; no positive `tabindex`; nothing focusable inside an `aria-hidden` subtree;
- every stop has its two controls in one `.stopctl` group: the must-see toggle `button.pin`
  (`aria-label="Must-see: <sight>"`, `aria-pressed` matching its star and chip, disabled with a
  reason at the 12 must-see cap) and `button.x` (`frontend/test/pin.test.mjs`), and `.pin` in
  `style.css` is 44 by 44 px, takes the secondary-text token without opacity and has a
  forced-colour `Highlight` rule when pressed;
- one `h1` per view and no skipped heading levels; Compact keeps every day heading outside `<summary>`;
- tab order (round 40): the first four Tab stops of a trip are the layout picker and the checked
  option of each switch group (Classic: picker last in its controls row; Timeline and Compact:
  picker first), every stop is a named enabled control, each city chip is a stop; Compact's closed
  days contribute only their `<summary>` until opened; a comparison's only stop is the picker;
  no layout draws a `<dialog>`, a dialog role or its own live region, and the shell owns exactly
  five `role="status"` regions with `resultSummary()` called from one place;
- the 20-day trip over Bandar Seri Begawan, Antigua Guatemala, Washington, D.C., Ho Chi Minh City,
  Luxembourg City and Rio de Janeiro renders all 20 days and every stop, with a "Remove <sight>"
  button per stop and named reorder controls (first stop's Earlier and last stop's Later disabled);
- the empty Explore and Suggest results keep their filters and layout picker, show the no-match
  line or the server's note, and draw no Plan button; `resultSummary()` says what each announces;
- a trip with no cities and no days (accepted by `readModel`) renders its heading, facts, budget
  and picker in every layout and draws no day card, `+1 day` button or day stepper (round 46:
  Classic threw on `last.name` while building `+1 day in <city>`, and its panel stayed blank);
- the day steppers stop at the 60-day cap: `One more day in <city>` is disabled when the city has
  60 days or the trip already totals 60 (as `+1 day in <last city>` is hidden), `One day fewer` is
  disabled at one day (round 46: a 60-day trip's stepper stayed enabled and asked the server for 61
  days, which it refuses);
- the model gate (`frontend/test/hostile-model.test.mjs`): `readModel` names a bad date
  (`startDate`, `endDate`, `days[].date` must be real `YYYY-MM-DD` days) and a weather month outside
  1-12, because `fmtDate()` and `monthName()` throw RangeError on them; leap days and the year
  edges pass. Before round 46 a string like `"next week"` or a month of `1e308` reached every
  layout and threw, leaving the previous result on screen;
- CSS: `.panel` wraps long unbroken words (`overflow-wrap: anywhere`), journey chips wrap and the
  city strip scrolls sideways in every layout, the switch pill scrolls inside itself instead of
  widening a narrow frame (Classic and Timeline on `.seg`, Compact on its scrolling `.controls` row)
  and its buttons keep their width (`flex: none` on `.seg button`, or the `.seg` itself unshrunk in
  the scrolling row; round 46: Timeline let the buttons shrink, so a 60-day luxury trip for 12
  travellers at 320 px drew the three prices on top of each other),
  the remove `×` keeps the secondary-text token at full opacity (AA in light and dark; it was
  2.1:1 at 50% opacity), pressed switches have a forced-colours `Highlight` rule, focus rings on
  controls inside a horizontal scroller (the switch pill, the city-strip chips) draw inside the
  button (`outline-offset: -2px`; the chosen option takes the ink colour) so the scroller cannot
  clip them, and every `animation` / `transition` has a matching `none` under
  `@media (prefers-reduced-motion: reduce)` (the skeleton pulse, the busy dim and the toast fade
  are the only motion);
- focus rings in `style.css` cover the globe (`[tabindex]` canvas), headings main.ts focuses with
  `tabindex="-1"` (the city-strip jump, a new view), buttons, selects and `<summary>`;
- `resultSummary()` for a comparison: both trip titles and the first headline difference, the
  table's `cmp-climate` list labelled, and the text-only results (`rail-options`,
  `walking-tour`, `split-costs`, `phrasebook`, `compare-destinations`, `starter-itineraries`) ignored by `readModel`.

## When the chat app refuses the view's calls (`frontend/src/ui/refused.ts`)

Every control that reaches the server (a tier, pace or travel-mode switch, `+ day` / `− day`,
removing a stop and `Undo`, pinning or unpinning a must-see stop, a move, an explore filter or
plan button, a suggest card's Plan this trip button, an export) goes through the
host, and a host may refuse it: DeepSeek Harness with `dsh-mcp-apps` does by default
(`allowAppToolCalls: deny`), and under `approve` once the model's turn is over. `isRefusedCall()`
reads the thrown error: dsh-mcp-apps's wordings (`not permitted for this session`, `Cannot request
approval while agent … is idle`, rejected or cancelled approvals), JSON-RPC -32601 (a host that does
not pass `tools/call` on), and the usual "permission denied" / "denied by the user" / "tool calls
are disabled" wordings. The server's own failures never match: they come back as `isError` results,
or as -32602 (bad arguments), -32603 or -32001 (timeout) with other words.

A refusal is said in the toast (the shared live region, `role="status"`), in every layout the same:

> The chat app did not let this view call TripCanvas, so nothing changed (Tool "plan_trip" is not
> permitted for this session). Ask in the chat instead, for example "re-plan with the Budget tier",
> or allow this app's tool calls in the chat app's settings (DeepSeek Harness: allowAppToolCalls:
> allow).

The example names what was pressed (`replanAsk()`, `moveAsk()`, `exploreAsk()`: "re-plan at a
Relaxed pace", "re-plan without Gion", "pin Gion as a must-see", "unpin Gion as a must-see", "add a
day in Osaka", "move Gion to stop 1 on day 2", "plan 4 days in Kyoto", "plan 7 days in Lima" from
a suggest card, "show where to go in Europe in October", "export the trip as Markdown", "export
the trip as a KML map file for Google My Maps"). Removing a pinned stop sends both `excludePois`
and `mustSee`, and the ask is still "re-plan without <sight>". The panel
is redrawn from the plan on screen, so a switch goes back to the tier that is really planned, and a
request that was waiting for the refused one (a second arrow press, a held move) is dropped rather
than sent; `#move-status` is cleared, so it no longer says "Moving … once the current change
lands." The toast stays up longer for a long message (55 ms a character, 3.5 to 20 s) and wraps to
90% of the frame. A host with no `downloadFile` gets the same shape for the export buttons: "The chat
app cannot save files from this view, so nothing was saved. Ask in the chat instead, for example
"export the trip as Markdown"." FounderKit and Baton use the same wording and the same dsh pattern.
`frontend/test/refused.test.mjs` covers the reading; the e2e's "refused by the chat app" step
(`HOST_REFUSE_CALLS` in `scripts/e2e/host.ts`) drives it in all three layouts, and its reorder step
refuses a move with a second one held.

## Switch groups: the radio-group pattern (`segmented()` in `frontend/src/ui/dom.ts`)

The tier, pace and travel-mode switches (and Explore's travel style) follow the WAI-ARIA radio
group pattern, so every layout gets the same keyboard model without writing any of it:

- the group is `role="radiogroup"` with its `aria-label`; each option is a `button` with
  `role="radio"` and `aria-checked`;
- one tab stop per group (roving `tabindex`): the checked option has `tabindex="0"`, the others
  `-1`, so Tab moves past the group in one step;
- Right/Down and Left/Up move to the next and previous option (wrapping) and select it; Home and End
  jump to the first and last; Space, Enter or a click select the focused option. Arrows with Alt,
  Ctrl or Meta are left to the browser;
- the new choice shows at once and re-plans; the re-render keeps focus on it (by its first word, see
  above). If the call fails, `main.ts` redraws the last good result, so the switch never shows a
  choice that is not the plan on screen;
- a request made while another is in flight (two quick arrow presses, a second filter) waits and
  runs when the first lands; only the newest waiting request is kept. A re-plan waits as its patch
  and is applied to the plan on screen at that moment, so it cannot undo the change before it.
  Until 2026-12-11 the second request was dropped and the switch fell back to the first choice.

`frontend/test/segmented.test.mjs` covers the keys and the markup; the e2e's "arrow keys" step
drives Home, End and both arrows in the tier and pace groups of all three layouts, plus a re-plan
that fails, and its "explore by keyboard" step presses two arrows with the first call held in
flight, in Explore's travel style and the trip's tier, in every layout.

## The globe (`frontend/src/globe.ts`, shared by every layout)

- **Keys** (the canvas is one tab stop): arrows rotate, `+` / `-` zoom, `N` / `P` step to the next
  or previous city (route order for a trip, rank order in Explore), turn the globe to it, ring its
  pin, scroll the panel to its card and name it in a polite live region ("Kyoto, city 2 of 3").
  Focus stays on the globe so the keys keep working. Keys with Ctrl, Alt or Meta are left to the
  browser (page zoom, back).
- **Pointer:** drag to rotate; a click or tap on a pin scrolls to its card. Close cities are drawn
  nudged apart, and the click is matched against where each pin is drawn, within 16 px
  (`pickPin()` in `frontend/src/globe-pins.ts`). Only the primary button drags, and a drag whose
  release went elsewhere (a context menu, another window) ends at the next bare mouse move.
- **Reduced motion** (`prefers-reduced-motion: reduce`, also when it changes while the view is
  open): no idle spin, the globe jumps to a trip instead of easing, the route's dashes hold still.
- **Cost:** it draws only when something changed (a drag, a key, an easing step, the spin, the
  marching route, new points, a resize, new colours), and asks for animation frames only while
  something moves, so a settled Explore view or any view under reduced motion costs nothing
  (every input path wakes it; scrolled out of view or in a hidden tab it stops until it is seen
  again). The ocean, graticule and land are kept on an offscreen layer and re-projected only when
  the view moves, and the slow motions (the marching route of a settled trip, the idle spin while
  the view waits for its first result) are redrawn about 30 times a second, at a speed set by the
  clock rather than the display's refresh rate. So the marching route costs a copy plus the route
  and pins (main thread, 12-city trip: about 120 → 18 ms per second in loop 5, 22 → 12 in the
  12-12 pass; settled Explore and reduced motion about 6 → 0.1; the waiting spin 121 → 64,
  measured with `scripts/view-timing.mjs`).
- **For tests:** opened standalone, `window.tripcanvas.pins()` returns each drawn pin's index,
  label and position in CSS pixels. The e2e's "globe" step uses it in every layout.

## Before the first result

Until the first tool result arrives, the shell (not a theme) shows a skeleton of an itinerary
(title, facts, a row of controls, two day cards) under a caption. Inside a host the blocks pulse
(still under `prefers-reduced-motion`), the panel has `aria-busy="true"`, and the caption is a live
region that names the request as soon as the tool input arrives ("Planning 8 days in Tokyo, Kyoto
and Osaka…"). A cancelled call or an error before any result stops the pulse and shows the usage
hint. Standalone (no host) the outline stays still with the hint, since nothing is coming. A
visually hidden `role="heading"` names the view; it is deliberately not an `h1`, because the
checks read a visible `h1` as "a result has rendered".

## Adding a theme

1. **Write the module.** Create `frontend/src/themes/<id>.ts` exporting a `Theme`:
   `{ id, name, description, render }`. Build DOM with `h()` and the helpers in
   `frontend/src/ui/dom.ts` (`segmented`, `themePicker`, `showOnGlobe`, `money`, `price`, `fmtDate`,
   `MODE`, `DISCLAIMER`); journey text comes from `actions.describeLeg`.
2. **Write its CSS.** A theme inherits no look (see Isolation below), so it needs a stylesheet:
   `frontend/src/themes/<id>.css`, imported by the theme module, every selector scoped under
   `.panel[data-theme-id='<id>']`. Start from a copy of whichever existing sheet is closest;
   `compact.css` is the self-contained example.
3. **Register it.** Add the theme to the `themes` array in `frontend/src/ui/registry.ts` (array order
   is picker order; leave `DEFAULT_THEME_ID` alone unless the default really changes) and to
   `scripts/themes.mjs` with its preview suffix, hook and `?theme=` query, so `preview`, `layout` and
   `a11y` cover it too. `frontend/test/css-scope.test.mjs` fails until both lists match.
4. **Verify it.** `npm test` (scope and registration), `npm run build && npm run preview`, then
   `npm run layout` and `npm run a11y` (both walk every preview page in every layout registered in
   `scripts/themes.mjs`). For end-to-end coverage, add a step for it to the layout-switch section of
   `scripts/e2e-host.mjs` (all three shipped layouts have one).

A theme that keeps view-only state (Compact's open days) may read the panel's current DOM at the
start of `render`; it must not keep module-level state. Compact checks for its own `.cp-days`
container first, so a switch from another layout starts fresh.

## DOM contract essentials

The e2e suite, the globe (it scrolls to ids) and the accessibility checks depend on these names.
All three shipped themes satisfy them; a new theme must too. Elements may sit inside a
disclosure (Compact folds each day's body and the explore interests into `<details>`), as long as
they are in the DOM and day headings stay outside `<summary>`, where they keep their heading role.

**Trip view**

- `h1` with the trip title; `p.sub` with the facts.
- `.seg` groups (from `segmented()`) with `aria-label` exactly `Budget tier`, `Pace`, `Between
  cities`; buttons `Budget $X`, `Mid $X`, `Luxury $X`; `Relaxed`, `Balanced`, `Packed`;
  `Quickest way`, `By train`. Each group is a `role="radiogroup"` of `role="radio"` buttons with
  `aria-checked`, the checked one also carrying `.on` (see "Switch groups" above). Include `themePicker(actions)` (`label.themepick` +
  `select[aria-label="UI theme"]`).
- `.budget` containing `.budget .total` and the per-person split (`$X per person · party of N`,
  plus `$Y per person per day` in Classic and Timeline; the party is left off for one traveller).
- `div.actions` with `button.ghost` texts `Calendar (.ics)`, `Markdown`, `Spreadsheet (.csv)`, `Printable page (.html)`, `Map (.kml)`, `Route (.gpx)` and `GeoJSON` (`exportButtons(actions)`; each has a `title` saying what it is for or which apps open it); `Full screen` /
  `Exit full screen` only when `actions.can('fullscreen')`; `Undo N removal(s)` while
  `excludePois` is non-empty; `+1 day in <last city>` when the trip is under 60 days.
- The day stepper on each city's first day (`.cityline`, inside the city's first day card): `One day
  fewer in <city>` (`− day`, disabled at one day) and `One more day in <city>` (`+ day`, disabled
  when the city has 60 days or the trip already totals 60 — the server plans up to 60 days, the same
  cap as `+1 day in <last city>`). Both re-plan with that city's `days` changed by one.
- `ul.warn > li` for warnings.
- One `section.day` per day, with `h2.cardtitle` reading `Day N · City · Title`; the first day of
  each city has `id="city-<destinationId>"`.
- Arrival days show `div.travel` with `span.chip` = `actions.describeLeg(leg).chip`
  (`Train from Edinburgh via London · 9.7 h · $110 per person`) and, when present,
  `span.chip.alt` = `.alt`. A one-line day digest (Compact's `summary`) uses `.short`.
- A round trip's leg back to the first city (`DayPlan.returnTravel`, `request.returnToStart`) is not
  drawn by any layout: the view echoes the request, so a re-plan keeps the flag, and `readModel`
  accepts the return fields (up to 12 legs).
- Every stop ends with `stopButtons(t, stop, actions)` (`ui/mustsee.ts`) in a `div.stopctl`
  column: the must-see toggle `button.pin` and the remove button `button.x` (see "Pinning stops
  as must-see").
- Removing a stop: `button.x` with `aria-label="Remove <name>"` calling
  `actions.replan(removePatch(t, stop))` — `excludePois: [...current, poiId]` and, when the stop
  is pinned, `mustSee` without it in the same patch (the planner lets a must-see win over
  `excludePois`, so the stop would come back otherwise).
- Pinning a stop: `button.pin` with `aria-label="Must-see: <name>"`, `aria-pressed="true|false"`,
  text `★` / `☆`, `title` `Pin as must-see` / `Unpin from must-see` (or `Up to 12 must-see sights`
  when the toggle is disabled at the cap), calling `actions.replan({ mustSee: next }, plan)`.
  The toggle's class (`pin`) and accessible name never change with its state, so focus stays on it
  after the re-plan.
- A must-see stop (`stop.mustSee`) carries an extra `span.chip.must` reading `Must-see` after the
  price chip, in all three layouts; ordinary stops do not.
- Reorder switch on only: each stop `li` carries `data-drag-group="stops-<day>"` and a `.mv` with
  `Move <name> earlier` / `later` buttons (`data-move-stop`, `data-dir`); each `section.day` of a
  city with two or more days carries `data-drag-group="days-<cityId>"` and a `.mv.mv-day` with
  `Move day N earlier` / `later` (`data-move-day`). See "Reordering days and stops".
- More than one city: `nav.citystrip` with `button.ghost.mini.nav`, text `1. Tokyo · 3d`, calling
  `actions.scrollTo('city-<id>')`.
- Tips: a `section.day` with `strong` `Good to know` and a `ul`. Footer: `p.foot` with
  `DISCLAIMER`.

**Explore view**

- `h1` `Where to go`; `p.sub` `Top N of M matches` (or the no-match text).
- `.controls.filters` with `select[aria-label="Month"]`, `select[aria-label="Region"]`, a `.seg`
  group with `aria-label="Travel style"`, and interest buttons `button.ghost.mini` carrying
  `aria-pressed`.
- Optional `ul.warn` notes.
- Cards as `section.day` with `id="x-<cityId>"` and `...showOnGlobe(actions, lat, lon)` (globe on
  hover and keyboard focus), `h2.cardtitle` `<City>, <Country>`, a `.chip` with
  `$X/day`, tagline / reasons / highlights lines, and `button.cta` with
  `aria-label="Plan N days in <City>"` calling
  `actions.plan({ destinations: [id], days: idealDays, month, interests, style })`.
- Footer disclaimer.

**Suggest view** (`suggest_trip`)

- `h1` `Where to go in <Month>`; `p.sub` with the days, party, `mid-tier cost`, the budget when
  given, the region and the interests (`suggestSubtitle()` in `ui/suggest.ts`).
- `themePicker(actions)` (Classic: in a `.controls` row; Timeline: in the `tl-head` pickrow;
  Compact: in `cp-top`).
- Optional `ul.warn` notes (an unknown interest, nothing within budget, no matches).
- Cards as `section.day` (Compact: `cp-card`) with `id="s-<cityId>"` and
  `...showOnGlobe(actions, lat, lon)`; `h2.cardtitle` `<City>, <Country>`; a `.chips` group with a
  `.chip` for the estimated cost (`$X`) and, when the result has a budget, a `.chip.good`
  `Within budget` or `.chip.bad` `Over budget`; `p.blurb` with the reason; a `p.blurb`
  `Top sights: ...` line when there are sights; and `button.cta` reading `Plan this trip` with
  `aria-label="Plan this trip: N days in <City>"` calling
  `actions.plan(suggestPlanArgs(suggest, d))` — `{ destinations: [id], days, travellers, month,
  interests, style: 'mid' }` plus `budgetUSD` when the suggest call had a budget.
- Footer disclaimer. With no destinations there are no cards; the server's note explains why.

**Compare view** (`compare_trips`)

- `h1` `Trip comparison`; `p.sub` `Differences are A minus B; a negative budget means A is
  cheaper.` (`COMPARE_SUBTITLE` in `ui/compare.ts`).
- `themePicker(actions)` (Classic: in a `.controls` row; Timeline: in the `tl-head` pickrow with a
  `Side by side` kicker; Compact: in `cp-top`). A comparison has no server actions, so no buttons.
- One `section.day.cmp` (Timeline: `tl-day tl-x` inside `.tl`, with a `vs` marker and
  `id="compare"`; Compact: `cp-card cmp`) holding the shared pieces from `ui/compare.ts`:
  - `table.cmp-table` with a `caption.sr-only` and a `thead` row of `th[scope="col"]`:
    `Measure` (inside `.sr-only`), `Trip A`, `Trip B`, `A minus B`. One `tr[data-row="<key>"]` per
    figure: `trip`, `cities`, `days`, `sights`, `travel` (both `totalHours`, the leg summary as a
    `small.cmp-note` under each), `budget-total` / `budget-per-person`, `mid-total` /
    `mid-per-person`, `luxury-total` / `luxury-per-person`, `best-months` (`<First city>: <best
    months>`) and `must-see` (the names the request listed, or `None requested`). Each row has
    `th[scope="row"]` with the label and three `td.cmp-val` cells: `.cmp-a`, `.cmp-b`, and
    `.cmp-diff` showing the signed A minus B (`+2`, `-$380`, `-0.7 h`, `0`/`$0`/`0 h` for a tie, `—`
    for a text row). A non-zero difference carries `.cmp-different`, a zero one `.cmp-same`; on
    each price row the lower side carries `.cmp-lower` and a `span.cmp-tag` reading `Lower`, and a
    tie marks neither.
  - `ul.cmp-verdicts` (`aria-label="Differences"`): the headline lines, the same wording as the
    plain-text table (`compareHeadline()`): cheaper per person per day and in total (mid tier),
    inter-city travel time, sights, and length when the days differ.
  - `ul.cmp-climate` (`aria-label="First-city climate"`): the first-city climate note per side
    (`Trip A: ...`, `Trip B: ...`).
- Footer disclaimer. With no `mustSee` in the result (an older server) both cells read
  `None requested`. The globe rests with no pins (the result carries no coordinates).

`scripts/preview.mjs` writes one preview page per sample and layout (registered in
`scripts/themes.mjs`: `trip.html`, `trip-timeline.html`, `trip-compact.html`, etc.) plus
`empty.html`, the view before any result. The samples are `trip` (8 days in Japan), `pinned` (the
same trip with two stops pinned as must-see — pressed toggles and Must-see chips in every
width), `explore`,
`suggest` (April, 7 days, 2 travellers, $2,500, food), `compare` (Tokyo and Kyoto, 6 days, with a
must-see sight, against Lisbon and Porto, 5 days and 3 travellers, budget $2,500, with a must-see
sight), `world` (40 days, 12 cities), `over` (over
budget with one stop removed, so the red badge, the budget warning and the Undo button are scanned
too), `rail` (Edinburgh → Amsterdam → Paris → Madrid by train, two changes: the longest journey
text), `long` (20 days for 6 travellers at the luxury tier over the dataset's longest city names —
Bandar Seri Begawan, Antigua Guatemala, Washington, D.C., Ho Chi Minh City, Luxembourg City and Rio
de Janeiro — so five-figure switch labels and long headings are checked at 320 px), `nothing`
(Explore filtered to no matches) and `none` (Suggest for Oceania with the luxury interest: no
destinations, one note). Open each with its `?theme=<id>`: without it, a remembered choice or the
narrow-host rule may pick another layout. `scripts/layout-check.mjs` and `scripts/a11y-check.mjs`
visit every page in every layout and the placeholder; the layout check also asserts the narrow-host
pick at each width.
`scripts/e2e-host.mjs` switches layouts live and asserts the trip survives the switch.

## Isolation rule

`frontend/src/style.css` is the **shared base** and holds only:

- design tokens on `:root` (colours, including `--good`/`--good-ink` and `--bad`/`--bad-ink` for the
  budget badge and `--cat-0`…`--cat-4` for cost breakdowns, radius, font). Theme sheets take every
  colour from these tokens; literal colours are allowed only in print rules.
  `frontend/test/tokens.test.mjs` checks that each fill/ink pair meets WCAG AA in light and dark;
- page chrome: `body`, `#app`, the globe, the toast, the busy/full-screen states, print chrome;
- focus rings (`button:focus-visible`, `select:focus-visible`);
- the shared components every theme gets from `ui/`: `.seg` (`segmented()`) and `.themepick`
  (`themePicker()`) from `ui/dom.ts`, `.mv` and `.grip` from `ui/reorder.ts`, `.pin` and
  `.stopctl` from `ui/mustsee.ts`, and `.livecard` from `ui/live.ts`;
- the shell's placeholder (`.skeleton`, `.sk-*`, `.empty`, `.sr-only`).

Everything else is a theme's. Each layout's stylesheet lives in `frontend/src/themes/<id>.css`, is
imported by that theme module, and every selector is scoped to the theme's own panel:

```css
.panel[data-theme-id='compact'] .day { ... }
:where(.panel[data-theme-id='classic']) .day { ... }   /* same scope, zero added specificity */
```

No global element selectors, no `:root`/`body` overrides, no styling of the globe, the toast or the
host chrome, and no assumptions about siblings of `.panel`. A theme's rules disappear with its
module and cannot change how another layout looks.

Classic's panel rules moved out of `style.css` into `classic.css` on 2026-12-11. They use the
`:where()` form so each rule keeps the weight it had as a global rule. Timeline's sheet starts
with a small `:where()` "foundation" holding the defaults it used to inherit, so its existing rules
override them exactly as before. Compact is written self-contained, with plain scoped selectors.

Three checks keep this true:

- `frontend/test/css-scope.test.mjs` (part of `npm test`) fails on any unscoped selector in a
  theme sheet, a literal colour outside a print rule, any theme-owned class in `style.css`, or a
  theme missing from the registry or `scripts/themes.mjs`.
- `node scripts/ui-snapshot.mjs probe` lists the rules that reach the panel of a layout that ships
  no CSS. Today those are the base reset (`*`), `.seg` and `.themepick`, the reorder movers
  (`.mv`, `.grip`), the must-see toggle (`.pin`, `.stopctl`), the live card (`.livecard`) and the
  print rule. Before the 2026-12-11 move it was 56.
- `node --import tsx scripts/ui-snapshot.mjs save|compare [record.json]` records every panel
  element's computed style, box and a pixel hash, in every layout, at 320 and 768 px, light and
  dark, and fails on any difference. Run `save` before a CSS refactor and `compare` after it
  (`--skip label.themepick` ignores the picker, whose width changes when a layout is added). The
  Classic extraction was verified this way: 24 of 24 cases rendered identically. Pixels are
  rasterized on the CPU (`--disable-gpu`), because the GPU path now and then shifted a few
  anti-aliased corner pixels by one or two levels with nothing changed. A record notes the browser
  and raster path it was made with, and `compare` warns when either differs; with no record named,
  it uses `.ui-snapshot/record-2026-12-12-cpu.json`. A browser update can move boxes (Chrome 159
  draws `<select>` 4 px wider, which retired the 12-11 `record.json`): re-save the record from the
  previous build with `save <new.json> --html <old build> --fixtures-from <old record>`, then
  compare the current build against it.
