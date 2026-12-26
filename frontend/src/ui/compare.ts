// Shared pieces of the compare_trips view (round 38): the header line, the table rows and the
// headline differences. The layouts build the table and cards themselves (the same way explore and
// suggest cards are built in each theme) and take every wording and figure from here, so all three
// agree and a test can check them without a layout. Differences are always A minus B, so a negative
// budget difference means A is cheaper.
import type { CompareResult, CompareSide, CompareWinner } from '../../../backend/src/types';
import { h, money } from './dom';
import type { Child } from './dom';

export type CompareTier = 'budget' | 'mid' | 'luxury';
export const COMPARE_TIERS: readonly CompareTier[] = ['budget', 'mid', 'luxury'];
export const COMPARE_TIER_LABELS: Record<CompareTier, string> = { budget: 'Budget', mid: 'Mid', luxury: 'Luxury' };

/** One line of the side-by-side table: both sides, an optional note under each figure, A minus B. */
export interface CompareRow {
  key: string;
  label: string;
  a: string;
  b: string;
  /** A smaller second line under the value (the leg summary under the travel hours). */
  aNote?: string;
  bNote?: string;
  /** Signed A minus B, when a figure differs or can be zero. */
  diff?: string;
  /** On a price row: the side with the lower figure, marked "Lower" (tie when equal). */
  better?: CompareWinner;
}

const lower = (a: number, b: number): CompareWinner => (a < b ? 'a' : a > b ? 'b' : 'tie');

/** "+1" / "-2" / "0": a signed whole number, or one decimal for hours. */
export function signedNumber(n: number, digits = 0): string {
  if (n === 0) return '0';
  const abs = digits ? Math.abs(n).toFixed(digits) : String(Math.abs(Math.round(n)));
  return `${n > 0 ? '+' : '-'}${abs}`;
}

/** "+$120" / "-$380" / "$0": a signed A minus B in dollars. */
export function signedMoney(n: number): string {
  if (Math.round(n) === 0) return '$0';
  return `${n > 0 ? '+' : '-'}${money(Math.abs(n))}`;
}

/** "+0.7 h" / "-2.0 h" / "0 h": a signed A minus B in inter-city hours, one decimal. */
export function signedHours(n: number): string {
  if (Math.abs(n) < 0.05) return '0 h';
  return `${n > 0 ? '+' : '-'}${Math.abs(n).toFixed(1)} h`;
}

/** The line under the title: "Differences are A minus B." and what a negative budget means. */
export const COMPARE_SUBTITLE = 'Differences are A minus B; a negative budget means A is cheaper.';

/** The must-see sight names of one side; an older result without the field has none. */
export function mustSeeOf(side: CompareSide): string[] {
  return side.mustSee ?? [];
}

/**
 * The table rows, top to bottom: the trips, their cities, days, sights and travel hours; the
 * three budget tiers as a total and per person; the first cities' best months; the must-see sights.
 */
export function compareRows(r: CompareResult): CompareRow[] {
  const a = r.a;
  const b = r.b;
  const d = r.differences;
  const rows: CompareRow[] = [
    { key: 'trip', label: 'Trip', a: a.title, b: b.title },
    { key: 'cities', label: 'Cities', a: a.cities.join(', '), b: b.cities.join(', ') },
    { key: 'days', label: 'Days', a: String(a.days), b: String(b.days), diff: signedNumber(d.days) },
    { key: 'sights', label: 'Sights', a: String(a.sights), b: String(b.sights), diff: signedNumber(d.sights) },
    {
      key: 'travel',
      label: 'Inter-city travel',
      a: `${a.travel.totalHours} h`,
      b: `${b.travel.totalHours} h`,
      aNote: a.travel.summary,
      bNote: b.travel.summary,
      diff: signedHours(d.travelHours),
    },
  ];
  for (const tier of COMPARE_TIERS) {
    const ta = a.budget.tiers[tier];
    const tb = b.budget.tiers[tier];
    const dt = d.budget[tier];
    rows.push({
      key: `${tier}-total`,
      label: `${COMPARE_TIER_LABELS[tier]} total`,
      a: money(ta.total),
      b: money(tb.total),
      diff: signedMoney(dt.total),
      better: lower(ta.total, tb.total),
    });
    rows.push({
      key: `${tier}-per-person`,
      label: `${COMPARE_TIER_LABELS[tier]} per person`,
      a: money(ta.perPerson),
      b: money(tb.perPerson),
      diff: signedMoney(dt.perPerson),
      better: lower(ta.perPerson, tb.perPerson),
    });
  }
  rows.push({
    key: 'best-months',
    label: 'Best months (first city)',
    a: `${a.firstCity.name}: ${a.firstCity.bestMonthsText || 'n/a'}`,
    b: `${b.firstCity.name}: ${b.firstCity.bestMonthsText || 'n/a'}`,
  });
  const ma = mustSeeOf(a);
  const mb = mustSeeOf(b);
  rows.push({
    key: 'must-see',
    label: 'Must-see sights',
    a: ma.length ? ma.join(', ') : 'None requested',
    b: mb.length ? mb.join(', ') : 'None requested',
  });
  return rows;
}

/** The first cities' climate notes, one per side, as the text table shows them. */
export function compareClimateNotes(r: CompareResult): { a: string; b: string } {
  return { a: r.a.firstCity.note, b: r.b.firstCity.note };
}

/**
 * The headline differences, worded as the plain-text table words them: who is cheaper per person
 * per day and in total (mid tier), who spends more hours between cities, who sees more, who is longer.
 */
