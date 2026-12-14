# 2026-12-15 — TripCanvas as the reference MCP App (agent `trip-ref`, branch `launch/reference`)

Decision D6 (portfolio launch strategy, 2026-12-12): present TripCanvas on GitHub as "the
reference MCP App". Three pieces, no change to the server, the engine or the view.

## What shipped

1. **README: "The reference MCP App" section** near the top: a table of the patterns it shows,
   each with the files to read (view/server split, single-file `ui://` resource, text vs
   `structuredContent`, results treated as input, host theming, accessibility, offline data, input
   limits, testing in a real `AppBridge` host, running with no server). Links to the live demo and
   to the hosted MCP endpoint from `host-kit` (`tripcanvas-mcp.baytech-genai.workers.dev/mcp`,
   checked: `tools/list` answers, `/health` 200). The data claims stay as they were: 66 cities,
   888 sights, 485 checked, train times are estimates. The stale size line (347 kB / 67 kB) now
   says 351 kB (103 kB gzip) / 70 kB, as built.
2. **`docs/FORK_AS_TEMPLATE.md`** and **`scripts/make-skeleton.mjs`**. The guide: start from the
   skeleton, or fork the repo and cut it down (what to rename, what to delete, what to keep), plus
   how the browser demo runs a server in the page. The script writes a "hello" App (one tool,
   `say_hello`, with a UI) from `scripts/skeleton/template/` and copies this repo's
   `scripts/e2e/host.ts` and `scripts/free-port.mjs`. `npm run skeleton:check` writes it to a temp
   folder (borrowing this repo's `node_modules` through a symlink, no network) and runs the
   skeleton's own typecheck, build, 5 MCP tests and AppBridge e2e in headless Chrome: about 15 s.
   `scripts/test/skeleton.test.mjs` (in `npm test`) covers the generator without building.
3. **Static web demo, live at <https://tripcanvas-30u.pages.dev>.** `npm run web:build` writes
   `.web-demo/`: the demo page, `host.js` (the AppBridge host + the real MCP server and the dataset,
   linked by the SDK's `InMemoryTransport`), `view.html` (the built view byte for byte) and
   `_headers` (CSP with `connect-src 'none'`). `npm run web:check` scans it for leaks and runs it
   in headless Chrome under its own headers; `--url` runs the same against the deployed copy.
   The demo page is shared with `npm run demo` (`scripts/web-demo/page.mjs`), and gained a
   "What the model sees" panel (the result's text, sizes of text and `structuredContent`, and the
   view's last `updateModelContext`).

Leak test: `scripts/web-demo/leaks.mjs` refuses absolute macOS / Linux / Windows / temp paths,
`file:///` paths, private keys, OpenAI/Anthropic, Stripe, GitHub, AWS, Google and Slack keys,
Cloudflare token assignments, e-mail addresses, source maps, `.env`, `.git`, and the build machine's
home directory, user name and git identity (read at scan time, never written into the repo).
`scripts/test/leaks.test.mjs` plants one of each and checks every one is reported.
First run found one false positive: the view builds `file:///${name}` download URIs; the rule now
needs a path after `file:///`.

## Deploy

- `deploy_pages.sh` could not create the project at first: wrangler 4.173 delegates
  `pages project create` to Workers and fails ("Missing entry-point"). Reported to the lead, who
  pinned wrangler 4.33.2 in the script. Then: project `tripcanvas` created, domain
  `tripcanvas-30u.pages.dev` (`tripcanvas.pages.dev` belongs to someone else).
- Cloudflare Pages answers `/view.html` with a 308 to `/view`; the check now accepts either.
- Live, by curl: `/` 200, `<title>TripCanvas demo: the reference MCP App, in your browser</title>`,
  CSP / nosniff / no-referrer headers present; `/host.js` 200 (1 235 332 bytes); `/robots.txt` 200.
- Live, in headless Chrome (`npm run web:check -- --url https://tripcanvas-30u.pages.dev`): 4 tools
  listed by the in-page server; starter trip "8 days: Tokyo → Kyoto → Osaka"; Luxury in the view
  re-plans ($2,805 → $8,167) and updates the model context; presets Rail (13 days Madrid → Paris →
  Rome), October (12 days Lisbon → Barcelona → Rome), Japan; Explore 8 cards; typed "Lisbn, Porto"
  → "5 days in Lisbon & Porto"; a 201-character name refused with "destinations.0: at most 200
  characters"; axe-core on the page, light and dark, no violations; no outside requests, no CSP
  violations, no page errors.
- Screenshots looked at: desktop light, full page, phone (390 px) dark. Fixes from them: the
  "What the model sees" panel moved above the view (it was below a 3 000 px iframe); the page's
  accent and secondary text darkened for contrast (white on the old `#e8590c` was 3.5:1); dark
  buttons use dark ink.

## Sizes

`host.js` 1 206 kB, 304 kB gzipped (SDK client + server + zod ~140 kB of it, dataset ~95 kB);
`view.html` 343 kB, 100 kB gzipped; `index.html` 3.5 kB gzipped. Budgets in the check: 360 / 115 / 6 kB.
Skeleton view: 232 kB (almost all protocol code from ext-apps).

## Gate (load average 118–163 during the run)

| Step | Result |
|---|---|
| typecheck, build | green; view 350.9 kB (103.3 kB gzip), server 70.5 kB |
| `npm test` | engine 87/87 (86 + the old probe file), view 98/98, scripts 5/5 (new). One run under load 160 failed `hostile.test.ts`'s 300 ms budget (424–464 ms), the known wall-clock gap; 3 of 3 green at load 118, and the stashed tree failed the same way under the same load |
| smoke, examples | SMOKE OK, EXAMPLES OK |
| e2e | E2E OK, 22 s (includes `npm run demo` with the shared page) |
| layout, a11y | 128 overflow + 4 auto-pick cases; A11Y OK |
| `ui-snapshot compare` | DIFF in 36 of 36: every layout picker `<select>` is drawn 4 px narrower (90 → 86 px), same Chrome 159.0.8154.59. Not this branch: `frontend/` is unchanged since the import and `frontend/dist/index.html` is byte-identical (`cmp`) to the main checkout's build. The record (gitignored, copied from the main checkout) needs re-saving on this machine; left for the owner/lead |
| web:build, web:check | local and live green (above) |
| skeleton:check | SKELETON OK: 18 files, no travel words, typecheck, build, 5 tests, e2e |
