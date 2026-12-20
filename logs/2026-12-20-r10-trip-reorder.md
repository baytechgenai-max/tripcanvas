# 2026-12-20, round 10: reorder days and stops, behind a switch (branch `r10/trip-reorder`)

Roadmap item "Drag to reorder days and stops", built behind a switch that is off by default, so the
published view and the live demo look exactly as before until a host or embedder turns it on.

## What was built

- **Engine** (`backend/src/engine/planner.ts`): `plan_trip` and `export_trip` take `order`, the
  traveller's own sequence per city (`[{ city, days: [[sight ids]] }]`). `arrangeDays()` keeps the
  plan's choice of sights and the order's placement: listed sights the plan no longer has are
  dropped, planned ones it does not list join the end of their plan day. Each day is timed in the
  given sequence (`timeDay`, not `orderDay`), the journey stays on the city's first day (which now
  starts late, whichever day sits there), closing days are warned about instead of swapped, a day
  overfilled by moves names what did not fit, and a city whose day count changed gets the
  planner's order back with a warning. The echo carries the order applied, so every later
  re-plan, removal or export keeps it, and the echo round-trips to the same trip. Limits: 12
  cities, 60 days, 24 ids a day, 200 ids in all (schema error names the limit).
- **View**: `reorderEnabled()` (`?reorder=on`, meta `tripcanvas-ui-reorder`, `window.TRIPCANVAS_UI_REORDER`);
  `ui/reorder.ts` with `planMove()` (pure) and the controls every layout places (Classic, Timeline,
  Compact): Earlier / Later buttons (44 px; Enter, Space, Alt+Up / Alt+Down) and a drag grip for
  mouse, pen and touch. `main.ts` sends the move as a re-plan, announces where the item landed in
  `#move-status`, keeps focus on it (a moved day by its new number) and tells the model what moved
  and that `request.order` keeps it. The test host, `npm run demo` and the web demo pass their
  page's `?reorder=` to the view.

## Gates (copy under `~/.cache`, `nice -n 19`, browser runs only under load 60)

| Gate | Result |
|---|---|
| `npm test` | 108 engine (98 + 10 in `reorder.test.ts`) + 109 view (98 + 11: `reorder.test.mjs`, the switch in `ui-config.test.mjs`) + 117 scripts + 5 Worker, all pass |
| `npm run typecheck` | clean |
| `npm run e2e` | OK; new section 9 with the switch on, in all three layouts: keyboard stop move, Alt+Down back, day move with focus on its new number, budget unchanged; a mouse drag of a stop (Classic), a touch drag of a day through CDP touch events (Timeline, the journey stays on Kyoto's first day); a refused move leaves the plan as it was. The main flow asserts no reorder controls with the switch off |
| `npm run layout` | OK: 200 overflow cases (was 128), 72 of them with the switch on (`trip`, `over`, `rail` in every layout, every day opened, 44 px targets checked); the other cases assert no controls |
| `npm run a11y` | OK: axe on 6 more pages with the switch on (`trip`, `over`, every layout, days opened), light and dark; forced colours 6/6 |
| `npm run check:app` | 22/22 under `--strict` |
| `npm run web:build && npm run web:check` | OK; new step: no controls without `?reorder=on`; with it, a move re-plans through the in-page server, is announced ("Moved Tsukiji Outer Market to stop 2 of 4 on day 1, now at 10:50."), the model is told, and every control is a 44 px target at 390 px |
| smoke, examples | OK (the tool text and `docs/EXAMPLES.md` are unchanged) |

**Switch off = no change:** `scripts/ui-snapshot.mjs` recorded main's view (commit 55b4217, built
in a separate copy) and compared this branch's build against it: 36 of 36 cases (every layout,
trip / explore / world, light and dark, 390 and 768 px) identical in computed style, boxes and
panel pixels.

**Size:** view 358.75 kB → 365.03 kB (gzip 105.6 → 107.6 kB), under the 370 kB smoke budget;
server bundle 79.9 kB.

## Not done / for the owner

- The live demo is not redeployed: once it is, `https://tripcanvas-30u.pages.dev/?reorder=on`
  shows the feature and the plain URL is unchanged.
- Turning the switch on by default is a later decision (after a real host run).
- Stops move within their day and days within their city; moving a stop to another day or a city
  to another place in the route is not built.
