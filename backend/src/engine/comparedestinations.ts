// Compare destinations (round 39): "Tokyo, Kyoto or Lisbon — which one suits me?" Two to four
// destinations side by side from the offline dataset: country, per-person-per-day cost at each
// tier (the same `dailyPerPerson` figure get_destination shows), best months, how many sights the
// dataset lists, the first three sights (the most iconic, the top-three rule suggest_trip and
// collection use) with their category and entry price, and the destination's tags. A short
// "which fits what" summary names who is cheapest per day (mid tier), who has the most sights and
// the most best months, the best months shared by all, shared tags and tags only one carries.
// Pure data and logic, no I/O, no new data.
import { allDestinations } from '../data.js';
import type {
  BudgetTier,
  CompareDestination,
  CompareDestinationSight,
  CompareDestinationsFits,
  CompareDestinationsResult,
  Destination,
} from '../types.js';
import { clip, echoList, plain } from './echo.js';
import { round } from './geo.js';
import { PlanError } from './planner.js';
import { DISCLAIMER } from './provenance.js';
import { dailyPerPerson, monthName, resolveDestination, splitPlaces } from './search.js';

/** Fewest destinations compared side by side. */
export const COMPARE_DEST_MIN = 2;
/** Most destinations compared side by side (a readable table). */
export const COMPARE_DEST_MAX = 4;
/** How many of a destination's sights are listed as its top sights. */
export const COMPARE_DEST_TOP_SIGHTS = 3;
/** The tiers quoted for the daily cost, in the dataset's order. */
export const COMPARE_DEST_TIERS: readonly BudgetTier[] = ['budget', 'mid', 'luxury'];
/** The tier the "cheapest per day" line uses: the balanced default the rest of the app prices at. */
export const COMPARE_DEST_FIT_TIER: BudgetTier = 'mid';

/** How the figures are read, printed once in every text answer that compares destinations. */
export const COMPARE_DEST_NOTE =
  'Costs are per person per day in USD with a room shared by two. Top sights are the first three sights the dataset lists for each destination.';

export interface CompareDestinationsParams {
  /** 2 to 4 destination names or ids, as a list or as text like "Tokyo, Kyoto and Lisbon". */
  destinations: string | string[];
}

/** Read `destinations` as a list of clean texts: a list is taken item by item, text is split like plan_trip's. */
function readDestinationList(input: unknown, dests: Destination[]): string[] {
  if (typeof input === 'string') return splitPlaces(plain(input), dests);
  if (Array.isArray(input)) {
    return input
      .filter((x): x is string => typeof x === 'string')
      .map((x) => plain(x))
      .filter(Boolean);
  }
  return [];
}

const joinNames = (names: string[]): string =>
  names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

