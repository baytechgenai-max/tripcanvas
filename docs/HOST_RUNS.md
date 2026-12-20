# Host runs

Dated, factual runs of TripCanvas in MCP Apps hosts. So far these are **open-source hosts driven by a
robot** (a script with headless Chrome): they show that an independent host lists the tools, renders
the view, and passes the view's clicks back to the server. They say nothing yet about Claude, ChatGPT
or VS Code, where TripCanvas has not been run.

## 2026-12-21: DeepSeek Harness (dsh)

- **App:** branch `r13/dsh` from `main` at `19e4fc1`, `npm run build`, the stdio server `node backend/dist/index.js`.
- **Host:** DeepSeek Harness `@deepseek-ai/dsh` (`dsh web`) with the community host plugin
  `dsh-mcp-apps` 0.3.1. Core dsh has no MCP Apps view of its own; this plugin draws the view in
  the tool card.
- **Machine:** macOS, Node 24.22.0, pnpm 11.19.0, Chrome headless with a throwaway profile
  (playwright-core 1.65.2). No account, API key or model: a scripted stand-in on 127.0.0.1 plays
  the model (calls `plan_trip` with Lisbon and Porto, 5 days, May, then `explore_destinations` for
  October and food, from `scripts/app-check.calls.json`, then answers one fixed sentence).
- **How:** `npm run check:dsh` ([`scripts/dsh-check.mjs`](../scripts/dsh-check.mjs)) installs both
  dsh versions and the plugin into its own cache folder with a throwaway `HOME`, runs `dsh web`
  once per `allowAppToolCalls` mode, and clicks the "Budget" tier in the trip view (the view
  re-plans through `plan_trip`). 22 of 22 checks passed on each run.

| `allowAppToolCalls` | dsh 0.2.3-alpha.4 | dsh 0.3.0-rc.4 |
|---|---|---|
| install | `dsh plugin add dsh-mcp-apps@0.3.1` | refused (the plugin asks for dsh `^0.2.1-rc.5`) until `dsh plugin allow-version dsh-mcp-apps@0.3.1 --dsh-version 0.3.0-rc.4 --accept-risk` |
| `allow` | both tool cards draw the view (trip with map, tiers and days; explore list); the "Budget" click re-plans and the view shows Budget | same |
| `deny` (the default) | both views draw; the click is refused and the view says `Tool "plan_trip" is not permitted for this session` | same |
| `approve` | both views draw; a click while the model's turn runs asks "Allow once" and re-plans; a click after the turn ends is refused: `Cannot request approval while agent "…" is idle` | same |
| what the model reads | the text summaries only: 977 bytes (trip) and 1501 bytes (explore), the same in every mode | same |

Notes:

- The model is offered the four tools (`plan_trip`, `explore_destinations`, `get_destination`,
  `export_trip`); none is view-only, so nothing extra is sent to it.
- dsh-mcp-apps 0.3.1 offers the view `serverTools`, `serverResources` and `message` only. It has
  no handler for `ui/update-model-context`: after a re-plan in the view the model is not told (a
  second message in the `allow` run carried no trace of the change), so it still has the first
  plan's text. It offers no `downloadFile` either, so the view's export buttons will say the host
  cannot save files (read in the code, not clicked in this run; asking the model to export works).
- A long turn ends folded ("Completed in 40s", then "Called tools"); the views are inside.
- Since branch `r13/trip-refused` (same day) the view no longer shows the host's raw words for a
  refused call: under `deny` it says "The chat app did not let this view call TripCanvas, so
  nothing changed (Tool "plan_trip" is not permitted for this session). Ask in the chat instead,
  for example "re-plan with the Budget tier", or allow this app's tool calls in the chat app's
  settings (DeepSeek Harness: allowAppToolCalls: allow)." and the tier stays on Mid. Rerun with
  `npm run check:dsh -- --only deny`: 6 of 6 on both dsh versions, the check now also asserts this
  message. The same wording as FounderKit and Baton.
- So in dsh, set `allowAppToolCalls: allow` for TripCanvas: every tool is read-only and
  closed-world (no network, no writes), and `allow` is the only mode where the view's buttons keep
  working after the model's turn. With the default `deny` the itinerary, map and budget are all
  there; only the view's own re-plan buttons are refused.
- Not covered: a real model, dsh's `tui` and desktop profiles, Windows and Linux.

```yaml
# $HOME/.dsh/profiles/web/cordis.patch.yml, after `dsh plugin --profile web add dsh-mcp-apps@0.3.1`
- id: mcp-apps
  config:
    servers:
      tripcanvas:
        transport: stdio
        command: node
        args: ["/path/to/tripcanvas/backend/dist/index.js"]
        allowAppToolCalls: allow
```

