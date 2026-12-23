// Trip comparison (round 31): two `plan_trip` requests side by side. Each side is planned by the
// same engine and dataset, so every figure reported here is the figure `plan_trip` gives for that
// request: cities in the order planned, days, the three budget tiers (total and per person), the
// inter-city legs (mode and hours), the number of planned sights and the first city's climate.
// Differences are always A minus B, so a negative budget difference means A is cheaper.
import { allDestinations } from '../data.js';
import type { BudgetTier, Destination, LegMode, Trip } from '../types.js';
import { round } from './geo.js';
import { PlanError, planTrip, type PlanInput } from './planner.js';
import { DISCLAIMER } from './provenance.js';
import { monthName, weatherFor } from './search.js';

export type CompareSideKey = 'a' | 'b';
/** Which side wins a headline comparison; 'tie' when the two figures are equal. */
export type CompareWinner = CompareSideKey | 'tie';
export const COMPARE_TIERS: readonly BudgetTier[] = ['budget', 'mid', 'luxury'];

/** A trip that could not be planned, naming the side (A or B) that failed. */
export class CompareError extends PlanError {
  side: CompareSideKey;
  constructor(side: CompareSideKey, message: string) {
    super(`Trip ${side.toUpperCase()}: ${message}`);
    this.name = 'CompareError';
    this.side = side;
  }
}

/** One budget tier for the trip's party: the group total and the split per person. */
export interface CompareTierFigures {
  total: number;
  perPerson: number;
  perPersonPerDay: number;
}

export interface CompareLeg {
  from: string;
  to: string;
  mode: LegMode;
  hours: number;
}

export interface CompareTravelMonth {
  month: number;
  name: string;
  avgHighC: number;
  rainyDays: number;
}

export interface CompareFirstCity {
  id: string;
  name: string;
  country: string;
  bestMonths: number[];
  bestMonthsText: string;
  avgHighC: number[];
  rainyDays: number[];
  travelMonth?: CompareTravelMonth;
  /** Short best-month/climate sentence, the same one the text table shows. */
  note: string;
}

export interface CompareSide {
  title: string;
  cities: string[];
  days: number;
  budget: {
    /** The tier the plan chose (style, budgetUSD, or mid). */
    tier: BudgetTier;
    /** Party size the figures are priced for. */
    travelers: number;
    tiers: Record<BudgetTier, CompareTierFigures>;
    /** The chosen tier's figures, the same as plan_trip's budget.total/perPerson/perPersonPerDay. */
    chosen: CompareTierFigures;
  };
  travel: {
    legs: CompareLeg[];
    /** Sum of the legs' hours, one decimal. */
    totalHours: number;
    /** Hours by mode, in the order the modes first appear. */
    modes: Array<{ mode: LegMode; hours: number }>;
    summary: string;
  };
  sights: number;
  firstCity: CompareFirstCity;
}

export interface CompareResult {
  kind: 'comparison';
  a: CompareSide;
  b: CompareSide;
  /** Every figure is A minus B. */
  differences: {
    days: number;
    sights: number;
    travelHours: number;
    budget: Record<BudgetTier, CompareTierFigures>;
    /** Same named tier on both sides (mid): lower is cheaper. */
    cheaperPerDay: CompareWinner;
    cheaperTotal: CompareWinner;
    /** More inter-city hours. */
    moreTravel: CompareWinner;
    moreSights: CompareWinner;
    longer: CompareWinner;
  };
}

const winner = (a: number, b: number): CompareWinner => (a < b ? 'a' : a > b ? 'b' : 'tie');

function tierFigures(total: number, travelers: number, days: number): CompareTierFigures {
  return {
    total,
    perPerson: round(total / travelers),
    perPersonPerDay: round(total / travelers / days),
  };
}

function useMonth(t: Trip): number | undefined {
  if (t.request.month) return t.request.month;
  const m = t.startDate ? Number(t.startDate.slice(5, 7)) : NaN;
  return Number.isInteger(m) && m >= 1 && m <= 12 ? m : undefined;
}

function firstCityFacts(t: Trip, dests: readonly Destination[]): CompareFirstCity {
  const city = t.cities[0];
  const dest = dests.find((d) => d.id === city?.id);
  const bestMonths = dest?.bestMonths ?? city?.bestMonths ?? [];
  const bestMonthsText = bestMonths.map(monthName).join(', ');
  const avgHighC = dest ? [...dest.climate.avgHighC] : [];
  const rainyDays = dest ? [...dest.climate.rainyDays] : [];
  const month = dest ? useMonth(t) : undefined;
  const w = dest && month ? weatherFor(dest, month) : undefined;
  const travelMonth: CompareTravelMonth | undefined = w ? { ...w, name: monthName(w.month) } : undefined;
  const parts: string[] = [];
  if (bestMonthsText) parts.push(`best in ${bestMonthsText}`);
  if (avgHighC.length && rainyDays.length) {
    parts.push(
      `highs ${Math.min(...avgHighC)} to ${Math.max(...avgHighC)}°C, ${Math.min(...rainyDays)} to ${Math.max(...rainyDays)} rainy days a month`,
    );
  }
  if (travelMonth) parts.push(`in ${travelMonth.name} about ${travelMonth.avgHighC}°C with ${travelMonth.rainyDays} rainy days`);
  const name = city?.name ?? 'First city';
  const note = parts.length ? `${name}: ${parts.join('; ')}.` : `${name}: no climate record in the dataset.`;
  return {
    id: city?.id ?? '',
    name,
    country: city?.country ?? dest?.country ?? '',
    bestMonths,
    bestMonthsText,
    avgHighC,
    rainyDays,
    ...(travelMonth ? { travelMonth } : {}),
    note,
  };
}

