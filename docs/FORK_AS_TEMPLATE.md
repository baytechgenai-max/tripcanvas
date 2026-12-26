# Fork TripCanvas into your own MCP App

TripCanvas is a travel planner, but most of what makes it work is not about travel: the split
between the server and the view, the single-file `ui://` resource, text plus `structuredContent`,
host theming, accessibility, input limits, and a test that runs the built view inside a real MCP
Apps host. This page shows how to keep all of that and drop the travel part.

There are two ways to start.

| | Start from the skeleton | Fork the whole repo and cut it down |
|---|---|---|
| You get | a minimal "hello" App: one tool, one view, tests, the AppBridge e2e | everything, including three switchable layouts, the layout/a11y/snapshot checks and the browser demos |
| Effort | minutes | an afternoon of deleting |
| Best when | your UI is small or very different from a trip planner | your UI has several layouts, heavy keyboard use or a canvas, and you want those checks too |

## 1. Start from the skeleton (recommended)

One command, no clone (Node.js 20 or newer; `npx` installs this repository from git, pinned to a
commit, and runs its `create`):

```bash
npx -y github:baytechgenai-max/tripcanvas#d7211c6 create my-app   # --name my-app --title "My App" are optional
cd my-app
npm install
npm run build && npm test && npm run e2e && npm run check:app
```

Or from a clone:

```bash
git clone https://github.com/baytechgenai-max/tripcanvas && cd tripcanvas && npm install
npm run skeleton -- ../my-app --name my-app --title "My App"
```

Both run `scripts/make-skeleton.mjs`, which writes:

