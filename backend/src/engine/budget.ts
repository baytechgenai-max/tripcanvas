// Budget breakdown (round 34): where the money goes for a `plan_trip` request. Plans the request
// with the same engine (so every `plan_trip` rule — city resolution, days, travellers, pace, avoid,
// mustSee, order, budgetUSD, errors — applies unchanged), reads its budget and lays it out as the
// five categories with their share of the total (largest first), the per-city totals and what the
// same trip costs in the other two tiers. The budget itself is never recomputed here.
import { allDestinations } from '../data.js';
import type { BudgetTier, Destination, Trip, TripBudget } from '../types.js';
import { round } from './geo.js';
import { PlanError, planTrip, type PlanInput } from './planner.js';
import { DISCLAIMER } from './provenance.js';

export const BUDGET_TIERS: readonly BudgetTier[] = ['budget', 'mid', 'luxury'];

/** The five parts of the budget, in their fixed tie-break order, with the labels the exports use. */
export const BUDGET_CATEGORIES: ReadonlyArray<{ key: keyof TripBudget['breakdown']; name: string }> = [
  { key: 'stay', name: 'Stay' },
  { key: 'food', name: 'Food' },
  { key: 'localTransport', name: 'Local transport' },
  { key: 'activities', name: 'Activities' },
  { key: 'intercity', name: 'Between cities' },
];

const TIER_LABEL: Record<BudgetTier, string> = { budget: 'Budget', mid: 'Mid', luxury: 'Luxury' };

/** One of the five budget categories, with its share of the total in percent (one decimal). */
export interface BudgetCategory {
  name: string;
  amount: number;
  percent: number;
}

/** One city's share of the budget (the group total for its days and the journey into it). */
export interface BudgetCity {
  name: string;
  total: number;
}

export interface BudgetBreakdown {
  /** The tier the figures are for: the requested one, or the one plan_trip would pick. */
  tier: BudgetTier;
  total: number;
  perPerson: number;
  perPersonPerDay: number;
  /** All five categories, largest amount first (ties keep the fixed order above). */
  categories: BudgetCategory[];
  byCity: BudgetCity[];
  /** What the same trip costs in every tier, the same map plan_trip returns. */
  alternatives: Record<BudgetTier, number>;
}

/**
 * Break down the budget of a `plan_trip` request. `tier` overrides the tier plan_trip would pick
 * (style, budgetUSD, or mid); omit it to keep that choice. Every plan_trip rule and error applies.
 */
export function budgetBreakdown(
  input: PlanInput,
  tier?: BudgetTier,
  dests: Destination[] = allDestinations(),
): BudgetBreakdown {
  if (tier !== undefined && !BUDGET_TIERS.includes(tier)) {
    throw new PlanError(`Unknown budget tier "${String(tier)}". Use budget, mid or luxury.`);
  }
  // A tier override is the same request with `style` set: plan_trip then costs and returns that tier.
  const trip: Trip = planTrip(tier ? { ...input, style: tier } : input, dests);
  const b = trip.budget;
  const total = b.total;
  const categories: BudgetCategory[] = BUDGET_CATEGORIES.map(({ key, name }, i) => {
    const amount = b.breakdown[key];
    return { name, amount, percent: total > 0 ? round((amount / total) * 100, 1) : 0, i };
  })
    .sort((x, y) => y.amount - x.amount || x.i - y.i)
    .map(({ name, amount, percent }): BudgetCategory => ({ name, amount, percent }));
  return {
    tier: b.tier,
    total,
    perPerson: b.perPerson,
    perPersonPerDay: b.perPersonPerDay,
    categories,
    byCity: b.byCity.map((c) => ({ name: c.name, total: c.total })),
    alternatives: { budget: b.alternatives.budget, mid: b.alternatives.mid, luxury: b.alternatives.luxury },
  };
}

const money = (n: number): string => `$${Math.round(n).toLocaleString('en-US')}`;

/** Plain-text budget breakdown: a compact category table, the per-city lines and the other tiers. */
export function budgetSummary(r: BudgetBreakdown): string {
  const lines: string[] = [
    `Budget breakdown (${TIER_LABEL[r.tier]} tier): ${money(r.total)} total, ${money(r.perPerson)} per person, ${money(r.perPersonPerDay)} per person per day.`,
    '',
    '| Category | Amount | % of total |',
    '|---|---:|---:|',
    ...r.categories.map((c) => `| ${c.name} | ${money(c.amount)} | ${c.percent.toFixed(1)}% |`),
    '',
    'By city:',
    ...r.byCity.map((c) => `- ${c.name}: ${money(c.total)}`),
    '',
    'Other tiers for the same trip:',
    ...BUDGET_TIERS.filter((t) => t !== r.tier).map((t) => `- ${TIER_LABEL[t]}: ${money(r.alternatives[t])} total`),
  ];
  return [...lines, '', DISCLAIMER].join('\n');
}
