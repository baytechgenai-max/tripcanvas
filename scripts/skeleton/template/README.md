# __TITLE__

An MCP App: a tool whose result renders as a small UI inside the AI chat, on the open
[MCP Apps](https://github.com/modelcontextprotocol/ext-apps) standard. Started from the TripCanvas
reference skeleton (`scripts/make-skeleton.mjs` in TripCanvas).

```bash
npm install
npm run build        # the view (one self-contained HTML file) and the server bundle
npm test             # the server through a real MCP client, in memory
npm run e2e          # the built view inside a real AppBridge host, in headless Chrome
npm run check:app    # the MCP App check: protocol, limits, the view in AppBridge (any server)
npm run check:app:watch  # the same again after every build (npm run build in another terminal), with what changed; Ctrl+C stops
npm start            # stdio, for desktop clients
npm run start:http   # Streamable HTTP on http://127.0.0.1:3001/mcp
```

| File | What it holds |
|---|---|
| `backend/src/server.ts` | the tool (`say_hello`), its input limits, and the `ui://__APP__/view.html` resource |
| `backend/src/index.ts` | stdio and stateless Streamable HTTP, with a Host header allow-list |
| `backend/test/server.test.ts` | text vs `structuredContent`, limits, the resource |
| `frontend/src/main.ts` | the view: host theme, result checking, calls back to the server, model context |
| `frontend/vite.config.ts` | builds the view into one HTML file (no network requests) |
| `scripts/e2e/host.ts` | a minimal MCP Apps host around the official `AppBridge` |
| `scripts/e2e-host.mjs` | the end-to-end test that drives it |
| `scripts/app-check.mjs`, `scripts/app-check/` | the MCP App check: point it at any MCP App server (`-- <command>` or `--url`) |

Replace `say_hello` with your own tool: keep its logic a pure function, keep the size limits in the
schema, return text for the model and `structuredContent` for the view, and grow the e2e test with it.
