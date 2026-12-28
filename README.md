# TripCanvas

[![CI: Linux, macOS, Windows](https://github.com/baytechgenai-max/tripcanvas/actions/workflows/ci.yml/badge.svg)](https://github.com/baytechgenai-max/tripcanvas/actions/workflows/ci.yml)

Three things for [MCP Apps](https://github.com/modelcontextprotocol/ext-apps) (a tool whose result
renders as a UI inside the chat). The first two are one command each, with Node.js 20 or newer,
no clone and no npm package:

**1. Check your MCP App.** `mcp-app-check` runs any MCP App server, in any language, calls its
tools, loads its view in the official `AppBridge` in headless Chrome and tells you what a chat host
would trip over, with the fix for each finding. No test to write. [Details](#check-your-mcp-app-in-one-command).

```bash
npx -y github:baytechgenai-max/tripcanvas#d7211c6 --render -- node /path/to/your/server.js
```

**2. Start a new MCP App.** `create` writes a minimal App that already passes that check: one tool
with a view, stdio and Streamable HTTP, tests through a real MCP client, an `AppBridge` end-to-end
test in headless Chrome, and the check itself. Nothing of travel in it. [Details](#start-a-new-mcp-app-in-one-command).

```bash
npx -y github:baytechgenai-max/tripcanvas#d7211c6 create my-app
cd my-app && npm install && npm run build && npm test && npm run check:app
```

**3. TripCanvas, the reference MCP App** both were built from: a travel planner that draws a
day-by-day trip on a live globe, with no API keys and no network calls. Read it, fork it, or plan
a trip with it. **Live demo, no install:** <https://tripcanvas-30u.pages.dev> (the real view and
server, running in your browser). [Details](#tripcanvas-the-reference-mcp-app). To plan trips with it in
your chat app, one more line, no clone ([Connect it in one line](#connect-it-in-one-line)):

```bash
npx -y github:baytechgenai-max/tripcanvas#main setup --write claude-desktop
```

## Check your MCP App in one command

Needs Node.js 20 or newer, and Google Chrome for `--render`. No npm package, no clone: `npx`
installs the check from this repository, pinned to a commit (about 8 to 17 s from an empty npm cache; a short commit hash, because npm 10 cannot fetch a full 40-character one;
details in [tools/mcp-app-check](tools/mcp-app-check/README.md)):

```bash
npx -y github:baytechgenai-max/tripcanvas#d7211c6 --render -- node /path/to/your/server.js
```

Or from a clone, with no build step:

```bash
git clone --depth 1 https://github.com/baytechgenai-max/tripcanvas && cd tripcanvas && npm ci
node scripts/app-check.mjs --render -- node /path/to/your/server.js     # a stdio server
node scripts/app-check.mjs --render --url http://127.0.0.1:3001/mcp     # a Streamable HTTP server
```

The command after `--` is any command that starts your server over stdio, in any language
(`-- python server.py`, `-- npx -y your-app --stdio`); relative paths in it are relative to where
you run the check. When the server does not start, the check says why and exits 2: the command
was not found, or it started and exited (with its exit code or signal and the last 20 lines of
its stderr); for a URL, connection refused, a timeout, or the HTTP status. Without Chrome, run `npx playwright-core install chromium` once and set
`APP_CHECK_CHANNEL=chromium`, or leave out `--render` for the protocol checks only.
`node scripts/app-check.mjs --help` lists the options. Measured on 2026-12-20 on a macOS dev machine with an
empty npm cache, on an idle machine: the clone 1.4 s, `npm ci` 3.3 s, and the `--render` run on `scenario-modeler`
below 4.6 s (10 to 30 s on a heavily loaded machine).

On the official `scenario-modeler` example (`@modelcontextprotocol/server-scenario-modeler` 2.2.0,
rerun 2026-12-19) it reports, among 15 passes:

```
FAIL  The view threw on an error result
      TypeError: Cannot destructure property 'templates' of 'd.structuredContent' as it is undefined.
      fix: An error result has `isError: true`, text content and no structuredContent: check for it before reading the data.
```

That is what a user meets the first time the tool fails: the view throws instead of saying what
went wrong. Every finding is PASS / WARN / FAIL with its fix:

- **Protocol:** a tool declares a UI; the view is served as `text/html;profile=mcp-app`, listed,
  one self-contained file (or its outside origins declared in `_meta.ui.csp`), and not huge; tools
  have descriptions and read-only / destructive hints; every string and list in every input has a
  size limit; results carry text for the model **and** `structuredContent` for the view; one field
  over its limit is refused, fast and without echoing the input.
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
- **ext-apps 2.2.0 (2026-12-16), where an App uses them:** entrypoints (well-formed, and the tool
  answers `{}` as a host opens it), display modes on the resource (known modes, the preferred one
  listed, the same list in the view's capabilities), and view state (a view that saves state is
  loaded again with it and must not throw).

What it found on seven of the official
[ext-apps examples](https://github.com/modelcontextprotocol/ext-apps/tree/main/examples)
(published `@modelcontextprotocol/server-*` 2.2.0, rerun 2026-12-19): tools without a read-only
hint (5 of 7), unbounded text inputs (2 of 7), views that keep showing the old result when a call
fails (6 of 7) and the view above that throws on it; their 2.2.0 entrypoints and view state pass.
On this portfolio's other Apps it found unbounded inputs, missing hints and views that ignored
error results, since fixed: [docs/APP_CHECK_FINDINGS.md](docs/APP_CHECK_FINDINGS.md).

Tools get **arguments generated from their input schema**: formats (date, email, uri, uuid, ...),
lengths and patterns, ranges and steps, nested objects and lists, and the author's own defaults,
examples and "for example ..." in descriptions; a tool that needs one of several optional fields
is tried once more with all of them. TripCanvas passes on generated arguments alone. Give real
ones with `--call tool='{"a":1}'` or `--calls file.json`. A tool that declares
`destructiveHint: true` is not called at all unless `--call` names it (or `--allow-destructive`):
the check must not delete a developer's data with made-up input.

**In CI:** `--strict` fails on warnings too; `--json` prints a versioned report (`"version": 1`);
`--format github` turns each finding into an `::error` / `::warning` annotation with its fix and
writes a step summary. Exit status: 0 nothing failed, 1 a check failed (or warned, with
`--strict`), 2 the check could not run (bad usage, no connection, no browser for `--render`;
under `--json` still one JSON error object). A composite GitHub Action runs it from this repository, with no npm
package (`uses: baytechgenai-max/tripcanvas/tools/mcp-app-check@<commit sha>`); the copy-paste
workflow is in [tools/mcp-app-check](tools/mcp-app-check/README.md#in-github-actions). TripCanvas runs the check on itself (`npm run check:app`,
which builds the server first when `backend/dist` is missing or older than its sources: 30 of 30
pass on 2026-12-28 after round 47, 4 of 24 tools called, 5.3 s; 21 of 21 on 2026-12-20), and the fork skeleton ships it.

**How it compares.** It is not the only checker. [`mcp-app-debug`](https://www.npmjs.com/package/mcp-app-debug)
renders the view through App Bridge in a browser with 8 PASS/FAIL checks (real CSP header,
`ui/initialize`, `ui/ready`, app-initiated `tools/call`, protocol revision) and also grades hosts;
MCPJam's `apps conformance` runs 8 server-side checks (UI tools, `_meta.ui`, `ui://` URIs, MIME
type, CSP and permission shapes) with JSON or JUnit output and exit codes 0/1/2/3, and
`apps render` renders one tool result headlessly through a local MCPJam Inspector, with a
screenshot and a verdict. (Read in the released `@mcpjam/cli` 7.4.0 package and docs.mcpjam.com on 2026-12-19; 7.5.0, read on
2026-12-20, has the same checks and now reports a versioned Apps conformance profile, `mcp-apps` 2026-12-17.1.)
The official
Inspector has an App review recipe (`--app-info` plus a render link you write assertions
against). What this check adds, as far as we could tell from their published packages and docs: input size limits and an oversized-field refusal test,
read-only / destructive hints (MCPJam's SDK has an eval assertion for those, outside its
`apps conformance`), text for the model plus `structuredContent`, whether the view
shows an error result instead of throwing, whether it fits a phone-width frame (not found as a
check in MCPJam's CLI and SDK, `mcp-app-debug` 0.10.1 or `mcp-app-lint` 0.1.8, their packages read
on 2026-12-20), a fix sentence per finding, and its findings on the official examples. It does not grade hosts, test the 2026-07-28 stateless protocol revision, or
emit JUnit / SARIF.

**Limits, plainly:** it checks against the official `AppBridge` in headless Chrome, not inside
ChatGPT or Claude themselves, and `--render` needs Google Chrome (or Playwright's Chromium). A
canvas-only view gives "no DOM change" as a warning, and a view that does not set `app.onerror`
hides its handler exceptions. It also builds as a standalone package, `mcp-app-check`
(`node tools/mcp-app-check/build.mjs`, then `npm pack`;
[tools/mcp-app-check/README.md](tools/mcp-app-check/README.md)), which installs and runs outside
this repository with no build tool, but it is **not on npm yet**. `npm run check:app:package`
packs it, installs it in an empty folder, runs it on TripCanvas, then runs the GitHub Action's
two steps with bash twice: with that tarball, and with no package (the check from a copy of this
repository, as `uses:` gets it). TripCanvas's own CI runs the Action on itself on every push
(`uses: ./tools/mcp-app-check`, no package: `npm ci` 1 s, 30 of 30 pass on 2026-12-27 after round 40, the same check and calls file as `npm run check:app`; first run 2026-12-20, 20 of 20 before the phone-width check; 21 of 21 was measured on 2026-12-20).

## Start a new MCP App in one command

```bash
npx -y github:baytechgenai-max/tripcanvas#d7211c6 create my-app
cd my-app
npm install
npm run build
npm test             # the server through a real MCP client
npm run check:app    # the MCP App check with --render --strict (needs Google Chrome)
npm run check:app:watch   # the check again after every `npm run build`, with what changed
```

`create <folder>` writes into a folder that does not exist or is empty; `--name` sets the package
name (default: the folder's name) and `--title` the App's title. You get one tool, `say_hello`,
with a view; replace it with yours. What each file holds, and the rules the tests protect, are in
[docs/FORK_AS_TEMPLATE.md](docs/FORK_AS_TEMPLATE.md). It is the same App as `npm run skeleton` in a
clone, with the dependency versions TripCanvas is tested with, and it borrows TripCanvas's own test
host around `AppBridge`. The command is pinned to a short commit hash (npm 10, the Node 20 default,
cannot fetch a full 40-character one).

**How we know it works:** `npm run check:create` runs the whole path from the checked-out commit,
installed from git through a `git+file` URL with an empty npm cache, from a folder outside the
repository: `create`, `npm install`, build, tests and `check:app` (every check passes, no warnings),
plus a scan for travel code. CI runs it on Linux on Node 20 and 22. Measured on 2026-12-20 on a
macOS dev machine, empty npm cache: Node 20.19 (npm 10.8) create 10.5 s, `npm install` 11.9 s, build
5.4 s, tests 1.9 s (5 tests), `check:app` 18.2 s, 48 s in all; Node 24.22 (npm 11.19) create 25.1 s,
install 12.6 s, build 1.4 s, tests 0.6 s, `check:app` 2.5 s, 42 s in all (the machine was busy
with other work; `create` is mostly npm cloning and installing this repository).

## TripCanvas, the reference MCP App

The check grew out of TripCanvas, which is meant to be read and forked. It is a complete [MCP App](https://github.com/modelcontextprotocol/ext-apps)
(a tool whose result renders as a UI inside the chat) with the parts a real one needs, each in
one place and each tested:

| Pattern | Where to look |
|---|---|
| **View / server split.** The server owns the logic and the data; the view only draws results and asks for changes. The planning engine is pure functions with no I/O. | [`backend/src/server.ts`](backend/src/server.ts), [`backend/src/engine/`](backend/src/engine/), [`frontend/src/main.ts`](frontend/src/main.ts) |
| **One `ui://` resource, one file.** The view builds to a single self-contained HTML file (scripts, styles and land outlines inlined) and is served as `ui://tripcanvas/view.html`; the tools point at it with `_meta.ui.resourceUri`. | [`frontend/vite.config.ts`](frontend/vite.config.ts), `registerAppResource` in [`server.ts`](backend/src/server.ts) |
| **Text for the model, `structuredContent` for the view.** Every result has a plain-text summary (hosts without MCP Apps still work) and the full data for the view; the view reports what the user changed back with `updateModelContext`. | `tripSummary` and `asStructured` in [`server.ts`](backend/src/server.ts); [docs/EXAMPLES.md](docs/EXAMPLES.md) |
| **Results are input.** The view checks every result's shape before a layout sees it, and turns a bad one away with a message instead of throwing. | [`frontend/src/ui/model.ts`](frontend/src/ui/model.ts), [`frontend/test/hostile-model.test.mjs`](frontend/test/hostile-model.test.mjs) |
| **Host theming.** The host's theme, colour variables and fonts are applied and followed when they change; the view's own tokens are fallbacks, and every text/fill pair is checked for WCAG AA in light and dark. | `applyContext` in [`main.ts`](frontend/src/main.ts), [`frontend/src/style.css`](frontend/src/style.css), [`frontend/test/tokens.test.mjs`](frontend/test/tokens.test.mjs) |
| **Accessibility.** Switches are real radio groups, keyboard focus survives re-renders, the globe works from the keyboard and announces its city, reduced motion and forced colours are honoured; axe-core runs on every layout. | [`frontend/src/ui/focus.ts`](frontend/src/ui/focus.ts), [`frontend/src/ui/dom.ts`](frontend/src/ui/dom.ts), [`scripts/a11y-check.mjs`](scripts/a11y-check.mjs), [docs/UI.md](docs/UI.md) |
| **Offline data.** No API keys and no outbound requests: the dataset ships as JSON and the tests fail if the view requests anything outside its host. Every result says how much of the data is verified. | [`data/`](data/), [`backend/src/engine/provenance.ts`](backend/src/engine/provenance.ts) |
| **Input limits.** Every string and list in every tool has a published size limit, so oversized input is refused at validation with the field and the limit named. | `INPUT_LIMITS` in [`server.ts`](backend/src/server.ts), [`backend/test/limits.test.ts`](backend/test/limits.test.ts) |
| **Testing an App in a test host.** A host of about 120 lines around the official `AppBridge` embeds the built view in headless Chrome and drives it like a chat client would: tool input and results, calls back to the server, downloads, display modes, model-context updates. | [`scripts/e2e/host.ts`](scripts/e2e/host.ts), [`scripts/e2e-host.mjs`](scripts/e2e-host.mjs) |
| **Running with no server at all.** The same MCP server runs inside a web page over the SDK's in-memory transport, which is how the [browser demo](#for-travellers) is built. | [`scripts/web-demo/`](scripts/web-demo/), [`scripts/build-web-demo.mjs`](scripts/build-web-demo.mjs) |

To start your own App from it, use `create` ([above](#start-a-new-mcp-app-in-one-command)), or
see [docs/FORK_AS_TEMPLATE.md](docs/FORK_AS_TEMPLATE.md) for forking the whole repository.

## For travellers

**Plan a trip on a live globe, inside your AI chat.** Ask for a trip and get a day-by-day
itinerary, a route on a draggable globe and a budget you can retune with one tap, built to render
right in the conversation in MCP Apps hosts (so far tested in the official AppBridge in headless
Chrome and run by a robot in MCP Inspector and Open WebUI; not yet in Claude, ChatGPT or VS Code). No API keys. No accounts. No network calls. It plans from a
curated offline dataset.

| Plan a trip | Explore where to go |
|---|---|
| ![Trip view](docs/screenshots/trip.png) | ![Explore view](docs/screenshots/explore.png) |

Three layouts, here at phone width with a train that changes in London (more in [docs/UI.md](docs/UI.md)):

| Classic | Timeline | Compact, dark |
|---|---|---|
| ![Classic layout at 390 px: "Train from Edinburgh via London"](docs/screenshots/via-classic-light-390.png) | ![Timeline layout at 390 px: "Train from Edinburgh via London"](docs/screenshots/via-timeline-light-390.png) | ![Compact layout at 390 px, dark: one line per day, "Train from Edinburgh via London"](docs/screenshots/via-compact-dark-390.png) |

**Try it in your browser:** <https://tripcanvas-30u.pages.dev>. The real view and the real MCP
server both run in the page (no backend, no network requests after load), with a form in place
of the AI model.

![TripCanvas in the browser demo: "Lisbon, Barcelona, Rome" is typed and planned, the globe turns from Japan to Europe and draws the route, then the budget tier switches from Mid to Luxury and Budget and the total and the itinerary follow](docs/screenshots/demo-clip.gif)

_An 11-second clip, recorded from the browser demo; in a chat app the view looks the same but has not
been recorded in a real host yet. [MP4](docs/screenshots/demo-clip.mp4); remake it with
`scripts/record-clip.mjs` and `scripts/cut-clip.sh`._


The travel side is honest about its size: 202 cities and 2843 sights, of which 2831 are checked
against a source, and all 145 of its train connections timed from a published journey time; the
rest are estimates (see [About the data](#about-the-data)).

### Why plan a trip with it


- **It is an app, not a wall of text.** Built on the open [MCP Apps](https://github.com/modelcontextprotocol/ext-apps)
  standard, made for hosts that support MCP Apps. So far the view has been tested in the official
  `AppBridge` in headless Chrome (see [the check](#check-your-mcp-app-in-one-command)) and run by a robot in MCP
  Inspector and Open WebUI; not yet in Claude, ChatGPT or VS Code.
- **Zero setup.** 202 cities and 2843 points of interest ship in the repo as plain JSON. Nothing to
  sign up for, nothing to rate-limit.
- **The UI talks back.** Switch budget tier, pace or how you travel between cities (train or the
  quickest way), add or drop a day in a city, remove a stop, pin a stop as a must-see (or unpin
  it) so the plan keeps it and marks it Must-see, or filter destinations, and the view re-plans
  through the server and updates what the model knows. Every stop has a 44 px star toggle beside
  its Remove button (at most 12 must-see sights; removing a pinned stop unpins it too), and the
  screen reader hears what changed ([docs/UI.md](docs/UI.md#pinning-stops-as-must-see-frontendsrcuimustseets)).
- **Switchable layouts.** The itinerary pane can be a Classic sidebar, a reading-first Timeline or
  a Compact one-line-per-day summary; the Layout picker remembers your choice. Frames 480 px wide
  or less open in Timeline unless someone chose. `?theme=` overrides a remembered choice, while a
  host meta tag or window hook sets the default for visitors who have not picked yet. Adding another
  layout is a module behind the [theme contract](docs/UI.md).
- **Reorder days and stops (preview, off by default).** With the reorder switch on, every stop and
  day gets Earlier / Later buttons (44 px, Enter or Alt+Up / Alt+Down) and a drag grip for mouse and
  touch; each move re-plans through the server, so times, the arrival day and the budget stay right,
  screen readers hear where the item landed, and the model is told. Turn it on with `?reorder=on`
  on the view or the demo page, `<meta name="tripcanvas-ui-reorder" content="on">` in the host page,
  or `window.TRIPCANVAS_UI_REORDER = true` ([docs/UI.md](docs/UI.md#reordering-days-and-stops-frontendsrcuireorderts-behind-a-switch)).
- **Works from the keyboard.** Switches are radio groups (arrows, Home, End), focus survives every
  re-plan, and the globe turns with the arrow keys, zooms with plus and minus, and steps through the
  cities with N and P. Reduced motion stops the spin and the animations.
- **Pack for the weather.** Ask "what should I pack for Tokyo and Kyoto in April?" and
  `packing_list` reads the climate of the months each city's days fall in: clothing layers for
  the average highs (warm above 24°C, mild 14 to 24°C, cool 5 to 14°C, cold below 5°C), rain
  gear when a month has many rainy days (10 or more, with waterproof shoes from 15), sun
  protection when a month is hot (28°C or more) or sunny, and trip basics from the plan (days,
  cities, pace, travellers). Every item says which temperatures and rainy days it comes from.
- **Pick the best month to go.** Ask "when should I go to Tokyo, or Tokyo and Kyoto?" and
  `best_months` ranks the months from the dataset's monthly climate: comfortable highs (18-26°C)
  and fewer rainy days score higher, with every month's per-city average high and rainy days
  beside the score and the scoring rule in the answer. Pass `months` to rank only the months you
  can travel, or `days` (default 7) to frame the answer for your trip length.
- **Ask where to go.** Ask "where should I go in April with $2,500 for a week?" and
  `suggest_trip` ranks up to five destinations from the month (a number or a name), optional trip
  length (1 to 21 days, default 7), total budget, party size (1 to 6), region or country text and
  interests such as beach or food. Each suggestion says whether the month is among the city's
  best months, the estimated mid-tier cost for the whole party (the same engine `plan_trip` uses),
  whether it fits the budget, its top sights, one or two suggested cities and a short reason.
  In the view each suggestion is a card on the globe: name and country, the cost and a within /
  over budget chip, the reason, the top sights and a **Plan this trip** button that plans that
  destination for the same days, party, month, interests and budget (or says in words what to ask
  if the chat app refuses the call). A budget filters out what does not fit and lifts cheaper
  in-season options; if nothing fits, the cheapest come back marked over budget. An unknown month
  or region is a clear error.
- **Fit a trip to a budget.** Ask "can I do Tokyo and Kyoto for $1,900?" and `fit_budget` plans
  the trip at the balanced tier with the same engine and compares the total for the whole party
  with your target. At or under budget it says how much headroom is left (per person for more
  than one traveller); over, it gives the gap and up to five concrete changes that close it, each
  with the new total from `plan_trip` and whether it now fits: switch to the budget tier; the
  budget tier with one day fewer (never below the cities' minimum days); the balanced tier with
  days dropped from the longest city one at a time; and the balanced tier with the most expensive
  optional paid sights left out until it fits or none are left. A cheaper month is not offered:
  the dataset has no month-by-month prices.
- **Check the plan before you book.** Ask "does this plan actually work?" and `check_trip` plans
  the trip with the same arguments as `plan_trip` and reads the result for what a traveller
  should know before booking. Each issue has a severity (warning or info) and a short message
  naming the day or sight: a day with more than 10 hours of sightseeing (more than 8 at a relaxed
  pace), a day that starts before 07:00 or ends after 22:00, a sight usually closed on its
  scheduled weekday (when a start date is given), a day with no sights at all, more than 6 hours
  of inter-city travel in one day, the same sight twice, a `mustSee` the planner could not place,
  and a total over `budgetUSD` when one is given. The plain text lists the issues by day with a
  one-line summary first ("0 warnings, 0 info — the plan works."); `structuredContent` is
  `{ kind, ok, counts, issues }`, and `ok` is true when there are no warnings. Only what the dataset
  supports is checked: there are no opening hours beyond the closed weekdays, no ticket
  availability, no seasonal closures and no day-trip driving hours.
- **Find the gaps in a plan.** Ask "where is the plan thin?" and `plan_gaps` plans the trip with
  the same arguments as `plan_trip`, lays each day out with the same clock `day_plan` uses, and
  reports the holes a traveller would notice: stretches of 30 minutes or more left unplanned
  between the day's sights and meals (including the hours an evening sight or dinner held to
  18:00 leaves free), days with no sights or no meals, a day with no lunch or no dinner slot,
  days whose last sight ends before the 18:00 evening hold, a sight the planner could not place,
  a must-see that fits on no day, and a sight closed on its scheduled weekday. Every time and
  minute is read from the same plan and day layout, with no new estimates; the text groups the
  gaps by day, and `structuredContent` is `{ kind, days, daysWithGaps, unplannedMinutes, counts,
  gaps }`.
- **Find the best order to visit cities.** Ask "what order should I visit Florence, Rome and
  Venice?" and `optimize_order` costs every pair of 2 to 8 cities with the planner's own leg
  builder (train, flight or drive, at the balanced tier) and checks every order (8! = 40,320 at
  most; 7! when a `start` city is fixed). It returns the order with the least total travel time,
  ties broken alphabetically, beside the order you gave: both orders' hours and cost, the saving
  in hours and for the party in US dollars, and each leg of the best order with its mode, hours
  and per-person cost. When your order is already the best it says so. Add `roundTrip` to return
  to the first city, `travellers` (1 to 6, default 2) to price the saving, and `days` or `pace`
  to frame the answer.
- **See where the money goes.** Ask "where does the budget go for Tokyo and Kyoto in April?"
  and `budget_breakdown` plans the trip with the same engine and lays out its budget: the five
  categories (stay, food, local transport, activities, between-cities travel) with their amount
  and share of the total, largest first, the total for each city and what the same trip costs
  in the other two tiers. Pass `tier` (`budget`, `mid` or `luxury`) to override the tier
  `plan_trip` would pick from `style`, `budgetUSD` or its mid default.
- **Take it with you.** Export to your calendar (.ics: one all-day event per day, with that day's sights, times and travel in the description), as Markdown, as a CSV spreadsheet (one row per stop: day, date, city, country, start and end time, sight id, name, category, mustSee; RFC 4180 quoting), as a self-contained printable HTML page for paper or PDF (inline CSS, no scripts or external resources, every string escaped: title and dates, the totals, per person and travel hours, the cost breakdown, each day with its sights, times, categories and notes, the tips and the data-quality footer), as a map: KML for Google My Maps and Google Earth, GPX for Organic Maps, Maps.me and OsmAnd, GeoJSON for GIS tools, or as a portable JSON trip file (format `tripcanvas-trip`, version 1: the `plan_trip` arguments that produced the trip, the resolved summary of days, cities and dates, and a sha256 checksum over the normalized payload, deterministic byte for byte). From the view's buttons, by asking, or from the terminal with `plan ... --ics trip.ics`, `plan ... --csv trip.csv` or `plan ... --html trip.html`. A map file has a numbered pin for every stop, one route line per day in visit order, one colour per day and the city centres, with the dataset's own coordinates and no network lookup. Open it on your phone: in Google My Maps choose Import and pick the `.kml`; in Organic Maps or OsmAnd open the `.gpx` from the Files app or the share sheet. To hand someone the trip itself, `plan ... --share` prints a link with the whole request in its fragment (`view.html#t=...`, no account and no stored copy) that reopens the same days, dates, budget and interests in the view; `plan --from-share <link>` plans it again in the terminal.
- **Compare two options.** Ask for two trips side by side — "Kyoto and Osaka for 6 days, or
  Lisbon and Porto for 5?" — and `compare_trips` plans both and puts them in one table: cities,
  days, all three budget tiers (total and per person), inter-city travel (mode and hours), sights,
  the must-see sights the request listed and best months and climate for the first city, with
  which is cheaper per day and in total and which spends longer on the road. In the view a
  comparison is a side-by-side table (Trip A, Trip B, A minus B) with the differences highlighted:
  signed difference cells, a **Lower** tag on the cheaper side of each price row, and the headline
  differences listed under the table. Differences are always A minus B.
- **Day trips by train.** Ask "what can I do as a day trip from Florence?" and `day_trips` lists
  every covered city the rail graph reaches within a one-way limit (default 2 h, at most 6),
  fastest first: the hours on the rails, the round-trip hours (two one-way legs, a same-day return
  assumed), the change cities on the route and the top five sights of each city with their ids,
  so you can pick one.
- **Find a sight anywhere.** Ask "where is the Louvre?" or "Sacre Coeur" and `find_sight` searches
  every sight's name and id across all 202 cities, ignoring case and accents and tolerating small
  typos: exact names first, then prefix and substring hits, then by city name, up to 20 matches
  with the sight id (ready for `mustSee` or `avoid`), name, city and country. Pass `city` to narrow
  it; with no match it suggests up to three close sights.
- **What else is near this city.** Ask "what else is near Kyoto?" and `nearby_sights` lists the
  sights of other covered cities within a straight-line radius of the city's centre (default 150
  km, 1 to 1000), nearest first, each with its distance in km and — where the rail graph links the
  two cities — the train hours from here. Up to 15 sights by default (at most 50); the city's own
  sights are left out, and nothing in range is a plain message, not an error.
- **Build a themed collection.** Ask "best temples in Kyoto and Tokyo" or "free beaches across
  the whole dataset" and `collection` shortlists matching sights from up to six cities (or all
  202): filter by a sight `category` (landmark, museum, food, nature, viewpoint, neighborhood,
  market, experience, nightlife, beach, temple), an `interest` tag (food, culture, history, nature,
  beach, adventure, nightlife, art, architecture, shopping, family, romance, wellness, hiking,
  wildlife, city, budget, luxury, photography, music) and `free` (only sights with a $0 entry
  cost), up to `limit` sights (default 20, at most 50). Must-see sights (a city's first three in
  the dataset) come first, then by city name and sight name; each line groups by city and gives
  the category, entry price and a one-line why from the sight's description. No matches is a plain
  message; an unknown category, interest or city is a clear error.
- **Rail routes between two cities.** Ask "how do I get from London to Paris by rail?" and
  `rail_options` lists the direct train links first, then one-change routes via a hub, fastest
  first, each with hours on the rails, distance in km and notes (where to change, and how much
  faster or slower it is than the direct service). Either city can be a destination or a rail hub
  on the graph (Frankfurt, Verona, Delhi ...); an optional `limit` caps the one-change routes.
  Every route is built only from the 145 shipped direct links. Same city is a plain message; a
  multi-change fastest route or no route at all (across rail networks, or off the network) is
  explained honestly with what is reachable from each end.
- **Take it with you.** Export to your calendar (.ics: one all-day event per day, with that day's sights, times and travel in the description), as Markdown, as a CSV spreadsheet (one row per stop: day, date, city, country, start and end time, sight id, name, category, mustSee; RFC 4180 quoting), as a map (KML for Google My Maps and Google Earth, GPX for Organic Maps, Maps.me and OsmAnd, GeoJSON for GIS tools), or as a portable JSON trip file (`format: "json"`; `import_trip` takes that file and plans the same trip again through the same engine, refusing anything malformed with a plain error: a changed value fails its sha256 checksum, unknown keys and out-of-range values are refused, and a re-export is byte-identical). From the view's buttons, by asking, or from the terminal with `plan ... --ics trip.ics` or `plan ... --csv trip.csv`. From the terminal there is also a printable page for paper or PDF: `plan ... --html trip.html`. A map file has a numbered pin for every stop, one route line per day in visit order, one colour per day and the city centres, with the dataset's own coordinates and no network lookup. Open it on your phone: in Google My Maps choose Import and pick the `.kml`; in Organic Maps or OsmAnd open the `.gpx` from the Files app or the share sheet. To hand someone the trip itself, `plan ... --share` prints a link with the whole request in its fragment (`view.html#t=...`, no account and no stored copy) that reopens the same days, dates, budget and interests in the view; `plan --from-share <link>` plans it again in the terminal.
- **Compare destinations.** Ask "Berlin, Tokyo or Porto — which should I pick?" and
  `compare_destinations` puts 2 to 4 destinations side by side from the offline dataset: country,
  per-person-per-day cost at the budget, mid and luxury tiers (a room shared by two), best months,
  sight count, the first three sights the dataset lists for each (with category and entry price)
  and tags. A short "Which fits what" summary names the cheapest per person per day (mid tier),
  the most sights, the most best months, the best months all of them share, shared tags and tags
  only one carries. Ids, names and aliases all resolve like `plan_trip`; a destination listed
  twice is kept once with a note, and an unknown one is an error with close matches.
- **See one day hour by hour.** Ask "what does day 2 of my Rome trip look like?" or "plan my
  Monday in Florence" and `day_plan` lays out a single day: each sight's arrival and departure
  time, the walking or transit leg from the previous sight, an opening-hours note (closed
  weekdays, fixed start time, best time of day), and the lunch and dinner slots the planner's
  rules leave (an hour around noon; dinner before the evening sight or after the last stop). With
  a date, sights usually closed that weekday are dropped from the day and named, and the next
  open sights from the same city fill the gaps.
- **Walk a city in the hours you have.** Ask "a 3-hour walking tour of Rome" and `walking_tour`
  starts and ends at the city centre and keeps adding the nearest unvisited sight whose walk out,
  typical visit time and walk back still fit the hours budget (default 3, 0.25 to 12). Every leg
  gives the straight-line kilometres and walking minutes at 5 km/h, plus the sight's visit time,
  the walk back and the totals; at most 8 sights, and the sights that do not fit the time or the
  cap are named as left out. A tiny budget is an empty tour whose note names the quickest round
  trip and the smallest budget that works; an unknown city is an error with close matches.
- **Split the bill.** Ask "split $1,200 among Ana, Ben and Cy; Ana paid $650" and `split_costs`
  divides a trip cost among travellers in integer cents: one `total` or a list of named
  `categories` that add up to it, travellers as names or a count, optional custom weights
  (`shares`: a traveller not listed counts as 1, so `{"Ana": 2}` is a 2:1:1 split) and optional
  who paid what (`paidBy`, which must add up to the total). Every traveller gets their share,
  what they paid and whether they owe or are owed; with `paidBy` it adds the settle-up
  transfers. Leftover cents go to the largest fractional remainders, ties to the earlier
  traveller, so the shares always add up to the total.
- **Speak a few words of the local language.** Ask "how do I say thank you in Japanese?" or
  "phrases for Morocco" and `phrasebook` returns 13 essential phrases — hello, please, thank
  you, yes, no, excuse me, sorry, goodbye, how much is this, where is the toilet, help, water,
  food — in the destination's main local language(s), each with the local script, a simplified
  romanised reading guide and the English meaning. It ships a small offline table of 58
  languages covering 142 of the 144 countries in the dataset: multi-language countries list
  every language the table has (German, French and Italian for Switzerland; Arabic and French
  for Morocco) and say which local languages it lacks; a country with no entry (Bhutan,
  Ethiopia) answers "No phrasebook entry" with the languages it lacks instead of guessing.
- **Start from a ready-made trip.** New here? Ask "show me some ready-made trips" and
  `starter_itineraries` lists 9 ready-made starter itineraries across all six regions, each with
  its cities in visit order, its length in days, a one-line pitch and the months that are best
  for every city (for example Classic Japan, 8 days: Tokyo → Kyoto → Osaka; Italy's big three,
  9 days: Rome → Florence → Venice; Morocco's imperial cities, 8 days: Fez → Rabat → Casablanca
  → Marrakech). Every city is resolved from the shipped dataset (never invented). Narrow the
  list with `id` (an id or name, small typos read), `region` (asia, europe, americas, africa,
  middle-east or oceania) or `maxDays`; each starter carries the exact `plan_trip` arguments to
  plan it, so you can start there and then change days, dates, pace or budget. The
  `starter-trip` prompt picks one and plans it in one tap.
- **It thinks about time.** With a start date, days are reordered so museums are not planned on the
  day they are closed; day trips start on arrival; sunrise treks and night shows keep their hour.
- **Small and testable.** The view is one 362 kB HTML file (107 kB gzipped), the server bundle is
  about 550 kB (152 kB gzipped), the engine answers in well under a millisecond, and a settled globe redraws only its
  moving route.

## Quick start

Requires Node.js 20 or newer and Chrome only for the browser-based tests.

### Connect it in one line

No clone needed. This prints the config for each chat app, with your paths filled in:

```bash
npx -y github:baytechgenai-max/tripcanvas#main setup
```

To have it write the config for you, name the app:

```bash
npx -y github:baytechgenai-max/tripcanvas#main setup --write claude-desktop
```

Claude Desktop and VS Code are MCP Apps hosts: the globe draws there (in VS Code
with the `chat.mcp.apps.enabled` setting on; neither app has run it yet). The other hosts are
`vscode` (this folder's `.vscode/mcp.json`), `claude-code`, `codex`, `cursor` (`--global` for
every project), `gemini` and `opencode` (like `cursor`: this folder's `opencode.json`, or the
`opencode.jsonc` it has; `--global` for `~/.config/opencode/opencode.json`); there the tools
answer in text (OpenCode's terminal draws no MCP Apps view). It shows the change as a diff and
asks first. It keeps a backup beside the file and changes only the `tripcanvas` entry. Without a
terminal it writes nothing unless you add `--yes`. `--remove` instead of `--write` takes it out.

`copilot` is GitHub Copilot CLI (`~/.copilot/mcp-config.json`, or `$COPILOT_HOME`); it is a terminal, so
the tools answer in text there. `cline` writes Cline's `cline_mcp_settings.json` (Cline 4.x: `~/.cline/data/settings/`; an older Cline 3.x file in VS Code's storage when only that exists, or `--editor code|insiders|vscodium|cursor|windsurf|shared`); its chat draws no MCP Apps view, so the tools answer in text. `roo` (Roo Code) writes this folder's `.roo/mcp.json`, or with `--global` the `mcp_settings.json` in an editor's `rooveterinaryinc.roo-cline` storage (`--editor code|insiders|vscodium|cursor|windsurf`; plain JSON, so comments are refused; its `disabled`, `alwaysAllow`, `timeout`, `watchPaths`, `disabledTools` kept), and `kilo` (Kilo Code, an OpenCode fork) this folder's `kilo.json` (or the `.kilo/` / `.kilocode/` / `kilo.jsonc` file `kilo mcp add` would pick), `--global` for `~/.config/kilo/kilo.json` (comments kept); neither draws MCP Apps views, so the tools answer in text. `zed` writes this folder's `.zed/settings.json` (`context_servers`, the flat `{ command, args }` entry; an older nested `source: custom` entry is replaced), or with `--global` Zed's own `settings.json` (`~/.config/zed` on macOS and Linux, `$XDG_CONFIG_HOME/zed` when set, `%APPDATA%\Zed` on Windows); comments and trailing commas are kept, so are your `enabled` / `remote` / `timeout`. Zed starts a project's server only in a trusted worktree, and does not draw MCP Apps views, so the tools answer in text. `continue` writes TripCanvas's own Continue block file, this folder's `.continue/mcpServers/tripcanvas.yaml` (or with `--global` the one in `~/.continue/mcpServers/`, `$CONTINUE_GLOBAL_DIR` when set); `--remove` deletes it, a file of that name that is not TripCanvas's is refused, and your `connectionTimeout` is kept. Continue's chat renders MCP Apps views (read in its source, not run here), so the globe should draw there in Agent mode; its `cn` command line reads `~/.continue/config.yaml` instead. `goose` adds an entry under `extensions:` in Goose's `config.yaml` (`~/.config/goose`, `$XDG_CONFIG_HOME/goose`, `%APPDATA%\Block\goose\config` on Windows, `$GOOSE_PATH_ROOT/config`), which must already exist (run `goose configure` once); comments and other entries are kept, so are your `enabled` / `timeout` / `description`. Goose Desktop renders MCP Apps views (since 1.19, read in its source, not run here), so the globe should draw there; the `goose` CLI answers in text. `qwen` (Qwen Code) adds the entry under `mcpServers` in `~/.qwen/settings.json` (`$QWEN_HOME/settings.json` when set), Gemini CLI's `{ command, args }`; comments and other settings are kept. Qwen Code connects no MCP server in an untrusted folder, so start `qwen` in a trusted one. Its Web Shell (`qwen serve`, also the Qwen Code desktop app) renders MCP Apps views (read in its source, not run here), so the globe should draw there; the `qwen` terminal answers in text. `kimi` (Kimi CLI) adds the entry under `mcpServers` in `~/.kimi/mcp.json` (`$KIMI_SHARE_DIR/mcp.json` when set), the `{ command, args }` that `kimi mcp add` writes; the file stays plain JSON (Kimi CLI reads no comments, so a file with them is refused). It is one file for every project. No Kimi CLI front end (the terminal, `kimi web`, an editor over ACP) draws MCP Apps views (read in its source, not run here), so the tools answer in text there. `crush` (Crush) adds the entry under `mcp` in Crush's global `crush.json` (`~/.config/crush/crush.json`; `$CRUSH_GLOBAL_CONFIG/crush.json`, or `crush/` in `$XDG_CONFIG_HOME`, Windows too), `{ "type": "stdio", "command", "args" }` with `$`, backquotes and the backslashes before them escaped (Crush shell-expands both); the file stays plain JSON, and your `disabled`, `disabled_tools`, `enabled_tools` and `timeout` on the entry are kept. It is one file for every project; a `crushrc` beside it still wins on the same key, and plain `setup` prints the crushrc line (`mcp add tripcanvas --command ... --args ...`) too. Crush is a terminal and draws no MCP Apps views (read in its source, not run here), so the tools answer in text there. VS Code marks `.vscode/mcp.json` deprecated (removed February 2027):
`setup --write vscode --vscode-file root` writes the project's `.mcp.json` instead (off by default).

DeepSeek Harness (`dsh web`) draws the view with the community `dsh-mcp-apps` 0.3.1 plugin (run by a robot with a stand-in model on dsh 0.2.3-alpha.4 and 0.3.0-rc.4); set `allowAppToolCalls: allow` there or the view's buttons are refused ([config and results](docs/HOST_RUNS.md#2026-12-21-deepseek-harness-dsh)).

The line it writes starts TripCanvas through npx, pinned to the commit you ran. The first start
fetches and builds it (about 10 s), so run the `serve --help` line it prints once first. From a
clone, after `npm run build`, use `node backend/dist/index.js setup` instead: the line then points
at your clone.

### From a clone

<!-- quickstart -->
```bash
git clone https://github.com/baytechgenai-max/tripcanvas && cd tripcanvas
npm install
npm run build
```

### Desktop clients (stdio)

`node backend/dist/index.js setup` prints this with your paths filled in (and `--write <host>` adds it
for you). By hand, add this to your client's MCP configuration, with the absolute path to this folder:

```json
{
  "mcpServers": {
    "tripcanvas": {
      "command": "node",
      "args": ["/absolute/path/to/tripcanvas/backend/dist/index.js"]
    }
  }
}
```

Claude Code: `claude mcp add tripcanvas node /absolute/path/to/tripcanvas/backend/dist/index.js`.
Any client that can launch a command over stdio works the same way.

The server is also packaged for npm as `tripcanvas-mcp` (with the data and the built view inside),
but it is **not on npm yet** and the name is not registered: do not run `npx tripcanvas-mcp` until
the npm release. Use the `node .../backend/dist/index.js` line above.

### From the terminal (no chat client needed)

The same engine runs as a one-shot `plan` command: `--ics <file>` writes the trip as an iCalendar
file you can import into any calendar app, `--csv <file>` writes it as a CSV spreadsheet (one row
per stop) for Excel, Google Sheets or Numbers, `--html <file>` writes a single self-contained
printable HTML page, and `--share` prints a link that reopens the same trip in the view:

```bash
node backend/dist/index.js plan "Kyoto, Osaka" --days 5 --start-date 2027-04-12 --ics kyoto.ics
node backend/dist/index.js plan "Kyoto, Osaka" --days 5 --start-date 2027-04-12 --csv kyoto.csv
node backend/dist/index.js plan "Kyoto, Osaka" --days 5 --start-date 2027-04-12 --html kyoto.html
node backend/dist/index.js plan "Kyoto, Osaka" --days 5 --start-date 2027-04-12 --share
node backend/dist/index.js plan --from-share "https://tripcanvas-30u.pages.dev/view.html#t=..."
node backend/dist/index.js plan Lisbon --days 4 --start-date 2027-05-10 --interests food --budget 2000
node backend/dist/index.js plan Tokyo --days 3 --ics - > tokyo.ics
node backend/dist/index.js plan Tokyo --days 3 --csv - > tokyo.csv
node backend/dist/index.js plan --help
```

It prints the Markdown itinerary (the same text `export_trip` returns) to stdout; the calendar is
written to the file named after `--ics` (or to stdout with `--ics -`), one all-day event per day,
dated from `--start-date` (required for a calendar). The CSV written by `--csv <file>` (or printed
with `--csv -`) is the same file `export_trip` returns for `format: "csv"`: a header row and one
row per stop in visit order, RFC 4180 quoting for commas, quotes and line breaks, CRLF row
endings, and a blank date column when there is no start date. The printable page from `--html <file>` (or
stdout with `--html -`) is the same file `export_trip` returns for `format: "html"` (the view's
**Printable page (.html)** button): one self-contained HTML file with no scripts and no external
resources, the CSS inline and a light print stylesheet, the title and dates, the totals, per person
and travel hours, the cost breakdown by category, one section per day with the city, the day's
sights with their times, names, categories and notes and the journey between cities, the tips and
the data-quality footer. It needs no start date, reads no clock (the same trip always gives the
same bytes) and escapes every string from the trip or the caller. `--ics`, `--csv` and `--html` can be used together; at most one can go
to stdout. Other flags: `--destinations` (or `-d`, or the cities as arguments), `--days`, `--start-date`,
`--travelers`, `--style`, `--budget`, `--pace`, `--interests`, `--travel-mode`, `--month`, `--json`.
A value flag followed by another option (`--ics --share`) is a missing value and says so. The exit
status is 0 when the plan was printed (or the link made), 1 when a file could not be written and 2
for a bad option or a trip that cannot be planned; `--ics -` needs `--start-date` just like
`--ics <file>`.

`--share` prints `https://tripcanvas-30u.pages.dev/view.html#t=<token>` instead of the itinerary
(`--base <url>` points it at another host). The token is the trip request — the resolved city ids
and days, the dates, travelers, budget, interests and travel mode — as one version byte, compact
JSON and a CRC-32 in base64url, so it needs no database and no account. `plan --from-share <token>`
(the token, its `#t=` fragment or the whole link) plans the same trip again with no flags. In the
browser the view reads the same token from its fragment on load and plans it, and a damaged or
cut-short link is ignored: the page falls back to the starter trip with no error.

### Streamable HTTP

<!-- quickstart -->
```bash
npm run start:http        # http://127.0.0.1:3001/mcp, health check at /health
PORT=8080 HOST=0.0.0.0 TRIPCANVAS_ALLOWED_HOSTS=mcp.example.com npm run start:http
```

It binds loopback by default and rejects requests whose `Host` header is not in the allow-list
(DNS-rebinding protection).

### In a browser, with no AI client

<!-- quickstart -->
```bash
npm run demo              # http://127.0.0.1:4173
```

This runs the real server and the real view inside a minimal MCP Apps host, with a form in place of
the model, so you can plan, re-plan and export without connecting anything.

![Browser demo](docs/screenshots/demo.png)

The same page can also be built as a static site, with the MCP server running inside the page
instead of in Node (this is the [hosted demo](https://tripcanvas-30u.pages.dev)):

<!-- quickstart -->
```bash
npm run web:build         # .web-demo/: index.html, host.js (server), dataset-index.js + chunks/<country>.js (data, loaded as needed), view.html, _headers
npm run web:check         # leak scan, then the folder in headless Chrome with its own CSP headers
```

Then try:

> Plan 8 days in Tokyo, Kyoto and Osaka in April for two, around $4,000, and we love food.

> Where should I go in October for food and history under $120 a day?

> Show me some ready-made trips to start from.

## Use it in your chat app

**Not yet run inside Claude, ChatGPT or VS Code themselves.** [A robot has run it in two open-source MCP Apps hosts (MCP Inspector and Open WebUI)](docs/HOST_RUNS.md); the real apps are next. The steps below follow each app's
documented way to add an MCP server. Until the check is done, nothing here claims the view renders
in them. Build first (`npm install && npm run build` in your clone).

### Claude Desktop

Open Claude > Settings > Developer > Edit Config (`claude_desktop_config.json`), merge the
`mcpServers` entry from [Desktop clients](#desktop-clients-stdio) into it, then quit Claude fully
and reopen it. Claude Desktop starts servers without your shell's `PATH`, so if `node` comes from
nvm, fnm or Volta, put the full path from `which node` in `"command"`.

### VS Code

Save this as `.vscode/mcp.json` in a folder you open, press Start above the entry, then use the
Chat view in Agent mode:

```json
{
  "servers": {
    "tripcanvas": {
      "type": "stdio",
      "command": "node",
      "args": ["/absolute/path/to/tripcanvas/backend/dist/index.js"]
    }
  }
}
```

### Claude on the web and ChatGPT (developer mode)

These connect to a URL, so they need a public HTTPS address. TripCanvas runs on your machine, so
use a temporary tunnel ([`cloudflared`](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/do-more-with-tunnels/trycloudflare/),
no account needed):

```bash
npm run start:http -- --allow-origin https://claude.ai --allow-origin https://chatgpt.com   # terminal 1
cloudflared tunnel --url http://127.0.0.1:3001 --http-host-header 127.0.0.1:3001   # terminal 2
```

Use the printed `https://<random>.trycloudflare.com/mcp` as the URL:

- **Claude on the web:** Settings > Connectors > Add custom connector, paste the URL, no OAuth. In
  a chat, "+" > Connectors > switch it on.
- **ChatGPT:** Settings > Apps & Connectors > Advanced settings > Developer mode on. Then Create,
  paste the URL, Authentication: No authentication. In a chat, "+" > Developer mode > pick it.

**Security:** while the tunnel runs, anyone who has the URL can call the server. There is no login.
TripCanvas only plans from its offline data and stores nothing, but it still runs on your machine
and uses its CPU. Stop both commands with Ctrl-C when you are done, and remove the connector.

Two flags are there because the server is strict by default. It refuses a request whose browser
`Origin` is not localhost, and these apps may send their own: `--allow-origin` (repeatable, or
`TRIPCANVAS_ALLOWED_ORIGINS`, comma-separated) names the ones to accept, and every other origin
is still refused. It also accepts only local `Host` names, so `--http-host-header` makes the tunnel
send one. If a connector fails with "Invalid Origin", add the origin it names.

### DeepSeek Harness

Core DeepSeek Harness (`dsh`) is an MCP client only: add TripCanvas as a stdio MCP server with the
same command and arguments as above (see DeepSeek Harness's docs for where the entry goes), and
the tools and their text replies work. The interactive view does not render in core `dsh`.

The community host plugin [`dsh-mcp-apps`](https://www.npmjs.com/package/dsh-mcp-apps) (0.3.1)
renders MCP App views. From reading its code (not run with TripCanvas): it drops a result's `_meta`
but keeps `structuredContent`, which is what this view draws from, so the first itinerary should
show. Every change you make in the view (tier, pace, days, removing or pinning a stop, export) is a call from the view to the
server, and the plugin denies those by default; set `allowAppToolCalls` to `'allow'` or
`'approve'` for this server to use them. When the chat app refuses one, the view says so, that
nothing changed, and what to ask the assistant instead ("re-plan with the Budget tier").

## Tools

| Tool | What it does | UI |
|---|---|---|
| `plan_trip` | Day-by-day itinerary, route between cities and a budget in three tiers | Globe, itinerary, budget |
| `explore_destinations` | Ranks destinations by month, interests, region and daily cost; with `fromCity` and `maxHours`, the cities reachable by train from there, fastest first | Globe with pins, cards and filters |
| `get_destination` | Full details for one city: climate, costs, sights, tips | Text only |
| `export_trip` | The itinerary as Markdown, a CSV spreadsheet (a header row and one row per stop: day, date, city, country, start and end time, sight id, name, category, mustSee; RFC 4180 quoting, CRLF), a self-contained printable HTML page (inline CSS, no scripts or external resources, every string escaped: title and dates, totals, per person and travel hours, the cost breakdown, each day's sights with times, categories and notes, tips and footer), an iCalendar file with one all-day event per day (the day's sights in the description), a map file (KML, GPX 1.1 or GeoJSON) with a pin per stop and a route per day, or a portable JSON trip file (format `tripcanvas-trip`, version 1: the `plan_trip` arguments that produced the trip, the resolved summary of days, cities and dates, and a sha256 checksum over the normalized payload; deterministic, so the same trip and request give the same bytes) | Text only; also behind the view's buttons |
| `import_trip` | Reopen a saved trip: takes the JSON trip file `export_trip` writes with `format: "json"` as `file` (text) and plans it again through the same engine as `plan_trip`, so a saved trip comes back exactly as it was planned (same days, cities, stops, dates, budget, warnings and id). The file is checked strictly first: at most 131072 UTF-8 bytes and at most 16 levels of nested lists and objects, only the known fields at every level (no unknown keys), every value of the right type and in range for the `plan_trip` arguments, a consistent summary, the sha256 checksum, then the planner's own rules (an unknown city or sight is an error naming it). Returns the same text and `structuredContent` as `plan_trip` plus `imported` (format, version, checksum, bytes, request, summary). A malformed file is a plain error result | Text only |
| `compare_trips` | Two trips side by side: cities, days, all three budget tiers (total and per person), inter-city travel (mode and hours), sights, the must-see sights requested and first-city best months and climate, with a table of the differences (A minus B) | Side-by-side table with the differences highlighted (Classic, Timeline, Compact) |
| `day_trips` | Day trips by train from one city: every covered city within `maxHours` one way (default 2, at most 6), fastest first, with one-way and round-trip hours, the change cities on the route and the top 5 sights | Text only |
| `day_plan` | An hour-by-hour plan for one day: day `day` of a trip from `destinations` (same arguments as `plan_trip`, plus `day`, default 1) or one day in a `city` (with optional `date`). Stops with arrive and depart times, category, entry price, the leg from the previous stop (walk under 1.2 km at 4.5 km/h or transit at 10 min + 22 km/h), and an opening-hours note (closed weekdays, fixed start, best time); lunch and dinner slots from the planner's rules (a noon lunch hour or food stop; a dinner hour before the evening stop or after the last stop); sights usually closed that weekday are dropped and named, and open sights from the same city fill the gaps; also the arrival leg and a day trip's leave-by time | Text only |
| `find_sight` | Find a sight anywhere in the dataset by name or id (case, accents and small typos ignored), optionally narrowed to one `city`: up to 20 matches with id, name, city and country; close suggestions when nothing matches; a query with no letters or digits (only punctuation) is an error asking for a sight name | Text only |
| `nearby_sights` | Sights of other covered cities within `radiusKm` straight-line kilometres of one city's centre (default 150, 1-1000), nearest first, up to `limit` (default 15, at most 50): id, name, city, country, distance in km and train hours where a rail link exists; the city's own sights are left out | Text only |
| `collection` | A themed shortlist of sights across cities: optional `cities` (1-6, default all), `category` or `interest` (the dataset's sight categories and tags), `free` (only $0 entry) and `limit` (1-50, default 20), ranked must-see first then by city and sight name: id, name, city, country, category, a one-line why, entry price and mustSee, grouped by city in the text | Text only |
| `rail_options` | How do I get from city A to city B by rail? Direct train links first, then one-change routes via a hub, fastest first: hours on the rails (direct services plus 45 min per change), distance in km, legs and notes; `from` and `to` are destinations or rail hubs, optional `limit` (1-10, default 5) caps the one-change routes. Same city and no route are plain messages (with what is reachable); the fastest 2+ change route is returned as `fastest`; an unknown city is an error with close matches | Text only |
| `compare_destinations` | 2 to 4 destinations side by side: country, per-person-per-day cost at the budget, mid and luxury tiers (room shared by two), best months, sight count, top 3 sights (category and entry price) and tags, as a Markdown table plus a "Which fits what" summary: cheapest per day (mid tier), most sights, most best months, best months shared by all, shared tags and tags only one carries; duplicates kept once with a note, unknown destination is an error with close matches, fewer than 2 or more than 4 refused | Text only |
| `walking_tour` | A walking loop over one city's sights: `city` (name, id or alias) and optional `hours` budget (0.25-12, default 3) for walking at 5 km/h plus each sight's typical visit time. Starts and ends at the city centre; each step takes the nearest unvisited sight whose leg out, visit time and walk back still fit; at most 8 sights. Per stop: id, name, category, visit hours, leg km and walking minutes; return leg and totals (distance, walking hours, visit hours, total hours); left-out sights with reason (time, cap); the text names what was left out | Text only |
| `phrasebook` | Essential phrases for a destination's main local language(s), from a small offline table (58 languages, 144 countries): 13 phrases (hello, please, thank you, yes, no, excuse me, sorry, goodbye, how much is this, where is the toilet, help, water, food) with local script, romanised reading guide and English meaning; takes `destination` (city name or id, or a country name) | Text only |
| `packing_list` | A packing list from the climate of the months a trip covers: clothing layers by temperature band, rain gear, sun protection and trip basics, each item with the figures behind it (takes the same arguments as `plan_trip`) | Text only |
| `best_months` | Rank the months for a city or a trip, best first, from the monthly climate: average high (18-26°C is comfortable) and rainy days, scored 0-10 with the per-city figures behind each score; optional `months` (1-12) and `days` (default 7) | Text only |
| `suggest_trip` | Where should I go? Ranks up to 5 destinations for a month (1-12 or a name) and optional `days` (1-21, default 7), total `budget` in USD, `travellers` (1-6, default 2), `region` (continent, area or country) and `interests`: score, best-month match, estimated mid-tier cost for the party, budget fit, top sights, one or two suggested cities and a reason | Globe with pins and destination cards, each with a Plan this trip button |
| `fit_budget` | Can I do this trip for $X? Plans the trip at the balanced tier and compares the total for the whole party with a required `budgetUSD`: headroom when it fits, or the gap and up to 5 options that close it (budget tier, budget tier one day shorter, balanced tier one day shorter at a time, balanced tier without the priciest optional sights), each with its new total, whether it fits and the saving (takes the trip arguments of `plan_trip`) | Text only |
| `check_trip` | Does this plan actually work? Plans the trip with the same arguments as `plan_trip` and checks it: `too-packed` (over 10 h of sightseeing, over 8 h at a relaxed pace), `early-start` (before 07:00) and `late-end` (after 22:00), `closed-sight` (closed on its scheduled weekday, with a start date), `empty-day`, `travel-heavy` (over 6 h of inter-city travel in a day), `duplicate-sight`, `must-see-unplaced` and `over-budget` (over `budgetUSD` when given), each with a severity (warning or info) and a message; `ok` is true with no warnings | Text only |
| `plan_gaps` | Where is the plan thin? Plans the trip with the same arguments as `plan_trip` and lays each day out with `day_plan`'s clock, then reports the holes a traveller would notice: `unplanned-time` (30 minutes or more taken by no sight, leg or meal slot, with `start`, `end`, `minutes`), `no-sights`, `no-meals`, `no-lunch` (the meal gap), `no-dinner`, `ends-early` (last sight 30+ min before the 18:00 evening hold), `closed-sight`, `sight-unplaced` (dropped past midnight) and `must-see-unplaced`, each with a message; `days`, `daysWithGaps`, `unplannedMinutes` and `counts` by code | Text only |
| `optimize_order` | What is the best order to visit these cities? Takes 2 to 8 cities (names or ids, resolved like `plan_trip`), optional `days` (default 7), `travellers` (1-6, default 2), `start` (a city from the list to start at), `roundTrip` (default false) and `pace`. Costs every pair with the planner's leg builder (train, flight or drive; balanced mid-tier cost), checks every order (8! = 40,320 at most) and returns the least-total-travel-time order, ties broken alphabetically, against the order given: both orders' hours and cost, the saving in hours and for the party in USD (per person too), and each leg's mode and hours; says so when the given order is already the best | Text only |
| `budget_breakdown` | Where the money goes for a trip: the five budget categories with amount and % of the total (largest first), the total per person and per person per day, the per-city totals and the other two tiers (takes the same arguments as `plan_trip`, plus an optional `tier`) | Text only |
| `split_costs` | Split a trip cost among travellers in integer cents: a `total` or a list of named `categories` (summed), `travellers` as names (list or text) or a count (numbered Traveller 1, Traveller 2, ...), optional custom weights `shares` (unlisted count as 1, weight 0 pays nothing) and optional `paidBy` (who paid how much; must add up to the total). Each traveller's share, paid and balance (owes, is owed or settled) plus the settle-up transfers (largest debtor to largest creditor first, at most one fewer than travellers with a balance); leftover cents go to the largest fractional remainders, ties to the earlier traveller | Text only |
| `starter_itineraries` | Ready-made example trips a new user can start from: 9 named itineraries across all six regions (Classic Japan 8 days Tokyo → Kyoto → Osaka, Vietnam north to south 10 days, Italy's big three 9 days, Central Europe by rail 8 days, Morocco's imperial cities 8 days, Peru: Lima and the Andes 7 days, Eastern Canada 8 days, Jerusalem and Petra 6 days, Australia's east coast 10 days), each with its cities in visit order, days, a one-line pitch, the months that are best for every city (from the dataset's climate) and the `plan_trip` arguments to plan it; optional `id` (id or name, small typos read), `region` (asia, europe, americas, africa, middle-east, oceania) and `maxDays` (1-60); every city is resolved from the shipped dataset | Text only |

Every tool also returns a plain-text summary, so hosts without MCP Apps support still get a useful
answer. See [docs/EXAMPLES.md](docs/EXAMPLES.md) for real tool output.

`plan_trip` and `export_trip` take `travellers`, the party the budget is priced for: a whole number
from 1 to 6 (see [How planning works](#how-planning-works)). `travelers` is the older spelling of
the same argument and still takes 1 to 12; `travellers` wins when both are given. With neither, the
plan is for two, exactly as it always was.

`plan_trip` and `export_trip` also take `mustSee`, up to 12 sight names or ids ("Colosseum",
"rome-colosseum", "Golden Pavilion"): accents, small typos and the parts of a combined name are
matched like city names. Every must-see is scheduled in its city and flagged `mustSee: true` on its
stop, the text summary lists them, and the view marks them "Must-see". A sight in a city the
request did not name brings that city in at the end of the trip and says so in the notes; a sight
not in the dataset is an error naming the text. A must-see closed on its only available day stays
in with a clear note, and is moved to an open day when the city has one. One that cannot fit even
on a day of its own adds a day in its city, and the notes say so.

`plan_trip` and `export_trip` also take `avoid`, up to 24 sight names or ids and/or city names
("Colosseum", "rome-colosseum", "Porto"): sights are matched like `mustSee` (accents, small typos
and the parts of a combined name), cities like `destinations`. An avoided sight never appears in
any day. An avoided city is left out of the trip and the notes say so; a city whose every sight
was avoided is dropped too and said so. The text summary adds a `Left out:` line, and
`structuredContent` carries `avoid` (the resolved sight and city ids, echoed in `request.avoid` for
a re-plan) and `leftOut` (the cities and sights left out, each with a reason). Text that matches
neither a sight nor a city is an error naming it, and a sight that is both `mustSee` and `avoid` is
an error naming it too. With no `avoid` the output is byte-identical to before.
`plan_trip` and `export_trip` also take `returnToStart` (boolean, default false): come back to where
you started. On a trip with two or more cities the last leg travels from the final city back to the
first, with the same mode and alternatives as the way out; it joins `legs` (flagged `return: true`),
the between-cities budget, the per-person and per-city figures, the CO2 and distance totals, and
the last day as `returnTravel`. The text summary shows it on the last day as
`[return train to Tokyo from Kyoto, about 2.7 h]`, and the Markdown, HTML, calendar and KML exports
carry a `Return: ...` line on that day. A single-city trip has nothing to return from and says so
in the notes; the view does not draw the return leg but echoes `returnToStart` so a re-plan keeps it.

`compare_trips` takes two `plan_trip` requests as `a` and `b` (both required) and plans each with
the same engine, so its figures match what `plan_trip` answers for that request: each side reports
its cities in order, days, the budget for each of the three tiers as a total and per person,
inter-city travel (mode and hours), the number of sights, the must-see sights the request listed
(`mustSee`, names, additive and empty when none were asked for) and a short best-month and climate
note for the first city. Differences are A minus B — a negative budget difference means A is
cheaper — and the headline picks who is cheaper per person per day (mid tier) and in total, who
has more inter-city travel time and more sights. If one side cannot be planned, the error names it
(`Trip A:` or `Trip B:`); validation errors point at `a` or `b`. The tool points at the view: the
comparison is drawn as a side-by-side table with the differences highlighted (signed difference
cells, a Lower tag on the cheaper side of each price row, the headline differences, the first-city
notes) in all three layouts; the plain-text table stays for hosts without MCP Apps.

`day_trips` takes `city` (a name, id or alias, resolved like any city name; a name not in the
dataset is an error with close matches) and optional `maxHours`, the longest one-way train time in
hours from 0.5 to 6 (default 2). It lists every covered city the rail graph reaches from there
within the limit, fastest first, each with `hours` on the rails, `roundTripHours` (twice the
one-way time: the outbound and return legs), `route` (the change cities, empty for a direct
train) and `sights` (the city's top five sights, most iconic first, with their ids). A city with
no rail links, or nothing within the limit, is an empty list with a note, not an error. The rail
graph holds typical durations, not a timetable, so the text assumes a same-day return and says to
check the timetable for the first and last train.

`find_sight` takes `query` (a sight name or id, or part of one, 1 to 60 characters) and an optional
`city` (a name, id or alias, resolved like any city name; a city not in the dataset is an error
with close matches). It searches every sight's name and id across all 202 cities, ignoring case,
accents and punctuation (`Sacre Coeur` finds "Sacre-Coeur and Montmartre" in Paris and "Sacré-Cœur
Cathedral" in Algiers) and tolerating small typos the way `mustSee` does (`Coloseum`, `Eifel
Tower`). Exact names and ids rank first, then the parts of a combined name, prefix and substring
hits, then typos; ties go by city name. It returns up to 20 matches as a numbered list, each with
the sight id, name, city and country (`1. Louvre Museum (paris-louvre), Paris, France.`), and
`structuredContent` is `{ query, city, matches }` with `city` null when every city was searched.
With no match the text says so and names up to three close sights (`No sight matches "Louvre
Pyramid". Did you mean: ...?`); when the city has none, the suggestions come from the whole dataset
and name the city. A query with no letters or digits (`%`, `...`, an emoji) is refused with
`Give a sight name or id to search for, for example Louvre.` instead of matching every sight;
punctuation around real letters still searches (`louvre!` finds the Louvre). The dataset has no
per-sight transit directions, so no "how to get there" hint is given.

`nearby_sights` takes `city` (a name, id or alias, resolved like any city name; unknown is an
error with close matches), optional `radiusKm` (1 to 1000, default 150) and optional `limit` (1
to 50, default 15). It lists the sights of every other covered city within that straight-line
(haversine) distance of this city's centre, nearest first, and leaves the city's own sights out.
Each sight has `id`, `name`, `city`, `country`, `distanceKm` (straight-line from the centre, to
0.1 km) and `trainHours`, the one-way time on the rail graph when a link exists between the two
cities (omitted when none does). The text is a numbered list (`1. Minoo Park and Waterfall
(osaka-minoo-park), Osaka, Japan. 32.2 km from Kyoto, 0.5 h by train.`), `structuredContent` is
`{ city: { name, country }, radiusKm, sights }`, and nothing in range is an empty list with a
message, not an error. It has no view.

`collection` builds a themed shortlist of sights across cities. It takes optional `cities` (1 to
6 names or ids as a list or text, resolved like destinations; omit for all 202 cities), optional
`category` (one of the dataset's sight categories) or `interest` (one of its tags) — case and a
simple plural are accepted, anything outside the vocabulary is an error listing the accepted
words — optional `free` (only sights whose entry cost is $0 where the data has a price) and
optional `limit` (1 to 50, default 20). Matching sights are ranked deterministically: must-see
first (one of the first three sights listed for its city in the dataset, the same top-three rule
`suggest_trip` uses), then by city name and sight name. Each sight has `id`, `name`, `city`,
`country`, `category`, `description` (its blurb, or its tags when it has no blurb),
`price` (per-person entry cost when the data has one) and `mustSee`. The text is grouped by city
with one bullet per sight (`- Fushimi Inari Taisha (kyoto-fushimi-inari), temple, must-see, free —
...`), and `structuredContent` is `{ query: { cities?, category?, interest?, free, limit }, total,
count, sights }`. An unknown city, category or interest is a clear error; no matching sights is
an empty list with a `No sights match` message, not an error. It has no view.

`rail_options` answers "how do I get from city A to city B by rail?" from the shipped rail graph
only (145 sourced direct links over 69 station nodes). It takes `from` and `to` — a destination
name, id or alias, or a rail hub on the graph (Frankfurt, Verona, Hamburg, Vigo, Visp, Tsuruga,
Delhi, Taichung, Tainan, Kaohsiung, Hualien) — and optional `limit` (1 to 10, default 5), which
caps the one-change routes and never the direct links. `options` holds the direct links first, then
up to `limit` one-change routes via every hub with a direct link to both cities, fastest first (ties
by hub name); each option has `changes` (0 or 1), `via`, `legs` (`{ from, to, hours, km }`), `hours`
(the direct services plus 45 min per change, no station access), `km` (the legs' straight-line
city-centre distances summed) and `notes` (where to change, how much faster or slower it is than
the direct service, whether the change is a hub). The text is one numbered line per option
(`1. Direct: London to Paris, 2.3 h, 344 km. No change of train.`,
`2. One change at Brussels: London to Brussels (2 h), then Brussels to Paris (1.4 h); 4.2 h on the
rails including 45 min for the change, 582 km. ...`), then the notes and the rail caveat.
`structuredContent` is `{ kind: "rail-options", status, from, to, limit, options, totalOneChange,
fastest?, notes? }` plus `dataQuality`. `status` is `ok` (at least one direct or one-change
option), `changes-only` (no direct or one-change route, but the graph has a route with two or more
changes, returned as `fastest`), `no-route` (different rail networks, or a city not on the rail
network: the notes say what the dataset carries and which places the rail graph reaches from each
end) or `same-city` (a plain message, not an error). When a multi-change route is quicker than
every direct or one-change route (for example Munich to Naples: two changes via Verona and Florence
in 11.2 h against one change at Venice in 14.8 h), `fastest` carries it and the notes say so. An
unknown city is a clear error with close matches. Every leg is a link in the rail graph with its
sourced duration; nothing is invented. It has no view.
`compare_destinations` puts 2 to 4 destinations side by side. `destinations` takes names or ids, a
list or text like "Berlin, Tokyo and Porto" (split on commas, semicolons, ampersands, plus signs
and "and"), each resolved with `resolveDestination` like `plan_trip`: ids, names, aliases and small
typos work, a typo or a country (which resolves to its best-covered city) is noted, and an unknown
destination is an error with close matches (`Not in the TripCanvas dataset yet: Atlantis. Did you
mean: Athens, Lucerne, Tunis?`). A destination given twice (by name, id, alias or country) is kept
once with a note; if fewer than 2 different ones remain that is an error, and fewer than 2 or more
than 4 inputs are clear errors. For each destination it reports `id`, `name`, `country`, `region`,
`perPersonPerDayUSD` (`budget`, `mid` and `luxury`; the `dailyPerPerson` figure `get_destination`
shows, a room shared by two plus any nightly visitor fee), `bestMonths`, `bestMonthsText`,
`sightCount`, `topSights` (the first three sights the dataset lists for it, each with `id`,
`name`, `category` and `price` when the data has one — the same top-three rule `suggest_trip` and
`collection` use) and `tags`. The text is a Markdown table (one column per destination, a pipe in
a name escaped) and a "Which fits what" summary: the cheapest per person per day at mid tier
(ties named), the most sights, the most best months, the best months shared by all, shared tags
and the tags only one destination carries. `structuredContent` is `{ kind:
"compare-destinations", destinations, fits: { cheapestPerDay, mostSights, mostBestMonths,
sharedBestMonths, sharedTags, uniqueTags }, notes? }`. It has no view.
`walking_tour` builds a walking loop over one city's sights. It takes `city` (a name, id or alias,
resolved like destinations; unknown is an error with close matches) and an optional `hours`
budget (0.25 to 12, default 3) for the whole loop: starting and ending at the city centre (the
dataset's `lat`/`lon`), it takes the nearest unvisited sight from the current point whose leg out,
typical visit time (the sight's `durationHours`) and walk back to the centre still fit, until no
sight fits or the cap of 8 stops is reached. Distances are straight-line (haversine) from the
shipped coordinates at 5 km/h; every leg is reported in kilometres (to 0.01) and whole minutes,
the return leg is reported too, and `totals` gives the sights, total distance, walking hours,
visit hours and total hours (walking plus visits, never over the budget). Each stop is `{ id,
name, category, visitHours, walkKm, walkMinutes }`; `leftOut` names every other sight with its
reason (`time`, `limit` for the 8-sight cap, or `no-coordinates`). The text is a header
(`Walking tour of Rome, Italy: 3 sights, 4.31 km on foot, 0.86 h walking + 2 h at sights = 2.86 h
of a 3 h budget.`), `Start and end: Rome centre (41.9028, 12.4964).`, one numbered line per stop
(`1. Trevi Fountain (rome-trevi-fountain), landmark, 0.5 h visit. 1.1 km, 13 min walk from Rome
centre.`), the return leg, the left-out line, the distance note and the disclaimer.
`structuredContent` is `{ city: { id, name, country }, hours, speedKmh, start, end, stops,
returnLeg?, totals, leftOut, notes? }`. A city with no sights is an empty tour with a note; a
budget too small for any sight is an empty tour whose note names the quickest round trip and the
smallest budget that works, not an error. It has no view.

`day_plan` lays out one day hour by hour. Give `destinations` with `day` (1 to the trip's length,
default 1; any `plan_trip` argument such as `days`, `startDate`, `pace`, `interests`, `mustSee`,
`avoid`, `travelMode`, `excludePois` or `order` works) for a day of a planned trip, or `city` (a
name, id or alias) with an optional `date` for one day in a city. The trip is planned with the
same engine and that day is timed with the planner's own rules: it starts at 09:00 (or when you
are free after an arrival journey), morning sights come first, an hour is left around noon for
lunch, evening sights start no earlier than 18:00 (nightlife 20:00), and a day trip starts when
you get there and carries its leave-by time. Each stop is `{ poiId, name, category, arrive,
depart, durationHours, costUSD, slot, neighborhood?, blurb, mustSee?, leg?, hoursNote?, meal? }`:
`leg` is `{ from, to, fromId, toId, km, mode, minutes }` (on foot under 1.2 km at 4.5 km/h,
otherwise transit at 10 min + 22 km/h, straight-line), and `hoursNote` carries the dataset's closed
weekdays, fixed start time and best time of day. `meals` holds the lunch and dinner slots on the
same 5-minute clock: the one-hour lunch gap before a noon sight (or a food or market stop at noon,
`kind: "stop"`) and a dinner hour before the evening stop (the evening hold) or after the last
stop from 18:00; a slot never starts before the leg from the previous sight arrives, and a dinner
before the evening stop is shown only when at least 30 minutes are left. No lunch is shown at or
after 18:00: a food or market stop the evening hold puts at 18:00, or the planner's noon gap
landing at dinner time, keeps the planner's clock but gets no lunch slot. When the day is dated,
sights usually closed on that weekday are dropped from the day and named under
`dropped` (`reason: "closed"`, with the weekday; a must-see closed on its only day included), and
the next open sights from the same city fill the gaps (each replacement noted); sights that would
run past midnight are dropped too (`reason: "time"`, whether the planner or the day plan leaves
them out, with `(must-see)` when one was asked for). Without a date nothing is dropped and the
notes say closing days were not checked. A `city` that names more than one place (for example
"Rome and Florence") is an error pointing at `destinations`. `structuredContent` is `{ kind:
"day-plan", mode ("trip-day" or "city-day"), city, day, totalDays, date?, weekday?, pace, title,
startsAt, endsAt?, stops, meals, walkKm, sightseeingHours, costUSD, travel?, returnTravel?,
dayTrip?, dropped,
notes }` plus `dataQuality`. It has no view; only what the dataset supports is shown (no opening
hours beyond closed weekdays and fixed start times, no ticket availability, no seasonal
closures).

`split_costs` divides a trip cost among travellers in integer cents. Give the cost as `total` (a
number or text such as "$1,200.50", 0 to $10,000,000, at most two decimal places) or as
`categories` (1 to 20 `{ name?, amount }` parts whose amounts are added up), not both; give
`travellers` as names (a list or text like "Ana, Ben and Cy") or a count (numbered Traveller 1,
Traveller 2, ...; 20 at most; names must be different, and case and spacing are ignored when
matching the maps). Optional `shares` sets custom weights by traveller name (0 to 1,000,000 with
at most six decimal places; a traveller not listed counts as 1, weight 0 pays nothing), so
`{"Ana": 2}` is a 2:1:1 split and `{"Ana": 50, "Ben": 30, "Cy": 20}` is 50/30/20. Optional
`paidBy` says how much each traveller has already paid (unlisted pay 0) and must add up to the
total — anything else is an error showing both amounts and the gap. Every share is `floor(total ×
weight / sum of weights)` in integer cents (BigInt arithmetic, exact to the cent even at the
$10,000,000 cap), and the leftover cents go one each to the largest fractional remainders, ties
to the earlier traveller in the list, so the shares always add up to the total: $100 among three
is $33.34, $33.33 and $33.33. `structuredContent` is `{ totalCents, totalUSD, categories?:
[{ name, cents }], travellers: [{ name, weight, shareCents, paidCents, balanceCents, status }],
paymentsRecorded, transfers: [{ from, to, cents }] }` plus `dataQuality`; `balanceCents` is
`paidCents - shareCents` (negative owes, positive is owed, 0 settled) and `status` is `owes`,
`owed` or `settled`. With `paidBy` the answer adds the settle-up transfers: while anyone owes,
the largest debtor pays the largest creditor (ties to the earlier traveller) until one is
cleared — at most one transfer fewer than travellers with a balance. Without `paidBy` nobody has
paid: each traveller owes their share and `transfers` is empty. The text lists the header (total,
travellers, "equal shares" or the weights), the categories when given, one line per traveller
(`- Ben: share $33.33, paid $0 — owes $33.33`), the transfers (`- Ben pays Ana $33.33`) or why
there are none, and the note on cents. It has no view.
`phrasebook` takes `destination` (a city name, id or alias, resolved like `plan_trip`; a country
name picks its best-covered city and the notes say so) and returns the table's essential phrases
for that country's main local language(s): 13 phrases (hello, please, thank you, yes, no, excuse
me, sorry, goodbye, how much is this, where is the toilet, help, water, food), each with the
English meaning, the local script and a simplified romanised reading guide (a note flags register
or dialect where it matters). The table is `data/phrases.json`: 58 languages, 144 countries, 142
with an entry and 2 without (Bhutan and Ethiopia). Multi-language countries list every language
the table has, primary first (`structuredContent.languages`: `{ code, name, nativeName, script,
phrases: [{ id, english, local, romanization, note? }] }`), with the country's `countryNote` and
any `notCovered` local languages; a country without an entry returns `covered: false`,
`languages: []` and its `notCovered` languages, not an error. `structuredContent` is
`{ destination: { id, name, country }, country, covered, languages, notCovered?, countryNote?,
notes? }`; an unknown destination is an error with close matches. It has no view.
`packing_list` takes the same arguments as `plan_trip` and plans the trip with the same engine,
then reads the dataset's monthly climate for the months each city's days fall in (a stay that
crosses into a new month is read for both). Clothing layers follow the average high — warm above
24°C, mild 14 to 24°C, cool 5 to 14°C, cold below 5°C — rain gear joins when a month has 10 or
more rainy days (with waterproof shoes from 15), sun protection when a month is hot (28°C or
more) or warm and sunny (above 24°C with 6 rainy days or fewer), and trip basics come from the
plan: days, cities, pace and travellers. The answer is one bullet list, each item with a short
`why` citing the temperatures and rainy days it comes from, and `structuredContent` carries
`days`, `cities` (one `{ city, month, avgHighC, rainyDays }` per city and month covered) and
`categories` (`{ name, items: [{ item, why }] }`). It needs a `startDate` or `month`; a month with
no climate data is an error naming the city and the month. It has no view.
`budget_breakdown` takes the same arguments as `plan_trip` plus an optional `tier` (`budget`,
`mid` or `luxury`), plans the trip with the same engine and reads its budget — nothing is
recomputed. Omit `tier` to use the tier `plan_trip` would pick (`style`, then the best tier
`budgetUSD` covers, otherwise mid); give it to override that choice. It returns the total,
`perPerson` and `perPersonPerDay`, the five categories with their `amount` and `percent` of the
total sorted largest first (`Stay`, `Food`, `Local transport`, `Activities`, `Between cities`;
ties keep that order), the per-city totals and `alternatives`, the total in every tier (the same
map `plan_trip` returns). The text is a compact table (`| Category | Amount | % of total |`),
one line per city and the other two tiers. `structuredContent` is `{ tier, total, perPerson,
perPersonPerDay, categories: [{ name, amount, percent }], byCity: [{ name, total }],
alternatives }`. Every `plan_trip` error and validation rule applies unchanged, and an unknown
tier is refused. It has no view.

`best_months` takes `cities` (1 to 6 city names or ids, as a list or text like "Tokyo and Kyoto",
resolved like destinations; an unknown city is an error with close matches), optional `months`
(1-12, to rank only those months) and optional `days` (1 to 60, default 7, the trip length the
answer is framed for). For every month it scores each city from the dataset's average high and
rainy days — 10 minus 0.5 per °C outside the comfortable 18-26°C band and 0.25 per rainy day,
never below 0 — and takes the mean across the cities, rounded to one decimal. The months come
back best first (ties in calendar order), each with the per-city `avgHighC` and `rainyDays` that
produced the score; the text is a numbered list (`1. November — Tokyo 17°C, 8 rainy days; Kyoto
17°C, 7 rainy days; score 7.6/10`), the best month line and the scoring rule, and
`structuredContent` is `{ cities, months }`. It has no view.

`suggest_trip` answers "where should I go?" from constraints: `month` (1-12 or a name such as
October or Oct, required), optional `days` (1 to 21, default 7), total `budget` in US dollars
for the whole trip, `travellers` (1 to 6, default 2), `region` (a continent or area such as
Europe, or a country such as Japan; an interest word such as beach is read as an interest) and
`interests` (a list or text, mapped onto the dataset's tags like `explore_destinations`; only
destinations matching at least one are kept). Each destination is scored from the month's
climate (0-10, the `best_months` rule) plus 5 when the month is among its best months (2 next to
one), 3 per matched destination tag or 1.5 per matched sight tag, and up to 2 for budget
headroom. The estimated cost is the mid-tier (`mid`) `plan_trip` total for the suggested cities
for those days and travellers; from 4 days a second city joins when a train links one. A budget
filters out destinations that do not fit; if none fit, the cheapest come back marked over
budget with a note. Up to 5 destinations come back, higher score first then by name, each with
`id`, `name`, `country`, `region`, `score`, `bestMonth`, `bestMonths`, `estimatedCost`,
`budgetFit` (true, false, or null without a budget), `sights`, `cities`, `reason` and the
destination's `lat` and `lon`; the text is a numbered list that repeats the same reason. In the
view the suggestions are cards pinned on the globe, one per destination, each with the name and
country, an estimated-cost chip, a Within budget / Over budget chip when a budget was given, the
reason, the top sights and a **Plan this trip** button. The button calls `plan_trip` for that
destination with the suggest call's `days`, `travellers`, `month`, `interests` and `budget`
(`budgetUSD`), at the `mid` tier the estimate was quoted at; if the chat app refuses the call the
view says so and what to ask in the chat instead. An unknown month, bad input or an unknown
region is an error with a clear message.

`fit_budget` answers "can I do this trip for $X, and what would it take?" It takes the trip
arguments of `plan_trip` (`destinations`, `days`, `travellers`, `pace`, `interests`, `mustSee`,
`avoid`, `returnToStart`, `startDate`, `month`) plus a required `budgetUSD`, the target total for
the whole group (a positive number, or text such as `"$2,500"`). It plans the trip at the
balanced (`mid`) tier with `planTrip` and compares that total with the target. At or under it,
`fits` is true and `headroom` is the difference (with `perPersonHeadroom` for the party); over,
`gap` is how far over the trip is and `options` lists up to five changes, each re-planned by
`planTrip`, with `kind`, `label`, `changes`, `total`, `perPerson`, `saving`, `perPersonSaving`
and `fits`: `budget-style` (the `budget` tier for the same trip), `budget-shorter` (the budget
tier with one day fewer, never below the cities' minimum days), `mid-shorter` (the balanced tier
with days dropped from the longest city one at a time until it fits or the minimums are reached)
and `mid-drop-sights` (the balanced tier with the most expensive optional paid sights left out
through `avoid` until it fits or none are left, offered only when that costs less than the
balanced plan — leaving a sight out can let a lower-ranked but pricier one take its place; must-see
sights and the caller's own `avoid` are kept). A cheaper month is not offered because the dataset
has no month-by-month prices; a note
says so. `structuredContent` is `{ kind, target, total, perPerson, gap, perPersonGap, headroom,
perPersonHeadroom, fits, travellers, days, cities: [{ id, name, days }], options }` (plus `notes`
when over budget). Invalid budgets and unknown cities are clear errors. It has no view.

`check_trip` answers "does this plan actually work?" It takes the same arguments as `plan_trip`
(`destinations`, `days`, `startDate`, `month`, `pace`, `travellers`, `interests`, `mustSee`,
`avoid`, `budgetUSD` and the rest), plans the trip with `planTrip` and checks that plan against
the data the planner already reads. Every issue carries `severity` (`warning` or `info`), `code`,
a short `message` naming the day or sight, and where it applies `day` and `sight`:

- `too-packed` (warning): a day whose sightseeing (the sum of its stop durations) is more than
  10 hours, or more than 8 hours at a relaxed pace — too packed for the pace.
- `early-start` (info) and `late-end` (info): a day whose first stop starts before 07:00, or whose
  last stop ends after 22:00.
- `closed-sight` (warning): a sight usually closed on the weekday it is planned, from the
  dataset's closure days. Only checked when a `startDate` is given; the planner moves sights off
  closed days where it can, so this fires when it could not (or a custom `order` kept it there).
- `empty-day` (info): a day with no sights at all (a travel day or an open day).
- `travel-heavy` (warning): more than 6 hours of inter-city travel on one day (the arrival leg
  plus a return leg when both fall on that day).
- `duplicate-sight` (warning): the same sight on two days, or twice on one day.
- `must-see-unplaced` (warning): a `mustSee` the planner resolved but could not place on any day
  (the same fact its own warnings report).
- `over-budget` (warning): when `budgetUSD` is given and the planned total is over it (planned
  as for `plan_trip`: with no `style`, the planner picks the best tier that fits, so this fires
  when even the cheapest tier is over, or when the `style` asked for is over).

Only what the existing data supports is checked: opening hours beyond the closed weekdays, ticket
availability, seasonal closures, crowds and day-trip driving hours are not in the dataset and are
not checked. The plain text starts with the one-line summary (`0 warnings, 0 info — the plan
works.` when there are no warnings, or `1 warning, 1 info — fix these before booking.`), then
lists the issues grouped by day and a `Trip` group for the whole-trip ones, then the data note.
`structuredContent` is `{ kind, ok, counts: { warnings, info, total }, issues: [{ severity,
code, message, day?, sight? }] }`, with `ok` true when there are no warnings (`info` issues do not
fail the plan). A clean trip returns `ok: true`, an empty `issues` list and `counts` all zero.
Unknown cities and bad input are errors as for `plan_trip`. It has no view.
`plan_gaps` answers "where is the plan thin?" It takes the same arguments as `plan_trip`, plans
the trip with `planTrip` and lays each day out with the clock `day_plan` uses (`timeDayDetailed`:
09:00 start or when free after the arrival journey, the planner's noon lunch hour, evening sights
held to 18:00 and nightlife to 20:00, dinner before an evening sight or from 18:00 after the last,
the walk or transit leg between stops and a day trip's drive out and back), on the plan's own
sights. It then reports the holes a traveller would notice — every time and minute is read from
those results, with no estimates added. Each gap has a `code`, a `message` naming the day and city
(or the sight), and where they apply `day`, `start`, `end`, `minutes` and `sight`:

- `unplanned-time`: a free stretch of at least 30 minutes inside a day, between the day's start
  and the end of its last stop or meal slot, taken by no sight, leg or meal slot. Carries `start`
  and `end` (HH:MM) and `minutes`; the message names what it comes after and before (for example
  `Day 2 in Tokyo has 1 h 16 m unplanned, 15:44–17:00 (after Harajuku and Omotesando, before
  dinner).`). The planner's lunch gap and dinner hour are planned meal time, not gaps; an evening
  sight or dinner held to 18:00 (or a nightlife sight held to 20:00) leaves the stretch before it
  unplanned.
- `no-sights`: a day with no sights booked — a travel day (`Day 4 in Kyoto has no sights: travel
  day from Tokyo.`) or an open day (`Day 9 in Abidjan has no sights booked.`).
- `no-meals`: a day with no meal slots at all (an open day, or a day whose one long sight leaves
  no room for a noon lunch hour or a dinner hour).
- `no-lunch`: the meal gap — a day with sights that starts before lunchtime (13:30, when the
  planner's noon rule is off) and has no lunch slot: the last sight ends before noon, every sight
  is reached before noon, or the noon stop is a food or market stop held to 18:00 by the evening
  rule.
- `no-dinner`: a day with sights and no dinner slot (the last sight ends after 22:57, too late
  for the planner's 1-hour dinner before midnight).
- `ends-early`: the last sight ends at least 30 minutes before the planner's 18:00 evening hold
  (`end` and `minutes`).
- `closed-sight`: a sight usually closed on its scheduled weekday (the same check and message
  `check_trip` gives; only when a `startDate` is given).
- `sight-unplaced`: a sight the planner dropped from a day because it would run past midnight
  (`day` and `sight`).
- `must-see-unplaced`: a `mustSee` the planner could not place on any day (no `day`; listed
  under `Trip`).

`days` is the number of days in the plan, `daysWithGaps` how many have a gap, `unplannedMinutes`
the sum of the `unplanned-time` gaps, and `counts` is `{ total, byCode }` with every code present
(zero when none). Gaps come in day order, then the whole-trip ones; within a day in the fixed
order above and in time order for unplanned stretches. The plain text starts with the one-line
summary (`0 gaps in 3 days — the plan has no holes to fill.` or `5 gaps in 3 days — 3 days with
gaps: 1 closed-sight, 3 unplanned-time (5 h 58 m), 1 ends-early.`), then lists the gaps under
each day and a `Trip` group, then the data note. `structuredContent` is `{ kind: "plan-gaps",
days, daysWithGaps, unplannedMinutes, counts, gaps }`. A plan with no holes returns zero counts,
an empty `gaps` list and the line `No gaps found.` Unknown cities and bad input are errors as for
`plan_trip`. It has no view. `check_trip` is about overload (too packed, too long a day, over
budget); `plan_gaps` is about holes — where the two meet (an empty day, a closed sight, an
unplaced must-see) they report the same fact.
`optimize_order` answers "what is the best order to visit these cities?" It takes `cities` (2 to 8
names or ids, as a list or text like "Florence, Rome and Venice", resolved like `plan_trip`),
optional `days` (1 to 60, default 7, framing only), `travellers` (1 to 6, default 2, the party
the cost saving is priced for), `start` (a city from the list the best order must begin at),
`roundTrip` (boolean, default false: after the last city, travel back to the first) and `pace`
(framing only, default balanced). Every ordered pair of cities is costed with the planner's own
leg builder (`buildLeg` at the balanced tier: the same train-or-flight choice, hours and
per-person cost `plan_trip` uses; a short hop by road). Every order is checked — at most 8! =
40,320 for 8 cities, 7! = 5,040 with a `start` city — and the least total travel time wins, ties
broken alphabetically (then by id), so the answer never depends on the order the cities were
listed in. The order the caller gave is compared with it: when `start` is given and the caller's
list does not begin there, the caller's order is rotated to begin at that city (the same cycle on
a round trip) and a note says so. `inputTravelHours` and `bestTravelHours` are sums of the leg
hours (one decimal), `savingHours` is their difference (never below 0), and `savingCostUSD` is
the whole-party difference at the mid tier (`savingCostPerPersonUSD` per person; negative when the
quicker order costs more). `legs` are the best order's legs with their `mode`, `hours` and
per-person `costUSD`, the return leg of a round trip last and flagged `return`. The text gives
both orders with hours and cost, the saving (or says the given order is already the best, or as
fast as the best), each leg's mode, hours and cost, and the tie rule.
`structuredContent` is `{ kind, inputOrder, bestOrder, inputTravelHours, bestTravelHours,
savingHours, savingCostUSD, savingCostPerPersonUSD, inputCostUSD, bestCostUSD, legs, roundTrip,
travellers, days, pace, start?, notes? }`. Unknown cities, fewer than 2 or more than 8 cities, a
`start` city not in the list and out-of-range `days`, `travellers` or `pace` are clear errors. It
has no view.

`starter_itineraries` lists the ready-made starter itineraries in `data/starter-itineraries.json`:
9 named example trips across all six regions (Classic Japan, 8 days: Tokyo → Kyoto → Osaka;
Vietnam north to south, 10 days; Italy's big three, 9 days; Central Europe by rail, 8 days;
Morocco's imperial cities, 8 days; Peru: Lima and the Andes, 7 days; Eastern Canada, 8 days;
Jerusalem and Petra, 6 days; Australia's east coast, 10 days). Each is `{ id, name, pitch,
region, days, destinations: [{ id, name, country }], plan: { destinations, days }, bestMonths }`:
the cities in visit order (resolved from the dataset, never invented), the days the trip takes,
a one-line pitch, the months that are among the dataset's best months for every city on the trip
(empty when the cities share none, as Lima and Cusco do) and `plan`, the arguments to give
`plan_trip`. `structuredContent` is `{ kind: "starter-itineraries", query, total, count,
itineraries }` plus `dataQuality`. Every optional filter narrows the list: `id` (an id or name,
case, accents and hyphens folded, a small typo read when one starter is clearly closest; a name
that matches none is an error with close matches), `region` (`asia`, `europe`, `americas`,
`africa`, `middle-east` or `oceania`, with a leading "the" and "Middle East" accepted; anything
else is an error listing the regions) and `maxDays` (1 to 60). No match is an empty list with a
message, not an error. The MCP prompt `starter-trip` (optional `itinerary` and `details`) asks
the model to call `starter_itineraries`, pick one and pass its destinations and days to
`plan_trip`. It has no view.

`export_trip` with `format: "json"` writes a portable trip file, and `import_trip` reopens it. The
file is a JSON object with exactly five fields: `format` (`"tripcanvas-trip"`), `version` (`1`),
`request` (the `plan_trip` arguments that produced the trip, in the schema's own key order — plus
the live server's optional `currency`, which never changes the plan), `summary` (the resolved
plan: title, `totalDays`, travelers, pace, budget tier, `startDate`/`endDate` when dated,
`totalCostUSD`, the cities with id, name, country and days, and each day with its date, city and
stop count) and `checksum` (`sha256:` and the digest of the canonical JSON — keys sorted at every
depth — of the first four fields). No clock, randomness or network goes into it: the same trip and
request always give the same bytes, and the file is pretty-printed with two-space indentation.
`import_trip` takes `{ "file": "<the whole file as text>" }`, reads nothing else and calls
`planTrip` on the `request` it carried. It is read-only (`readOnlyHint: true`, `openWorldHint:
false`) and has no view. Before anything is planned it checks, with a plain error result instead of
a crash: the file is text of at most 131072 UTF-8 bytes; at most 16 levels of nested lists and
objects (a hostile `[[[[...` file is refused by name, not by a stack overflow); valid JSON and a
JSON object; exactly the five fields (no missing, no unknown key, including inside `request`,
`summary` and their nested objects); `format` and `version`; the checksum format and value; every
`request` value against the same types, limits and enums as the `plan_trip` tool schema (1 to 60 days, 1 to 6 `travellers`,
1 to 12 `travelers`, 1 to 12 cities, 40 interests, 200 `excludePois`, 12 `mustSee`, 24 `avoid`,
the custom `order` bounds, dates and a three-letter `currency`); and the `summary` shape
(days numbered 1 to `totalDays`, city days adding up, real `YYYY-MM-DD` dates), including the
parts the request alone fixes: a summary whose party size (`travelers`), `pace`, budget tier or
`startDate`/`endDate` disagrees with the re-plan is refused, because no export from any dataset
can differ there (a checksum is not a signature: a file edited after export and re-signed is
still a lie). Then the planner's own rules apply, so an unknown city or sight is the same error `plan_trip` gives
(`Not in the TripCanvas dataset yet: Atlantis.`). On success the text is one line saying what it
read (`Imported TripCanvas trip file (tripcanvas-trip v1, checksum verified, 843 bytes): 2 days
in Kyoto.`) followed by `plan_trip`'s own summary, and `structuredContent` is `plan_trip`'s
exactly — same `id`, days, stops, budget, warnings, `avoid`/`leftOut` and `request` echo — plus
`imported: { format, version, checksum, bytes, request, summary }`. Re-exporting the imported trip
with the request the file carried gives the same bytes. A file exported by an older dataset may
plan differently after a dataset update; what it carries is re-planned with the shipped data, and
its dataset-derived summary fields (title, total cost, cities, stop counts, the day split) are
reported as read and never used to build the trip.

## How planning works

1. **Resolve** free text to a city: names, ids, aliases, accents, small typos. Country names and
   common forms ("USA", "UK", "two weeks in Italy") work too: a country on its own with enough days
   becomes a tour of its cities. A city written with its country or region stays one city ("Tokyo,
   Japan", "New York, USA", "Washington, D.C.", "Chicago, Illinois"), in a list and in free text
   alike; commas, "and", "&", ";" and "+" separate cities otherwise. Everyday interest words
   ("temples", "kids") map onto the data's tags.
   Must-see sights (`mustSee`, up to 12) are matched against every sight the same way: a sight in a
   city not named adds that city at the end of the trip, and an unknown sight is an error. Things to
   leave out (`avoid`, up to 24) are read as a sight or a city: an avoided city is left out, as is
   a city whose every sight was avoided, and unknown text or a sight in both `mustSee` and `avoid`
   is an error naming it.
2. **Order** the stops: the first city stays first; the rest are ordered by nearest neighbour and
   2-opt to cut backtracking.
3. **Allocate** days in proportion to each city's ideal stay.
4. **Group** sights into days by distance so a day stays in one part of town, with evening sights
   attached one per day and day trips kept apart from city days. A must-see sight is always placed
   in its city, even when the usual pick would leave it out.
5. **Time** each day: morning sights first, a lunch gap, evening sights after 18:00. Day trips start
   when you arrive (the note tells you when to leave), and sights with a fixed hour keep it.
6. **Respect closing days** when dates are known: days are reordered, then single sights moved, so a
   museum closed on Mondays is not planned for a Monday. A must-see closed on the only day in its
   city stays in with a note saying it is closed.
7. **Cost** the trip in all three tiers for the party asked for, room shared by two, and pick the
   best tier that fits the budget. The party is `travellers` (1-6): the stay counts one room per
   two people, food, local transport, activities and the journeys between cities are per person,
   and the three tiers are totals for the group. The budget view shows the split between stay,
   food, local transport, activities and travel between cities, the total for the group, and each
   traveller's share.
8. **Choose how to travel** between cities: under 150 km drive, unless a sourced train connection
   is at least as quick door to door (or the traveller asked for the train, which then takes any
   sourced connection, with the drive as the alternative); otherwise train or flight. Trains are
   timed over a graph of direct services with approximate timetable durations (Japan, Korea, China
   and Europe's network through the Channel Tunnel), plus 45 minutes per change, so Edinburgh to
   Amsterdam is about 9.7 h via London rather than a straight-line guess. A train leads when it takes
   7 h or less door to door; up to 12 h it is offered as the alternative to the flight. The same
   graph answers what a train can reach: `explore_destinations` with `fromCity` and `maxHours`
   lists every covered city within a door-to-door limit, fastest first, with the hours on the rails,
   whether it changes and where (Berlin to Basel 7.3 h direct; Tokyo to Hiroshima 3.8 h);
   `day_trips` uses the same graph and change allowance for day trips from one city, with
   round-trip hours (twice the one-way time) and the top sights of each city (Florence: Rome
   1.5 h one way, Milan 1.9 h, Venice 2.1 h, Naples 2.8 h within 3 h). With `returnToStart`, a
   trip of two or more cities adds the final leg from the last city back to the first, with the
   same mode and alternatives, priced into the between-cities budget and shown on the last day;
   a single city has nothing to return from and says so.

## Architecture

How the pieces fit together, and what each test layer proves, is in
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). The panel beside the globe is built from switchable
UI layouts (themes); [docs/UI.md](docs/UI.md) documents the theme contract, the layout picker, the
globe's keys and how to add another layout.

```
backend/    MCP server: tools, planning engine, stdio and HTTP transports, tests
frontend/   The in-chat view: canvas globe, itinerary and budget (TypeScript, no framework)
data/       Curated destinations as JSON, the schema, the vocabulary, verification logs
infra/      Dockerfile, compose file and CI workflow
scripts/    Validators, build, smoke test, in-host e2e, demo, layout check, benchmark
docs/       Architecture, UI contract, tool output examples, screenshots
```

The view is a single HTML resource. It receives tool results, calls tools through the host, asks the
host to download exports, and reports changes to the model's context. The globe is drawn on a canvas
from Natural Earth outlines bundled at build time, so it needs no tiles and no network.

## Development

```bash
npm test                 # engine tests (fuzz, dataset invariants, rail graph) and view tests
npm run validate:data    # schema, cross-file and verification-log checks for every destination
npm run verification     # how much of the dataset is checked against outside sources
npm run report           # dataset summary: cities, sights, categories, costs
npm run smoke            # the built server over real MCP on stdio
npm run examples         # docs/EXAMPLES.md still matches what the server returns
npm run e2e              # the built view inside the AppBridge test host in headless Chrome
npm run demo             # the browser host with a form in place of the model
npm run web:build && npm run web:check   # the static demo: leak scan + headless Chrome
npm run skeleton:check   # the fork skeleton builds and passes its own e2e
npm run check:create     # create from git (this commit), npm install, build, test, check:app
npm run layout           # overflow check from 320 to 1100 px, light and dark, every layout
npm run a11y             # axe-core accessibility scan in every layout
npm run bench            # planning and export timings
npm run preview          # standalone preview pages in .preview/
npm run typecheck
```

Docker:

```bash
docker build -f infra/docker/Dockerfile -t tripcanvas .
docker run --rm -p 3001:3001 tripcanvas
```

CI runs from `.github/workflows/ci.yml` (Ubuntu on Node 20 and 22, macOS and Windows on Node 22, plus the browser
checks, the GitHub Action and the quick start above); `infra/github/workflows/ci.yml` is the copy for forks.

## About the data

Be aware of what this dataset is:

- Costs, durations, climate figures and coordinates are **planning estimates**, not live prices or
  bookable inventory.
- The first version of the dataset was drafted with AI assistance. It passes automated checks and
  every coordinate sits on land, but it is **not yet verified line by line by people who know each
  city**. Coordinates and closing days are being checked against outside sources: **2831 of 2843
  sights (100%)** are checked so far, `npm run verification` prints the current coverage, and
  `data/verification/` holds a source per checked sight. The other sights ship as **estimates**.
- The 20 cities added on 2026-12-21 (the Balkans, the Nordic and Baltic capitals, Berlin, Krakow,
  the Andes, central Vietnam, Casablanca and Rabat) cite a public source for their coordinates,
  climate, daily costs and, where one was found, each sight's price and closing days
  ([data/sources/](data/sources/2026-12-21-new-cities.json)); 59 of their 251 sight prices found
  no source (an official site or a Wikivoyage listing) and are estimates, and durations and descriptions are editorial.
- The 20 cities added later the same day (Hiroshima, Nara, Kanazawa, Hakone; Milan, Naples,
  Valencia, Granada; Washington, D.C., Boston, New Orleans, Las Vegas; Montreal, Quebec City,
  Toronto; Cairns; Phuket, Penang, Phnom Penh, Yogyakarta) are sourced the same way
  ([data/sources/](data/sources/2026-12-21-r15-cities.json), [log](logs/2026-12-21-r15-cities.md));
  53 of their 270 sight prices are estimates.
- The 20 cities added at the end of the day, each the first of its country in the dataset (Dublin (Ireland), Brussels (Belgium), Riga (Latvia), Vilnius (Lithuania), Valletta (Malta), Bucharest (Romania), Sofia (Bulgaria), Tirana (Albania), Paphos (Cyprus), Tbilisi (Georgia), Yerevan (Armenia), Samarkand (Uzbekistan), Kandy (Sri Lanka), Manila (Philippines), Muscat (Oman), Doha (Qatar), Nairobi (Kenya), Antigua Guatemala (Guatemala), Panama City (Panama), Montevideo (Uruguay)), are sourced the same way
  ([data/sources/](data/sources/2026-12-21-r16-countries.json), [log](logs/2026-12-21-r16-countries.md));
  68 of their 298 sight prices are estimates.
- The 14 cities added after them, again the first of their country (Luxembourg, Bratislava (Slovakia), Baku (Azerbaijan), Almaty (Kazakhstan), Ulaanbaatar (Mongolia), Beirut (Lebanon), Tunis (Tunisia), Addis Ababa (Ethiopia), Port Louis (Mauritius), San José (Costa Rica), Santo Domingo (Dominican Republic), Kingston (Jamaica), Accra (Ghana), Dakar (Senegal)), are sourced the same way
  ([data/sources/](data/sources/2026-12-21-r16-countries2.json), [log](logs/2026-12-21-r16-countries2.md));
  93 of their 222 sight prices are estimates, because Wikivoyage lists few prices for these cities.
- The Swiss cities added on 2026-12-22 (Zurich, Lucerne, Bern, Interlaken, Geneva) and the four that followed (Basel, Lausanne, Lugano, Zermatt) are sourced the same way
  ([data/sources/](data/sources/2026-12-22-r19-swiss.json), [log](logs/2026-12-22-r19-swiss.md); [data/sources/](data/sources/2026-12-22-r19-swiss2.json), [log](logs/2026-12-22-r19-swiss2.md)); 42 of their 125 sight prices are estimates.
- Moscow, the first city of Russia, was added on 2026-12-22 ([data/sources/](data/sources/2026-12-22-r21-cities.json), [log](logs/2026-12-22-r21-cities.md)): its centre and every sight's coordinates come from Wikidata P625 of the item linked to the English Wikipedia article, its climate from Open-Meteo ERA5, and its daily costs are Belgrade's tiers scaled by the World Bank 2024 price level; all 16 sight prices are estimates or free public places.
- Tehran and Isfahan (Iran) and Baghdad (Iraq), the first cities of their countries, were added on 2026-12-23 ([data/sources/](data/sources/2026-12-23-r22-cities-asia.json), [log](logs/2026-12-23-r22-cities-asia.md)): 45 sights, each with its centre and coordinates from Wikidata P625 of the item linked to the English Wikipedia article, climate from Open-Meteo ERA5, and daily costs anchored to Belgrade's tiers scaled by the World Bank 2024 price level (for Iraq, price level 0.430 against Serbia's 0.467, factor 0.92; for Iran the official exchange rate makes that ratio unusable, so Tehran and Isfahan use an editorial factor of 0.70, stated in the source record). All 45 sight prices are estimates or free public places.
- Lusaka (Zambia), Harare (Zimbabwe) and Maputo (Mozambique), the first cities of their countries, were added on 2026-12-23 ([data/sources/](data/sources/2026-12-23-r22-cities-africa.json), [log](logs/2026-12-23-r22-cities-africa.md)): 15 sights each; 35 sights' coordinates come from Wikidata P625 and 10 from their OpenStreetMap object (8 whose Wikidata item has no P625, plus Lusaka National Park and the National Archives of Zimbabwe), its climate from Open-Meteo ERA5, and its daily costs are an anchor city's tiers scaled by the World Bank 2024 price level (Harare takes Lusaka's tiers, as Zimbabwe has no 2024 value); all 45 sight prices are estimates or free public places.
- San Juan, Puerto Rico and Managua, Nicaragua were added on 2026-12-23, each the first city of its country ([data/sources/](data/sources/2026-12-23-r22-cities-americas.json), [log](logs/2026-12-23-r22-cities-americas.md)): their centres and every sight's coordinates come from OpenStreetMap objects (Overpass API), their climate from Open-Meteo ERA5, and their daily costs are anchor-city tiers scaled by the World Bank price level (San Juan from Miami at 0.897, Puerto Rico's latest published value, 2021; Managua from San Salvador at 0.774, 2024); all 30 sight prices are estimates or free public places. Caracas, Venezuela was screened and left out because the World Bank has no Venezuelan price level.
- Luanda (Angola), Gaborone (Botswana) and Suva (Fiji), the first cities of their countries, were added on 2026-12-23 ([data/sources/](data/sources/2026-12-23-r25-cities.json), [log](logs/2026-12-23-r25-cities.md)): 15 sights each; their centres come from Wikidata P625 and every sight's coordinates from its OpenStreetMap object (Overpass API), their climate from Open-Meteo ERA5, and their daily costs are anchor-city tiers scaled by the World Bank 2024 price level (Luanda from Windhoek at 0.896, Gaborone from Cape Town at 0.932, Suva from Port Louis at 0.952); all 45 sight prices are estimates or free public places.
- Port Moresby (Papua New Guinea), Apia (Samoa) and Antananarivo (Madagascar), the first cities of their countries, were added on 2026-12-23 ([data/sources/](data/sources/2026-12-23-r26-cities-next2.json), [log](logs/2026-12-23-r26-cities-next2.md)): 15 sights each; their centres come from Wikidata P625 and every sight's coordinates from its OpenStreetMap object (Overpass API), their climate from Open-Meteo ERA5, and their daily costs are anchor-city tiers scaled by the World Bank 2024 price level (Port Moresby from Suva at 1.726, Apia from Suva at 1.681, Antananarivo from Port Louis at 0.644); 13 of the 45 sight prices are estimates and 32 are free public places.
- Tegucigalpa (Honduras), Yaoundé (Cameroon) and Dili (Timor-Leste), the first cities of their countries, were added on 2026-12-23 ([data/sources/](data/sources/2026-12-23-r27-cities-next3.json), [log](logs/2026-12-23-r27-cities-next3.md)): 15 sights each; their centres come from Wikidata P625 and every sight's coordinates from its OpenStreetMap object (Overpass API), their climate from Open-Meteo ERA5, and their daily costs are anchor-city tiers scaled by the World Bank 2024 price level (Tegucigalpa from San Salvador at 1.040, Yaoundé from Accra at 1.029, Dili from Bali at 1.415); 14 of the 45 sight prices are estimates and 31 are free public places.
- Lomé (Togo), Malé (Maldives) and Castries (Saint Lucia), the first cities of their countries, were added on 2026-12-23 ([data/sources/](data/sources/2026-12-23-r28-cities-next4.json), [log](logs/2026-12-23-r28-cities-next4.md)): 15 sights each; their centres come from Wikidata P625 and every sight's coordinates from its OpenStreetMap object (Overpass API), their climate from Open-Meteo ERA5, and their daily costs are anchor-city tiers scaled by the World Bank 2024 price level (Lomé from Accra at 1.106, Malé from Kandy at 2.121, Castries from Port of Spain at 1.028); 10 of the 45 sight prices are estimates and 35 are free public places.
- Cotonou (Benin), San Marino and Roseau (Dominica), the first cities of their countries, were added on 2026-12-23 ([data/sources/](data/sources/2026-12-23-r29-cities-next5.json), [log](logs/2026-12-23-r29-cities-next5.md)): 15 sights each; their centres come from Wikidata P625 and every sight's coordinates from its OpenStreetMap object (Overpass API), their climate from Open-Meteo ERA5, and their daily costs are anchor-city tiers scaled by the World Bank 2024 price level (Cotonou from Lomé at 0.892, San Marino from Rome at 1.181, Roseau from Castries at 0.972); 13 of the 45 sight prices are estimates and 32 are free public places.
- St. George's (Grenada), Kingstown (Saint Vincent and the Grenadines), Koror (Palau) and South Tarawa (Kiribati), the first cities of their countries, were added on 2026-12-26 ([data/sources/](data/sources/2026-12-26-r39-cities-next6.json), [log](logs/2026-12-26-r39-trip-cities-next.md)): 15 sights each; their centres come from the OpenStreetMap place nodes, which carry the Wikidata QIDs (www.wikidata.org was unreachable that day), and every sight's coordinates from its OpenStreetMap object (Overpass API), their climate from Open-Meteo ERA5, and their daily costs are anchor-city tiers scaled by the World Bank 2024 price level (St. George's from Castries at 1.061, Kingstown from Castries at 1.065, Koror from Malé at 1.617, South Tarawa from Suva at 1.510); 18 of the 60 sight prices are estimates and 42 are free public places.
- Train times come from a small graph of direct services. All 145 of its links take the fastest
  regular service's time from a published source (Wikivoyage, Wikipedia or Seat61, at a recorded
  page revision or date, or, for the Swiss links no guide times, the official Swiss timetable
  for a weekday in 2027, for Taiwan and Hong Kong the English Wikivoyage pages and Seat61, for
  India the English Wikipedia articles on the Rajdhani, Vande Bharat and Superfast Express trains,
  for Morocco (Casablanca, Rabat, Fez and Marrakech) English Wikipedia and Wikivoyage, and for
  Vietnam (Hanoi, Hue, Hoi An and Ho Chi Minh City) Seat61's 2027 timetable and English Wikivoyage,
  for Europe's five r26 direct links (Berlin-Vienna, Frankfurt-Vienna, Berlin-Budapest,
  Florence-Naples, Seville-Valencia) English Wikivoyage and Wikipedia, for the r27 links
  (Tokyo-Hiroshima, Kyoto-Hiroshima, Milan-Naples, Venice-Naples, Berlin-Paris) Wikivoyage,
  Seat61's 2027 timetables and the operators Italo and Trenitalia, and for the r28 links
  (Berlin-Copenhagen, Berlin-Basel, Berlin-Bern, Copenhagen-Prague, Hamburg-Prague) Seat61's 2027
  Berlin, Hamburg and Copenhagen pages:
  [data/sources/](data/sources/2026-12-21-rail.json)); Madrid-Lisbon has no
  through train, so it is a rail trip with changes via Badajoz. A guide or an encyclopedia is not an operator's timetable: the times are good
  enough to choose between a train and a flight, not to catch a train.
- The traveller phrases in `data/phrases.json` are a small editorial table (58 languages, 13
  phrases each, in 142 of the 144 countries of the dataset; no entry for Bhutan or Ethiopia). They
  are not checked against a published source line by line, the romanisation is a simplified
  reading guide, and a country whose main language the table lacks says so instead of guessing.
  Corrections are welcome.
- Every planning tool result says this too: its text ends with a one-line note, and its `structuredContent`
  carries `dataQuality` (`verifiedSights`, `totalSights`, `railLinksVerified`, `railLinksTotal`,
  `railTimesVerified`). A planned trip also says which of its own train times are sourced (a text
  line, `trainTimes: { total, verified }`, and `railTimesVerified: true` only when all of them are).
- Always confirm prices, opening days and entry rules before you travel. Corrections are very
  welcome: see [CONTRIBUTING.md](CONTRIBUTING.md).

## Live weather and exchange rates (optional, off by default)

TripCanvas plans offline, and by default it stays that way: no keys, no network calls. A server
operator can switch on two live adapters, both keyless and with no sign-up:

```bash
node backend/dist/index.js --live weather,fx            # or: TRIPCANVAS_LIVE=weather,fx
node backend/dist/index.js --http --live weather        # weather only; "fx" for rates only, "all" for both
```

- **Weather** (Open-Meteo): for a trip with a `startDate`, each city's days get the daily forecast
  (highs, lows, rain, chance of rain) when they fall within the next 16 days; further out, the same
  calendar dates averaged over the last three years of observations. Without dates it says so.
- **Exchange rates** (the European Central Bank's reference rates, via Frankfurter): the budget in
  every city's local currency, plus `plan_trip`'s `currency` argument (`"GBP"`), which exists only
  while rates are on. A currency the ECB does not publish (VND, AED, ...) is reported unavailable.
- **Marked as live.** The text gets lines starting `Live weather` / `Live exchange rates` with the
  source, licence and fetch time; `structuredContent.live.weather` / `.fx` carry `live: true`,
  `source`, `sourceUrl`, `licence`, `credit`, `fetchedAt` (and `rateDate`). The view adds a "Live" card only
  when they are there. `plan_trip`'s `openWorldHint` turns `true`, because it now reaches outside.
- **Server-side only.** The server makes the calls; the view never does, and its CSP stays
  `connect-src 'none'`. Each request times out after 4 s (`TRIPCANVAS_LIVE_TIMEOUT_MS`), answers
  are cached in the process (forecast 1 h, past years 24 h, rates 6 h), and a service that failed
  is left alone for a minute. If anything fails the plan still comes back whole and says which
  value is unavailable and why.
- **Self-hosted services.** Both are open source: point `TRIPCANVAS_OPEN_METEO_FORECAST_URL`,
  `TRIPCANVAS_OPEN_METEO_ARCHIVE_URL` and `TRIPCANVAS_FRANKFURTER_URL` (the `/v1/latest` endpoint)
  at your own instances (https, or http on localhost).
- **Proof that off means off.** `backend/test/live-off.test.ts` compares every tool answer, the tool
  list and the view resource's metadata with a snapshot recorded before the adapters existed, byte
  for byte, with any `fetch` failing the test; `frontend/test/live-off.test.mjs` does the same for
  every layout's DOM. All tests run on a fake network. `npm run live:probe -- --yes` is the one
  script that calls the real services; it never runs in CI.

| Source | What | Licence and terms | Attribution |
| --- | --- | --- | --- |
| [Open-Meteo](https://open-meteo.com/) (`api.open-meteo.com`, `archive-api.open-meteo.com`) | Forecast; past observations (ERA5 reanalysis from the Copernicus Climate Change Service) | Data under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The free API is for non-commercial use, without a key; commercial use needs an [Open-Meteo subscription](https://open-meteo.com/en/pricing) or a self-hosted instance. The API is open source (AGPL-3.0). | "Weather data by Open-Meteo.com" with the licence and link, in the text, in `structuredContent` (`credit`) and on the view's Live card; past observations add "contains modified Copernicus Climate Change Service information". |
| [Frankfurter](https://frankfurter.dev/) (`api.frankfurter.dev`) | Euro foreign exchange reference rates, re-based to the US dollar | Frankfurter is open source (MIT), free, without a key. The rates are the [ECB's](https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html), which may be reused with the source acknowledged; they are published for information only, not for transactions. | "European Central Bank reference rates, via Frankfurter", with the rates' date, in the same three places. |

Turning an adapter on is the operator's choice, and so is staying within these terms (a commercial
deployment should use an Open-Meteo plan or its own instance).

## Privacy

TripCanvas makes no outbound network requests: no analytics, no CDN, no map tiles, no geocoding.
The plan stays on the machine running the server, and the view only talks to its host. The one
exception is opt-in: with the live adapters on, the server (never the view) asks Open-Meteo for
the weather at each city's coordinates and dates and Frankfurter for the day's rates; nothing about
the traveller is sent.

## Roadmap

- More cities, reviewed by locals (40 added on 2026-12-21 for multi-city routes: the Balkans, the
  Nordic and Baltic capitals, Berlin and Krakow, the Andes, central Vietnam, Morocco's coast; then
  Japan beyond Tokyo, Kyoto and Osaka, Milan, Naples, Valencia, Granada, the US East Coast, New
  Orleans, Las Vegas, eastern Canada, Cairns, Phuket, Penang, Phnom Penh, Yogyakarta)
- Finish verifying the dataset against outside sources
- Try the live adapters (weather, exchange rates; built, off by default, see
  [Live weather and exchange rates](#live-weather-and-exchange-rates-optional-off-by-default)) in
  real hosts, and decide whether the demo should offer them
- Turn on reordering days and stops by default once it has been tried in real hosts (built behind
  the `reorder` switch, see [docs/UI.md](docs/UI.md#reordering-days-and-stops-frontendsrcuireorderts-behind-a-switch))

## Changelog

See [CHANGELOG.md](CHANGELOG.md).

## License

MIT. Land outlines come from [world-atlas](https://github.com/topojson/world-atlas)
(Natural Earth, public domain).
Some sights in `data/verification/` are checked against OpenStreetMap: those records cite
OpenStreetMap data, © OpenStreetMap contributors, under the
[ODbL 1.0](https://www.openstreetmap.org/copyright). Other records cite Wikipedia, Wikidata or another public page.
