# 2026-12-20 round 6c: a server that cannot be checked says why

QA, as a stranger from the public repository: every server start failure printed only
`Could not connect: Connection closed` and exit 2, even with `--verbose` (a wrong path, a server
not built, a server that wrote `boom: missing API_KEY` to stderr and exited). And `npm run check:app`
right after the quickstart's `npm ci` failed: no `backend/dist`.

## What changed

- `connect.mjs` (`scripts/app-check/` here, `src/check/` in the standalone 0.3.0): the check keeps
  the server's stderr while it waits for initialize, and on failure says whether the command could
  not start (`ENOENT`: not found, `EACCES`) or started and exited (exit code or signal), shows the
  last 20 lines of stderr (100 with `--verbose`), a hint when a file is missing ("build the server
  first"), and the command to run on its own. For `--url`: connection refused, a timeout (connect
  or answer), the host did not resolve, or the HTTP status with its body. Exit 2 is unchanged;
  under `--json` the same text is `error.message`.
- `npm run check:app` and `check:app:package` have pre-scripts (`scripts/ensure-built.mjs`) that
  build only when `backend/dist/index.js` or `backend/assets/view.html` is missing or older than
  its sources. CI builds first, so it builds once.

## Before and after (macOS, Node 24)

| Case | Before | After |
|---|---|---|
| `-- node /path/to/your/server.js` | `Connection closed` | started, exited (exit code 1); stderr with `Cannot find module`; "check the path, or build the server first"; the command to run alone |
| server not built | `Connection closed` | the same, with the missing `backend/dist/...` path |
| `boom: missing API_KEY`, exit 3 | `Connection closed` | exit code 3; `\| boom: missing API_KEY` |
| no such command | `spawn x ENOENT` | could not start: "x" was not found (ENOENT) |
| `--url`, nothing listening | `fetch failed` | connection refused at 127.0.0.1:port |
| `--url`, 404 | `Error POSTing to endpoint: not here` | HTTP 404 Not Found: not here; "the MCP endpoint is often /mcp" |
| `npm run check:app` after `npm ci` | `Connection closed`, exit 2 | builds, then 21/21 (5.9 s check + build, 9.0 s wall); later runs 21/21 in 1.5-2 s |

The 7 CLI tests in the new test file fail on the old code (checked by running them against the
`main` copy of `scripts/app-check.mjs`: 7 fail, the 2 tests of the new helpers pass).

Gates (copy under `~/.cache/vibe-r5`, Node 24, load ~70): `npm test` green (backend 98, UI 96,
scripts 98 incl. 9 + 2 new, worker 5); `npm run typecheck` 0; `npm run check:app` 21/0/0;
`npm run check:app:selftest` 17/17 (55.3 s); `npm run check:app:package` OK (tarball and no-package
Action, 21/0/0).
