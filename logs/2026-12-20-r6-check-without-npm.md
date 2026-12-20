# 2026-12-20, round 6: the check without npm, and `view-width`

Branch `r6/trip`. Gates run from a copy under `~/.cache` (esbuild hangs under `~/Documents` on the
dev machine), Node 20.19, machine load about 80 to 120.

## 1. A stranger runs the check without npm

What stopped it before:

- **The GitHub Action could not run as documented.** Its `package` input was required and the
  package is not on npm, so `uses: baytechgenai-max/tripcanvas/tools/mcp-app-check@...` stopped
  with "Set the package input" unless you built and committed a tarball.
- **The README's clone path** said "after `npm install`" with no clone command, no Chrome note,
  and `--help` exited 2 with "unknown option".

What changed:

- With `package` empty (the default) the install step runs `npm ci --ignore-scripts` in the
  repository GitHub downloads for `uses:` (`$GITHUB_ACTION_PATH/../..`, versions from its
  lockfile, no install scripts) and writes a wrapper that runs `scripts/app-check.mjs` from it.
  `package` (tarball or exact version) is still accepted; there is still no npm default (QA B-8).
  An `action.yml` copied out of its repository stops with a clear error and calls no npm.
- README: clone, `npm ci`, run, in one block; Chrome or `APP_CHECK_CHANNEL=chromium`; timed.
- `--help` / `-h`, `--version` / `-v` exit 0.
- Windows: the lead's Windows CI leg failed test 26 on CRLF (`core.autocrlf`); `parseAction`
  reads CRLF and the tests use Git Bash on Windows. Green on windows-latest after the merge.

Timings from the public repository (clone of `main` at `ebb189c`, empty npm cache):
clone 1.4 s; `npm ci` 3.3 s (Node 24, npm 12) / 4.3 s (Node 20, npm 10); `--render` run on
`server-scenario-modeler` 4.6 s, on `server-basic-vanillajs` 5.4 s (Node 20). Linux check:
`npm ci --ignore-scripts` in `node:24-bookworm-slim` (arm64), then the check and an esbuild bundle
of the host: both work without install scripts.

First run on GitHub: the lead added `uses: ./tools/mcp-app-check` to CI's browser job; CI run
50559378892: `npm ci` 1 s, 20 of 20 passed in 0.9 s. The remote `owner/repo/path@sha` form uses
the same steps from GitHub's download; not yet run from another repository.

## 2. `view-width`: the view at phone width

Picked because phones are where an inline view has the least room, the MCP Apps host context has
`platform: "mobile"` and `containerDimensions` for exactly this, and none of MCPJam's CLI / SDK,
`mcp-app-debug` 0.10.1 or `mcp-app-lint` 0.1.8 checks it (their npm packages grepped for width,
overflow and mobile handling: MCPJam's ChatGPT runtime emulation takes a `deviceType` for previews
and measures size for auto-resize, nothing reports overflow). Alternatives weighed: a redelivery
check (a second result to a mounted view; mcp-app-debug already has it), partial tool input
(not seen used by the examples), host theme (no mechanical pass/fail).

With `--render`, after the main pass, the view is loaded again in a 360 x 700 frame with
`platform: "mobile"`, `deviceCapabilities: { touch: true, hover: false }` and
`containerDimensions: { width: 360, maxHeight: 700 }` in its host context, the same result is
drawn, and the document's width is compared with the frame's. Wider: a warning naming the first
element that starts the overflow. Loaded fresh, not resized, so a view that sizes itself once at
load is judged at the width it would start with on a phone.

Results: 20 published official examples that start over stdio (2.2.0): `transcript` warns
(376 px, `div.controls-right`), 19 fit, the same in this repository's copy and in the standalone
0.3.0. TripCanvas 21/21. Self-test: 3 new cases (fixed 800 px warns and names `<div.board>`; an
800 px box inside `overflow-x: auto` passes; a view that narrows on `platform: "mobile"` passes,
and warns when the host context is removed).

## Gates (r6/trip, after both changes)

| Gate | Result |
|---|---|
| `npm test` | engine 98/98, view 98/98, scripts 85/85, Worker 5/5 (47.9 s) |
| `npm run typecheck` | OK |
| `npm run web:build && npm run web:check` | web demo OK |
| `npm run check:app` | 21 passed, 0 warnings, 0 failed |
| `npm run check:app:selftest` | 17/17 (163.7 s) |
| `npm run e2e` | E2E OK |
| `npm run skeleton:check` | SKELETON OK |
| `npm run check:app:package` | tarball 21/21; the Action with the tarball and with no package (real `npm ci`): both passed |

Standalone `mcp_app_check` (branch `r6/trip`, local only): `npm test` 65/65, self-test 22/22,
`npm run check:package` PACKAGE CHECK OK (word-card 27/0/0, the Action both ways).
