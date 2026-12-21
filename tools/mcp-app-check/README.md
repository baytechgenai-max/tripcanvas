# mcp-app-check

Check any **MCP App** server — a tool whose result renders as a UI inside the chat (Claude,
ChatGPT, VS Code and other MCP Apps hosts) — in any language or framework, without writing a test.

```bash
mcp-app-check --render -- node path/to/your/server.js      # a stdio server
mcp-app-check --render --url http://127.0.0.1:3001/mcp     # a Streamable HTTP server
```

The package is **not on npm yet**. Without it, `npx` runs the same check straight from
[TripCanvas](https://github.com/baytechgenai-max/tripcanvas) on GitHub, pinned to a commit, with
no clone (Node.js 20 or newer, and `git` on the PATH):

```bash
npx -y github:baytechgenai-max/tripcanvas#d7211c6 --render -- node path/to/your/server.js
```

npm fetches that commit, runs `npm install` and `prepare` in a temporary copy (which bundles the
check's AppBridge host), and installs only the check (`scripts/app-check.mjs`,
`scripts/app-check/`, 0.8 MB) with its two dependencies, `@modelcontextprotocol/client` and
`playwright-core`: 36 MB in 15 packages. Measured on 2026-12-20 on a macOS dev machine, from an
empty npm cache and a local copy of the commit: about 8 s to install with npm 10.8.2 (Node 20),
71 MB into the npm cache; the same with npm 11.19.1 (Node 24). From GitHub, add the download of
the repository (about 8 MB compressed). Later runs reuse npx's cache. CI runs this path on every
commit (`npm run check:app:git`: the checkout's own commit through a `git+file://` URL, on Linux
with `--render`, and on macOS and Windows). Any later commit works the same way; `#main` works
too but is not pinned. npm 11 also reads a subfolder spec (`#<commit>::path:<folder>`), but npm 10
ignores the folder, so the check installs from the repository root, which works on both.

Or run it from a clone: `git clone --depth 1 https://github.com/baytechgenai-max/tripcanvas && cd tripcanvas && npm ci`,
then `node scripts/app-check.mjs` in place of `mcp-app-check` above; or use the GitHub Action
from that repository ([In GitHub Actions](#in-github-actions)).

It reads your tools and views, calls each tool that has a UI (except tools that declare
`destructiveHint: true`, see below), and (with `--render`) loads the view in the official
`AppBridge` in headless Chrome. Every finding is PASS / WARN / FAIL with its fix (SKIP when a
check did not apply):

- **Protocol:** a tool declares a UI; the view is served as `text/html;profile=mcp-app`, listed,
  self-contained (or declares its outside origins in `_meta.ui.csp`) and not huge; tools have
  descriptions and read-only / destructive hints; inputs have size limits; results carry text for
  the model and `structuredContent` for the view; an oversized field is refused fast. A tool that
  names its view only under the deprecated flat key `_meta["ui/resourceUri"]` (or under both keys
  with different values) gets a warning: ext-apps 2.2.0 keeps that key "for backward
  compatibility" and calls `_meta.ui.resourceUri` the preferred one (`McpUiAppToolConfig` in its
  `server/index.d.ts`, `RESOURCE_URI_META_KEY` in `constants.d.ts`), and a host that reads only
  the new key shows no view. Both keys with the same value, as `registerAppTool` writes them for
  older hosts, get no line (on the 20 official ext-apps 2.2.0 examples that run over stdio: none).
- **View (`--render`):** it completes `ui/initialize`, draws **each UI tool's** result (with its `--call`
  arguments or generated ones; every tool after the first in a fresh load of its view, about a
  second each), and warns when the view shows a successful result the way it shows one it cannot
  read: the check first hands it a made-up result in a shape no view knows, and the real result
  must not leave the view exactly as that did; the view throwing, or logging an error to the host,
  on a successful result warns too. It shows an error result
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
| `--calls <file.json>` | Arguments for several tools: `{ "<tool>": { ... } }`. An entry for a tool the server does not list is a warning (`calls-unknown-tool`) |
| `--allow-destructive` | Also call tools that declare `destructiveHint: true` with generated arguments (and probe them with oversized input) |
| `--format text\|json\|github\|junit\|sarif` | Output: plain text (default), JSON, GitHub workflow annotations, SARIF 2.1.0 for GitHub code scanning ([below](#sarif-for-github-code-scanning---format-sarif)), or JUnit XML (one `<testcase>` per finding: a failure is a `<failure>`, a skip `<skipped/>`, a warning passes with its text in `<system-out>` unless `--strict`) |
| `--json` | Same as `--format json` |
| `--output <file>` (`-o`) | Also write the report to a file, its format from the extension: `.sarif` / `.sarif.json`, `.xml` (JUnit), `.json`, `.md`, else `--format` |
| `--strict` | Warnings fail the run too |
| `--verbose` | Details for passing checks as well |
| `--connect-timeout <seconds>` | How long to wait for the server to answer `initialize` (default 30; after 5 s a line on stderr says it is still waiting) |
| `--watch [paths]` | Run again whenever the server's files or the view build change: by default the folder of the server entry (the first word of the command that is a file), else the comma-separated paths given (`--watch backend/dist,frontend/dist`; needed with `--url`). Each run starts the server afresh and stops it, with any process it started, before the next; `--render` keeps one headless browser for every run; each run ends with what changed since the last one (new problems, fixed ones, how many stayed). A burst of writes is one run (300 ms quiet). Ctrl+C stops everything. Text output only |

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

A destructive UI tool that is not called is also a `coverage` warning (below), so `--strict`
fails until you give it arguments or pass `--allow-destructive`.

## Which tools were called

The totals line ends with the tool coverage, in every format (text, the GitHub log's last line,
the step summary, a `coverage` property in JUnit, `coverage` in JSON):

```
15 passed, 1 warning(s), 0 failed, 11 skipped — 2 of 13 tools called, 11 not called (destructive: pass --allow-destructive or give them arguments in --calls)
22 passed, 0 warning(s), 0 failed — 2 of 4 tools called, 2 not called (without a view: the check calls only UI tools) (--strict: warnings fail)
```

A tool is *called* when the check sent it a `tools/call` (an error answer still counts). One that
was not has a reason: `destructive` (a UI tool with `destructiveHint: true`, no arguments given,
no `--allow-destructive`: a `coverage` warning, since a host would draw its result and the check
never did), `app-only` (`visibility: ["app"]`: only its view calls it; one that declares
entrypoints is opened with `{}` and counts as called) or `no-view` (the check calls only UI
tools). `app-only` and `no-view` tools are reported, not warned about: a host never draws their
result by itself, and warning would fail `--strict` for every App with a helper tool.

The arguments you give are checked against the server's tool list too: an entry for a tool the
server does not list is a `calls-unknown-tool` warning (`No tool named X; the server's tools are:
...`, naming the likely rename when only case, `-` or `_` differ), and an entry for a tool the
check does not call is a `calls-unused` skip that says why.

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
  "coverage": { "tools": 3, "called": 3, "notCalled": [], "text": "all 3 tools called" },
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
  `tool-call`, `text-fallback`, `structured-content`, `entrypoints`, `oversized-input`, `coverage`,
  `calls-unknown-tool`, `calls-unused`, and with
  `--render` `view-init`, `view-display-modes`, `view-render`, `error-result`, `view-network`,
  `view-errors`, `view-state`, `view-width`. Some ids repeat (once per view or tool); `display-modes`,
  `entrypoints`, `view-display-modes` and `view-state` appear only for an App that uses them.
- `options` also has `allowDestructive` (added 2026-12-19, within version 1).
- `coverage` (added 2026-12-21, within version 1): `tools` the server listed, `called` how many
  the check called, `notCalled` one `{ "tool", "reason", "view" }` per other tool (`reason` is
  `destructive`, `app-only` or `no-view`), and `text`, the words the totals line ends with.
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

## SARIF for GitHub code scanning: `--format sarif`

`--format sarif` (or `--output mcp-app-check.sarif`) writes the report as
[SARIF 2.1.0](https://docs.oasis-open.org/sarif/sarif/v2.1.0/sarif-v2.1.0.html), the format
GitHub code scanning reads ([SARIF support for code scanning](https://docs.github.com/en/code-security/code-scanning/integrating-with-code-scanning/sarif-support-for-code-scanning)),
so the findings appear in the repository's **Security** tab and in the pull request's code
scanning check, and in any SARIF viewer. The exit status is the same as in every other format.

- **Rules.** `tool.driver.rules` lists every check once (id as in `--json`, a name, a short and a
  full description, the fix as the rule's `help`, `defaultConfiguration.level`, tags, precision and
  `problem.severity`), the same list in every run.
- **Results.** One per finding that is not a PASS. A pass is a habit that holds, not a problem to
  track, so passes are not results (the run's `properties.summary` counts them). `level` is
  `error` for a FAIL, `warning` for a WARN, and `note` for a skip and for the `coverage` finding
  (tools the check never called: a gap in what was checked, not a defect). `--strict` changes the
  exit status, not the levels; each result keeps the checker's own level in
  `properties.checkLevel`. The message is the finding's title, detail and fix.
- **Location.** The check reads a running server, not source files, so a finding has no line of
  code. GitHub shows a result only when it has a location, and reads only its file path (relative
  to the repository root) and line, so every result points at line 1 of one stable file: the
  nearest `package.json` at or above the folder the check ran in, else the server's entry file,
  else a `package.json` at the root; the run's `properties.locationNote` says which. A logical
  location names the server. Alerts therefore sit on that file's first line: you see them in the
  Security tab and in the check's list of alerts, but not as inline annotations in the pull
  request diff, unless line 1 of that file is in the diff. For annotations on the run page use
  `--format github`; both together: `--format github --output mcp-app-check.sarif`.
- **Fingerprints.** `partialFingerprints.primaryLocationLineHash` (and `mcpAppCheckFinding/v1`) is
  a hash of the rule id and the finding's title with its measurements (sizes, durations) taken
  out, plus a counter for titles that repeat, so the same problem in two runs is one alert, a size
  that moves does not open a new one, and a problem in another tool or view is another alert.
  GitHub's upload action would otherwise compute the hash from line 1 of the file, which is the
  same for every result.
- When the check cannot run (exit 2), stdout has a valid SARIF log with no results and the reason
  as a `toolExecutionNotification`, and `--output` writes no file: do not upload a run that did not
  happen, it would close the alerts of the last good one.

`--output <file>` (`-o`) also writes the report to a file, its format from the extension:
`.sarif` or `.sarif.json` (SARIF), `.xml` (JUnit), `.json`, `.md` (a Markdown table), else
`--format`; the terminal keeps `--format` (with `--format sarif --output x.sarif` it shows the text
report).

Upload it with `github/codeql-action/upload-sarif`: set the action's `sarif` input and add one step
(the `v3` tag of `codeql-action`, resolved to its commit on 2026-12-21; pin a full SHA and update
it when you update the action):

```yaml
permissions:
  contents: read
  security-events: write      # upload-sarif needs it
steps:
  - uses: actions/checkout@v4
  - id: check
    uses: baytechgenai-max/tripcanvas/tools/mcp-app-check@<full commit sha>
    with:
      command: node dist/server.js
      sarif: mcp-app-check.sarif        # a file ending in .sarif, relative to working-directory
  - uses: github/codeql-action/upload-sarif@107d1bed955603d0450c957e04541fd3660ec063 # v3
    if: ${{ !cancelled() && hashFiles('mcp-app-check.sarif') != '' }}   # also when the check failed
    with:
      sarif_file: mcp-app-check.sarif
      category: mcp-app-check          # one category per server if you check several
```

Code scanning on a private repository needs GitHub Code Security; a pull request from a fork gets a
read-only token and cannot upload. The file is validated against the official SARIF 2.1.0 JSON
schema in the tests (`scripts/test/app-check-sarif.test.mjs`; the schema is kept outside the
repository, `~/.cache/vibe-r18/sarif-schema-2.1.0.json` or the file named by `SARIF_SCHEMA`, and
that one test is skipped without it); it has not been uploaded to GitHub from here (nothing in
this repository has been pushed for it).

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
scripts; about 140 packages, 5 to 20 s), then `node scripts/app-check.mjs --format github`
against your server's command or URL. Your server can be in any language: the action only needs
`node` and `npm` on the runner (GitHub's `ubuntu-latest` has Node.js 20 or newer without
`setup-node`) and, for `--render`, Google Chrome (`ubuntu-latest` has it too).

Pin it to a **full 40-character commit SHA**, not `@main` or a short hash: GitHub Actions only
accepts the full SHA as a commit reference, and a pinned SHA means the code that runs in your CI
only changes when you change it. The workflows below pin
`1a253a6d5568bc412a19c4fee950de9bbd676bc9`, the commit they were run against; a later one:
`git ls-remote https://github.com/baytechgenai-max/tripcanvas main`. The official `actions/checkout`, `actions/setup-node` and
`actions/setup-python` steps are left on the major tags these workflows were run with; move them to newer majors
(or pin them to SHAs too) the way you do for the rest of your CI.

A Node.js server (copy to `.github/workflows/mcp-app-check.yml`):

```yaml
# .github/workflows/mcp-app-check.yml
name: MCP App check
on: [push, pull_request]
jobs:
  check:
    runs-on: ubuntu-latest        # has Google Chrome, which render: 'true' uses
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: 22 }
      - run: npm ci && npm run build   # whatever builds your server and its view
      - uses: baytechgenai-max/tripcanvas/tools/mcp-app-check@1a253a6d5568bc412a19c4fee950de9bbd676bc9
        with:
          # The shell line that starts your server over stdio, run in working-directory.
          # (For a Streamable HTTP server, start it in an earlier step and give url instead,
          # e.g. url: http://127.0.0.1:3001/mcp. Exactly one of command / url.)
          command: node dist/server.js
          # 'true': warnings fail the job too (default 'false': only failures do).
          strict: 'true'
          # Load the view in the official AppBridge in headless Chrome (default 'true').
          # render: 'false'
          # A JSON file { "<tool>": { ...arguments } } for tools that need real input,
          # relative to working-directory.
          # calls: test/app-check.calls.json
          # More command-line options, space-separated (see Options above).
          # args: --verbose --connect-timeout 60
          # A SARIF file for GitHub code scanning (name ends in .sarif); upload it with
          # github/codeql-action/upload-sarif, see "SARIF for GitHub code scanning" above.
          # sarif: mcp-app-check.sarif
          # Where the command runs, for a server in a subfolder (default '.').
          # working-directory: packages/server
          # 'chromium' downloads Playwright's Chromium, for runners without Google Chrome.
          # browser: chromium
```

A Python server: `setup-python`, your dependencies, and the command that starts it. No
`setup-node` is needed (the runner's Node.js runs the check):

```yaml
# .github/workflows/mcp-app-check.yml
name: MCP App check
on: [push, pull_request]
jobs:
  check:
    runs-on: ubuntu-latest        # has Node.js for the check and Google Chrome for render
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-python@v5
        with: { python-version: '3.12' }
      - run: pip install -r requirements.txt   # e.g. mcp==2.4.0
      - uses: baytechgenai-max/tripcanvas/tools/mcp-app-check@1a253a6d5568bc412a19c4fee950de9bbd676bc9
        with:
          # Runs with setup-python's python first on the PATH. The view must already be one
          # built HTML file (commit it, or build it in an earlier step).
          command: python server.py
          strict: 'true'           # warnings fail the job too
          # calls: app-check.calls.json   # real arguments for tools that need them
          # args: --verbose               # more options; see Options above
```

Both were run from another repository on 2026-12-20, exactly as written above, with
[act](https://github.com/nektos/act) 0.2.99, which fetches `baytechgenai-max/tripcanvas` from
GitHub at that SHA as a runner does (by `git clone`; GitHub downloads an archive of the same
commit): a throwaway Node.js App (`@modelcontextprotocol/server` 2.4 with ext-apps 2.2.0, Node 22
and Node 20: 21 passed) and a throwaway Python App (the `mcp` 2.4.0 Python SDK's `Apps` extension,
Python 3.12: 19 passed), with `render` and `strict` on. act ran the job in a linux/arm64 container
with Chrome for Testing at Google Chrome's path, not on a GitHub-hosted runner.

### What a pull request shows

Each failure is an `::error` annotation and each warning a `::warning` (with `strict: 'true'`,
an `::error`, and the job fails). The annotations name no file or line (a finding is about the
running server, not a line of your code), so GitHub lists them in the **Annotations** box of the
workflow run's summary page and under the pull request's **Checks** tab, titled
"MCP App check: <finding>" with the detail and the fix; the full report is in the step's log
(a folded group), and a table of the warnings and failures is added to the run's summary page.
The same Python App with its tool's `readOnlyHint` and its input's `max_length` removed, under
`strict: 'true'` (act, 2026-12-20; the job failed with exit code 1):

```
::error title=MCP App check%3A 1 of 1 tool(s) say neither readOnlyHint nor destructiveHint::show_word%0AFix: Declare `annotations: { readOnlyHint: true }` ...
::error title=MCP App check%3A 1 input field(s) have no size limit::show_word.word: string without maxLength%0AFix: Bound every string and list in the input schema ...
```

and on the run's summary page:

> ### MCP App check: word-card 1.0.0 failed
>
> 16 passed, 2 warning(s), 0 failed, 1 skipped in 2.2 s (--strict: warnings fail).
>
> | Level | Finding | Detail | Fix |
> |---|---|---|---|
> | WARN | 1 of 1 tool(s) say neither readOnlyHint nor destructiveHint | show_word | Declare `annotations: { readOnlyHint: true }` ... |
> | WARN | 1 input field(s) have no size limit | show_word.word: string without maxLength | Bound every string and list in the input schema ... |

### Inputs

| Input | Default | What it does |
|---|---|---|
| `command` | | The shell line that starts your server over stdio (run with `bash -c "exec <command>"` in `working-directory`). Give this or `url`. |
| `url` | | A Streamable HTTP endpoint of a server you started in an earlier step. Give this or `command`. |
| `render` | `'true'` | Also load the view in the official `AppBridge` in headless Chrome (`--render`). |
| `strict` | `'false'` | Warnings fail the job too (`--strict`). |
| `calls` | | A JSON file of arguments per tool (`--calls`), relative to `working-directory`. |
| `sarif` | | A file to write the report to as SARIF 2.1.0 (a name ending in `.sarif` or `.sarif.json`), relative to `working-directory`; the annotations stay. Not written when the check could not run (exit 2). Upload it with `github/codeql-action/upload-sarif`, see above. |
| `args` | | More options, space-separated (`--verbose`, `--allow-destructive`, `--connect-timeout 60`, ...). |
| `working-directory` | `'.'` | Where `command` runs. |
| `browser` | `'chrome'` | `chrome` (the runner's Google Chrome) or `chromium` (downloads Playwright's Chromium first). |
| `package` | | Empty: the check from the action's own repository, as above. Or an npm install spec (see below). |

Inputs reach the shell only as environment variables, never pasted into a script.

`package` is optional and empty by default, which means the check from the action's own
repository as above. Set it to an npm install spec to use a packed package instead: a tarball you
built (`node tools/mcp-app-check/build.mjs && cd tools/mcp-app-check/dist && npm pack`, committed
to your repository, `package: ./mcp-app-check-0.2.0.tgz`), or, once the package is on npm, an
exact version (`mcp-app-check@0.2.0`). The action never installs `mcp-app-check` from npm unless
`package` names it: the npm name is not registered yet, and anyone could publish under it first.

In this repository, `npm run check:app:package` runs both steps of the action with bash, the way
a runner would, on TripCanvas with `--render --strict`: once with `package` set to the packed
tarball, and once with no package, from a copy of only the repository files that path needs
(`npm ci` for real). Its unit test also runs the no-package install step with a stub npm.
TripCanvas's CI runs the action on TripCanvas on every push, as a local path
(`uses: ./tools/mcp-app-check`, no package, `--render --strict`; first run 2026-12-20, CI run
50559378892: `npm ci` 1 s, 20 of 20 passed in 0.9 s).

Built from [TripCanvas](https://github.com/baytechgenai-max/tripcanvas), the reference MCP App
(`node tools/mcp-app-check/build.mjs`). MIT.