| File | What it holds |
|---|---|
| `backend/src/server.ts` | `say_hello`, a tool with a UI: a pure function for the logic, a size limit in the schema, text for the model and `structuredContent` for the view, read-only annotations, and the `ui://my-app/view.html` resource |
| `backend/src/index.ts` | stdio for desktop clients, and stateless Streamable HTTP with a Host header allow-list and `GET`/`DELETE /mcp` answered 405 |
| `backend/test/server.test.ts` | the server through a real MCP client over the in-memory transport: tool listing, both halves of the result, the limit, the resource's MIME type |
| `frontend/src/main.ts`, `style.css` | the view: text nodes only, a check on every result before it is drawn, host theme / colours / fonts, a call back to the server through the host, a model-context update |
| `frontend/vite.config.ts` | one self-contained HTML file, no module-preload polyfill (so no `fetch`) |
| `scripts/e2e/host.ts` | TripCanvas's own test host around the official `AppBridge`, copied as is |
| `scripts/e2e-host.mjs` | the e2e: a tool result renders with the host's theme, the view calls the server and updates the model's context, an error and a malformed result are shown as text, no outside requests, no console errors |
| `scripts/free-port.mjs` | starts the built server on a port the OS picks, so parallel runs never collide |
| `scripts/app-check.mjs`, `scripts/app-check/` | the MCP App check (`npm run check:app`): protocol, input limits, text plus `structuredContent`, oversized input, and the view in `AppBridge`; the same script works on any MCP App server ([README](../README.md#check-your-mcp-app-in-one-command)) |

The dependency versions are the ones TripCanvas is tested with, read from its `package.json` files
when the skeleton is written. The skeleton keeps TripCanvas's MIT licence notice; add your own
copyright line above it.

**How we know the skeleton works:** `npm run skeleton:check` in TripCanvas writes the skeleton to a
temporary folder, checks that no travel code came along, and runs the skeleton's own typecheck,
build, tests, e2e and `check:app` there (the check must pass with no warnings). `npm test` also covers the generator without building it.
`npm run check:create` runs the no-clone path itself: `npx` installs the checked-out commit from
git (a `git+file` URL, short hash, empty npm cache), runs `create my-app` outside the repository,
then `npm install`, build, tests and `check:app` in the new App, from the npm registry. CI runs it
on Linux on Node 20 and 22.

Then replace `say_hello` with your tool. Keep these rules; they are what the tests protect:

1. **The logic is a pure function.** Test it directly, then test the server through
   `InMemoryTransport` (no ports, no processes).
2. **Every string and list in the input schema has a limit** (`.max(...)`). Hosts and models see it
   in the schema, and an oversized call is refused at validation with the field and the limit named.
   TripCanvas's limits and why: [key_decisions/2026-12-12-optimize-calls.md](../key_decisions/2026-12-12-optimize-calls.md).
3. **Two halves per result.** `content` is a readable summary (a host without MCP Apps shows only
   this, and it is what the model reasons over); `structuredContent` is the data the view draws.
   Keep the text short and complete; keep the view's data out of it.
4. **The view treats results as input.** Check the shape before drawing
   (TripCanvas: [`frontend/src/ui/model.ts`](../frontend/src/ui/model.ts)); set text with
   `textContent`, never `innerHTML`.
5. **The view tells the model what the user did** with `updateModelContext`, so the chat stays in
   step with the UI.
6. **Use the host's theme.** Apply `theme`, `styles.variables` and fonts from the host context, and
   follow `onhostcontextchanged`. Read colours as `var(--color-text-primary, <your fallback>)`.
7. **No network requests from the view.** Everything is inlined at build time; the e2e fails on
   any request that does not go to the test host.

## 2. Fork the whole repo and cut it down

Do this when you want the layouts, the layout/accessibility/snapshot checks or the browser demos.

### Rename

| What | Where |
|---|---|
| Package names `tripcanvas`, `tripcanvas-mcp`, `tripcanvas-view`, the `bin` name | `package.json`, `backend/package.json`, `frontend/package.json` (then `npm install` to refresh `package-lock.json`) |
| The resource URI `ui://tripcanvas/view.html` and the server name | `VIEW_URI` and `new McpServer(...)` in `backend/src/server.ts` |
| The App name and the standalone hook `window.tripcanvas` | `frontend/src/main.ts`; the preview and check scripts call `window.tripcanvas.render` |
| Environment variables `TRIPCANVAS_DATA_DIR`, `TRIPCANVAS_PHRASES_FILE`, `TRIPCANVAS_VIEW_HTML`, `TRIPCANVAS_ALLOWED_HOSTS`, `TRIPCANVAS_E2E_VIEW` | `backend/src/data.ts`, `backend/src/index.ts`, `scripts/e2e-host.mjs`, `infra/docker/` |
| Layout settings `tripcanvas-ui-theme`, `tripcanvas-ui-narrow` (meta tags and window hooks) | `frontend/src/ui/config.ts` and its test |
| The test host's name `tripcanvas-test-host` | `scripts/e2e/host.ts` |
| Titles and copy | `frontend/index.html`, `scripts/web-demo/page.mjs`, `README.md` |
| Copyright | `LICENSE`: add your line, keep "TripCanvas contributors" |

`git grep -il tripcanvas` lists every file left to look at.

### Delete (the travel domain)

| What | Files |
|---|---|
| The planning engine and its tests | `backend/src/engine/`, `backend/src/types.ts`, every test in `backend/test/` except `limits.test.ts` as a pattern |
| The dataset | `data/`, `backend/src/data.ts` (or keep its loader: it finds data from source, from the bundle and from the npm package), the data copy in `scripts/build-backend.mjs` |
| The globe | `frontend/src/globe.ts`, `globe-pins.ts`, `topo-pack.ts`, the `packLand` plugin in `frontend/vite.config.ts`, and the `d3-geo`, `topojson-client`, `world-atlas` dependencies |
| Trip-specific view code | `frontend/src/ui/legs.ts`, the body of each layout in `frontend/src/themes/`, `frontend/test/legs.test.mjs`, `explore.test.mjs`, `globe-pins.test.mjs`, `long-stay.test.mjs`, `topo-pack.test.mjs` |
| Dataset scripts | `scripts/validate-data.mjs`, `verification-status.mjs`, `dataset-report.mjs`, `bench.mjs`, and their `npm` scripts |
| Travel docs | `docs/EXAMPLES.md` (keep `scripts/check-examples.mjs` if you want documented output checked against the server), `data/SCHEMA.md`, the travel parts of `docs/ARCHITECTURE.md` |

### Keep (the harness)

| What | Why |
|---|---|
| `scripts/e2e/host.ts`, `scripts/free-port.mjs` | the AppBridge host and safe ports; the e2e, both demos and the skeleton use them |
| `scripts/e2e-host.mjs` | rewrite its steps for your tool; keep the shape: start the built server, load the built view behind `AppBridge`, assert on the view, fail on any outside request or console error |
| `scripts/app-check.mjs`, `scripts/app-check/`, `scripts/app-check.calls.json` | `npm run check:app`: the general MCP App check; change the calls file to your tools' arguments |
| `scripts/smoke.mjs` | real MCP over stdio and HTTP against the built server, including the Host header guard and malformed bodies |
| `frontend/src/ui/` (`types.ts`, `config.ts`, `registry.ts`, `focus.ts`, `dom.ts`, `model.ts`) | the theme seam, focus kept across re-renders, radio-group switches, the result gate; see [docs/UI.md](UI.md) |
| `frontend/test/tokens.test.mjs`, `css-scope.test.mjs`, `focus.test.mjs`, `segmented.test.mjs`, `ui-config.test.mjs` | colour contrast of the tokens, per-layout CSS isolation, focus and keyboard rules |
| `scripts/preview.mjs`, `layout-check.mjs`, `a11y-check.mjs`, `ui-snapshot.mjs` | overflow from 320 to 1100 px, axe-core, render equivalence; point their fixtures at your tool's results |
| `scripts/demo.mjs`, `scripts/web-demo/`, `scripts/build-web-demo.mjs`, `scripts/web-demo-check.mjs` | the browser demos (below) |
| `infra/` | Dockerfile and the CI workflow (this repository runs it from `.github/workflows/ci.yml`; a fork copies `infra/github/workflows/ci.yml` there) |

After each round of deleting, run `npm run typecheck && npm run build && npm test && npm run e2e && npm run check:app`.

## 3. A browser demo with no server

If your server's logic does not need Node at run time, the whole App can run in a static web page,
which is how the [TripCanvas demo](https://tripcanvas-30u.pages.dev) works:

- [`scripts/web-demo/in-page-server.ts`](../scripts/web-demo/in-page-server.ts) creates the real
  `McpServer` and an MCP `Client` in the page, linked by `InMemoryTransport.createLinkedPair()`, and
  hands the client's `callTool` to the test host as `window.HOST_CALL`.
- [`scripts/build-web-demo.mjs`](../scripts/build-web-demo.mjs) bundles it with esbuild, swapping
  the file-reading module (`backend/src/data.ts`) for one with the data bundled in
  ([`scripts/web-demo/data.ts`](../scripts/web-demo/data.ts)) and `node:fs` for a stub. Nothing
  else changes: same tools, same schemas, same engine.
- It writes a `_headers` file whose Content-Security-Policy has `connect-src 'none'`, so the
  "no network requests" promise is enforced by the browser on the hosted copy.
- [`scripts/web-demo/leaks.mjs`](../scripts/web-demo/leaks.mjs) refuses to publish local paths,
  keys, tokens, e-mail addresses, source maps or the build machine's user name, and
  [`scripts/web-demo-check.mjs`](../scripts/web-demo-check.mjs) serves the folder with its own
  headers and drives it in headless Chrome (`--url` runs the same checks on the deployed copy).

```bash
npm run build && npm run web:build && npm run web:check
```

## What the skeleton leaves out

Layouts, the layout/accessibility/snapshot checks, the browser demos, Docker and CI are not in the
skeleton, to keep it small. Each lives in one or two files in TripCanvas (tables above); copy them
when you need them. The skeleton's view is 232 kB, almost all of it the protocol code that
`@modelcontextprotocol/ext-apps` brings; TripCanvas trims about 7 kB of that with the
`treeshake.moduleSideEffects` setting in its `frontend/vite.config.ts`.
