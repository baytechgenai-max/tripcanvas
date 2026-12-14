# Release readiness: tripcanvas-mcp 0.1.0 (2026-12-11)

Rehearsal after the 2026-12-04 pluggable-theme UI change and the 2026-12-11 engine fixes.
Nothing was published, tagged or pushed. The npm package is the `backend` workspace
(`tripcanvas-mcp`); the root package is `private`.

## Owner decisions (2026-12-11)

Recorded in `key_decisions/2026-12-11-owner-decisions.md` and
`key_decisions/2026-12-11-ui-isolation-narrow-default-compact.md` (all **Accepted**).

- **0.1.0 is the first published version**, under a GitHub organization not yet named.
  `backend/package.json` now has `author` ("TripCanvas contributors") and `repository`, `homepage`
  and `bugs` pointing at the marked placeholder `ORG-TBD`; `backend/README.md` uses the same.
  Copyright holder "TripCanvas contributors": `LICENSE` and the package copy already say so.
- **Data verification deferred**: unverified sights and rail durations ship labelled as estimates,
  with the verified share shown (485/888) in every tool result's text, the Markdown export,
  `structuredContent.dataQuality`, README and docs. A test keeps the numbers in step with the logs.
- **Rail**: the train leads up to 7 h and is offered up to 12 h; the graph stays in the engine for 0.1.
- **UI**: Timeline is the narrow default (480 px or less), Compact opt-in only, strict CSS isolation.
- **Still pending:** the organization's name.

## Ready

- [x] **Gate green** (repo root): `npm run typecheck && npm run build && npm test && npm run smoke && npm run examples && npm run validate:data`.
      Engine 62/62 (54 earlier + 8 new edge-case tests), view 29/29, smoke OK, examples OK, 66 cities / 888 sights valid.
      _Re-run 2026-12-11 after the owner-decision follow-ups: green (exit 0): typecheck clean, view 385.6 kB (108.8 kB gzip), server 65.9 kB, engine 72/72, view 80/80, SMOKE OK, EXAMPLES OK, 66 cities / 888 sights valid._
- [x] **Strict verification log check**: `node scripts/verification-status.mjs --strict` passes (485/888, 55%).
- [x] **Build**: view `frontend/dist/index.html` 363.6 kB (104.9 kB gzip), server `dist/index.js` 59 kB.
- [x] **`npm pack -w backend`**: 236.9 kB packed, 916.6 kB unpacked, 15 files:
      `LICENSE`, `README.md`, `package.json`, `dist/index.js`, `assets/view.html`, `assets/data/destinations/*.json` (10).
- [x] **Both themes in the packed view**: the registry carries `id:'classic'` and `id:'timeline'`.
      The view loads no external script or stylesheet (checked by the smoke test).
- [x] **Packed tarball smoke from a temp dir**: the tarball was extracted to `/tmp/tc-pack/package` and the
      full smoke run against `package/dist/index.js` (initialize, tools/list, plan_trip, the unknown-city error,
      train mode, explore, get_destination, export .ics with 23 events, prompts, the 354 kB resource, and HTTP
      with a foreign Host rejected). Data came from `package/assets` because there is no `data/` next to it. SMOKE OK.
- [x] **LICENSE ships**: it was missing from the tarball (npm only includes a licence file that is in the package
      folder). `scripts/build-backend.mjs` now copies the root `LICENSE` into `backend/`.
- [x] **Docker**: `docker build -f infra/docker/Dockerfile -t tripcanvas:rehearsal-2026-12-11 .` built (260 MB, build
      stage re-ran on the new sources). In-container smoke over HTTP on 127.0.0.1:3994: initialize, tools/list (4 tools),
      and a real `plan_trip` (Seoul and Tokyo, 7 days, train mode: the leg flies, which confirms the image has today's fix). Container stopped.
- [x] **Package README** says four tools (it said three while listing four).

## Blocks 0.1.0

> **Update 2026-12-15:** the repository exists (private, `baytechgenai-max/tripcanvas`), CI is
> enabled and green, the package fields point at that interim home instead of `ORG-TBD` (a real
> third-party org), and `tripcanvas-mcp` was free on npm (404). Current blocker list: `STATUS.md`,
> Known gaps 2.

- [ ] **No repository yet.** The project is not a git repo, so there is nothing to tag. `backend/package.json`
      `repository`, `homepage` and `bugs` and the `backend/README.md` source link now use the marked placeholder
      `ORG-TBD` (added 2026-12-11); replace it with the organization's name once given, before packing for publish.
- [ ] **CI not enabled.** Copy `infra/github/workflows/ci.yml` to `.github/workflows/` in the new repository and get one green run.
      That run is also the first clean `npm ci` from the registry for these lockfile versions.
- [ ] **Clean install from the registry not rehearsed.** `npm install <tarball>` in an empty dir needs the network.
      Offline it fails (`ENOTCACHED @modelcontextprotocol/express`), so today's packed smoke used the repo's `node_modules`.
      Before publishing, run `npm install ./tripcanvas-mcp-0.1.0.tgz && npx tripcanvas-mcp --help` in an empty directory with the network on.
- [ ] **npm name not checked.** Check that `tripcanvas-mcp` is free (`npm view tripcanvas-mcp`). That needs the network.
- [ ] **CHANGELOG** still says `0.1.0 (unreleased)`; set the date when publishing. (The 2026-12-11 engine fixes
      are now listed.)
- [x] **Rail timetable durations: decided, ship as estimates** (owner, 2026-12-11). They are labelled as
      unverified estimates in every result (`dataQuality.railTimesVerified: false`) and in the docs; checking them
      stays a known gap, not a blocker. Original item (loop 4):
      **Rail timetable durations need checking against real timetables**.
      `RAIL_LINKS` in `backend/src/engine/rail.ts` holds 54 direct-service durations written from general knowledge,
      with no timetable source; none has been checked. They decide whether a leg is a train or a flight
      (7 h / 12 h door to door) and what "via" the view shows. Check each against the operator's published timetable
      and note the source on the link (procedure in `data/SCHEMA.md`, "Rail timetable"), starting with Madrid-Lisbon,
      Madrid-Vigo-Porto, Munich-Prague and Paris-Milan. Needs web access. (The owner chose to ship them as
      labelled estimates.)
      What is checked: `backend/test/rail.test.ts` keeps the graph sane (positive, listed once, symmetric routes,
      one network per link, every network connected, 30-320 km/h); it found and loop 4 fixed two asymmetries.
- [ ] **Browser checks after the current UI work.** `e2e`, `layout` and `a11y` were not re-run in this stream. The view
      grew from 352 kB to 363 kB during the session because of the concurrent frontend work. Re-run all three once the trip-ui stream lands.

## Not blocking, worth knowing

- Dataset verification is 485/888 (55%). It is the main quality gap but does not block a 0.1.0 that labels figures as
  estimates, which the owner chose on 2026-12-11; the labels are now in place.
  This round added nothing: WebSearch is unavailable on this backend (the lead confirmed it from the main session),
  WebFetch could not reach any domain, and network workarounds were not attempted. Nothing was logged from memory.
  The owner deferred it (2026-12-11).
- Rail times use straight-line distance. Edinburgh to Amsterdam shows as a 4.4 h train, but the real route
  runs through London and Brussels and takes about 9-10 h. This is a modelling limit; a per-pair rail factor would fix it.
  _Superseded in loop 3: trains are timed over a graph of direct services (9.7 h via London). See the rail
  timetable item above for what is still unverified._
- Publish command, once the blockers are cleared: `npm run build && npm publish -w backend` (add `--provenance` from CI).
