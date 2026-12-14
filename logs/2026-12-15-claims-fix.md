# Claims fix, 2026-12-15

Agent `fix-trip`, branch `docs/claims-fix` (from `main` at b80d2db). Input: the cross-product claims
audit of 2026-12-15 (sections 0 and 2, TripCanvas). Every Wrong or Stale TripCanvas item is
fixed below. No engine, view or server code changed.

## What was wrong and what changed

| Audit item | Fix |
|---|---|
| `backend/package.json` `repository` / `homepage` / `bugs` and `backend/README.md` source link used `ORG-TBD`, an existing third-party GitHub org (security) | Now `github.com/baytechgenai-max/tripcanvas`, the interim home (decision N4, go-live log 2026-12-15). Also the CHANGELOG bullet. Dated notes added to `key_decisions/2026-12-11-owner-decisions.md` and `reviews/2026-12-11-release-readiness.md` (history kept). |
| `npx tripcanvas-mcp` and `"args": ["-y", "tripcanvas-mcp"]` in `backend/README.md`; the name is not registered on npm (security) | Runnable lines now use `node /absolute/path/to/tripcanvas/backend/dist/index.js`. The `npx` form is mentioned only as "after the npm release". README.md says "not on npm yet ... do not run `npx tripcanvas-mcp` until the npm release". |
| "renders its UI in Claude, ChatGPT and any other compliant host" (README.md, backend/README.md) | "made for hosts that support MCP Apps. So far the view has been tested in the official `AppBridge` in headless Chrome, not yet in a real chat host." |
| README pattern "Testing an App in a real host" | "Testing an App in a test host". |
| `docs/ARCHITECTURE.md` diagram "host (Claude, ChatGPT, VS Code, Goose ...)" | "host (any MCP Apps client)", same width. |
| `infra/remote/README.md` opened with "A public HTTPS endpoint anyone can add"; `# the live endpoint`; "URL above" | Retitled "Deploying your own TripCanvas endpoint (none is running)". The old address is no longer printed. Deploy steps kept, with "deploy only to a Cloudflare account that runs nothing else (or behind a custom domain with a WAF rate-limit rule)". Host steps say TripCanvas has not been run in those hosts yet. |
| `infra/remote/check-remote.mjs` defaulted to the dead URL | The URL argument is required; without it the script prints usage and exits 2. |
| `infra/cloudflare/wrangler.toml` `ALLOWED_HOSTS` was the old hostname | Placeholder `set-this-to-your-hostname.invalid` (fails closed: every request 403 until set), with a header comment that it is not deployed. Worker tests set their own `ALLOWED_HOSTS`, unaffected. |
| README "server bundle about 70 kB" | "about 75 kB" (CI and local build: `dist/index.js 75.4kb`). |
| README and FORK_AS_TEMPLATE "To run CI, copy infra/github/workflows/ci.yml" | CI runs from `.github/workflows/ci.yml`; the `infra/` copy is for forks. |
| STATUS.md: engine 86/86, view 97/97, server 70 kB, "no repository yet", "CI not enabled", hosted-endpoint URL, "links ... the hosted MCP endpoint", unchecked-sights breakdown summing to 90 not 102 | New CI row; engine 95/95, view 98/98, scripts 29/29, Worker 5/5, view 350.9 kB (103.3 gzip), server 75.4 kB, all cited to CI run 49372930526; the old URL dropped; the breakdown now says 12 downgraded by the audit + 90 left by the pass (67 + 11 + 10 + 1 + 1); release blockers rewritten (repo and CI done; org name, npm name, publish left); engine speed "under a millisecond" with the audit's 0.15-0.75 ms rerun. |

Left alone on purpose: dated `logs/` and `reviews/` text (history), the `<!-- quickstart -->` blocks
and the README `mcpServers` JSON block (the CI quickstart job runs and parses them literally), and
`infra/cloudflare/worker.ts`'s `GET /` hint naming Claude, ChatGPT and VS Code (it describes how to
add a deployment, not a tested claim).

## Gate

Built and run from an APFS copy in `/tmp` (the worktree is under `~/Documents`), load average 16-25:

- typecheck green; build: view 350.88 kB (gzip 103.29 kB), server `dist/index.js` 75.4 kb
- `npm test`: engine 95/95, view 98/98, scripts 29/29, Worker 5/5
- smoke, examples, validate:data green; `npm run verification`: TOTAL 786 / 888, 20 corrected
- e2e: E2E OK; layout: 128 overflow + 4 auto-pick OK; a11y: A11Y OK
- `node scripts/quickstart-check.mjs --list`: the same 7 commands as before
- `node infra/remote/check-remote.mjs` with no URL: usage, exit 2

CI on draft PR #3 (https://github.com/baytechgenai-max/tripcanvas/pull/3), run 49377042362 on ecf1b8c:
all four jobs green (test 20 and 22: 95/98/29/5; browser: E2E OK, layout 128 + 4, A11Y OK;
quickstart: 7 README commands and 4 checks passed).

Not edited: `CLAUDE.md` still says to copy the CI workflow to enable it (CLAUDE.md edits are the
owner's call; listed with the other stale lines in STATUS.md Known gaps 4).

## Baseline numbers cited

`gh run view 49372930526 -R baytechgenai-max/tripcanvas` (main, b80d2db, 2026-12-15): quickstart,
browser, test (20), test (22) all green; `# tests 95/98/29/5`; `dist/index.js 75.4kb`;
`dist/index.html 350.88 kB, gzip 103.29 kB`; layout 128 + 4; A11Y OK; quickstart 7 commands and 4
checks.

## Owner actions

- Reserve the npm name `tripcanvas-mcp` (or a scope) before the repository goes public.
- Name the GitHub organization; then transfer the repository and update the package fields.
- A real-host run (Claude, ChatGPT, VS Code) is still outstanding; the docs now say so.
