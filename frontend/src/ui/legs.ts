import type { Leg } from '../../../backend/src/types';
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
