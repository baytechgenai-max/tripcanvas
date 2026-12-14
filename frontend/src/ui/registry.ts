import { classicTheme } from '../themes/classic';
import { compactTheme } from '../themes/compact';
import { timelineTheme } from '../themes/timeline';
import type { Theme, ThemeInfo } from './types';

/** Every layout shipped in the view. Order is the order the picker shows. */
export const themes: Theme[] = [classicTheme, timelineTheme, compactTheme];

export const DEFAULT_THEME_ID = 'classic';

export function themeById(id: string | undefined): Theme {
  return themes.find((t) => t.id === id) ?? themes.find((t) => t.id === DEFAULT_THEME_ID) ?? themes[0];
}

export const themeInfos: ThemeInfo[] = themes.map(({ id, name, description }) => ({ id, name, description }));
