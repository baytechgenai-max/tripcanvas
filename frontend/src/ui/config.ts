/**
 * Which theme to use, in decreasing priority:
 *   1. `?theme=` in the URL (previews, demos, screenshots; not persisted)
 *   2. the visitor's last choice in localStorage
 *   3. `<meta name="tripcanvas-ui-theme" content="...">` in the host page (deploy-time default)
 *   4. `window.TRIPCANVAS_UI_THEME` set before the view loads (embedding)
 *   5. the narrow-host rule: very narrow frames get a layout built for them (Timeline at 480 px
 *      or less by default; configurable, see `narrowRule`)
 *   6. the built-in default theme
 *
 * 1 and 2 are the visitor's own choice; 3 and 4 are the embedder's. Both always beat the
 * automatic pick in 5, which only fills in when nobody has chosen.
 */
const STORAGE_KEY = 'tripcanvas.ui.theme';

export type ThemeSource = 'url' | 'saved' | 'meta' | 'window' | 'narrow' | 'default';

/** The automatic pick for narrow frames: `theme` when the view is `maxWidth` px wide or less. */
export interface NarrowRule {
  theme: string;
  maxWidth: number;
}

export const DEFAULT_NARROW_RULE: NarrowRule = { theme: 'timeline', maxWidth: 480 };

type Win = { TRIPCANVAS_UI_THEME?: string; TRIPCANVAS_UI_NARROW?: string | false | Partial<NarrowRule> };

const meta = (name: string): string | undefined =>
  document.querySelector<HTMLMetaElement>(`meta[name="${name}"]`)?.content?.trim() || undefined;

/**
 * The narrow-host rule, or null when it is switched off. Configure it with
 * `<meta name="tripcanvas-ui-narrow" content="...">` or `window.TRIPCANVAS_UI_NARROW` (the meta
 * tag wins). Accepted values: `"off"` (or `false`), `"<themeId>"`, `"<px>"`, `"<themeId> <px>"`,
 * or an object `{ theme, maxWidth }`. Anything unreadable keeps the default rule.
 */
export function narrowRule(): NarrowRule | null {
  const raw = meta('tripcanvas-ui-narrow') ?? (window as unknown as Win).TRIPCANVAS_UI_NARROW;
  if (raw === undefined || raw === null || raw === '') return DEFAULT_NARROW_RULE;
  if (raw === false || (typeof raw === 'string' && /^(off|none|false)$/i.test(raw.trim()))) return null;
  let theme = DEFAULT_NARROW_RULE.theme;
  let maxWidth = DEFAULT_NARROW_RULE.maxWidth;
  if (typeof raw === 'object') {
    if (typeof raw.theme === 'string' && raw.theme) theme = raw.theme;
    if (typeof raw.maxWidth === 'number' && raw.maxWidth > 0) maxWidth = raw.maxWidth;
    return { theme, maxWidth };
  }
  for (const part of String(raw).trim().split(/\s+/)) {
    const px = /^(\d+)(px)?$/.exec(part);
    if (px) maxWidth = Number(px[1]) || maxWidth;
    else theme = part;
  }
  return { theme, maxWidth };
}

/** The chosen theme id and where the choice came from. `width` is the view's width in CSS px. */
export function resolveTheme(fallback: string, width: number = window.innerWidth): { id: string; source: ThemeSource } {
  const fromUrl = new URLSearchParams(window.location.search).get('theme');
  if (fromUrl) return { id: fromUrl, source: 'url' };
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved) return { id: saved, source: 'saved' };
  } catch {
    // Storage can be blocked (privacy mode, sandboxed preview): fall through to the config.
  }
  const fromMeta = meta('tripcanvas-ui-theme');
  if (fromMeta) return { id: fromMeta, source: 'meta' };
  const injected = (window as unknown as Win).TRIPCANVAS_UI_THEME;
  if (injected) return { id: injected, source: 'window' };
  // A width of 0 means the frame has no size yet: do not guess from it.
  const rule = narrowRule();
  if (rule && width > 0 && width <= rule.maxWidth) return { id: rule.theme, source: 'narrow' };
  return { id: fallback, source: 'default' };
}

export function resolveThemeId(fallback: string, width?: number): string {
  return resolveTheme(fallback, width).id;
}

/** Whether a choice from this source is automatic, so the app may still settle it later. */
export const isAutomatic = (source: ThemeSource): boolean => source === 'narrow' || source === 'default';

export function rememberTheme(id: string): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, id);
  } catch {
    // A theme choice is a convenience; it does not need to survive a blocked storage.
  }
}
