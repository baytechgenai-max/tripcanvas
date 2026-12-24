// Shared pieces of the suggest_trip view: the header line and what a suggestion card's
// "Plan this trip" button asks plan_trip for. The layouts build the cards themselves (the same
// way explore cards are built in each theme) and take the wording and the arguments from here,
// so all three agree and a test can check the arguments without a layout.
import type { SuggestDestination, SuggestTripResult } from '../../../backend/src/types';
import { money } from './dom';

/** The line under the title: "7 days · 2 travellers · mid-tier cost · budget $2,500 · Japan". */
export function suggestSubtitle(s: SuggestTripResult): string {
  const q = s.query;
  const parts = [
    `${q.days} day${q.days === 1 ? '' : 's'}`,
    `${q.travellers} traveller${q.travellers === 1 ? '' : 's'}`,
    'mid-tier cost',
    ...(q.budget !== undefined ? [`budget ${money(q.budget)}`] : []),
    ...(q.region ? [q.region] : []),
    ...(q.interests.length ? [q.interests.join(', ')] : []),
  ];
  return parts.join(' · ');
}

/**
 * What the plan button on a suggestion card sends to plan_trip: that destination, for the days
 * and party the suggestion was priced for, in the requested month, with the same interests and
 * budget. The tier is fixed at `mid` because that is the tier `estimatedCost` was quoted at.
 */
export function suggestPlanArgs(s: SuggestTripResult, d: SuggestDestination): Record<string, unknown> {
  const q = s.query;
  return {
    destinations: [d.id],
    days: q.days,
    travellers: q.travellers,
    month: q.month,
    interests: q.interests,
    style: 'mid',
    ...(q.budget !== undefined ? { budgetUSD: q.budget } : {}),
  };
}

/** The budget-fit chip on a suggestion card: "Within budget" / "Over budget", or nothing when no budget was given. */
export function budgetFitText(d: SuggestDestination): string | undefined {
  if (d.budgetFit === true) return 'Within budget';
  if (d.budgetFit === false) return 'Over budget';
  return undefined;
}

/** The top-sights line on a suggestion card, or undefined when the dataset gave none. */
export function sightsLine(d: SuggestDestination): string | undefined {
  return d.sights.length ? `Top sights: ${d.sights.join(', ')}` : undefined;
}
