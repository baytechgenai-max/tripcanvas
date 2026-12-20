# 2026-12-20, round 9: the GitHub Action from another repository

Question: does `uses: baytechgenai-max/tripcanvas/tools/mcp-app-check@<full sha>`, the line a
stranger pastes, work from their own repository? Until now the action had only run in TripCanvas's
own CI as `uses: ./tools/mcp-app-check`.

## Runs (act 0.2.99, local Docker, linux/arm64)

act downloads remote actions with `git clone` at the given ref (GitHub downloads an archive of the
same commit). The image was a catthehacker Ubuntu 24.04 runner image with Playwright's Chrome for
Testing at Google Chrome's path (Google Chrome has no linux/arm64 package); GitHub's x64 runner has
Google Chrome itself. Each job ran with `--rm`, `nice -n 10`, one at a time, about 40-50 s each.

| Caller repository | Steps | Result |
|---|---|---|
| Node.js App: `@modelcontextprotocol/server` 2.4, ext-apps 2.2.0, a view bundled by esbuild | checkout, setup-node 22, `npm ci && npm run build`, the action with `command: node server.mjs`, `strict: 'true'` | 21/0/0, job succeeded; action install `npm ci --ignore-scripts` 136 packages in 5 s |
| The same, Node 20 | setup-node 20 | 21/0/0, job succeeded; install 17 s |
| Python App: `mcp` 2.4.0 (`mcp.server.apps.Apps`, `MCPServer`), the view as one committed HTML file | checkout, setup-python 3.12, `pip install -r requirements.txt`, the action with `command: python server.py`, `strict: 'true'`; no setup-node | 19/0/0, job succeeded |
| The Python App without `readOnlyHint` and without `max_length` | the same | 16/2/0 + 1 skip, two `::error` annotations, job failed (exit 1) |

All four pinned `1a253a6d5568bc412a19c4fee950de9bbd676bc9` (main on GitHub). The workflows are the
ones now in `tools/mcp-app-check/README.md`, "In GitHub Actions" (the README's Node.js one says
`node dist/server.js` where the test App used `node server.mjs`).

The standalone mcp-app-check repository's root action (`uses: baytechgenai-max/mcp-app-check@<sha>`)
was run the same way on the Python App with act's `--local-repository` pointing that name at an
export of its commit `d23e1ca`: 24/0/0 (it has no GitHub remote yet).

## Changes

- `tools/mcp-app-check/README.md`: full Node.js and Python workflows pinned to a full SHA, a comment
  per input, an inputs table, why the SHA must be full, "What a pull request shows" (annotations
  have no file or line: they show in the run's Annotations box and the pull request's Checks tab,
  plus the step summary table).
- `scripts/test/app-check-package.test.mjs`: the README's workflows pin a full SHA, include a Python
  one, and use only inputs that `action.yml` declares (commented-out ones too).
- `scripts/app-check/checks.mjs`: the hint and size-limit fixes also name the Python SDK form
  (`ToolAnnotations(readOnlyHint=True)`, Pydantic `Field(max_length=n)`).

## Gates (copy under ~/.cache, Node 20.19, load ~75-117)

`npm test` 98 + 98 + 109 + 5 pass (then 110 with the new test); `npm run check:app:selftest` 17/17
in 88.6 s. Standalone: `npm test` 89/89 unit, browser self-test 22/22 in 122.8 s.

Not done: a run on a GitHub-hosted runner from another repository (needs a public test repository).
