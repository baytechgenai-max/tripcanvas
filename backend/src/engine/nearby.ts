// Sights near a city (round 35): "what else is near this city?" Every sight of another covered
// city within a straight-line radius of this city's centre, nearest first, each with its id, name,
// city and country, the haversine distance from the centre and the train hours from this city when
// the rail graph links the two. The city's own sights are left out: this is what is around it, not
// what is in it. Pure data and logic, no I/O.
import { allDestinations } from '../data.js';
import type { Destination } from '../types.js';
import { clip } from './echo.js';
import { haversineKm, round } from './geo.js';
import { PlanError } from './planner.js';
import { DISCLAIMER } from './provenance.js';
import { railReach } from './rail.js';
import { resolveDestination } from './search.js';

/** Straight-line radius when the caller gives none. */
export const NEARBY_DEFAULT_RADIUS_KM = 150;
export const NEARBY_MIN_RADIUS_KM = 1;
export const NEARBY_MAX_RADIUS_KM = 1000;
/** Most sights listed when the caller gives no limit. */
export const NEARBY_DEFAULT_LIMIT = 15;
export const NEARBY_MAX_LIMIT = 50;

/** How the figures are measured, said once in every text answer that lists sights. */
export const NEARBY_NOTE =
  'Distances are straight-line from the city centre to each sight; train hours are typical durations from the rail graph, not a timetable, and are shown only where a rail link exists.';

export interface NearbySight {
  id: string;
  name: string;
  /** The sight's own city (never the city looked around from). */
  city: string;
  country: string;
  /** Straight-line (haversine) kilometres from this city's centre to the sight, to 0.1 km. */
  distanceKm: number;
  /** One-way train hours from this city when the rail graph links the two cities; absent otherwise. */
  trainHours?: number;
}

export interface NearbySightsResult {
  city: { name: string; country: string };
  /** The radius that was applied, in kilometres. */
  radiusKm: number;
  /** Sights within the radius, nearest first, at most `limit` of them. */
  sights: NearbySight[];
  /** How many sights matched before `limit` cut the list (for the text; not in structuredContent). */
  total: number;
}

export interface NearbySightsParams {
  /** City to look around, as a name, id or alias. */
  city: string;
  /** Straight-line radius in kilometres, 1 to 1000; default 150. */
  radiusKm?: number;
  /** Most sights to list, 1 to 50; default 15. */
  limit?: number;
}

/**
 * Sights of other covered cities within `radiusKm` straight-line kilometres of one city's centre,
 * nearest first. An unknown city is a PlanError naming close matches; nothing in range is an empty
 * list, not an error.
 */
export function nearbySights(params: NearbySightsParams, dests: Destination[] = allDestinations()): NearbySightsResult {
  const text = typeof params.city === 'string' ? params.city.trim() : '';
  if (!text) throw new PlanError('Give a city to look around, for example Florence.');
  const resolved = resolveDestination(text, dests);
  if (!resolved.match) {
    const hint = resolved.suggestions.length ? ` Did you mean: ${resolved.suggestions.join(', ')}?` : '';
    throw new PlanError(`Not in the TripCanvas dataset yet: ${clip(text)}.${hint}`);
  }
  const from = resolved.match;

  const radiusKm = params.radiusKm === undefined ? NEARBY_DEFAULT_RADIUS_KM : params.radiusKm;
  if (typeof radiusKm !== 'number' || !Number.isFinite(radiusKm) || radiusKm < NEARBY_MIN_RADIUS_KM || radiusKm > NEARBY_MAX_RADIUS_KM) {
    throw new PlanError(`radiusKm must be a number from ${NEARBY_MIN_RADIUS_KM} to ${NEARBY_MAX_RADIUS_KM} km.`);
  }
  const limit = params.limit === undefined ? NEARBY_DEFAULT_LIMIT : params.limit;
  if (!Number.isInteger(limit) || limit < 1 || limit > NEARBY_MAX_LIMIT) {
    throw new PlanError(`limit must be a whole number from 1 to ${NEARBY_MAX_LIMIT}.`);
  }

  // One search from this city settles every rail time; hubs in the result are simply not cities here.
  const trainByCity = new Map(railReach(from.id).map((r) => [r.id, r.hours]));
  const found: Array<{ raw: number; sight: NearbySight }> = [];
  for (const d of dests) {
    if (d.id === from.id) continue;
    const trainHours = trainByCity.get(d.id);
    for (const p of d.pois) {
      if (typeof p.lat !== 'number' || typeof p.lon !== 'number' || !Number.isFinite(p.lat) || !Number.isFinite(p.lon)) continue;
      const raw = haversineKm(from, p);
      if (raw > radiusKm) continue;
      found.push({
        raw,
        sight: {
          id: p.id,
          name: p.name,
          city: d.name,
          country: d.country,
          distanceKm: round(raw, 1),
          ...(trainHours !== undefined ? { trainHours } : {}),
        },
      });
    }
  }
  // Nearest first on the unrounded distance; ties go by city name, then sight name, then id.
  found.sort(
    (a, b) =>
      a.raw - b.raw ||
      a.sight.city.localeCompare(b.sight.city) ||
      a.sight.name.localeCompare(b.sight.name) ||
      a.sight.id.localeCompare(b.sight.id),
  );
  const total = found.length;
  return {
    city: { name: from.name, country: from.country },
    radiusKm,
    sights: found.slice(0, limit).map((x) => x.sight),
    total,
  };
}

/** A numbered list for hosts that only show text; the same figures are in structuredContent. */
export function nearbySightsSummary(r: NearbySightsResult): string {
  if (!r.sights.length) {
    return [
      `No sights from other cities are within ${r.radiusKm} km of ${r.city.name}. Try a larger radius (up to ${NEARBY_MAX_RADIUS_KM} km).`,
      DISCLAIMER,
    ].join('\n');
  }
  const count = r.total > r.sights.length ? `showing ${r.sights.length} of ${r.total}` : `${r.total}`;
  const head = `Sights near ${r.city.name} within ${r.radiusKm} km from other cities, nearest first (${count}):`;
  const rows = r.sights.map((s, i) => {
    const train = s.trainHours !== undefined ? `, ${s.trainHours} h by train` : '';
    return `${i + 1}. ${s.name} (${s.id}), ${s.city}, ${s.country}. ${s.distanceKm} km from ${r.city.name}${train}.`;
  });
  return [head, ...rows, NEARBY_NOTE, DISCLAIMER].join('\n');
}
