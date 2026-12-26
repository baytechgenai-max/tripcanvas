// Fit a trip to a budget (round 37): "can I do this trip for $X, and what would it take?" Plans
// the trip at the balanced (mid) tier with the same engine plan_trip uses. At or under the target
// it reports the headroom; over, it reports the gap and up to five concrete changes, each re-planned
// and costed by planTrip (no new math): the budget tier, the budget tier one day shorter, the
// balanced tier with days dropped from the longest city one at a time, and the balanced tier with
// the most expensive optional paid sights left out through `avoid` (only when that costs less than
// the balanced plan: leaving a sight out can let a pricier one take its place). A cheaper month is
// not offered: the dataset has no month-by-month prices (best_months scores climate only). Pure
// logic, no I/O.
import { allDestinations } from '../data.js';
import type { BudgetTier, Destination, FitBudgetOption, FitBudgetResult, Trip } from '../types.js';
import { clip, plain } from './echo.js';
import { round } from './geo.js';
import { MAX_AVOID, PlanError, planTrip, type PlanInput } from './planner.js';
import { DISCLAIMER } from './provenance.js';

/** The style the base plan and the "fewer days" and "leave out sights" options use: balanced. */
export const FIT_STYLE: BudgetTier = 'mid';
/** The cheaper style option (a). */
export const FIT_BUDGET_STYLE: BudgetTier = 'budget';
/** Most options returned. */
export const FIT_MAX_OPTIONS = 5;
/**
 * Why option (e) — the cheapest month among the cities' best months — is not offered: the dataset
 * has no cost by month (only climate and best months), so any figure would be invented.
 */
export const FIT_NO_MONTH_COST =
  'Months are not priced in the dataset (there are no month-by-month costs), so a different month is not offered as a saving.';

export interface FitBudgetParams extends Omit<PlanInput, 'style' | 'budgetUSD'> {
  /** Target total for the whole group in US dollars. Required; a positive number or numeric text such as "$2,500". */
  budgetUSD: number | string;
}

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
const money = (n: number): string => `$${Math.round(n).toLocaleString('en-US')}`;
const price = (n: number): string => `$${Number.isInteger(n) ? n.toLocaleString('en-US') : n.toFixed(2)}`;

/**
 * Read the required budget: a positive finite number, or text such as "2500" or "$2,500". Anything
 * else (zero, negative, NaN, a word, nothing) is a PlanError with a clear message.
 */
export function parseBudgetUSD(input: unknown): number {
  let n: number | undefined;
  if (typeof input === 'number') n = input;
  else if (typeof input === 'string') {
    const raw = plain(input);
    const cleaned = raw.replace(/^\$\s*/, '').replace(/,/g, '').replace(/\s+/g, '');
    if (/^\d+(?:\.\d+)?$/.test(cleaned)) n = Number(cleaned);
    if (n === undefined) {
      throw new PlanError(
        raw
          ? `budgetUSD must be a positive number of US dollars for the whole group, such as 2500 (got "${clip(raw)}").`
          : 'budgetUSD must be a positive number of US dollars for the whole group, such as 2500.',
      );
    }
  } else {
    throw new PlanError('Give budgetUSD: the total budget for the whole group in US dollars, such as 2500.');
  }
  if (!Number.isFinite(n) || n <= 0) {
    throw new PlanError('budgetUSD must be a positive number of US dollars for the whole group, such as 2500.');
  }
  return n;
}

/** One day dropped from the longest city that is still above its minimum stay; ties keep trip order. */
function dropOneDay(days: number[], mins: number[]): { days: number[]; index: number } | undefined {
  let best = -1;
  for (let i = 0; i < days.length; i++) {
    if (days[i] - 1 < mins[i]) continue;
    if (best < 0 || days[i] > days[best]) best = i;
  }
  if (best < 0) return undefined;
  const next = [...days];
  next[best] -= 1;
  return { days: next, index: best };
}

function makeOption(
  kind: FitBudgetOption['kind'],
  label: string,
  changes: string,
  total: number,
  baseTotal: number,
  target: number,
  travellers: number,
): FitBudgetOption {
  const saving = baseTotal - total;
  return {
    kind,
    label,
    changes,
    total,
    perPerson: round(total / travellers),
    saving,
    perPersonSaving: round(saving / travellers),
    fits: total <= target,
  };
}

/**
 * Can this trip be done for `budgetUSD`? Plans it at the balanced tier with planTrip and, when
 * over, offers up to five changes that close the gap. Every total is a planTrip total.
 */
