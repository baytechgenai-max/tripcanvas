# mcp-app-check

Check any **MCP App** server — a tool whose result renders as a UI inside the chat (Claude,
ChatGPT, VS Code and other MCP Apps hosts) — in any language or framework, without writing a test.

```bash
mcp-app-check --render -- node path/to/your/server.js      # a stdio server
mcp-app-check --render --url http://127.0.0.1:3001/mcp     # a Streamable HTTP server
```

The package is **not on npm yet**. Without it, run the same check from a clone of
[TripCanvas](https://github.com/baytechgenai-max/tripcanvas) (Node.js 20 or newer):
`git clone --depth 1 https://github.com/baytechgenai-max/tripcanvas && cd tripcanvas && npm ci`,
then `node scripts/app-check.mjs` in place of `mcp-app-check` above; or use the GitHub Action
from that repository ([In GitHub Actions](#in-github-actions)).

It reads your tools and views, calls each tool that has a UI (except tools that declare
`destructiveHint: true`, see below), and (with `--render`) loads the view in the official
`AppBridge` in headless Chrome. Every finding is PASS / WARN / FAIL with its fix (SKIP when a
check did not apply):

- **Protocol:** a tool declares a UI; the view is served as `text/html;profile=mcp-app`, listed,
  self-contained (or declares its outside origins in `_meta.ui.csp`) and not huge; tools have
  descriptions and read-only / destructive hints; inputs have size limits; results carry text for
  the model and `structuredContent` for the view; an oversized field is refused fast.
- **View (`--render`):** it completes `ui/initialize`, draws the result, shows an error result
  instead of throwing, makes no request a host would block, and logs no console errors. Then it
  is loaded again in a phone-width frame (360 px) with the host context a phone host sends
  (`platform: "mobile"`, touch, the container's width) and must not be wider than its frame (a
  warning that names the element sticking out).
- **ext-apps 2.2.0 (2026-12-16), only where an App uses them** (an App that does not gets no
  line for them):
  - *entrypoints* (`_meta.ui.entrypoints` on a tool): a list of objects with a string `type`;
    `global` / `thread` (others are ignored by hosts: a warning); on a tool with a UI; no required
    input; and the tool answers `{}`, which is how a host opens it from its own UI;
  - *display modes* (`_meta.ui.availableDisplayModes` / `preferredDisplayMode` on the view
    resource): known modes (`inline`, `fullscreen`, `pip`), the preferred one listed; with
    `--render`, the view's deprecated `appCapabilities.availableDisplayModes` carries the same
    list, for hosts that do not read the resource yet;
  - *view state* (`--render`): the check's host offers `ui/set-view-state` (64 KiB). When the view
    saves state, it is loaded again with that state handed back, as after a reload, and must
    complete `ui/initialize` and take the same result again without an error.

`--render` needs `playwright-core` and Google Chrome (`APP_CHECK_CHANNEL=chromium` to use
Playwright's Chromium instead).

## Options

| Option | What it does |
|---|---|
| `--render` | Also load the view in the `AppBridge` in headless Chrome |
| `--call <tool>=<json>` | Arguments for one tool (repeatable); also how to test a destructive tool |
| `--calls <file.json>` | Arguments for several tools: `{ "<tool>": { ... } }` |
| `--allow-destructive` | Also call tools that declare `destructiveHint: true` with generated arguments (and probe them with oversized input) |
| `--format text\|json\|github` | Output: plain text (default), JSON, or GitHub workflow annotations |
| `--json` | Same as `--format json` |
| `--strict` | Warnings fail the run too |
| `--verbose` | Details for passing checks as well |
| `--connect-timeout <seconds>` | How long to wait for the server to answer `initialize` (default 30; after 5 s a line on stderr says it is still waiting) |

## Destructive tools are not called by default

The check calls your tools for real, against whatever data the server is connected to. A tool
that declares `annotations: { destructiveHint: true }` is therefore **not called** unless you ask:
it gets `SKIP <tool> not called: it declares destructiveHint: true`, with the way to test it, and
is not used for the oversized-input probe (or, if it declares entrypoints, called with `{}`).

- `--call <tool>=<json>` (or the same tool in `--calls`) calls it once with your arguments: point
  the server at test data first. It is still not probed with oversized input.
- `--allow-destructive` calls it with generated arguments and probes it like any other tool.
  Use it only against a throwaway server.

Only the explicit hint counts: a tool named `delete_all` without `destructiveHint: true` is
called (and the check warns when a tool declares neither `readOnlyHint` nor `destructiveHint`).

## Arguments for your tools

Tools without `--call` get arguments generated from their input schema, meant to be accepted by a
tool that validates its input:

- the schema author's own values first: `const`, `default`, `examples` (zod: `.meta({ examples: [...] })`),
  `example`, the first `enum` value, and an example named in the description
  (`"City name, for example Lisbon."`, `e.g.`, `such as`, `Example:`);
- `format`s: `date` and `date-time` (30 days ahead), `time`, `email`, `uri`, `uuid`, `hostname`,
  `ipv4`, `ipv6`, `duration`;
- strings inside `minLength` / `maxLength` and matching `pattern` (character classes, groups,
  alternation and quantifiers are followed; back-references are not);
- numbers inside `minimum` / `maximum` and the exclusive bounds, on a `multipleOf` step;
- nested objects (their required fields), lists (at least one item, `minItems`, distinct items
  for `uniqueItems`, tuples), `$ref` into `$defs` / `definitions`, `allOf`, `anyOf` / `oneOf`;
- a field's name as a last hint (`email`, `url`, `city`, `date`, `currency`, ...).

Only required fields are sent at first. If the tool refuses them (some tools need one of several
optional fields, "give an id or a name"), the check tries once more with every field filled,
unless the tool declares `destructiveHint: true`. When a tool still refuses, the warning says so:
give real arguments with `--call` or put an example in the schema.

## Output for scripts: `--json`

One JSON object on stdout. Its shape is versioned: `version` changes only when a field is removed
or changes meaning (new fields can be added within a version).

```json
{
  "version": 1,
  "checker": { "name": "mcp-app-check", "version": "0.2.0" },
  "target": { "command": "node", "args": ["dist/server.js"] },
  "server": { "name": "my-app", "version": "1.0.0" },
  "options": { "render": true, "strict": false },
  "summary": { "pass": 19, "warn": 1, "fail": 0, "skip": 0, "total": 20, "ok": true },
  "exitCode": 0,
  "seconds": 3.1,
  "findings": [
    { "id": "tool-annotations", "level": "warn", "title": "1 of 3 tool(s) say neither readOnlyHint nor destructiveHint", "detail": "show_map", "fix": "Declare `annotations: { readOnlyHint: true }` ..." }
  ]
}
```

- `target` is `{ "command", "args" }` for a stdio server or `{ "url" }`; `server` is what the
  server reported in `initialize`, or `null`.
- `level` is `pass`, `warn`, `fail` or `skip`; `total` counts pass + warn + fail; `ok` is
  `fail == 0`. `detail` and `fix` are always strings (empty when there is nothing to say).
- `id` names the check: `ui-tool`, `view-read`, `view-mime`, `view-listed`, `view-self-contained`,
  `display-modes`, `view-size`, `tool-description`, `tool-annotations`, `input-limits`,
  `tool-call`, `text-fallback`, `structured-content`, `entrypoints`, `oversized-input`, and with
  `--render` `view-init`, `view-display-modes`, `view-render`, `error-result`, `view-network`,
  `view-errors`, `view-state`, `view-width`. Some ids repeat (once per view or tool); `display-modes`,
  `entrypoints`, `view-display-modes` and `view-state` appear only for an App that uses them.
- `options` also has `allowDestructive` (added 2026-12-19, within version 1).
- When the check cannot run, the object is
  `{ "version": 1, "checker": {...}, "error": { "code": "usage" | "connect" | "browser" | "internal", "message": "..." }, "exitCode": 2 }`:
  `usage` bad options, `connect` the server could not be started or reached, `browser` `--render`
  could not start Chrome (or its own host page did not load within 60 s), `internal` anything
  else that stopped the check (for example the server answered `tools/list` with something that
  is not a list). Under `--json` stdout is always one JSON object, never empty, never a stack trace.

## Output for GitHub Actions: `--format github`

Each failure becomes an `::error` annotation and each warning a `::warning` (with `--strict`,
warnings are `::error` too, since they fail the run), titled with the finding and carrying the
detail and the fix. The full report follows in a folded group, then one summary line. Every
string a server controls (tool names, error texts, the view's console messages) is escaped in
the annotations, and in the folded report a line that would start a workflow command (`::...`
after leading spaces, or `##[`) is defused (`: :...`, `# #[`), so a server cannot add
annotations, mask values or stop command processing in your log. When
`GITHUB_STEP_SUMMARY` is set, a Markdown table of the warnings and failures is added to the job's
summary page.

```
::error title=MCP App check%3A The view threw on an error result::TypeError: Cannot destructure property 'templates' of 'd.structuredContent' as it is undefined.%0AFix: An error result has `isError: true`, text content and no structuredContent: check for it before reading the data.
::warning title=MCP App check%3A 1 of 1 tool(s) say neither readOnlyHint nor destructiveHint::get-scenario-data%0AFix: Declare `annotations: { readOnlyHint: true }` ...
```

## Exit status

| Code | Meaning |
|---|---|
| 0 | Nothing failed (warnings allowed, unless `--strict`) |
| 1 | A check failed, or with `--strict` a check warned |
| 2 | The check could not run: bad usage, the server could not be started or reached, no browser for `--render`, or an internal error |

When the server could not be started or reached, the message (and `error.message` under `--json`) says
why: the command was not found (`ENOENT`), or it started and exited before it answered, with its
exit code or signal, the last 20 lines of its stderr (100 with `--verbose`) and the command to run
on its own; for `--url`, connection refused, a timeout, or the HTTP status it answered.

A server that starts but never answers `initialize` gets a line on stderr after 5 s ("Still
waiting for the server to answer initialize (gives up after 30 s; ...)", never on stdout, so
`--json` stays one object) and the error at 30 s, which names the lines it wrote to stdout that
are not JSON-RPC (the commonest cause: logging to stdout; the MCP SDK skips such lines without a
word). `--connect-timeout <seconds>` changes the 30 s, for example for a first `npx -y` or `uvx`
run that downloads the package before it starts.

## In GitHub Actions

The action ([`action.yml`](action.yml), composite) runs from the TripCanvas repository, with no
npm package: GitHub downloads the repository at the commit you name, the action runs
`npm ci --ignore-scripts` in that copy (the versions in its `package-lock.json`, no install
scripts), then `node scripts/app-check.mjs --format github` against your server's command or
URL. Pin it to a full commit SHA, not `@main`, so the code that runs in your CI only changes when
you change the SHA. The latest one: `git ls-remote https://github.com/baytechgenai-max/tripcanvas main`.

```yaml
# .github/workflows/mcp-app-check.yml
name: MCP App check
on: [push, pull_request]
jobs:
  check:
    runs-on: ubuntu-latest        # has Google Chrome for --render
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: 22 }
      - run: npm ci && npm run build
      - uses: baytechgenai-max/tripcanvas/tools/mcp-app-check@<full commit sha>
        with:
          command: node dist/server.js           # or url: http://127.0.0.1:3001/mcp
          strict: 'true'                         # warnings fail the job too
          # calls: test/app-check.calls.json     # real arguments for tools that need them
```

Inputs: `command` or `url` (exactly one), `render` (default `true`), `strict` (default
`false`), `calls`, `args` (more options, e.g. `--verbose`, `--allow-destructive`),
`working-directory`, `browser` (`chrome`, the runner's Google Chrome, or `chromium` to download
Playwright's), and `package`. Inputs reach the shell only as environment variables.

`package` is optional and empty by default, which means the check from the action's own
repository as above. Set it to an npm install spec to use a packed package instead: a tarball you
built (`node tools/mcp-app-check/build.mjs && cd tools/mcp-app-check/dist && npm pack`, committed
to your repository, `package: ./mcp-app-check-0.2.0.tgz`), or, once the package is on npm, an
exact version (`mcp-app-check@0.2.0`). The action never installs `mcp-app-check` from npm unless
`package` names it: the npm name is not registered yet, and anyone could publish under it first.

In this repository, `npm run check:app:package` runs both steps of the action with bash, the way
a runner would, on TripCanvas with `--render --strict`: once with `package` set to the packed
tarball, and once with no package, from a copy of only the repository files that path needs
(`npm ci` for real). Its unit test also runs the no-package install step with a stub npm. The
TripCanvas's CI runs the action on TripCanvas on every push, as a local path
(`uses: ./tools/mcp-app-check`, no package, `--render --strict`; first run 2026-12-20, CI run
50559378892: `npm ci` 1 s, 20 of 20 passed in 0.9 s). The `<owner>/<repo>/<path>@<sha>` form
runs the same steps from the copy GitHub downloads; it has not been run from another repository yet.

Built from [TripCanvas](https://github.com/baytechgenai-max/tripcanvas), the reference MCP App
(`node tools/mcp-app-check/build.mjs`). MIT.