export function compareHeadline(r: CompareResult): string[] {
  const a = r.a;
  const b = r.b;
  const d = r.differences;
  const am = a.budget.tiers.mid;
  const bm = b.budget.tiers.mid;
  const lines: string[] = [];
  if (d.cheaperPerDay === 'tie') {
    lines.push(`Cheaper per person per day (mid tier): tie at ${money(am.perPersonPerDay)}.`);
  } else {
    const w = d.cheaperPerDay === 'a' ? 'A' : 'B';
    const low = d.cheaperPerDay === 'a' ? am.perPersonPerDay : bm.perPersonPerDay;
    const high = d.cheaperPerDay === 'a' ? bm.perPersonPerDay : am.perPersonPerDay;
    lines.push(`Cheaper per person per day (mid tier): ${w}, ${money(low)} vs ${money(high)} (${money(high - low)} a day less).`);
  }
  if (d.cheaperTotal === 'tie') {
    lines.push(`Cheaper in total (mid tier): tie at ${money(am.total)}.`);
  } else {
    const w = d.cheaperTotal === 'a' ? 'A' : 'B';
    const low = d.cheaperTotal === 'a' ? am.total : bm.total;
    const high = d.cheaperTotal === 'a' ? bm.total : am.total;
    lines.push(`Cheaper in total (mid tier): ${w}, ${money(low)} vs ${money(high)} (${money(high - low)} less).`);
  }
  if (d.moreTravel === 'tie') {
    lines.push(`Inter-city travel time: tie at ${a.travel.totalHours} h.`);
  } else {
    const w = d.moreTravel === 'a' ? a : b;
    const other = d.moreTravel === 'a' ? b : a;
    const gap = Math.round((w.travel.totalHours - other.travel.totalHours) * 10) / 10;
    lines.push(`Inter-city travel time: ${d.moreTravel === 'a' ? 'A' : 'B'} has ${gap} h more (${w.travel.totalHours} h vs ${other.travel.totalHours} h).`);
  }
  if (a.sights !== b.sights) {
    const hi = Math.max(a.sights, b.sights);
    const lo = Math.min(a.sights, b.sights);
    lines.push(`Sights: ${a.sights > b.sights ? 'A' : 'B'} has more, ${hi} vs ${lo} (+${hi - lo}).`);
  } else {
    lines.push(`Sights: tie at ${a.sights}.`);
  }
  if (a.days !== b.days) {
    lines.push(`Length: ${a.days > b.days ? 'A' : 'B'} is longer, ${Math.max(a.days, b.days)} days vs ${Math.min(a.days, b.days)}.`);
  }
  return lines;
}

// ---------- shared DOM ----------
// The table, its difference column and the headline list are the same markup in every layout
// (each theme styles them in its own sheet and wraps them in its own card).

/** "Lower" on the cheaper side of a price row; the difference cell is marked when it is not zero. */
function valueCell(side: 'a' | 'b', text: string, note: string | undefined, row: CompareRow): HTMLElement {
  const kids: Child[] = [text];
  if (note) kids.push(h('small', { class: 'cmp-note' }, note));
  if (row.better === side) kids.push(h('span', { class: 'cmp-tag' }, 'Lower'));
  return h('td', { class: `cmp-val cmp-${side}${row.better === side ? ' cmp-lower' : ''}` }, ...kids);
}

function diffCell(diff: string | undefined): HTMLElement {
  if (diff === undefined) return h('td', { class: 'cmp-val cmp-diff cmp-none' }, '—');
  const zero = diff === '0' || diff === '$0' || diff === '0 h';
  return h('td', { class: `cmp-val cmp-diff ${zero ? 'cmp-same' : 'cmp-different'}`, title: zero ? 'No difference' : 'A minus B' }, diff);
}

/** The side-by-side table: the measure, Trip A, Trip B and A minus B, one row per figure. */
export function compareTable(rows: CompareRow[]): HTMLElement {
  return h(
    'table',
    { class: 'cmp-table' },
    h('caption', { class: 'sr-only' }, 'Trip A and Trip B side by side'),
    h(
      'thead',
      {},
      h(
        'tr',
        {},
        h('th', { scope: 'col' }, h('span', { class: 'sr-only' }, 'Measure')),
        h('th', { scope: 'col' }, 'Trip A'),
        h('th', { scope: 'col' }, 'Trip B'),
        h('th', { scope: 'col' }, 'A minus B'),
      ),
    ),
    h(
      'tbody',
      {},
      ...rows.map((row) =>
        h(
          'tr',
          { 'data-row': row.key },
          h('th', { scope: 'row' }, row.label),
          valueCell('a', row.a, row.aNote, row),
          valueCell('b', row.b, row.bNote, row),
          diffCell(row.diff),
        ),
      ),
    ),
  );
}

/** The headline differences under the table: cheaper per day and in total, travel, sights, length. */
export function compareVerdicts(lines: string[]): HTMLElement {
  return h('ul', { class: 'cmp-verdicts', 'aria-label': 'Differences' }, ...lines.map((line) => h('li', {}, line)));
}

/** The first cities' best-month and climate notes, one line per side. */
export function compareClimates(r: CompareResult): HTMLElement {
  const notes = compareClimateNotes(r);
  return h(
    'ul',
    { class: 'cmp-climate', 'aria-label': 'First-city climate' },
    h('li', {}, `Trip A: ${notes.a}`),
    h('li', {}, `Trip B: ${notes.b}`),
  );
}
