import { compareHeadline } from './compare';
import { exploreSubtitle } from './legs';
import type { ViewModel } from './types';

/**
 * What a screen reader hears when a new result replaces the one before it: the results count, the
 * names of the suggested destinations, or the two trips compared and the headline difference.
 * Changing a filter re-renders the panel and focus returns to the filter, so without this live
 * line the new ranking was silent; a comparison arrives from the host with no control focused, so
 * its line is the only announcement. A trip returns an empty line: its title and controls are
 * focused and carry the change, and reorder moves have their own `#move-status` line.
 */
export function resultSummary(model: ViewModel): string {
  if (model.kind === 'explore') return exploreSubtitle(model.explore);
  if (model.kind === 'suggest') {
    const s = model.suggest;
    const names = s.destinations.map((d) => d.name);
    if (!names.length) return s.notes?.[0] ?? 'No destinations match those filters.';
    return `Suggested ${names.length} ${names.length === 1 ? 'destination' : 'destinations'} for ${s.query.monthName}: ${names.join(', ')}.`;
  }
  if (model.kind === 'comparison') {
    const r = model.comparison;
    // The same pair the table's Trip A / Trip B columns show, then the first headline difference
    // (who is cheaper per person per day at mid tier), so the takeaway is heard, not just the title.
    const headline = compareHeadline(r)[0];
    return `Trip comparison of ${r.a.title} (A) and ${r.b.title} (B).${headline ? ` ${headline}` : ''}`;
  }
  return '';
}
