// Starter itineraries (round 47): a small set of ready-made example trips a new user can start
// from — named trips such as an 8-day Classic Japan (Tokyo → Kyoto → Osaka), each with the cities
// it visits in order, its length in days and a one-line pitch. They are the shipped table
// data/starter-itineraries.json, whose city ids are checked against the destination dataset
// (never invented): an id that is not a destination is an error. Read-only, closed-world, text
// only: no planning happens here, so a starter is handed to plan_trip as { destinations, days }.
import { allDestinations, starterItinerariesData } from '../data.js';
import type {
  Destination,
  StarterItinerariesData,
  StarterItinerariesResult,
  StarterItinerary,
  StarterItineraryPlace,
} from '../types.js';
import { clip, plain } from './echo.js';
import { MAX_DAYS, PlanError } from './planner.js';
import { DISCLAIMER } from './provenance.js';
import { monthName, norm, typoDistance } from './search.js';

/** How the starters are meant to be used, printed once at the end of every text answer. */
export const STARTERS_NOTE =
  "Starter itineraries are ready-made examples, not fixed plans: call plan_trip with a starter's destinations and days to get its day-by-day itinerary, then change days, dates, travellers, pace, budget or interests there. Every city is a destination in the offline dataset; best months are the months that are among the dataset's best months for every city on the trip.";

export interface StarterItinerariesParams {
  /** One starter itinerary by id or name (for example japan-first-trip or "Classic Japan"); omit to list them all. */
  id?: string;
  /** Only starters in this region: asia, europe, americas, africa, middle-east or oceania. */
  region?: string;
  /** Only starters of at most this many days (1 to 60). */
  maxDays?: number;
}

/** Everyday words for the dataset's region ids (norm() folds case, accents and hyphens). */
const REGION_WORDS: Record<string, string> = {
  asia: 'asia',
  europe: 'europe',
  africa: 'africa',
  oceania: 'oceania',
  australasia: 'oceania',
  americas: 'americas',
  america: 'americas',
  'latin america': 'americas',
  'north america': 'americas',
  'south america': 'americas',
  'middle east': 'middle-east',
  middleeast: 'middle-east',
};

