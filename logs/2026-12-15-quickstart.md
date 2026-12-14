# 2026-12-15 — README quick start followed on a clean machine (D4 launch gate)

Agent `quickstart`, branch `ci/quickstart`, draft PR https://github.com/baytechgenai-max/tripcanvas/pull/1.
Closes the D4 item "README quick start followed from a clean machine" of
`vibe_mcp_apps/decision_logs/2026-12-12-portfolio-launch-strategy.md`.

## What was added

- `scripts/quickstart-check.mjs` (how it works below).
- A `quickstart` job in `.github/workflows/ci.yml` and the `infra/github/workflows/ci.yml` copy:
  Node 20, `node scripts/quickstart-check.mjs`.
- README: `<!-- quickstart -->` markers before the four Quick start blocks. No wording changed.

What the job runs, from the README, in order: `npm install`, `npm run build`, `npm run start:http`
(left running), `PORT=8080 HOST=0.0.0.0 TRIPCANVAS_ALLOWED_HOSTS=mcp.example.com npm run start:http`
(left running), `npm run demo` (left running), `npm run web:build`, `npm run web:check` (headless
Chrome; GitHub runners ship it). Checks:

1. The README's `mcpServers` JSON, with `/absolute/path/to/tripcanvas` replaced by the checkout,
   starts a stdio server: initialize, tools/list (`plan_trip`, `explore_destinations`,
   `get_destination`, `export_trip`), and `get_destination` for Kyoto answers.
2. `127.0.0.1:3001`: `/health` 200; MCP over Streamable HTTP answers initialize and tools/list.
3. The public variant on 8080: `/health` with `Host: mcp.example.com` 200; a POST to `/mcp` with
   another Host is refused with 403 (the README's DNS-rebinding claim).
4. The demo link printed by `npm run demo` answers 200 with title "TripCanvas demo".

## Results

First CI run on the PR (run 49368489437): `quickstart` passed in 28 s (7 README commands, 4
checks); `test (20)`, `test (22)` and `browser` passed too. Locally (with install and build skipped,
built artifacts from main) checks 1–3 passed; `npm run demo` printed nothing in 120 s on this
machine (load average 32), so the demo was confirmed in CI only.

Second run, after the runner update and this log: all jobs green again (quickstart 26 s, test 20 and 22, browser).

## README bugs found

None. Every Quick start command worked as written on the fresh runner, including the two HTTP
servers running side by side with the demo (the demo picks a free port for its own MCP server).

## How the check works

The commands come from the README, so the docs and CI cannot drift. The check script runs every
fenced code block that follows a `<!-- quickstart -->` line, line by line, in order, from the
repository root of a fresh checkout on a fresh `ubuntu-latest` runner, with the oldest supported
Node (20) and nothing cached:

- blank and `#` lines are skipped, and so is a `git clone` line (the checkout is the clone);
- commands the script lists as long-running (servers) start in the background, as in their own
  terminal; the script waits for the line that says each is ready (120 s at most) and stops the
  whole process group at the end (SIGTERM, SIGKILL after 5 s);
- every other command must exit 0 within 10 minutes; a missing marker, a server that exits early or
  a missing ready line fails the job.

Then it checks the result the way the README describes it, using the repository's own MCP SDK
(`@modelcontextprotocol/client`, resolved from the workspace that depends on it).
`--list` prints the commands it would run. `QUICKSTART_SKIP=<regex>` skips matching commands for a
local run on a machine that is already set up (used for the local runs below, never in CI).

The runner part of the script is identical in all four products (Vibe Atlas, TripCanvas,
FounderKit, Baton); only the README-specific part at the top differs.

## Limits

- The `npx <package>` lines cannot run until the packages are on npm; the job runs the documented
  from-checkout path instead. When the package is published, move the marker to the npx block.
- Ubuntu only. macOS and Windows runners are not used while the repositories are private.
- The job installs from the network, as a new user would, so a registry outage fails it.
