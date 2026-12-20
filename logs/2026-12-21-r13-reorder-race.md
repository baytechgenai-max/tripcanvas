# 2026-12-21: the reorder click that did nothing (branch `r13/trip-reorder-race`)

`npm run web:check` failed once and passed on the rerun (load ~25):

```
reorder ... page.waitForFunction: Timeout 20000ms exceeded.
    at scripts/web-demo-check.mjs:260:12
```

The check clicks the first enabled "Move ... later" button in the view (`?reorder=on`, 390 px
phone page) and waits for the host to receive a tool call. None came in 20 s. The question was
whether a visitor can click a reorder button and get nothing.

## Answer: the check, not the view

The click never reached the view. A capture listener in the host page saw it instead, aimed at
the host page's `<iframe id="view">`:

```
241 scroll 1551
246 host pointerdown at 290,421.6 on IFRAME#view.
247 host click at 290,421 on IFRAME#view.
(view: no pointerdown, no click)
```

- The view is a sandboxed cross-origin frame, so Chrome runs it out of process (CDP lists it as an
  `iframe` target).
- The button is below the fold on the 390 px page (y 1950 in an 844 px viewport). Playwright's
  `click()` scrolls the host page and sends the mouse event about 5 ms later.
- Chrome routes a mouse event to a frame by the last picture the compositor drew. That picture
  was from before the scroll, where (290, 421) is host page, so the event goes to the host page.
  The host page hit-tests its own, already scrolled layout, finds the `<iframe>` element and
  dispatches the click there. The view's document never sees it.

A person cannot do this: they click a button they can see, so the picture with the button in it
has been drawn. The view had rendered, was not busy, and had its handlers on the buttons (they are
set when the buttons are created, `h(... { onclick })`). The other clicks in the check pass because
their targets are on screen without scrolling (the tier switch sits at the top of the view).

## Numbers

The whole check, before and after (`npm run web:check`, `nice -n 19`, load gate < 60 before each
run, load 25-60):

- before (the check at `f956d4e`): 6 failures in 10 runs, all at the reorder click
  (`web-demo-check.mjs:260`, the same timeout as tonight);
- after: 20 of 20 in a row.

The reorder part alone, 20 runs per row (scripts in `~/.cache`, not committed):

| How the button is clicked | CPU throttle (CDP, page and view) | Failures | Signature |
|---|---|---|---|
| as in the old check: `click()`, which scrolls and clicks at once | none | 6 / 20 (and 6 / 10 in a first batch) | all 6: click on `IFRAME#view` in the host page |
| scroll, two animation frames in both documents, then `click()` | none | 0 / 20 | |
| as in the old check | 4x | 0 / 20 | throttling slows Playwright's own steps, so the picture is drawn before the click |
| scroll, two frames, click | 4x | 0 / 20 | |
| scroll, wait 100 ms (a fast human), click | none | 0 / 20 | |

The failure needs the click inside the frame or so after the scroll; CPU throttling hides it
rather than shows it, which also points away from slow view code.

## The check (`scripts/web-demo-check.mjs`)

Before clicking, it scrolls the button into view and waits for two animation frames in the host
page and in the view, the signal that the scrolled picture is on screen, instead of a longer
timeout. It also listens for a click that lands on the host page's `<iframe>` and fails at once
with that message ("the click on ... reached the host page's <iframe> at x,y, not the view")
rather than a 20 s wait for a tool call.

## A real bug next to it: a move made while the last one re-plans (`frontend/src/main.ts`)

Looking for a click the view could drop turned up one it mishandled. While a re-plan is in flight
the panel is dimmed and takes no pointer input (`#app.busy .panel { pointer-events: none }`),
but the keyboard still works, and a move made then was queued by index. Two quick Alt+Down
presses on Tsukiji Outer Market (stop 1 of 4):

- before: the first press moved it to stop 2; the queued second press, "stop 1 later", ran on
  the new plan, where stop 1 was now Imperial Palace East Gardens, and moved that one down. The
  day ended exactly as it started, announced as "Moved Imperial Palace East Gardens to stop 2 of
  4 on day 1".
- after: "Moved Tsukiji Outer Market to stop 3 of 4 on day 1, now at 12:15."

The fix (`holdMove`, `mergeHeld`, `resolveHeld` in `frontend/src/ui/reorder.ts`, pure and unit
tested): a move made while busy is kept by what moves (the stop's id, or the day's city and stops,
since a day changes number) and how far, read against the plan the visitor saw, and resolved
against the plan that lands. Presses on the same item add up; another item replaces it, as the
newest request does for every switch. `#move-status` says "Moving <name> once the current change
lands."; if the move no longer applies (the stop is gone, or already at the end) it says it did
not move rather than moving something else. While any call from the view is in flight the panel
now also carries `aria-busy="true"`. No `innerHTML`; the theme contract is unchanged; `docs/UI.md`
describes the held move.

Tests: two in `frontend/test/reorder.test.mjs` (a held stop move follows its stop and adds up,
clamps at the end, ignores a missing stop; a held day move follows the day to its new number);
one e2e step in `scripts/e2e-host.mjs` 9 c2 (calls held 500 ms, two Alt+Down presses: the panel is
`aria-busy`, the status line says the move waits, the second call's order has the stop two places
down). The e2e step fails on the old view ("the panel says it is busy while a move re-plans"); the
two-press case was also run against the old web demo: the day ended unchanged.

## Size

View 369.45 kB (369 454 bytes; was 368.02 kB), 108.87 kB gzip; under the 370 000 budget that
`npm run smoke` checks, with 546 bytes to spare. No network requests (web:check, CSP
`connect-src 'none'`).

## Gates

Run in the worktree at load 25-60 under `nice -n 19` (the worktree borrows the main checkout's
`node_modules` through an uncommitted symlink).

- `npm test`: 162 + 116 + 122 + 5 pass (view tests 116, two new).
- `npm run typecheck`: clean.
- `npm run e2e`: OK, with the new step 9 c2.
- `npm run web:check`: 20 of 20 in a row.
- `npm run preview`, then `npm run layout`: 200 overflow cases (72 with the switch on) and 4
  auto-pick cases OK; `npm run a11y`: OK, 44 pages with no violations.
- `npm run examples`: OK. `npm run check:app`: 22 passed, 0 warnings. `npm run smoke`: OK (view
  under the 370 000 budget).
