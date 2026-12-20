# 2026-12-20, round 10: the check draws every UI tool's result

## What a stranger hit

QA ran the developer loop: `create` a new App, then add a second UI tool, `count_words`, whose
result the skeleton's view does not know. Under `--render` the check drew only the first UI
tool's result (`say_hello`), even with `--call count_words=...`, and reported "The view drew
say_hello's result". The view showing "The result could not be read." for `count_words` passed:
21 passed, 0 warning(s), 0 failed. Separately, `--strict` turned "19 passed, 2 warning(s), 0
failed" into exit 1 without saying why.

## What changed (`scripts/app-check.mjs`, `scripts/app-check/render.mjs`, `output.mjs`)

- Every model-visible UI tool that answered without an error gets one render, with its `--call` /
  `--calls` arguments or the generated ones. The first gets every render check, as before; each
  other one is drawn in a fresh load of its own view in the same browser (`renderChecks({ more })`).
  A UI tool whose call returned an error is a skip line ("not drawn: its call returned an error").
- How a drawing is judged (`drawCheck`), the same for every tool. Before the real result the view
  is handed a made-up result in a shape no view knows (`UNREADABLE_RESULT`: its own text, and
  `structuredContent: { mcpAppCheckUnreadable: true }`), to learn what its fallback looks like;
  what it throws or logs on that is ignored. Then the real result. A warning, with a fix, when:
  1. nothing in the DOM changed within 5 s (as before);
  2. the view is left exactly as the made-up result left it: a fingerprint of every element under
     `<body>` with its attributes (open shadow roots too), the text, form values and each canvas's
     pixels, taken once the DOM has been quiet for 250 ms (at most 2 s). This catches any App's
     "could not read" or empty state, whatever its words, with no text matching;
  3. the view threw, or logged an exception, while drawing it (for tools after the first, any
     console error; the first tool's are reported by `view-errors`, as before);
  4. the view sent the host a log message at level error or above (`notifications/message`; the
     host now records them, `window.host.logs`).
- False positives: only equal fingerprints count, so a view with a clock, an animation or random
  ids in its DOM always differs; that can miss a fallback, never invent one. A view that draws the
  text content passes (the made-up result's text differs). A tool whose generated arguments return
  an empty result the view shows like an unreadable one is flagged; the fix says to pass `--call`.
- `--strict`: the totals line ends `(--strict: warnings fail)` in the text report and in the
  GitHub log's summary line, as the step summary already did. `check:app:git` and `check:create`
  accept the suffix.

## Numbers (nice 19, load 58-75, Chrome headless)

| Run | Before | After |
|---|---|---|
| `create`d App + `count_words`, `--render --strict --call count_words=...` | 21 passed, 0 warnings, exit 0, 2.6 s | 21 passed, 1 warning ("does not draw count_words's result: it looks the same as for a result it cannot read"), exit 1, 3.3 s |
| same, generated arguments, no `--strict` | (same pass) | 1 warning, exit 0, 3.7 s |
| fresh `create`d App (`npm run check:app`) | 18/18 | 18/18, 3.2 s |
| TripCanvas `npm run check:app` | 21/21, 2.5-2.7 s | 22/22, 3.8-4.2 s (explore_destinations now drawn) |

Cost: one extra page load per extra UI tool plus the made-up result before each real one, about
0.7-1.3 s per tool on this machine; the browser is reused.

Tests that fail on the old code: `check:app:selftest` has 5 new render cases (two tools, the
second drawn as unreadable / drawn / thrown on / reported to the host; one tool drawn as
unreadable) and the two-tool fixture App (`scripts/test/fixtures/two-tools-server.mjs`) end to
end through the CLI, view drawing one tool (exit 1, the warning, the strict note) and both (exit
0). On the old render code the 5 cases fail 0/5 and the CLI passes the broken view 21/0/0. The
strict note has an offline test in `app-check-output.test.mjs`.

Gates: `npm test` 98 + 98 + 117 + 5 pass, `npm run typecheck` clean, `check:app` 22/22,
`check:app:selftest` 24/24 in 108.7 s, `skeleton:check` OK.
