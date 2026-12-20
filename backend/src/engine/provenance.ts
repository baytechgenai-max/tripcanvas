// How far the shipped figures can be trusted, said once for every tool result and export.
// 0.1 ships with unverified sights and rail durations labelled as estimates (owner decision,
// key_decisions/2026-12-11-owner-decisions.md). backend/test/provenance.test.ts fails when these
// numbers drift from the dataset and data/verification/, so update them with each verification pass.

/** Sights checked against an outside source (confirmed or corrected), as `npm run verification` counts them. */
export const VERIFIED_SIGHTS = 1073;
/** Sights in the shipped dataset. */
export const TOTAL_SIGHTS = 1139;

/** Machine-readable form, added to every tool's `structuredContent` as `dataQuality`. */
export const DATA_QUALITY = Object.freeze({
  estimates: true,
  verifiedSights: VERIFIED_SIGHTS,
  totalSights: TOTAL_SIGHTS,
  railTimesVerified: false,
});

/** The one-line note closing every text result and the Markdown export. */
export const DISCLAIMER =
  `Costs and times are planning estimates from an offline dataset, not live prices. ` +
  `${VERIFIED_SIGHTS} of ${TOTAL_SIGHTS} sights are checked against a source; the rest, and all train times, are unverified estimates.`;