## 2026-12-20

- **App:** `main` at `a7486e8`, built from a copy of the checkout (`npm run build`), MCP server over Streamable HTTP on 127.0.0.1.
- **Machine:** macOS, Node 24.22.0, Chrome headless with a throwaway profile (playwright-core 1.65.2). No account, API key or model.
- **Hosts:** MCP Inspector `@modelcontextprotocol/inspector@2.20.0` (CLI and web Apps tab, opened by its documented deep link);
  Open WebUI `open-webui==0.14.3` (a real chat UI; a scripted stand-in model on 127.0.0.1 calls the tool, so the chat and the host are real and the model is not);
  MCPJam CLI `@mcpjam/cli@7.5.0` `apps conformance` (server-side checks, no rendering).

| Host | Version | What was exercised | Result |
|---|---|---|---|
| MCP Inspector, CLI | 2.20.0 | `tools/list --app-info` | pass: 4 tools; `plan_trip` and `explore_destinations` open the view `ui://tripcanvas/view.html` |
| MCP Inspector, web | 2.20.0 | open `plan_trip` (Lisbon and Porto, 6 days) in the Apps tab | pass: app ready; map with the Lisbon and Porto pins and route, tiers, budget, day-by-day itinerary |
| Open WebUI | 0.14.3 | chat message; the model calls `plan_trip`; click "Budget" in the view and confirm the host's dialog | pass: the view renders under the assistant message (Mid, $1,764); the click re-plans through `plan_trip` (HTTP 200) and the view shows Budget, $949 |
| MCPJam CLI | 7.5.0 | `apps conformance` | pass: 6 of 6; `ui-tool-result-content-present` not applicable (`plan_trip` needs arguments and no fixture was given) |

Notes:

- Open WebUI names the tool `tripcanvas_plan_trip` and asks the user to confirm the view's re-plan
  call (one dialog per click). The dialog showed the call's arguments, nothing else.
- Not found: no app bug in this run.

![TripCanvas in Open WebUI 0.14.3 after the robot clicked Budget: the user message "Open the TripCanvas view, please.", the tool call tripcanvas_plan_trip, a map of Portugal with the Lisbon and Porto pins, the Budget tier selected at $949 for 6 days, the cost bar by stay, food, local transport, activities and between cities, and day 1 in Lisbon](screenshots/host-run-open-webui.png)

## Reproduce it from this repository

Everything below binds to 127.0.0.1 and needs no account, API key or model. Versions as in the run.
Node 24.22.0 was used (Inspector 2.20 and MCPJam CLI 7.x ask for Node ^24.22.1; npm only warned).

**1. Build and start the MCP server over HTTP** (terminal 1):

```sh
git clone --depth 1 https://github.com/baytechgenai-max/tripcanvas && cd tripcanvas
npm ci && npm run build
node backend/dist/index.js --http --port 3102
```

**2. MCP Inspector, CLI:** the tools and which of them open a view.

```sh
npx -y @modelcontextprotocol/inspector@2.20.0 --cli --transport http \
  --server-url http://127.0.0.1:3102/mcp --method tools/list --app-info
```

**3. MCP Inspector, web** (terminal 2), then open the app through the Inspector's documented deep link:

```sh
export TOKEN=$(openssl rand -hex 24)
HOST=127.0.0.1 CLIENT_PORT=6274 MCP_SANDBOX_PORT=6275 MCP_AUTO_OPEN_ENABLED=false \
  MCP_INSPECTOR_API_TOKEN=$TOKEN npx -y @modelcontextprotocol/inspector@2.20.0 --web
# in a third terminal: print the link and open it in a browser
node -e 'const t=process.env.TOKEN, a=Buffer.from(JSON.stringify({"destinations": ["Lisbon", "Porto"], "days": 6})).toString("base64url");
  console.log(`http://127.0.0.1:6274/?serverUrl=${encodeURIComponent("http://127.0.0.1:3102/mcp")}&transport=http&autoConnect=${t}&openApp=plan_trip&appArgs=${a}&autoOpen=${t}`)'
```

Or connect by hand (Streamable HTTP, `http://127.0.0.1:3102/mcp`), open the Apps tab and run `plan_trip`.

**4. MCPJam CLI, conformance:**

```sh
DO_NOT_TRACK=1 MCPJAM_TELEMETRY_DISABLED=1 npx -y @mcpjam/cli@7.5.0 apps conformance \
  --transport http --url http://127.0.0.1:3102/mcp --reporter json-summary
```