export function fitBudget(params: FitBudgetParams, dests: Destination[] = allDestinations()): FitBudgetResult {
  const target = parseBudgetUSD(params.budgetUSD);
  // The base plan is always balanced: style and the target itself are not passed to plan_trip.
  const { style: _style, budgetUSD: _budget, order: _order, ...rest } = params as FitBudgetParams & {
    style?: BudgetTier;
    order?: unknown;
  };
  const base = planTrip({ ...rest, style: FIT_STYLE }, dests);
  const travellers = base.travelers;
  const baseTotal = base.budget.total;
  const fits = baseTotal <= target;
  const gap = Math.max(0, baseTotal - target);
  const headroom = Math.max(0, target - baseTotal);

  const byId = new Map(dests.map((d) => [d.id, d]));
  const mins = base.cities.map((c) => byId.get(c.id)?.minDays ?? 1);
  const baseDays = base.cities.map((c) => c.days);

  const planWithDays = (days: number[], style: BudgetTier, extraAvoid?: string[]): Trip =>
    planTrip(
      {
        ...rest,
        destinations: base.cities.map((c, i) => ({ query: c.id, days: days[i] })),
        days: undefined,
        style,
        optimizeRoute: false,
        ...(extraAvoid ? { avoid: extraAvoid } : {}),
      },
      dests,
    );

  const options: FitBudgetOption[] = [];
  const notes: string[] = [];

  if (!fits) {
    // (a) The budget tier for the same cities and days.
    const budgetTrip = planTrip({ ...rest, style: FIT_BUDGET_STYLE }, dests);
    options.push(
      makeOption(
        'budget-style',
        'Switch to budget style',
        'Use the budget tier instead of the balanced (mid) tier for the same cities and days.',
        budgetTrip.budget.total,
        baseTotal,
        target,
        travellers,
      ),
    );

    // (b) The budget tier one day shorter, never below the cities' minimum days.
    const firstDrop = dropOneDay(baseDays, mins);
    if (firstDrop) {
      const shorter = planWithDays(firstDrop.days, FIT_BUDGET_STYLE);
      const city = base.cities[firstDrop.index].name;
      options.push(
        makeOption(
          'budget-shorter',
          'Budget style, 1 day shorter',
          `Use the budget tier and drop 1 day from ${city} (${baseDays[firstDrop.index]} → ${firstDrop.days[firstDrop.index]} days).`,
          shorter.budget.total,
          baseTotal,
          target,
          travellers,
        ),
      );
    }

    // (c) The balanced tier with days dropped from the longest city, one at a time, until it fits or
    // the cities' minimums are reached.
    const shorterOptions: FitBudgetOption[] = [];
    const drops: Array<{ name: string; from: number; to: number }> = [];
    let days = [...baseDays];
    for (;;) {
      const d = dropOneDay(days, mins);
      if (!d) break;
      drops.push({ name: base.cities[d.index].name, from: days[d.index], to: d.days[d.index] });
      days = d.days;
      const trip = planWithDays(days, FIT_STYLE);
      const n = drops.length;
      const changes =
        n === 1
          ? `Drop 1 day from ${drops[0].name} (${drops[0].from} → ${drops[0].to} days).`
          : `Drop ${n} days: ${drops.map((x) => `${x.name} (${x.from} → ${x.to})`).join(', ')}.`;
      shorterOptions.push(
        makeOption('mid-shorter', `Balanced style, ${plural(n, 'day')} shorter`, changes, trip.budget.total, baseTotal, target, travellers),
      );
      if (trip.budget.total <= target) break;
    }

    // (d) The balanced tier with the most expensive optional paid sights left out through `avoid`,
    // until it fits or no optional paid sights are left.
    const existingAvoid = Array.isArray(rest.avoid) ? rest.avoid.filter((x): x is string => typeof x === 'string') : [];
    const room = Math.max(0, MAX_AVOID - existingAvoid.length);
    const seen = new Set<string>();
    const candidates: Array<{ id: string; name: string; costUSD: number }> = [];
    for (const day of base.days) {
      for (const stop of day.stops) {
        if (stop.mustSee || stop.costUSD <= 0 || seen.has(stop.poiId)) continue;
        seen.add(stop.poiId);
        candidates.push({ id: stop.poiId, name: stop.name, costUSD: stop.costUSD });
      }
    }
    candidates.sort((a, b) => b.costUSD - a.costUSD || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
    const pool = candidates.slice(0, room);
    // Try leaving out the 1, 2, ... priciest sights. Leaving a sight out can let a lower-ranked
    // but pricier sight take its place (or move the route), so a step is not always a saving: take
    // the first step that fits the target, otherwise the cheapest step tried, and offer it only
    // when it costs less than the balanced plan.
    const tried: Array<{ total: number; removed: typeof pool }> = [];
    for (let k = 1; k <= pool.length; k++) {
      const removed = pool.slice(0, k);
      let trip: Trip;
      try {
        trip = planTrip({ ...rest, style: FIT_STYLE, avoid: [...existingAvoid, ...removed.map((c) => c.id)] }, dests);
      } catch (e) {
        // Leaving out this sight leaves nothing to plan; stop at the last step that worked.
        if (e instanceof PlanError) break;
        throw e;
      }
      tried.push({ total: trip.budget.total, removed });
      if (trip.budget.total <= target) break;
    }
    const fitting = tried.find((t) => t.total <= target);
    let lastGood = fitting;
    if (!lastGood) {
      for (const t of tried) if (!lastGood || t.total < lastGood.total) lastGood = t;
    }
    if (lastGood && lastGood.total >= baseTotal) lastGood = undefined;
    let sightsOption: FitBudgetOption | undefined;
    if (lastGood) {
      const n = lastGood.removed.length;
      const shown = lastGood.removed.slice(0, 5).map((c) => `${c.name} (${price(c.costUSD)})`);
      const list = shown.join(', ') + (n > shown.length ? ` and ${n - shown.length} more` : '');
      sightsOption = makeOption(
        'mid-drop-sights',
        `Balanced style, leave out ${n === 1 ? 'the priciest sight' : `the ${n} priciest sights`}`,
        `Leave out ${plural(n, 'paid sight')}: ${list}.`,
        lastGood.total,
        baseTotal,
        target,
        travellers,
      );
    }

    // At most FIT_MAX_OPTIONS: a, b, then as many shorter-trip steps as fit, keeping room for d.
    const beforeSights = [...options, ...shorterOptions].slice(0, sightsOption ? FIT_MAX_OPTIONS - 1 : FIT_MAX_OPTIONS);
    options.length = 0;
    options.push(...beforeSights);
    if (sightsOption) options.push(sightsOption);

    notes.push(FIT_NO_MONTH_COST);
    if (!options.length) {
      notes.push(
        `No standard change closes the gap: the trip is already at the cities' minimum days and has no paid optional sights to leave out. Try fewer cities or a cheaper destination.`,
      );
    } else if (!options.some((o) => o.fits)) {
      notes.push(
        `None of these options brings the trip within your ${money(target)} budget; try fewer cities or a cheaper destination.`,
      );
    }
  }

  return {
    kind: 'fit',
    target,
    total: baseTotal,
    perPerson: round(baseTotal / travellers),
    gap,
    perPersonGap: round(gap / travellers),
    headroom,
    perPersonHeadroom: round(headroom / travellers),
    fits,
    travellers,
    days: base.totalDays,
    cities: base.cities.map((c) => ({ id: c.id, name: c.name, days: c.days })),
    options,
    ...(notes.length ? { notes } : {}),
  };
}

function listCities(names: string[]): string {
  if (names.length <= 2) return names.join(' and ');
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** Plain-text budget fit: the target, the balanced total, the gap or headroom, and each option. */
export function fitBudgetSummary(r: FitBudgetResult): string {
  const people = plural(r.travellers, 'traveller');
  const per = (n: number): string => (r.travellers > 1 ? ` (${money(n)} per person)` : '');
  const under = (n: number): string => (n === 0 ? 'exactly on budget' : `${money(n)} under budget`);
  const lines: string[] = [
    `Budget fit: ${money(r.target)} target for ${plural(r.days, 'day')} in ${listCities(r.cities.map((c) => c.name))} (${people}, balanced tier).`,
    r.fits
      ? `Total ${money(r.total)} — fits, ${under(r.headroom)}${r.headroom === 0 ? '' : per(r.perPersonHeadroom)}.`
      : `Total ${money(r.total)} — ${money(r.gap)} over budget${per(r.perPersonGap)}.`,
  ];
  if (r.fits) {
    lines.push('No changes needed: the balanced plan is already within your budget.');
  } else if (!r.options.length) {
    lines.push('No standard changes close the gap. Try fewer cities or a cheaper destination.');
  } else {
    lines.push('Options to close the gap (each total is the whole party, from plan_trip):');
    r.options.forEach((o, i) => {
      const save = o.saving > 0 ? `saves ${money(o.saving)}` : o.saving < 0 ? `costs ${money(-o.saving)} more` : 'no change';
      const perSave = r.travellers > 1 && o.saving !== 0 ? `, ${money(o.perPersonSaving)} per person` : '';
      const fit = o.fits
        ? `fits, ${under(r.target - o.total)}${r.target - o.total === 0 ? '' : per(round((r.target - o.total) / r.travellers))}`
        : `still ${money(o.total - r.target)} over budget${per(round((o.total - r.target) / r.travellers))}`;
      lines.push(`${i + 1}. ${o.label}: ${o.changes} Total ${money(o.total)} (${save}${perSave}) — ${fit}.`);
    });
  }
  lines.push('Totals are planning estimates from plan_trip for the whole party, including stay, food, local transport, activities and travel between cities.');
  if (r.notes?.length) lines.push(...r.notes);
  lines.push(DISCLAIMER);
  return lines.join('\n');
}
