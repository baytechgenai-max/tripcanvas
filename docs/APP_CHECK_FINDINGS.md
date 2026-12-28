# mcp-app-check findings: official examples and the portfolio's Apps

## 2026-12-20: the view at phone width (`view-width`)

New with `--render`: the view is loaded again in a 360 px frame (a phone in portrait) with the
host context a phone host sends (`platform: "mobile"`, touch, no hover, `containerDimensions`;
MCP Apps' `McpUiHostContext`), draws the same result, and must not be wider than its frame. A
warning, naming the first element that sticks out.

Run on the 20 published official examples that start over stdio
(`@modelcontextprotocol/server-*` 2.2.0, arguments generated from the schema):

- **19 fit** in 360 px.
- **`transcript`**: `WARN The view is 376 px wide in a 360 px frame (phone width)`, detail
  `<div.controls-right> is 198 px wide and ends at 376 px`: its control row does not wrap.

TripCanvas fits (`npm run check:app`: 30 of 30 pass on 2026-12-28 after round 47, 4 of 24 tools called; 30 of 30 on 2026-12-26; 21 of 21 on 2026-12-20). A warning, not a failure: a host may scale
or scroll an inline frame, and 360 px is one phone width, not every host's.

## 2026-12-19 rerun (check 0.2.0: generated arguments, ext-apps 2.2.0 checks)

Run with the final code of branch `r4/check` (`scripts/app-check.mjs --render --json`, in a `/tmp`
copy), right after a machine restart (load average 28 to 36). The seconds are not benchmarks.
"Delta" compares with the 2026-12-17 runs below.

**Seven official ext-apps examples**: the published `@modelcontextprotocol/server-*` 2.2.0
packages, installed with `--ignore-scripts` in a temporary folder and started with
`dist/index.js --stdio`, arguments generated from each schema. Pass / warn / fail; each also has
1 skip (no input publishes a limit the oversized-input probe could test).

| Example | Pass | Warn | Fail | Findings | Delta since 12-17 |
|---|---|---|---|---|---|
| basic-vanillajs | 14 | 2 | 0 | no read-only hint; an error result is not shown | same |
| budget-allocator | 16 | 1 | 0 | an error result is not shown; its `thread` entrypoint passes (the tool answers `{}`) | +1 pass: the new entrypoints check |
| system-monitor | 16 | 1 | 0 | an error result is not shown; its `global` entrypoint passes | +1 pass: entrypoints |
| map | 13 | 4 | 0 | no hints on 2 tools; `label` and `query` unbounded; `show-map` returns no `structuredContent`; an error result is not shown. The view saves its state (149 bytes) and loads again from it without errors | +1 pass: the new view-state check |
| scenario-modeler | 14 | 1 | 1 | no read-only hint; **the view throws on an error result** (`TypeError: Cannot destructure property 'templates' of 'd.structuredContent' as it is undefined.`) | same |
| wiki-explorer | 13 | 3 | 0 | no read-only hint; no DOM change after the result (canvas graph); on an error result it logs `Tool result error: ...` and shows nothing | same |
| threejs | 12 | 4 | 0 | no hints on 2 tools; `code` unbounded; no DOM change (canvas); an error result is not shown | same counts; now with the final render rules (12-17 had only a first-version run) |

Across the seven: 5 of 7 give no read-only/destructive hint, 2 of 7 have unbounded inputs, 6 of 7
do not show an error result and 1 throws on it. (The 12-17 review's summary sentence said 6 and
3 of 7; its own table, and this rerun, give 5 and 2.) Of the ext-apps 2.2.0 features, two examples
declare entrypoints and one saves view state; all three pass. None declares display modes on its
resource. Every example's tools take no required input, so the new argument generator changes
none of these results.

**The portfolio's Apps** (each built from a `git archive` of its local `main` in `/tmp`, run over
stdio with throwaway data, `--render --strict`):

