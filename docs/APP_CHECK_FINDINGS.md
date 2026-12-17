# mcp-app-check on the portfolio's other Apps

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
