import type { ExportFormat, ThemeActions } from './types';

/** A child accepted by `h`: nodes, text, or nothing at all. */
export type Child = Node | string | number | null | undefined | false;

/** Tiny DOM helper. No innerHTML anywhere: all text is set as text nodes. */
export function h(tag: string, props: Record<string, unknown> = {}, ...kids: Child[]): HTMLElement {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') el.className = String(v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v as EventListener);
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of kids) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : String(c));
  }
  return el;
}

// Formatters are built once, on first use (not at start-up, where the first one would delay the
// first paint): `toLocaleDateString` with options builds a new one on every call (about 35 µs,
// once per day card), while a kept formatter gives the same text in under 1 µs.
let whole: Intl.NumberFormat | undefined;
let day: Intl.DateTimeFormat | undefined;
let month: Intl.DateTimeFormat | undefined;

export const money = (n: number): string => `$${(whole ??= new Intl.NumberFormat('en-US')).format(Math.round(n))}`;

/** A single ticket price: totals are rounded, but $3.50 should not read as $4. */
export const price = (n: number): string => (Number.isInteger(n) ? money(n) : `$${n.toFixed(2)}`);

export const fmtDate = (isoDate: string): string =>
  (day ??= new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' })).format(
    new Date(`${isoDate}T00:00:00Z`),
  );

/** A month's name in the reader's language, 1 = January. */
export const monthName = (m: number): string =>
  (month ??= new Intl.DateTimeFormat(undefined, { month: 'long', timeZone: 'UTC' })).format(new Date(Date.UTC(2000, m - 1, 1)));

export const MODE = { flight: 'Flight', train: 'Train', drive: 'Drive' } as const;

/**
 * The longest trip the planner makes, and so the most days one city can take: a day step stops
 * here (it capped a city at 30, so "one day fewer" on a 45-day stay asked for 30).
 */
export const MAX_DAYS = 60;

export const DISCLAIMER = 'Costs and times are planning estimates from an offline dataset, not live prices.';

/**
 * The group a budget divides between, said after its per-person figure: " · party of 4". Nothing
 * for one traveller, where per person and total are the same.
 */
export const partyNote = (n: number): string => (n > 1 ? ` · party of ${n}` : '');

/**
 * Where an arrow key moves inside a radio group of `count` options from `index`: Right/Down to the
 * next and Left/Up to the previous (both wrap), Home to the first, End to the last. Undefined for
 * any other key, which the group leaves alone.
 */
export function radioKeyTarget(key: string, index: number, count: number): number | undefined {
  if (count < 1) return undefined;
  switch (key) {
    case 'ArrowRight':
    case 'ArrowDown':
      return (index + 1) % count;
    case 'ArrowLeft':
    case 'ArrowUp':
      return (index - 1 + count) % count;
    case 'Home':
      return 0;
    case 'End':
      return count - 1;
    default:
      return undefined;
  }
}

/**
 * A segmented control with radio-group semantics (the WAI-ARIA radio group pattern): one tab stop
 * on the checked option (roving tabindex), arrow keys move and select, Home/End jump to the ends,
 * Space/Enter or a click select. The new choice shows at once; `pick` re-plans, and the re-render
 * that follows (or the resync after a failed call) is the source of truth.
 */
export function segmented<T extends string>(
  label: string,
  options: Array<{ value: T; text: string }>,
  current: T,
  pick: (value: T) => void,
): HTMLElement {
  let selected = current;
  const buttons: HTMLElement[] = [];
  const show = (): void => {
    const at = Math.max(0, options.findIndex((o) => o.value === selected));
    buttons.forEach((b, i) => {
      const on = options[i].value === selected;
      b.className = on ? 'on' : '';
      b.setAttribute('aria-checked', String(on));
      // Exactly one tab stop, even if nothing matches the current value.
      b.setAttribute('tabindex', i === at ? '0' : '-1');
    });
  };
  const choose = (i: number): void => {
    if (options[i].value === selected) return;
    selected = options[i].value;
    show();
    pick(selected);
  };
  options.forEach((o, i) => {
    buttons.push(
      h(
        'button',
        {
          type: 'button',
          role: 'radio',
          onclick: () => choose(i),
          onkeydown: (e: KeyboardEvent) => {
            if (e.altKey || e.ctrlKey || e.metaKey) return;
            const j = radioKeyTarget(e.key, i, options.length);
            if (j === undefined) return;
            e.preventDefault();
            // Focus first, so the re-render after `pick` keeps focus on the new choice.
            buttons[j].focus();
            choose(j);
          },
        },
        o.text,
      ),
    );
  });
  show();
  return h('div', { class: 'seg', role: 'radiogroup', 'aria-label': label }, ...buttons);
}

/**
 * Props for an explore card that turn the globe to its city, on hover and when keyboard focus
 * enters the card (its plan button), so keyboard users see the same thing pointer users do.
 */
export function showOnGlobe(actions: ThemeActions, lat: number, lon: number): { onmouseenter: () => void; onfocusin: () => void } {
  const go = (): void => actions.focusCity(lat, lon);
  return { onmouseenter: go, onfocusin: go };
}

/** The layout picker every theme shows, so switching layout never depends on one theme's markup. */
export function themePicker(actions: ThemeActions): HTMLElement {
  return h(
    'label',
    { class: 'themepick' },
    'Layout',
    h(
      'select',
      {
        'aria-label': 'UI theme',
        onchange: (e: Event) => actions.setTheme((e.target as HTMLSelectElement).value),
      },
      ...actions.themes.map((t) =>
        h('option', { value: t.id, selected: t.id === actions.currentTheme, title: t.description }, t.name),
      ),
    ),
  );
}

/**
 * The export buttons every layout shows, in the same order and words: a calendar, Markdown, a CSV
 * spreadsheet, a printable HTML page and the three map files (KML for Google My Maps and Earth, GPX
 * for Organic Maps, Maps.me and OsmAnd, GeoJSON for GIS tools). Each goes through
 * `actions.exportTrip`, the one download path.
 */
export const EXPORT_BUTTONS: ReadonlyArray<{ format: ExportFormat; label: string; title: string }> = [
  { format: 'ics', label: 'Calendar (.ics)', title: 'A calendar file with one all-day event per day' },
  { format: 'markdown', label: 'Markdown', title: 'A readable document' },
  { format: 'csv', label: 'Spreadsheet (.csv)', title: 'One row per stop for Excel, Google Sheets or Numbers' },
  { format: 'html', label: 'Printable page (.html)', title: 'One self-contained page to print or save as PDF' },
  { format: 'kml', label: 'Map (.kml)', title: 'For Google My Maps and Google Earth' },
  { format: 'gpx', label: 'Route (.gpx)', title: 'For Organic Maps, Maps.me and OsmAnd' },
  { format: 'geojson', label: 'GeoJSON', title: 'For GIS tools' },
];

export function exportButtons(actions: ThemeActions): HTMLElement[] {
  return EXPORT_BUTTONS.map((b) => h('button', { type: 'button', class: 'ghost', title: b.title, onclick: () => actions.exportTrip(b.format) }, b.label));
}
