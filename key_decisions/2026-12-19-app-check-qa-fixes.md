# 2026-12-19 — QA fixes: destructive tools, the Action's package, failure paths

Context: an independent QA pass on the round-4 work (portfolio `docs/plan/qa1-2026-12-19.md`,
bugs B-3, B-4, B-5, B-8, claims C-2, C-5; and `qa2-2026-12-19.md` section 2 for the comparison
table). The same record is in the standalone `mcp-app-check` repository
(`key_decisions/2026-12-19-qa-fixes.md`); TripCanvas still carries the check in `scripts/app-check/`
and builds the package from `tools/mcp-app-check/`.

## 1. Destructive tools are not called by default (B-3)

**Decision:** a tool with `annotations.destructiveHint: true` is not called with generated
arguments, not probed with oversized input, and not called with `{}` for its entrypoints. It gets
`SKIP <tool> not called: it declares destructiveHint: true` with the way to test it.
`--call` / `--calls` still run it (once, with the given arguments, no oversized probe);
`--allow-destructive` opts in to generated arguments and the probe.

**Why:** the check calls tools for real, against whatever data the server is connected to. QA
showed a `delete_all_trips` tool being run with `{}` and reported as PASS. A checker must not
delete a developer's data with made-up input; the hint is exactly what the protocol gives tools
to say "ask first". MCPJam does the same in spirit (`apps conformance` calls only tools named
with `--fixture-tool`).

**Only the explicit hint counts.** Guessing from names (`delete_*`) would skip honest tools and
miss others; the check already warns when a tool declares neither hint.

**Cost:** an App whose only UI tool is destructive gets no tool-call or render coverage until
the developer passes `--call` with test data. The SKIP says so.

## 2. The Action has no default package while the name is unregistered (B-8)

**Options:** (a) keep `mcp-app-check@^0.2.0`; (b) default to the exact `mcp-app-check@0.2.0` and
print a warning; (c) require an explicit `package` input, no default.

**Decision:** (c). The install step stops with `::error` when `package` is empty.

**Why not (b):** an exact version does not help while the name is free. Whoever registers
`mcp-app-check` first can publish a `0.2.0` of their own, and every workflow that relies on the
default would install and run it with the job's token in reach. A warning in a CI log is not read
in time. Requiring the input costs one line in the workflow and cannot run a stranger's code.

**After the owner publishes:** set the default to the exact published version
(`mcp-app-check@0.2.0`, never a range) in the same commit as the `v0.2.0` tag; keep the test in
`scripts/test/app-check-package.test.mjs` in step.

**Owner step:** reserve the npm name (publish 0.2.0) before `action.yml` is shared anywhere public
(also in STATUS "Known gaps" and in the standalone repository's "To launch" list).

## 3. When the check cannot run, it says so in the documented shape (B-5)

`usage`, `connect`, and now `browser` (`--render` could not start Chrome, or the check's own host
page did not load within 60 s) and `internal` (anything else that stopped the check): exit 2,
the `--json` error object, `::error` in github format. A crash after the view connected is a
`view-render` FAIL finding instead. New error codes are additions within `--json` version 1.
