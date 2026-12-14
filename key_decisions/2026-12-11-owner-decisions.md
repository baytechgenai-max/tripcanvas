# ADR 2026-12-11: rail thresholds, rail graph location, shipping estimates, release identity

Status: **Accepted (2026-12-11, owner).** The UI decisions taken the same day are in
`2026-12-11-ui-isolation-narrow-default-compact.md`.

## 1. Rail thresholds: the train leads up to 7 h and is offered up to 12 h

**Decision.** Keep `TRAIN_DEFAULT_MAX_HOURS = 7` (a train of 7 h or less door to door is the
default leg) and `TRAIN_MAX_HOURS = 12` (up to 12 h it is offered beside the flight) in
`backend/src/engine/planner.ts`. No code change.

## 2. Rail graph location: in the engine for 0.1

**Decision.** `RAIL_NODES` and `RAIL_LINKS` stay in `backend/src/engine/rail.ts` for 0.1. Move them
to `data/` (with a validator, like the destinations) once the durations are verified against
published timetables.

## 3. Ship unverified data as labelled estimates

**Decision.** Skip data verification for now. 0.1.0 ships with unverified sights (403 of 888) and all
54 rail durations, clearly labelled as estimates, with the verified share shown (485/888).

**How it is applied.** `backend/src/engine/provenance.ts` holds the share and one note, used by
every tool's text and the Markdown export: "485 of 888 sights are checked against a source; the
rest, and all train times, are unverified estimates." Every `structuredContent` carries
`dataQuality` (`estimates`, `verifiedSights`, `totalSights`, `railTimesVerified: false`).
`backend/test/provenance.test.ts` fails when the numbers drift from the dataset or
`data/verification/`. README, `backend/README.md`, `docs/EXAMPLES.md`, `docs/ARCHITECTURE.md` and
`data/SCHEMA.md` say the same. The view's footer still reads only "Costs and times are planning
estimates…"; it does not show the share.

**Revisit** when a web-search route exists: the resumable verification slices are in
`logs/2026-12-11-data-engine-stream.md`, the rail procedure in `data/SCHEMA.md`.

## 4. Release identity

**Decision.** 0.1.0 is the first published version. The repository goes under a GitHub
organization that is not yet named, so `repository`, `homepage` and `bugs` in
`backend/package.json` and the source link in `backend/README.md` use the marked placeholder
`ORG-TBD`; replace it before publishing. Copyright holder: "TripCanvas contributors" (`LICENSE`,
copied into the package by `scripts/build-backend.mjs`, and `author` in `backend/package.json`).

**Update 2026-12-15.** `ORG-TBD` turned out to be an existing third-party GitHub organization, so
the placeholder could have sent users to a stranger's code. It is replaced by the interim home
`baytechgenai-max/tripcanvas` (decision N4 of the 2026-12-15 go-live log). The org decision itself
is unchanged: transfer the repository once the organization is named and update the fields.
