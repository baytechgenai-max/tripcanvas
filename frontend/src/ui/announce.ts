import { exploreSubtitle } from './legs';
import type { ViewModel } from './types';

/**
 * What a screen reader hears when an explore or suggest result replaces the one before it: the
 * results count, or the names of the suggested destinations. Changing a filter re-renders the
 * panel and focus returns to the filter, so without this live line the new ranking was silent.
 * A trip returns an empty line: its title and controls are focused and carry the change, and
 * reorder moves have their own `#move-status` line.
 */
export function resultSummary(model: ViewModel): string {
  if (model.kind === 'explore') return exploreSubtitle(model.explore);
  if (model.kind === 'suggest') {
    const s = model.suggest;
    const names = s.destinations.map((d) => d.name);
    if (!names.length) return s.notes?.[0] ?? 'No destinations match those filters.';
    return `Suggested ${names.length} ${names.length === 1 ? 'destination' : 'destinations'} for ${s.query.monthName}: ${names.join(', ')}.`;
  }
  return '';
}