function travelFacts(t: Trip): CompareSide['travel'] {
  const legs: CompareLeg[] = t.legs.map((l) => ({ from: l.from, to: l.to, mode: l.mode, hours: l.hours }));
  const totalHours = round(legs.reduce((n, l) => n + l.hours, 0), 1);
  const byMode = new Map<LegMode, number>();
  for (const l of legs) byMode.set(l.mode, round((byMode.get(l.mode) ?? 0) + l.hours, 1));
  const modes = [...byMode].map(([mode, hours]) => ({ mode, hours }));
  const modeText = modes.map((m) => `${m.mode} ${m.hours} h`).join(', ');
  const summary = legs.length === 0
    ? 'no inter-city travel'
    : legs.length === 1
      ? `1 leg: ${modeText}`
      : `${legs.length} legs: ${modeText} (${totalHours} h total)`;
  return { legs, totalHours, modes, summary };
}

function compareSide(t: Trip, dests: readonly Destination[]): CompareSide {
  const travelers = t.budget.travelers;
  const tiers = Object.fromEntries(
    COMPARE_TIERS.map((tier) => [tier, tierFigures(t.budget.alternatives[tier], travelers, t.totalDays)]),
  ) as Record<BudgetTier, CompareTierFigures>;
  const chosen = tiers[t.budget.tier];
  return {
    title: t.title,
    cities: t.cities.map((c) => c.name),
    days: t.totalDays,
    budget: { tier: t.budget.tier, travelers, tiers, chosen },
    travel: travelFacts(t),
    sights: t.totals.stops,
    firstCity: firstCityFacts(t, dests),
  };
}

const planSide = (side: CompareSideKey, input: PlanInput, dests: Destination[]): Trip => {
  try {
    return planTrip(input, dests);
  } catch (e) {
    if (e instanceof PlanError) throw new CompareError(side, e.message);
    throw e;
  }
};

/** Plan both requests and compare them. Plan errors name the side that failed as a `CompareError`. */
export function compareTrips(a: PlanInput, b: PlanInput, dests: Destination[] = allDestinations()): CompareResult {
  const tripA = planSide('a', a, dests);
  const tripB = planSide('b', b, dests);
  const sideA = compareSide(tripA, dests);
  const sideB = compareSide(tripB, dests);
  const diffTier = (tier: BudgetTier): CompareTierFigures => ({
    total: sideA.budget.tiers[tier].total - sideB.budget.tiers[tier].total,
    perPerson: sideA.budget.tiers[tier].perPerson - sideB.budget.tiers[tier].perPerson,
    perPersonPerDay: sideA.budget.tiers[tier].perPersonPerDay - sideB.budget.tiers[tier].perPersonPerDay,
  });
  const budget = Object.fromEntries(COMPARE_TIERS.map((tier) => [tier, diffTier(tier)])) as Record<BudgetTier, CompareTierFigures>;
  return {
    kind: 'comparison',
    a: sideA,
    b: sideB,
    differences: {
      days: sideA.days - sideB.days,
      sights: sideA.sights - sideB.sights,
      travelHours: round(sideA.travel.totalHours - sideB.travel.totalHours, 1),
      budget,
      // The headline compares the same named tier on both sides: mid, the default, priced like for like.
      cheaperPerDay: winner(sideA.budget.tiers.mid.perPersonPerDay, sideB.budget.tiers.mid.perPersonPerDay),
      cheaperTotal: winner(sideA.budget.tiers.mid.total, sideB.budget.tiers.mid.total),
      moreTravel: winner(-sideA.travel.totalHours, -sideB.travel.totalHours),
      moreSights: winner(-sideA.sights, -sideB.sights),
      longer: winner(-sideA.days, -sideB.days),
    },
  };
}

// ---------- text table ----------

const money = (n: number): string => `$${Math.round(n).toLocaleString('en-US')}`;
const signedNumber = (n: number, digits = 0): string => {
  if (n === 0) return '0';
  const abs = digits ? Math.abs(n).toFixed(digits) : String(Math.abs(Math.round(n)));
  return `${n > 0 ? '+' : '-'}${abs}`;
};
const signedMoney = (n: number): string => (n === 0 ? '$0' : `${n > 0 ? '+' : '-'}${money(Math.abs(n))}`);
const signedHours = (n: number): string => {
  const v = round(n, 1);
  return v === 0 ? '0 h' : `${v > 0 ? '+' : '-'}${Math.abs(v).toFixed(1)} h`;
};
const TIER_LABEL: Record<BudgetTier, string> = { budget: 'Budget', mid: 'Mid', luxury: 'Luxury' };
const sideLetter = (s: CompareSideKey): string => s.toUpperCase();

