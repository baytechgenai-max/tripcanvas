# Data verification audit — log, 2026-12-15

Branch `review/data-verify` (from `data/verify-2026-12-15`, `c7028a0`). Full write-up:
`reviews/2026-12-15-data-verification-audit.md`.

- Population: 313 records verified by the pass (diff of `data/verification/` against `main`).
- Read 60 seeded random non-alias confirmations, all 62 aliases, both corrections: 3 + 4 FPs.
- Matcher fixes in `scripts/verify/match.mjs` (settlement / bay pages, class from the sight,
  Wikidata precision, rejections list), 7 recorded-fixture tests, 9 aliases withdrawn.
- Re-derived from a copy of the pass's cache: the unchanged matcher reproduced `c7028a0` byte for
  byte first; the fixed one made 4 new requests.
- Fresh sample of 40 after the fix: 2 FPs, added to `scripts/verify/rejections.json`.
- 12 downgraded, 1 re-sourced, 0 upgraded. 798 → 786 of 888.
- Requests: sequential, 2–3 s apart, `curl` with a generic descriptive User-Agent; about 400 in all,
  no 429s. Wikidata's action API returned 429 twice early on; switched to `Special:EntityData`.
- Gate: npm test (95/95, 98/98, 29/29, 5/5), validate:data OK, verification --strict exit 0,
  examples OK, typecheck and smoke OK (build from a `/tmp` copy).
- Merged `main` (quick-start CI job, security fixes); no conflicts.