const regionTitle = (region: string): string =>
  region
    .split('-')
    .map((w) => `${w[0].toUpperCase()}${w.slice(1)}`)
    .join(' ');

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`;

/** The keys a starter is looked up by: its id and its name, folded by norm(). */
const starterKeys = (s: StarterItinerary): string[] => [norm(s.id), norm(s.name)];

/**
 * The starter itineraries, resolved against the destination dataset. An optional id (an id or name;
 * a small typo is read when one starter is clearly closest), region and maxDays narrow the list.
 * An id that names no starter, an unknown region and an out-of-range maxDays are PlanErrors; no
 * starter matching the filters is an empty list, not an error. A city id in the table that is not
 * a destination is an Error (the shipped table is validated by scripts/validate-data.mjs).
 */
export function starterItineraries(
  params: StarterItinerariesParams = {},
  dests: Destination[] = allDestinations(),
  table: StarterItinerariesData = starterItinerariesData(),
): StarterItinerariesResult {
  const p = (params ?? {}) as StarterItinerariesParams;
  const notes: string[] = [];
  const query: StarterItinerariesResult['query'] = {};

  const byId = new Map(dests.map((d) => [d.id, d]));
  const all: StarterItinerary[] = (table.itineraries ?? []).map((it) => {
    if (!Array.isArray(it.destinations) || !it.destinations.length) {
      throw new Error(`Starter itinerary "${it.id}" lists no destinations.`);
    }
    const places: StarterItineraryPlace[] = it.destinations.map((cityId) => {
      const d = byId.get(cityId);
      if (!d) throw new Error(`Starter itinerary "${it.id}" names "${cityId}", which is not in the destination dataset.`);
      return { id: d.id, name: d.name, country: d.country };
    });
    const cities = it.destinations.map((cityId) => byId.get(cityId)!);
    const bestMonths = cities[0].bestMonths.filter((m) => cities.every((c) => c.bestMonths.includes(m)));
    return {
      id: it.id,
      name: it.name,
      pitch: it.pitch,
      region: it.region,
      days: it.days,
      destinations: places,
      plan: { destinations: places.map((x) => x.name), days: it.days },
      bestMonths,
    };
  });
  const regions = [...new Set(all.map((s) => s.region))];

  // id: a starter's id or name; a small typo is read only when one starter is clearly closest.
  let wantedId: string | undefined;
  if (p.id !== undefined && p.id !== null) {
    if (typeof p.id !== 'string') {
      throw new PlanError('id must be text: a starter itinerary id or name, for example japan-first-trip.');
    }
    const raw = plain(p.id);
    if (!raw) {
      throw new PlanError('Give an itinerary id or name, for example japan-first-trip; omit id to list every starter itinerary.');
    }
    wantedId = raw;
    query.id = raw;
  }

  // region: one of the dataset's regions, accepting everyday spellings and a leading "the".
  let region: string | undefined;
  if (p.region !== undefined && p.region !== null) {
    if (typeof p.region !== 'string') {
      throw new PlanError(`region must be text: one of ${regions.join(', ')}.`);
    }
    const raw = plain(p.region);
    const key = norm(raw).replace(/^the\s+/, '');
    if (!key) {
      throw new PlanError(`Give a region (${regions.join(', ')}), or omit region to list every starter itinerary.`);
    }
    const canon = REGION_WORDS[key] ?? key;
    if (!regions.includes(canon)) {
      throw new PlanError(`Unknown region "${clip(raw)}". Use one of: ${regions.join(', ')}.`);
    }
    region = canon;
    query.region = canon;
  }

  // maxDays: a whole number of days the trip may take at most.
  let maxDays: number | undefined;
  if (p.maxDays !== undefined && p.maxDays !== null) {
    const n = p.maxDays;
    if (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > MAX_DAYS) {
      throw new PlanError(`maxDays must be a whole number from 1 to ${MAX_DAYS}.`);
    }
    maxDays = n;
    query.maxDays = n;
  }

  // Pick the one starter named by id, or every starter.
  let picked = all;
  if (wantedId !== undefined) {
    const q = norm(wantedId);
    const exact = all.filter((s) => starterKeys(s).includes(q));
    let hit: StarterItinerary | undefined = exact[0];
    if (!hit && q.length >= 3) {
      const allowed = q.length >= 10 ? 2 : q.length >= 5 ? 1 : 0;
      const hits = all
        .map((s) => ({ s, dist: Math.min(...starterKeys(s).map((k) => typoDistance(q, k, allowed + 1))) }))
        .filter((h) => h.dist <= allowed)
        .sort((a, b) => a.dist - b.dist);
      if (hits.length && (hits.length === 1 || hits[1].dist > hits[0].dist)) {
        hit = hits[0].s;
        notes.push(`Read "${clip(wantedId)}" as ${hit.name} (${hit.id}).`);
      }
    }
    if (!hit) {
      const near = all
        .filter((s) => starterKeys(s).some((k) => k.startsWith(q) || (q.length >= 5 && typoDistance(q, k, 2) <= 2)))
        .slice(0, 4);
      const hint = near.length
        ? ` Did you mean: ${near.map((s) => `${s.name} (${s.id})`).join(', ')}?`
        : ` Available: ${all.map((s) => `${s.name} (${s.id})`).join(', ')}.`;
      throw new PlanError(`No starter itinerary "${clip(wantedId)}".${hint}`);
    }
    picked = [hit];
  }

  const itineraries = picked.filter(
    (s) => (region === undefined || s.region === region) && (maxDays === undefined || s.days <= maxDays),
  );

  return {
    kind: 'starter-itineraries',
    query,
    total: all.length,
    count: itineraries.length,
    itineraries,
    ...(notes.length ? { notes } : {}),
  };
}

/** The list of starter itineraries, e.g. "TripCanvas starter itineraries (9):". */
export function starterItinerariesSummary(r: StarterItinerariesResult): string {
  const q = r.query;
  const filters = [
    q.region ? `in ${regionTitle(q.region)}` : null,
    q.maxDays !== undefined ? `at most ${plural(q.maxDays, 'day')}` : null,
    q.id ? `matching "${clip(q.id)}"` : null,
  ].filter((x): x is string => x !== null);
  const head = filters.length
    ? `TripCanvas starter itineraries (${r.count} of ${r.total}, ${filters.join(', ')}):`
    : `TripCanvas starter itineraries (${r.total}):`;
  if (!r.itineraries.length) {
    return [
      `No starter itineraries match${filters.length ? ` (${filters.join(', ')})` : ''}.`,
      q.id ? 'Check the id or name, or omit id to list every starter.' : 'Try a higher maxDays or another region.',
      ...(r.notes ?? []),
      STARTERS_NOTE,
      DISCLAIMER,
    ].join('\n');
  }
  const lines: string[] = [head];
  r.itineraries.forEach((s, i) => {
    const countries = new Set(s.destinations.map((d) => d.country));
    const route =
      countries.size === 1
        ? `${s.destinations.map((d) => d.name).join(' → ')}, ${s.destinations[0].country}`
        : s.destinations.map((d) => `${d.name}, ${d.country}`).join(' → ');
    lines.push(`${i + 1}. ${s.name} (${s.id}) — ${plural(s.days, 'day')}, ${regionTitle(s.region)}: ${route}.`);
    lines.push(`   ${s.pitch}`);
    lines.push(
      s.bestMonths.length
        ? `   Best months for every city: ${s.bestMonths.map(monthName).join(', ')}.`
        : '   No month is a best month for every city; best_months can rank the months for this trip.',
    );
    lines.push(
      `   Plan it: plan_trip with destinations [${s.plan.destinations.map((n) => JSON.stringify(n)).join(', ')}], days ${s.plan.days}.`,
    );
  });
  lines.push(...(r.notes ?? []), STARTERS_NOTE, DISCLAIMER);
  return lines.join('\n');
}