| App | Commit | Pass | Warn | Fail | Notes |
|---|---|---|---|---|---|
| TripCanvas | this branch | 20 | 0 | 0 | `npm run check:app`. Also 20/0/0 **without** `--calls` now: the generated `plan_trip` arguments are `{"destinations":["Tokyo"]}`, from "names such as Tokyo" in the field's description. The 12-17 check gave 17/1/0 that way (`{"destinations":["test"]}` was refused) |
| Baton | `7af6fa3` | 17 | 0 | 0 | the 12-17 fixes hold; the oversized `q` (501 characters) is refused in 1 ms with 172 bytes back |
| Vibe Atlas | `26c74e9` | 20 | 0 | 0 | was 17/2/0 at `111a72e`: its 8 unbounded inputs and the error result are fixed |
| FounderKit | `2a55d33` | 41 | 0 | 0 | (2026-12-19 QA4 note: since the destructive-tool fix the checker skips `remove_investor` unless asked, so these 41/0/0 and 38/1/0 now need `--allow-destructive`; without it FounderKit `a1fd73d` gives 16 pass, 9 skipped) with `--calls` for the investor tools, as on 12-17. On generated arguments alone 38/1/0: `remove_investor` refuses `{}` ("Pass an investor id or name."), and the check does not retry it with every field because it declares `destructiveHint: true` (by design) |

Commands: as below (Baton: a hub on a free port and `baton init`, then `code/dist/mcp.js`; Atlas:
`--stdio --root` a copy of this repository's `scripts/`; FounderKit: `FOUNDERKIT_HOME` a temporary
folder). Vibe Atlas needed `esbuild` linked into its copy for its Node build (`build:node`), since
its `node_modules` are bun's.

## 2026-12-17: the portfolio's other Apps

`mcp-app-check` (this repository's `scripts/app-check.mjs`, the same code as the
`tools/mcp-app-check` package) run on the three other MCP Apps built alongside TripCanvas, on
2026-12-17. Each was built from a copy of its local `main` (Baton: its `hexagon3/resume-identity`
branch, before and after the fixes) in a temporary folder and started over stdio with throwaway
data, so nothing the check called touched a real workspace. All runs used `--render` (the view in
the official `AppBridge` in headless Chrome). The machine's load average was 70 to 160, so the
connect and draw times below are not benchmarks.

| App | Commit checked | Pass | Warn | Fail | What it found |
|---|---|---|---|---|---|
| **Baton** (before) | `eb55740` | 13 | 3 | 0 | 27 inputs with no size limit (every string in `baton_publish`, `baton_fetch`, `baton_list`, ...); `baton_publish`, `baton_ack` and `baton_share` say neither `readOnlyHint` nor `destructiveHint`; the gallery view does not show an error result (it ignored `isError` and kept the old list as if current). 1 skip: the oversized-input probe needs a limit to probe |
| **Baton** (after) | `0c76b29` | 17 | 0 | 0 | All of the above fixed on Baton's branch, `--strict` clean: every input bounded (the oversized probe now refuses a 501-character `q` in 2 ms with 172 bytes back), hints on every tool, the view shows the error with Retry |
| **Vibe Atlas** | `111a72e` (`main`) | 17 | 2 | 0 | 8 inputs with no size limit: `show_atlas.path`, `show_atlas.focus`, `highlight_files.files[].path`, `highlight_files.files[].note`, `highlight_files.path`, `get_hotspots.path`, `session_recap.path`, `session_recap.session`; the view does not show an error result. 1 skip (no bounded string to probe) |
| **FounderKit** | `a601eaa` (`main`) | 41 | 0 | 0 | Clean with `--strict`, given real arguments for two tools (`upsert_investor` and then `remove_investor` on the same name). With arguments generated from the schema alone it reports one warning, `remove_investor` returning an error for `{}` ("Pass an investor id or name."), which is the check lacking input, not a defect |
| TripCanvas (for reference) | this branch | 20 | 0 | 0 | `npm run check:app`, `--strict` |

How each was run:

```bash
# Baton: a throwaway hub and space, then the stdio server with that config
node backend/dist/cli.js --port 18787 --data /tmp/x/hub &
BATON_CONFIG=/tmp/x/config.json node code/dist/cli.js init 'check space' --hub http://127.0.0.1:18787 --user checker
BATON_CONFIG=/tmp/x/config.json node scripts/app-check.mjs --render --strict -- node <baton>/code/dist/mcp.js

# Vibe Atlas: map a folder (here a TripCanvas copy)
node scripts/app-check.mjs --render -- node <atlas>/backend/dist/index.js --stdio --root <some folder>

# FounderKit: a throwaway workspace
FOUNDERKIT_HOME=/tmp/x/fk node scripts/app-check.mjs --render --strict \
  --calls calls.json -- node <founderkit>/backend/dist/index.js
# calls.json: {"upsert_investor":{"name":"Check Ventures"},"remove_investor":{"name":"Check Ventures"}}
```

The Vibe Atlas findings are recorded here only; that repository is being changed by another
agent at the same time, so it was not edited from here. Baton's fixes and their tests are in
Baton's `key_decisions/` and `logs/` for 2026-12-17.