/** Whole dollars as `$157`; half dollars and cents with two places, as `$66.50`. */
const money = (n: number): string =>
  `$${Number.isInteger(n) ? n.toLocaleString('en-US') : n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** One Markdown table cell: a pipe in a name would end the cell, so escape it. */
const cell = (s: string): string => s.replace(/\|/g, '\\|');

/** One destination's row of facts, read straight from the dataset. */
function factsOf(d: Destination): CompareDestination {
  const perPersonPerDayUSD = Object.fromEntries(
    COMPARE_DEST_TIERS.map((tier) => [tier, round(dailyPerPerson(d, tier), 2)]),
  ) as Record<BudgetTier, number>;
  const topSights: CompareDestinationSight[] = d.pois.slice(0, COMPARE_DEST_TOP_SIGHTS).map((p) => {
    const price = typeof p.costUSD === 'number' && Number.isFinite(p.costUSD) ? p.costUSD : undefined;
    return { id: p.id, name: p.name, category: p.category, ...(price !== undefined ? { price } : {}) };
  });
  return {
    id: d.id,
    name: d.name,
    country: d.country,
    region: d.region,
    perPersonPerDayUSD,
    bestMonths: [...d.bestMonths],
    bestMonthsText: d.bestMonths.map(monthName).join(', '),
    sightCount: d.pois.length,
    topSights,
    tags: [...d.tags],
  };
}

/** The "which fits what" reading: leaders (ties kept) and the tags and months the destinations share. */
function fitsOf(destinations: CompareDestination[]): CompareDestinationsFits {
  const namesWhere = (pred: (d: CompareDestination) => boolean): string[] =>
    destinations.filter(pred).map((d) => d.name);
  const mid = (d: CompareDestination): number => d.perPersonPerDayUSD[COMPARE_DEST_FIT_TIER];
  const cheapest = Math.min(...destinations.map(mid));
  const mostSights = Math.max(...destinations.map((d) => d.sightCount));
  const mostMonths = Math.max(...destinations.map((d) => d.bestMonths.length));
  const first = destinations[0];
  return {
    cheapestPerDay: { names: namesWhere((d) => mid(d) === cheapest), perPersonPerDayUSD: cheapest, tier: COMPARE_DEST_FIT_TIER },
    mostSights: { names: namesWhere((d) => d.sightCount === mostSights), count: mostSights },
    mostBestMonths: { names: namesWhere((d) => d.bestMonths.length === mostMonths), count: mostMonths },
    sharedBestMonths: first.bestMonths.filter((m) => destinations.every((d) => d.bestMonths.includes(m))),
    sharedTags: first.tags.filter((t) => destinations.every((d) => d.tags.includes(t))),
    uniqueTags: destinations
      .map((d) => ({ name: d.name, tags: d.tags.filter((t) => !destinations.some((o) => o !== d && o.tags.includes(t))) }))
      .filter((u) => u.tags.length > 0),
  };
}

/**
 * Compare 2 to 4 destinations side by side. Unknown destinations are a PlanError listing close
 * matches; fewer than 2 or more than 4 are PlanError; a destination given twice is kept once with
 * a note, and if fewer than 2 different ones remain that is a PlanError too.
 */
export function compareDestinations(
  params: CompareDestinationsParams,
  dests: Destination[] = allDestinations(),
): CompareDestinationsResult {
  const raw = readDestinationList(params?.destinations, dests);
  if (raw.length < COMPARE_DEST_MIN) {
    throw new PlanError(
      raw.length === 0
        ? `Give ${COMPARE_DEST_MIN} to ${COMPARE_DEST_MAX} destinations to compare, for example ["Tokyo", "Lisbon"].`
        : `At least ${COMPARE_DEST_MIN} destinations are needed to compare (got 1: ${clip(raw[0])}). Give ${COMPARE_DEST_MIN} to ${COMPARE_DEST_MAX} destinations, for example ["Tokyo", "Lisbon"].`,
    );
  }
  if (raw.length > COMPARE_DEST_MAX) {
    throw new PlanError(
      `Too many destinations: compare_destinations compares ${COMPARE_DEST_MIN} to ${COMPARE_DEST_MAX} at a time; got ${raw.length}. Drop ${raw.length - COMPARE_DEST_MAX} and try again.`,
    );
  }

  // Notes are built in the order places are read; a repeated destination leaves a placeholder where
  // its second copy sat and is worded once after the loop, with the real count (listed twice, or
  // listed 3 times).
  const notes: Array<string | { dupId: string }> = [];
  const counted = new Map<string, { name: string; count: number; noted: boolean }>();
  const picked: Destination[] = [];
  const unknown: string[] = [];
  const suggestions: string[] = [];
  // Resolve every destination the way plan_trip does; an unknown one fails with suggestions.
  for (const text of raw) {
    const r = resolveDestination(text, dests);
    if (!r.match) {
      unknown.push(text);
      suggestions.push(...r.suggestions);
      continue;
    }
    if (r.via === 'fuzzy') notes.push(`Read "${clip(text)}" as ${r.match.name}.`);
    if (r.via === 'country') {
      notes.push(`${clip(text, 40)} is a country, so ${r.match.name} (its best-covered city) was compared.`);
    }
    const seen = counted.get(r.match.id);
    if (seen) {
      seen.count++;
      if (!seen.noted) {
        seen.noted = true;
        notes.push({ dupId: r.match.id });
      }
      continue;
    }
    counted.set(r.match.id, { name: r.match.name, count: 1, noted: false });
    picked.push(r.match);
  }
  if (unknown.length) {
    const hint = suggestions.length ? ` Did you mean: ${[...new Set(suggestions)].join(', ')}?` : '';
    throw new PlanError(`Not in the TripCanvas dataset yet: ${echoList(unknown, { quote: false })}.${hint}`);
  }
  if (picked.length < COMPARE_DEST_MIN) {
    throw new PlanError(
      `Only one destination is left after removing duplicates (${picked[0]?.name ?? 'none'}); give ${COMPARE_DEST_MIN} different destinations to compare, for example ["Tokyo", "Lisbon"].`,
    );
  }

  const destinationNotes = notes.map((n) => {
    if (typeof n === 'string') return n;
    const c = counted.get(n.dupId)!;
    return `${c.name} was listed ${c.count === 2 ? 'twice' : `${c.count} times`}; kept it once.`;
  });
  const destinations = picked.map(factsOf);
  return {
    kind: 'compare-destinations',
    destinations,
    fits: fitsOf(destinations),
    ...(destinationNotes.length ? { notes: destinationNotes } : {}),
  };
}

/** Plain-text comparison: a Markdown table (one column per destination), then "Which fits what". */
export function compareDestinationsSummary(r: CompareDestinationsResult): string {
  const ds = r.destinations;
  const f = r.fits;
  const head = `Destination comparison: ${joinNames(ds.map((d) => `${d.name} (${d.country})`))}.`;
  const row = (label: string, values: string[]): string => `| ${label} | ${values.map(cell).join(' | ')} |`;
  const rows: string[] = [
    row('', ds.map((d) => d.name)),
    `|${['', ...ds].map(() => '---').join('|')}|`,
    row('Country', ds.map((d) => d.country)),
    row(
      `Per person per day, ${COMPARE_DEST_TIERS.join(' / ')}`,
      ds.map((d) => COMPARE_DEST_TIERS.map((t) => money(d.perPersonPerDayUSD[t])).join(' / ')),
    ),
    row('Best months', ds.map((d) => d.bestMonthsText || 'n/a')),
    row('Sights', ds.map((d) => String(d.sightCount))),
    row(
      'Top sights',
      ds.map((d) => (d.topSights.length ? d.topSights.map((s) => `${s.name} (${s.category})`).join(', ') : 'none listed')),
    ),
    row('Tags', ds.map((d) => (d.tags.length ? d.tags.join(', ') : 'none'))),
  ];

  // The short verdict: who leads each reading (ties named), then what the destinations share or alone carry.
  const fits: string[] = [];
  const cheapest = f.cheapestPerDay;
  if (cheapest.names.length === 1) {
    const winner = ds.find((d) => d.name === cheapest.names[0])!;
    const others = ds
      .filter((d) => d !== winner)
      .map((d) => `${d.name} ${money(d.perPersonPerDayUSD[COMPARE_DEST_FIT_TIER])}`)
      .join(', ');
    fits.push(`Cheapest per person per day (${cheapest.tier} tier): ${winner.name} at ${money(cheapest.perPersonPerDayUSD)} (${others}).`);
  } else {
    fits.push(
      `Cheapest per person per day (${cheapest.tier} tier): ${joinNames(cheapest.names)}, tied at ${money(cheapest.perPersonPerDayUSD)}.`,
    );
  }
  if (f.mostSights.names.length === 1) {
    fits.push(`Most sights: ${f.mostSights.names[0]} (${f.mostSights.count}).`);
  } else {
    fits.push(`Most sights: ${joinNames(f.mostSights.names)}, tied at ${f.mostSights.count}.`);
  }
  if (f.mostBestMonths.count > 0) {
    if (f.mostBestMonths.names.length === 1) {
      const winner = ds.find((d) => d.name === f.mostBestMonths.names[0])!;
      fits.push(`Most best months: ${winner.name} (${f.mostBestMonths.count}: ${winner.bestMonthsText}).`);
    } else {
      fits.push(`Most best months: ${joinNames(f.mostBestMonths.names)}, tied at ${f.mostBestMonths.count}.`);
    }
  }
  fits.push(
    f.sharedBestMonths.length
      ? `Best months for all of them: ${f.sharedBestMonths.map(monthName).join(', ')}.`
      : 'No month is among the best months of all of them.',
  );
  fits.push(f.sharedTags.length ? `Shared tags: ${f.sharedTags.join(', ')}.` : 'No tags are shared by all of them.');
  fits.push(
    f.uniqueTags.length
      ? `Tags only one destination has: ${f.uniqueTags.map((u) => `${u.name} — ${u.tags.join(', ')}`).join('; ')}.`
      : 'No tag belongs to only one destination.',
  );

  return [
    head,
    '',
    ...rows,
    '',
    'Which fits what:',
    ...fits.map((line) => `- ${line}`),
    ...(r.notes ?? []),
    COMPARE_DEST_NOTE,
    DISCLAIMER,
  ].join('\n');
}