/** The short verdict lines under the table: who is cheaper per day and in total, who travels and sees more. */
function headline(r: CompareResult): string[] {
  const a = r.a.budget.tiers.mid;
  const b = r.b.budget.tiers.mid;
  const lines: string[] = [];
  if (r.differences.cheaperPerDay === 'tie') {
    lines.push(`Cheaper per person per day (mid tier): tie at ${money(a.perPersonPerDay)}.`);
  } else {
    const w = sideLetter(r.differences.cheaperPerDay);
    const low = r.differences.cheaperPerDay === 'a' ? a.perPersonPerDay : b.perPersonPerDay;
    const high = r.differences.cheaperPerDay === 'a' ? b.perPersonPerDay : a.perPersonPerDay;
    lines.push(`Cheaper per person per day (mid tier): ${w}, ${money(low)} vs ${money(high)} ($${Math.round(high - low).toLocaleString('en-US')} a day less).`);
  }
  if (r.differences.cheaperTotal === 'tie') {
    lines.push(`Cheaper in total (mid tier): tie at ${money(a.total)}.`);
  } else {
    const w = sideLetter(r.differences.cheaperTotal);
    const low = r.differences.cheaperTotal === 'a' ? a.total : b.total;
    const high = r.differences.cheaperTotal === 'a' ? b.total : a.total;
    lines.push(`Cheaper in total (mid tier): ${w}, ${money(low)} vs ${money(high)} (${money(high - low)} less).`);
  }
  if (r.differences.moreTravel === 'tie') {
    lines.push(`Inter-city travel time: tie at ${r.a.travel.totalHours} h.`);
  } else {
    const w = r.differences.moreTravel === 'a' ? r.a : r.b;
    const other = r.differences.moreTravel === 'a' ? r.b : r.a;
    const gap = round(w.travel.totalHours - other.travel.totalHours, 1);
    lines.push(
      `Inter-city travel time: ${w === r.a ? 'A' : 'B'} has ${gap} h more (${w.travel.totalHours} h vs ${other.travel.totalHours} h).`,
    );
  }
  if (r.a.sights !== r.b.sights) {
    const w = r.a.sights > r.b.sights ? 'A' : 'B';
    const hi = Math.max(r.a.sights, r.b.sights);
    const lo = Math.min(r.a.sights, r.b.sights);
    lines.push(`Sights: ${w} has more, ${hi} vs ${lo} (+${hi - lo}).`);
  } else {
    lines.push(`Sights: tie at ${r.a.sights}.`);
  }
  if (r.a.days !== r.b.days) {
    const w = r.a.days > r.b.days ? 'A' : 'B';
    lines.push(`Length: ${w} is longer, ${Math.max(r.a.days, r.b.days)} days vs ${Math.min(r.a.days, r.b.days)}.`);
  }
  return lines;
}

/** Compact plain-text comparison: a table (A, B, A - B) and the headline differences. */
export function compareSummary(r: CompareResult): string {
  const a = r.a;
  const b = r.b;
  const d = r.differences;
  const rows: string[] = [
    '| | A | B | A - B |',
    '|---|---|---|---|',
    `| Trip | ${a.title} | ${b.title} | |`,
    `| Cities | ${a.cities.join(', ')} | ${b.cities.join(', ')} | |`,
    `| Days | ${a.days} | ${b.days} | ${signedNumber(d.days)} |`,
    `| Sights | ${a.sights} | ${b.sights} | ${signedNumber(d.sights)} |`,
    `| Inter-city travel | ${a.travel.summary} | ${b.travel.summary} | ${signedHours(d.travelHours)} |`,
  ];
  for (const tier of COMPARE_TIERS) {
    const ta = a.budget.tiers[tier];
    const tb = b.budget.tiers[tier];
    const dt = d.budget[tier];
    rows.push(
      `| ${TIER_LABEL[tier]} total / per person | ${money(ta.total)} / ${money(ta.perPerson)} | ${money(tb.total)} / ${money(tb.perPerson)} | ${signedMoney(dt.total)} / ${signedMoney(dt.perPerson)} |`,
    );
  }
  rows.push(
    `| First city best months | ${a.firstCity.name}: ${a.firstCity.bestMonthsText || 'n/a'} | ${b.firstCity.name}: ${b.firstCity.bestMonthsText || 'n/a'} | |`,
    `| First city climate | ${a.firstCity.note} | ${b.firstCity.note} | |`,
  );
  return [`Trip comparison (A = ${a.title}; B = ${b.title}). Differences are A minus B.`, '', ...rows, '', ...headline(r), '', DISCLAIMER].join('\n');
}
