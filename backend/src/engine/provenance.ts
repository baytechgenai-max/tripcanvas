// How far the shipped figures can be trusted, said once for every tool result and export.
// 0.1 ships with unverified sights and rail durations labelled as estimates (owner decision,
// key_decisions/2026-12-11-owner-decisions.md). backend/test/provenance.test.ts fails when these
// numbers drift from the dataset and data/verification/, so update them with each verification pass.
// Train times: each link of the rail graph either cites a published journey time or is listed in
// UNVERIFIED_RAIL_LINKS (rail.ts; the record is data/sources/2026-12-21-rail.json).
import type { Leg } from '../types.js';
import { RAIL_LINKS_TOTAL, RAIL_LINKS_VERIFIED, railRoute } from './rail.js';

/** Sights checked against an outside source (confirmed or corrected), as `npm run verification` counts them. */
export const VERIFIED_SIGHTS = 1118;
/** Sights in the shipped dataset. */
export const TOTAL_SIGHTS = 1139;

/**
 * Machine-readable form, added to every tool's `structuredContent` as `dataQuality`.
 * `railTimesVerified` is true only for a result that quotes train times and takes every one of them
 * from a sourced link (see `tripDataQuality`); a result with no train time keeps it false.
 * `railLinksVerified` of `railLinksTotal` links in the rail graph cite a published journey time.
 */
export const DATA_QUALITY = Object.freeze({
  estimates: true,
  verifiedSights: VERIFIED_SIGHTS,
  totalSights: TOTAL_SIGHTS,
  railTimesVerified: false,
  railLinksVerified: RAIL_LINKS_VERIFIED,
  railLinksTotal: RAIL_LINKS_TOTAL,
});

/** The one-line note closing every text result and the Markdown export. */
export const DISCLAIMER =
  `Costs and times are planning estimates from an offline dataset, not live prices. ` +
  `${VERIFIED_SIGHTS} of ${TOTAL_SIGHTS} sights and ${RAIL_LINKS_VERIFIED} of ${RAIL_LINKS_TOTAL} train connections are checked against a published source; the rest are unverified estimates.`;

/** The train times a trip quotes (a leg by train, or a train offered beside a flight), and how many come from sourced links. */
export interface TrainTimes {
  total: number;
  verified: number;
  /** The legs whose train time is not sourced, as "Lisbon to Madrid". */
  unverified: string[];
}

/** A train figure is sourced when the route behind it uses only links with a published time (a straight-line fallback never is). */
export function trainTimes(legs: readonly Leg[]): TrainTimes {
  const out: TrainTimes = { total: 0, verified: 0, unverified: [] };
  for (const leg of legs) {
    if (leg.mode !== 'train' && !leg.alternatives?.some((x) => x.mode === 'train')) continue;
    out.total++;
    if (railRoute(leg.fromId, leg.toId)?.verified) out.verified++;
    else out.unverified.push(`${leg.from} to ${leg.to}`);
  }
  return out;
}

/** `dataQuality` for a result that carries a trip: says whether its own train times are sourced. */
export function tripDataQuality(legs: readonly Leg[]) {
  const t = trainTimes(legs);
  return {
    ...DATA_QUALITY,
    railTimesVerified: t.total > 0 && t.verified === t.total,
    trainTimes: { total: t.total, verified: t.verified },
  };
}

/** A line for a trip's text summary about its train times, or undefined when it quotes none. */
export function trainTimesNote(legs: readonly Leg[]): string | undefined {
  const t = trainTimes(legs);
  if (t.total === 0) return undefined;
  if (t.verified === t.total) {
    if (t.total === 1) return 'The train time is taken from a published journey time.';
    return t.total === 2 ? 'Both train times are taken from published journey times.' : `All ${t.total} train times are taken from published journey times.`;
  }
  return `Train times: ${t.verified} of ${t.total} are taken from published journey times; ${t.unverified.join(', ')} ${t.unverified.length === 1 ? 'is an estimate' : 'are estimates'}.`;
}
