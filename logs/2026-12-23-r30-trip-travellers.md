# 2026-12-23: party size for the budget (branch `r30/trip-travellers`)

Round 30. The budget already priced a party: `travelers` (1-12) scaled food, local transport,
activities and the journeys between cities per person, charged one room per two people, and
`budget.perPerson`/`perPersonPerDay` split the group total back. What was missing was the
party-size argument the brief and the view's language use, its own bound and validation, the party
on the budget card, and tests that hand-check a party of 1, 2 and 4.

## What landed

- `backend/src/engine/planner.ts`:
  - `travellers?: number` on `PlanInput`, the party the three tiers are priced for. Normalisation
    takes `travellers` (1-6) first, then the older `travelers` (1-12), then a party of two. A NaN
    reads as not given, like days and travelers.
  - `MAX_TRAVELLERS` (6) and `MAX_TRAVELERS` (12) exported; the server schema and the warnings use
    them. When both spellings are given, `travellers` wins and a warning says which figure was used;
    a party the engine had to clamp is reported, not applied silently (0 -> 1, 7 -> 6, 2.5 -> 3).
    `travelers` keeps its old bound and its old warning text, so callers from before this round see
    the same answers.
  - The cost code is unchanged on purpose: it already used `rooms = ceil(travelers / 2)` for the
    stay (plus any per-visitor nightly fee), scaled food, local transport, activities and intercity
    per person, costed all three tiers for the party, and set `budget.total` to the group total.
- `backend/src/server.ts`: `plan_trip` and `export_trip` (same `planInput`) take `travellers`, a
  Zod `int().min(1).max(6)`; both descriptions name the room rule and say `travellers` wins. The
  older `travelers` stays `int().min(1).max(12)`. The text summary already said
  `... for N (...)` and `Estimated total: $...`, so no output text moved.
- The view: `ui/dom.ts` gains `partyNote(n)` (` · party of N`, nothing for one traveller), and
  Classic's and Timeline's budget sub-line and Compact's per-person figure use it:
  `$522 per person · party of 2 · $174 per person per day`. The total, the split, the tier buttons
  and the DOM contract are otherwise unchanged. `docs/UI.md` notes the line.
- Tests:
  - `backend/test/party.test.ts` (7 tests): default is the old party of two (deep-equal to
    `travellers: 2` and `travelers: 2`); Rome, 3 days, mid tier hand-checked for 1, 2 and 4
    travellers from the dataset (stay 400/400/800 from 200 a night, two nights, one or two rooms;
    food 195/390/780; local transport 30/60/120; activities 97/194/388; totals 722/1,044/2,088,
    per person 722/522/522); the budget tier hand-checked the same way; every tier's alternative is
    the group total; a Rome-Florence journey is charged once per person and the stay counts two
    nights in Rome and one in Florence; clamping and the both-spellings-wins warning; the schema
    refuses 0, 7, 1.5 and `"2"` on both tools while `travelers: 7` still plans; the text states the
    party and the total; every party of 1-6 plans.
  - `frontend/test/party-budget.test.mjs` (3 tests, one per layout): the budget card carries the
    group total, the per-person figure with `party of 4` exactly once, and the daily figure in
    Classic and Timeline; a solo trip has no party label.
- Snapshots refreshed, both checked line by line:
  - `backend/test/snapshots/live-off.json`: only the two tool schemas moved (the new `travellers`
    property and the reworded `travelers` description). Every recorded answer is byte-identical.
  - `frontend/test/snapshots/live-off-dom.json`: the seven budget lines that now carry the party;
    nothing else.
- Docs: README (the tools note after the tool table, and "How planning works" step 7),
  `backend/README.md`, `docs/UI.md`, `CHANGELOG.md` (Planning and View), `STATUS.md`, this log.

## Decisions

- `travellers` is a new optional argument rather than a rename: `travelers` is in the CLI, the web
  demo form, the echoed request the view re-sends and the live-off snapshot, so renaming would
  break existing callers. Both spellings normalise to the same party; `travellers` is capped at 6
  as the brief asks, `travelers` keeps its documented 1-12.
- The engine clamps and warns (the library convention for days, travelers and order) while the tool
  schema refuses out-of-range and fractional values outright, so a model gets a validation error
  naming the field and a programmatic caller never gets NaN budgets.
- No new field in `structuredContent`: `budget.total` was already the group total and
  `budget.perPerson`/`perPersonPerDay` the split, so the default structured output stays identical
  and only the tool schemas changed in the snapshot.

## Gates (from `~/.cache/vibe-r13/r30-trip-travellers`, Node 24.22.0; the heavy queue was at load
## > 280, so the suites ran at nice 19 directly, as round 29 did)

- `npm run typecheck`: backend and frontend `tsc --noEmit` clean.
- `node --import tsx --test test/*.test.ts` (backend): 353 tests, 353 pass, 0 fail (7 in
  `party.test.ts`).
- `node --import tsx --test frontend/test/*.test.mjs`: 128 pass, 0 fail (3 in
  `party-budget.test.mjs`).
- `node --test scripts/test/*.test.mjs`: 144 pass, 0 fail (docs counts, source citations, leaks).
- Built frontend + backend, then `npm run examples`: all 10 blocks ok, `EXAMPLES OK` (the default
  `plan_trip` and export text is unchanged).
- `node scripts/smoke.mjs`: `SMOKE OK` (tools, prompts, resource, validation, HTTP transport).
- `scripts/preview.mjs` renders the four sample trips in every layout; the built view contains the
  party line.

## Not changed, on purpose

- The CLI's `--travelers` stays 1-12 and there is no `--travellers` flag: the brief is the MCP
  argument and the planner, and two flags for one party would be worse than one.
- No party-size control in the view: the brief keeps the view's shape; the model passes
  `travellers`, and the card now says which party it divided by.
- No golden moved. `docs/EXAMPLES.md` is byte-identical (checked by `npm run examples`).
