# Verification audit: downgrade on doubt, fix the matcher, keep a rejections list — 2026-12-15

## Context

The 12-15 Wikipedia/Wikidata pass raised verified sights from 485 to 798 of 888. Travellers see
these as "verified against a source". An independent audit
(`reviews/2026-12-15-data-verification-audit.md`) estimated 5.4% of the pass's 313 records were
false positives (95% CI 2.6–11.8%).

## Decisions

1. **A wrong or unsupported confirmation goes back to `unconfirmed` with a reason; the audit never
   upgrades or moves a sight.** 12 records were downgraded; one (Mount Eden) was re-sourced by the
   fixed matcher to the right article, which the audit checked by hand.
2. **Fix the cause in `scripts/verify/match.mjs`, not just the records.** Settlement and bay pages
   no longer stand for a more specific sight; the tolerance class comes from the sight unless the
   page is the sight; Wikidata's stated precision counts. Each rule has a recorded-fixture test that
   fails on the old matcher. Records were re-derived from the original run's cache.
3. **Accept conservative losses.** The stricter class rule also downgraded two records the audit
   judged acceptable (Mission Bay Beach, Queenstown Hill Time Walk). They are left for a person or
   another source rather than special-cased.
4. **Human review of the matcher's inputs.** Aliases must name the sight itself; 9 of 62 were
   withdrawn. Pages a person rejects for a sight go in the new `scripts/verify/rejections.json`, so a
   rerun cannot re-confirm them.

## Result

786 of 888 verified. Estimated residual FP rate of this pass's 301 remaining records: 2.6% (0–9.6%).