**5. Open WebUI with a stand-in model.** Save the stand-in below as `stand-in-model.mjs` outside the
clone, then (terminals 2 and 3; the first `uvx` run downloads about 1 GB into uv's cache):

```sh
TOOL=plan_trip ARGS='{"destinations":["Lisbon","Porto"],"days":6}' node stand-in-model.mjs

DATA_DIR="$(mktemp -d)" WEBUI_AUTH=False ENABLE_OLLAMA_API=False ENABLE_TOOL_SERVERS=True \
  CORS_ALLOW_ORIGIN=http://127.0.0.1:8191 WEBUI_SECRET_KEY=$(openssl rand -hex 32) \
  OPENAI_API_BASE_URL=http://127.0.0.1:9999/v1 OPENAI_API_KEY=unused \
  ANONYMIZED_TELEMETRY=false DO_NOT_TRACK=1 SCARF_NO_ANALYTICS=true OFFLINE_MODE=True HF_HUB_OFFLINE=1 \
  ENABLE_VERSION_UPDATE_CHECK=False RAG_EMBEDDING_MODEL_AUTO_UPDATE=False \
  TOOL_SERVER_CONNECTIONS='[{"url":"http://127.0.0.1:3102/mcp","path":"","type":"mcp","auth_type":"none","key":"","config":{"enable":true},"info":{"id":"tripcanvas","name":"tripcanvas","description":"TripCanvas"}}]' \
  uvx --python 3.12 --from open-webui==0.14.3 open-webui serve --host 127.0.0.1 --port 8191
```

Open `http://127.0.0.1:8191`, pick the model `stand-in`, switch on the `tripcanvas` tool server for the chat,
set function calling to native, and send any message. The robot did those last steps through Open
WebUI's own API instead of its menus: `POST /api/v1/models/create` with `id: "stand-in"`, `base_model_id: null`,
`meta.toolIds: ["server:mcp:tripcanvas"]` and `params.function_calling: "native"`. Open WebUI shows
the tool as `tripcanvas_plan_trip` and asks you to confirm every tool call the view makes.

<details><summary><code>stand-in-model.mjs</code> (no model, no key, no network)</summary>

```js
// A stand-in for a model (no model, no key, no network): an OpenAI-compatible API on 127.0.0.1:9999.
// It answers a new user message with one call to the tool named TOOL (ARGS as its arguments; hosts
// may prefix the name, e.g. "tripcanvas_plan_trip") and the tool's result with one sentence.
import http from 'node:http';
const TOOL = process.env.TOOL;
const ARGS = process.env.ARGS ?? '{}';
http
  .createServer((req, res) => {
    const json = (o) => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(o));
    if (req.url.endsWith('/models')) return json({ object: 'list', data: [{ id: 'stand-in', object: 'model', owned_by: 'local' }] });
    let raw = '';
    req.on('data', (d) => (raw += d));
    req.on('end', () => {
      const b = JSON.parse(raw || '{}');
      const msgs = b.messages ?? [];
      const answered = msgs.slice(msgs.map((m) => m.role).lastIndexOf('user')).some((m) => m.role === 'tool');
      const name = (b.tools ?? []).map((t) => t.function?.name).find((n) => n === TOOL || n?.endsWith(`_${TOOL}`));
      const call = !answered && name ? { id: 'call_1', type: 'function', function: { name, arguments: ARGS } } : null;
      const text = answered ? 'Here is the view.' : '{}'; // '{}' for the host's own title and tag requests
      const finish = call ? 'tool_calls' : 'stop';
      const body = (choice) => ({ id: 'stand-in', object: b.stream ? 'chat.completion.chunk' : 'chat.completion', model: b.model, choices: [{ index: 0, ...choice }] });
      if (!b.stream) return json(body({ message: { role: 'assistant', content: call ? null : text, ...(call && { tool_calls: [call] }) }, finish_reason: finish }));
      const chunk = (choice) => JSON.stringify(body(choice));
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.write(`data: ${chunk({ delta: { role: 'assistant', ...(call ? { tool_calls: [{ index: 0, ...call }] } : { content: text }) }, finish_reason: null })}\n\n`);
      res.write(`data: ${chunk({ delta: {}, finish_reason: finish })}\n\n`);
      res.end('data: [DONE]\n\n');
    });
  })
  .listen(9999, '127.0.0.1', () => console.log(`stand-in model on http://127.0.0.1:9999/v1, calls ${TOOL}`));
```

The robot's runs above used an equivalent scripted stand-in with one model id per app. This file
itself was run once on the same day with TripCanvas in Open WebUI 0.14.3: the view rendered and the
"Budget" click reached the server (`plan_trip`, HTTP 200).

</details>
