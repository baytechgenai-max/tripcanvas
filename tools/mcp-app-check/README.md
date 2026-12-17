# mcp-app-check

Check any **MCP App** server — a tool whose result renders as a UI inside the chat (Claude,
ChatGPT, VS Code and other MCP Apps hosts) — in any language or framework, without writing a test.

```bash
mcp-app-check --render -- node path/to/your/server.js      # a stdio server
mcp-app-check --render --url http://127.0.0.1:3001/mcp     # a Streamable HTTP server
```

It reads your tools and views, calls each tool that has a UI, and (with `--render`) loads the view
in the official `AppBridge` in headless Chrome. Every finding is PASS / WARN / FAIL with its fix:

- **Protocol:** a tool declares a UI; the view is served as `text/html;profile=mcp-app`, listed,
  self-contained (or declares its outside origins in `_meta.ui.csp`) and not huge; tools have
  descriptions and read-only / destructive hints; inputs have size limits; results carry text for
  the model and `structuredContent` for the view; an oversized field is refused fast.
- **View (`--render`):** it completes `ui/initialize`, draws the result, shows an error result
  instead of throwing, makes no request a host would block, and logs no console errors.

Options: `--call <tool>=<json>` / `--calls <file.json>` (arguments for tools), `--json`,
`--verbose`, `--strict` (warnings fail too). Exit status 0 = nothing failed, 1 = a check failed,
2 = bad usage or no connection. `--render` needs `playwright-core` and Google Chrome
(`APP_CHECK_CHANNEL=chromium` to use Playwright's Chromium instead).

Built from [TripCanvas](https://github.com/baytechgenai-max/tripcanvas), the reference MCP App
(`node tools/mcp-app-check/build.mjs`). MIT.
