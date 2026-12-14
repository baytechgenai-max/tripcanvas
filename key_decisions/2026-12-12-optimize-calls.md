# Optimize-loop calls (2026-12-12)

Calls made during the 2026-12-12 optimize loop that change something the owner might want a say in.
Each is reversible in one place; the evidence is in `logs/2026-12-12-optimize.md`.

## 1. Size limits on every tool input

**Status:** Decided by Claude for the owner, pending owner review. (Called by the team lead for the
owner in round 4; implemented and measured by Claude.)

**What.** Every string and list in the four tools' input schemas has a maximum, published in the
schema the model sees (`maxLength` / `maxItems`) and enforced by the SDK's validation before any
TripCanvas code runs. One table, `INPUT_LIMITS` in `backend/src/server.ts`:

| input | limit | what the dataset and engine need |
|---|---|---|
| one city name or `{ query }`, interest, sight id, `startDate`, `get_destination` `name` | 200 characters | longest city name 16, longest alias 24, longest sight id 44, a date 10 |
| `destinations` or `interests` written as one piece of text | 2 000 characters | 12 of the longest city names as a list is about 220 |
| cities in a `destinations` list | 12 (unchanged) | the engine's `MAX_CITIES` |
| items in an `interests` list | 40 | the engine reads 24 and warns about the rest; 40 keeps that warning reachable |
| items in `excludePois` | 200 | 12 cities × at most 14 sights = 168 |
| `days` | 60 (unchanged) | the engine's `MAX_DAYS`; `travelers` 12 unchanged; per-city `days` was 30, raised to 60 on 2026-12-13 (see below) |
| HTTP body | 100 kB (was the same Express default, now stated) | a request at every limit at once is ~52 kB in ASCII; a real one ~1 kB |

An oversized call gets a tool error (`isError`) over stdio and HTTP alike, naming the field and the
limit and never echoing the input, for example
`Input validation error: Invalid arguments for tool plan_trip: interests: at most 40 items` or
`... destinations.1.query: at most 200 characters`. A union field (`destinations`, `interests`)
would otherwise say only "Invalid input", so `sized()` passes the size issue through.

**Why.** Round 3 left this open because it changes the tool contract. A caller could send
thousands of interests or a megabyte string and every one was read, cleaned and partly echoed. With
the limits, such calls stop at validation in under 0.5 ms of server time (in-memory transport:
3 000 interests, 200 000 excluded ids, 50 000 cities, a 5 MB string), and the model sees the bounds
in the schema rather than discovering them.

**What it does not fix.** Over stdio, most of the cost of a multi-megabyte message is the SDK's
line reader, before validation: 6–8 MB messages took 0.25–0.48 s on the round-3 server and
0.22–0.41 s now (3 runs each, same machine). The SDK's reader re-concatenates its buffer on every
chunk and rescans it for the newline; its own `maxBufferSize` drops an oversized line silently (no
reply), so it is not a usable cap. Only a stdio client can send such a message and it slows only
itself; left upstream.

**Not chosen.** The SDK's `maxToolInputElements` (count of array items and object keys before
validation): measured no faster than the schema limits (both under 0.5 ms), and its error does not
name the field. Unknown extra keys are still ignored, as before.

**Checked.** No output in `docs/EXAMPLES.md` changed (`npm run examples` OK); everything the view
sends back on a re-plan or export is inside the limits (the trip's echoed request is already capped
by the engine); `backend/test/limits.test.ts` and `npm run smoke` refuse one over every limit and accept requests at the list and text limits.

**To undo or change.** Edit `INPUT_LIMITS` in `backend/src/server.ts` (and `BODY_LIMIT_KB` in
`backend/src/index.ts`); `limits.test.ts` builds its inputs from the table but expects the numbers in the messages literally, as does `scripts/smoke.mjs`, so update those too.

**Amended 2026-12-13 (review).** The per-city `days` cap of 30, kept "unchanged" here, refused the
server's own echo: a trip with one city over 30 days (60 days in Tokyo, 31 in Rome) planned fine,
but every re-plan and export from the view failed with `destinations.0.days: Too big`. A city may
now take the whole trip (60, `MAX_DAYS`) in the schema, the engine and the view's day steppers.
Evidence and tests: `logs/2026-12-13-review.md`.
