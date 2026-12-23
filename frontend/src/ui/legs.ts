import type { ExploreResult, Leg } from '../../../backend/src/types';
import { MODE, money } from './dom';
import type { LegText } from './types';

/**
 * Where a train changes, as plain text: "via London", "via Milan, Verona". Empty when the leg runs
 * direct or is not a train. The same wording as the text summary and both exports.
 */
export function viaText(via: readonly string[] | undefined): string {
  const stops = (via ?? []).map((s) => s.trim()).filter(Boolean);
  return stops.length ? `via ${stops.join(', ')}` : '';
}

/**
 * The text every layout shows for a journey between cities. Layouts take it from
 * `ThemeActions.describeLeg` instead of building it, so the wording (and any future field such as
 * the changes) reaches all of them at once. A leg without changes reads exactly as it did before
 * the changes were shown: "Train from Tokyo · 2.7 h · $95 per person".
 */
export function describeLeg(leg: Leg): LegText {
  const via = viaText(leg.via);
  const from = `${MODE[leg.mode]} from ${leg.from}${via ? ` ${via}` : ''}`;
  const alt = leg.alternatives?.[0];
  const altVia = alt ? viaText(alt.via) : '';
  return {
    chip: `${from} · ${leg.hours} h · ${money(leg.costUSD)} per person`,
    alt: alt ? `or ${MODE[alt.mode]}${altVia ? ` ${altVia} ·` : ''} ${alt.hours} h · ${money(alt.costUSD)}` : undefined,
    short: from,
    via: via || undefined,
  };
}

/**
 * The train line on an explore card in reach mode: "7.3 h by train from Berlin, direct · 7.8 h
 * door to door". Undefined for an ordinary ranking result, so those cards read as they always did.
 */
export function reachLine(x: ExploreResult['results'][number], from?: string): string | undefined {
  if (x.railHours === undefined) return undefined;
  const route = viaText(x.railVia) || 'direct';
  const door = x.doorToDoorHours !== undefined ? ` · ${x.doorToDoorHours} h door to door` : '';
  return `${x.railHours} h by train${from ? ` from ${from}` : ''}, ${route}${door}`;
}

/** The line above an explore list: rankings say "Top 5 of 53 matches"; reach mode says what it reached. */
export function exploreSubtitle(r: ExploreResult): string {
  if (r.query.fromCity) {
    const hours = r.query.maxHours !== undefined ? ` within ${r.query.maxHours} h door to door` : '';
    return r.results.length
      ? `Reachable from ${r.query.fromCity} by train${hours}: ${r.results.length} of ${r.total} cities`
      : `No city is reachable from ${r.query.fromCity} by train${hours}.`;
  }
  return r.results.length ? `Top ${r.results.length} of ${r.total} matches` : 'No destinations match those filters.';
}
